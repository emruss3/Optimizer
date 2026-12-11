import { beforeAll, describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { pointInPolygon } from '../scene/frame';
import { buildSiteModel, type SiteModel } from './siteScene';
import { openTopEdges } from './groundMeshEdges';
import { buildGroundMesh, type GroundRegion } from './groundMesh';
import { offsetRing, wallLines } from './groundRegions';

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

const plan = (): MassingData => {
  const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
  const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
  const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
  data.trees = [];
  return data;
};
const build = (data: MassingData, groundMesh: boolean) => buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh });

/** The first word of an owner: what kind of thing is drawn ('site', 'pavement', 'court-pavement', 'approach', ...). */
const kind = (owner: string) => owner.split(':')[0]!;
/** Not ground: things that stand on it or are painted on it, which the single mesh does not draw. */
const NOT_GROUND = /^(building|curb|stripes|hazard|plinth|retaining|portfolio|tree|car|cars|site-trees|foundation-bed|front-island|entry|plant|shrub|bush)/;

/** The kind of the highest up-facing ground part over each point, read from the parts' own triangles. */
function topKinds(model: SiteModel): (x: number, y: number) => string | null {
  const at = tops(model);
  return (x, y) => at(x, y)?.kind ?? null;
}

/** The highest up-facing ground part over each point: its kind and its height. */
function tops(model: SiteModel): (x: number, y: number) => { kind: string; z: number } | null {
  const tris: Array<{ t: number[]; kind: string }> = [];
  for (const p of model.parts) {
    const k = kind(p.owner);
    if (NOT_GROUND.test(k) || /joints|scoring|fringe/.test(p.owner)) continue;
    const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry;
    const a = g.getAttribute('position');
    for (let i = 0; i + 2 < a.count; i += 3) {
      const t = [a.getX(i), a.getY(i), a.getZ(i), a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1), a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)];
      const nz = (t[3]! - t[0]!) * (t[7]! - t[1]!) - (t[4]! - t[1]!) * (t[6]! - t[0]!);
      if (nz > 1e-6) tris.push({ t, kind: k });
    }
  }
  return (x, y) => {
    let best: string | null = null, z = -Infinity;
    for (const { t, kind: k } of tris) {
      if (x < Math.min(t[0]!, t[3]!, t[6]!) || x > Math.max(t[0]!, t[3]!, t[6]!) || y < Math.min(t[1]!, t[4]!, t[7]!) || y > Math.max(t[1]!, t[4]!, t[7]!)) continue;
      const d = (t[4]! - t[7]!) * (t[0]! - t[6]!) + (t[6]! - t[3]!) * (t[1]! - t[7]!);
      const u = ((t[4]! - t[7]!) * (x - t[6]!) + (t[6]! - t[3]!) * (y - t[7]!)) / d, v = ((t[7]! - t[1]!) * (x - t[6]!) + (t[0]! - t[6]!) * (y - t[7]!)) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const h = u * t[2]! + v * t[5]! + (1 - u - v) * t[8]!;
      if (h > z) { z = h; best = k; }
    }
    return best == null ? null : { kind: best, z };
  };
}

