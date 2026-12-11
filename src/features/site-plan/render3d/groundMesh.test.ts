import { describe, expect, it } from 'vitest';
import { buildGroundMesh, PLAN_NO_LINE, PLAN_OFF_LINE, PLAN_SQUARES, PLAN_SQUARES_BAND_M, type GroundGroup, type GroundMesh, type GroundRegion } from './groundMesh';
import { openTopEdges } from './groundMeshEdges';

const IN = 0.0254;
const GREEN = [90, 140, 70, 255], GREY = [120, 120, 120, 255];
const rect = (x0: number, y0: number, x1: number, y1: number): number[][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const lawn = (ring: number[][], extra: Partial<GroundRegion> = {}): GroundRegion => ({ owner: 'site', slot: 'grass|flat', color: GREEN, priority: 10, rings: [ring], heightClass: 0, ...extra });
const paving = (id: string, ring: number[][], extra: Partial<GroundRegion> = {}): GroundRegion => ({ owner: `pavement:${id}`, slot: 'asphalt|flat', color: GREY, priority: 60, rings: [ring], heightClass: 1, paved: true, ...extra });
const WINDOW: [number, number, number, number] = [0.5, 64.5, 0.5, 64.5];

interface Tri { x: number[]; y: number[]; z: number[]; owner: string; face: boolean }
const triangles = (mesh: GroundMesh): Tri[] => {
  const out: Tri[] = [];
  for (const g of mesh.groups) for (let t = 0; t < g.index.length; t += 3) {
    const k = [g.index[t]!, g.index[t + 1]!, g.index[t + 2]!];
    out.push({ x: k.map(i => g.position[i * 3]!), y: k.map(i => g.position[i * 3 + 1]!), z: k.map(i => g.position[i * 3 + 2]!), owner: g.owner, face: g.face });
  }
  return out;
};
const planArea = (t: Tri): number => Math.abs((t.x[1]! - t.x[0]!) * (t.y[2]! - t.y[0]!) - (t.x[2]! - t.x[0]!) * (t.y[1]! - t.y[0]!)) / 2;
const topArea = (mesh: GroundMesh, owner?: string): number => triangles(mesh).filter(t => !t.face && (owner == null || t.owner === owner)).reduce((a, t) => a + planArea(t), 0);
const windowArea = (mesh: GroundMesh): number => (mesh.window[1] - mesh.window[0]) * (mesh.window[3] - mesh.window[2]);
/** Top edges, in 3D, that neither another top nor a face shares and that are not the window's border: each is a slit. */
const slits = (mesh: GroundMesh): number => {
  const key = (t: Tri, a: number, b: number): string => {
    const p = `${t.x[a]},${t.y[a]},${t.z[a]}`, q = `${t.x[b]},${t.y[b]},${t.z[b]}`;
    return p < q ? `${p}|${q}` : `${q}|${p}`;
  };
  const tops = new Map<string, number>(), faces = new Set<string>();
  const border = new Map<string, boolean>();
  const [x0, x1, y0, y1] = mesh.window;
  for (const t of triangles(mesh)) for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, k = key(t, a, b);
    if (t.face) { faces.add(k); continue; }
    tops.set(k, (tops.get(k) ?? 0) + 1);
    border.set(k, (t.x[a] === x0 && t.x[b] === x0) || (t.x[a] === x1 && t.x[b] === x1) || (t.y[a] === y0 && t.y[b] === y0) || (t.y[a] === y1 && t.y[b] === y1));
  }
  let n = 0;
  for (const [k, c] of tops) if (c === 1 && !border.get(k) && !faces.has(k)) n++;
  return n;
};
/** The drawn top under a point, found the slow way from the triangles themselves. */
const under = (mesh: GroundMesh, x: number, y: number): number => {
  for (const t of triangles(mesh)) {
    if (t.face) continue;
    const d = (t.y[1]! - t.y[2]!) * (t.x[0]! - t.x[2]!) + (t.x[2]! - t.x[1]!) * (t.y[0]! - t.y[2]!);
    const u = ((t.y[1]! - t.y[2]!) * (x - t.x[2]!) + (t.x[2]! - t.x[1]!) * (y - t.y[2]!)) / d, w = ((t.y[2]! - t.y[0]!) * (x - t.x[2]!) + (t.x[0]! - t.x[2]!) * (y - t.y[2]!)) / d;
    if (u >= 0 && w >= 0 && u + w <= 1) return u * t.z[0]! + w * t.z[1]! + (1 - u - w) * t.z[2]!;
  }
  return NaN;
};

