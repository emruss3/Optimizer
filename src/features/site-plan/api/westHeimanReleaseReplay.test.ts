import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
import { frontageLinesInPlanFrame } from './accessFinding';
import { mfPlanToElements, seedFamilyPlanToElements, isSeedFamilyResponse, parcelRingInCanvasMeters, type MfPlanResponse } from './generateMfPlan';
import { accessBreak, collectDrives, mfAccessSummary } from './mfAccess';
import { stallTakeoff, surfaceBayChecks } from './stallTakeoff';
import { buildDrawingScene } from '../scene/buildScene';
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
  return {metrics,road,receipt,fit,gap};
}
it('replays the recorded 64-unit case and checks alternative engine layouts without saving or repricing',()=>{
  expect(frontage.length).toBe(1);
  const plans=Object.entries(replay).filter(([id])=>id!=='frontage')
    .map(([id,value])=>[id,screen(value as unknown as MfPlanResponse,id)] as const);
  const base=plans.find(([id])=>id==='audited')![1];
  expect(base.metrics).toMatchObject({totalUnits:64,totalBuiltSF:63617,stallsRequired:142});
  expect(base.road).toMatchObject({stallsStriped:143,stallsServed:120});
  expect(base.receipt.usable).toBe(46);
  expect(base.gap?.gapFt).toBeCloseTo(24.85,1);
  const trial=plans.find(([id])=>id==='frontageTrial')![1];
  expect(trial.metrics).toMatchObject({totalUnits:95,totalBuiltSF:71630,stallsRequired:122});
  expect(trial.road.stallsServed).toBe(122);
  expect(trial.receipt.usable).toBe(122);
  expect(trial.gap).toBeNull();
  expect(base.fit).toMatchObject({units:60,planUnits:64,programGap:4});
  expect(base.fit?.ledger.filter(f=>f.story===1).map(f=>[f.building,f.fitted])).toEqual([['A',6],['B',6]]);
  expect(trial.fit).toMatchObject({units:60,planUnits:95,programGap:35});
  for(const [,x] of plans){
    expect(new Set(x.receipt.receipts.map(r=>r.id)).size).toBe(x.receipt.receipts.length);
    expect(x.receipt.usable).toBe(x.receipt.receipts.filter(r=>r.dimensionAndAisle&&r.tracedAisle).length);
    expect(x.fit?.ledger.every(f=>f.basis==='typical-floor-repeat'||f.basis==='unavailable')).toBe(true);

  }
});
