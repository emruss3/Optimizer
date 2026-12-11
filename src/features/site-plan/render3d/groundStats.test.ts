import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { buildSiteModel, groundMeshOn, groundMeshSwitch, hatchOnLawn, type SiteModel } from './siteScene';
import { gradeMassingSite, type Grade } from './terrain';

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
afterEach(() => vi.unstubAllEnvs());

const plan = () => {
  const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
  const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
  const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
  data.trees = [];
  return data;
};

describe('the ground is measured where it is built, before it is rebuilt as one mesh (owner, 12-10: "the grading plane and the 3d model need ot match")', () => {
  it('counts every triangle that is kept, by kind, and times the laying and the cutting', () => {
    const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
    const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
    const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
    data.trees = [];
    // (on the ground it had before the single mesh, which this plan now draws by default)
    const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh: false });
    try {
      const stats = model.groundStats;
      const kept: Record<string, number> = {};
      for (const p of model.parts) {
        const kind = `${p.owner.split(':')[0]}|${p.slot}`;
        kept[kind] = (kept[kind] ?? 0) + (p.geometry.index ?? p.geometry.getAttribute('position')).count / 3;
      }
      expect(model.parts.length).toBeGreaterThan(20);
      expect(stats.triangles).toEqual(kept);
      expect(stats.triangles['site|grass']).toBeGreaterThan(100);
      // this plan is graded, so its parts are laid on the ground; whether anything is cut depends on the plan
      expect(Number.isFinite(stats.layMs) && stats.layMs > 0).toBe(true);
      expect(Number.isFinite(stats.cutMs) && stats.cutMs >= 0).toBe(true);
      expect(stats.fallbacks).toBe(0);
      expect(stats.mesh).toBeUndefined();
    } finally { model.dispose(); }
  });

  it('the single ground mesh is on by default for every graded plan, off for a plan with no grade, and can be forced either way', () => {
    vi.stubEnv('GROUND_MESH', '');
    vi.stubEnv('VITE_GROUND_MESH', '');
    const site = { gradedBy: 'site' } as Grade, designed = { gradedBy: 'designed' } as Grade;
    expect(groundMeshSwitch({})).toBe('by-plan');
    expect(groundMeshOn({}, site)).toBe(true);
    expect(groundMeshOn({}, designed)).toBe(true);
    expect(groundMeshOn({}, {} as Grade)).toBe(false);
    expect(groundMeshOn({}, null)).toBe(false);
    expect(groundMeshOn({})).toBe(false);
    expect(groundMeshOn({ groundMesh: true }, designed)).toBe(true);
    expect(groundMeshOn({ groundMesh: false }, site)).toBe(false);
    // the owner's way back: GROUND_MESH=0, or in a browser groundMesh=0 in the page's address (or VITE_GROUND_MESH=0 in the build)
    vi.stubEnv('GROUND_MESH', '0');
    expect(groundMeshSwitch({})).toBe('off');
    expect(groundMeshOn({}, site)).toBe(false);
    expect(groundMeshOn({}, designed)).toBe(false);
    vi.stubEnv('GROUND_MESH', '1');
    expect(groundMeshOn({}, designed)).toBe(true);
    // the option wins over the environment, so one test can build both ways
    expect(groundMeshOn({ groundMesh: false }, site)).toBe(false);
    // and in a browser, from the page's address
    vi.stubEnv('GROUND_MESH', '');
    window.history.replaceState(null, '', '?groundMesh=0');
    try { expect(groundMeshOn({}, site)).toBe(false); } finally { window.history.replaceState(null, '', '/'); }
    expect(groundMeshOn({}, site)).toBe(true);
  });

  it('draws a court plan on the single mesh with no switch set, and on the ground it had with GROUND_MESH=0', () => {
    vi.stubEnv('GROUND_MESH', '');
    vi.stubEnv('VITE_GROUND_MESH', '');
    const data = plan();
    expect(gradeMassingSite(data)!.gradedBy).toBe('site');
    const on = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try { expect(on.groundMesh).toBeTruthy(); } finally { on.dispose(); }
    vi.stubEnv('GROUND_MESH', '0');
    const off = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try { expect(off.groundMesh).toBeNull(); expect(off.groundStats.mesh).toBeUndefined(); } finally { off.dispose(); }
  });
});