describe('the single ground mesh is cut from the finishes the scene drew before (owner, 12-10: "the grading plane and the 3d model need ot match")', () => {
  it('draws each point of the parcel in the finish the separate sheets drew on top there, at 99% of points or better', () => {
    const data = plan();
    const before = build(data, false), after = build(data, true);
    try {
      expect(before.groundMesh).toBeNull();
      const mesh = after.groundMesh!;
      expect(mesh).toBeTruthy();
      const top = topKinds(before);
      const parcel = data.lawn[0]!.polygon;
      const buildings = data.polygons.filter(p => p.building);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of parcel[0]!) { x0 = Math.min(x0, x!); x1 = Math.max(x1, x!); y0 = Math.min(y0, y!); y1 = Math.max(y1, y!); }
      const pairs = new Map<string, number>();
      const nearCurb = (x: number, y: number) => data.curbs.some(c => c.path.slice(1).some((q, i) => {
        const p = c.path[i]!, dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t) < 0.62;
      }));
      let n = 0, same = 0;
      // every 3.3 ft, a little off the lattice so no point falls on a line
      for (let y = y0 + 0.37; y < y1; y += 1) for (let x = x0 + 0.41; x < x1; x += 1) {
        if (!pointInPolygon(x, y, parcel) || buildings.some(b => pointInPolygon(x, y, b.polygon))) continue;
        const was = top(x, y);
        if (!was) continue;
        const r = mesh.regions[mesh.mesh.finishAt(x, y)];
        const now = r ? kind(r.owner) : 'ground';
        n++;
        // the curb's gutter (24 in inside its line) and its top and back (7 in behind) were drawn by the curb before
        // too, as a solid laid over the paving and the lawn; the mesh draws them as the curb's own
        if (now === was || (now === 'curb' && nearCurb(x, y))) same++;
        else pairs.set(`${was} -> ${now}`, (pairs.get(`${was} -> ${now}`) ?? 0) + 1);
      }
      expect(n).toBeGreaterThan(1500);
      expect(same / n, JSON.stringify([...pairs])).toBeGreaterThanOrEqual(0.99);
    } finally { before.dispose(); after.dispose(); }
  });

  it('keeps today\'s owners and material slots for the ground, and leaves no slit and no open edge', () => {
    const data = plan();
    const before = build(data, false), after = build(data, true);
    try {
      const known = new Set(before.parts.map(p => `${kind(p.owner)}|${p.slot}`));
      const mesh = after.groundMesh!.mesh;
      for (const g of mesh.groups) if (!g.face) expect(known, `${g.owner} ${g.slot}`).toContain(`${kind(g.owner)}|${g.slot.split('|')[0]}`);
      // the parts the scene keeps from the mesh carry the same names
      const fromMesh = new Set(mesh.groups.map(g => `${g.owner}|${g.slot.split('|')[0]}`));
      expect(after.parts.filter(p => fromMesh.has(`${p.owner}|${p.slot}`)).length).toBeGreaterThan(0);
      expect(mesh.stats.openEdges).toBe(0);
      const cutOut = after.groundMesh!.regions.filter(r => r.emit === false);
      const edges = openTopEdges(mesh, (x, y) => cutOut.some(r => pointInPolygon(x, y, r.rings)));
      expect(edges.open, edges.examples.join('; ')).toBe(0);
    } finally { before.dispose(); after.dispose(); }
  });

  it('lifts nothing that is ground: what is drawn is the plan, and what stands on the ground stands on the mesh', () => {
    const data = plan();
    const before = build(data, false), after = build(data, true);
    try {
      const grade = after.grade!.terrain, mesh = after.groundMesh!.mesh;
      const parcel = data.lawn[0]!.polygon;
      const buildings = data.polygons.filter(p => p.building);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of parcel[0]!) { x0 = Math.min(x0, x!); x1 = Math.max(x1, x!); y0 = Math.min(y0, y!); y1 = Math.max(y1, y!); }
      const was = tops(before), now = tops(after);
      const off = { before: [] as number[], after: [] as number[] };
      for (let y = y0 + 0.37; y < y1; y += 1) for (let x = x0 + 0.41; x < x1; x += 1) {
        if (!pointInPolygon(x, y, parcel) || buildings.some(b => pointInPolygon(x, y, b.polygon))) continue;
        const a = was(x, y), b = now(x, y);
        if (!a || !b || a.kind === 'approach' || b.kind === 'approach') continue;
        off.before.push(Math.abs(a.z - grade.heightAt(x, y)) / 0.0254);
        off.after.push(Math.abs(b.z - grade.heightAt(x, y)) / 0.0254);
        // trees, cars and the camera stand on the drawn top
        expect(after.groundAt(x, y)).toBe(mesh.heightAt(x, y));
      }
      const share = (l: number[], inches: number) => l.filter(v => v > inches).length / l.length;
      const median = (l: number[]) => [...l].sort((p, q) => p - q)[Math.floor(l.length / 2)]!;
      expect(off.after.length).toBeGreaterThan(1500);
      // the separate sheets: a median 1.2 in off the plan and over half the parcel more than an inch off (measured 54.6%)
      expect(median(off.before)).toBeGreaterThan(1);
      expect(share(off.before, 1)).toBeGreaterThan(0.4);
      // the mesh: a median under 1/16 in (measured 0.01 in); 2.4% more than an inch off, where the plan bends inside a
      // cell or steps on no line the mesh was given (walls, step 6 of the build plan)
      expect(median(off.after)).toBeLessThan(1 / 16);
      expect(share(off.after, 1)).toBeLessThan(0.04);
      expect(share(off.after, 6)).toBeLessThan(0.01);
    } finally { before.dispose(); after.dispose(); }
  });
});