describe('one ground mesh cut from the grading plan (owner, 12-10: "the grading plane and the 3d model need ot match")', () => {
  // a bank: level ground, then a 3:1 slope, the bend running at a slant across the lattice
  const bank = (x: number, y: number) => Math.max(0, (x + 0.37 * y - 30.2) / 3);
  const yard = [lawn(rect(-10, -10, 80, 80)), paving('drive', [[12.3, 9.7], [48.6, 14.2], [47.1, 22.9], [11.2, 18.4]])];

  it('draws every square foot of the window exactly once', () => {
    const mesh = buildGroundMesh(bank, yard, [], WINDOW);
    expect(Math.abs(topArea(mesh) / windowArea(mesh) - 1)).toBeLessThan(1e-6);
    expect(mesh.stats.openEdges).toBe(0);
  });

  it('leaves no slit where 26 ft cells stand beside 3.3 ft cells: a point on a shared border has one height for both', () => {
    const mesh = buildGroundMesh(bank, [lawn(rect(-10, -10, 80, 80))], [], WINDOW);
    const sizes = new Set(triangles(mesh).map(t => Math.round(Math.max(...t.x) - Math.min(...t.x))));
    expect(sizes.has(8)).toBe(true);
    expect(sizes.has(1)).toBe(true);
    expect(mesh.stats.openEdges).toBe(0);
    expect(slits(mesh)).toBe(0);
    // and with a paved outline cut through the same bend
    const cut = buildGroundMesh(bank, yard, [], WINDOW);
    expect(cut.stats.openEdges).toBe(0);
    expect(slits(cut)).toBe(0);
    expect(cut.stats.faceTriangles).toBe(0);
  });

  it('a plane takes only 26 ft cells and is reproduced', () => {
    const plane = (x: number, y: number) => 1 + 0.02 * x + 0.03 * y;
    const mesh = buildGroundMesh(plane, [], [], WINDOW);
    expect(mesh.stats.cells).toBe(64);
    expect(mesh.stats.triangles).toBe(128);
    for (let k = 0; k < 200; k++) {
      const x = 0.5 + ((k * 7.31) % 64), y = 0.5 + ((k * 3.77) % 64);
      expect(Math.abs(mesh.heightAt(x, y) - plane(x, y))).toBeLessThan(1e-6);
    }
  });

  // a slab 6 in above the ground round it, its edges off the lattice
  const slab = rect(10.3, 12.6, 20.3, 22.6);
  const stepped = (x: number, y: number) => (x > 10.3 && x < 20.3 && y > 12.6 && y < 22.6 ? 6 * IN : 0);

  it('a 6 in step round a square is four faces of exactly 6 in, and nothing else is a face', () => {
    const mesh = buildGroundMesh(stepped, [lawn(rect(-10, -10, 80, 80)), paving('slab', slab, { face: { owner: 'curb:slab', slot: 'concrete|flat', color: GREY } })], [], WINDOW);
    const faces = triangles(mesh).filter(t => t.face);
    expect(faces.length).toBeGreaterThan(0);
    const sides = new Set<string>();
    let area = 0;
    for (const t of faces) {
      expect(t.owner).toBe('curb:slab');
      expect(Math.min(...t.z)).toBe(0);
      expect(Math.max(...t.z)).toBeCloseTo(6 * IN, 6);
      const vertical = Math.max(...t.x) - Math.min(...t.x) < 1e-6;
      sides.add(vertical ? `x${t.x[0]!.toFixed(3)}` : `y${t.y[0]!.toFixed(3)}`);
      const run = vertical ? Math.max(...t.y) - Math.min(...t.y) : Math.max(...t.x) - Math.min(...t.x);
      area += run * 6 * IN / 2;
    }
    expect([...sides].sort()).toEqual(['x10.300', 'x20.300', 'y12.600', 'y22.600']);
    expect(area).toBeCloseTo(40 * 6 * IN, 4);
    expect(mesh.stats.steps).toEqual([{ between: ['pavement:slab', 'site'], lengthFt: 131.2, maxIn: 6 }]);
    expect(slits(mesh)).toBe(0);
    expect(topArea(mesh, 'pavement:slab')).toBeCloseTo(100, 4);
  });

  it('the height at a point is the triangle under it, on both sides of a step', () => {
    const mesh = buildGroundMesh(stepped, [lawn(rect(-10, -10, 80, 80)), paving('slab', slab)], [], WINDOW);
    expect(mesh.heightAt(20.299, 15)).toBeCloseTo(6 * IN, 6);
    expect(mesh.heightAt(20.301, 15)).toBe(0);
    expect(mesh.finishAt(20.299, 15)).toBe(1);
    expect(mesh.finishAt(20.301, 15)).toBe(0);
    const banked = buildGroundMesh(bank, yard, [], WINDOW);
    for (const m of [mesh, banked]) for (let k = 0; k < 150; k++) {
      const x = 1 + ((k * 7.31) % 62), y = 1 + ((k * 3.77) % 62);
      expect(Math.abs(m.heightAt(x, y) - under(m, x, y))).toBeLessThan(1e-5);
    }
  });

  it('a finish edge across a 3:1 slope is no step: the two sides are read to the line and meet', () => {
    const slope = (x: number, y: number) => x / 3 + 0.1 * y;
    const mesh = buildGroundMesh(slope, [lawn(rect(-10, -10, 80, 80)), paving('drive', [[12.3, 9.7], [48.6, 14.2], [47.1, 22.9], [11.2, 18.4]])], [], WINDOW);
    expect(mesh.stats.faceTriangles).toBe(0);
    expect(mesh.stats.steps).toEqual([]);
    expect(slits(mesh)).toBe(0);
    // and the ground is the plan on both finishes
    for (let k = 0; k < 150; k++) {
      const x = 1 + ((k * 7.31) % 62), y = 1 + ((k * 3.77) % 62);
      expect(Math.abs(mesh.heightAt(x, y) - slope(x, y))).toBeLessThan(IN / 16);
    }
  });

  it('where two outlines overlap the higher priority is drawn, and the height is still the plan', () => {
    const tilt = (x: number, y: number) => 0.03 * x - 0.01 * y;
    const a = rect(10.2, 10.2, 30.4, 30.4), b = rect(20.6, 20.6, 40.8, 40.8);
    const mesh = buildGroundMesh(tilt, [lawn(rect(-10, -10, 80, 80)), paving('low', a, { priority: 50 }), paving('high', b, { priority: 70 })], [], WINDOW);
    expect(mesh.finishAt(25, 25)).toBe(2);
    expect(mesh.finishAt(15, 15)).toBe(1);
    expect(mesh.finishAt(5, 5)).toBe(0);
    expect(topArea(mesh, 'pavement:high')).toBeCloseTo(20.2 * 20.2, 3);
    expect(topArea(mesh, 'pavement:low')).toBeCloseTo(20.2 * 20.2 - 9.8 * 9.8, 3);
    expect(Math.abs(mesh.heightAt(25, 25) - tilt(25, 25))).toBeLessThan(1e-6);
    expect(mesh.stats.faceTriangles).toBe(0);
  });

  it('two paved outlines 1/2 in apart leave no thread of lawn between them', () => {
    const gap = 0.5 * IN;
    const mesh = buildGroundMesh(() => 0, [lawn(rect(-10, -10, 80, 80)), paving('west', rect(10.2, 10.2, 20, 30.4)), paving('east', rect(20 + gap, 10.2, 30.4, 30.4))], [], WINDOW);
    const thread = triangles(mesh).filter(t => !t.face && t.owner === 'site' && Math.min(...t.x) >= 20 - 1e-6 && Math.max(...t.x) <= 20 + gap + 1e-6 && Math.min(...t.y) >= 10.2 - 1e-6 && Math.max(...t.y) <= 30.4 + 1e-6);
    expect(thread).toEqual([]);
    expect(mesh.finishAt(20 + gap / 2, 20)).toBeGreaterThan(0);
    expect(Math.abs(topArea(mesh) / windowArea(mesh) - 1)).toBeLessThan(1e-6);
  });

  it('a thread of ground beside a region something else draws is drawn, not handed to that region and left open', () => {
    // a graded walk (cut out: its own triangles are drawn) 1/2 in from a driveway: the thread between them is not the
    // walk's to draw, and must not be left empty (1023 21st Ave N: a gap 1/8 in wide beside its frontage walk)
    const gap = 0.5 * IN;
    const walk = { ...paving('walk', rect(10.2, 10.2, 20, 30.4)), owner: 'graded-walk:1', priority: 80, emit: false };
    const mesh = buildGroundMesh(() => 0, [lawn(rect(-10, -10, 80, 80)), walk, paving('drive', rect(20 + gap, 10.2, 30.4, 30.4))], [], WINDOW);
    expect(mesh.finishAt(20 + gap / 2, 20)).not.toBe(1);
    expect(Math.abs(topArea(mesh) - (windowArea(mesh) - 9.8 * 20.2))).toBeLessThan(1e-4);
    expect(mesh.stats.openEdges).toBe(0);
  });

  it('outlines a hair apart, or bent a hair, leave no slit and no hole', () => {
    // one lot line drawn twice 0.03 mm apart, the second with a point a hair off the line half way along, as plan
    // elements arrive; and a third outline whose corner lands on a lattice point
    const west = [[10.2, 10.2], [30.4, 14.6], [28.1, 30.3], [9.4, 27.7]];
    const east = [[30.40003, 14.6], [50.3, 18.2], [49.1, 33.3], [28.10002, 30.3], [29.25, 22.45002]];
    const south = [[12.5, 40.5], [30.5, 40.5], [30.5, 52.5], [20.37, 52.50004], [12.5, 52.5]];
    for (const plan of [bank, (x: number, y: number) => 0.2 * x - 0.1 * y]) {
      const mesh = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80)), { ...lawn(west), owner: 'lot:1', priority: 20 }, { ...lawn(east), owner: 'lot:2', priority: 20 }, paving('pad', south)], [], WINDOW);
      expect(mesh.stats.openEdges).toBe(0);
      expect(slits(mesh)).toBe(0);
      expect(Math.abs(topArea(mesh) / windowArea(mesh) - 1)).toBeLessThan(1e-6);
      expect(mesh.stats.faceTriangles).toBe(0);
    }
  });

  it('a piece with points on several of its edges is never cut straight past one of them', () => {
    // Nine paved outlines of different sizes thrown across rolling ground, so cells of every size meet pieces whose
    // corners fall inside a cell. A triangle laid along a piece's edge past a point lying on that edge left a slit there
    // (on 5 of these 30 layouts, and 31 edges at 2400 W Heiman St) that the count of open edges could not see.
    const turned = (cx: number, cy: number, w: number, h: number, t: number): number[][] =>
      [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [cx + x! * Math.cos(t) - y! * Math.sin(t), cy + x! * Math.sin(t) + y! * Math.cos(t)]);
    for (let s = 0; s < 30; s++) {
      const a = 0.31 + s * 0.173;
      const rolling = (x: number, y: number) => 0.4 * Math.sin((x + a * y) / 6.3) + 0.2 * Math.cos((y - 0.3 * x) / 4.1);
      const regions = [lawn(rect(-10, -10, 80, 80))];
      for (let k = 0; k < 9; k++) {
        regions.push(paving(`p${k}`, turned(12 + ((s * 7.3 + k * 11.9) % 40), 12 + ((s * 3.1 + k * 17.3) % 40), 0.6 + (k % 3) * 1.7, 2.2 + ((k * 5 + s) % 4) * 1.3, a + k * 0.7), { priority: 40 + k }));
      }
      const mesh = buildGroundMesh(rolling, regions, [], WINDOW);
      expect(mesh.stats.openEdges).toBe(0);
      expect(slits(mesh), `layout ${s}`).toBe(0);
      const edges = openTopEdges(mesh);
      expect(edges.open, `layout ${s}: ${edges.examples.join('; ')}`).toBe(0);
      expect(Math.abs(topArea(mesh) / windowArea(mesh) - 1)).toBeLessThan(1e-6);
    }
  });

  it('the edge check sees a slit between two tops that share an edge in plan, and is satisfied by a face that spans it', () => {
    // Two squares side by side, the east one 4 in higher along the edge they share. In plan nothing is open, so the
    // mesh's own count of open edges would be 0: only the heights show the slit.
    const group = (face: boolean, xyz: number[], index: number[]): GroundGroup => ({ owner: 'site', slot: 'grass|flat', color: GREEN, face,
      position: Float32Array.from(xyz), normal: new Float32Array(xyz.length), uv: new Float32Array((xyz.length / 3) * 2), index: Uint32Array.from(index) });
    const h = 4 * IN;
    const west = group(false, [0, 0, 0, 4, 0, 0, 4, 4, 0, 0, 4, 0], [0, 1, 2, 0, 2, 3]);
    const east = group(false, [4, 0, h, 8, 0, h, 8, 4, h, 4, 4, h], [0, 1, 2, 0, 2, 3]);
    const riser = group(true, [4, 0, 0, 4, 4, 0, 4, 4, h, 4, 0, h], [0, 1, 2, 0, 2, 3]);
    const half = group(true, [4, 0, 0, 4, 4, 0, 4, 4, h / 2, 4, 0, h / 2], [0, 1, 2, 0, 2, 3]);
    const as = (groups: GroundGroup[]): GroundMesh => ({ groups, window: [0, 8, 0, 4] } as unknown as GroundMesh);
    const slit = openTopEdges(as([west, east]));
    expect(slit.open).toBe(2);                       // the shared edge, once from each side
    expect(slit.worstIn).toBeCloseTo(4, 1);
    expect(slit.openFt).toBeCloseTo(2 * 4 / 0.3048, 0);
    expect(openTopEdges(as([west, east, riser])).open).toBe(0);
    // a face that covers only the lower half leaves the upper 2 in open
    const part = openTopEdges(as([west, east, half]));
    expect(part.open).toBeGreaterThan(0);
    expect(part.worstIn).toBeCloseTo(2, 1);
    // and a top with nothing beside it, away from the window's border, is a hole
    expect(openTopEdges({ groups: [west], window: [0, 8, 0, 4] } as unknown as GroundMesh).open).toBe(1);
  });

  it('a wall line draws the step the plan has beside it, as the wall\'s own face', () => {
    // the plan steps 3 ft a foot east of where the wall was found
    const terrace = (x: number) => (x > 20.6 ? 3 * 0.3048 : 0);
    const mesh = buildGroundMesh(terrace, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'wall', path: [[20.3, 8.2], [20.3, 40.7]], owner: 'retaining:0', slot: 'concrete|flat', color: GREY }], WINDOW);
    const faces = triangles(mesh).filter(t => t.face && t.owner === 'retaining:0');
    expect(faces.length).toBeGreaterThan(0);
    for (const t of faces) {
      expect(Math.max(...t.x) - Math.min(...t.x)).toBeLessThan(1e-6);
      expect(t.x[0]).toBeCloseTo(20.3, 5);
      expect(Math.max(...t.z) - Math.min(...t.z)).toBeCloseTo(3 * 0.3048, 6);
    }
    expect(mesh.stats.steps[0]).toMatchObject({ between: ['site', 'site'], maxIn: 36 });
    expect(mesh.stats.openEdges).toBe(0);
  });

  it('lists every wall line in stats.steps as a step the plan draws in 1 cm squares, with the band round it and its height', () => {
    // (the plan keeps its readings in 1 cm squares: within a square of its step a point can read either side, so ground
    // near a wall that is off the plan by the wall's height there is the plan's own, and the mesh says where)
    const terrace = (x: number) => (x > 20.3 ? 3 * 0.3048 : 0);
    const path = [[20.3, 8.2], [20.3, 40.7]];
    const mesh = buildGroundMesh(terrace, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'wall', path, owner: 'retaining:0', slot: 'concrete|flat', color: GREY }], WINDOW);
    const listed = mesh.stats.steps.find(s => s.between[0] === 'plan' && s.between[1] === PLAN_SQUARES);
    expect(listed?.along).toEqual([path]);
    expect(listed?.places).toBe(1);
    expect(listed?.bandM).toBeCloseTo(PLAN_SQUARES_BAND_M, 9);
    expect(listed?.maxIn).toBeCloseTo(36, 1);
    expect(listed?.lengthFt).toBeCloseTo(32.5 / 0.3048, 1);
    // no wall, nothing of the kind listed
    expect(buildGroundMesh(terrace, [lawn(rect(-10, -10, 80, 80))], [], WINDOW).stats.steps.some(s => s.between[1] === PLAN_SQUARES)).toBe(false);
  });

  it('the edge check reads the top beside an edge at the edge itself: a strip whose tops rise steeply across it is no slit, a point on the edge set off is', () => {
    const group = (xyz: number[], index: number[]): GroundGroup => ({ owner: 'site', slot: 'grass|flat', color: GREEN, face: false,
      position: Float32Array.from(xyz), normal: new Float32Array(xyz.length), uv: new Float32Array((xyz.length / 3) * 2), index: Uint32Array.from(index) });
    const as = (groups: GroundGroup[]): GroundMesh => ({ groups, window: [-1, 9, -1, 5] } as unknown as GroundMesh);
    // West of x = 4 a flat square. East of it a strip 1/2 in wide, fanned from a point (4, 2) on the square's edge, its
    // tops rising steeply across it (as a sliver between two outlines can). The square's long edge has no twin (the strip
    // meets it in two pieces), but along it both sides are at one height: no slit. Read 1/16 in off the edge and carried
    // back, the strip's steep top read 2 in high there.
    const w = 0.0127;
    const strip = (mid: number) => group([4, -1, 0, 4 + w, -1, 0.3, 4 + w, 5, 0.05, 4, 5, 0, 4, 2, mid], [0, 1, 4, 4, 1, 2, 4, 2, 3]);
    const west = group([-1, -1, 0, 4, -1, 0, 4, 5, 0, -1, 5, 0], [0, 1, 2, 0, 2, 3]);
    const east = group([4 + w, -1, 0.3, 9, -1, 0.3, 9, 5, 0.05, 4 + w, 5, 0.05], [0, 1, 2, 0, 2, 3]);
    expect(openTopEdges(as([west, strip(0), east])).open).toBe(0);
    // the same with the point on the edge set 1/2 in high: the square's edge runs straight past it, a real slit
    const e = openTopEdges(as([west, strip(IN / 2), east]));
    expect(e.open).toBeGreaterThan(0);
    expect(e.worstIn).toBeGreaterThan(0.2);
  });

  it('a crease line puts an edge on the plan\'s bend, so the ground on both sides is the plan', () => {
    const ridge = (x: number) => 2 - Math.abs(x - 30.37) / 3;
    const loose = buildGroundMesh(ridge, [lawn(rect(-10, -10, 80, 80))], [], WINDOW);
    const creased = buildGroundMesh(ridge, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'crease', path: [[30.37, -5], [30.37, 70]] }], WINDOW);
    const worst = (m: GroundMesh) => { let w = 0; for (let k = 0; k < 400; k++) { const x = 28 + ((k * 0.0137) % 5), y = 1 + ((k * 3.77) % 62); w = Math.max(w, Math.abs(m.heightAt(x, y) - ridge(x))); } return w; };
    expect(worst(loose)).toBeGreaterThan(1 * IN);
    expect(worst(creased)).toBeLessThan(IN / 16);
    expect(creased.stats.faceTriangles).toBe(0);
  });

  it('an edge line (the ring a pad was levelled on) draws a step there as a face and a bend there as one height', () => {
    // a pad tied in at 3:1 on three sides of its ring (a bend, no step) and 4 in over the ground south of it (a garage
    // over its drive); the ground south of the pad's line steps 4 in all along it
    const ring = [[20.3, 12.6], [40.3, 12.6], [40.3, 32.6], [20.3, 32.6], [20.3, 12.6]];
    const inPad = (x: number, y: number) => x >= 20.3 && x <= 40.3 && y >= 12.6 && y <= 32.6;
    const padded = (x: number, y: number) => inPad(x, y) ? 1 : 1 - (y < 12.6 ? 4 * IN : 0) - Math.max(0, Math.abs(x - 30.3) - 10, Math.abs(y - 22.6) - 10) / 3;
    const lines = [{ kind: 'edge' as const, path: ring }, { kind: 'edge' as const, path: [[-5, 12.6], [20.3, 12.6]] }, { kind: 'edge' as const, path: [[40.3, 12.6], [70, 12.6]] }];
    const mesh = buildGroundMesh(padded, [lawn(rect(-10, -10, 80, 80))], lines, WINDOW);
    // no top stands steeper than 60 degrees: read as one height at the ring the step was a ramp under an inch wide
    for (const t of triangles(mesh)) if (!t.face) {
      const ux = t.x[1]! - t.x[0]!, uy = t.y[1]! - t.y[0]!, uz = t.z[1]! - t.z[0]!, vx = t.x[2]! - t.x[0]!, vy = t.y[2]! - t.y[0]!, vz = t.z[2]! - t.z[0]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      expect(Math.abs(nz) / Math.hypot(nx, ny, nz)).toBeGreaterThan(0.5);
    }
    const faces = triangles(mesh).filter(t => t.face);
    expect(faces.length).toBeGreaterThan(0);
    // every face stands on the pad's south line, and is the 4 in step and no more (the bend on the other sides is none)
    for (const t of faces) {
      expect(Math.max(...t.y) - Math.min(...t.y)).toBeLessThan(1e-6);
      expect(t.y[0]).toBeCloseTo(12.6, 5);
    }
    expect(mesh.stats.steps).toHaveLength(1);
    // (a side is read 3/4 in off the line: on the 3:1 slope beside the pad that is up to 1/4 in more)
    expect(mesh.stats.steps[0]!.maxIn).toBeGreaterThan(3.95);
    expect(mesh.stats.steps[0]!.maxIn).toBeLessThan(4.3);
    expect(mesh.stats.steps[0]!.lengthFt).toBeCloseTo((WINDOW[1] - WINDOW[0]) / 0.3048, 0);
    expect(mesh.stats.openEdges).toBe(0);
    expect(openTopEdges(mesh).open).toBe(0);
    // as a crease the same ring takes one height at each point, and the 4 in drop becomes a sliver of slope
    const creased = buildGroundMesh(padded, [lawn(rect(-10, -10, 80, 80))], lines.map(l => ({ ...l, kind: 'crease' as const })), WINDOW);
    expect(creased.stats.faceTriangles).toBe(0);
  });

  it('a shortcut height that disagrees with the plan is counted, and the plan is what is drawn', () => {
    const pad = rect(16.5, 16.5, 32.5, 32.5);
    const plan = (x: number, y: number) => (x >= 16.5 && x <= 32.5 && y >= 16.5 && y <= 32.5 ? 2 : 2 - Math.max(0, Math.max(16.5 - x, x - 32.5, 16.5 - y, y - 32.5)) / 20);
    const region = (level: number): GroundRegion => ({ owner: 'building:a', slot: 'plain|flat', color: GREY, priority: 90, rings: [pad], heightClass: 2, flat: true, exact: () => level });
    const right = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80)), region(2)], [], WINDOW, { checkShortcuts: true });
    expect(right.stats.shortcutChecks).toBeGreaterThan(0);
    expect(right.stats.shortcutMisses).toBe(0);
    const wrong = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80)), region(2.3)], [], WINDOW, { checkShortcuts: true });
    expect(wrong.stats.shortcutMisses).toBeGreaterThan(0);
    expect(wrong.stats.shortcutMissesBy).toEqual({ building: wrong.stats.shortcutMisses });
    expect(wrong.stats.shortcutWorstIn).toBeCloseTo(0.3 / IN, 0);
    expect(wrong.heightAt(17, 17)).toBeCloseTo(2, 3);
    expect(wrong.stats.faceTriangles).toBe(0);
    // a level pad is not tested against the plan: it costs fewer readings than the same square of lawn
    const untested = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80)), region(2)], [], WINDOW);
    const tested = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80)), { ...lawn(pad), priority: 90 }], [], WINDOW);
    expect(untested.stats.planReads).toBeLessThan(tested.stats.planReads);
    expect(untested.heightAt(24.2, 24.9)).toBe(2);
  });

  it('a region something else draws is cut out, keeps its ground for whoever stands on it, and gives its rim', () => {
    const tilt = (x: number, y: number) => 1 + 0.02 * x + 0.01 * y;
    const pool = rect(20.3, 20.3, 28.7, 26.1);
    const mesh = buildGroundMesh(tilt, [lawn(rect(-10, -10, 80, 80)), { ...paving('pool', pool), owner: 'pool:1', priority: 95, emit: false }], [], WINDOW);
    expect(mesh.groups.some(g => g.owner === 'pool:1')).toBe(false);
    expect(topArea(mesh)).toBeCloseTo(windowArea(mesh) - 8.4 * 5.8, 3);
    expect(mesh.finishAt(24, 23)).toBe(1);
    expect(Math.abs(mesh.heightAt(24, 23) - tilt(24, 23))).toBeLessThan(IN / 16);
    const rim = mesh.rim(1);
    expect(rim.length / 3).toBeGreaterThanOrEqual(4);
    let length = 0;
    for (let k = 0; k < rim.length; k += 3) {
      const n = (k + 3) % rim.length;
      expect(Math.abs(rim[k + 2]! - tilt(rim[k]!, rim[k + 1]!))).toBeLessThan(IN / 16);
      length += Math.hypot(rim[n]! - rim[k]!, rim[n + 1]! - rim[k + 1]!);
    }
    expect(length).toBeCloseTo(2 * (8.4 + 5.8), 3);
    expect(mesh.stats.faceTriangles).toBe(0);
    expect(mesh.stats.openEdges).toBe(0);
  });

  it('counts a step of the plan that lies on no line, so the plan can be given one', () => {
    const terrace = (x: number) => (x > 20.6 ? 3 * 0.3048 : 0);
    const mesh = buildGroundMesh(terrace, [lawn(rect(-10, -10, 80, 80))], [], WINDOW);
    expect(mesh.stats.unexplainedSteps).toBeGreaterThan(0);
    expect(mesh.stats.openEdges).toBe(0);
    expect(buildGroundMesh(() => 0, [lawn(rect(-10, -10, 80, 80))], [], WINDOW).stats.unexplainedSteps).toBe(0);
  });
});

