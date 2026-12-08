import { expect, it } from 'vitest';
import { polygonArea, type Pt } from '../scene/frame';
import type { SceneBuilding } from '../scene/types';
import { compactApartmentStudy } from './compactApartmentStudy';

const mix = [
  { type: 'studio', count: 5, avgSqft: 524 }, { type: '1br', count: 21, avgSqft: 695 },
  { type: '2br', count: 8, avgSqft: 1097 }, { type: '3br', count: 1, avgSqft: 1501 },
];
function plate(w = 120.27, d = 67.30, angle = 0): SceneBuilding {
  const rotate = ([x,y]: Pt): Pt => [130 + x*Math.cos(angle) - y*Math.sin(angle), 65 + x*Math.sin(angle) + y*Math.cos(angle)];
  return {
    id: 'meharry-measured-envelope', use: 'apartments', floors: { value: 4 }, parkingLevels: 0,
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

