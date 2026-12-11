/** 468 Ponder Pl (owner, 12-09): "you have asphalt ontop of grass areas". The parking-field redraw laid bays over a common
 *  green and kept the green; the model drew grass over the asphalt. Paving wins: the green keeps only what it leaves. */
import { expect, it } from 'vitest';
import polygonClipping from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { createGroundFrame, polygonArea } from '../scene/frame';
import { buildMassingData } from './massingData';

const frame = createGroundFrame(-9662400, 4317000);
const rect = (id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as Element);

it('trims a common green to the ground the parking and drives leave', () => {
  const data = buildMassingData([
    rect('bldg', 'Building 1', 'building', 0, 0, 60, 120, { floors: 3 }),
    rect('green', 'Common green', 'greenspace', 70, 0, 100, 120),
    rect('bay', 'Parking · 20 stalls', 'parking', 70, 0, 100, 40, { stalls: 20 }),
    rect('aisle', 'Drive 1', 'circulation', 70, 40, 24, 80, { kind: 'drive' }),
  ], {});
  const greens = data.polygons.filter(p => p.kind === 'greenspace');
  const ft2 = (m2: number) => m2 / 0.09290304;
  const greenSf = ft2(greens.reduce((t, p) => t + polygonArea(p.polygon), 0));
  // 100 x 120 green less the 100 x 40 bay and the 24 x 80 aisle: 12,000 - 4,000 - 1,920 = 6,080 SF
  expect(greenSf).toBeGreaterThan(6000);
  expect(greenSf).toBeLessThan(6160);
  const flat = (rings: number[][][]) => rings.map(r => r.map(v => [v[0]!, v[1]!] as [number, number]));
  const paving = data.polygons.filter(p => p.kind === 'parking' || p.kind === 'drive');
  for (const g of greens) for (const pv of paving)
    expect(polygonClipping.intersection(flat(g.polygon) as never, flat(pv.polygon) as never).reduce((t, q) => t + polygonArea(q), 0)).toBeLessThan(0.01);
});

it('leaves a green that no paving touches exactly as drawn', () => {
  const green = rect('green', 'Common green', 'greenspace', 0, 0, 50, 50);
  const data = buildMassingData([green, rect('bay', 'Parking', 'parking', 100, 0, 40, 20)], {});
  expect(data.polygons.filter(p => p.kind === 'greenspace').map(p => p.id)).toEqual(['green']);
});