describe('one mesh for both looks', () => {
  /** each ground part of the mesh: its triangles and the sum of its coordinates, by owner, slot and face */
  const parts = (model: SiteModel) => new Map(model.groundMesh!.mesh.groups.map(g => [`${g.owner}|${g.slot}|${g.face}`,
    { tris: g.index.length / 3, sum: g.position.reduce((a, v) => a + v, 0), color: g.color.join() }]));

  it('the second look of a plan takes the ground as the first cut it, in its own finishes, and builds it in under 0.1 s', () => {
    const data = plan();
    const review = buildSiteModel(data, { keepParts: true, light: true, noContext: true, review: true });
    const rendering = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    // the same look of a fresh copy of the plan cuts its own ground: what the second look must equal
    const fresh = buildSiteModel(plan(), { keepParts: true, light: true, noContext: true });
    try {
      expect(review.groundStats.mesh!.ms.reused).toBeUndefined();
      expect(fresh.groundStats.mesh!.ms.reused).toBeUndefined();
      expect(rendering.groundStats.mesh!.ms.reused).toBe(1);
      // the same mesh: its heights, its arrays and its stats
      expect(rendering.groundMesh!.mesh.heightAt).toBe(review.groundMesh!.mesh.heightAt);
      expect(rendering.groundMesh!.mesh.groups[0]!.position).toBe(review.groundMesh!.mesh.groups[0]!.position);
      // in the rendering's finishes, part for part as a rendering cut on its own
      expect(parts(rendering)).toEqual(parts(fresh));
      expect(rendering.groundMesh!.regions.map(r => [r.owner, r.slot, r.color.join()])).toEqual(fresh.groundMesh!.regions.map(r => [r.owner, r.slot, r.color.join()]));
      expect(parts(review)).not.toEqual(parts(fresh));
      const kept = (m: SiteModel) => m.parts.filter(p => p.owner === 'site' || p.owner.startsWith('court-pavement:')).map(p => `${p.owner}|${p.slot}|${p.geometry.getAttribute('position').count}`).sort();
      expect(kept(rendering)).toEqual(kept(fresh));
      expect(rendering.groundStats.mesh!.ms.ground).toBeLessThan(100);
    } finally { review.dispose(); rendering.dispose(); fresh.dispose(); }
  });

  it('a hazard is the same region in both looks: in Review it is drawn in its hatch on the parcel\'s lawn, one sheet, and the rendering takes the mesh as Review cut it', () => {
    const data = plan();
    // a held-out floodplain on the parcel, 33 ft square, as a plan draws one
    const [cx, cy] = data.lawn[0]!.polygon[0]!.reduce((a, p) => [a[0]! + p[0]! / data.lawn[0]!.polygon[0]!.length, a[1]! + p[1]! / data.lawn[0]!.polygon[0]!.length], [0, 0]);
    const sq = [[cx! - 5, cy! - 5], [cx! + 5, cy! - 5], [cx! + 5, cy! + 5], [cx! - 5, cy! + 5], [cx! - 5, cy! - 5]];
    data.polygons.push({ id: 'test-flood', kind: 'greenspace', hazard: 'floodplain', polygon: [sq] } as typeof data.polygons[number]);
    const review = buildSiteModel(data, { keepParts: true, light: true, noContext: true, review: true });
    const rendering = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try {
      const flood = (m: SiteModel) => m.groundMesh!.regions.find(r => r.owner === 'pavement:test-flood');
      expect(flood(review)).toBeTruthy();
      // (the hatch is the region's own finish, opaque, in the colour the see-through hatch over the lawn was)
      expect(flood(review)!.slot).toBe('site-hatch-ground|flat');
      expect(flood(review)!.color).toEqual(hatchOnLawn([156, 199, 247, 255], review.groundMesh!.regions.find(r => r.owner === 'site')!.color as [number, number, number, number]));
      // and nothing is laid over it: a copy of the mesh 3/8 in up was 20,642 triangles at 2400 W Heiman St
      expect(review.parts.some(p => p.owner === 'hazard:test-flood')).toBe(false);
      expect(rendering.groundStats.mesh!.ms.reused).toBe(1);
      expect(flood(rendering)!.color).not.toEqual(flood(review)!.color);
    } finally { review.dispose(); rendering.dispose(); }
  });

  /** an open stretch of the parcel's own lawn, `half` m each way of its middle, as a first model of the plan draws it */
  const openLawn = (half: number): [number, number] => {
    const first = buildSiteModel(plan(), { keepParts: true, light: true, noContext: true, review: true });
    const lawnAt = (x: number, y: number) => first.groundMesh!.regions[first.groundMesh!.mesh.finishAt(x, y)]?.owner === 'site';
    const [wx0, wx1, wy0, wy1] = first.groundMesh!.mesh.window;
    let spot: [number, number] | null = null;
    for (let x = wx0; !spot && x < wx1; x += 2) for (let y = wy0; !spot && y < wy1; y += 2) {
      if ([-half, 0, half].every(dx => [-half, 0, half].every(dy => lawnAt(x + dx, y + dy)))) spot = [x, y];
    }
    first.dispose();
    expect(spot).toBeTruthy();
    return spot!;
  };
  const square = (cx: number, cy: number, h: number) => [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h], [cx - h, cy - h]];

  it('a yard is the same region in both looks: in the parcel\'s lawn in Review, its own shade in the rendering', () => {
    const data = plan();
    const [cx, cy] = openLawn(6);
    data.lots = [square(cx, cy, 5)];
    const review = buildSiteModel(data, { keepParts: true, light: true, noContext: true, review: true });
    const rendering = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try {
      const yard = (m: SiteModel) => m.groundMesh!.regions.find(r => r.owner === 'lot:1');
      expect(yard(review)!.color).toEqual(review.groundMesh!.regions.find(r => r.owner === 'site')!.color);
      expect(yard(rendering)!.color).not.toEqual(yard(review)!.color);
      expect(rendering.groundStats.mesh!.ms.reused).toBe(1);
      expect(rendering.groundStats.mesh!.ms.ground).toBeLessThan(100);
    } finally { review.dispose(); rendering.dispose(); }
  });

  it('a basin is a region of the mesh in both looks: drawn in the plan\'s fill in Review, as the rain garden\'s bed in the rendering', () => {
    const data = plan();
    const [cx, cy] = openLawn(6);
    data.polygons.push({ id: 'test-basin', kind: 'pond', stormwaterRole: 'basin-footprint', polygon: [square(cx, cy, 4)] } as typeof data.polygons[number]);
    const review = buildSiteModel(data, { keepParts: true, light: true, noContext: true, review: true });
    const rendering = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try {
      const basin = (m: SiteModel, owner: string) => m.groundMesh!.regions.find(r => r.owner === owner);
      const inReview = basin(review, 'pavement:test-basin'), inRendering = basin(rendering, 'stormwater:test-basin');
      expect(inReview?.emit).not.toBe(false);
      expect(inRendering?.emit).not.toBe(false);
      expect(inRendering!.rings).toEqual(inReview!.rings);
      expect(review.groundMesh!.regions[review.groundMesh!.mesh.finishAt(cx - 2, cy)]).toBe(inReview);
      expect(rendering.groundStats.mesh!.ms.reused).toBe(1);
      // Review draws it as the mesh's own triangles, at the plan's heights: laid over a cut in the mesh at 3.3 ft it
      // stood 30 in off the ground round it at 4701 Bowfield Dr's pond, where trees and cars read the mesh
      expect(review.groundMesh!.mesh.groups.some(g => g.owner === 'pavement:test-basin' && g.index.length > 0)).toBe(true);
      const fill = review.parts.filter(p => p.owner === 'pavement:test-basin');
      expect(fill.length).toBeGreaterThan(0);
      const plan = review.grade!.terrain, mesh = review.groundMesh!.mesh;
      let worst = 0, n = 0;
      for (const f of fill) {
        const a = f.geometry.getAttribute('position');
        for (let i = 0; i < a.count; i++) {
          const x = a.getX(i), y = a.getY(i);
          worst = Math.max(worst, Math.abs(a.getZ(i) - mesh.heightAt(x, y)), Math.abs(a.getZ(i) - plan.heightAt(x, y)) - 0.0127);
          n++;
        }
      }
      expect(n).toBeGreaterThan(3);
      expect(worst).toBeLessThan(0.002);
      // the rendering draws it too, as the rain garden's planted bed at the plan's heights, and lays no banks, bed or
      // channel over it: laid over it 21 in deep at most, they stood up to 41 in off the plan beside the walls in 4701
      // Bowfield Dr's pond, and the channel's stones overhung a wall's step 63 in over the plan
      expect(rendering.parts.some(p => p.owner === 'stormwater:test-basin')).toBe(true);
      expect(rendering.parts.some(p => /^stormwater:test-basin:\d+:(bank|media|channel)$/.test(p.owner))).toBe(false);
    } finally { review.dispose(); rendering.dispose(); }
  });

  it('a ramp to the street is a region of the mesh at the plan\'s heights, not a ramp laid over it (ground mesh step 8)', () => {
    const data = plan();
    const [cx, cy] = openLawn(5);
    data.polygons.push({ id: 'test-ramp', kind: 'driveway', ramp: { mouth: [[cx - 2, cy - 4], [cx + 2, cy - 4]], lengthM: 8 }, polygon: [square(cx, cy, 2)] } as typeof data.polygons[number]);
    const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try {
      const mesh = model.groundMesh!.mesh;
      expect(model.groundMesh!.regions[mesh.finishAt(cx, cy)]?.owner).toBe('driveway:test-ramp');
      expect(mesh.heightAt(cx, cy)).toBeCloseTo(model.grade!.terrain.heightAt(cx, cy), 2);
      // and nothing else is drawn there of its own: the mesh's part is the only one
      const own = model.parts.filter(p => p.owner === 'driveway:test-ramp');
      const groups = mesh.groups.filter(g => g.owner === 'driveway:test-ramp' && g.index.length);
      expect(groups.length).toBeGreaterThan(0);
      expect(own.length).toBe(groups.length);
    } finally { model.dispose(); }
  });

  it('a mapped street is regions and lines of the mesh at the plan\'s heights: carriageway, walks, verge and curbs (ground mesh step 8)', () => {
    const data = plan();
    const ring = data.lawn[0]!.polygon[0]!;
    const xs = ring.map(p => p[0]!), ys = ring.map(p => p[1]!);
    // a street along the parcel's south side, 40 ft off it
    const y = Math.min(...ys) - 12, path = [[Math.min(...xs) - 30, y], [Math.max(...xs) + 30, y]];
    data.roads.push({ id: 'test-road', path } as typeof data.roads[number]);
    const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try {
      const gm = model.groundMesh!, plan = model.grade!.terrain, x = (Math.min(...xs) + Math.max(...xs)) / 2;
      const at = (dy: number) => gm.regions[gm.mesh.finishAt(x, y + dy)]?.owner;
      expect(at(0)).toBe('street:test-road');
      expect(at(-5.9)).toBe('street:test-road:walk');
      expect(at(-4.5)).toBe('street:test-road:verge');
      // the crown is a line of the mesh, and the street is the plan's to 1/2 in along it: laid as ribbons on the
      // frontage's road profile, 1023 21st Ave N's road-5 ran at 19.9% where the plan has 10.6%
      for (let k = -20; k <= 20; k++) expect(Math.abs(gm.mesh.heightAt(x + k, y) - plan.heightAt(x + k, y))).toBeLessThan(0.0127);
      expect(gm.lines.some(l => l.kind === 'crease' && l.path.length === 2 && l.path.every(p => p[1] === y))).toBe(true);
      // nothing of the street is laid over the mesh: every part it owns is one of the mesh's, but its curbs and blades
      for (const owner of ['street:test-road', 'street:test-road:walk', 'street:test-road:verge']) {
        expect(model.parts.filter(p => p.owner === owner).length).toBe(gm.mesh.groups.filter(g => g.owner === owner && g.index.length).length);
      }
      expect(model.parts.some(p => /^street:test-road:(asphalt|curb|walk|joint|verge-soil)$/.test(p.owner) && !gm.mesh.groups.some(g => g.owner === p.owner))).toBe(false);
      // its curbs are cut into the mesh and built on it, as a street's between parcels are
      expect(gm.regions.some(r => /^street:test-road:\d+(-\d+)?:curb$/.test(r.owner))).toBe(true);
      // (each curb owns its gutter, a part of the mesh, and its section, built on the mesh)
      const curbOwners = [...new Set(model.parts.map(p => p.owner).filter(o => /^street:test-road:\d+(-\d+)?:curb$/.test(o)))];
      expect(curbOwners.length).toBeGreaterThan(0);
      for (const o of curbOwners) expect(model.parts.filter(p => p.owner === o).length).toBeGreaterThan(gm.mesh.groups.filter(g => g.owner === o && g.index.length).length);
    } finally { model.dispose(); }
  });

  it('a stormwater reservation is the same region in both looks: in the plan\'s own colour in Review, as turf in the rendering', () => {
    const data = plan();
    // an open stretch of the parcel's own lawn, 40 ft square, as a first model of the plan draws it
    const first = buildSiteModel(plan(), { keepParts: true, light: true, noContext: true, review: true });
    const lawnAt = (x: number, y: number) => first.groundMesh!.regions[first.groundMesh!.mesh.finishAt(x, y)]?.owner === 'site';
    const [wx0, wx1, wy0, wy1] = first.groundMesh!.mesh.window;
    let spot: [number, number] | null = null;
    for (let x = wx0; !spot && x < wx1; x += 2) for (let y = wy0; !spot && y < wy1; y += 2) {
      if ([-6, 0, 6].every(dx => [-6, 0, 6].every(dy => lawnAt(x + dx, y + dy)))) spot = [x, y];
    }
    first.dispose();
    expect(spot).toBeTruthy();
    const [cx, cy] = spot!;
    const sq = [[cx - 2.5, cy - 2.5], [cx + 2.5, cy - 2.5], [cx + 2.5, cy + 2.5], [cx - 2.5, cy + 2.5], [cx - 2.5, cy - 2.5]];
    data.polygons.push({ id: 'test-pond', kind: 'pond', stormwaterRole: 'reservation', polygon: [sq] } as typeof data.polygons[number]);
    // and a greenspace round it, listed before it, as the held-out area round the pond is at 2622 W Heiman St
    const round = [[cx - 5, cy - 5], [cx + 5, cy - 5], [cx + 5, cy + 5], [cx - 5, cy + 5], [cx - 5, cy - 5]];
    data.polygons.unshift({ id: 'test-green', kind: 'greenspace', polygon: [round] } as typeof data.polygons[number]);
    const review = buildSiteModel(data, { keepParts: true, light: true, noContext: true, review: true });
    const rendering = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try {
      const pond = (m: SiteModel) => m.groundMesh!.regions.find(r => r.owner === 'stormwater:test-pond:0');
      expect(pond(review)).toBeTruthy();
      expect(pond(review)!.priority).toBe(pond(rendering)!.priority);
      expect(pond(review)!.color).not.toEqual(pond(rendering)!.color);
      expect(rendering.groundStats.mesh!.ms.reused).toBe(1);
      // the pond is drawn over the greenspace round it, in both looks
      for (const m of [review, rendering]) expect(m.groundMesh!.regions[m.groundMesh!.mesh.finishAt(cx, cy)]!.owner).toBe('stormwater:test-pond:0');
    } finally { review.dispose(); rendering.dispose(); }
  });
});
