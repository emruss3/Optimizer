import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import polygonClipping from 'polygon-clipping';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { pointInPolygon } from '../scene/frame';
import { buildSiteModel, type SiteModel } from './siteScene';

// the textures draw on a 2D canvas, which the test DOM lacks: a stand-in that accepts every call
beforeAll(() => {
  const image = (w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
  const ctx: object = new Proxy({}, {
    get: (_t, k) => k === 'createImageData' || k === 'getImageData' ? (a: number, b: number, c?: number, d?: number) => image(c ?? a, d ?? b)
      : k === 'measureText' ? () => ({ width: 1 })
      : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: () => {} })
      : k === 'canvas' ? undefined : () => {},
    set: () => true,
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
});
afterEach(() => vi.restoreAllMocks());

const plan = (): MassingData => {
  const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
  const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
  const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
  data.trees = [];
  return data;
};
const build = (data: MassingData, groundMesh?: boolean) => buildSiteModel(data, { keepParts: true, light: true, noContext: true, ...(groundMesh != null ? { groundMesh } : {}) });

type Triangle = [number, number, number, number, number, number];
/** Every lawn triangle of the parcel and its yards that faces up, as x, y of its three corners. */
const lawnTriangles = (model: SiteModel): Triangle[] => model.parts
  .filter(p => p.slot === 'grass' && (p.owner === 'site' || p.owner.startsWith('lot:')))
  .flatMap(p => {
    const a = p.geometry.getAttribute('position'), index = p.geometry.index, out: Triangle[] = [];
    const n = index ? index.count : a.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const [j, k, l] = [i, i + 1, i + 2].map(v => index ? index.getX(v) : v) as [number, number, number];
      const t: Triangle = [a.getX(j), a.getY(j), a.getX(k), a.getY(k), a.getX(l), a.getY(l)];
      // twice the area, signed: a face of a solid's side has none in plan and its underside is the other way round. A
      // sliver along a cut edge (under a tenth of a square foot) has its middle on that edge, on neither side of it.
      if ((t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0]) > 0.02) out.push(t);
    }
    return out;
  });
