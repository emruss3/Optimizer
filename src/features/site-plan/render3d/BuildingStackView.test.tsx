// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Element } from '../../../engine/types';
import { mfPlanToElements, isSeedFamilyResponse, parcelRingInCanvasMeters, seedFamilyPlanToElements, type MfPlanResponse, type SeedFamilyResponse } from '../api/generateMfPlan';
import { frontageLinesInPlanFrame } from '../api/accessFinding';
import replay from '../api/fixtures/west-heiman-release-replay.json';
import { buildDrawingScene } from '../scene/buildScene';
import BuildingStackView from './BuildingStackView';
import type { ResidentRouteInput } from './residentCirculation';
import { garageReviewLevels, reviewLevelData } from './garageReview';
import { makeGarageReviewOverlay } from './garageReviewOverlay';
import { buildingLevels, buildStackParking, garageOverlaidBy } from './buildingStack';

const loc=(x:number,y:number)=>[x-9680000,y+4330000];
const rect = (x:number,y:number,w:number,h:number) => [loc(x,y),loc(x+w,y),loc(x+w,y+h),loc(x,y+h),loc(x,y)];
const polygon = (id:string,type:Element['type'],coordinates:number[][][],properties:Record<string,unknown>) =>
  ({id,type,name:id,geometry:{type:'Polygon',coordinates},properties,metadata:{source:'ai-generated'}} as Element);
const parcel = rect(0,-40,130,110);
const frontage = [loc(0,-40),loc(130,-40)];
const site = [
  polygon('apartments','building',[rect(2,2,94,48)],{use:'residential', floors:5, residentialLevels:4, overGarage:true}),
  polygon('garage','parking',[rect(0,0,100,54),rect(35,14,8,12)],{structured:true,operable:true,stalls:121,levels:1,belowGradeLevels:1,garageEntries:[loc(25,0)]}),
  polygon('drive','circulation',[rect(20,-40,10,40)],{}),
];
const sceneFor = (elements:Element[]) => buildDrawingScene({parcelId:'123',schemeId:'podium',elements,parcelGeometry:{type:'Polygon',coordinates:[parcel]}})!;

