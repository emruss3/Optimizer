import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { buildDrawingScene } from '../scene/buildScene';
import { buildStackParking } from './buildingStack';
import { makeGarageReviewOverlay } from './garageReviewOverlay';
import type { ResidentRouteInput } from './residentCirculation';
import figure from './__fixtures__/west-end-residential-liner-route.json';

const origin=createGroundFrame(-9666000,4324000);
const xy=(p:number[])=>origin.fromFeet([p[0]!*figure.feetPerPixel,-p[1]!*figure.feetPerPixel]);
const ring=(p:number[][])=>p.map(xy);
const route:ResidentRouteInput={
  id:'vestibule-527',garageIndex:1,buildingId:'south-liner',story:1,sharedDatum:true,connection:'same-level',
  garageDoor:xy(figure.garageDoor),garageWalk:ring(figure.garageWalk),corridor:ring(figure.corridor),unitDoor:xy(figure.unitDoor),unitLabel:figure.unitLabel,
};
function replay(r:ResidentRouteInput) {
  const elements=[
    {id:'garage',type:'parking',geometry:{type:'Polygon',coordinates:[ring(figure.garageSlab)]},properties:{structured:true,operable:true,levels:1,garageResidentRoutes:[r]}},
    {id:'south-liner',type:'building',geometry:{type:'Polygon',coordinates:[ring(figure.liner)]},properties:{use:'residential',floors:2}},
  ] as Element[];
  const scene=buildDrawingScene({parcelId:'west-end-local-sheet-trace',schemeId:'2018SP-070-001',elements})!;
  const {facility,feature,residentRoutes}=buildStackParking(scene,elements,null,null,null).garages[0]!;
  const level=facility.levels[0]!;
  return {scene,facility,level,garageId:feature.id,residentRoutes:residentRoutes[level.id]!};
}
describe('West End Residential · sourced preliminary podium trace',()=>{
  it('connects the +527 west garage door to the liner apartment without adding a vertical core transfer',()=>{
    const result=replay(route);
    const r=result.residentRoutes[0]!;
    expect(r.status).toContain(figure.unitLabel);
    expect(r.complete).toBe(true);
    expect(r.segments.map(s=>s.kind)).toEqual(['garage walk','residential corridor']);
    expect(r.segments.every(s=>s.points.every(p=>p.zFt===0))).toBe(true); // datum is locally reset at +527.
    const distance=r.segments.reduce((ft,s)=>ft+s.points.slice(1).reduce((d,b,i)=>{
      const a=s.points[i]!;
      return d+result.scene.frame.distanceFt([a.x,a.y],[b.x,b.y]);
    },0),0);
    expect(distance).toBeGreaterThan(45);
    expect(distance).toBeLessThan(60);
    const overlay=makeGarageReviewOverlay(result,origin.toMeters,0);
    expect(overlay.group.getObjectByName('resident-walk')).toBeTruthy();
    expect(overlay.group.getObjectByName('resident-core')).toBeUndefined();
    overlay.dispose();
  });
  it('refuses to reinterpret the same-level route as a trip to the floor above',()=>{
    const result=replay({...route,story:2});
    const r=result.residentRoutes[0]!;
    expect(r.complete).toBe(false);
    expect(r.gap?.reason).toMatch(/floor elevations differ/);
    expect(r.segments.map(s=>s.kind)).toEqual(['garage walk']);
  });
});