describe('the single ground mesh on a bending plan and beside walls that turn (step 6, review round 2)', () => {
  const inPoly = (x: number, y: number, r: number[][]): boolean => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i]![1]! > y) !== (r[j]![1]! > y) && x < ((r[j]![0]! - r[i]![0]!) * (y - r[i]![1]!)) / (r[j]![1]! - r[i]![1]!) + r[i]![0]!) c = !c;
    return c;
  };
  it('a cell a line crosses still follows the plan where it bends inside it', () => {
    // a gently rolling plan (3 1/4 in off inside the cells the line cut, before), and a line across it on which the plan does not step (a lot line, a pad's bend)
    const rolling = (x: number, y: number) => 1 + 0.3 * Math.sin(x * 0.6) * Math.cos(y * 0.6);
    const mesh = buildGroundMesh(rolling, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'edge', path: [[-5, 20.3], [70, 20.3]] }], WINDOW);
    let worst = 0;
    for (let k = 0; k < 600; k++) { const x = 2 + ((k * 7.31) % 60), y = 19.6 + ((k * 0.0911) % 1.4); worst = Math.max(worst, Math.abs(mesh.heightAt(x, y) - rolling(x, y))); }
    expect(worst).toBeLessThan(IN);
    expect(openTopEdges(mesh).open).toBe(0);
  });
  it('a wall that turns sharply this way and that is read on each piece\'s own side at every bend: no slit and no top on end', () => {
    // a terrace 3 ft over the ground round it, its edge a wall that zigzags (turns of 80 to 130 degrees)
    const edge = [[4.3, 10.2], [20.17, 10.9], [24.6, 30.4], [38.1, 18.33], [52.7, 33.2], [44.35, 50.6], [30.2, 41.1], [12.4, 52.3], [4.3, 10.2]];
    const terrace = (x: number, y: number) => (inPoly(x, y, edge) ? 1 + 0.914 : 1) + x * 0.01;
    const mesh = buildGroundMesh(terrace, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'wall', path: edge, owner: 'retaining:0', slot: 'concrete|solid', color: GREY }], WINDOW);
    expect(openTopEdges(mesh).open).toBe(0);
    for (const t of triangles(mesh)) if (!t.face) {
      const ux = t.x[1]! - t.x[0]!, uy = t.y[1]! - t.y[0]!, uz = t.z[1]! - t.z[0]!, vx = t.x[2]! - t.x[0]!, vy = t.y[2]! - t.y[0]!, vz = t.z[2]! - t.z[0]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      expect(Math.abs(nz) / Math.hypot(nx, ny, nz)).toBeGreaterThan(0.5);
    }
    // and the ground 1 in either side of the wall is the plan's
    let worst = 0;
    for (let s = 0; s + 1 < edge.length; s++) for (let k = 1; k < 20; k++) {
      const a = edge[s]!, b = edge[s + 1]!, len = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!), nx = -(b[1]! - a[1]!) / len, ny = (b[0]! - a[0]!) / len;
      const x = a[0]! + (b[0]! - a[0]!) * k / 20, y = a[1]! + (b[1]! - a[1]!) * k / 20;
      for (const d of [-IN, IN]) worst = Math.max(worst, Math.abs(mesh.heightAt(x + nx * d, y + ny * d) - terrace(x + nx * d, y + ny * d)));
    }
    expect(worst).toBeLessThan(IN / 4);
  });
});