describe('a retaining wall is a line of the mesh on the plan\'s own step', () => {
  // A terrace 3 ft over the ground beside it, walled all along. Its edge (the plan's step) runs aslant, 8 in to 18 in
  // north of the grid line the grading's wall scan put the wall pieces on (the scan reads the plan only at the middles of
  // 1 m squares).
  const edge = (x: number) => 10.3 + 0.005 * x;
  const heightAt = (x: number, y: number) => (y > edge(x) ? 3 * 0.3048 + 0.01 * x : 0.005 * y);
  const walls = Array.from({ length: 52 }, (_, i) => ({ path: [[i - 21, 10], [i - 20, 10]] as Array<[number, number]>, bottomM: 0, topM: 3 * 0.3048, height_ft: 3, length_ft: 3.3, face_sf: 9.8 }));
  const grade = { walls, terrain: { heightAt } } as unknown as Pick<import('./terrain').Grade, 'walls' | 'terrain'>;
  const IN = 0.0254;

  it('draws the ground within 3 ft of the wall as the plan, and the face from the ground on one side to the other', () => {
    const lines = wallLines(grade, { slot: 'concrete|solid', color: [148, 146, 140, 255] });
    expect(lines.unstepped).toEqual([]);
    // the line runs on the step, not on the grid line 12 in to 18 in from it
    for (const l of lines) for (const p of l.path) expect(Math.abs(p[1]! - edge(p[0]!))).toBeLessThan(0.002);
    const lawn: GroundRegion = { owner: 'site', slot: 'grass|flat', color: [96, 132, 72, 255], priority: 10, rings: [[[-20, -20], [30, -20], [30, 40], [-20, 40], [-20, -20]]], heightClass: 0 };
    const mesh = buildGroundMesh(heightAt, [lawn], lines, [-20, 30, -20, 40]);
    // every point from 3 ft south of the wall to 3 ft north of it, but for the 1/16 in either side of the step itself
    let worst = 0, n = 0;
    for (let x = -15.87; x < 25; x += 0.21) for (let y = 9.1; y < 10.9; y += 0.037) {
      if (Math.abs(y - edge(x)) < IN / 16) continue;
      worst = Math.max(worst, Math.abs(mesh.heightAt(x, y) - heightAt(x, y))); n++;
    }
    expect(n).toBeGreaterThan(8000);
    expect(worst / IN, 'ground beside the wall off the plan, in').toBeLessThan(1 / 16);
    // the wall's face, owned by the wall: each corner is the ground on one side of the step or the other
    const faces = mesh.groups.filter(g => g.face);
    expect(faces.length).toBeGreaterThan(0);
    // every face along the walled stretch is the wall's, not the lawn's (past x = 31 the walls end and the plan's step
    // runs on as open ground)
    let notWall = 0;
    for (const g of faces) for (let t = 0; t < g.index.length; t += 3) {
      if ([0, 1, 2].every(c => g.position[g.index[t + c]! * 3]! > -19.9 && g.position[g.index[t + c]! * 3]! < 30.9) && !g.owner.startsWith('retaining:')) notWall++;
    }
    expect(notWall, 'faces on the walled stretch not owned by a wall').toBe(0);
    let corners = 0;
    for (const g of faces) for (let k = 0; k < g.position.length; k += 3) {
      const x = g.position[k]!, y = g.position[k + 1]!, z = g.position[k + 2]!, lo = 0.005 * y, hi = 3 * 0.3048 + 0.01 * x;
      expect(Math.min(Math.abs(z - lo), Math.abs(z - hi)) / IN).toBeLessThan(1 / 16);
      corners++;
    }
    expect(corners).toBeGreaterThan(20);
    expect(openTopEdges(mesh).open).toBe(0);
  });
});

