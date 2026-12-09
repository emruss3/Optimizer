/** 451 Ponder Pl (owner, 12-09): "You have a random road going into the bio pond." The display tie-in from a site drive
 *  out to the street was drawn straight across a stormwater pond; it is checked against ponds on every plan now. */
import { expect, it } from 'vitest';
import polygonClipping from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from './massingData';

const frame = createGroundFrame(-9662400, 4317000);
const rect = (id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as Element);

const roadLine = { type: 'LineString', coordinates: [[-200, -40], [400, -40]].map(p => frame.fromFeet(p as [number, number])) };
const parcelRing = [[-20, -10], [220, -10], [220, 200], [-20, 200], [-20, -10]].map(p => frame.fromFeet(p as [number, number]));

function aprons(withPond: boolean) {
  const elements: Element[] = [
    rect('site-drive', 'Site drive', 'circulation', 80, 20, 24, 150, { kind: 'drive' }),
    rect('bldg-1', 'Building 1', 'building', 120, 60, 60, 100, { floors: 3 }),
    ...(withPond ? [rect('pond-1', 'Bioretention pond', 'greenspace', 60, -8, 70, 26, { kind: 'bioretention' })] : []),
  ];
  const data = buildMassingData(elements, { contextRoads: [{ line: roadLine as never }], parcelRing } as never);
  return { data, ties: data.polygons.filter(p => String(p.id ?? '').startsWith('illustration:street-connection')) };
}

it('draws the tie-in from the site drive to the street where nothing is in the way', () => {
  expect(aprons(false).ties.length).toBeGreaterThan(0);
});

it('never draws the tie-in across a stormwater pond', () => {
  const { data, ties } = aprons(true);
  const pond = data.polygons.find(p => p.kind === 'pond');
  expect(pond).toBeDefined();
  const flat = (rings: number[][][]) => rings.map(r => r.map(p => [p[0]!, p[1]!] as [number, number]));
  for (const t of ties) {
    const overlap = polygonClipping.intersection(flat(t.polygon) as never, flat(pond!.polygon) as never);
    expect(overlap.length, 'tie-in crosses the pond').toBe(0);
  }
});
