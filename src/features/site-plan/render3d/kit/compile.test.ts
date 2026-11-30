import { describe, expect, it } from 'vitest';
import { compile, stableSeed } from './compile';
import { ENTRY_BED, ENV_KIT, KIT_VERSION, STREET_TREE } from './recipes';
import type { ExclusionMask, KitFeature } from './recipe';

const flat = () => 0;
const walk: KitFeature = { id: 'walk:h1', role: 'entry-walk', points: [[0, 0], [0, -6]] };
const curb: KitFeature = { id: 'curb:1', role: 'curb', points: [[-30, -8], [30, -8]] };

describe('environment kit compiler (photoreal environment order, step 2)', () => {
  it('is deterministic: the same plan, grade, kit and seed give the same placements and hash', () => {
    const a = compile(ENV_KIT, [walk, curb], flat, [], KIT_VERSION, 7);
    const b = compile(ENV_KIT, [curb, walk], flat, [], KIT_VERSION, 7);
    expect(a.hash).toBe(b.hash);
    expect(a.placements).toEqual(b.placements);
    expect(compile(ENV_KIT, [walk, curb], flat, [], KIT_VERSION, 8).hash).not.toBe(a.hash);
  });
  it('links every placement to the plan feature it reads, and varies by feature, not by call', () => {
    const { placements } = compile([ENTRY_BED], [walk], flat, [], KIT_VERSION, 1);
    expect(placements.map(p => p.anchor)).toEqual(['door-left', 'door-right']);
    expect(placements.every(p => p.featureId === 'walk:h1')).toBe(true);
    expect(placements[0]!.variant).toBe(stableSeed(`1|${KIT_VERSION}|entry-bed|walk:h1|door-left`) % 997);
  });
  it('rejects an assembly that would float or dig in on a slope, and says why', () => {
    const steep = (x: number) => x * 0.3;
    const { placements, rejects } = compile([ENTRY_BED], [{ ...walk, points: [[0, 0], [6, 0]] }], steep, [], KIT_VERSION, 1);
    expect(placements).toHaveLength(0);
    expect(rejects[0]!.reason).toMatch(/rises .* m across the footprint/);
  });
  it('keeps street trees off a driveway sweep and a door clearance', () => {
    const sweep: ExclusionMask = { id: 'garage:h1', kind: 'garage-sweep', ring: [[-3, -10], [3, -10], [3, -5], [-3, -5]] };
    const free = compile([STREET_TREE], [curb], flat, [], KIT_VERSION, 1);
    const kept = compile([STREET_TREE], [curb], flat, [sweep], KIT_VERSION, 1);
    expect(kept.placements.length).toBeLessThan(free.placements.length);
    expect(kept.rejects.some(r => /garage-sweep garage:h1/.test(r.reason))).toBe(true);
    for (const p of kept.placements) expect(Math.abs(p.at[0]) > 3 + 0.762 || p.at[1] < -10).toBe(true);
  });
  it('spaces linear anchors evenly along a curb, the first half a spacing in', () => {
    const { placements } = compile([STREET_TREE], [curb], flat, [], KIT_VERSION, 1);
    const xs = placements.map(p => p.at[0]);
    // every 42 ft (12.80 m), the first 21 ft in, 4 ft off the curb to the right of travel
    expect(xs[0]).toBeCloseTo(-30 + 6.4008, 3);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(12.8016, 2);
    expect(placements.every(p => Math.abs(p.at[1] - (-8 - 1.2192)) < 1e-3)).toBe(true);
  });
});

describe('entry-shrubs: the authored-entry planting as a recipe (formerly frontGarden)', () => {
  const front: KitFeature = { id: 'walk:1', role: 'building-front', points: [[4, 4]], facing: [0, -1] };
  const lot = [[0, 0], [8, 0], [8, 13], [0, 13]] as Array<[number, number]>;
  it('places each plant on its own and records why the others were declined', async () => {
    const { ENTRY_SHRUBS } = await import('./recipes');
    const walkLine: ExclusionMask = { id: 'walk', kind: 'paving', path: [[4, 0], [4, 4]], widthM: 1.1 };
    const out = compile([ENTRY_SHRUBS], [front], flat, [walkLine], KIT_VERSION, 0, [{ id: 'lot-1', ring: lot }]);
    expect(out.placements).toHaveLength(2);
    expect(out.placements.every(p => p.part === 'shrub' && p.featureId === 'walk:1')).toBe(true);
    expect(out.rejects.length).toBe(2);
    expect(out.rejects.every(r => /entry-shrubs/.test(r.recipe) && r.reason.length > 0)).toBe(true);
  });
  it('plants nothing for an entry that no lot holds', async () => {
    const { ENTRY_SHRUBS } = await import('./recipes');
    const out = compile([ENTRY_SHRUBS], [front], flat, [], KIT_VERSION, 0, []);
    expect(out.placements).toEqual([]);
    expect(out.rejects[0]!.reason).toMatch(/no container/);
  });
});

describe('trees: scene/landscape planting as recipes (street, yard, edge)', () => {
  const ring = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  it('scatters seeded yard trees inside a lot, clear of its edge and the house, and repeats them exactly', async () => {
    const { YARD_TREE } = await import('./recipes');
    const lot: KitFeature = { id: 'lot-7', role: 'lot', points: ring(0, 0, 18, 36) };
    const house: ExclusionMask = { id: 'house-7', kind: 'building', ring: ring(4, 8, 14, 22) };
    const a = compile([YARD_TREE], [lot], flat, [house], KIT_VERSION, 0);
    expect(a.placements.length).toBeGreaterThanOrEqual(1);
    for (const p of a.placements) {
      expect(p.at[0] > 2.74 && p.at[0] < 18 - 2.74 && p.at[1] > 2.74 && p.at[1] < 36 - 2.74).toBe(true);
      // the crown as drawn (1.4 × radius) stays off the roof
      const dx = Math.max(4 - p.at[0], 0, p.at[0] - 14), dy = Math.max(8 - p.at[1], 0, p.at[1] - 22);
      expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(p.radius! * 1.4 - 1e-9);
    }
    expect(compile([YARD_TREE], [lot], flat, [house], KIT_VERSION, 0)).toEqual(a);
    expect(compile([YARD_TREE], [lot], flat, [house], KIT_VERSION, 3).hash).not.toBe(a.hash);
  });
  it('plants inside the property line, keeps trees of every kind apart, and stops at the cap', async () => {
    const { EDGE_TREE, STREET_TREE, TREE_CAP } = await import('./recipes');
    const parcel = ring(0, 0, 120, 90);
    const edge = compile([EDGE_TREE], [{ id: 'edge', role: 'property-line', points: parcel }], flat, [], KIT_VERSION, 0, [{ id: 'p', ring: parcel }]);
    expect(edge.placements.length).toBeGreaterThan(20);
    for (const p of edge.placements) expect(p.at[0] > 0 && p.at[0] < 120 && p.at[1] > 0 && p.at[1] < 90).toBe(true);
    for (const p of edge.placements) for (const q of edge.placements) if (p !== q) expect(Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1])).toBeGreaterThanOrEqual(6.7056 - 1e-6);
    const streets: KitFeature[] = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, role: 'street-edge', points: ring(0, i * 20, 1200, i * 20 + 7) }));
    const many = compile([STREET_TREE], streets, flat, [], KIT_VERSION, 0);
    expect(many.placements).toHaveLength(TREE_CAP);
    expect(many.rejects.some(r => /limit \(420\)/.test(r.reason))).toBe(true);
  });
});
