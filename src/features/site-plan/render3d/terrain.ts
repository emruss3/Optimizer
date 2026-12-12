import { fitConceptDriveTie, type ConceptDriveTie, type ConceptDriveResult } from './conceptDriveTie';
import { designEntryWalking, ENTRY_WALK_BUDGET_MS, type EntrySite, type EntryWalkingPlan } from './entryWalk';
import { fitSidewalk, sectionWalk, walkGround, type FinishedWalk } from './walkGrading';
import { tiePublicFrontage, type FrontageGrade } from './frontageGrade';
import { tieAtParcelLine, type ParcelLineApron, type ParcelLineTie } from './parcelLineTie';
// The real ground under the model: the parcel's sampled elevations (USGS 3DEP,
// a 20 ft grid over the parcel and a 100 ft margin, NAVD88 feet) as a surface
// the model's flat parts are laid over and its buildings are seated on.
//
// Inside the sampled grid the height is the samples' own, interpolated. A cell
// the survey left out takes its nearest sampled neighbour. Past the grid there
// is no data: the edge height is held and eased to one level over a short
// distance, and that is said in the job file. Nothing here is a design grade.
import { extent } from './extent';
import * as THREE from 'three';
import type { ParcelTopo } from '../api/parcelTopo';
import type { MassingData } from '../ui/massingData';
import { convexHull } from '../ui/renderModel';
import { FT } from './shots';
import { STORY_ASSUMPTIONS } from '../scene/heights';
import { GROUND } from './groundLayers';
import { designStreets, stationIndex, STREET_STANDARDS, type StreetProfile } from './streetDesign';
import { gradePublicStreets } from './streetGrading';
import { earthworkTakeoff, type Earthwork } from './streetProfileReport';

/** How far past the sampled grid the ground eases to one level, metres. */
export const EASE_M = 60;

export interface Terrain {
  /** Ground height at a point of the model, metres above the model's zero. */
  heightAt(x: number, y: number): number;
  /** How far a point lies outside the sampled grid, metres; 0 inside. */
  outside(x: number, y: number): number;
  /** The elevation of the model's zero, NAVD88 feet. */
  zeroFt: number;
  /** Elevation at a point, NAVD88 feet. */
  elevationFt(x: number, y: number): number;
  source: string;
  samples: number;
  /** Lowest and highest sampled elevation, feet. */
  rangeFt: [number, number];
}

/**
 * `toModel` takes a point of the survey's own frame (EPSG:2274 feet) to the
 * model's east and north, metres. Over a site the two frames differ by a turn,
 * a shift and a scale, so three corners of the grid fix the way back.
 */
export function makeTerrain(topo: ParcelTopo, toModel: (p: [number, number]) => [number, number]): Terrain | null {
  const { cols, rows, origin_x, origin_y, spacing_ft: s } = topo.grid;
  if (!(cols > 1 && rows > 1 && s > 0) || !topo.samples?.length) return null;
  const z = new Float64Array(cols * rows).fill(NaN);
  let lo = Infinity, hi = -Infinity, n = 0, sum = 0;
  for (const smp of topo.samples) {
    const [c, r, v] = smp;
    if (!(c >= 0 && r >= 0 && c < cols && r < rows) || !Number.isFinite(v)) continue;
    z[r * cols + c] = v; lo = Math.min(lo, v); hi = Math.max(hi, v); sum += v; n++;
  }
  if (n < 4) return null;
  // a cell the survey left out takes its nearest sampled neighbour, ring by ring
  let frontier: number[] = [];
  for (let i = 0; i < z.length; i++) if (!Number.isNaN(z[i]!)) frontier.push(i);
  const filled = new Uint8Array(z.length);
  frontier.forEach(i => { filled[i] = 1; });
  while (frontier.length) {
    const next: number[] = [];
    for (const i of frontier) {
      const c = i % cols, r = (i - c) / cols;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
        const j = rr * cols + cc;
        if (filled[j]) continue;
        filled[j] = 1; z[j] = z[i]!; next.push(j);
      }
    }
    frontier = next;
  }
  const level = sum / n;

  // model point to grid column and row: the inverse of the map fixed by three corners
  const o = toModel([origin_x, origin_y]);
  const ex = toModel([origin_x + s * (cols - 1), origin_y]);
  const ey = toModel([origin_x, origin_y - s * (rows - 1)]);
  const ax = (ex[0] - o[0]) / (cols - 1), ay = (ex[1] - o[1]) / (cols - 1);   // one column, in model metres
  const bx = (ey[0] - o[0]) / (rows - 1), by = (ey[1] - o[1]) / (rows - 1);   // one row
  const det = ax * by - ay * bx;
  if (Math.abs(det) < 1e-9) return null;
  const cell = Math.hypot(ax, ay);
  const grid = (x: number, y: number): [number, number] => {
    const dx = x - o[0], dy = y - o[1];
    return [(dx * by - dy * bx) / det, (dy * ax - dx * ay) / det];
  };
  const outside = (x: number, y: number): number => {
    const [c, r] = grid(x, y);
    const oc = c < 0 ? -c : c > cols - 1 ? c - (cols - 1) : 0;
    const or = r < 0 ? -r : r > rows - 1 ? r - (rows - 1) : 0;
    return Math.hypot(oc, or) * cell;
  };
  const raw = (x: number, y: number): number => {
    const [gc, gr] = grid(x, y);
    const c = Math.min(cols - 1, Math.max(0, gc)), r = Math.min(rows - 1, Math.max(0, gr));
    const c0 = Math.min(cols - 2, Math.floor(c)), r0 = Math.min(rows - 2, Math.floor(r));
    const tx = c - c0, ty = r - r0;
    const at = (cc: number, rr: number) => z[rr * cols + cc]!;
    const held = (at(c0, r0) * (1 - tx) + at(c0 + 1, r0) * tx) * (1 - ty) + (at(c0, r0 + 1) * (1 - tx) + at(c0 + 1, r0 + 1) * tx) * ty;
    const d = outside(x, y);
    if (d <= 0) return held;
    const t = Math.min(1, d / EASE_M), k = t * t * (3 - 2 * t);
    return held * (1 - k) + level * k;
  };
  const zeroFt = Math.round(raw(0, 0) * 10) / 10;
  return {
    heightAt: (x, y) => (raw(x, y) - zeroFt) * FT,
    elevationFt: (x, y) => raw(x, y),
    outside,
    zeroFt,
    source: topo.source ?? 'sampled elevations',
    samples: n,
    rangeFt: [lo, hi],
  };
}

/** Raise a whole piece by one amount: a building, a car. */
export function lift(g: THREE.BufferGeometry, dz: number): THREE.BufferGeometry {
  const out = g.clone();
  out.translate(0, 0, dz);
  return out;
}

/** The side of one square of the shared ground lattice, metres. */
export const LATTICE_M = 3;

/**
 * The ground as every laid piece sees it: flat triangles on one fixed lattice,
 * two to a square, their corners on the surveyed surface. Because all pieces
 * share these triangles, a road laid an inch above a lawn stays an inch above
 * it everywhere, however the two were cut.
 */
export function latticeHeight(terrain: Terrain, x: number, y: number, d = LATTICE_M, cache?: Map<number, number>): number {
  const i = Math.floor(x / d), j = Math.floor(y / d);
  const u = x / d - i, v = y / d - j;
  const node = (a: number, b: number): number => {
    if (!cache) return terrain.heightAt(a * d, b * d);
    const key = a * 2_000_003 + b;
    let h = cache.get(key);
    if (h === undefined) { h = terrain.heightAt(a * d, b * d); cache.set(key, h); }
    return h;
  };
  if (u + v <= 1) { const h00 = node(i, j); return h00 + u * (node(i + 1, j) - h00) + v * (node(i, j + 1) - h00); }
  const h11 = node(i + 1, j + 1);
  return h11 + (1 - u) * (node(i, j + 1) - h11) + (1 - v) * (node(i + 1, j) - h11);
}

/**
 * Lay a piece over the ground: every point rises by the ground under it. Faces
 * are first cut along the lattice's lines, so each cut face lies on one flat
 * triangle of the ground. Past the easing distance the ground is level and
 * nothing is cut.
 */
export function drape(g: THREE.BufferGeometry, terrain: Terrain, d = LATTICE_M, exact = false): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g.clone();
  const names = Object.keys(src.attributes);
  const sizes = names.map(nm => (src.getAttribute(nm) as THREE.BufferAttribute).itemSize);
  const pos = src.getAttribute('position');
  const pOff = names.slice(0, names.indexOf('position')).reduce((a, _n, k) => a + sizes[k]!, 0);
  const row = (i: number): number[] => {
    const out: number[] = [];
    names.forEach((nm, k) => {
      const a = src.getAttribute(nm) as THREE.BufferAttribute;
      for (let c = 0; c < sizes[k]!; c++) out.push(a.getComponent(i, c));
    });
    return out;
  };
  const X = (r: number[]) => r[pOff]!, Y = (r: number[]) => r[pOff + 1]!;
  const reach = EASE_M + d * 2;
  const near = (t: number[][]): boolean => {
    const xs = t.map(X), ys = t.map(Y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return terrain.outside((x0 + x1) / 2, (y0 + y1) / 2) < Math.hypot(x1 - x0, y1 - y0) / 2 + reach;
  };
  // cut a convex face by every line f = k * d it crosses
  const slice = (polys: number[][][], f: (r: number[]) => number): number[][][] => {
    const out: number[][][] = [];
    for (const poly of polys) {
      const vals = poly.map(f);
      const lo = Math.floor(Math.min(...vals) / d + 1e-9), hi = Math.ceil(Math.max(...vals) / d - 1e-9);
      let cur = poly;
      for (let k = lo + 1; k < hi && cur.length >= 3; k++) {
        const c = k * d, below: number[][] = [], above: number[][] = [];
        for (let i = 0; i < cur.length; i++) {
          const a = cur[i]!, b = cur[(i + 1) % cur.length]!;
          const fa = f(a) - c, fb = f(b) - c;
          if (fa <= 0) below.push(a);
          if (fa >= 0) above.push(a);
          if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
            const t = fa / (fa - fb);
            const m = a.map((v, q) => v + (b[q]! - v) * t);
            below.push(m); above.push(m);
          }
        }
        if (below.length >= 3) out.push(below);
        cur = above;
      }
      if (cur.length >= 3) out.push(cur);
    }
    return out;
  };
  const done: number[][] = [];
  // a very large face (the ground is two triangles a few miles across) is halved until its pieces are
  // either small or wholly out in the level far field; only the near pieces are cut along the lattice
  const len = (p0: number[], p1: number[]) => Math.hypot(X(p0) - X(p1), Y(p0) - Y(p1), p0[pOff + 2]! - p1[pOff + 2]!);
  const stack: number[][][] = [];
  for (let i = 0; i + 2 < pos.count; i += 3) stack.push([row(i), row(i + 1), row(i + 2)]);
  while (stack.length) {
    const tri = stack.pop()!;
    if (!near(tri)) { done.push(...tri); continue; }
    const e = [len(tri[0]!, tri[1]!), len(tri[1]!, tri[2]!), len(tri[2]!, tri[0]!)];
    const longest = e[0]! >= e[1]! && e[0]! >= e[2]! ? 0 : e[1]! >= e[2]! ? 1 : 2;
    if (e[longest]! > d * 6) {
      const p0 = tri[longest]!, p1 = tri[(longest + 1) % 3]!, p2 = tri[(longest + 2) % 3]!;
      const m = p0.map((v, q) => (v + p1[q]!) / 2);
      stack.push([p0, m, p2], [m, p1, p2]);
      continue;
    }
    for (const poly of slice(slice(slice([tri], X), Y), r => X(r) + Y(r))) {
      for (let k = 1; k + 1 < poly.length; k++) done.push(poly[0]!, poly[k]!, poly[k + 1]!);
    }
  }

  const out = new THREE.BufferGeometry();
  let off = 0;
  names.forEach((nm, k) => {
    const a = src.getAttribute(nm) as THREE.BufferAttribute;
    const size = sizes[k]!;
    const Ctor = a.array.constructor as new (n: number) => THREE.TypedArray;
    const attr = new THREE.BufferAttribute(new Ctor(done.length * size), size, a.normalized);
    for (let i = 0; i < done.length; i++) for (let c = 0; c < size; c++) attr.setComponent(i, c, done[i]![off + c]!);
    out.setAttribute(nm, attr);
    off += size;
  });
  const p = out.getAttribute('position'), nrm = out.getAttribute('normal');
  const nodes = new Map<number, number>();
  const h = 0.5;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, p.getZ(i) + (exact ? terrain.heightAt(x, y) : latticeHeight(terrain, x, y, d, nodes)));
    // a face that lay flat now leans with the ground; walls and kerb faces keep their own
    if (nrm && nrm.getZ(i) > 0.9) {
      const gx = (terrain.heightAt(x + h, y) - terrain.heightAt(x - h, y)) / (2 * h);
      const gy = (terrain.heightAt(x, y + h) - terrain.heightAt(x, y - h)) / (2 * h);
      const l = Math.hypot(gx, gy, 1);
      nrm.setXYZ(i, -gx / l, -gy / l, 1 / l);
    }
  }
  src.dispose();
  return out;
}

/** The steepest the graded paved area may be. */
export const GRADE_MAX = 0.04;
/** Cut and fill slopes between paved work, pads and existing ground: 3 horizontal to 1 vertical
 *  (same as STREET_STANDARDS.tieInRun / engine grading_tie_in_slope_run). */
export const TIE_IN_RUN = 3;
/** A building's finished floor stands this far above the paving it enters from, ft: a 6 in curb, the walk running level
 *  from the door to the back of curb (planning practice, assumption; Metro to confirm). */
export const ENTRY_RISE_FT = 0.5;
/** How far into the ground a building's first floor may sit where it opens onto paving below the ground behind it, ft:
 *  the first floor may be partly underground, with no homes along the buried wall (engine fn_mf_entry_grading owns that
 *  count and the 3D cuts the ground back at TIE_IN_RUN:1 like it does) (owner, 12-09: "You can have a building
 *  where the first floor is partly underground, you just can't have units along the underground area"). The depth is the
 *  apartment ground story (scene/heights STORY_ASSUMPTIONS); deeper than that the second floor is buried too, so the
 *  building stays on its ground and its entry step is reported. */
export const WALKOUT_MAX_FT = STORY_ASSUMPTIONS.apartments.groundFt;
/** A building enters from paving within this distance of its wall, metres: a 12 ft entry walk. A building with a wider
 *  level apron uses the apron instead, since that apron stands at the floor and would otherwise collide with the paving. */
export const ENTRY_WALK_M = 12 * 0.3048;
/** Past a building's walk the finished ground falls away from the wall at SLOPE_AWAY_GRADE for SLOPE_AWAY_M before it ties
 *  back to the existing ground at TIE_IN_RUN:1: 6 in of fall in the first 10 ft (IBC 1804.4 site grading; on the uphill
 *  side that band is the swale that carries water around the building) (owner, 12-10: "The grading plan would completly
 *  level the sides of the buildings (slight slope away form the building)"). */
export const SLOPE_AWAY_M = 10 * 0.3048;
export const SLOPE_AWAY_GRADE = 0.05;
/** The finished ground a building pad at `z` allows `d` metres past its walk, [lowest, highest]: exactly the slope-away
 *  fall inside SLOPE_AWAY_M, then within the tie-in slope of the band's outer edge. */
export function padTieIn(z: number, d: number, run = TIE_IN_RUN): [number, number] {
  if (d <= SLOPE_AWAY_M) { const g = z - SLOPE_AWAY_GRADE * Math.max(0, d); return [g, g]; }
  const edge = z - SLOPE_AWAY_GRADE * SLOPE_AWAY_M, r = d - SLOPE_AWAY_M;
  return [edge - r / run, edge + r / run];
}
/** How far a tie-in is searched before the ground is left as it is, metres
 *  (same as STREET_STANDARDS.tieInReachM / engine grading_tie_in_reach_max_ft). */
export const TIE_IN_REACH_M = 60 * 0.3048;

/** How far a developer's rough grading evens out the ground between the built work, metres (owner, 12-02: "The
 *  topography looks very lumpy ... Any developer would smooth out the sidewalks, parking lots, etc."): the 1 m survey's
 *  hummocks are graded out over about this radius; beyond the graded window the survey is left as it is. */
export const ROUGH_GRADE_RADIUS_M = 12;

/** Where the ground may be rough graded (owner, 12-08): inside the property, and never on land held out (steep hillside,
 *  wetland, floodplain). Rings in the model's local metres. */
export interface GradingLimits { site?: Array<[number, number]>; keepOut?: Array<Array<[number, number]>> }
/** Rough grading fades to the untouched survey over this distance inside the property line and outside a held-out area
 *  (20 ft), so nothing steps at either line. */
export const LIMIT_BLEND_M = 20 * FT;

/**
 * A large ring's edges, indexed (0 Martingale Dr, the 147-lot floodway plan: its 3D took a minute to build, half of it in
 * the street polygon's edge distance and the property line's inside test, each scanning every vertex for every metre of
 * ground the grading reads). Bands of rows hold the edges that cross them, for the inside test. For the distance, each
 * cell of a grid keeps, once asked, the edges that can be nearest to some point in it: those no farther from its centre
 * than the nearest edge plus the cell's diagonal. The answers are exactly the full scan's within RING_DISTANCE_EXACT_M.
 */