const residentRoute:ResidentRouteInput={
  id:'path-a',garageIndex:-1,buildingId:'apartments',story:2,sharedDatum:true,
  garageDoor:loc(8,7),garageWalk:[loc(8,7),loc(20,7)],
  core:{id:'core-a',kind:'elevator',shaft:{type:'Polygon',coordinates:[rect(18,5,5,5)]},garageLanding:loc(20,7),buildingLanding:loc(20,7)},
  corridor:[loc(20,7),loc(58,7)],unitDoor:loc(58,7),unitLabel:'Unit 201',
};
function residentSite(...routes:ResidentRouteInput[]) {
  return site.map(e=>e.id==='garage'?{...e,properties:{...e.properties,stalls:0,garageResidentRoutes:routes}}:e);
}
describe('building stack shared parking and drawing',()=>{
  it('opens the opt-in frontage study with five drawn floors and preserves the selected revision',()=>{
    // Use the same local parcel reference frame as the recorded release fixture.
    const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8'));
    const geo=(store['rpc:get_parcel_by_id:553450:']??store['rpc:get_parcel_by_id:553450'])[0].geometry;
    const response=replay.frontageTrial as unknown as MfPlanResponse;
    const {elements}=isSeedFamilyResponse(response)?seedFamilyPlanToElements(response,{
      parcelRing:parcelRingInCanvasMeters(geo)!,frontageLines:frontageLinesInPlanFrame(replay.frontage as Parameters<typeof frontageLinesInPlanFrame>[0]),
    }):mfPlanToElements(response);
    const scene=buildDrawingScene({parcelId:553450,schemeId:'frontageTrial',elements,parcelGeometry:geo,
      apartmentBrief:{contextId:'beb8e900-86bd-49c0-ba3c-a9112b1fb829',corridorFt:5.75,coreWidthFt:12,coreLengthFt:25}})!;
    const revision=scene.identity.planRevision;
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:vi.fn(),configurable:true});
    render(<BuildingStackView scene={scene} elements={elements} metrics={null} parcelRing={null} frontageLine={null}
      title="Frontage study" onClose={()=>{}}/>);
    const dialog=within(screen.getByRole('dialog',{hidden:true}));
    expect(dialog.queryByTestId('frontage-apartment-summary')).toBeNull();
    fireEvent.click(dialog.getByText('Study frontage floor schedule',{selector:'button'}));
    const summary=dialog.getByTestId('frontage-apartment-summary');
    expect(summary.textContent).toContain('Unpriced concept');
    expect(summary.textContent).toContain(revision);
    expect(summary.textContent).toContain('70 of 95');
    fireEvent.click(dialog.getByText('Exterior window alignment',{selector:'button'}));
    expect(screen.getByRole('dialog',{hidden:true}).querySelector('[data-facade-floor="5"]')).toBeTruthy();
    fireEvent.click(dialog.getByText('Return to typical floor',{selector:'button'}));
    expect(dialog.queryByTestId('frontage-apartment-summary')).toBeNull();
    expect(scene.identity.planRevision).toBe(revision);
  });
  it('keeps the saved Meharry 52-stall surface baseline out of the garage level list',()=>{
    const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8'));
    const entry=store['rpc:fn_generate_mf_site_plan_v2:488278:multifamily'];
    const {elements,metrics}=seedFamilyPlanToElements((Array.isArray(entry)?entry[0]:entry) as SeedFamilyResponse);
    const scene=buildDrawingScene({parcelId:'488278',schemeId:'saved',elements})!;
    const parking=buildStackParking(scene,elements,metrics,null,null);
    expect(parking.supply.drawnSurface).toBe(52);
    expect(parking.garages).toHaveLength(0);
    expect(buildingLevels(scene.buildings[0]!,null).map(l=>l.kind)).toEqual(['housing','housing','housing','housing']);
  });
  it('pins the portal at grade, caps placed modules to the claim, and avoids hall voids',()=>{
    const scene=sceneFor(site);
    const model=buildStackParking(scene,site,null,parcel,frontage);
    const facility=model.garages[0]!.facility;
    expect(facility.stalls.length).toBeGreaterThan(0);
    expect(facility.stalls.length).toBeLessThanOrEqual(121);
    expect(facility.accessPoints.find(p=>p.kind==='portal')?.connectsLevelIds).toEqual([facility.levels.find(l=>l.index===1)!.id]);
    expect(new Set(facility.stalls.map(s=>s.id)).size).toBe(facility.stalls.length);
    expect(facility.stalls.every(s=>s.footprint?.length===5)).toBeTruthy();
    const [corner0,corner1,corner2]=facility.stalls[0]!.footprint!;
    expect(scene.frame.distanceFt(corner0!,corner1!)).toBeCloseTo(9,2);
    expect(scene.frame.distanceFt(corner1!,corner2!)).toBeCloseTo(18,2);
    expect(facility.stalls.some(s=>s.footprint!.some(([x,y])=>x!>loc(35,14)[0]!&&x!<loc(43,26)[0]!&&y!>loc(35,14)[1]!&&y!<loc(43,26)[1]!))).toBeFalsy();
    const b=scene.buildings[0]!;
    expect(buildingLevels(b,garageOverlaidBy(b,model.garages)).map(l=>l.kind)).toEqual(['parking','parking','housing','housing','housing','housing']);
  });
  it('selects the grade garage plan and changes the diagram without changing the scheme',()=>{
    const scene=sceneFor(site);
    const onClose=vi.fn();
    const show=vi.fn();
    vi.stubGlobal('requestAnimationFrame',vi.fn());
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:show,configurable:true});
    render(<BuildingStackView scene={scene} elements={site} metrics={null} parcelRing={parcel} frontageLine={frontage} title="Podium fixture" onClose={onClose}/>);
    const dialog=screen.getByRole('dialog',{hidden:true});
    expect(show).toHaveBeenCalled();
    expect(within(dialog).getByLabelText('Exploded building with site parking')).toBeTruthy();
    expect(within(dialog).getByLabelText('Selected garage plan')).toBeTruthy();
    const initial=within(dialog).getByLabelText('Exploded building with site parking').getAttribute('data-active-floor');
    expect(initial).toBe('garage-L1');
    expect(within(dialog).getByTestId('active-slab-label').textContent).toBe('P1 · Parking');
    const latest=within(dialog).getByRole('button',{name:'P1 · Parking',hidden:true});
    fireEvent.keyDown(latest,{key:'ArrowDown'});
    expect(within(dialog).getByLabelText('Exploded building with site parking').getAttribute('data-active-floor')).toBe('garage-LB1');
    expect(within(dialog).getByTestId('active-slab-label').textContent).toBe('B1 · Parking');
    expect(dialog.querySelectorAll('[data-stack-level][data-selected="true"]')).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button',{name:'P1 · Parking',hidden:true}));
    expect(within(dialog).getByLabelText('Selected garage plan')).toBeTruthy();
    expect(within(dialog).getByText(/stalls drawn/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Garage stall'),{target:{value:within(dialog).getByLabelText<HTMLSelectElement>('Garage stall').options[1]!.value}});
    fireEvent.click(within(dialog).getByText('Vehicle route',{selector:'button'}));
    expect(within(dialog).getByText(/Selected stall/)).toBeTruthy();
    fireEvent.click(within(dialog).getByText('Section',{selector:'button'}));
    expect(within(dialog).getByLabelText('Building level elevation diagram')).toBeTruthy();
    expect(within(dialog).getByText(/stalls drawn/)).toBeTruthy();
    fireEvent.click(within(dialog).getByText('Back to site',{selector:'button'}));
    expect(onClose).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
  it('shares the authored garage, core, and apartment route between the plan and 3D review',()=>{
    const elements=residentSite(residentRoute);
    const scene=sceneFor(elements);
    const model={...buildStackParking(scene,elements,null,parcel,frontage),key:'test',contextId:'active',frontageLine:frontage,frontageSource:'mapped' as const};
    const b1=garageReviewLevels(model).find(x=>x.level.index===-1)!;
    const report=reviewLevelData(b1);
    expect(report.residentRoute?.complete).toBe(true);
    const movedDoor=sceneFor(residentSite({...residentRoute,unitDoor:loc(59,7)}));
    expect(movedDoor.identity.planRevision).not.toBe(scene.identity.planRevision);
    expect(report.residentRoute?.segments.map(s=>s.kind)).toEqual(['garage walk','core transfer','residential corridor']);
    expect(report.residentRoute?.segments[1]?.points.map(p=>p.zFt)).toEqual([-10,14]);
    expect(report.residentRoute?.coreKind).toBe('elevator');
    const overlay=makeGarageReviewOverlay(b1,p=>scene.frame.toMeters(p),0);
    expect(overlay.group.getObjectByName('resident-walk')).toBeTruthy();
    expect(overlay.group.getObjectByName('resident-core')).toBeTruthy();
    expect(overlay.group.getObjectByName('resident-break')).toBeUndefined();
    overlay.dispose();
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:vi.fn(),configurable:true});
    render(<BuildingStackView scene={scene} elements={elements} metrics={null} parcelRing={parcel} frontageLine={frontage} reviewModel={model} title="Modeled arrival" onClose={()=>{}}/>);
    const dialog=within(screen.getByRole('dialog',{hidden:true}));
    fireEvent.click(dialog.getByRole('button',{name:'B1 · Parking',hidden:true}));
    expect(dialog.getByTestId('recorded-core-stack')).toBeTruthy();
    expect(dialog.getByTestId('recorded-core-landing').textContent).toBe('Elevator landing');
    fireEvent.click(dialog.getByText('Resident route',{selector:'button'}));
    expect(dialog.getByTestId('stack-resident-route')).toBeTruthy();
    fireEvent.click(dialog.getByText('Show residential arrival',{selector:'button'}));
    expect(dialog.getByTestId('stack-resident-route')).toBeTruthy();
    expect(dialog.getByText(/Modeled route to Unit 201/)).toBeTruthy();
  });
  it('puts the missing-door marker on the destination floor rather than the garage',()=>{
    const {unitDoor:_door,unitLabel:_label,...partial}=residentRoute;
    const elements=residentSite(partial);
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:vi.fn(),configurable:true});
    render(<BuildingStackView scene={sceneFor(elements)} elements={elements} metrics={null} parcelRing={parcel} frontageLine={frontage} title="Incomplete arrival" onClose={()=>{}}/>);
    const dialog=within(screen.getByRole('dialog',{hidden:true}));
    fireEvent.click(dialog.getByRole('button',{name:'B1 · Parking',hidden:true}));
    fireEvent.click(dialog.getByText('Resident route',{selector:'button'}));
    expect(dialog.queryByTestId('stack-resident-gap')).toBeNull();
    fireEvent.click(dialog.getByText('Show residential arrival',{selector:'button'}));
    expect(dialog.getByText(/apartment door is not modeled/,{selector:'p'})).toBeTruthy();
    expect(dialog.getByTestId('stack-resident-gap')).toBeTruthy();
  });
  it('marks the start of a void crossing and distinguishes a missing inter-floor datum',()=>{
    const crossVoid={...residentRoute,id:'void',garageDoor:loc(25,20),garageWalk:[loc(25,20),loc(56,20)]};
    const datum={...residentRoute,id:'datum',sharedDatum:false};
    const elements=residentSite(crossVoid,datum);
    const scene=sceneFor(elements);
    const data=buildStackParking(scene,elements,null,parcel,frontage).garages[0]!;
    const routes=data.residentRoutes[data.facility.levels.find(l=>l.index===-1)!.id]!;
    expect(routes.find(r=>r.id==='void')?.gap?.at.x).toBeCloseTo(loc(35,20)[0]!,4);
    const r=routes.find(r=>r.id==='datum')!;
    expect(r.status).toMatch(/shared datum/);
    expect(r.segments).toHaveLength(1);
    expect(r.complete).toBe(false);
  });

});