describe('a step the grading found from two sides is one wall line', () => {
  // A terrace 3 ft over the ground beside it whose edge runs aslant (2 in 5) across the grading's 1 m squares. The
  // grading's scan puts a wall piece on every square edge whose two middles differ by more than a 3:1 slope allows, so
  // the step is found by the pieces across it and the pieces along it, an inch or less apart: before, two lines, with a
  // sliver between them whose tops stood on end (54 in slits at 4701 Bowfield Dr).
  const edge = (x: number) => 10.3 + 0.4 * x;
  const heightAt = (x: number, y: number) => (y > edge(x) ? 3 * 0.3048 : 0);
  const walls: Array<{ path: Array<[number, number]>; bottomM: number; topM: number; height_ft: number; length_ft: number; face_sf: number }> = [];
  for (let i = -2; i < 8; i++) for (let j = 7; j < 15; j++) {
    const here = heightAt(i + 0.5, j + 0.5);
    if (Math.abs(heightAt(i + 1.5, j + 0.5) - here) > 0.3) walls.push({ path: [[i + 1, j], [i + 1, j + 1]], bottomM: 0, topM: 3 * 0.3048, height_ft: 3, length_ft: 3.3, face_sf: 9.8 });
    if (Math.abs(heightAt(i + 0.5, j + 1.5) - here) > 0.3) walls.push({ path: [[i, j + 1], [i + 1, j + 1]], bottomM: 0, topM: 3 * 0.3048, height_ft: 3, length_ft: 3.3, face_sf: 9.8 });
  }
  const grade = { walls, terrain: { heightAt } } as unknown as Pick<import('./terrain').Grade, 'walls' | 'terrain'>;
  const IN = 0.0254;

  it('draws no stretch of the step twice, and no top on end beside it', () => {
    const lines = wallLines(grade, { slot: 'concrete|solid', color: [148, 146, 140, 255] });
    expect(lines.length).toBeGreaterThan(0);
    // no stretch over 4 in of one line lies within 1 in of another line all along
    const segs = lines.flatMap((l, n) => l.path.slice(1).map((b, k) => ({ n, a: l.path[k]!, b })));
    const near = (x: number, y: number, other: number) => segs.some(s => {
      if (s.n === other) return false;
      const dx = s.b[0]! - s.a[0]!, dy = s.b[1]! - s.a[1]!, t = Math.max(0, Math.min(1, ((x - s.a[0]!) * dx + (y - s.a[1]!) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - s.a[0]! - dx * t, y - s.a[1]! - dy * t) < IN;
    });
    const twice = segs.filter(s => Math.hypot(s.b[0]! - s.a[0]!, s.b[1]! - s.a[1]!) > 4 * IN
      && [0.1, 0.5, 0.9].every(t => near(s.a[0]! + (s.b[0]! - s.a[0]!) * t, s.a[1]! + (s.b[1]! - s.a[1]!) * t, s.n)));
    expect(twice.length, 'stretches of the step drawn twice').toBe(0);
    const lawn: GroundRegion = { owner: 'site', slot: 'grass|flat', color: [96, 132, 72, 255], priority: 10, rings: [[[-4, 4], [10, 4], [10, 18], [-4, 18], [-4, 4]]], heightClass: 0 };
    const mesh = buildGroundMesh(heightAt, [lawn], lines, [-4, 10, 4, 18]);
    let onEnd = 0;
    for (const g of mesh.groups) {
      if (g.face) continue;
      for (let t = 0; t < g.index.length; t += 3) {
        const P = [0, 1, 2].map(c => [0, 1, 2].map(k => g.position[g.index[t + c]! * 3 + k]!));
        const ux = P[1]![0]! - P[0]![0]!, uy = P[1]![1]! - P[0]![1]!, uz = P[1]![2]! - P[0]![2]!, vx = P[2]![0]! - P[0]![0]!, vy = P[2]![1]! - P[0]![1]!, vz = P[2]![2]! - P[0]![2]!;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
        // (along the walled stretch: past x = -2 and x = 8 the grading put no pieces and the step is the plan's ramp)
        if (nl > 1e-9 && Math.abs(nz) / nl < 0.5 && P.every(q => q[0]! > -1 && q[0]! < 7)) onEnd++;
      }
    }
    expect(onEnd, 'tops steeper than 60 degrees').toBe(0);
    expect(openTopEdges(mesh).open).toBe(0);
  });
});

describe('the bends round a pad', () => {
  it('are the ring grown by the walk and by the 10 ft slope away, the same distance off it all round', () => {
    const ring = [[0, 0], [12, 0], [12, 8], [0, 8]];
    for (const d of [1.2, 1.2 + 3.048]) {
      const grown = offsetRing(ring, d);
      expect(grown.length).toBeGreaterThan(8);
      for (const p of grown) {
        // the distance to the rectangle
        const dx = Math.max(0 - p[0]!, 0, p[0]! - 12), dy = Math.max(0 - p[1]!, 0, p[1]! - 8);
        expect(Math.hypot(dx, dy)).toBeCloseTo(d, 6);
      }
    }
  });
});

describe('a wall whose pieces miss each other by a square is one line along the step', () => {
  // As at 4701 Bowfield Dr at 56 ft, -22 ft: the step runs aslant, the grading put one piece on the grid line below it and
  // the next on the grid line above it, and none across the corner between them. The line is run on along the step from
  // each piece's end, so the step between them is drawn by the line and not as tops on end with nothing under them.
  const edge = (x: number) => -21.5 + 0.28 * (x - 56);
  const heightAt = (x: number, y: number) => (y > edge(x) ? 2.3 : 1.65);
  const piece = (a: [number, number], b: [number, number]) => ({ path: [a, b], bottomM: 1.65, topM: 2.3, height_ft: 2.1, length_ft: 3.3, face_sf: 7 });
  const grade = { walls: [piece([55, -22], [56, -22]), piece([56, -21], [57, -21])], terrain: { heightAt } } as unknown as Pick<import('./terrain').Grade, 'walls' | 'terrain'>;
  const IN = 0.0254;

  it('runs the line on between the two pieces, on the step', () => {
    const lines = wallLines(grade, { slot: 'concrete|solid', color: [148, 146, 140, 255] });
    expect(lines.traced).toBeGreaterThan(0);
    for (const l of lines) for (const p of l.path) expect(Math.abs(p[1]! - edge(p[0]!))).toBeLessThan(0.002);
    const lawn: GroundRegion = { owner: 'site', slot: 'grass|flat', color: [96, 132, 72, 255], priority: 10, rings: [[[50, -27], [62, -27], [62, -16], [50, -16], [50, -27]]], heightClass: 0 };
    const mesh = buildGroundMesh(heightAt, [lawn], lines, [50, 62, -27, -16]);
    // between the pieces' ends (55.6 ft to 56.6 ft along) the ground beside the step is the plan's, not a ramp
    let worst = 0;
    for (let x = 55.6; x < 56.6; x += 0.05) for (const d of [-0.3, -0.1, -0.03, 0.03, 0.1, 0.3]) {
      const y = edge(x) + d;
      worst = Math.max(worst, Math.abs(mesh.heightAt(x, y) - heightAt(x, y)));
    }
    expect(worst / IN, 'ground beside the step between the pieces, off the plan, in').toBeLessThan(1 / 16);
    expect(openTopEdges(mesh).open).toBe(0);
  });
});

describe('a step that turns past the end of its wall\'s pieces', () => {
  // The grading puts wall pieces where two 1 m squares' middles differ by more than a 3:1 slope allows, so where the
  // plan's step turns a corner the pieces can stop short of it. The step is traced along the plan itself, round the turn,
  // so the line runs on where the step does (before, a line was run on straight ahead from a piece's end only).
  it('is a line all along the turned stretch, 60 and 90 degrees', () => {
    for (const turn of [Math.PI / 2, Math.PI / 3]) {
      const cx = 6.4, cy = 10.3, ux = Math.cos(turn), uy = Math.sin(turn);
      const high = (x: number, y: number) => (x <= cx ? y < cy : (x - cx) * uy - (y - cy) * ux > 0 && y < cy + 3.5);
      const heightAt = (x: number, y: number) => (high(x, y) ? 0.9 : 0) + 0.01 * x;
      const walls = Array.from({ length: 6 }, (_, i) => ({ path: [[i, 10], [i + 1, 10]] as Array<[number, number]>, bottomM: 0, topM: 0.9, height_ft: 3, length_ft: 3.3, face_sf: 9.8 }));
      const lines = wallLines({ walls, terrain: { heightAt } } as unknown as Pick<import('./terrain').Grade, 'walls' | 'terrain'>, { slot: 'concrete|solid', color: [148, 146, 140, 255] });
      const near = (x: number, y: number) => lines.some(l => l.path.some((p, k) => {
        if (!k) return false;
        const a = l.path[k - 1]!, dx = p[0]! - a[0]!, dy = p[1]! - a[1]!, s = Math.max(0, Math.min(1, ((x - a[0]!) * dx + (y - a[1]!) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - a[0]! - dx * s, y - a[1]! - dy * s) < 0.0127;
      }));
      // every 4 in along the 3 m past the corner, a line within 1/2 in
      for (let t = 0.1; t < 3; t += 0.1) expect(near(cx + ux * t, cy + uy * t), `${Math.round(turn * 180 / Math.PI)} degrees, ${t.toFixed(1)} m past the corner`).toBe(true);
    }
  });
});

describe('a wall\'s step that the outline of a finish carries', () => {
  // A terrace 3 ft over the ground beside it, its step exactly on the line between two finishes (the parcel's lawn and a
  // lot, as along 4701 Bowfield Dr's parcel line). The outline is cut already and carries the step; the face it draws
  // there is the wall's, not a lawn face 3 ft high.
  const heightAt = (x: number, y: number) => (y > 10.3 ? 3 * 0.3048 + 0.01 * x : 0.005 * y);
  const walls = Array.from({ length: 40 }, (_, i) => ({ path: [[i - 15, 10], [i - 14, 10]] as Array<[number, number]>, bottomM: 0, topM: 3 * 0.3048, height_ft: 3, length_ft: 3.3, face_sf: 9.8 }));
  const grade = { walls, terrain: { heightAt } } as unknown as Pick<import('./terrain').Grade, 'walls' | 'terrain'>;
  const onEdge = Object.assign((_x: number, y: number) => Math.abs(y - 10.3) < 0.0127, { nearest: (x: number, y: number) => (Math.abs(y - 10.3) < 0.0127 ? [x, 10.3] : null) });
  const site: GroundRegion = { owner: 'site', slot: 'grass|flat', color: [96, 132, 72, 255], priority: 10, rings: [[[-20, -20], [30, -20], [30, 10.3], [-20, 10.3]]], heightClass: 0 };
  const lot: GroundRegion = { owner: 'lot:1', slot: 'grass|flat', color: [96, 132, 72, 255], priority: 20, rings: [[[-20, 10.3], [30, 10.3], [30, 40], [-20, 40]]], heightClass: 0 };

  it('is listed as the wall\'s face line, and every face along it is the wall\'s', () => {
    const lines = wallLines(grade, { slot: 'concrete|solid', color: [148, 146, 140, 255] }, onEdge);
    const carried = lines.filter(l => l.kind === 'face');
    expect(lines.filter(l => l.kind === 'wall').every(l => l.path.every(p => Math.abs(p[1]! - 10.3) < 0.03))).toBe(true);
    const span = carried.reduce((t, l) => t + Math.abs(l.path[l.path.length - 1]![0]! - l.path[0]![0]!), 0);
    expect(span, 'length of the step listed as the wall\'s face line, m').toBeGreaterThan(35);
    const mesh = buildGroundMesh(heightAt, [site, lot], lines, [-20, 30, -20, 40]);
    let wall = 0, lawn = 0;
    for (const g of mesh.groups) if (g.face) for (let t = 0; t < g.index.length; t += 3) {
      const xs = [0, 1, 2].map(c => g.position[g.index[t + c]! * 3]!);
      if (!xs.every(x => x > -14 && x < 24)) continue;
      if (g.owner.startsWith('retaining:')) wall++; else lawn++;
    }
    expect(wall).toBeGreaterThan(0);
    expect(lawn, 'faces along the carried step not owned by the wall').toBe(0);
  });
});

describe('where the mesh holds the plan to 1/2 in', () => {
  it('on the parcel and 10 ft round it, and on a mapped street wherever it runs; not on the ground 20 ft off the parcel', () => {
    const data = plan();
    const ring = data.lawn[0]!.polygon[0]!;
    // the middle of the parcel's longest edge, and the way out of the parcel there
    let best = 0, mid = [0, 0], out = [0, 0];
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i]!, b = ring[i + 1]!, l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
      if (l <= best) continue;
      best = l; mid = [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
      out = [(b[1]! - a[1]!) / l, -(b[0]! - a[0]!) / l];
    }
    if (pointInPolygon(mid[0]! + out[0]! * 0.5, mid[1]! + out[1]! * 0.5, [ring])) out = [-out[0]!, -out[1]!];
    const off = (m: number): [number, number] => [mid[0]! + out[0]! * m, mid[1]! + out[1]! * m];
    // a mapped street 60 ft off the parcel, along it
    const along = [-out[1]!, out[0]!], [sx, sy] = off(18);
    data.roads.push({ id: 'test-far-road', path: [[sx - along[0]! * 40, sy - along[1]! * 40], [sx + along[0]! * 40, sy + along[1]! * 40]] });
    const model = build(data, true);
    try {
      const fine = model.groundMesh!.fine;
      expect(fine(...off(-2))).toBe(true);
      expect(fine(...off(2))).toBe(true);
      // (the ground 20 ft off is the survey, held to 6 in: held to 1/2 in out to 33 ft, the neighbours' lawns were 15,000
      // of 177,000 triangles at 2400 W Heiman St)
      expect(fine(...off(6))).toBe(false);
      expect(fine(...off(18))).toBe(true);
      expect(fine(...off(30))).toBe(false);
    } finally { model.dispose(); }
  });
});