const middle = (t: Triangle): [number, number] => [(t[0] + t[2] + t[4]) / 3, (t[1] + t[3] + t[5]) / 3];
const lawnAt = (triangles: Triangle[], x: number, y: number) => triangles.some(t => {
  const side = (ax: number, ay: number, bx: number, by: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  return side(t[0], t[1], t[2], t[3]) >= 0 && side(t[2], t[3], t[4], t[5]) >= 0 && side(t[4], t[5], t[0], t[1]) >= 0;
});
/** The paving the model draws as a solid over the ground: not a building, a basin, a hazard overlay or grass. */
const PAVED = new Set(['street', 'drive', 'parking-aisle', 'circulation', 'parking', 'parking-bay', 'driveway', 'walk']);
const paving = (data: MassingData) => data.polygons.filter(p => !p.building && !p.hazard && !p.stormwaterRole && !p.ramp
  && PAVED.has(p.kind ?? '') && !p.id?.startsWith('illustration:street-connection') && (p.polygon[0]?.length ?? 0) >= 3);

describe('a lawn is cut open round what is drawn over it before it is triangulated (owner, 12-10: "the grading plane and the 3d model need ot match")', () => {
  /** Somewhere on the parcel that is lawn for 13 ft every way, and a square of half-width `h` metres round it. */
  const openSpot = (data: MassingData) => {
    const model = build(data);
    try {
      const lawn = lawnTriangles(model);
      const reach = [-4, -2, 0, 2, 4];
      const at = lawn.map(middle).find(([x, y]) => reach.every(dx => reach.every(dy => lawnAt(lawn, x + dx, y + dy))));
      expect(at).toBeDefined();
      const [x, y] = at!;
      return { x, y, square: (h: number) => [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]] };
    } finally { model.dispose(); }
  };

  it('no lawn is drawn under paving, a stoop walk, a garage apron or a graded walk', () => {
    const data = plan();
    // the plan's own paving is one parking court, which the lawn was already cut round: a 20 ft concrete pad beside it
    const { x, y, square } = openSpot(data);
    data.polygons.push({ ...paving(data)[0]!, id: 'test-pad', kind: 'walk', polygon: [square(3)] });
    const model = build(data);
    try {
      const lawn = lawnTriangles(model);
      expect(lawn.length).toBeGreaterThan(100);
      const paved = paving(data);
      expect(paved.length).toBeGreaterThan(3);
      const walks = model.grade?.finishedWalks ?? [];
      const approaches = data.slabs.flatMap(s => s.approach ? [s.approach] : []);
      const onApproach = (px: number, py: number) => approaches.some(a => {
        const dx = a.end[0] - a.start[0], dy = a.end[1] - a.start[1], length = Math.hypot(dx, dy);
        if (length < 0.18) return false;
        const along = ((px - a.start[0]) * dx + (py - a.start[1]) * dy) / length, across = ((py - a.start[1]) * dx - (px - a.start[0]) * dy) / length;
        return along > 0.01 && along < length - 0.01 && Math.abs(across) < a.width / 2 - 0.02;
      });
      const under = { paving: 0, approach: 0, walk: 0 };
      for (const t of lawn) {
        const [mx, my] = middle(t);
        if (paved.some(p => pointInPolygon(mx, my, p.polygon))) under.paving++;
        if (onApproach(mx, my)) under.approach++;
        if (walks.some(w => w.heightAt(mx, my) != null)) under.walk++;
      }
      expect(under).toEqual({ paving: 0, approach: 0, walk: 0 });
      expect(lawnAt(lawn, x, y)).toBe(false);
      expect(lawnAt(lawn, x + 3.5, y)).toBe(true);
      expect(model.groundStats.fallbacks).toBe(0);
    } finally { model.dispose(); }
  });

  it('paving with a hole in it leaves the lawn in the hole: the island inside an alley loop keeps its grass', () => {
    const data = plan();
    const { x, y, square } = openSpot(data);
    // a 26 ft square of concrete with a 13 ft square island in the middle of it
    data.polygons.push({ ...paving(data)[0]!, id: 'test-loop', kind: 'walk', polygon: [square(4), square(2).reverse()] });
    const model = build(data);
    try {
      const lawn = lawnTriangles(model);
      expect(lawnAt(lawn, x, y)).toBe(true);
      expect(lawnAt(lawn, x + 1.5, y - 1.5)).toBe(true);
      for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, -3]] as const) expect(lawnAt(lawn, x + dx, y + dy)).toBe(false);
      expect(lawnAt(lawn, x + 5, y)).toBe(true);
    } finally { model.dispose(); }
  });

  it('a lawn whose outline cannot be cut as a polygon is still drawn, the way it was before, and the fallback is counted', () => {
    const data = plan();
    const parcel = data.lawn[0]!.polygon[0]!;
    const difference = polygonClipping.difference.bind(polygonClipping);
    vi.spyOn(polygonClipping, 'difference').mockImplementation((outline, ...cutters) => {
      const first = (outline as number[][][])[0]?.[0];
      // the parcel's lawn with the full list of cutters; the old way of cutting it (the court and the basins only) still works
      if (first && first[0] === parcel[0]![0] && first[1] === parcel[0]![1] && cutters.length > 3) throw new Error('Unable to complete output ring');
      return difference(outline, ...cutters);
    });
    // (the ground it had before the single mesh, which this plan now draws by default: the lawn sheets are cut there)
    const model = build(data, false);
    try {
      expect(model.groundStats.fallbacks).toBe(1);
      expect(lawnTriangles(model).length).toBeGreaterThan(100);
      expect(model.parts.some(p => p.owner === 'site' && p.slot === 'grass')).toBe(true);
    } finally { model.dispose(); }
  });
});