it('shows the compact design floor by floor without substituting it for the typical floor or revision', () => {
  const elements=[polygon('block','building',[rect(2,2,40,25)],{use:'residential',floors:4})];
  const scene=sceneFor(elements);
  const building=scene.buildings[0]!;
  const measured: typeof building.polygons = [[[[0,0],[120.27,0],[120.27,67.3],[0,67.3],[0,0]]]];
  const mix=[
    {type:'studio',count:5,avgSqft:524}, {type:'1br',count:21,avgSqft:695},
    {type:'2br',count:8,avgSqft:1097}, {type:'3br',count:1,avgSqft:1501},
  ];
  const studyScene={...scene,buildings:[{...building,polygons:measured,unitMix:mix}]};
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:vi.fn(),configurable:true});
  render(<BuildingStackView scene={studyScene} elements={elements} metrics={null} parcelRing={parcel} frontageLine={frontage} title="Option 20 dimensions" onClose={()=>{}}/>);
  const scope=within(screen.getByRole('dialog',{hidden:true}));
  expect(scope.getByLabelText('Representative residential floor plan')).toBeTruthy();
  fireEvent.click(scope.getByText('Study individual floors',{selector:'button'}));
  expect(scope.getByLabelText('Compact residential floor study')).toBeTruthy();
  expect(scope.getByTestId('compact-apartment-summary').textContent).toContain('Floor 1 · 8 room fits');
  expect(scope.getByTestId('compact-apartment-summary').textContent).toContain('31 of 35');
  fireEvent.click(scope.getByRole('button',{name:'R2 · Apartments',hidden:true}));
  expect(scope.getByTestId('compact-apartment-summary').textContent).toContain('Floor 2 · 7 room fits');
  expect(scope.getByText(`Revision ${scene.identity.planRevision}`)).toBeTruthy();
  fireEvent.click(scope.getByText('Return to typical floor',{selector:'button'}));
  expect(scope.getByLabelText('Representative residential floor plan')).toBeTruthy();
  expect(scope.queryByTestId('compact-apartment-summary')).toBeNull();
  fireEvent.click(scope.getByText('Study individual floors',{selector:'button'}));
  fireEvent.click(scope.getByText('Test wraparound 2-beds',{selector:'button'}));
  expect(scope.getByTestId('compact-apartment-summary').textContent).toContain('33 of 35');
  expect(scope.getByTestId('apartment-egress-evidence').textContent).toContain('Exit discharge to public way');
  fireEvent.click(scope.getByText('Separate mix and egress study',{selector:'button'}));
  expect(scope.getByTestId('apartment-recovery-release').textContent).toMatch(/35 unit entries.*unverified/);
  fireEvent.click(scope.getByText('Draw unit doors to stairs',{selector:'button'}));
  expect(scope.getByLabelText('Draft door-to-stair routes')).toBeTruthy();
  fireEvent.click(scope.getByText('Separate mix and egress study',{selector:'button'}));

  const interior=scope.getByLabelText('Compact residential floor study');
  const ids=[...interior.querySelectorAll('[data-plan-aperture]')].map(w=>w.getAttribute('data-plan-aperture'));
  fireEvent.click(scope.getByText('Exterior window alignment',{selector:'button'}));
  const facade=scope.getByLabelText('Apartment exterior window alignment');
  const outside=[...facade.querySelectorAll('[data-facade-floor="2"] [data-aperture]')].map(w=>w.getAttribute('data-aperture'));
  expect(ids.length).toBeGreaterThan(3);
  expect(outside.sort()).toEqual(ids.sort());
});
