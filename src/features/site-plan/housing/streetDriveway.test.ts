/**
 * 667753 (a 114-lot loop plan): the engine draws every lot 0.5 ft back from the street right-of-way, and a narrow
 * driveway for its own narrow pad. A garage home's driveway from the garage to the street crossed that sliver and was
 * refused, and a wider house sat across the engine's driveway, so only narrow homes fitted: 74 of 114 lots got no home.
 * Now the house gets its own straight driveway to the street across the seam, in place of the engine's.
 */
import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { placeHome } from './placement';
import { findHome } from './originalDesigns';

const frame = createGroundFrame(-9662400, 4317000);
const rect = (id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as Element);

// a 55 x 110 ft lot whose front line is 0.5 ft back from a 12-ft right-of-way strip, then a 26-ft street
const lot = rect('sfv1-lot-1', 'Lot 1', 'other', 0, 0.5, 55, 110, { homeSetbacksFt: { front: 20, side: 5, rear: 20 } });
const row = rect('sfv1-row-1', 'Right-of-way', 'other', -10, -12, 75, 12, { kind: 'row' });
const street = rect('sfv1-street-1', 'Street', 'circulation', -10, -38, 75, 26);
// the engine's narrow pad and its 10-ft driveway, as on 667753
const pad = rect('sfv1-pad-1', 'House 1', 'building', 17, 30, 21, 40, { house: true, lotId: 'sfv1-lot-1' });
const drive = rect('sfv1-drive-1', 'Driveway', 'circulation', 22.5, -12, 10, 42, { kind: 'driveway', lotId: 'sfv1-lot-1' });
const elements = [lot, row, street, pad, drive];

describe('a garage home on a street lot drawn 0.5 ft off the right-of-way', () => {
  it('fits a two-story garage home with one straight driveway to the street, replacing the engine driveway', () => {
    const fit = placeHome(findHome('tn-elm-bend-v1')!, pad, elements, null, null);
    expect(fit.reason).toBeUndefined();
    const out = fit.placement!.elements;
    expect(out.some(e => e.id === 'sfv1-drive-1')).toBe(false);
    const drives = out.filter(e => e.properties.kind === 'driveway');
    expect(drives).toHaveLength(1);
    // it reaches the street edge of the right-of-way strip
    const ys = (drives[0]!.geometry.coordinates[0] as number[][]).map(p => frame.toFeet(p as [number, number])[1]!);
    expect(Math.min(...ys)).toBeLessThan(0);
  });
});
