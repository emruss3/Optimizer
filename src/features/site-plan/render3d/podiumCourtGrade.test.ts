/** 1023 21st Ave N (owner, 12-09): "You can have an open podium, but then you can't have the pool just floating in the air,
 *  and the entire inside area needs to be graded." The at-grade court is one level terrace at its building's floor, and the
 *  pool deck in it stands on that level. */
import { expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { gradeMassingSite, type Terrain } from './terrain';

const frame = createGroundFrame(-9662400, 4317000);
const poly = (id: string, name: string, type: Element['type'], ring: number[][], properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [ring.map(p => frame.fromFeet(p as [number, number]))] },
} as Element);
const rect = (x: number, y: number, w: number, d: number) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]];

it('levels the open podium court with its building and stands the pool deck on it', () => {
  // a C-shaped wrap round a 160 x 120 ft court, open to the south
  const wrap = [[0, 0], [60, 0], [60, 180], [220, 180], [220, 0], [280, 0], [280, 240], [0, 240], [0, 0]];
  const data = buildMassingData([
    poly('bldg', 'Apartments · 5 stories', 'building', wrap, { floors: 5 }),
    poly('court', 'Courtyard at grade', 'greenspace', rect(60, 20, 160, 160), { role: 'at_grade_courtyard', atGrade: true }),
    poly('pool', 'Pool deck', 'building', rect(110, 80, 60, 40), { use: 'amenity', outdoor: true, outdoorUse: 'pool', poolLevel: 'grade', floors: 1 }),
  ], {});
  // the ground falls 4 m across the site
  const survey: Terrain = { heightAt: (x: number) => -x * 0.05, outside: () => 0, zeroFt: 500, elevationFt: (x: number) => 500 - x * 0.05 / 0.3048, source: 'test', samples: 1, rangeFt: [480, 520] };
  const grade = gradeMassingSite({ ...data, terrain: survey })!;
  const building = grade.pads.get('bldg')!, court = grade.pads.get('court:court')!, pool = grade.pads.get('pool')!;
  expect(court).toBeCloseTo(building, 6);
  expect(pool).toBeCloseTo(building, 6);
  // the court is level ground: its finished surface reads the pad across it
  for (const [fx, fy] of [[80, 40], [200, 160], [140, 100]]) {
    const [x, y] = data.toLocal([...frame.fromFeet([fx!, fy!])]) as number[];
    expect(grade.terrain.heightAt(x!, y!)).toBeCloseTo(court, 2);
  }
  // a terrace, not a building: it stays off the pad schedule
  expect(grade.padList.some(p => p.building.startsWith('court:'))).toBe(false);
});
