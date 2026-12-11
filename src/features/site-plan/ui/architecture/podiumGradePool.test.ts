/** 1023 21st Ave N (owner, 12-09): "You have an inset podium with a floating pool." The engine put the pool in the at-grade
 *  courtyard of an inset podium; the garage below grade runs under that courtyard, and the model lifted the pool to the
 *  garage deck, a level above the lawn round it. */
import { expect, it } from 'vitest';
import type { Element } from '../../../../engine/types';
import { createGroundFrame } from '../../scene/frame';
import { assessPools } from './poolPlanning';

const frame = createGroundFrame(-9662400, 4317000);
const rect = (id: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}, name = id): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as Element);

const block = [
  rect('garage', 'parking', 0, 0, 300, 240, { structured: true, levels: 1 }, 'Garage · 1 level + 1 below grade'),
  rect('court-grade', 'greenspace', 80, 70, 140, 100, { role: 'at_grade_courtyard', atGrade: true }, 'Courtyard at grade'),
];

it('stands a pool in the at-grade courtyard at grade, over the garage level below grade', () => {
  const pool = rect('pool', 'building', 120, 100, 60, 30, { use: 'amenity', outdoor: true, outdoorUse: 'pool', poolLevel: 'grade' }, 'Pool deck');
  const [a] = assessPools([...block, pool]);
  expect(a).toMatchObject({ support: 'grade', deckElevationFt: 0, garageId: null });
  expect(a!.status).not.toBe('does-not-fit');
});

it('still puts a pool with no stated level that sits on the garage on its deck', () => {
  const pool = rect('pool', 'building', 20, 20, 60, 30, { use: 'amenity', outdoor: true, outdoorUse: 'pool' }, 'Pool deck');
  const [a] = assessPools([...block, pool]);
  expect(a).toMatchObject({ support: 'garage-deck', garageId: 'garage' });
  expect(a!.deckElevationFt).toBeGreaterThan(0);
});