const INDEX_MIN_VERTICES = 32, INDEX_BAND_M = 4, INDEX_CELL_M = 4;
/** The distance the grading reads exactly, metres: beyond the street's 3:1 tie-in reach (about 41 m) a point is only ever
 *  "far". A point farther than this from every edge reads at least this. */
export const RING_DISTANCE_EXACT_M = 64;
interface RingIndex { x0: number; y0: number; x1: number; y1: number; bands: number[][]; gx0: number; gy0: number; nx: number; ny: number; cells: Map<number, number[] | number>;
  /** the cells by i * ny + j, where the grid is no more than 4 million cells (a Map lookup each read was a fifth of it) */
  grid: Array<number[] | number | undefined> | null;
  /** each 16 m square's edges (INDEX_BLOCK cells a side), by block key: those that can be nearest to some point in it */
  blocks: Map<number, Int32Array> }
/** cells a side of the squares whose edge lists the cells' own lists are taken from */
const INDEX_BLOCK = 4;
const ringIndexes = new WeakMap<object, RingIndex>();
type AnyRing = ReadonlyArray<readonly [number, number] | [number, number]>;
const edgeFrom = (r: AnyRing, e: number) => r[e === 0 ? r.length - 1 : e - 1]!;
const segmentDistance = (x: number, y: number, a: readonly [number, number], b: readonly [number, number]) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
  return Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t));
};
function ringIndex(r: AnyRing, min = INDEX_MIN_VERTICES): RingIndex | null {
  if (r.length < min) return null;
  const known = ringIndexes.get(r);
  if (known) return known;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const bands: number[][] = Array.from({ length: Math.floor((y1 - y0) / INDEX_BAND_M) + 1 }, () => []);
  // edge e runs from vertex e - 1 (the last for e = 0) to vertex e, as the scans pair them
  for (let e = 0; e < r.length; e++) {
    const a = edgeFrom(r, e), b = r[e]!;
    for (let k = Math.floor((Math.min(a[1], b[1]) - y0) / INDEX_BAND_M); k <= Math.floor((Math.max(a[1], b[1]) - y0) / INDEX_BAND_M); k++) bands[k]!.push(e);
  }
  const gx0 = x0 - RING_DISTANCE_EXACT_M, gy0 = y0 - RING_DISTANCE_EXACT_M;
  const nx = Math.ceil((x1 + RING_DISTANCE_EXACT_M - gx0) / INDEX_CELL_M), ny = Math.ceil((y1 + RING_DISTANCE_EXACT_M - gy0) / INDEX_CELL_M);
  const index: RingIndex = { x0, y0, x1, y1, bands, gx0, gy0, nx, ny, cells: new Map(), grid: nx * ny <= 4_000_000 ? new Array<number[] | number | undefined>(nx * ny) : null, blocks: new Map() };
  ringIndexes.set(r, index);
  return index;
}
/** The edges of a ring a horizontal ray at y can cross, or null to scan them all. */
function crossingEdges(r: AnyRing, y: number): number[] | null {
  const ix = ringIndex(r);
  if (!ix) return null;
  if (y < ix.y0 || y > ix.y1) return [];
  return ix.bands[Math.min(ix.bands.length - 1, Math.floor((y - ix.y0) / INDEX_BAND_M))]!;
}
/** The distances from a point to the ring's edges listed in `from` (every edge, in order, for null), as segmentDistance
 *  measures them; the array is reused by the next call. */
let edgeDist = new Float64Array(256);
function edgeDistances(x: number, y: number, r: AnyRing, from: Int32Array | null): Float64Array {
  const m = from ? from.length : r.length;
  if (edgeDist.length < m) edgeDist = new Float64Array(m * 2);
  for (let q = 0; q < m; q++) { const e = from ? from[q]! : q; edgeDist[q] = segmentDistance(x, y, edgeFrom(r, e), r[e]!); }
  return edgeDist;
}
/** The edges of `from` (every edge, for null) no farther from a point than the nearest of them plus `reach`, in order. */
function edgesNear(x: number, y: number, r: AnyRing, from: Int32Array | null, reach: number): Int32Array {
  const m = from ? from.length : r.length, d = edgeDistances(x, y, r, from);
  let nearest = Infinity;
  for (let q = 0; q < m; q++) if (d[q]! < nearest) nearest = d[q]!;
  let n = 0;
  for (let q = 0; q < m; q++) if (d[q]! <= nearest + reach) n++;
  const out = new Int32Array(n);
  n = 0;
  for (let q = 0; q < m; q++) if (d[q]! <= nearest + reach) out[n++] = from ? from[q]! : q;
  return out;
}
/** The shortest distance from a point to a ring's edges through its index: exact within RING_DISTANCE_EXACT_M, and at
 *  least that beyond it. */
function indexedEdgeDistance(x: number, y: number, r: AnyRing, ix: RingIndex): number {
  const i = Math.floor((x - ix.gx0) / INDEX_CELL_M), j = Math.floor((y - ix.gy0) / INDEX_CELL_M);
  // outside the grid, a margin of RING_DISTANCE_EXACT_M round the ring, every edge is at least that far
  if (i < 0 || j < 0 || i >= ix.nx || j >= ix.ny) return RING_DISTANCE_EXACT_M;
  const key = i * 100_003 + j, g = i * ix.ny + j;
  let cell = ix.grid ? ix.grid[g] : ix.cells.get(key);
  if (cell === undefined) {
    const cx = ix.gx0 + (i + 0.5) * INDEX_CELL_M, cy = ix.gy0 + (j + 0.5) * INDEX_CELL_M, diag = INDEX_CELL_M * Math.SQRT2;
    // (measured over the edges of the 16 m square the cell lies in, which hold every edge that can be nearest to some point
    // of it: the cell's nearest edge, and every edge within its diagonal of that, are among them, so the cell's list is the
    // one a scan of every edge gives, in the same order. Scanned whole, each cell measured every edge of the street: the
    // ground of 4701 Bowfield Dr asks some ten thousand cells.)
    const bi = Math.floor(i / INDEX_BLOCK), bj = Math.floor(j / INDEX_BLOCK), bk = bi * 100_003 + bj;
    let block = ix.blocks.get(bk);
    if (!block) {
      const bx = ix.gx0 + (bi + 0.5) * INDEX_BLOCK * INDEX_CELL_M, by = ix.gy0 + (bj + 0.5) * INDEX_BLOCK * INDEX_CELL_M;
      // (a millimetre more than the square's reach: what a rounding of the distances could leave out)
      block = edgesNear(bx, by, r, null, INDEX_BLOCK * INDEX_CELL_M * Math.SQRT2 + 1e-3);
      ix.blocks.set(bk, block);
    }
    const d = edgeDistances(cx, cy, r, block);
    let nearest = Infinity;
    for (let q = 0; q < block.length; q++) if (d[q]! < nearest) nearest = d[q]!;
    // a cell whose every point is farther than the exact range reads that range
    if (nearest - diag / 2 > RING_DISTANCE_EXACT_M) cell = nearest - diag / 2;
    else { const keep: number[] = []; for (let q = 0; q < block.length; q++) if (d[q]! <= nearest + diag + 1e-9) keep.push(block[q]!); cell = keep; }
    if (ix.grid) ix.grid[g] = cell; else ix.cells.set(key, cell);
  }
  if (typeof cell === 'number') return cell;
  let best = Infinity, best2 = Infinity;
  for (let q = 0; q < cell.length; q++) {
    const e = cell[q]!, a = edgeFrom(r, e), b = r[e]!;
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    const ex = x - (a[0] + dx * t), ey = y - (a[1] + dy * t), e2 = ex * ex + ey * ey;
    if (e2 > best2 * NEAR_SQ) continue;
    if (e2 < best2) best2 = e2;
    best = Math.min(best, Math.hypot(ex, ey));
  }
  return best;
}
const ringInside = (x: number, y: number, r: ReadonlyArray<[number, number]>) => {
  let c = false;
  const edges = crossingEdges(r, y);
  if (edges) {
    for (let q = 0; q < edges.length; q++) {
      const i = edges[q]!, j = i === 0 ? r.length - 1 : i - 1, a = r[i]!, b = r[j]!, xi = a[0], yi = a[1], xj = b[0], yj = b[1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!, xi = a[0], yi = a[1], xj = b[0], yj = b[1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
/** A squared distance more than this factor past the nearest squared distance found is plainly farther: its distance,
 *  measured, cannot be the least (a measured distance and the root of its square agree to a few parts in 10^16), so it is
 *  not measured, and every nearest distance is the one the full scan gives. */
const NEAR_SQ = 1 + 1e-9;
/** How far a point is from a box [x0, x1, y0, y1], less a hair: no edge in the box is nearer. */
const boxAtLeast = (x: number, y: number, b: readonly [number, number, number, number]): number => {
  const ex = Math.max(b[0] - x, 0, x - b[1]), ey = Math.max(b[2] - y, 0, y - b[3]);
  return Math.sqrt(ex * ex + ey * ey) * (1 - 1e-9) - 1e-9;
};
/** Whether every point of a box [x0, x1, y0, y1] is more than `d` from a point (by more than a hair): then no edge in the
 *  box is within `d` of it. */
const boxBeyond = (x: number, y: number, b: readonly [number, number, number, number], d: number): boolean => {
  const ex = Math.max(b[0] - x, 0, x - b[1]), ey = Math.max(b[2] - y, 0, y - b[3]), r = d * (1 + 1e-9) + 1e-9;
  return ex * ex + ey * ey > r * r;
};
/** The nearest of a ring's edges (or a path's segments, `closed` false) to a point: exactly the least Math.hypot of the
 *  scans that measure every edge, measuring only those that can be it. */
function nearestEdge(x: number, y: number, r: ReadonlyArray<readonly [number, number] | [number, number]>, closed = true): number {
  let best = Infinity, best2 = Infinity;
  for (let i = closed ? 0 : 1, j = closed ? r.length - 1 : 0; i < r.length; j = i++) {
    const a = r[j]!, b = r[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    const ex = x - (a[0] + dx * t), ey = y - (a[1] + dy * t), e2 = ex * ex + ey * ey;
    if (e2 > best2 * NEAR_SQ) continue;
    if (e2 < best2) best2 = e2;
    best = Math.min(best, Math.hypot(ex, ey));
  }
  return best;
}
export const ringEdgeDistance = (x: number, y: number, r: ReadonlyArray<[number, number]>) => {
  const ix = ringIndex(r);
  if (ix) return indexedEdgeDistance(x, y, r, ix);
  return nearestEdge(x, y, r);
};
/** How much of the rough grading a point may take, 0 to 1: 0 off the property or inside a held-out area, 1 once it is
 *  LIMIT_BLEND_M inside the line. */
export function gradingLimitWeight(limits: GradingLimits | undefined, x: number, y: number, band = LIMIT_BLEND_M): number {
  if (!limits) return 1;
  let w = 1;
  const site = limits.site && limits.site.length >= 3 ? limits.site : null;
  if (site) {
    if (!ringInside(x, y, site)) return 0;
    w = Math.min(w, ringEdgeDistance(x, y, site) / band);
  }
  for (const k of limits.keepOut ?? []) {
    if (k.length < 3) continue;
    if (ringInside(x, y, k)) return 0;
    w = Math.min(w, ringEdgeDistance(x, y, k) / band);
  }
  return Math.max(0, Math.min(1, w));
}

/**
 * The finished ground between the built work: the survey smoothed over ROUGH_GRADE_RADIUS_M (a box filter on a 3 m grid),
 * blended back to the raw survey across a band at the edge of the graded window so nothing steps there, and held to the
 * survey off the property and on held-out land (`limits`).
 */
export function roughGraded(survey: Terrain, x0: number, x1: number, y0: number, y1: number, radiusM = ROUGH_GRADE_RADIUS_M, limits?: GradingLimits, offsetM: number | ((x: number, y: number) => number) = 0): (x: number, y: number) => number {
  const step = 3;
  const nx = Math.max(2, Math.ceil((x1 - x0) / step) + 1), ny = Math.max(2, Math.ceil((y1 - y0) / step) + 1);
  if (nx * ny > 400_000) return (x, y) => survey.heightAt(x, y);
  const raw = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) raw[j * nx + i] = survey.heightAt(x0 + i * step, y0 + j * step);
  const k = Math.max(1, Math.round(radiusM / step));
  const pass = (src: Float64Array, horizontal: boolean): Float64Array => {
    const out = new Float64Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let sum = 0, n = 0;
      for (let t = -k; t <= k; t++) {
        const ii = horizontal ? Math.min(nx - 1, Math.max(0, i + t)) : i, jj = horizontal ? j : Math.min(ny - 1, Math.max(0, j + t));
        sum += src[jj * nx + ii]!; n++;
      }
      out[j * nx + i] = sum / n;
    }
    return out;
  };
  const smooth = pass(pass(raw, true), false);
  const lerpGrid = (grid: Float64Array, x: number, y: number): number => {
    const fx = Math.min(nx - 1.000001, Math.max(0, (x - x0) / step)), fy = Math.min(ny - 1.000001, Math.max(0, (y - y0) / step));
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const q = (ii: number, jj: number) => grid[jj * nx + ii]!;
    return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v;
  };
  // the share of the rough grading each lattice point may take (1 everywhere without limits)
  let allowed: Float64Array | null = null;
  if (limits && ((limits.site?.length ?? 0) >= 3 || (limits.keepOut ?? []).some(k => k.length >= 3))) {
    allowed = new Float64Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) allowed[j * nx + i] = gradingLimitWeight(limits, x0 + i * step, y0 + j * step);
  }
  const band = 2 * radiusM;
  return (x, y) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return survey.heightAt(x, y);
    const d = Math.min(x - x0, x1 - x, y - y0, y1 - y);
    const w = Math.min(1, d / band) * (allowed ? lerpGrid(allowed, x, y) : 1);
    if (w <= 0) return survey.heightAt(x, y);
    // the open ground raised or lowered to balance the cut and fill (balanceOffset), fading with the rough grading
    const sm = lerpGrid(smooth, x, y) + (typeof offsetM === 'number' ? offsetM : offsetM(x, y));
    return w >= 1 ? sm : sm * w + survey.heightAt(x, y) * (1 - w);
  };
}

/**
 * Each connected paved area (a parking lot with its drive aisles) on one even surface: the plane fitted to the ground
 * under it, no steeper than GRADE_MAX. Pieces that touch or lie within a metre of each other are one area.
 */
export function pavedPlanes(ground: (x: number, y: number) => number, rings: Array<Array<[number, number]>>): Array<{ rings: Array<Array<[number, number]>>; boxes: Array<readonly [number, number, number, number]>; z: (x: number, y: number) => number }> {
  const box = (r: Array<[number, number]>) => [Math.min(...r.map(q => q[0])), Math.max(...r.map(q => q[0])), Math.min(...r.map(q => q[1])), Math.max(...r.map(q => q[1]))] as const;
  const list = rings.filter(r => r.length >= 3);
  const boxes = list.map(box);
  const parent = list.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  const near = (i: number, j: number): boolean => {
    const a = boxes[i]!, b = boxes[j]!;
    if (a[0] > b[1] + 1 || b[0] > a[1] + 1 || a[2] > b[3] + 1 || b[2] > a[3] + 1) return false;
    return list[i]!.some(q => awayFrom(q[0], q[1], list[j]!) < 1) || list[j]!.some(q => awayFrom(q[0], q[1], list[i]!) < 1);
  };
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (near(i, j)) parent[root(i)] = root(j);
  const groups = new Map<number, number[]>();
  list.forEach((_, i) => { const r = root(i); groups.set(r, [...(groups.get(r) ?? []), i]); });
  return [...groups.values()].map(ids => {
    const gr = ids.map(i => list[i]!), gb = ids.map(i => boxes[i]!);
    const pts: Array<[number, number, number]> = [];
    const x0 = Math.min(...gb.map(b => b[0])), x1 = Math.max(...gb.map(b => b[1])), y0 = Math.min(...gb.map(b => b[2])), y1 = Math.max(...gb.map(b => b[3]));
    const st = Math.max(2, Math.sqrt(((x1 - x0) * (y1 - y0)) / 4000));
    for (let x = x0; x <= x1; x += st) for (let y = y0; y <= y1; y += st) if (gr.some(r => within(x, y, r))) pts.push([x, y, ground(x, y)]);
    if (pts.length < 3) for (const r of gr) for (const q of r) pts.push([q[0], q[1], ground(q[0], q[1])]);
    const n = pts.length;
    const mx = pts.reduce((t, q) => t + q[0], 0) / n, my = pts.reduce((t, q) => t + q[1], 0) / n, mz = pts.reduce((t, q) => t + q[2], 0) / n;
    let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
    for (const q of pts) { const dx = q[0] - mx, dy = q[1] - my, dz = q[2] - mz; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; sxz += dx * dz; syz += dy * dz; }
    const det = sxx * syy - sxy * sxy;
    let a = Math.abs(det) > 1e-6 ? (sxz * syy - syz * sxy) / det : 0, b = Math.abs(det) > 1e-6 ? (syz * sxx - sxz * sxy) / det : 0;
    const g = Math.hypot(a, b);
    if (g > GRADE_MAX) { a *= GRADE_MAX / g; b *= GRADE_MAX / g; }
    return { rings: gr, boxes: gb, z: (x: number, y: number) => mz + a * (x - mx) + b * (y - my) };
  });
}

export interface GradeWall {
  /** Polyline along the face of the wall, metres in the model. */
  path: Array<[number, number]>;
  /** Bottom of the wall (lower finished grade), metres above the model's zero. */
  bottomM: number;
  /** Top of the wall (higher finished grade), metres above the model's zero. */
  topM: number;
  /** Exposed height, feet. */
  height_ft: number;
  /** Length along the face, feet (same path the 3D mesh follows). */
  length_ft: number;
  /** Exposed face area, square feet (= length_ft × height_ft) for construction takeoff. */
  face_sf: number;
  /** Pieces of one wall share a group (walls found from the finished ground's own steps). */
  group?: number;
  /** Where the wall comes from: the engine's grading, or a step in the finished ground here. */
  source?: 'engine' | 'step';
}

/** Polyline length in metres. */
export function wallPathLengthM(path: Array<[number, number]>): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return len;
}

/** Aggregate retaining-wall construction takeoff from gradeSite wall meshes. */
export function retainingWallTakeoff(walls: GradeWall[] | null | undefined): {
  count: number;
  length_ft: number;
  face_sf: number;
  max_height_ft: number;
} {
  if (!walls?.length) return { count: 0, length_ft: 0, face_sf: 0, max_height_ft: 0 };
  let length_ft = 0, face_sf = 0, max_height_ft = 0;
  for (const w of walls) {
    length_ft += w.length_ft;
    face_sf += w.face_sf;
    max_height_ft = Math.max(max_height_ft, w.height_ft);
  }
  return {
    count: walls.length,
    length_ft: Math.round(length_ft * 10) / 10,
    face_sf: Math.round(face_sf * 10) / 10,
    max_height_ft: Math.round(max_height_ft * 10) / 10,
  };
}

export interface Grade {
  /** The ground the scene stands on: the survey, graded where the work is. */
  terrain: Terrain;
  /** Each building's level pad, metres above the model's zero. */
  pads: Map<string, number>;
  /** The ring each pad was levelled on, in the plan's own order: where two rings overlap, the plan holds the earlier one's
   *  level. It is the convex hull of the building (and an at-grade court's own outline), not the footprint, so anything
   *  that draws a pad's edge reads it here (owner, 12-10: "the grading plane and the 3d model need ot match"). Absent
   *  where nothing was graded. */
  padRings?: Map<string, Array<[number, number]>>;
  /** How far past its ring each pad is held level for the walk round it, metres (absent: none). Past that the ground
   *  falls away at SLOPE_AWAY_GRADE for SLOPE_AWAY_M and then ties in: the plan bends at both. */
  padAprons?: Map<string, number>;
  /** The same, for a reader: elevations in feet, and the cut and fill at each pad. */
  padList: Array<{ building: string; pad_elevation_ft: number; lowest_ground_ft: number; highest_ground_ft: number; deepest_cut_ft: number; deepest_fill_ft: number;
    /** Floor minus the paving it opens onto, ft, for a building whose walk meets paving: ENTRY_RISE_FT when it meets it, more
     *  (or less) when the ground under it is more than WALKOUT_MAX_FT from that paving and it stays on its ground. */
    entry_step_ft?: number }>;
  grading: {
    rule: string; existing_slope_pct: number; graded_slope_pct: number; deepest_cut_ft: number; deepest_fill_ft: number;
    /** each designed street: its steepest grade, its tightest vertical curve (K, ft per %), and its runs flatter than the drainage minimum */
    streets?: Array<{ id: string; max_grade_pct: number; min_k: number | null; flatter_than_min_ft: number }>;
  } | null;
  /** the designed street profiles, when the plan carries its street centrelines */
  profiles?: StreetProfile[];
  frontage?: FrontageGrade;
  /** drives graded from the street up to the court across the parcel line where no street centre line is on record */
  parcelLineTies?: ParcelLineTie[];
  conceptDrive?: ConceptDriveResult;
  /** Shared finished elevations for the physical walks, cut/fill and the grade report. */
  finishedWalks?: FinishedWalk[];
  entries?: EntryWalkingPlan['entries'];
  frontageWalkGaps?: number;
  /** Exact pavement plane and its street tie. Never interpolate this surface
   * from off-pavement terrain cells or use it beyond the drawn pavement. */
  pavementHeightAt?: (x: number, y: number) => number;
  /** Retaining walls / grade breaks where a 3:1 tie-in between paved work and a pad will not fit. */
  walls?: GradeWall[];
  /** The open ground raised (+) or lowered (−) to use the cut on the site before any is hauled, and the net it started from. */
  balance?: { offsetFt: number; netBeforeCy: number; capped: boolean };
  /** Which grader made this plan: 'designed' for a plan with its own street centre lines (gradeDesigned: streets on a
   *  profile, lots set from them), 'site' for one graded on its pads and paved planes (gradeSite: court, townhome and
   *  apartment plans). Absent for an approved civil grade. The 3D view draws the ground as one mesh by default where
   *  it is 'site' (siteScene groundMeshOn). */
  gradedBy?: 'site' | 'designed';
}

/** The surfaces the grading carries: every paved surface the plan draws, its own streets, lanes and alleys included
 *  (owner, 11-30: "The roads should be flat. The developer will need to make these at grade, and they need to render
 *  and flow through the cut/fill"). A street left out drapes the raw survey beside graded lots and drives. */
export const GRADED_KINDS = ['drive', 'parking-aisle', 'circulation', 'parking', 'parking-bay', 'driveway', 'street', 'alley', 'road'];
export const COURT_PAVEMENT = new Set(['drive', 'parking-aisle', 'circulation', 'parking', 'parking-bay']);
/** Open paving, the surface the grading lays on its plane. A garage inside a building is not: it is a level floor on its
 *  building's pad (1023 21st Ave N: the 68,846 sq ft garage was fitted with the 4% plane of a surface lot while its
 *  building stood level, so the plan put that paving a median 48 in above the floor along 315 ft of the building's wall
 *  and stood 1,702 ft of retaining wall around it). The garage is graded as the structure it is. */
export const gradedPaving = (p: { kind?: string; building?: unknown; structured?: unknown }) =>
  !p.building && !p.structured && GRADED_KINDS.includes(p.kind ?? '');
export const conceptCourt = (grade: Pick<Grade, 'pavementHeightAt'> | null | undefined,
  polygons: ReadonlyArray<{ kind?: string; building?: unknown; structured?: unknown }>) => !!grade?.pavementHeightAt &&
  polygons.some(p => !p.building && !p.structured && (p.kind === 'parking' || p.kind === 'parking-bay'));
export function gradingWorkPolygons<P extends { id?: string; kind?: string; building?: unknown; structured?: unknown }>(polygons: readonly P[],
  grade?: Pick<Grade, 'frontage' | 'pavementHeightAt'>) {
  if (!conceptCourt(grade, polygons)) return polygons;
  const ties = new Set(grade?.frontage?.drives.map(d => d.id));
  return polygons.filter(p => !p.id?.startsWith('illustration:street-connection') || ties.has(p.id));
}

const ringOfPolygon = (p: { polygon: number[][][] }): Array<[number, number]> => (p.polygon[0] ?? []).map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number]);
/** A polygon's holes: the island inside a loop street is ground, not pavement (4701 Bowfield: a 106,101 SF island inside
 *  the loop was graded to the street's crown, cut to the pavement section and taken off as paving). */
