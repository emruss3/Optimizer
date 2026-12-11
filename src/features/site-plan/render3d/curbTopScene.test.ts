// The scene hands each curb on the single ground mesh its kind (step 6b): a street's curb takes the plan's own step at
// its line, a court's or a drive's stands 6 in over its paving. `curbTopOnMesh` holds the rule (streetDetails.test.ts);
// this checks that the scene asks it with the right kind for every curb, so the rule cannot be bypassed in the scene.
import { describe, expect, it, vi } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';

const calls: boolean[] = [];
vi.mock('./streetDetails', async () => {
  const actual = await vi.importActual<typeof import('./streetDetails')>('./streetDetails');
  return { ...actual, curbTopOnMesh: (road: number, line: number, designed: boolean) => { calls.push(designed); return actual.curbTopOnMesh(road, line, designed); } };
});
const { buildSiteModel } = await import('./siteScene');

const FT = 0.3048;
const frame = createGroundFrame(-9662400, 4317000);
const el = (id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as unknown as Element);

describe('the curbs on the single ground mesh', () => {
  it('ask for their top as a street\'s curb (the plan\'s step) or a court\'s or drive\'s (6 in over the paving), each by its kind', () => {
    const elements = [
      el('lot-1', 'Lot 1', 'other', 0, 0, 55, 110),
      el('street-1', 'Street', 'circulation', -10, -30, 200, 26),
      el('pad-1', 'House 1 · provisional pad', 'building', 12, 25, 34, 40, { house: true, floors: 2, lotId: 'lot-1' }),
      el('drive-1', 'Driveway', 'circulation', 30, -4, 12, 29, { kind: 'driveway', lotId: 'lot-1' }),
      el('bay-1', 'Parking', 'parking-bay', 100, 30, 90, 18, { parkingSpaces: 10 }),
      el('aisle-1', 'Drive aisle', 'circulation', 100, 6, 90, 24),
      el('stub-1', 'Drive', 'circulation', 130, -4, 24, 10),
    ];
    const slope = (_x: number, y: number) => 0.03 * y;
    const terrain = { heightAt: slope, outside: () => 0, zeroFt: 500, elevationFt: (x: number, y: number) => 500 + slope(x, y) / FT, source: 'test', samples: 1, rangeFt: [0, 1] as [number, number] };
    const data = { ...buildMassingData(elements, {}), trees: [], terrain };
    const streets = data.curbs.filter(c => /street/.test(c.kind)).length, others = data.curbs.length - streets;
    expect(streets).toBeGreaterThan(0);
    expect(others).toBeGreaterThan(0);
    calls.length = 0;
    const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh: true, review: true });
    try {
      expect(model.groundMesh).toBeTruthy();
      // every station of every curb asks, so each kind is asked in proportion to its length (a rule asked with the kinds
      // swapped, or with one kind for all, is out by far more than the 3 points allowed)
      const len = (path: number[][]) => path.slice(1).reduce((t, b, i) => t + Math.hypot(b[0]! - path[i]![0]!, b[1]! - path[i]![1]!), 0);
      const streetShare = data.curbs.filter(c => /street/.test(c.kind)).reduce((t, c) => t + len(c.path as number[][]), 0) / data.curbs.reduce((t, c) => t + len(c.path as number[][]), 0);
      expect(Math.abs(streetShare - 0.5)).toBeGreaterThan(0.1);
      expect(Math.abs(calls.filter(d => d).length / calls.length - streetShare)).toBeLessThan(0.03);
    } finally { model.dispose(); }
    // and without the single mesh the rule is not asked at all (the old path draws its curbs on its own sheets)
    calls.length = 0;
    const old = buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh: false, review: true });
    old.dispose();
    expect(calls.length).toBe(0);
  });
});
