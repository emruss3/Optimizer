/**
 * A subdivision is not thrown away because one home overlaps another (owner, 12-10: "The goal is to max out units
 * on the site."). 0 Delk Ave drew nothing on the live site for two house pads over each other. The engine's
 * captured five-lot Delk answer passes the gate, so each case redraws one of its pads in the answer itself (the
 * engine's EPSG:2274 feet) and reads the plan the app makes of it.
 */
import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { validatePlanElements } from '../../../engine/validatePlan';
import fixture from '../api/__fixtures__/delk-675423.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { createGroundFrame } from '../scene/frame';
import { homeOverlapNote, keepPlanOnHomeOverlap } from './homeOverlap';

type XY = (x: number, y: number) => [number, number];
const deep = fixture.deep as unknown as SfV1Response & { pads_wkt: string };

/** The answer with pad `n` redrawn as pad `from`'s outline put through `f` (feet east and north in the engine's frame). */
function withPad(resp: typeof deep, n: number, from: number, f: XY): typeof deep {
  const members = resp.pads_wkt.slice('GEOMETRYCOLLECTION('.length, -1).split(/,(?=MULTIPOLYGON)/);
  members[n - 1] = members[from - 1]!.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => f(Number(x), Number(y)).join(' '));
  return { ...resp, pads_wkt: `GEOMETRYCOLLECTION(${members.join(',')})` };
}
const shift = (dx: number, dy: number): XY => (x, y) => [x + dx, y + dy];
/** Scaled about the middle of pad 2 (its outline's bounding box in the fixture), then shifted. */
const grown = (k: number, dx: number, dy: number): XY => (x, y) => [1726644.09 + (x - 1726644.09) * k + dx, 672396.88 + (y - 672396.88) * k + dy];

const plan = (resp: typeof deep) => sfV1ToElements(resp).elements;
const byId = (els: Element[], id: string) => els.find(e => e.id === id);
const homes = (els: Element[]) => els.filter(e => e.type === 'building').map(e => e.id);

/** Whether every corner of the home is on the lot, and the least distance in ground feet from its corners to each
 *  line of the lot, in the order of the lot's ring. */