export const holesOfPolygon = (p: { polygon: number[][][] }): Array<Array<[number, number]>> =>
  p.polygon.slice(1).map(h => h.map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number])).filter(h => h.length >= 3);
/** The earth moved on the graded surface: the one takeoff the Grading view, the street profiles and the pro forma use.
 *  Streets, alleys, drives and parking are measured to the subgrade under their pavement section. */
export function gradedEarthwork(existing: Pick<Terrain, 'heightAt'>, finished: Pick<Terrain, 'heightAt'>,
  polygons: ReadonlyArray<{ id?: string; kind?: string; building?: unknown; structured?: unknown; polygon: number[][][] }>,
  grade?: Pick<Grade, 'frontage' | 'pavementHeightAt'>): Earthwork {
  const work = gradingWorkPolygons(polygons, grade).filter(p => (p.polygon[0]?.length ?? 0) >= 3);
  const sections = work.filter(gradedPaving).map(p => ({ ring: ringOfPolygon(p), depthM: STREET_STANDARDS.pavementSectionM, holes: holesOfPolygon(p) }));
  const streets = work.filter(p => !p.building && ['street', 'alley', 'road'].includes(p.kind ?? ''));
  return earthworkTakeoff(existing, finished, work.map(ringOfPolygon), streets.map(ringOfPolygon), undefined, undefined, undefined, sections, streets.map(holesOfPolygon));
}

/** An interpolated design surface with independently controlled garage floors.
 * Do not synthesize a grading compliance or earthwork result from this input. */
export interface ReferenceGradeControls {
  terrain: Terrain;
  garageFloorFt: Readonly<Record<string, number>>;
}

function referenceGrade(data: MassingData, controls: ReferenceGradeControls): Grade {
  const { terrain, garageFloorFt } = controls;
  const pads = new Map<string, number>();
  const anchors = new Map<string, number>();
  for (const slab of data.slabs) {
    const e = garageFloorFt[slab.id];
    if (slab.approach?.kind !== 'apron') continue;
    const height = typeof e === 'number' && Number.isFinite(e) ? (e - terrain.zeroFt) * FT
      : latticeHeight(terrain, ...slab.approach.start) + slab.approach.pavement - GROUND.pavement;
    anchors.set(slab.id, height - slab.approach.threshold);
  }
  // A model without a garage opening is seated on the design surface.
  // A garage without a verified floor is tied visually to adjacent paving.
  for (const poly of data.polygons) {
    const at = poly.polygon[0]?.[0];
    if (!poly.id || !poly.building || !at) continue;
    pads.set(poly.id, anchors.get(poly.id) ?? terrain.heightAt(at[0] ?? 0, at[1] ?? 0));
  }
  return { terrain, pads, padList: [], grading: null };
}

/** The engine's grading for the plan (fn_sf_v1_plan_core): finished pad elevations, feet, and retaining walls. */
export interface EngineGrading {
  padFt?: Readonly<Record<string, number>>;
  conceptDriveTie?: ConceptDriveTie;
  walls?: ReadonlyArray<{ id?: string; path: number[][]; heightM: number }>;
  /** The engine's parking court: three points on its plane, model metres with the elevation in feet. */
  courtPlane?: ReadonlyArray<readonly [number, number, number]>;
  /** The engine's parking terraces on that court (fn_mf_terrace_plan). */
  terraces?: ReadonlyArray<ParkingTerrace>;
}

/** A parking terrace (fn_mf_terrace_plan): level at zFt within radiusM of its centre; on its ramp it blends back to the court. */
export interface ParkingTerrace {
  center: [number, number];
  zFt: number;
  radiusM: number;
  rampM: number;
  ramp?: Array<[number, number]>;
}

/**
 * The court with the engine's parking terraces, the same rule as fn_mf_terrace_z: within a terrace's radius the paving is
 * level at its elevation (a retaining wall around it); on its ramp it blends linearly back to the court over the ramp
 * length; everywhere else the court. The nearest terrace wins.
 */
export function terracedPlane(survey: Pick<Terrain, 'zeroFt'>, plane: (x: number, y: number) => number, terraces: ReadonlyArray<ParkingTerrace> | undefined): (x: number, y: number) => number {
  if (!terraces?.length) return plane;
  return (x, y) => {
    let best: { d: number; t: ParkingTerrace } | null = null;
    for (const t of terraces) {
      const d = Math.hypot(x - t.center[0], y - t.center[1]);
      const onRamp = d < t.radiusM + t.rampM && !!t.ramp && within(x, y, t.ramp);
      if ((d <= t.radiusM || onRamp) && (!best || d < best.d)) best = { d, t };
    }
    if (!best) return plane(x, y);
    const zt = (best.t.zFt - survey.zeroFt) * FT;
    if (best.d <= best.t.radiusM) return zt;
    return zt + (plane(x, y) - zt) * (best.d - best.t.radiusM) / Math.max(best.t.rampM, 0.3);
  };
}

/**
 * The engine's court plane in model terms, (x, y) metres to model height, or null when the three points do not span a
 * plane. The engine may set the court above or below its best fit so an entrance works (fn_mf_entry_grading
 * court_shift_ft), so the 3D takes the engine's plane rather than refitting the ground.
 */
export function engineCourtPlane(survey: Pick<Terrain, 'zeroFt'>, pts: EngineGrading['courtPlane']): ((x: number, y: number) => number) | null {
  if (!pts || pts.length !== 3) return null;
  const [p0, p1, p2] = pts.map(q => [q[0], q[1], (q[2] - survey.zeroFt) * FT] as const) as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
  const nz = ux * vy - uy * vx;
  if (!Number.isFinite(nz) || Math.abs(nz) < 1e-6) return null;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz;
  return (x, y) => p0[2] - (nx * (x - p0[0]) + ny * (y - p0[1])) / nz;
}

/** How far a street's 3:1 slope may run to meet the ground, as a multiple of the lot tie-in reach (60 ft). */
const STREET_TIE_IN_REACH_FACTOR = 2;

const centroidOf = (r: Array<[number, number]>): [number, number] => [r.reduce((t, q) => t + q[0], 0) / r.length, r.reduce((t, q) => t + q[1], 0) / r.length];

/** A building's pad at the engine's finished elevation where it gave one (metres above the model's zero). */
function enginePad(survey: Terrain, id: string, fallback: number, engine?: EngineGrading): number {
  const ft = engine?.padFt?.[id];
  return typeof ft === 'number' && Number.isFinite(ft) ? (ft - survey.zeroFt) * FT : fallback;
}

/**
 * The engine's retaining walls on the finished ground: each face runs along the engine's line, from the lower finished
 * grade to the higher one measured just either side of it, so the wall stands exactly where the ground steps. A line
 * where the finished ground does not step (under a quarter metre) draws no wall.
 */
function wallsOnGround(shaped: (x: number, y: number) => number, walls: EngineGrading['walls']): GradeWall[] {
  const out: GradeWall[] = [];
  const tenth = (v: number) => Math.round((v / FT) * 10) / 10;
  for (const w of walls ?? []) {
    const path = w.path.map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]);
    if (path.length < 2) continue;
    let low = Infinity, high = -Infinity, step = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, b = path[i]!, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (!(len > 0.05)) continue;
      const nx = -dy / len, ny = dx / len, n = Math.max(1, Math.ceil(len / 2));
      for (let k = 0; k <= n; k++) {
        const x = a[0] + dx * (k / n), y = a[1] + dy * (k / n);
        const z1 = shaped(x + nx * 0.6, y + ny * 0.6), z2 = shaped(x - nx * 0.6, y - ny * 0.6);
        // the step across the line here; the face runs from the lowest foot of it to the highest top
        const d = Math.abs(z1 - z2);
        if (d >= 0.25) { step = Math.max(step, d); low = Math.min(low, z1, z2); high = Math.max(high, z1, z2); }
      }
    }
    if (!(step >= 0.25)) continue;
    const height_ft = tenth(high - low), length_ft = tenth(wallPathLengthM(path));
    out.push({ path, bottomM: low, topM: high, height_ft, length_ft, face_sf: Math.round(length_ft * height_ft * 10) / 10, source: 'engine' });
  }
  return out;
}

/**
 * Walls wherever the finished ground steps (owner, 12-07: walls "where they cannot meet", and a module "so that we know
 * ... it's actually working correctly"): on a 1 m grid around every house and drive, two neighbouring cells of open
 * ground that differ by more than a 3:1 slope allows have a wall piece on the edge between them, from the lower grade
 * to the higher. Pieces that touch are one wall (a group). Steps already walled by the engine are left to its wall.
 */
