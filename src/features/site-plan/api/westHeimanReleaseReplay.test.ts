import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
import { frontageLinesInPlanFrame } from './accessFinding';
import { mfPlanToElements, seedFamilyPlanToElements, isSeedFamilyResponse, parcelRingInCanvasMeters, type MfPlanResponse } from './generateMfPlan';
import { accessBreak, collectDrives, mfAccessSummary } from './mfAccess';
import { stallTakeoff, surfaceBayChecks } from './stallTakeoff';
import { surfaceParkingEvidence } from './surfaceParkingEvidence';
import { buildDrawingScene } from '../scene/buildScene';
import { apartmentFloorArea, reconcileApartmentGross } from '../render3d/apartmentFloorArea';
import { apartmentWindowElevations } from '../render3d/apartmentWindowElevation';
import { makeUnitStudy } from '../render3d/unitStudy';
import { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import replay from './fixtures/west-heiman-release-replay.json';

const store=JSON.parse(readFileSync('scripts/visual-battery/fixtures/mock_store.json','utf8'));
const parcelRow=store['rpc:get_parcel_by_id:553450:']?.[0]??store['rpc:get_parcel_by_id:553450']?.[0];
const parcel=parcelRingInCanvasMeters(parcelRow.geometry)!;
const frontage=frontageLinesInPlanFrame(replay.frontage as Parameters<typeof frontageLinesInPlanFrame>[0]);
const y=parcel.reduce((a,p)=>a+p[1]!,0)/parcel.length;
const ftPerUnit=Math.cos(2*Math.atan(Math.exp(y/6378137))-Math.PI/2)/.3048;

function screen(p:MfPlanResponse,id:string){
  const {elements,metrics}=isSeedFamilyResponse(p)
    ? seedFamilyPlanToElements(p,{parcelRing:parcel,frontageLines:frontage}):mfPlanToElements(p);
  const road=mfAccessSummary(elements,parcel,3,frontage[0]??null);
  const bays=surfaceBayChecks(road.bayChecks??[],elements);
  const buildingRings=elements.filter(e=>e.type==='building'&&e.geometry.type==='Polygon').map(e=>e.geometry.coordinates[0]! as number[][]);
  const receipt=stallTakeoff(bays,collectDrives(elements),buildingRings,parcel,ftPerUnit,road.tracedDriveRings);
  const scene=buildDrawingScene({parcelId:553450,schemeId:id,elements,parcelGeometry:parcelRow.geometry,
    apartmentBrief:{contextId:'beb8e900-86bd-49c0-ba3c-a9112b1fb829',corridorFt:5.75,coreWidthFt:12,coreLengthFt:25}})!;
  const fit=apartmentFitTakeoff(scene,metrics?.totalUnits??0);
  const gap=accessBreak(elements,parcel,frontage[0]??null,3,scene.frame.distanceFt);
  const strict = surfaceParkingEvidence({takeoff:receipt,elements,parcel,mappedFrontage:frontage[0]??null,ftPerUnit})!;
  const floorLedger = scene.buildings.filter(b=>b.use==='apartments').flatMap(building=>{
    const typical = makeUnitStudy(building);
    if (!typical) return [];
    const elevations = apartmentWindowElevations([typical]);
    const elevationKeys = new Set(elevations.flatMap(wall=>wall.byFloor[0]!.map(w=>w.key)));
    return Array.from({length:building.floors.value-building.parkingLevels},(_,index)=>{
      const story = building.parkingLevels+index+1, floorId = `${building.id}:story:${story}`;
      return {floorId,story,basis:'typical-floor-repeat' as const,area:apartmentFloorArea(typical,floorId),
        units:typical.units.map(unit=>({id:`${floorId}:unit:${unit.key}`,type:unit.type,
          fitted:!!unit.fit,rejection:unit.reason,roomCount:unit.fit?.roomRects.length??0,
          openingCount:unit.fit?.windows?.length??0,
          elevationOpenings:(unit.fit?.windows??[]).filter((_,i)=>elevationKeys.has(`${unit.key}:${i}`)).length}))};
    });
  });
  const areaReconciliation = reconcileApartmentGross(floorLedger.map(row=>row.area),metrics?.totalBuiltSF??null,
    scene.buildings.reduce((sum,b)=>sum+b.floors.value-b.parkingLevels,0));
  return {metrics,road,receipt,fit,gap,strict,floorLedger,areaReconciliation};
}
it('replays the recorded 64-unit case and checks alternative engine layouts without saving or repricing',()=>{
  expect(frontage.length).toBe(1);
  const plans=Object.entries(replay).filter(([id])=>id!=='frontage')
    .map(([id,value])=>[id,screen(value as unknown as MfPlanResponse,id)] as const);
  console.info('West Heiman geometry screens', plans.map(([id,p])=>({id,units:p.metrics?.totalUnits,fit:p.fit?.units,strictEligible:p.strict.eligible,aisleFit:p.strict.geometryPass,floors:p.floorLedger.length,issues:p.floorLedger.reduce((n,f)=>n+(f.area?.issues.length??0),0),unmatchedOpenings:p.floorLedger.flatMap(f=>f.units).reduce((n,u)=>n+u.openingCount-u.elevationOpenings,0),gross:p.areaReconciliation,fitMix:p.fit?.mix})));
  const base=plans.find(([id])=>id==='audited')![1];
  expect(base.metrics).toMatchObject({totalUnits:64,totalBuiltSF:63617,stallsRequired:142});
  expect(base.road).toMatchObject({stallsStriped:143,stallsServed:120});
  expect(base.receipt.usable).toBe(46);
  expect(base.gap?.gapFt).toBeCloseTo(24.85,1);
  const trial=plans.find(([id])=>id==='frontageTrial')![1];
  expect(trial.metrics).toMatchObject({totalUnits:95,totalBuiltSF:71630,stallsRequired:122});
  expect(trial.road.stallsServed).toBe(122);
  expect(trial.receipt.usable).toBe(122);
  expect(trial.gap).toBeNull(); // legacy proximity screen only
  expect(trial.strict).toMatchObject({geometryPass:122,eligible:122,frontage:'mapped-model'});
  expect(trial.strict.connected.length).toBeGreaterThan(0);
  expect(base.strict.eligible).toBe(0);
  expect(trial.floorLedger).toHaveLength(5);
  expect(trial.areaReconciliation.status).toBe('unavailable');
  expect(base.areaReconciliation.status).toBe('mismatch');
  expect(base.floorLedger).toHaveLength(10);
  expect(trial.floorLedger.flatMap(f=>f.units).filter(u=>u.fitted)).toHaveLength(60);
  expect(new Set(trial.floorLedger.flatMap(f=>f.units).map(u=>u.id)).size).toBe(trial.floorLedger.flatMap(f=>f.units).length);
  expect(base.fit).toMatchObject({units:60,planUnits:64,programGap:4});
  expect(base.fit?.ledger.filter(f=>f.story===1).map(f=>[f.building,f.fitted])).toEqual([['A',6],['B',6]]);
  expect(trial.fit).toMatchObject({units:60,planUnits:95,programGap:35});
  for(const [,x] of plans){
    expect(new Set(x.receipt.receipts.map(r=>r.id)).size).toBe(x.receipt.receipts.length);
    expect(x.receipt.usable).toBe(x.receipt.receipts.filter(r=>r.dimensionAndAisle&&r.tracedAisle).length);
    expect(x.fit?.ledger.every(f=>f.basis==='typical-floor-repeat'||f.basis==='unavailable')).toBe(true);

  }
});
