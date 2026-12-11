import {describe,expect,it} from 'vitest';
import {LineSegments} from 'three';
import type {Element} from '../../../engine/types';
import {parkingFacilityFromElements} from '../api/parkingFacility';
import {readGarageRamps} from '../api/garageGeometry';
import {makeGarageReviewOverlay} from './garageReviewOverlay';
import {reviewLevelData} from './garageReview';

const X=-9661500,Y=4325350;
const p=(x:number,y:number)=>[X+x,Y+y];
const poly=(x1:number,y1:number,x2:number,y2:number)=>({type:'Polygon' as const,coordinates:[[p(x1,y1),p(x2,y1),p(x2,y2),p(x1,y2),p(x1,y1)]]});
const el=(id:string,type:Element['type'],geometry:ReturnType<typeof poly>,properties:Record<string,unknown>)=>({id,type,name:id,geometry,properties,metadata:{source:'ai-generated'}} as Element);
const parking={
  structured:true,operable:true,stalls:210,levels:1,belowGradeLevels:1,groundLevelStalls:85,belowGradeStallsPerLevel:125,
  garageEntries:[p(0,34)],
};
const compute=(extra:Record<string,unknown>={})=>parkingFacilityFromElements([
  el('garage','parking',poly(0,0,110,90),{...parking,...extra}),
  el('entrance','circulation',poly(-23,30,0,39),{}),
],{layout:'connected',parcelRing:poly(-23,-10,120,100).coordinates[0]!,frontageLines:[[p(-23,-10),p(-23,100)]],planRevision:'same-revision'})!;
const offRight=poly(84,52,101,71);
const overlapsBox=(footprint:number[][],box:ReturnType<typeof poly>)=>{
  const a=footprint.map(q=>q[0]!), b=footprint.map(q=>q[1]!);
  const c=box.coordinates[0]!.map(q=>q[0]!), d=box.coordinates[0]!.map(q=>q[1]!);
  return Math.min(Math.max(...a),Math.max(...c))-Math.max(Math.min(...a),Math.min(...c))>.01
    &&Math.min(Math.max(...b),Math.max(...d))-Math.max(Math.min(...b),Math.min(...d))>.01;
};
describe('shared garage review geometry',()=>{
  it('puts the curb marker on mapped frontage and does not treat absent ramps as basement access',()=>{
    const f=compute();
    const curb=f.accessPoints.find(a=>a.kind==='curb')!;
    expect(curb.atFt?.x).toBe(X-23);
    expect(f.ramps.length).toBeGreaterThan(0);
    expect(f.ramps[0]!.lowerLandingFt).not.toBeNull();
    expect(f.ramps[0]!.upperLandingFt).not.toBeNull();
    const b=f.levels.find(l=>l.index===-1)!;
    expect(reviewLevelData({level:b,facility:f,garageId:'garage'}).status).not.toMatch(/No modeled ramp/);
  });
  it('reserves authored ramp and core geometry and draws the same level in 3D',()=>{
    const f=compute({
      garageRamps:[{fromIndex:-1,toIndex:1,widthFt:14,centerline:[p(27,36),p(59,36)]}],
      garageReservations:[{kind:'core',floorIndex:-1,polygon:offRight}],
    });
    const ramp=f.ramps[0]!;
    expect(ramp.lowerLandingFt?.zFt).toBe(-10);
    expect(ramp.upperLandingFt?.zFt).toBe(0);
    expect(ramp.gradePct).toBeGreaterThan(0);
    const b=f.levels.find(l=>l.index===-1)!;
    expect(b.candidateStalls).toBe(125);
    expect(f.stalls.filter(s=>s.levelId===b.id).every(s=>!overlapsBox(s.footprint!,offRight))).toBe(true);
    const authored=readGarageRamps([{fromIndex:-1,toIndex:1,widthFt:14,centerline:[p(27,36),p(59,36)]}],f.levels,[]);
    expect(authored).toHaveLength(1);
    expect(f.stalls.every(s=>authored[0]!.footprints.every(r=>!overlapsBox(s.footprint!,r)))).toBe(true);
    const overlay=makeGarageReviewOverlay({level:b,facility:f,garageId:'garage'},q=>[q[0]!-X,q[1]!-Y],4);
    const lines=overlay.group.getObjectByName('stalls') as LineSegments;
    expect(lines.geometry.attributes.position!.getZ(0)).toBeCloseTo(4-3.048+.08,4);
    expect(overlay.group.getObjectByName('reserved')).toBeTruthy();
    expect(overlay.group.getObjectByName('ramps')).toBeTruthy();
    overlay.dispose();
  });
  it('rejects a ramp through a core or outside the garage instead of seeding reachability',()=>{
    for(const centerline of [[p(93,42),p(93,80)],[p(30,30),p(130,30)]]){
      const f=compute({
        garageReservations:[{kind:'core',floorIndex:-1,polygon:offRight}],
        garageRamps:[{fromIndex:-1,toIndex:1,widthFt:16,centerline}],
      });
      expect(f.ramps).toHaveLength(0);
      expect(f.counts.unknown.some(s=>s.includes('do not fit'))).toBe(true);
    }
  });
});