function stepWalls(
  shaped: (x: number, y: number) => number,
  around: ReadonlyArray<readonly [number, number, number, number]>,
  onWork: (x: number, y: number) => boolean,
  run: number, existing: GradeWall[], survey?: (x: number, y: number) => number, siteRing?: ReadonlyArray<[number, number]> | null,
): GradeWall[] {
  // a real step: the ground jumping 0.6 m (2 ft) or more between neighbouring metres. Ground steeper than 3:1 but continuous
  // stays a slope, reported by the grading check, not a band of wall pieces a metre apart
  const c = 1, limit = Math.max(c / run + 0.03, 0.6);
  const tenth = (v: number) => Math.round((v / FT) * 10) / 10;
  // every metre square of the boxes, once, in the order the boxes list them; and each square's ground and whether it is
  // on the work, read once. (Held in arrays over the boxes' extent: the Maps keyed by a number too large for a small
  // integer took 1 1/2 s of each grading at 2400 W Heiman St. A plan whose boxes span more than 16 million squares keeps
  // the Maps.)
  let gi0 = Infinity, gi1 = -Infinity, gj0 = Infinity, gj1 = -Infinity;
  for (const [x0, x1, y0, y1] of around) { gi0 = Math.min(gi0, Math.floor(x0)); gi1 = Math.max(gi1, Math.ceil(x1)); gj0 = Math.min(gj0, Math.floor(y0)); gj1 = Math.max(gj1, Math.ceil(y1)); }
  const GN = gi1 - gi0 + 1, GM = gj1 - gj0 + 1, dense = around.length > 0 && GN * GM <= 16_000_000;
  const key = (i: number, j: number) => (i + 50_000) * 100_003 + (j + 50_000);
  const order: number[] = [];
  const inSet = dense ? new Uint8Array(GN * GM) : null, cellSet = dense ? null : new Set<number>();
  for (const [x0, x1, y0, y1] of around) for (let i = Math.floor(x0); i <= Math.ceil(x1); i++) for (let j = Math.floor(y0); j <= Math.ceil(y1); j++) {
    if (inSet) { const g = (i - gi0) * GM + (j - gj0); if (!inSet[g]) { inSet[g] = 1; order.push(i, j); } }
    else { const k = key(i, j); if (!cellSet!.has(k)) { cellSet!.add(k); order.push(i, j); } }
  }
  const has = (i: number, j: number) => inSet ? i >= gi0 && i <= gi1 && j >= gj0 && j <= gj1 && inSet[(i - gi0) * GM + (j - gj0)] === 1 : cellSet!.has(key(i, j));
  const zG = inSet ? new Float64Array(GN * GM) : null, zR = inSet ? new Uint8Array(GN * GM) : null, wG = inSet ? new Int8Array(GN * GM).fill(-1) : null;
  const z = new Map<number, number>(), work = new Map<number, boolean>();
  // (only squares of the boxes are read)
  const at = (i: number, j: number) => {
    if (zG) { const g = (i - gi0) * GM + (j - gj0); if (!zR![g]) { zG[g] = shaped(i + 0.5, j + 0.5); zR![g] = 1; } return zG[g]!; }
    const k = key(i, j); let v = z.get(k); if (v === undefined) { v = shaped(i + 0.5, j + 0.5); z.set(k, v); } return v;
  };
  const paved = (i: number, j: number) => {
    if (wG) { const g = (i - gi0) * GM + (j - gj0); if (wG[g]! < 0) wG[g] = onWork(i + 0.5, j + 0.5) ? 1 : 0; return wG[g] === 1; }
    const k = key(i, j); let v = work.get(k); if (v === undefined) { v = onWork(i + 0.5, j + 0.5); work.set(k, v); } return v;
  };
  const segs = existing.flatMap(w => w.path.slice(1).map((b, n) => [w.path[n]!, b] as const));
  const walled = (x: number, y: number) => segs.some(([a, b]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) < 1.2;
  });
  const pieces: Array<{ a: [number, number]; b: [number, number]; lo: number; hi: number }> = [];
  for (let o = 0; o < order.length; o += 2) {
    const i = order[o]!, j = order[o + 1]!;
    if (paved(i, j)) continue;
    for (const [di, dj] of [[1, 0], [0, 1]] as const) {
      if (!has(i + di, j + dj) || paved(i + di, j + dj)) continue;
      const z1 = at(i, j), z2 = at(i + di, j + dj);
      // at the property line a tie-in cut off by the line is a step there: anything steeper than the tie-in slope is a
      // short wall at the line, not over-steep ground (4255 Brick Church read 4.2% steeper than 3:1)
      const atLine = !!siteRing && ringInside(i + 0.5, j + 0.5, siteRing) !== ringInside(i + di + 0.5, j + dj + 0.5, siteRing);
      if (Math.abs(z1 - z2) <= (atLine ? c / run + 0.03 : limit)) continue;
      // a wall stands where the grading made the step: natural ground this steep, left as it is (a held-out hillside),
      // is not one (it read as 20 walls on 2601 Osage's hillside once the rough grading stayed off it)
      if (survey && Math.abs(z1 - z2) <= Math.abs(survey(i + 0.5, j + 0.5) - survey(i + di + 0.5, j + dj + 0.5)) + 0.03) continue;
      const a: [number, number] = di ? [i + 1, j] : [i, j + 1], b: [number, number] = di ? [i + 1, j + 1] : [i + 1, j + 1];
      if (walled((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) continue;
      pieces.push({ a, b, lo: Math.min(z1, z2), hi: Math.max(z1, z2) });
    }
  }
  // group the pieces that touch
  const parent = pieces.map((_, n) => n);
  const find = (n: number): number => (parent[n] === n ? n : (parent[n] = find(parent[n]!)));
  const byPoint = new Map<string, number>();
  pieces.forEach((p, n) => { for (const q of [p.a, p.b]) { const pk = `${q[0]},${q[1]}`; const m = byPoint.get(pk); if (m === undefined) byPoint.set(pk, n); else parent[find(n)] = find(m); } });
  return pieces.map((p, n) => {
    const height_ft = tenth(p.hi - p.lo), length_ft = tenth(c);
    return { path: [p.a, p.b], bottomM: p.lo, topM: p.hi, height_ft, length_ft, face_sf: Math.round(height_ft * length_ft * 10) / 10, group: find(n), source: 'step' as const };
  });
}

/** One grading per model: the 3D view, the Grading and Utilities views and the pro forma read the same object, and a
 *  rebuild of the same model (a quality change, React's development remount) does not grade it again. */
const gradedModels = new WeakMap<MassingData, Grade | null>();

/** What is built from one grading plan and drawn the same in every look: the single ground mesh and the regions it was
 *  cut from (siteScene), by a key of what decides their shape (groundRegions groundShapeKey), so turning from Review to
 *  the rendering does not cut the ground again. Kept with the grade, so it goes when the model's data does. */
const builtFromGrades = new WeakMap<Grade, Map<string, unknown>>();
export function builtFromGrade(grade: Grade): Map<string, unknown> {
  let built = builtFromGrades.get(grade);
  if (!built) builtFromGrades.set(grade, built = new Map());
  return built;
}

/** Shared grading inputs for the section, interactive model and render export.
 * `entryWalkBudgetMs` / `entryWalkMaxPops` override the production door-search
 * clocks for harnesses. The 451 harness pins the production pop cap with an
 * ample wall clock so CI CPU cannot flake the assert (lead #618). */
export function gradeMassingSite(data: MassingData, opts?: { entryWalkBudgetMs?: number; entryWalkMaxPops?: number }): Grade | null {
  const custom = opts?.entryWalkBudgetMs != null || opts?.entryWalkMaxPops != null;
  if (!custom && gradedModels.has(data)) return gradedModels.get(data)!;
  const grade = gradeMassingSiteOnce(data, opts);
  if (!custom) gradedModels.set(data, grade);
  return grade;
}

function gradeMassingSiteOnce(data: MassingData, opts?: { entryWalkBudgetMs?: number; entryWalkMaxPops?: number }): Grade | null {
  if (data.referenceGrade) return referenceGrade(data, data.referenceGrade);
  if (!data.terrain) return null;
  const engine: EngineGrading = { ...(data.conceptDriveTie ? { conceptDriveTie: data.conceptDriveTie } : {}), ...(data.padElevationFt ? { padFt: data.padElevationFt } : {}), ...(data.retainingWalls ? { walls: data.retainingWalls } : {}), ...(data.courtPlane ? { courtPlane: data.courtPlane } : {}), ...(data.parkingTerraces ? { terraces: data.parkingTerraces } : {}) };
  // rough grading stays on the property and off held-out land: the hillside, wetland and flood holds
  const asRing = (r: number[][]) => r.map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number]);
  const limits: GradingLimits = {
    ...(data.parcelRing && data.parcelRing.length >= 3 ? { site: asRing(data.parcelRing) } : {}),
    keepOut: data.polygons.filter(q => !q.building && q.hazard).map(q => asRing(q.polygon[0] ?? [])).filter(r => r.length >= 3),
  };
  // the mapped streets on a graded profile before anything else stands on the ground (streetGrading): every later step,
  // the frontage tie, the walks and the drawing, works on it (owner, 12-09: "We need all streets and sidewalks to be graded")
  const survey = data.roads?.length ? gradePublicStreets(data.terrain, data.roads, limits.site) : data.terrain;
  const footprints = new Map<string, Array<[number, number]>>();
  for (const slab of data.slabs) {
    if (slab.part === 'detail') continue;
    const points = footprints.get(slab.id) ?? [];
    for (const p of slab.polygon[0] ?? []) points.push([p[0] ?? 0, p[1] ?? 0]);
    footprints.set(slab.id, points);
  }
  // a building the scene walks around (massingData: a 12 ft walk centred on the footprint) stands on a level terrace: the
  // outer half of that walk and the planting strip beside it
  const walkHalf = new Map<string, number>();
  for (const w of data.walks ?? []) {
    const id = String(w.id ?? '').replace(/:\d+$/, '');
    if (id && !w.strip) walkHalf.set(id, Math.max(walkHalf.get(id) ?? 0, w.widthM / 2 + TERRACE_STRIP_M));
  }
  const buildings = [...footprints]
    .map(([id, points]) => ({ id: String(id), ring: convexHull(points), ...(walkHalf.has(String(id)) ? { apronM: walkHalf.get(String(id))! } : {}) }))
    .filter(b => b.ring.length >= 3);
  // the drawn apron from a drive's mouth out to the street ramps down to the street on the ground's tie-in; on the
  // site's paved plane it stood above the road as a slab (2700 Charlotte Ave, 12-03: "What's happening with the road")
  const graded = (q: { id?: string; building?: unknown; kind?: string; structured?: unknown }) => gradedPaving(q) && !String(q.id ?? '').startsWith('illustration:street-connection');
  const ring = (q: { polygon: number[][][] }) => (q.polygon[0] ?? []).map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number]);
  const paved = data.polygons
    .filter(graded)
    .map(ring)
    .filter(r => r.length >= 3);
  // An open podium's courtyard at grade is one level terrace at its building's ground floor, and whatever stands in it (the
  // pool deck) stands on that level (owner, 12-09, 1023 21st Ave N: "you can't have the pool just floating in the air, and
  // the entire inside area needs to be graded"). With the engine's pad for the building, the court and its contents take
  // that pad; otherwise the three are one structure on one level.
  const padFt: Record<string, number> = { ...(engine.padFt ?? {}) };
  const courtStructures: string[][] = [];
  const centroid = (r: Array<[number, number]>): [number, number] => [r.reduce((a, q) => a + q[0], 0) / r.length, r.reduce((a, q) => a + q[1], 0) / r.length];
  for (const q of data.polygons) {
    if (q.kind !== 'greenspace' || !q.atGradeCourt) continue;
    const court = ring(q);
    if (court.length < 3) continue;
    const at = centroid(court);
    const host = buildings.find(b => !b.id.startsWith('court:') && within(at[0], at[1], b.ring));
    if (!host) continue;
    const members = buildings.filter(b => b !== host && !b.id.startsWith('court:') && within(...centroid(b.ring), court)).map(b => b.id);
    const id = `court:${q.id ?? courtStructures.length}`;
    buildings.push({ id, ring: court });
    if (padFt[host.id] != null) for (const m of [id, ...members]) padFt[m] = padFt[host.id]!;
    else courtStructures.push([host.id, id, ...members]);
  }
  if (Object.keys(padFt).length) engine.padFt = padFt;
  const structures = [...(data.structures ?? []), ...courtStructures];
  // a plan that carries its street centrelines gets designed streets (render3d/streetDesign): a profile along each, the
  // crowned section swept along it, pads set from the street, and 3:1 tie-ins to the existing ground
  const lines = (data.streetLines ?? []).filter(l => l.path.length >= 2).map(l => ({ id: l.id, line: l.path.map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]), ...(l.privateLane ? { privateLane: true } : {}) }));
  if (lines.length) {
    const streetPolys = data.polygons.filter(q => !q.building && ['street', 'alley', 'road'].includes(q.kind ?? '') && (q.polygon[0]?.length ?? 0) >= 3);
    const streets = streetPolys.map(ring), streetHoles = streetPolys.map(holesOfPolygon);
    // the sidewalks along the streets (a building's own walk is its terrace; planting strips are not walks)
    const buildingIds = new Set(buildings.map(b => b.id));
    const publicWalks = (data.walks ?? []).filter(w => !w.strip && w.path.length >= 2 && !buildingIds.has(String(w.id ?? '').replace(/:\d+$/, '')))
      .map(w => ({ id: w.id, path: w.path.map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]), half: w.widthM / 2 }));
    const isDrive = (q: { kind?: string }) => q.kind === 'driveway' || q.kind === 'drive';
    const others = data.polygons.filter(q => graded(q) && !['street', 'alley', 'road'].includes(q.kind ?? '') && !isDrive(q)).map(ring).filter(r => r.length >= 3);
    const drives = data.polygons.filter(q => graded(q) && isDrive(q)).map(ring).filter(r => r.length >= 3);
    const designed = balanced(data, limits, offset => gradeDesigned(survey, buildings, streets, others, lines, STREET_STANDARDS, engine, drives, limits, offset, streetHoles, publicWalks));
    return { ...designed, gradedBy: 'designed' };
  }
  // MF surface parking generally has no designed street centerlines. Its
  // mapped public frontage still receives a distinct concept driveway tie.
  const aprons = data.vehicleAccessBreak ? [] : (data.polygons ?? []).flatMap(p => p.id && p.ramp?.toward
    ? [{ id: p.id, mouth: p.ramp.mouth, lengthM: p.ramp.lengthM, toward: p.ramp.toward }] : []);
  const driveRings = data.polygons.filter(p => !p.ramp && !p.building && (p.kind === 'drive' || p.kind === 'driveway' || p.kind === 'parking-aisle')).map(ring);
  // every apron the plan draws to the street; one a mapped street does not take is graded at the parcel line, its
  // stalls no steeper than the court
  const stallRings = data.polygons.filter(p => !p.building && p.kind === 'parking').map(ring);
  const limitAt = (x: number, y: number) => stallRings.some(r => within(x, y, r)) ? GRADE_MAX : STREET_STANDARDS.driveMaxGrade;
  const lineAprons: ParcelLineApron[] = data.vehicleAccessBreak ? [] : (data.polygons ?? []).flatMap(p => p.id && p.ramp
    ? [{ id: p.id, mouth: p.ramp.mouth, lengthM: p.ramp.lengthM, ring: ring(p) }] : []);
  const result = balanced(data, limits, offset => gradeSite(survey, buildings, paved, structures, engine, limits, offset,
    aprons.length ? { roads: data.roads ?? [], aprons, driveRings } : undefined, data.entrySite,
    lineAprons.length ? { aprons: lineAprons, limitAt } : undefined, opts?.entryWalkBudgetMs, opts?.entryWalkMaxPops));
  // the courtyard terrace is graded like a pad but is not a building: it stays out of the pad schedule
  return courtStructures.length || buildings.some(b => b.id.startsWith('court:'))
    ? { ...result, padList: result.padList.filter(p => !p.building.startsWith('court:')), gradedBy: 'site' } : { ...result, gradedBy: 'site' };
}

/** Rough grading raises or lowers the open ground by at most this much to balance the cut and fill on the site, ft: yards
 *  and open space regraded within 2 ft keep their drainage and the tie-ins around the work. Beyond it the rest is hauled. */
export const BALANCE_MAX_FT = 2;
/** A net under this is left as it is: within the measurement on the map grid, CY. */
export const BALANCE_MIN_CY = 50;
const CY_M3 = 0.764554857984;

/** The balance moves open ground only: it fades in over this distance from any building, paving or walk (20 ft), so the
 *  aprons, verges and walks around the work keep their grades, and from the property line and held-out land. */
export const BALANCE_CLEAR_M = 20 * FT;

/** How much of the balance each point of the property takes, 0 to 1, on a 3 m grid, and the open area it adds up to. */
function balanceField(data: MassingData, limits: GradingLimits): { at: (x: number, y: number) => number; areaM2: number } | null {
  const site = limits.site;
  if (!site || site.length < 3) return null;
  const work = data.polygons.filter(q => q.building || GRADED_KINDS.includes(q.kind ?? '') || q.kind === 'walk').map(ringOfPolygon).filter(r => r.length >= 3);
  const walks = (data.walks ?? []).filter(w => w.path.length >= 2).map(w => ({ path: w.path.map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]), half: w.widthM / 2 }));
  const boxes = work.map(r => { const [a, b] = extent(r.map(q => q[0])), [c, d] = extent(r.map(q => q[1])); return [a, b, c, d] as const; });
  const [x0, x1] = extent(site.map(q => q[0])), [y0, y1] = extent(site.map(q => q[1]));
  const step = 3, band = BALANCE_CLEAR_M;
  const nx = Math.max(2, Math.ceil((x1 - x0) / step) + 1), ny = Math.max(2, Math.ceil((y1 - y0) / step) + 1);
  const w = new Float64Array(nx * ny);
  const segDist = (x: number, y: number, a: [number, number], b: [number, number]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
  };
  let area = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, y = y0 + j * step;
    let v = gradingLimitWeight(limits, x, y, band);
    if (v <= 0) continue;
    for (let k = 0; k < work.length && v > 0; k++) {
      const b = boxes[k]!;
      if (x < b[0] - band || x > b[1] + band || y < b[2] - band || y > b[3] + band) continue;
      v = ringInside(x, y, work[k]!) ? 0 : Math.min(v, ringEdgeDistance(x, y, work[k]!) / band);
    }
    for (const wk of walks) {
      if (v <= 0) break;
      for (let q = 1; q < wk.path.length && v > 0; q++) v = Math.min(v, Math.max(0, segDist(x, y, wk.path[q - 1]!, wk.path[q]!) - wk.half) / band);
    }
    w[j * nx + i] = v;
    area += v * step * step;
  }
  const at = (x: number, y: number) => {
    const fx = (x - x0) / step, fy = (y - y0) / step;
    if (fx < 0 || fy < 0 || fx > nx - 1 || fy > ny - 1) return 0;
    const i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(ny - 2, Math.floor(fy)), u = fx - i, t = fy - j;
    const q = (a: number, b: number) => w[b * nx + a]!;
    return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - t) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * t;
  };
  return { at, areaM2: area };
}

