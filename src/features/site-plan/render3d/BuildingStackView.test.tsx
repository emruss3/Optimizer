// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Element } from '../../../engine/types';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildDrawingScene } from '../scene/buildScene';
import BuildingStackView from './BuildingStackView';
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

describe('building stack shared parking and drawing',()=>{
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
    fireEvent.click(within(dialog).getByText('P1 · Parking',{selector:'button'}));
    expect(within(dialog).getByLabelText('Selected garage plan')).toBeTruthy();
    expect(within(dialog).getByText(/stalls drawn/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Garage stall'),{target:{value:within(dialog).getByLabelText<HTMLSelectElement>('Garage stall').options[1]!.value}});
    fireEvent.click(within(dialog).getByText('Access links',{selector:'button'}));
    expect(within(dialog).getByText(/Selected stall/)).toBeTruthy();
    fireEvent.click(within(dialog).getByText('Section',{selector:'button'}));
    expect(within(dialog).getByLabelText('Building level elevation diagram')).toBeTruthy();
    fireEvent.click(within(dialog).getByText('Back to site',{selector:'button'}));
    expect(onClose).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
