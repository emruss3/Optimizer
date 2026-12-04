import type { Element } from '../../src/engine/types';
import { commitConceptBatch } from '../../src/features/site-plan/housing/carry';
import { createGroundFrame } from '../../src/features/site-plan/scene/frame';

/** Synthetic, labelled regression fixtures. No actual parcel, permits or surveyed grade implied. */
export const pilotFixtures = {
  'pilot-alley-row': 'tn-alley-row-v1',
  'pilot-motor-court': 'tn-motor-court-v1',
} as const;

const frame = createGroundFrame(-9679825, 4334090);
type Rect = [number, number, number, number];
function shape(id: string, name: string, type: Element['type'], [x, y, w, d]: Rect, properties: Element['properties'] = {}): Element {
  return {
    id, type, name, properties,
    geometry: { type: 'Polygon', coordinates: [[[x,y],[x+w,y],[x+w,y+d],[x,y+d],[x,y]].map(p => frame.fromFeet(p as [number, number]))] },
    metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
  };
}

export function pilotSite(id: keyof typeof pilotFixtures) {
  const row = id === 'pilot-alley-row';
  const site = shape('site', 'Synthetic regression site', 'other', row ? [-65,-18,150,108] : [-18,-22,182,190]).geometry;
  const streets = row ? [
    shape('front', 'Front street', 'road', [-60,-18,140,18]),
    shape('back', 'Rear alley', 'road', [-60,68,140,14], { kind:'alley' }),
    shape('link', 'Connecting street', 'road', [-60,0,18,68]),
  ] : [
    shape('front', 'Front street', 'road', [-18,-22,182,22]),
    shape('side', 'Side lane', 'road', [136,0,20,156]),
  ];
  const lots = row
    ? [-20,0,20].map((x, i) => shape('fixture-lot-' + (i+1), 'Lot ' + (i+1), 'other', [x,0,20,68], { homeSetbacksFt:{ front:6, side:0, rear:5 }, homeFrontage3857:[frame.fromFeet([x,0]),frame.fromFeet([x+20,0])] }))
    : [shape('fixture-lot-1', 'Lot 1', 'other', [0,0,136,156], { homeSetbacksFt:{ front:5, side:5, rear:5 } })];
  const houses = row
    ? [-20,0,20].map((x, i) => shape('fixture-house-' + (i+1), 'Row pad ' + (i+1), 'building', [x,14,20,46], { townhome:true, lotId:lots[i]!.id }))
    : [shape('fixture-house-1', 'Estate pad', 'building', [10,62,96,53], { house:true, lotId:lots[0]!.id })];
  const designId = pilotFixtures[id];
  const requests = houses.map(house => ({ houseId:house.id, designId }));
  const base = [...streets, ...lots, ...houses];
  const result = commitConceptBatch(requests, base, site);
  if (!result.ok) throw new Error(id + ': ' + result.reason);
  return { base, requests, elements:result.elements, site, targetId:houses[row ? 1 : 0]!.id };
}