/**
 * Use the cut on the site before hauling any (owner, 12-08: "If you can use it on other areas of the site, we should try
 * that"): grade once, measure the net of cut and fill, then raise the open ground (surplus cut) or lower it (short of
 * fill) by the net over its area, at most BALANCE_MAX_FT, and grade again; a second pass corrects the first. Pads,
 * streets, drives, walks and the ground beside them, held-out land and the property edge do not move. What the cap
 * leaves over is imported or exported, and priced.
 */
function balanced(data: MassingData, limits: GradingLimits, grade: (offset: number | ((x: number, y: number) => number)) => Grade): Grade {
  const first = grade(0);
  if (!data.terrain || !limits.site) return first;
  const before = gradedEarthwork(data.terrain, first.terrain, data.polygons, first);
  if (Math.abs(before.netCy) < BALANCE_MIN_CY) return first;
  const field = balanceField(data, limits);
  if (!field || field.areaM2 <= 0) return first;
  const max = BALANCE_MAX_FT * FT;
  let offset = 0, best = first, capped = false, net = before.netCy;
  for (let pass = 0; pass < 2 && Math.abs(net) >= BALANCE_MIN_CY; pass++) {
    const want = offset - (net * CY_M3) / field.areaM2;
    const next = Math.max(-max, Math.min(max, want));
    capped = Math.abs(want) > max;
    if (Math.abs(next - offset) < 0.02) break;
    offset = next;
    const o = offset;
    best = grade((x, y) => o * field.at(x, y));
    net = gradedEarthwork(data.terrain, best.terrain, data.polygons, best).netCy;
    if (capped) break;
  }
  return best === first ? first : { ...best, balance: { offsetFt: Math.round((offset / FT) * 100) / 100, netBeforeCy: before.netCy, capped } };
}

/** The planting strip beyond a building's walk, level with it, metres: about one cell of the lattice the live view lays
 *  the ground on (siteScene, 6 m), so the ground drawn beside the walk does not rise over it or tip it. */
export const TERRACE_STRIP_M = 6;

/**
 * The level walk around a building (owner, 12-03, 2700 Charlotte Ave: "We need to clean up the sidwalks so that they are
 * flat"): out to `apronM` from its footprint the ground is the pad, so the walk drawn there is level with the floor; the
 * tie-in to the existing ground starts beyond it. Returns which building's apron a point is on, or null.
 */
function apronAt(buildings: Array<{ ring: Array<[number, number]>; apronM?: number }>, boxes: ReadonlyArray<readonly [number, number, number, number]>): (x: number, y: number) => number | null {
  const withApron = buildings.map((b, i) => (b.apronM && b.apronM > 0 ? i : -1)).filter(i => i >= 0);
  if (!withApron.length) return () => null;
  return (x, y) => {
    let best: number | null = null, bestD = Infinity;
    for (const i of withApron) {
      const a = buildings[i]!.apronM!, bb = boxes[i]!;
      if (x < bb[0] - a || x > bb[1] + a || y < bb[2] - a || y > bb[3] + a) continue;
      const d = awayFrom(x, y, buildings[i]!.ring);
      if (d <= a && d < bestD) { best = i; bestD = d; }
    }
    return best;
  };
}

/** The longest a sidewalk ramp's added grade may be, a fraction: a jump is spread over its height divided by this. */
export const SIDEWALK_RAMP_GRADE = 0.03;
/** The shortest sidewalk ramp, metres (10 ft). */
export const SIDEWALK_RAMP_MIN_M = 3;
/** How far beyond the sidewalk's edge its ramp fades out across the planting strip, metres. */
const SIDEWALK_RAMP_FADE_M = 1.5;
/** A jump between neighbouring half-metre readings of a sidewalk's level beyond what the street's own grade gives: a step. */
const SIDEWALK_STEP_M = 0.03;

/**
 * Ramps on the public sidewalks where the level read from the street jumps (owner, 12-09: "You can't have steps on a
 * public sidewalk"). Behind the curb the ground takes its level from the street's nearest station; at the inside of a
 * corner the nearest station leaps from one leg to the other, and the sidewalk stepped (0 Hills Ln, 2601 Osage). Each
 * sidewalk's level is read along its centreline every half metre; each jump is spread over a ramp centred on it, long
 * enough to add no more than SIDEWALK_RAMP_GRADE, and the ramp fades out across the strip beside the walk. Returns the
 * correction to add to the level at a point (0 away from every ramp).
 */
