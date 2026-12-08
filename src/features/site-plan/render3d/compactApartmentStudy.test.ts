import { expect, it } from 'vitest';
import clipping from 'polygon-clipping';
import { roomWindowAccess, wrappedTwoBedroom } from './wrappedTwoBedroom';
import { apartmentWindowElevations, floorWindowSpans } from './apartmentWindowElevation';
import { polygonArea, type Pt } from '../scene/frame';
import type { SceneBuilding } from '../scene/types';
import { buildingHeight } from '../scene/heights';
import meharryOption20 from '../code/__fixtures__/meharry-option20-egress.json';
import { compactApartmentRecoveryStudy, compactApartmentStudy } from './compactApartmentStudy';
import { apartmentMixTrials } from '../code/apartmentRecovery';

const mix = [
  { type: 'studio', count: 5, avgSqft: 524 }, { type: '1br', count: 21, avgSqft: 695 },
  { type: '2br', count: 8, avgSqft: 1097 }, { type: '3br', count: 1, avgSqft: 1501 },
];
function plate(w = 120.27, d = 67.30, angle = 0): SceneBuilding {
  const rotate = ([x,y]: Pt): Pt => [130 + x*Math.cos(angle) - y*Math.sin(angle), 65 + x*Math.sin(angle) + y*Math.cos(angle)];
  return {
    id: 'meharry-measured-envelope', use: 'apartments', floors: { value: 4 }, parkingLevels: 0, height:buildingHeight('apartments',4),
    polygons: [[([[0,0],[w,0],[w,d],[0,d],[0,0]] as Pt[]).map(rotate)]], unitMix: mix,
  } as SceneBuilding;
}

it('tests the measured Option 20 dimensions without substituting a different program', () => {
  const base = plate();
  const study = compactApartmentStudy(base)!;
  expect(study.target).toBe(35);
  expect(study.floors).toHaveLength(4);
  expect(study.fitted).toBe(31);
  expect(study.frontageRequiredFt - study.frontageAvailableFt).toBeGreaterThan(70);
  expect(study.schedule.map(m => m.target)).toEqual([5,21,8,1]);
  expect(study.schedule.every(r=>r.fit <= r.target)).toBe(true);
  expect(study.floors.map(p=>p.services.length)).toEqual([1,0,0,0]);
  expect(study.floors.every(p=>p.cores===study.floors[0]!.cores)).toBe(true);
  expect(study.floors[0]!.units.map(u=>u.type)).not.toEqual(study.floors[1]!.units.map(u=>u.type));
  expect(study.schedule.map(m => m.fit)).toEqual([5,21,4,1]);
  expect(study.floors.map(f=>f.units.length)).toEqual([8,7,8,8]);
  expect(study.floors.flatMap(f=>f.units).every(u=>u.fit&&polygonArea([u.ring])>=mix.find(m=>m.type===u.type)!.avgSqft)).toBe(true);
  expect(compactApartmentStudy(base)).toBe(study);
  expect(base.unitMix).toBe(mix);
});

it('passes the exact mix on a larger rectangular plate and gives identical counts when rotated', () => {
  const larger=compactApartmentStudy(plate(138,67.30))!;
  expect(larger.fitted).toBe(35);
  expect(larger.schedule.map(r=>r.fit)).toEqual([5,21,8,1]);
  expect(compactApartmentStudy(plate(138,67.30,.64))!.schedule).toEqual(larger.schedule);
  expect(larger.unassignedSf).toBeGreaterThan(0);
});

it('does not invent geometry for holes, podium stories or missing area', () => {
  const b=plate();
  const p=b.polygons[0]![0]!;
  expect(compactApartmentStudy({...b,polygons:[[p, [[143,81],[150,81],[150,100],[143,81]]]]})).toBeNull();
  expect(compactApartmentStudy({...b,parkingLevels:1})).toBeNull();
  expect(compactApartmentStudy({...b,unitMix:[{...mix[0]!,avgSqft:0}]})).toBeNull();
});


it('test fits lift wraps inside Option 20 without double-counting the wing as a second unit', () => {
  const model=compactApartmentStudy(plate(),true)!;
  const wraps=model.floors.flatMap(f=>f.units.filter(u=>u.fit?.perimeter));
  expect(model.fitted).toBe(33);
  expect(model.wrapped).toBe(4);
  expect(model.schedule.map(x=>x.fit)).toEqual([5,21,6,1]);
  expect(model.floors.map(f=>f.units.length)).toEqual([6,9,9,9]);
  expect(model.wrapped).toBe(wraps.length);
  expect(wraps.every(u=>u.fit?.windows?.length===3&&u.fit.roomRects.filter(r=>r.kind==='bed').length===2)).toBe(true);
  expect(model.floors.every(f=>f.units.filter(u=>u.fit?.perimeter).length<=1)).toBe(true);
  expect(model.schedule.every(r=>r.fit<=r.target)).toBe(true);
  const elevations=apartmentWindowElevations(model.floors);
  for (const [story,f] of model.floors.entries()) {
    const close=(ring:Pt[])=>[[...ring,ring[0]!]];
    for (const a of f.units.filter(u=>u.fit?.perimeter)) {
      for (const ring of [...f.cores,...f.services,...f.units.filter(u=>u!==a).map(u=>u.ring)])
        expect(clipping.intersection(close(a.ring),close(ring)).some(p=>polygonArea(p)>.001)).toBe(false);
      expect(polygonArea([a.ring])).toBeGreaterThanOrEqual(1097);
      const access=roomWindowAccess(a.fit!);
      expect(access.map(r=>r.kind).sort()).toEqual(['bed','bed','living']);
      expect(access.every(r=>!!r.window)).toBe(true);
      expect(new Set(access.map(r=>r.window)).size).toBe(3);
    }
    const inPlan=floorWindowSpans(f).filter(o=>o.wrapped).map(o=>o.key).sort();
    const outside=elevations.flatMap(e=>e.byFloor[story]!).filter(o=>o.wrapped).map(o=>o.key).sort();
    expect(inPlan).toHaveLength(3);
    expect(outside).toEqual(inPlan);
  }
});

