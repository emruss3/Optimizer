import {expect,it} from 'vitest';
import type { Pt } from '../scene/frame';
import type { ScenePolygons } from '../scene/types';
import {dischargeProfileStudy} from './dischargeProfileStudy';

const box=(x:number,y:number,w:number,h:number):ScenePolygons=>[[[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]]];
const input={
  walks:[{id:'west',path:[[20,40],[20,0]] as Pt[],allowCrossing:true},
    {id:'east',path:[[45,40],[45,0]] as Pt[],allowCrossing:false}],
  parcel:box(0,0,60,50),frontage:[[0,0],[60,0]] as Pt[],obstacles:[] as ScenePolygons,
  drives:box(10,12,21,5),buildingId:'building',
  ground:{source:'fixture',grading:null,padsFt:new Map<string,number>(),at:([,y]:Pt)=>({existing:400+y*.025,assumed:null})},
};

it('draws only the portion of the nominal walk that actually occupies the drive',()=>{
  const result=dischargeProfileStudy(input)!;
  expect(result.commonFloorFt).toBe(401);
  expect(result.routes.map(r=>r.crossing.length)).toEqual([1,0]);
  expect(result.routes.every(r=>r.issues.length===0&&r.maxRunningPct!<=4.5)).toBe(true);
  expect(result.routes.every(r=>r.stations.at(-1)?.proposedFt===400)).toBe(true);
  expect(result).toMatchObject({verified:false,pricingAllowed:false});
});
it('reports conflicts with other pavement, stalls or missing terrain rather than making a verified path',()=>{
  const conflict=dischargeProfileStudy({...input,obstacles:box(17,25,6,3),drives:box(10,12,42,5)})!;
  expect(conflict.routes[0]!.issues).toContain('Walk strip overlaps a building, stall or site hold');
  expect(conflict.routes[1]!.issues).toContain('Unexpected drive overlap');
  const noGround=dischargeProfileStudy({...input,ground:null})!;
  expect(noGround.commonFloorFt).toBeNull();
  expect(noGround.routes.every(r=>r.maxRunningPct==null)).toBe(true);
});