export function sidewalkRamps(walks: ReadonlyArray<{ path: ReadonlyArray<[number, number]>; half: number }>,
  levelAt: (x: number, y: number) => number | null): (x: number, y: number) => number {
  const STEP = 0.5;
  type Ramp = { path: Array<[number, number]>; s: number[]; half: number; at: number; jump: number; length: number; box: readonly [number, number, number, number];
    /** which side of the leap a point right at it is on: the level the street gives the walk there, nearer the level before or after */
    after: (along: number) => boolean };
  const ramps: Ramp[] = [];
  for (const w of walks) {
    const path = w.path.map(p => [p[0], p[1]] as [number, number]);
    const s = [0];
    for (let i = 1; i < path.length; i++) s.push(s[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
    const total = s[s.length - 1]!;
    if (!(total > 2 * STEP)) continue;
    const pointAt = (d: number): [number, number] => {
      let i = 1; while (i < s.length - 1 && s[i]! < d) i++;
      const t = (d - s[i - 1]!) / ((s[i]! - s[i - 1]!) || 1), a = path[i - 1]!, b = path[i]!;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    const n = Math.floor(total / STEP);
    const z = Array.from({ length: n + 1 }, (_, k) => { const [x, y] = pointAt(k * STEP); return levelAt(x, y); });
    for (let k = 1; k < n; k++) {
      const a = z[k - 1], b = z[k], c = z[k + 1];
      if (a == null || b == null || c == null) continue;
      // the street's own grade over a half metre: the median of the neighbouring steps (a nearby jump is an outlier, and
      // two jumps close together are each found)
      const near: number[] = [];
      for (let m = Math.max(1, k - 4); m <= Math.min(n, k + 5); m++) if (m !== k + 1 && z[m] != null && z[m - 1] != null) near.push(z[m]! - z[m - 1]!);
      near.sort((p, q) => p - q);
      const grade = near.length ? near[Math.floor(near.length / 2)]! : 0;
      const jump = (c - b) - grade;
      if (Math.abs(jump) <= SIDEWALK_STEP_M) continue;
      const length = Math.max(SIDEWALK_RAMP_MIN_M, Math.abs(jump) / SIDEWALK_RAMP_GRADE);
      // where between the two readings the level leaps: halve the interval, keeping the half the leap is in (the step
      // taken out anywhere else leaves two half steps)
      let lo = k * STEP, hi = (k + 1) * STEP, zlo = b, zhi = c;
      for (let it = 0; it < 12; it++) {
        const mid = (lo + hi) / 2, [mx, my] = pointAt(mid), zm = levelAt(mx, my);
        if (zm == null) break;
        if (Math.abs(zm - zlo - grade * (mid - lo) / STEP) > Math.abs(zhi - zm - grade * (hi - mid) / STEP)) { hi = mid; zhi = zm; } else { lo = mid; zlo = zm; }
      }
      // a bend in the street's grade is not a step: the level must still leap across the last few millimetres
      if (Math.abs(zhi - zlo) < SIDEWALK_STEP_M / 2) continue;
      // a leap at a corner of the walk sits on the corner itself: the ramp turns there (taking the step out a hair to one
      // side left a spike on the corner)
      const corner = s.findIndex(v => v >= lo - 0.02 && v <= hi + 0.02);
      const at = corner > 0 && corner < s.length - 1 ? s[corner]! : (lo + hi) / 2;
      // right at the leap a point keeps whichever side's level the street gives the walk there
      const [l0, h0, zl, zh] = [lo, hi, zlo, zhi];
      const after = (along: number) => {
        const [x, y] = pointAt(along), z = levelAt(x, y);
        return z == null ? along > at : Math.abs(z - (zh + grade * (along - h0) / STEP)) < Math.abs(z - (zl + grade * (along - l0) / STEP));
      };
      const reach = w.half + SIDEWALK_RAMP_FADE_M + length / 2;
      const [cx, cy] = pointAt(at);
      ramps.push({ path, s, half: w.half, at, jump, length, box: [cx - reach, cx + reach, cy - reach, cy + reach], after });
    }
  }
  if (!ramps.length) return () => 0;
  return (x, y) => {
    let fix = 0;
    for (const r of ramps) {
      if (x < r.box[0] || x > r.box[1] || y < r.box[2] || y > r.box[3]) continue;
      // the walk's station nearest the point, and how far across from its centreline
      let best = Infinity, along = 0;
      // over the whole walk: a loop that passes close to itself must not read the ramp from its other stretch
      for (let i = 1; i < r.path.length; i++) {
        const a = r.path[i - 1]!, b = r.path[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)), d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
        if (d < best) { best = d; along = r.s[i - 1]! + t * Math.sqrt(l2); }
      }
      if (best > r.half + SIDEWALK_RAMP_FADE_M) continue;
      const u = along - r.at;
      if (Math.abs(u) >= r.length / 2) continue;
      // the step is taken out and the same rise spread over the ramp: half the jump down to one side, half up the other
      const past = Math.abs(u) < 0.01 ? r.after(along) : u > 0;
      const correction = r.jump * ((u + r.length / 2) / r.length - (past ? 1 : 0));
      const fade = best <= r.half ? 1 : 1 - (best - r.half) / SIDEWALK_RAMP_FADE_M;
      fix += correction * fade;
    }
    return fix;
  };
}

/**
 * Streets designed the way they are built, and the site graded to them (owner, 11-30). The profile along each centreline
 * holds the code limits (render3d/streetDesign STREET_STANDARDS); inside the pavement the crown is swept across it; behind
 * the curb the walk and strip slope to it; each building pad is set from the street at its frontage; every other point
 * of ground is the existing grade, held within the tie-in slope of what was built beside it.
 */
export function gradeDesigned(
  survey: Terrain, buildings: Array<{ id: string; ring: Array<[number, number]>; apronM?: number }>,
  streets: Array<Array<[number, number]>>, others: Array<Array<[number, number]>>, lines: Array<{ id: string; line: Array<[number, number]>; privateLane?: boolean }>,
  std = STREET_STANDARDS, engine?: EngineGrading, drives: Array<Array<[number, number]>> = [], limits?: GradingLimits, balanceM: number | ((x: number, y: number) => number) = 0,
  /** each street's holes, by index: the island inside a loop is graded as ground behind its curb, not as pavement */
  streetHoles: Array<Array<Array<[number, number]>>> = [],
  /** the public sidewalks (centreline and half width): their level runs on without a step through the street's corners */
  walks: Array<{ id?: string | undefined; path: Array<[number, number]>; half: number }> = [],
): Grade {
  const el = (v: number) => Math.round((survey.zeroFt + v / FT) * 10) / 10;
  const tenth = (v: number) => Math.round((v / FT) * 10) / 10;
  const profiles = designStreets(survey, lines, std);
  const nearestStation = ((near) => (_p: StreetProfile[], x: number, y: number) => near(x, y))(stationIndex(profiles));
  const sbox = streets.map(r => [Math.min(...r.map(q => q[0])), Math.max(...r.map(q => q[0])), Math.min(...r.map(q => q[1])), Math.max(...r.map(q => q[1]))] as const);
  const edgeDist = (x: number, y: number, r: Array<[number, number]>) => ringEdgeDistance(x, y, r);
  // A hole's edges are indexed however few: the island of a loop is read some 20,000 times for the 3D ground. (Its
  // distance is exact within RING_DISTANCE_EXACT_M, as the street's own; farther, the street's edge distance is only
  // ever "far".)
  const holeDist = (x: number, y: number, r: Array<[number, number]>) => { const ix = ringIndex(r, 4); return ix ? indexedEdgeDistance(x, y, r, ix) : nearestEdge(x, y, r); };
  /** inside the pavement: the crowned section; d to its edge from inside (negative) or outside (positive) */
  const holeBoxes = streetHoles.map(hs => hs.map(h => [Math.min(...h.map(q => q[0])), Math.max(...h.map(q => q[0])), Math.min(...h.map(q => q[1])), Math.max(...h.map(q => q[1]))] as const));
  const streetReach = std.verge.widthM + STREET_TIE_IN_REACH_FACTOR * std.tieInReachM;
  /** one street's part of street(x, y): its edge distance (holes included); edgeIn says whether the point is on its pavement */
  let edgeIn = false;
  const streetEdge = (i: number, x: number, y: number, mayBeIn: boolean): number => {
    const r = streets[i]!, holes = streetHoles[i] ?? [], hb = holeBoxes[i] ?? [];
    let edge = edgeDist(x, y, r), inHole = false;
    // a hole whose box is farther than the nearest edge found holds no nearer edge, and a point outside it is not in it
    for (let k = 0; k < holes.length; k++) {
      // (squared, and measured a hair beyond: a hole a hair farther than the edge found is measured, as before)
      const bb = hb[k]!, ex = Math.max(bb[0] - x, 0, x - bb[1]), ey = Math.max(bb[2] - y, 0, y - bb[3]);
      if (ex * ex + ey * ey < edge * edge * (1 + 1e-9)) edge = Math.min(edge, holeDist(x, y, holes[k]!));
      if (mayBeIn && !inHole && ex === 0 && ey === 0 && within(x, y, holes[k]!)) inHole = true;
    }
    edgeIn = mayBeIn && !inHole && within(x, y, r);
    return edgeIn ? -edge : edge;
  };
  const farI: number[] = [], farD: number[] = [];
  // (the last point asked, and its answer: off the property the surface asks first whether a point is in the street's
  // section, and the plan then asks the same point again)
  let lastX = NaN, lastY = NaN, lastIn = false, lastOut = Infinity;
  const street = (x: number, y: number): { inside: boolean; dOut: number } => {
    if (x === lastX && y === lastY) return { inside: lastIn, dOut: lastOut };
    const st = streetAt(x, y);
    lastX = x; lastY = y; lastIn = st.inside; lastOut = st.dOut;
    return st;
  };
  const streetAt = (x: number, y: number): { inside: boolean; dOut: number } => {
    let dOut = Infinity, inside = false;
    // the streets whose box holds the point first; then the others nearest box first, each only while its box is nearer
    // than the nearest edge found (its edges are no nearer than its box; within RING_DISTANCE_EXACT_M every distance is
    // exact, and beyond it at least that), so dOut is the minimum over every street in reach, as it was
    farI.length = 0; farD.length = 0;
    for (let i = 0; i < streets.length; i++) {
      const b = sbox[i]!;
      if (x < b[0] - streetReach || x > b[1] + streetReach || y < b[2] - streetReach || y > b[3] + streetReach) continue;
      if (x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3]) {
        const e = streetEdge(i, x, y, true);
        if (edgeIn) inside = true;
        dOut = Math.min(dOut, e);
      } else {
        const bd = Math.hypot(Math.max(b[0] - x, 0, x - b[1]), Math.max(b[2] - y, 0, y - b[3]));
        let k = farI.length;
        farI.push(i); farD.push(bd);
        while (k > 0 && farD[k - 1]! > bd) { farI[k] = farI[k - 1]!; farD[k] = farD[k - 1]!; k--; }
        farI[k] = i; farD[k] = bd;
      }
    }
    for (let k = 0; k < farI.length; k++) {
      if (farD[k]! >= dOut && dOut <= RING_DISTANCE_EXACT_M) break;
      dOut = Math.min(dOut, streetEdge(farI[k]!, x, y, false));
    }
    return { inside, dOut };
  };
  // pads: from the street at the frontage (12 in + 2% of the distance), not filled more than 3 ft up to it, and no
  // higher than the steepest driveway allows
  const under = buildings.map(b => {
    const xs = b.ring.map(q => q[0]), ys = b.ring.map(q => q[1]);
    const hs: number[] = [];
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 2) if (within(x, y, b.ring)) hs.push(survey.heightAt(x, y));
    if (!hs.length) hs.push(survey.heightAt(xs.reduce((a, v) => a + v, 0) / xs.length, ys.reduce((a, v) => a + v, 0) / ys.length));
    return { low: Math.min(...hs), high: Math.max(...hs), mean: hs.reduce((a, v) => a + v, 0) / hs.length };
  });
  const level = buildings.map((b, i) => {
    // the street opposite the house (its frontage), and how far the house stands from it
    const cx = b.ring.reduce((t, q) => t + q[0], 0) / b.ring.length, cy = b.ring.reduce((t, q) => t + q[1], 0) / b.ring.length;
    const at = nearestStation(profiles, cx, cy);
    const g = under[i]!.mean;
    if (!at) return g;
    const d = Math.min(...b.ring.map(v => nearestStation(profiles, v[0], v[1])?.d ?? Infinity));
    if (d > std.tieInReachM * 2) return g;
    const front = { z: at.z, d };
    const rule = front.z + std.padRiseM + std.padRisePct * front.d;
    // the driveway runs from the back of the sidewalk to the house, not from the centreline: the steepest pad it serves
    // at 12% is measured over that run (it was measured from the centreline, about twice the drive)
    const edge = Math.min(...b.ring.map(v => street(v[0], v[1]).dOut).filter(Number.isFinite));
    const run = Math.max(1, (Number.isFinite(edge) ? edge : front.d) - std.verge.widthM);
    const vergeTop = front.z + std.curbM + std.verge.slope * std.verge.widthM;
    const top = vergeTop + std.driveMaxGrade * run, bottom = vergeTop - std.driveMaxGrade * run;
    const own = Math.max(bottom, g >= rule ? Math.min(g, top) : rule - g <= std.padFillMaxM ? rule : g);
    // the engine graded the lots itself (its pads, drives at 12% or less, walls where tie-ins do not meet): its pad
    // stands where it gave one, as long as the driveway from the street built here stays within the 12% limit. The engine
    // set it from its own street, which can be far steeper than the profile drawn here (2601 Osage, an override plan:
    // streets at 31.6% in the engine, 10% here, driveways at up to 32% to the engine's pads)
    const eng = enginePad(survey, b.id, Number.NaN, engine);
    return Number.isFinite(eng) && eng <= top + 0.05 && eng >= bottom - 0.05 ? eng : own;
  });
  // a house with no street in reach keeps the engine's pad where it gave one
  buildings.forEach((b, i) => { if (!nearestStation(profiles, ...centroidOf(b.ring))) level[i] = enginePad(survey, b.id, level[i]!, engine); });
  const pads = new Map<string, number>();
  buildings.forEach((b, i) => pads.set(b.id, level[i]!));
  const bboxes = buildings.map(b => [Math.min(...b.ring.map(q => q[0])), Math.max(...b.ring.map(q => q[0])), Math.min(...b.ring.map(q => q[1])), Math.max(...b.ring.map(q => q[1]))] as const);
  const run = std.tieInRun, reach = std.tieInReachM;
  // the graded window, the rough-graded ground in it, and the parking lots and drives each on one even surface
  const allWork = [...streets, ...others, ...buildings.map(b => b.ring)].flat();
  const winPad = std.verge.widthM + STREET_TIE_IN_REACH_FACTOR * reach + 4;
  const [ax0, ax1] = extent(allWork.map(q => q[0])), [ay0, ay1] = extent(allWork.map(q => q[1]));
  const wx0 = allWork.length ? ax0 - winPad : 0, wx1 = allWork.length ? ax1 + winPad : 0;
  const wy0 = allWork.length ? ay0 - winPad : 0, wy1 = allWork.length ? ay1 + winPad : 0;
  const ground = allWork.length ? roughGraded(survey, wx0, wx1, wy0, wy1, ROUGH_GRADE_RADIUS_M, limits, balanceM) : (x: number, y: number) => survey.heightAt(x, y);
  const lots = pavedPlanes(ground, others);
  const onApron = apronAt(buildings, bboxes);
  // Each driveway is one ramp, from the back of the sidewalk at its street end to its house's pad (owner, 12-07: "You
  // wouldn't build streets/driveways/sidewalks like this. You would grade them out"): it used to be a plane fitted to the
  // ground under it, which stood above or below the sidewalk where it crossed it.
  const verge = (ns: { z: number } | null, dOut: number) => ns ? ns.z + std.curbM + std.verge.slope * Math.max(0, Math.min(dOut, std.verge.widthM)) : null;
  const walkDatum = (x: number, y: number) => {
    const st = street(x, y);
    return verge(nearestStation(profiles, x, y), st.dOut) ?? ground(x, y);
  };
  const finishedWalks = walks.flatMap((w, i) => {
    const deck = sectionWalk(w.id ?? `public-${i}`, 'public', fitSidewalk(w.path, walkDatum), w.half * 2, walkDatum);
    return deck ? [deck] : [];
  });
  const ramps = drives.map(r => {
    const cx = r.reduce((t, q) => t + q[0], 0) / r.length, cy = r.reduce((t, q) => t + q[1], 0) / r.length;
    let bi = -1, bd = Infinity;
    buildings.forEach((b, i) => { const d = awayFrom(cx, cy, b.ring); if (d < bd) { bd = d; bi = i; } });
    const box = [Math.min(...r.map(q => q[0])), Math.max(...r.map(q => q[0])), Math.min(...r.map(q => q[1])), Math.max(...r.map(q => q[1]))] as const;
    if (bi < 0 || bd > reach) return { ring: r, box, z: null as ((x: number, y: number) => number) | null };
    const hb = buildings[bi]!, hx = hb.ring.reduce((t, q) => t + q[0], 0) / hb.ring.length, hy = hb.ring.reduce((t, q) => t + q[1], 0) / hb.ring.length;
    let ux = hx - cx, uy = hy - cy; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const s = r.map(q => (q[0] - cx) * ux + (q[1] - cy) * uy), s0 = Math.min(...s), s1 = Math.max(...s);
    // the street end: the verge's back edge there, else the ground
    const fx = cx + ux * s0, fy = cy + uy * s0, st = street(fx, fy);
    const ns = Number.isFinite(st.dOut) ? nearestStation(profiles, fx, fy) : null;
    let zB = level[bi]!;
    // The vehicle transition begins behind the through sidewalk. Read the
    // finished back edge, not a second datum from the road centerline.
    const sStart = Math.min(s1 - 0.5, s0 + (ns && Number.isFinite(st.dOut) ? Math.max(0, std.verge.widthM - Math.max(0, st.dOut)) : 0));
    const startX=cx+ux*sStart, startY=cy+uy*sStart;
    const streetEnd = (ns && st.dOut <= std.verge.widthM + 1 ? verge(ns, std.verge.widthM) : null) ?? ground(fx, fy);
    const zA=walkGround(finishedWalks,startX,startY,streetEnd,true);
    const len = Math.max(0.5, s1 - sStart);
    // the pad is held within the driveway limit of the drive's own street end. A house on the public street (no street
    // drawn at its drive's end) took its pad from the ground under it, its drive climbing from the property line at up
    // to 29% (4701 Bowfield, the lots on Bowfield Dr); a house on a loop's island took it from the street nearest its
    // middle, another leg of the loop, its drive climbing at up to 49% from the leg it meets
    {
      const lim = std.driveMaxGrade * len, held = Math.max(zA - lim, Math.min(zA + lim, zB));
      if (held !== zB) { level[bi] = held; pads.set(hb.id, held); zB = held; }
    }
    return { ring: r, box, z: (x: number, y: number) => zA + (zB - zA) * Math.max(0, Math.min(1, ((x - cx) * ux + (y - cy) * uy - sStart) / len)) };
  });
  // Inside a driveway, between the pavement edge and the walk's near edge (the back of the planting strip), the level
  // the apron ramps along: the gutter at the pavement edge to the walk's own top at its edge. With no walk between the
  // point and the back of the verge the apron runs the verge's width, to where the driveway's ramp starts. Null outside a
  // driveway, and behind a walk.
  const driveApron = (x: number, y: number, gutter: number, dOut: number): number | null => {
    if (dOut < 0 || !ramps.some(d => x >= d.box[0] && x <= d.box[1] && y >= d.box[2] && y <= d.box[3] && within(x, y, d.ring))) return null;
    let back = std.verge.widthM, top = gutter + std.curbM + std.verge.slope * std.verge.widthM;
    for (const w of finishedWalks) {
      const q = w.near(x, y);
      if (!q) continue;
      const gap = q.distanceM - w.widthM / 2;
      if (gap <= 0) continue;
      // behind a walk the driveway is already past the curb: the verge and the walk's tie-in hold there, as before
      if (street(q.at[0], q.at[1]).dOut <= dOut) return null;
      // a walk ahead of the point (farther from the street) inside the verge: the apron ends at its near edge
      if (dOut + gap <= back) { back = dOut + gap; top = q.z; }
    }
    return gutter + (top - gutter) * Math.min(1, dOut / Math.max(back, 1e-6));
  };
  // What can hold or take a point, by 8 m square of the graded window: the houses, drives and paved lots within the tie-in
  // reach of the square, and the walks within 3 m of it, each list in the order the full scans take them. The plan is
  // read about 230,000 times for the 3D ground; each read scanned every house, drive, lot and walk (4701 Bowfield Dr). A
  // point outside the window scans them all, as before.
  const CELL = 8, cx0 = wx0, cy0 = wy0, cnx = Math.max(1, Math.ceil((wx1 - wx0) / CELL)), cny = Math.max(1, Math.ceil((wy1 - wy0) / CELL));
  const gridded = allWork.length > 0 && cnx * cny <= 1_000_000;
  const near = <T,>(items: T[], box: (t: T) => readonly [number, number, number, number] | null, pad: number): T[][] => {
    const cells: T[][] = gridded ? Array.from({ length: cnx * cny }, () => []) : [];
    if (!gridded) return cells;
    for (const t of items) {
      const bb = box(t);
      if (!bb) continue;
      const i0 = Math.max(0, Math.floor((bb[0] - pad - cx0) / CELL)), i1 = Math.min(cnx - 1, Math.floor((bb[1] + pad - cx0) / CELL));
      const j0 = Math.max(0, Math.floor((bb[2] - pad - cy0) / CELL)), j1 = Math.min(cny - 1, Math.floor((bb[3] + pad - cy0) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * cnx + i]!.push(t);
    }
    return cells;
  };
  const cellAt = (x: number, y: number): number => {
    if (!gridded || !(x >= cx0 && y >= cy0)) return -1;
    const i = Math.floor((x - cx0) / CELL), j = Math.floor((y - cy0) / CELL);
    return i < cnx && j < cny ? j * cnx + i : -1;
  };
  const allHouses = buildings.map((_, i) => i), allRamps = ramps.filter(r => r.z);
  const allLots = lots.flatMap(g => g.rings.map((ring, i) => ({ ring, box: g.boxes[i]!, z: g.z })));
  const housesNear = near(allHouses, i => bboxes[i]!, reach + 0.01), rampsNear = near(allRamps, r => r.box, reach + 0.01), lotsNear = near(allLots, l => l.box, reach + 0.01);
  const walksNear = near(finishedWalks, w => [w.bounds[0], w.bounds[1], w.bounds[2], w.bounds[3]] as const, 3.01);
  const designed = (x: number, y: number): number => {
    const st = street(x, y);
    // the street's level is read only where its section or its 3:1 tie-in reaches (beyond, the station is never used); it is
    // looked up only where it is used
    const stationNear = Number.isFinite(st.dOut) && (st.inside || st.dOut <= std.verge.widthM + STREET_TIE_IN_REACH_FACTOR * std.tieInReachM);
    // (the station is looked up once, where it is first used: `ns` undefined until then)
    let ns: { z: number; d: number } | null | undefined;
    if (st.inside && (ns = stationNear ? nearestStation(profiles, x, y) : null)) {
      const toEdge = -st.dOut, half = toEdge + ns!.d;
      return ns!.z + std.crownM * Math.max(0, Math.min(1, half > 0 ? toEdge / half : 0));
    }
    const c = cellAt(x, y);
    const houses = c >= 0 ? housesNear[c]! : allHouses, near2 = c >= 0 ? rampsNear[c]! : allRamps, paved2 = c >= 0 ? lotsNear[c]! : allLots;
    const walksHere = c >= 0 ? walksNear[c]! : finishedWalks;
    for (let k = 0; k < houses.length; k++) {
      const i = houses[k]!, b = bboxes[i]!;
      if (x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && within(x, y, buildings[i]!.ring)) return level[i]!;
    }
    // the sidewalk holds its grade through every driveway that crosses it; a public sidewalk ramps through a corner
    // where the street's level jumps from one leg to the other
    const through = finishedWalks.length ? walkGround(walksHere, x, y, NaN, false) : NaN;
    if (Number.isFinite(through)) return through;
    if (st.dOut <= std.verge.widthM && (ns !== undefined ? ns : (ns = stationNear ? nearestStation(profiles, x, y) : null))) {
      // the curb is dropped at a driveway: from the gutter the apron ramps across the planting strip up to the walk. The
      // plan carried the 6 in curb and the strip through every driveway, a 6 1/2 in step at each driveway mouth that the
      // 3D hid by lifting the drive (owner, 12-10: "If the grading plan doesn't align with somethign, we need to fix it")
      const apron = driveApron(x, y, ns!.z, st.dOut);
      if (apron != null) return apron;
      return walkGround(walksHere, x, y, verge(ns!, st.dOut)!, true, finishedWalks.length > 0);
    }
    for (let k = 0; k < near2.length; k++) {
      const d = near2[k]!, b = d.box;
      if (x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && within(x, y, d.ring)) return d.z!(x, y);
    }
    for (let k = 0; k < paved2.length; k++) {
      const l = paved2[k]!, b = l.box;
      if (x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && within(x, y, l.ring)) return l.z(x, y);
    }
    const apron = onApron(x, y);
    if (apron != null) return level[apron]!;
    // each finished surface within reach holds the ground to its tie-in; the nearest one is remembered for a conflict
    const e = ground(x, y);
    let lo = -Infinity, hi = Infinity, nearD = Infinity, nearLo = e, nearHi = e;
    // (the point is in none of the houses, drives and lots listed here: each was asked above. So each is as far as its
    // nearest edge, and one whose box is farther than the reach is out of it. One whose box is farther than the nearest
    // surface found, and whose tie-in at its box's distance already takes in the range [lo, hi] found, is not measured:
    // nearer it would be no nearest, and farther its range is only wider, so lo and hi stay as they are.)
    for (let k = 0; k < paved2.length; k++) {
      const l = paved2[k]!, b = l.box;
      if (x < b[0] - reach || x > b[1] + reach || y < b[2] - reach || y > b[3] + reach || boxBeyond(x, y, b, reach)) continue;
      if (hi - lo < Infinity) { const m = boxAtLeast(x, y, b); if (m > nearD + 1e-9) { const z = l.z(x, y); if (z - m / run <= lo - 1e-9 && z + m / run >= hi + 1e-9) continue; } }
      const d = nearestEdge(x, y, l.ring);
      if (d <= reach) { const z = l.z(x, y), zl = z - d / run, zh = z + d / run; lo = Math.max(lo, zl); hi = Math.min(hi, zh); if (d < nearD) { nearD = d; nearLo = zl; nearHi = zh; } }
    }
    for (let k = 0; k < near2.length; k++) {
      const r = near2[k]!, b = r.box;
      if (x < b[0] - reach || x > b[1] + reach || y < b[2] - reach || y > b[3] + reach || boxBeyond(x, y, b, reach)) continue;
      if (hi - lo < Infinity) { const m = boxAtLeast(x, y, b); if (m > nearD + 1e-9) { const z = r.z!(x, y); if (z - m / run <= lo - 1e-9 && z + m / run >= hi + 1e-9) continue; } }
      const d = nearestEdge(x, y, r.ring);
      if (d <= reach) { const z = r.z!(x, y), zl = z - d / run, zh = z + d / run; lo = Math.max(lo, zl); hi = Math.min(hi, zh); if (d < nearD) { nearD = d; nearLo = zl; nearHi = zh; } }
    }
    // a street's cut or fill slope runs out at 3:1 until it meets the ground, up to twice the lot tie-in reach (a 23-ft
    // street fill needs 69 ft; the 60-ft reach stopped it short in a strip far steeper than 3:1)
    if (st.dOut <= std.verge.widthM + STREET_TIE_IN_REACH_FACTOR * reach && (ns !== undefined ? ns : (ns = stationNear ? nearestStation(profiles, x, y) : null))) {
      const z = ns!.z + std.curbM + std.verge.slope * std.verge.widthM, d = st.dOut - std.verge.widthM, zl = z - d / run, zh = z + d / run;
      lo = Math.max(lo, zl); hi = Math.min(hi, zh); if (d < nearD) { nearD = d; nearLo = zl; nearHi = zh; }
    }
    for (let k = 0; k < houses.length; k++) {
      const i = houses[k]!, b = bboxes[i]!;
      if (x < b[0] - reach || x > b[1] + reach || y < b[2] - reach || y > b[3] + reach || boxBeyond(x, y, b, reach + (buildings[i]!.apronM ?? 0))) continue;
      // (a house's tie-in widens with distance only past its slope-away band)
      if (hi - lo < Infinity) {
        const m = boxAtLeast(x, y, b) - (buildings[i]!.apronM ?? 0);
        if (m > nearD + 1e-9 && m > SLOPE_AWAY_M + 1e-6) { const [ml, mh] = padTieIn(level[i]!, m, run); if (ml <= lo - 1e-9 && mh >= hi + 1e-9) continue; }
      }
      const d = Math.max(0, nearestEdge(x, y, buildings[i]!.ring) - (buildings[i]!.apronM ?? 0));
      if (d <= reach) { const [zl, zh] = padTieIn(level[i]!, d, run); lo = Math.max(lo, zl); hi = Math.min(hi, zh); if (d < nearD) { nearD = d; nearLo = zl; nearHi = zh; } }
    }
    // where two tie-ins cannot meet, a retaining wall stands between them: the ground follows the nearer finished surface
    // on its tie-in and steps at the wall (it used to take the middle, which ran a slope through both pads)
    if (lo > hi) return Math.min(nearHi, Math.max(nearLo, e));
    return walkGround(walksHere, x, y, Math.min(hi, Math.max(lo, e)), true, finishedWalks.length > 0);
  };
  // the cut and fill, read on a 4 m lattice over the work and its tie-in reach (the surface itself is exact at each point)
  const all = [...streets, ...others, ...buildings.map(b => b.ring)].flat();
  if (!all.length) return { terrain: survey, pads, padList: [], grading: null, profiles };
  const pad = std.verge.widthM + STREET_TIE_IN_REACH_FACTOR * reach + 4, step = 4;
  const [gxa, gxb] = extent(all.map(q => q[0])), [gya, gyb] = extent(all.map(q => q[1]));
  const gx0 = gxa - pad, gx1 = gxb + pad;
  const gy0 = gya - pad, gy1 = gyb + pad;
  const nx = Math.ceil((gx1 - gx0) / step) + 1, ny = Math.ceil((gy1 - gy0) / step) + 1;
  let cut = 0, fill = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = gx0 + i * step, y = gy0 + j * step, h = designed(x, y), e = survey.heightAt(x, y);
    cut = Math.max(cut, e - h); fill = Math.max(fill, h - e);
  }
  // exact at each point (a lattice would blend the curb into the gutter), remembered once asked. (The table starts at
  // about eight slots a square metre of the graded window, up to a million: the 3D ground of a street subdivision puts
  // some 400,000 points in it, and growing places every point again. At four, 4701 Bowfield Dr's grew fourfold while its
  // ground was drawn.)
  const memo = new CentimetreMemo(undefined, 1 << Math.max(18, Math.min(20, Math.ceil(Math.log2(Math.max(1, (gx1 - gx0) * (gy1 - gy0) * 8))))));
  // no grading off the property (owner, 12-08: "If you have to grade off the property, that means the site doesn't
  // balance"): beyond the line the ground is the survey, except the street section where it runs out to the public road; a
  // tie-in cut off at the line is a step there, and the step becomes a wall
  const siteRing = limits?.site && limits.site.length >= 3 ? limits.site : null;
  const shaped = (x: number, y: number): number => {
    if (x < gx0 || y < gy0 || x > gx1 || y > gy1) return survey.heightAt(x, y);
    // the street runs out to the public road with its curb, walk and planting strip: the whole section is built
    if (siteRing && !ringInside(x, y, siteRing)) { const st = street(x, y); if (!st.inside && st.dOut > std.verge.widthM + 0.05) return survey.heightAt(x, y); }
    return memo.get(x, y, designed);
  };
  const terrain: Terrain = { ...survey, heightAt: shaped, elevationFt: (x, y) => survey.zeroFt + shaped(x, y) / FT };
  const padList = buildings.map((bd, i) => ({
    building: bd.id, pad_elevation_ft: el(level[i]!), lowest_ground_ft: el(under[i]!.low), highest_ground_ft: el(under[i]!.high),
    deepest_cut_ft: tenth(Math.max(0, under[i]!.high - level[i]!)), deepest_fill_ft: tenth(Math.max(0, level[i]! - under[i]!.low)),
  }));
  const steepest = Math.max(0, ...profiles.map(p => p.maxGrade));
  const engineWalls = wallsOnGround(shaped, engine?.walls);
  // the finished ground's own steps get walls too, around every house and drive
  // (inside a street's pavement and in none of its holes: what street(x, y).inside answers, without the distances)
  const inStreet = (x: number, y: number): boolean => {
    for (let i = 0; i < streets.length; i++) {
      const b = sbox[i]!;
      if (x < b[0] || x > b[1] || y < b[2] || y > b[3] || !within(x, y, streets[i]!)) continue;
      const holes = streetHoles[i] ?? [], hb = holeBoxes[i] ?? [];
      let inHole = false;
      for (let k = 0; k < holes.length && !inHole; k++) { const bb = hb[k]!; if (x >= bb[0] && x <= bb[1] && y >= bb[2] && y <= bb[3] && within(x, y, holes[k]!)) inHole = true; }
      if (!inHole) return true;
    }
    return false;
  };
  const onWork = (x: number, y: number) => inStreet(x, y) || buildings.some((b, i) => { const bb = bboxes[i]!; return x >= bb[0] && x <= bb[1] && y >= bb[2] && y <= bb[3] && within(x, y, b.ring); })
    || ramps.some(r => r.z && x >= r.box[0] && x <= r.box[1] && y >= r.box[2] && y <= r.box[3] && within(x, y, r.ring))
    || lots.some(g => g.rings.some((r, i) => { const bb = g.boxes[i]!; return x >= bb[0] && x <= bb[1] && y >= bb[2] && y <= bb[3] && within(x, y, r); }));
  // around the streets too: a deep street fill or cut whose 3:1 slope cannot reach the ground within the tie-in reach stops
  // short of it, and that edge is a wall (2601 Osage: street fills to 23 ft)
  const around = [...bboxes, ...ramps.map(r => [r.box[0], r.box[1], r.box[2], r.box[3]] as const), ...sbox].map(b => [b[0] - reach - 2, b[1] + reach + 2, b[2] - reach - 2, b[3] + reach + 2] as const);
  const walls = [...engineWalls, ...stepWalls(shaped, around, onWork, run, engineWalls, (x, y) => survey.heightAt(x, y), siteRing)];
  return {
    terrain, pads, padRings: new Map(buildings.map(bd => [bd.id, bd.ring])), padAprons: new Map(buildings.map(bd => [bd.id, bd.apronM ?? 0])), padList, profiles, ...(finishedWalks.length ? { finishedWalks } : {}), ...(walls.length ? { walls } : {}),
    grading: {
      rule: `Concept grading plan, not a construction drawing: each street is profiled along its centreline, no steeper than ${Math.round(std.maxGrade * 100)}%, with vertical curves of K ${std.kCrestFt} at crests and ${std.kSagFt} at sags (AASHTO, 30 mph); a ${Math.round(std.crownM / 0.0254)} in crown, a ${Math.round(std.curbM / 0.0254)} in curb and the walk at ${Math.round(std.verge.slope * 100)}% behind it; pads set ${Math.round(std.padRiseM / 0.0254)} in plus ${Math.round(std.padRisePct * 100)}% above the street at the frontage; the ground tied back at ${std.tieInRun}:1.`,
      existing_slope_pct: 0,
      graded_slope_pct: Math.round(steepest * 1000) / 10,
      deepest_cut_ft: tenth(cut), deepest_fill_ft: tenth(fill),
      streets: profiles.map(p => ({ id: p.id, max_grade_pct: Math.round(p.maxGrade * 1000) / 10, min_k: p.minK == null ? null : Math.round(p.minK), flatter_than_min_ft: Math.round(p.flatM / FT) })),
    },
  };
}