describe('the single ground mesh where the plan steps off its lines (step 6, review round 3)', () => {
  const steep = (mesh: GroundMesh): number => {
    let n = 0;
    for (const t of triangles(mesh)) if (!t.face) {
      const ux = t.x[1]! - t.x[0]!, uy = t.y[1]! - t.y[0]!, uz = t.z[1]! - t.z[0]!, vx = t.x[2]! - t.x[0]!, vy = t.y[2]! - t.y[0]!, vz = t.z[2]! - t.z[0]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.abs(nz) / Math.hypot(nx, ny, nz) < 0.5) n++;
    }
    return n;
  };
  it('a court whose step down to the street lies 1 in inside its outline is drawn level to the outline, with the step as a face, and listed', () => {
    // a court 4 ft 3 in over the street beside it (468 Ponder Pl); the plan's step lies 1 in inside the court's outline,
    // so a corner on the outline read 3/4 in inside fell on the street's side and the court's top ran down to it
    const step = (x: number) => (x < 30.275 ? 1.3 : 0) + 0.005 * x;
    const regions = [lawn(rect(-10, -10, 80, 80)), { ...paving('street', rect(30.3, -10, 80, 80)), owner: 'streets', priority: 70 }, { ...paving('court', rect(-10, -10, 30.3, 80)), owner: 'court-pavement:0' }];
    const mesh = buildGroundMesh(step, regions, [], WINDOW);
    expect(steep(mesh)).toBe(0);
    expect(openTopEdges(mesh).open).toBe(0);
    for (let y = 2; y < 60; y += 3.7) expect(Math.abs(mesh.heightAt(30.2, y) - step(30.2))).toBeLessThan(IN / 4);
    const listed = mesh.stats.steps.find(s => s.between[1] === PLAN_OFF_LINE);
    expect(listed?.places).toBeGreaterThan(0);
    expect(listed!.at!.every(([x]) => Math.abs(x - 30.3) < 0.05)).toBe(true);
  });
  it('a step of the plan inside a piece, on no line, is listed with where it is', () => {
    // the plan steps 1 ft along a line no outline or wall follows
    const terrace = (x: number, y: number) => (x + 0.3 * y > 30.55 ? 0.3048 : 0);
    const mesh = buildGroundMesh(terrace, [lawn(rect(-10, -10, 80, 80))], [], WINDOW);
    const listed = mesh.stats.steps.find(s => s.between[0] === 'plan' && s.between[1] === PLAN_NO_LINE);
    expect(listed?.places).toBeGreaterThan(0);
    for (const [x, y] of listed!.at!) expect(Math.abs(x + 0.3 * y - 30.55) / Math.hypot(1, 0.3)).toBeLessThan(1.5);
    expect(buildGroundMesh(() => 0, [lawn(rect(-10, -10, 80, 80))], [], WINDOW).stats.steps).toEqual([]);
  });
  it('the edge of a paving beside a region something else draws keeps the paving\'s own height, not that region\'s', () => {
    // a gutter beside a curb's top (cut out: the curb draws it): the ground behind the line stands 1/8 in over the
    // paving, within the 3/16 in that makes two sides one height. The gutter's edge took the curb top's height.
    const plan = (x: number, y: number) => 1 + 0.01 * y + (x > 30.3 ? IN / 8 : 0);
    const regions = [lawn(rect(-10, -10, 80, 80)), { ...paving('gutter', rect(-10, -10, 30.3, 80)), owner: 'curb:1', priority: 72 }, { ...paving('top', rect(30.3, -10, 30.48, 80)), owner: 'curb:1', priority: 75, emit: false }];
    const mesh = buildGroundMesh(plan, regions, [], WINDOW);
    let worst = 0;
    for (let y = 2; y < 60; y += 0.77) worst = Math.max(worst, Math.abs(mesh.heightAt(30.28, y) - plan(30.28, y)));
    expect(worst).toBeLessThan(IN / 32);
  });
});

