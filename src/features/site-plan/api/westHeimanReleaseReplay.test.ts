import clipping from 'polygon-clipping';
import { polygonArea, type Pt } from '../scene/frame';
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
import { rectangularApartmentSchedule } from '../render3d/rectangularApartmentSchedule';
import { ordinaryIbc2024ReturnStair } from '../render3d/multifamilyFloorRoutes';
import { dischargeProfileStudy } from '../render3d/dischargeProfileStudy';
import { modelSiteDischarge } from '../render3d/siteDischargeStudy';
import { makeTerrain } from '../render3d/terrain';
import { point2274To3857, type ParcelTopo } from './parcelTopo';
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
  return {metrics,road,receipt,fit,gap,strict,floorLedger,areaReconciliation,scene};
}
it('replays the recorded 64-unit case and checks alternative engine layouts without saving or repricing',()=>{
  expect(frontage.length).toBe(1);
  const plans=Object.entries(replay).filter(([id])=>id!=='frontage')
    .map(([id,value])=>[id,screen(value as unknown as MfPlanResponse,id)] as const);
  console.info('West Heiman geometry screens', plans.map(([id,p])=>({id,units:p.metrics?.totalUnits,fit:p.fit?.units,strictEligible:p.strict.eligible,aisleFit:p.strict.geometryPass,floors:p.floorLedger.length,issues:p.floorLedger.reduce((n,f)=>n+(f.area?.issues.length??0),0),unmatchedOpenings:p.floorLedger.flatMap(f=>f.units).reduce((n,u)=>n+u.openingCount-u.elevationOpenings,0),gross:p.areaReconciliation,fitMix:p.fit?.mix})));
  const base=plans.find(([id])=>id==='audited')![1];
  expect(base.metrics).toMatchObject({totalUnits:64,totalBuiltSF:63617,stallsRequired:142});
  // the two islands inside the drive loop (13 and 10 stalls) front on the drive's inner edge: 143 reached, not 120, and
  // the "24.85 ft" break was the gap to the loop's outer edge (NUM-9: a drive's holes are its edges too). The 13-stall
  // island's 14 fitted stalls are usable (60, was 46); 34 pass the screen (was 0 on a third of an inch of aisle).
  expect(base.road).toMatchObject({stallsStriped:143,stallsServed:143});
  expect(base.receipt.usable).toBe(60);
  expect(base.gap).toBeNull();
  const trial=plans.find(([id])=>id==='frontageTrial')![1];
  expect(trial.metrics).toMatchObject({totalUnits:95,totalBuiltSF:71630,stallsRequired:122});
  expect(trial.road.stallsServed).toBe(122);
  expect(trial.receipt.usable).toBe(122);
  expect(trial.gap).toBeNull(); // legacy proximity screen only
  expect(trial.strict).toMatchObject({geometryPass:122,eligible:122,frontage:'mapped-model'});
  expect(trial.strict.connected.length).toBeGreaterThan(0);
  expect(base.strict.eligible).toBe(34); // still far short of the 142 the plan is held to
  expect(trial.floorLedger).toHaveLength(5);
  expect(trial.areaReconciliation).toMatchObject({status:'within-tolerance',target:71630});
  expect(trial.areaReconciliation.modeledSf).toBeCloseTo(71633.893,2);
  expect(base.areaReconciliation.status).toBe('mismatch');
  expect(base.floorLedger).toHaveLength(10);
  expect(trial.floorLedger.flatMap(f=>f.units).filter(u=>u.fitted)).toHaveLength(70);
  expect(new Set(trial.floorLedger.flatMap(f=>f.units).map(u=>u.id)).size).toBe(trial.floorLedger.flatMap(f=>f.units).length);
  // the ground floor gives homes to each lobby, and in the larger building to the leasing office and the amenity
  expect(base.fit).toMatchObject({units:56,planUnits:64,programGap:8});
  expect(base.fit?.ledger.filter(f=>f.story===1).map(f=>[f.building,f.fitted])).toEqual([['A',5],['B',3]]);
  expect(trial.fit).toMatchObject({units:66,planUnits:95,programGap:29});
  for(const [,x] of plans){
    expect(new Set(x.receipt.receipts.map(r=>r.id)).size).toBe(x.receipt.receipts.length);
    expect(x.receipt.usable).toBe(x.receipt.receipts.filter(r=>r.dimensionAndAisle&&r.tracedAisle).length);
    expect(x.fit?.ledger.every(f=>f.basis==='typical-floor-repeat'||f.basis==='ground-floor'||f.basis==='unavailable')).toBe(true);

  }
});