/**
 * The finished ground at each point the grading has been asked for, to the centimetre: the key is the point's x and y
 * rounded to 1 cm, as it always was, and the table stops taking new points at `limit`. Open addressing on the two whole
 * centimetres (the Map it replaces hashed a key too large for a small integer, a heap number per read).
 */
export class CentimetreMemo {
  // slot h: the point's key at t[2h] (its two whole centimetres, x * 2^26 + y, plus KEY_BIAS: 0 for a free slot) and its
  // reading at t[2h + 1]: one array, the key beside its reading, so a read finds both in one line of memory. (Three
  // arrays, then two, cost a miss each a read: 1 in 8 of the 3D ground's time at 4701 Bowfield Dr went to finding slots.)
  // (A free slot is 0, as a new array is: the table is not filled before use. Filled with NaN, it was written through
  // once when made and again each time it grew, 32 MB at 4701 Bowfield Dr while its ground was drawn.)
  private t: Float64Array;
  private mask: number; size = 0;
  constructor(private readonly limit = 3_000_000, capacity = 1 << 18) {
    this.t = new Float64Array(capacity * 2);
    this.mask = capacity - 1;
  }
  /** The value remembered for the point's centimetre, else `f(x, y)`, remembered while there is room. */
  get(x: number, y: number, f: (x: number, y: number) => number): number {
    const a = Math.round(x * 100), b = Math.round(y * 100);
    // (a point beyond 335 km of whole centimetres, or not a number, is worked out each time)
    if (!(a >= -KEY_MAX && a < KEY_MAX && b >= -KEY_MAX && b < KEY_MAX)) return f(x, y);
    const key = a * KEY_SPAN + b + KEY_BIAS, t = this.t;
    let h = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77)) & this.mask;
    for (let k = t[2 * h]!; k !== 0; k = t[2 * h]!) {
      if (k === key) return t[2 * h + 1]!;
      h = (h + 1) & this.mask;
    }
    const size = this.size, z = f(x, y);
    if (this.size < this.limit) {
      // (f may read this table itself and put points in it, the slot found free among them, or this very point: where it
      // did (the table holds more than before f), the slot is looked for again, and a point f put is given this reading,
      // as the Map's set gave it. Where it did not, the slot found free is free still.)
      if (this.size !== size) {
        h = this.find(a, b, key);
        if (this.t[2 * h] === key) { this.t[2 * h + 1] = z; return z; }
      }
      // (grown fourfold at half full: the ground of a street subdivision puts some 400,000 points in it, and each growth
      // places every point again)
      if ((this.size + 1) * 2 > this.mask + 1) { this.grow(); h = this.find(a, b, key); }
      this.t[2 * h] = key; this.t[2 * h + 1] = z; this.size++;
    }
    return z;
  }
  /** the point's slot, or the free slot it would take */
  private find(a: number, b: number, key: number): number {
    const t = this.t;
    let h = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77)) & this.mask;
    for (let k = t[2 * h]!; k !== 0 && k !== key; k = t[2 * h]!) h = (h + 1) & this.mask;
    return h;
  }
  private grow(): void {
    const old = this.t, n = (this.mask + 1) * 4;
    this.t = new Float64Array(n * 2); this.mask = n - 1;
    for (let i = 0; i < old.length; i += 2) {
      const key = old[i]!;
      if (key === 0) continue;
      const a = Math.round((key - KEY_BIAS) / KEY_SPAN), h = this.find(a, key - KEY_BIAS - a * KEY_SPAN, key);
      this.t[2 * h] = key; this.t[2 * h + 1] = old[i + 1]!;
    }
  }
}
/** CentimetreMemo's keys: x and y each a whole number of centimetres in [-KEY_MAX, KEY_MAX), x * KEY_SPAN + y, exact in a
 *  double (under 2^52) */
const KEY_MAX = 1 << 25, KEY_SPAN = 1 << 26;
/** added to every key kept, so a kept key is at least 1 (and under 2^53, exact) and 0 marks a free slot */
const KEY_BIAS = KEY_MAX * KEY_SPAN + KEY_MAX + 1;

