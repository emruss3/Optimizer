import { expect, it } from 'vitest';
import { frontGarden, layeredFrontGarden } from './frontGarden';
import type { ApproachAnchor } from './streetDetails';

const ring = (x: number, y: number, w: number, h: number) => [[x, y], [x+w, y], [x+w, y+h], [x, y+h], [x, y]];
const lot = ring(0, 0, 8, 13);
const entry: ApproachAnchor = { id: '1', building: 'B', kind: 'walk', threshold: [4, 4, 0.3], connection: [4, 1, 0], facing: [0, -1] };
const homes = new Set(['B']);
const home = ring(1, 4, 6, 8);
it('puts low plants on clear ground on both sides of a known entry', () => {
  const planted = frontGarden([entry], homes, [lot], [[home]], [{ path: [[4, 0], [4, 4]], widthM: 1.1 }]);
  expect(planted).toHaveLength(2);
  expect(planted.some(([x]) => x < 4) && planted.some(([x]) => x > 4)).toBe(true);
  expect(planted.every(([x, y, r]) => Math.abs(x - 4) > 0.55 + r * 2 && y < 4 - r * 2)).toBe(true);
});
it('omits plantings on a driveway or hazard, outside its lot, and for unassigned pads and garage entries', () => {
  expect(frontGarden([entry], homes, [lot], [[ring(0, 0, 8, 4)]], [])).toEqual([]);
  expect(frontGarden([entry], homes, [ring(3, 0, 2, 13)], [[home]], [])).toEqual([]);
  expect(frontGarden([entry], new Set(), [lot], [[home]], [])).toEqual([]);
  expect(frontGarden([{ ...entry, kind: 'apron' }], homes, [lot], [[home]], [])).toEqual([]);
});

it('layers small ornamental plants on wider frontages without obstructing the walk or a driveway', () => {
  const broad = ring(-2,-1,12,14);
  const walk = { path: [[4,0],[4,4]], widthM: 1.1 };
  const driveway = ring(6.6,-1,3.4,5);
  const layout = layeredFrontGarden([entry],homes,[broad],[[home],[driveway]],[walk]);
  expect(layout.some(p => p.kind === 'perennial')).toBe(true);
  expect(layout.some(p => p.kind === 'shrub')).toBe(true);
  for (const {spot:[x,y,r]} of layout) {
    expect(Math.abs(x-4)).toBeGreaterThan(.55+2*r);
    expect(x+2*r).toBeLessThan(6.6);
    expect(y-2*r).toBeGreaterThan(-1);
    expect(y+2*r).toBeLessThan(4);
  }
  expect(layeredFrontGarden([entry],homes,[ring(3,0,2,13)],[[home]],[walk])).toEqual([]);
  expect(layeredFrontGarden([entry],homes,[broad],[[ring(-2,-1,12,5)]],[walk])).toEqual([]);
});