it('authors a separate floor schedule inside the unchanged frontage shell',()=>{
  const trial=screen(replay.frontageTrial as unknown as MfPlanResponse,'frontageTrial');
  const building=trial.scene.buildings[0]!;
  const before=JSON.stringify(building);
  const study=rectangularApartmentSchedule(building,{
    parentRevision:trial.scene.identity.planRevision,
    stair:ordinaryIbc2024ReturnStair,lobbyWidthFt:16,maxHomesPerFloor:14,
  })!;
  expect(study).toBeTruthy();
  expect(JSON.stringify(building)).toBe(before);
  const topo=store['rpc:fn_parcel_topo:553450:'] as ParcelTopo;
  const frame=trial.scene.frame;
  const terrain=makeTerrain(topo,p=>frame.toMeters(point2274To3857(p)))!;
  const exits=study.routes[0]!.stairDoors.flatMap(d=>d.exterior?[d.exterior]:[]);
  const blockers=trial.scene.features.filter(f=>['building','parking','drive'].includes(f.role)).flatMap(f=>f.polygons);
  const dischargeInput={
    parcel:trial.scene.parcel!.polygons, frontage:frontage[0]!.map(p=>frame.toFeet(p)), obstacles:blockers,
    departures:exits,buildingId:building.id,ground:{source:topo.source,grading:null,padsFt:new Map(),
      at:([x,y]:[number,number])=>terrain.outside(x*.3048,y*.3048)>0?null:{existing:terrain.elevationFt(x*.3048,y*.3048),assumed:null}},
  };
  const site=modelSiteDischarge(dischargeInput)!;
  const crossings=modelSiteDischarge({...dischargeInput,obstacles:trial.scene.features
    .filter(f=>['building','parking'].includes(f.role)).flatMap(f=>f.polygons)})!;
  const mirror=rectangularApartmentSchedule(building,{parentRevision:trial.scene.identity.planRevision,
    stair:ordinaryIbc2024ReturnStair,lobbyWidthFt:16,maxHomesPerFloor:14,mirrorBanks:true})!;
  const mirrorExits=mirror.routes[0]!.stairDoors.flatMap(d=>d.exterior?[d.exterior]:[]);
  const mirrorSite=modelSiteDischarge({...dischargeInput,departures:mirrorExits})!;
  expect(mirror.studyId).not.toBe(study.studyId);
  expect(mirror.modeledHomes).toBe(70);
  expect(mirrorSite.verified).toBe(false);
  expect(site.routes.map(r=>r.walkingSurfaceScreen)).toEqual(['no-route','needs-redesign']);
  const drives=trial.scene.features.filter(f=>f.role==='drive').flatMap(f=>f.polygons);
  const noDriveObstacles=trial.scene.features.filter(f=>['building','parking'].includes(f.role)).flatMap(f=>f.polygons);
  const crossingAligned=modelSiteDischarge({...dischargeInput,obstacles:noDriveObstacles,crossingPavement:drives})!;
  const profile=dischargeProfileStudy({
    ...dischargeInput,
    obstacles:noDriveObstacles,drives,
    walks:site.routes.map((r,i)=>({id:r.id,path:r.path.length?r.path:crossingAligned.routes[i]!.path,allowCrossing:!r.path.length})),
  })!;
  expect(profile.verified).toBe(false);
  expect(profile.pricingAllowed).toBe(false);
  expect(profile.routes[0]!.crossing.length).toBeGreaterThan(0);
  expect(profile.routes[1]!.crossing).toEqual([]);
  expect(profile.routes.every(r=>r.sidewalkTie?.landingFt===5&&r.sidewalkTie.publicSidewalkVerified===false)).toBe(true);
  expect(profile.routes[0]!.crossingDetail?.toFt).toBeLessThan(profile.routes[0]!.lengthFt-5);
  const proposedWalks=profile.routes.flatMap(r=>r.strip);
  const drawnStalls=trial.strict.receipts.filter(r=>r.eligible);
  const affected=drawnStalls.filter(r=>proposedWalks.some(w=>clipping.intersection(
    [r.footprint.map(p=>frame.toFeet(p) as Pt)], w).some(p=>polygonArea(p)>.1)));
  expect(affected).toEqual([]);
  expect(drawnStalls).toHaveLength(122);
  const parking=store['rpc:fn_compile_planner_context:553450:multi_family'].solver_brief.parking;
  expect(parking.basis).toBe('per_unit');
  expect(Math.ceil(study.modeledHomes*parking.ratio)).toBe(105);
  expect(profile.routes.every(r=>r.stations.length>1&&r.terrainComplete&&!r.issues.length)).toBe(true);
  expect(profile.routes.every(r=>r.stations[0]!.proposedFt===profile.commonFloorFt)).toBe(true);
  console.info('West Heiman proposed profile',JSON.stringify({threshold:profile.commonFloorFt,
    routes:profile.routes.map(r=>({length:r.lengthFt,tie:r.tieFt,slope:r.maxRunningPct,
      terrain:r.terrainComplete,earthwork:r.largestSampleCutFillFt,crossing:r.crossingDetail,tieDetail:r.sidewalkTie,issues:r.issues}))}));
  expect(site.verified).toBe(false);
  expect(site.routes).toHaveLength(2);
  expect(study.status).toBe('unpriced-concept');
  expect(study.siteDischargeVerified).toBe(false);
  expect(study.targetHomes).toBe(95);
  expect(study.floorAreas.every(a=>a!=null&&!a.issues.length)).toBe(true);
  expect(study.gross.status).toBe('within-tolerance');
  expect(study.unresolvedOpenings).toEqual([]);
  expect(study.units.every(u=>u.fitted&&u.windows>0)).toBe(true);
  expect(study.modeledHomes).toBe(70);
  expect(study.floors.map(f=>f.units.length)).toEqual([14,14,14,14,14]);
  expect(study.floors[0]!.services).toHaveLength(1);
  expect(study.floors.slice(1).every(f=>!f.services.length)).toBe(true);
  expect(study.routes.every(r=>r?.stairDoors.length===2&&r.connectedToBoth===r.unitDoors.length)).toBe(true);
  console.info('West Heiman authored frontage schedule',JSON.stringify({
    studyId:study.studyId,mix:study.units.reduce((m,u)=>(m[u.type]=(m[u.type]??0)+1,m),{} as Record<string,number>),
    floors:study.floors.map(f=>f.units.length),gross:study.gross,stairRoutes:study.routes.map(r=>r?.connectedToBoth),
    longestBranch:study.routes.map(r=>r?.hallEndBranchesFt),exteriorStairDoors:study.routes[0]?.stairDoors.filter(d=>d.exterior).length,
    moduleSf:study.floorAreas.reduce((sum,a)=>sum+(a?.categories.unit??0),0),
    inUnit:study.routes.map(r=>r?.checkUnitTravel().complete), controllingRiseFt:study.controllingRiseFt,
    site:site.routes.map(r=>({screen:r.walkingSurfaceScreen,running:r.maxRunningPct,cross:r.maxCrossPct})),
    crossingDiagnostic:crossings.routes.map(r=>r.walkingSurfaceScreen),
    mirror:mirrorSite.routes.map(r=>({screen:r.walkingSurfaceScreen,running:r.maxRunningPct,cross:r.maxCrossPct})),
  }));
});