describe('a wall line that bends, the plan stepping on it', () => {
  // The mesh cuts a piece on the whole line of each stretch, so past a bend of a wall's line the run of the last stretch
  // lies a hair from the next one, and where a cell's border crosses near the bend a sliver is cut between them. Read
  // corner by corner, such a sliver took one side of the step at one corner and the other side at the next, and stood
  // on end over the wall's face (5 1/2 in to 12 3/4 in slits at 4701 Bowfield Dr). Forty placements of one wall with a
  // 5 degree bend and a 100 degree bend, the plan stepping 2 ft exactly on it, on a slope.
  it('leaves no slit at any of forty placements', () => {
    let open = 0, worst = 0;
    for (let k = 0; k < 40; k++) {
      const ox = 20.13 + k * 0.137, oy = 20.29 + k * 0.071, P = [[ox, oy]];
      let a = 0.3 + k * 0.05;
      for (const [i, l] of [4.3, 3.1, 4.7].entries()) { const p = P[P.length - 1]!; P.push([p[0]! + Math.cos(a) * l, p[1]! + Math.sin(a) * l]); a += i === 0 ? 0.09 : 1.75; }
      const left = (x: number, y: number): boolean => {
        let best = Infinity, sgn = true;
        for (let i = 1; i < P.length; i++) {
          const A = P[i - 1]!, B = P[i]!, dx = B[0]! - A[0]!, dy = B[1]! - A[1]!, t = Math.max(0, Math.min(1, ((x - A[0]!) * dx + (y - A[1]!) * dy) / (dx * dx + dy * dy)));
          const d = Math.hypot(x - A[0]! - dx * t, y - A[1]! - dy * t);
          if (d < best) { best = d; sgn = dx * (y - A[1]!) - dy * (x - A[0]!) >= 0; }
        }
        return sgn;
      };
      const plan = (x: number, y: number) => 0.02 * x + 0.01 * y + (left(x, y) ? 0.6 : 0);
      const mesh = buildGroundMesh(plan, [lawn(rect(5, 5, 45, 45))], [{ kind: 'wall', path: P, owner: 'retaining:0', slot: 'concrete|flat', color: GREY }], [5, 45, 5, 45]);
      const e = openTopEdges(mesh);
      open += e.open; worst = Math.max(worst, e.worstIn);
    }
    expect(open, `slits, worst ${worst} in`).toBe(0);
  });
});

describe('the slit check', () => {
  // Two finishes whose plan heights cross along the edge between them (each falling away from it, 1 in 3 to 1 in 1): the
  // face between them is two triangles meeting where the heights cross, and it meets both tops exactly. Read 1/16 in off
  // the edge, each top was below the face's edge by the fall across 1/16 in, and the check counted a slit there (0.04 in
  // at 4701 Bowfield Dr, where a street's paving meets the lawn). Each side is read at the edge itself.
  it('finds no slit where a face meets two sloping tops exactly', () => {
    for (const slope of [0.33, 0.5, 1]) {
      const plan = (x: number, y: number) => x < 20.3 ? 0.08 * (y - 25.13) + slope * (20.3 - x) : -0.08 * (y - 25.13) + slope * (x - 20.3);
      const mesh = buildGroundMesh(plan, [lawn(rect(5, 5, 45, 45)), paving('a', rect(20.3, 5, 45, 45))], [], [5, 45, 5, 45]);
      expect(mesh.stats.faceTriangles).toBeGreaterThan(0);
      expect(openTopEdges(mesh).open, `1 in ${1 / slope}`).toBe(0);
    }
  });
});