it('rejects an interior-only wing and a wing that overlaps the shaft', () => {
  const outer: Pt[] = [[0,-7],[41,-7],[41,31],[0,31],[0,-7]];
  const input = { bodyWidth:25,depth:31,wingWidth:16,wingDepth:21,toFloor:(p:Pt)=>p,
    footprint:[[outer]],corridors:[[[-2,-3],[43,-3]]] as [Pt,Pt][],
    corridorFt:6,reserved:[],areaSf:1097 };
  expect(wrappedTwoBedroom(input)).not.toBeNull();
  const extended: Pt[] = [[0,-7],[41,-7],[41,34],[26,34],[26,31],[0,31],[0,-7]];
  expect(wrappedTwoBedroom({...input,footprint:[[extended]]})).toBeNull();
  expect(wrappedTwoBedroom({...input,reserved:[[[25,0],[41,0],[41,12],[25,12]]]})).toBeNull();
  expect(wrappedTwoBedroom({...input,wingWidth:9})).toBeNull();
});

it('tries count-preserving mixes from the generic search at the measured envelope', ()=>{
  const b=plate();
  const target=Object.fromEntries(mix.map(m=>[m.type,m.count]));
  const variants=apartmentMixTrials(target,{
    '3br':{min:1,max:1}, '2br':{min:4,max:8}, 'studio':{min:5,max:9}, '1br':{min:21,max:26},
  },4,45);
  const studies=variants.map(m=>compactApartmentStudy({...b,unitMix:mix.map(x=>({...x,count:m[x.type]!}))},true)!);
  expect(studies.every(s=>s.target===35&&s.schedule[3]!.target===1)).toBe(true);
  expect(studies.find(s=>s.fitted===35)?.schedule.map(m=>m.fit)).toEqual([8,22,4,1]);
  expect(compactApartmentStudy(plate(130),true)?.fitted).toBe(34);
  expect(compactApartmentStudy(plate(132),true)?.schedule.map(m=>m.fit)).toEqual([5,21,8,1]);
});

it('drafts two routes from all 35 unit entries for an immutable separate Meharry mix study',()=>{
  const original={...plate(),polygons:[[meharryOption20.footprint.map(([x,y]):Pt=>[x!,y!])]]};
  const candidate=compactApartmentRecoveryStudy(original,meharryOption20.revision)!;
  expect(candidate.id).toContain('7328defd');
  expect(candidate.mix).toEqual({studio:8,'1br':22,'2br':4,'3br':1});
  expect(candidate.study.doorRoutes.reduce((n,f)=>n+(f?.connectedToBoth??0),0)).toBe(35);
  expect(candidate.study.doorRoutes.every(f=>f?.stairDoors.every(d=>d.dimensions.riserIn<=7&&d.flights.length===2))).toBe(true);
  expect(candidate.study.doorRoutes.every(f=>f?.network.publicWays.length===0&&f.verified===false)).toBe(true);
  expect(original.unitMix).toBe(mix);
});

it('audits the 35-unit alternate in the captured Meharry plate from occupiable-room corners',()=>{
  const original={...plate(),polygons:[[meharryOption20.footprint.map(([x,y]):Pt=>[x!,y!])]]};
  const candidate=compactApartmentRecoveryStudy(original,meharryOption20.revision)!;
  const review=candidate.study.doorRoutes.map(f=>f!.checkUnitTravel());
  expect(review.map(f=>f.complete)).toEqual([9,9,9,8]);
  expect(review.reduce((n,r)=>n+r.interior.length,0)).toBe(35);
  expect(candidate.study.doorRoutes[0]!.stairDoors.filter(s=>!!s.exterior)).toHaveLength(2);
  expect(candidate.study.doorRoutes.slice(1).every(f=>f?.stairDoors.every(s=>s.exterior===null))).toBe(true);
});

it('drafts each floor at its own base and refuses to invent missing or invalid story elevations',()=>{
  const original=plate(138);
  const withTops=(levelsFt:number[]):SceneBuilding=>({
    ...original,height:{...original.height!,levelsFt},
  });
  const study=compactApartmentStudy(withTops([12,22,32,48]))!;
  expect(study.doorRoutes.map(f=>[...new Set(f?.network.nodes.map(n=>n.at[2]))])).toEqual([[0],[12],[22],[32]]);
  for(const invalid of [[0,12,22,32],[12,22],[12,22,22,48],[12,NaN,32,48]]){
    expect(compactApartmentStudy(withTops(invalid))!.doorRoutes).toEqual([null,null,null,null]);
  }
});