/** Whether a point lies inside a ring. */
export function within(x: number, y: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  const edges = crossingEdges(ring, y);
  if (edges) {
    for (const i of edges) {
      const a = ring[i]!, b = ring[i === 0 ? ring.length - 1 : i - 1]!;
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** How far a point is outside a ring, metres; 0 inside it. */
export function awayFrom(x: number, y: number, ring: Array<[number, number]>): number {
  if (within(x, y, ring)) return 0;
  return nearestEdge(x, y, ring);
}

/**
 * What a developer does with the ground on a site without designed street
 * centrelines (apartment drive aisles and parking), assumed for a picture and
 * not a grading plan: the paved area stands on one even surface fitted to the
 * existing ground, no steeper than GRADE_MAX; each building's pad is level on
 * the existing ground under it; and between them the ground ties in at
 * TIE_IN_RUN:1. Where that slope will not fit — a steep paved-to-adjacent drop
 * that the old even-surface pass eased into a continuous ≤4% grass incline —
 * the nearer finished surface wins, so the picture shows a retaining wall /
 * grade break instead of inventing a lawn ramp.
 */
export function gradeSite(survey: Terrain, buildings: Array<{ id: string; ring: Array<[number, number]>; apronM?: number }>, paved: Array<Array<[number, number]>>, structures: string[][] = [], engine?: EngineGrading, limits?: GradingLimits, balanceM: number | ((x: number, y: number) => number) = 0, publicFrontage?: { roads: Parameters<typeof tiePublicFrontage>[1]; aprons: Parameters<typeof tiePublicFrontage>[2]; driveRings?: Array<Array<[number, number]>> }, entrySite?: EntrySite,
  parcelLine?: { aprons: ParcelLineApron[]; limitAt?: (x: number, y: number) => number },
  entryWalkBudgetMs: number = ENTRY_WALK_BUDGET_MS,
  entryWalkMaxPops?: number): Grade {
  const el = (v: number) => Math.round((survey.zeroFt + v / FT) * 10) / 10;
  const tenth = (v: number) => Math.round((v / FT) * 10) / 10;
  const under = buildings.map(b => {
    const xs = b.ring.map(q => q[0]), ys = b.ring.map(q => q[1]);
    const hs: number[] = [];
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 2) if (within(x, y, b.ring)) hs.push(survey.heightAt(x, y));
    if (!hs.length) hs.push(survey.heightAt(xs.reduce((a, v) => a + v, 0) / xs.length, ys.reduce((a, v) => a + v, 0) / ys.length));
    return { low: Math.min(...hs), high: Math.max(...hs), mean: hs.reduce((a, v) => a + v, 0) / hs.length };
  });
  const pads = new Map<string, number>();
  const pavedRings = paved.filter(r => r.length >= 3);
  const buildingRings = buildings.map(b => b.ring).filter(r => r.length >= 3);
  const work = [...pavedRings, ...buildingRings];
  if (!work.length) return { terrain: survey, pads, padList: [], grading: null };

  // Fit the ≤4% plane to the paved area alone. Buildings are not pulled onto it:
  // their pads follow the ground under them, and a wall stands where the two
  // cannot meet at TIE_IN_RUN:1.
  let a = 0, b = 0, mx = 0, my = 0, mz = 0, natural = 0;
  let plane = (_x: number, _y: number) => 0;
  let hasPlane = false;
  if (pavedRings.length) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const r of pavedRings) for (const q of r) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    const pts: Array<[number, number, number]> = [];
    for (let x = x0; x <= x1; x += 2) for (let y = y0; y <= y1; y += 2) if (pavedRings.some(r => within(x, y, r))) pts.push([x, y, survey.heightAt(x, y)]);
    if (pts.length >= 3) {
      const n = pts.length;
      mx = pts.reduce((s, q) => s + q[0], 0) / n; my = pts.reduce((s, q) => s + q[1], 0) / n; mz = pts.reduce((s, q) => s + q[2], 0) / n;
      let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
      for (const q of pts) { const dx = q[0] - mx, dy = q[1] - my, dz = q[2] - mz; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; sxz += dx * dz; syz += dy * dz; }
      const det = sxx * syy - sxy * sxy;
      a = Math.abs(det) > 1e-6 ? (sxz * syy - syz * sxy) / det : 0;
      b = Math.abs(det) > 1e-6 ? (syz * sxx - sxz * sxy) / det : 0;
      natural = Math.hypot(a, b);
      if (natural > GRADE_MAX) { a *= GRADE_MAX / natural; b *= GRADE_MAX / natural; }
      plane = (x, y) => mz + a * (x - mx) + b * (y - my);
      hasPlane = true;
    }
  }
  // the engine's court when the plan carries it (the floors, entrances and pro forma were all worked out on it)
  const court = hasPlane ? engineCourtPlane(survey, engine?.courtPlane) : null;
  if (court) plane = court;
  if (court && engine?.terraces?.length) plane = terracedPlane(survey, plane, engine.terraces);

  let frontage: FrontageGrade | undefined;
  if (publicFrontage && hasPlane) {
    const tied = tiePublicFrontage(survey, publicFrontage.roads, publicFrontage.aprons, plane, STREET_STANDARDS.driveMaxGrade, (x,y) =>
      (!limits?.site || within(x,y,limits.site)) &&
      !limits?.keepOut?.some(ring => within(x,y,ring)) &&
      !!publicFrontage.driveRings?.some(ring => within(x,y,ring)));
    frontage = tied.frontage;
    plane = tied.plane;
  }
  // a drive that leaves across the parcel line with no mapped street to tie to climbs from the street to the court behind
  // the sidewalk strip, the drive and aisles within the drive limit and the stalls within the court's own (parcelLineTie):
  // before this the court stood on its plane to the line, 4 ft 3 in over the street at 468 Ponder Pl with nothing drawn.
  // A step at the mouth no more than a curb's face is left as it is, and a drive that cannot climb within the limit
  // inside the tie-in reach is reported, not walled across (a concept drive tie, when the plan carries one, designs that
  // approach itself)
  const conceptControl = hasPlane && !frontage && !engine?.courtPlane && !!engine?.conceptDriveTie;
  const loose = hasPlane && !conceptControl ? (parcelLine?.aprons ?? []).filter(a => !frontage?.drives.some(d => d.id === a.id)) : [];
  const lineTie = loose.length ? tieAtParcelLine((x, y) => survey.heightAt(x, y), loose, plane, STREET_STANDARDS.driveMaxGrade,
    (x, y) => !limits?.site || within(x, y, limits.site), entrySite?.frontage ?? [],
    parcelLine?.limitAt ? { limitAt: parcelLine.limitAt } : {}) : null;
  const untied = plane;
  if (lineTie) plane = lineTie.plane;

  const control = hasPlane && !frontage && !engine?.courtPlane ? engine?.conceptDriveTie : undefined;
  const conceptDrive = control ? fitConceptDriveTie(control,survey.heightAt,plane,STREET_STANDARDS.driveMaxGrade) : null;
  if(conceptDrive) plane=conceptDrive.court;
  const driveAt = (x:number,y:number) => control && conceptDrive && awayFrom(x,y,control.ring)<.065 ? conceptDrive.height(x,y) : null;

  // Pads follow the existing ground under each footprint (mean), not the paved
  // plane. One structure stays on one floor.
  const level = buildings.map((_, i) => under[i]!.mean);
  for (const ids of structures) {
    const list = buildings.map((bd, i) => (ids.includes(bd.id) ? i : -1)).filter(i => i >= 0);
    if (list.length < 2) continue;
    const shared = list.reduce((s, i) => s + under[i]!.mean, 0) / list.length;
    for (const i of list) level[i] = shared;
  }
  // A building whose walk meets the paving enters from it (owner, 12-09, 5525 Mt View Rd: "the door exits into a drive
  // aisle, but the door is 3 ft. below grade"): its floor is set from the paving where the two meet, ENTRY_RISE_FT above
  // it, so the walk runs level from the door to the curb and the step to the ground falls behind the building, not in
  // front of the door. A structure's bars share the highest such floor.
  const entryFloor: Array<number | null> = [];
  if (hasPlane) {
    const tied = buildings.map(bd => {
      const reachM = Math.max(bd.apronM ?? 0, ENTRY_WALK_M);
      let best = Infinity, at: [number, number] | null = null;
      for (const r of pavedRings) for (let k = 1; k < r.length; k++) {
        const p0 = r[k - 1]!, p1 = r[k]!, len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), n = Math.max(1, Math.ceil(len / 1));
        for (let t = 0; t <= n; t++) {
          const q: [number, number] = [p0[0] + ((p1[0] - p0[0]) * t) / n, p0[1] + ((p1[1] - p0[1]) * t) / n];
          const d = awayFrom(q[0], q[1], bd.ring);
          if (d < best) { best = d; at = q; }
        }
      }
      return at && best <= reachM ? plane(at[0], at[1]) + ENTRY_RISE_FT * FT : null;
    });
    entryFloor.push(...tied);
    // the building takes up the difference as a walk-out (its own wall retains the ground behind it) up to one story; past
    // that it stays on its ground and its entry step is reported (padList.entry_step_ft), not hidden in a wall or a cut
    tied.forEach((z, i) => { if (z != null && under[i]!.high - z <= WALKOUT_MAX_FT * FT && z - under[i]!.low <= WALKOUT_MAX_FT * FT) level[i] = z; else tied[i] = null; });
    for (const ids of structures) {
      const list = buildings.map((bd, i) => (ids.includes(bd.id) && tied[i] != null ? i : -1)).filter(i => i >= 0);
      if (!list.length) continue;
      const floor = Math.max(...list.map(i => tied[i]!));
      buildings.forEach((bd, i) => { if (ids.includes(bd.id)) level[i] = floor; });
    }
  }
  buildings.forEach((bd, i) => { level[i] = enginePad(survey, bd.id, level[i]!, engine); });
  buildings.forEach((bd, i) => pads.set(bd.id, level[i]!));
  const padList = buildings.map((bd, i) => ({
    building: bd.id, pad_elevation_ft: el(level[i]!), lowest_ground_ft: el(under[i]!.low), highest_ground_ft: el(under[i]!.high),
    deepest_cut_ft: tenth(Math.max(0, under[i]!.high - level[i]!)), deepest_fill_ft: tenth(Math.max(0, level[i]! - under[i]!.low)),
    ...(entryFloor[i] != null ? { entry_step_ft: tenth(level[i]! - (entryFloor[i]! - ENTRY_RISE_FT * FT)) } : {}),
  }));

  const run = TIE_IN_RUN, reach = TIE_IN_REACH_M;
  const pBoxes = pavedRings.map(r => [Math.min(...r.map(q => q[0])), Math.max(...r.map(q => q[0])), Math.min(...r.map(q => q[1])), Math.max(...r.map(q => q[1]))] as const);
  const bBoxes = buildings.map(bd => [Math.min(...bd.ring.map(q => q[0])), Math.max(...bd.ring.map(q => q[0])), Math.min(...bd.ring.map(q => q[1])), Math.max(...bd.ring.map(q => q[1]))] as const);
  let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
  for (const r of work) for (const q of r) { gx0 = Math.min(gx0, q[0]); gx1 = Math.max(gx1, q[0]); gy0 = Math.min(gy0, q[1]); gy1 = Math.max(gy1, q[1]); }
  gx0 -= reach; gx1 += reach; gy0 -= reach; gy1 += reach;

  const ground = roughGraded(survey, gx0, gx1, gy0, gy1, ROUGH_GRADE_RADIUS_M, limits, balanceM);
  const onApron = apronAt(buildings, bBoxes);
  const siteRing = limits?.site && limits.site.length >= 3 ? limits.site : null;
  const pavementHeightAt = (x: number, y: number) => frontage?.apronAt(x, y)?.heightAt(x, y) ?? driveAt(x,y) ?? plane(x, y);
  // Soft aisle only when no parcel-line court ramp: soft corridors through that
  // throat stepped the 468 Ponder tie (walkGround / balance). Live 451 has no tie.
  const entryCrossing = (x: number, y: number): number | null => {
    const apron = frontage?.apronAt(x, y);
    if (apron) return apron.heightAt(x, y);
    const tied = driveAt(x, y);
    if (tied != null) return tied;
    if (!hasPlane) return null;
    for (let i = 0; i < pavedRings.length; i++) {
      const bb = pBoxes[i]!;
      if (x >= bb[0] && x <= bb[1] && y >= bb[2] && y <= bb[3] && within(x, y, pavedRings[i]!)) return pavementHeightAt(x, y);
    }
    return null;
  };
  const walking = entrySite ? designEntryWalking(entrySite, pads, (x,y) => survey.heightAt(x,y), (x,y) => survey.heightAt(x,y),
    entryCrossing, entryWalkBudgetMs, entryWalkMaxPops, !lineTie) : null;
  const finishedWalks = walking?.walks ?? [];
  const fadeWalks = finishedWalks.filter(w => w.kind !== 'entry');

  const shaped = (x: number, y: number): number => {
    const tied = frontage?.apronAt(x, y);
    if (tied) return tied.heightAt(x, y);
    const street = frontage?.roadSurface(x, y);
    if (street != null) return street;
    const e = ground(x, y);
    if (x < gx0 || x > gx1 || y < gy0 || y > gy1) return e;
    // no grading off the property, except paving that runs out to the public road
    if (siteRing && !ringInside(x, y, siteRing) && !pavedRings.some((r, i) => { const bb = pBoxes[i]!; return x >= bb[0] && x <= bb[1] && y >= bb[2] && y <= bb[3] && within(x, y, r); })) return survey.heightAt(x, y);
    // Paving before walks so a soft-aisle ribbon does not replace the court plane.
    if (hasPlane) {
      for (let i = 0; i < pavedRings.length; i++) {
        const bb = pBoxes[i]!;
        if (x >= bb[0] && x <= bb[1] && y >= bb[2] && y <= bb[3] && within(x, y, pavedRings[i]!)) return pavementHeightAt(x, y);
      }
    }
    const walk = finishedWalks.length ? walkGround(finishedWalks, x, y, NaN, false) : NaN;
    if (Number.isFinite(walk)) return walk;
    for (let i = 0; i < buildings.length; i++) {
      const bb = bBoxes[i]!;
      if (x >= bb[0] && x <= bb[1] && y >= bb[2] && y <= bb[3] && within(x, y, buildings[i]!.ring)) return level[i]!;
    }
    const apron = onApron(x, y);
    if (apron != null) return level[apron]!;
    // 3:1 tie-ins from every finished edge. Where paved and pad disagree the
    // break sits on the paved edge (same line as the retaining wall): outside
    // paved, take only the pad-side band (zPad ∓ d/run), not the nearer of the
    // two surfaces (which jumped halfway and left the wall standing alone).
    let lo = -Infinity, hi = Infinity;
    let padLo = -Infinity, padHi = Infinity, hasPad = false, nearZ = 0, nearD = Infinity;
    if (hasPlane) {
      for (let i = 0; i < pavedRings.length; i++) {
        const bb = pBoxes[i]!;
        if (x < bb[0] - reach || x > bb[1] + reach || y < bb[2] - reach || y > bb[3] + reach) continue;
        const d = awayFrom(x, y, pavedRings[i]!);
        if (d > reach) continue;
        const z = driveAt(x,y) ?? plane(x, y);
        lo = Math.max(lo, z - d / run); hi = Math.min(hi, z + d / run);
      }
    }
    for (let i = 0; i < buildings.length; i++) {
      const bb = bBoxes[i]!;
      if (x < bb[0] - reach || x > bb[1] + reach || y < bb[2] - reach || y > bb[3] + reach) continue;
      const d = Math.max(0, awayFrom(x, y, buildings[i]!.ring) - (buildings[i]!.apronM ?? 0));
      if (d > reach) continue;
      const [zl, zh] = padTieIn(level[i]!, d, run);
      lo = Math.max(lo, zl); hi = Math.min(hi, zh);
      padLo = Math.max(padLo, zl); padHi = Math.min(padHi, zh); hasPad = true;
      if (d < nearD) { nearD = d; nearZ = level[i]!; }
    }
    // two pads whose tie-ins cannot meet: the ground follows the nearer pad and steps on the line between them, where
    // the retaining wall stands (it used to ramp from the lower pad and step at the higher pad's edge)
    const nearBand = padTieIn(nearZ, nearD, run);
    const shapedGround = padLo > padHi ? Math.min(nearBand[1], Math.max(nearBand[0], e))
      : lo > hi ? hasPad ? Math.min(padHi, Math.max(padLo, e)) : e
      : !(lo > -Infinity) && !(hi < Infinity) ? e : Math.min(hi, Math.max(lo, e));
    return walkGround(fadeWalks, x, y, shapedGround, true);
  };

  let cut = 0, fill = 0;
  const step = 4;
  const nx = Math.ceil((gx1 - gx0) / step) + 1, ny = Math.ceil((gy1 - gy0) / step) + 1;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = gx0 + i * step, y = gy0 + j * step, h = shaped(x, y), eg = survey.heightAt(x, y);
    cut = Math.max(cut, eg - h); fill = Math.max(fill, h - eg);
  }

  // Retaining walls on paved edges that face a pad the 3:1 slope cannot reach.
  // Top/bottom are the finished ground on each side of the edge (same break
  // shaped() puts there), not the raw pad-minus-paved difference. Chains split
  // when the step height changes so one long face does not borrow the tallest
  // step along its whole length.
  const walls: GradeWall[] = [];
  const minWallM = 0.25;
  const edgeEps = 0.25;
  if (hasPlane && buildings.length) {
    const edgeStep = 2;
    for (const ring of pavedRings) {
      let chain: Array<[number, number]> | null = null;
      let bottom = 0, top = 0;
      const flush = () => {
        if (chain && chain.length >= 2 && top - bottom >= minWallM) {
          const height_ft = tenth(top - bottom);
          const length_ft = tenth(wallPathLengthM(chain));
          if (length_ft > 0 && height_ft > 0) {
            walls.push({
              path: chain,
              bottomM: bottom,
              topM: top,
              height_ft,
              length_ft,
              face_sf: Math.round(length_ft * height_ft * 10) / 10,
            });
          }
        }
        chain = null;
      };
      // Signed area: positive → CCW, outward normal is (dy, -dx) / len for CCW rings.
      let area = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j]!, b = ring[i]!;
        area += a[0] * b[1] - b[0] * a[1];
      }
      const outSign = area >= 0 ? 1 : -1;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j]!, b = ring[i]!;
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        if (!(len > 0)) continue;
        const nx = outSign * dy / len, ny = outSign * -dx / len;
        const n = Math.max(1, Math.ceil(len / edgeStep));
        for (let k = 0; k < n; k++) {
          const t0 = k / n, t1 = (k + 1) / n;
          const x0 = a[0] + dx * t0, y0 = a[1] + dy * t0;
          const x1 = a[0] + dx * t1, y1 = a[1] + dy * t1;
          const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
          let bestI = -1, bestD = Infinity;
          for (let bi = 0; bi < buildings.length; bi++) {
            const bb = bBoxes[bi]!;
            if (xm < bb[0] - reach || xm > bb[1] + reach || ym < bb[2] - reach || ym > bb[3] + reach) continue;
            const d = awayFrom(xm, ym, buildings[bi]!.ring);
            if (d < bestD) { bestD = d; bestI = bi; }
          }
          if (bestI < 0 || !(bestD < reach)) { flush(); continue; }
          const zPave = driveAt(xm, ym) ?? plane(xm, ym);
          const zPad = level[bestI]!;
          const dz = Math.abs(zPad - zPave);
          if (dz < minWallM || dz <= bestD / run + 0.05) { flush(); continue; }
          // Finished ground each side of the edge (step lives here with the wall).
          const zIn = shaped(xm - nx * edgeEps, ym - ny * edgeEps);
          const zOut = shaped(xm + nx * edgeEps, ym + ny * edgeEps);
          const lo = Math.min(zIn, zOut), hi = Math.max(zIn, zOut);
          if (hi - lo < minWallM) { flush(); continue; }
          if (!chain) {
            chain = [[x0, y0], [x1, y1]];
            bottom = lo; top = hi;
          } else if (Math.abs(lo - bottom) < 0.15 && Math.abs(hi - top) < 0.15) {
            chain.push([x1, y1]);
            bottom = (bottom + lo) / 2; top = (top + hi) / 2;
          } else {
            flush();
            chain = [[x0, y0], [x1, y1]];
            bottom = lo; top = hi;
          }
        }
      }
      flush();
    }
  }

  // where the parcel-line tie lowers or raises paving beside ground the plan holds level (a building's terrace, a pad),
  // the step left on the paved edge is a wall, read every 1 m at its quarter points and split as the walls above are; only on
  // edges the tie moved, and not where a wall above already stands. Any step over the curb's 6 in is a wall here: the
  // tie must leave nothing standing that is neither a curb nor a wall
  if (lineTie && hasPlane) {
    const minWallM = 6 * 0.0254, edgeStep = 1, edgeEps = 0.05;
    const nearWall = (x: number, y: number) => walls.some(w => w.path.some((q, i) => i > 0 && segmentDistance(x, y, w.path[i - 1]!, q) < 0.5));
    for (const ring of pavedRings) {
      let chain: Array<[number, number]> | null = null, bottom = 0, top = 0;
      const flush = () => {
        if (chain && chain.length >= 2 && top - bottom >= minWallM) {
          const height_ft = tenth(top - bottom), length_ft = tenth(wallPathLengthM(chain));
          if (length_ft > 0 && height_ft > 0) walls.push({ path: chain, bottomM: bottom, topM: top, height_ft, length_ft, face_sf: Math.round(length_ft * height_ft * 10) / 10, source: 'step' });
        }
        chain = null;
      };
      let area = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
      const outSign = area >= 0 ? 1 : -1;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j]!, b = ring[i]!, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        if (!(len > 0)) continue;
        const nx = outSign * dy / len, ny = outSign * -dx / len, n = Math.max(1, Math.ceil(len / edgeStep));
        for (let k = 0; k < n; k++) {
          const x0 = a[0] + dx * k / n, y0 = a[1] + dy * k / n, x1 = a[0] + dx * (k + 1) / n, y1 = a[1] + dy * (k + 1) / n;
          const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
          if (Math.abs(plane(xm, ym) - untied(xm, ym)) < 0.01 || nearWall(xm, ym)) { flush(); continue; }
          // the largest step along the piece, read at its quarter points
          let lo = 0, hi = 0;
          for (const t of [0.25, 0.5, 0.75]) {
            const xq = x0 + (x1 - x0) * t, yq = y0 + (y1 - y0) * t;
            const zIn = shaped(xq - nx * edgeEps, yq - ny * edgeEps), zOut = shaped(xq + nx * edgeEps, yq + ny * edgeEps);
            if (Math.abs(zIn - zOut) > hi - lo) { lo = Math.min(zIn, zOut); hi = Math.max(zIn, zOut); }
          }
          if (hi - lo < minWallM) { flush(); continue; }
          if (chain && Math.abs(lo - bottom) < 0.15 && Math.abs(hi - top) < 0.15) { chain.push([x1, y1]); bottom = (bottom + lo) / 2; top = (top + hi) / 2; }
          else { flush(); chain = [[x0, y0], [x1, y1]]; bottom = lo; top = hi; }
        }
      }
      flush();
    }
  }

  const memo = new CentimetreMemo();
  const terrain: Terrain = {
    ...survey,
    heightAt: (x, y) => memo.get(x, y, shaped),
    elevationFt: (x, y) => survey.zeroFt + shaped(x, y) / FT,
  };
  const allWalls = [...walls, ...wallsOnGround(shaped, engine?.walls)];
  return {
    terrain, pads, padRings: new Map(buildings.map(bd => [bd.id, bd.ring])), padAprons: new Map(buildings.map(bd => [bd.id, bd.apronM ?? 0])), padList,
    ...(hasPlane ? { pavementHeightAt } : {}),
    ...(frontage ? { frontage } : {}),
    ...(lineTie ? { parcelLineTies: lineTie.ties } : {}),
    ...(conceptDrive ? {conceptDrive:conceptDrive.receipt} : {}),
    ...(walking ? { finishedWalks, entries: walking.entries, frontageWalkGaps:walking.frontageGaps } : {}),
    ...(allWalls.length ? { walls: allWalls } : {}),
    grading: {
      rule: `Concept grading plan, not a construction drawing: ${conceptDrive ? 'the private approach runs from a DEM frontage datum to the parking court; the court stands on one plane' : 'paved areas stand on one even surface fitted to the existing ground'}, no steeper than ${Math.round(GRADE_MAX * 100)}%; each building's pad is level on the ground under it; the ground ties back at ${TIE_IN_RUN}:1, and where that will not fit a retaining wall / grade break stands at the paved edge.`,
      existing_slope_pct: Math.round(natural * 1000) / 10,
      graded_slope_pct: Math.round(Math.hypot(a, b) * 1000) / 10,
      deepest_cut_ft: tenth(cut), deepest_fill_ft: tenth(fill),
    },
  };
}