function yardsFt(home: Element, lot: Element): { inside: boolean; byEdge: number[] } {
  const ring = lot.geometry.coordinates[0]!;
  const frame = createGroundFrame(ring[0]![0]!, ring[0]![1]!);
  const L = ring.slice(0, -1).map(p => frame.toFeet(p));
  const H = home.geometry.coordinates[0]!.slice(0, -1).map(p => frame.toFeet(p));
  const inside = (p: number[]) => {
    let c = false;
    for (let i = 0, j = L.length - 1; i < L.length; j = i++) {
      const a = L[i]!, b = L[j]!;
      if ((a[1] > p[1]!) !== (b[1] > p[1]!) && p[0]! < ((b[0] - a[0]) * (p[1]! - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  };
  const dist = (p: number[], a: number[], b: number[]) => {
    const vx = b[0]! - a[0]!, vy = b[1]! - a[1]!;
    const t = Math.max(0, Math.min(1, ((p[0]! - a[0]!) * vx + (p[1]! - a[1]!) * vy) / (vx * vx + vy * vy)));
    return Math.hypot(p[0]! - a[0]! - vx * t, p[1]! - a[1]! - vy * t);
  };
  return { inside: H.every(inside), byEdge: L.map((a, i) => Math.min(...H.map(p => dist(p, a, L[(i + 1) % L.length]!)))) };
}

describe('homes that overlap homes (0 Delk Ave, 12-10)', () => {
  it('leaves a plan with nothing to settle alone', () => {
    const els = plan(deep);
    expect(validatePlanElements(els).ok).toBe(true);
    expect(keepPlanOnHomeOverlap(els)).toBeNull();
  });

  it('moves the one home back inside its own lot and keeps every other home', () => {
    // the home of lot 3 arrives on lot 2, nearly on top of that lot's own home
    const els = plan(withPad(deep, 3, 2, shift(-8, 3)));
    const before = validatePlanElements(els);
    expect(before.ok).toBe(false);
    expect(before.overlaps.map(o => [o.aId, o.bId].sort().join('+'))).toEqual(['sfv1-pad-2+sfv1-pad-3']);
    expect(before.reason).toMatch(/^building overlaps building \(\d{3} sq ft\)$/);

    const kept = keepPlanOnHomeOverlap(els)!;
    expect(kept).not.toBeNull();
    expect(validatePlanElements(kept.elements).ok).toBe(true);
    expect(homes(kept.elements)).toEqual(['sfv1-pad-1', 'sfv1-pad-2', 'sfv1-pad-3', 'sfv1-pad-4', 'sfv1-pad-5']);
    // nothing else on the plan is touched
    for (const e of els) if (e.id !== 'sfv1-pad-3') expect(byId(kept.elements, e.id)).toBe(e);

    // the home is on its own lot now and off lot 2. Lot 3's lines run west side, rear, east side, front (on the
    // drive): the home keeps the 5 ft side yards and the 20 ft front and rear yards the lot records
    const home = byId(kept.elements, 'sfv1-pad-3')!;
    const own = yardsFt(home, byId(els, 'sfv1-lot-3')!);
    expect(own.inside).toBe(true);
    expect(own.byEdge).toHaveLength(4);
    [5, 20, 5, 20].forEach((yard, i) => expect(own.byEdge[i]!).toBeGreaterThanOrEqual(yard - 0.1));
    expect(yardsFt(home, byId(els, 'sfv1-lot-2')!).inside).toBe(false);
    expect(home.properties).toBe(byId(els, 'sfv1-pad-3')!.properties);

    // one line, the lot by number, the overlap in sq ft (the gate's own figure)
    expect(kept.changes).toEqual([{ homeId: 'sfv1-pad-3', lot: 'lot 3', action: 'moved', movedFt: expect.any(Number), overlapSqFt: before.overlaps[0]!.areaSqFt }]);
    expect(kept.note).toBe(`1 home moved ${Math.round(kept.changes[0]!.movedFt!)} ft on lot 3: it overlapped its neighbour by ${before.overlaps[0]!.areaSqFt.toLocaleString('en-US')} sq ft`);
    expect(kept.note).not.toMatch(/m²|\n/);
    // the shortest move that clears (46 ft, just inside lot 3's side yard), not the 57 ft back to the unbroken answer's spot
    expect(kept.changes[0]!.movedFt!).toBeGreaterThan(40);
    expect(kept.changes[0]!.movedFt!).toBeLessThan(60);
  });

  it('leaves the one home off its lot when neither home can move, and tags the lot Empty', () => {
    // a footprint too deep for lot 3's 40 ft between its front and rear setbacks, drawn over the home of lot 2
    const els = plan(withPad(deep, 3, 2, grown(1.4, 0, 10)));
    const before = validatePlanElements(els);
    expect(before.overlaps.map(o => `${o.aType}+${o.bType}`)).toEqual(['building+building']);

    const kept = keepPlanOnHomeOverlap(els)!;
    expect(validatePlanElements(kept.elements).ok).toBe(true);
    expect(homes(kept.elements)).toEqual(['sfv1-pad-1', 'sfv1-pad-2', 'sfv1-pad-4', 'sfv1-pad-5']);
    // every lot is still there; lot 3 says it is empty
    expect(kept.elements.filter(e => e.id.startsWith('sfv1-lot-'))).toHaveLength(5);
    const lot = byId(kept.elements, 'sfv1-lot-3')!;
    expect(lot.name).toBe('Lot 3');
    expect(lot.geometry).toBe(byId(els, 'sfv1-lot-3')!.geometry);
    expect(lot.properties.houseLabel).toBe('Empty');
    expect(lot.properties.houseBeds).toBeUndefined();
    for (const e of els) if (e.id !== 'sfv1-pad-3' && e.id !== 'sfv1-lot-3') expect(byId(kept.elements, e.id)).toBe(e);

    const sqFt = before.overlaps[0]!.areaSqFt;
    expect(sqFt).toBeGreaterThan(700);
    expect(sqFt).toBeLessThan(1100);
    expect(kept.changes).toEqual([{ homeId: 'sfv1-pad-3', lot: 'lot 3', action: 'left off', overlapSqFt: sqFt }]);
    expect(kept.note).toBe(`1 home left off lot 3: it overlapped its neighbour by ${sqFt.toLocaleString('en-US')} sq ft`);
  });

  it('moves the smaller home first when both stand across their lot lines', () => {
    const smaller: XY = (x, y) => [1726578.59 + (x - 1726578.59) * 0.9 + 25, 672393.8 + (y - 672393.8) * 0.9];
    const els = plan(withPad(withPad(deep, 2, 2, shift(-20, 0)), 3, 3, smaller));
    expect(validatePlanElements(els).overlaps.map(o => [o.aId, o.bId].sort().join('+'))).toEqual(['sfv1-pad-2+sfv1-pad-3']);
    const kept = keepPlanOnHomeOverlap(els)!;
    expect(validatePlanElements(kept.elements).ok).toBe(true);
    expect(kept.changes.map(c => [c.homeId, c.action])).toEqual([['sfv1-pad-3', 'moved']]);
    expect(byId(kept.elements, 'sfv1-pad-2')).toBe(byId(els, 'sfv1-pad-2'));
    expect(homes(kept.elements)).toHaveLength(5);
  });

  it('does not touch a plan that fails for anything else: the gate still rejects it', () => {
    // the home of lot 2 drawn out over the shared drive
    const onDrive = plan(withPad(deep, 2, 2, shift(0, -40)));
    expect(validatePlanElements(onDrive).reason).toMatch(/^(building overlaps drive|drive overlaps building) \([\d,]+ sq ft\)$/);
    expect(keepPlanOnHomeOverlap(onDrive)).toBeNull();
    // and a home over a home on the same plan does not rescue it
    const both = plan(withPad(withPad(deep, 2, 2, shift(0, -40)), 4, 5, shift(-3, 2)));
    const types = validatePlanElements(both).overlaps.map(o => [o.aType, o.bType].sort().join('+'));
    expect(types).toContain('building+building');
    expect(types).toContain('building+circulation');
    expect(keepPlanOnHomeOverlap(both)).toBeNull();
  });

  it('says several changes in one line', () => {
    expect(homeOverlapNote([
      { homeId: 'a', lot: 'lot 4', action: 'left off', overlapSqFt: 1130 },
    ])).toBe('1 home left off lot 4: it overlapped its neighbour by 1,130 sq ft');
    expect(homeOverlapNote([
      { homeId: 'a', lot: 'lot 4', action: 'left off', overlapSqFt: 1130.4 },
      { homeId: 'b', lot: 'lot 7', action: 'left off', overlapSqFt: 540 },
      { homeId: 'c', lot: 'lot 2', action: 'moved', movedFt: 6.2, overlapSqFt: 88 },
    ])).toBe('2 homes left off lots 4 and 7: they overlapped their neighbours by 1,130 and 540 sq ft · 1 home moved 6 ft on lot 2: it overlapped its neighbour by 88 sq ft');
    // past three homes the line names the lots in order and gives the largest overlap only, so it stays one line
    expect(homeOverlapNote([12, 4, 30, 7].map((n, i) => (
      { homeId: `h${n}`, lot: `lot ${n}`, action: 'moved' as const, movedFt: 40 + i, overlapSqFt: 500 + 300 * i }
    )))).toBe('4 homes moved on lots 4, 7, 12 and 30: they overlapped their neighbours by up to 1,400 sq ft');
  });
});
