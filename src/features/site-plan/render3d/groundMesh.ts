// One ground mesh, cut from the grading plan (owner, 12-10: "the grading plane and the 3d model need ot match").
//
// Today the 3D ground is many sheets, each laid over a 20 ft lattice of the plan at its own lift, so the picture is
// inches to feet off the plan it is meant to show. This module draws the ground once instead:
//   1. the plan is read on a 3.3 ft lattice, each point once, and only where a cell needs it;
//   2. the ground is covered by square cells from 26 ft down to 3.3 ft, split where the plan bends more than 1/2 in
//      inside a cell or where the line of a plan element (a lot line, a paving edge, a pad edge) crosses it;
//   3. a cell a line crosses is cut on that line, so every edge between two finishes is the plan element's own line;
//   4. the finish of each piece is the highest-priority region that holds its middle. The finish decides only what the
//      piece looks like. Its height is always the plan's own reading on the side the piece is on;
//   5. a point on a line has one height per side. Sides within 3/16 in are one height; otherwise a vertical face spans
//      exactly the difference. That face is the curb face, the wall face or the pad edge. Nothing is lifted.
//
// It has no three.js and no DOM in it: it takes functions and rings and returns typed arrays, so it can run in a
// worker. The scene (siteScene.ts) draws its ground with it when groundMeshOn is set; regions come from groundRegions.ts.

/** A finish of the ground: a plan element's outline and what a piece inside it looks like. */
export interface GroundRegion {
  /** today's owner strings: 'site', 'lot:3', 'pavement:<id>', 'driveway:<id>', ... */
  owner: string;
  /** the material slot the scene bins by: 'grass|flat', 'concrete|flat', ... */
  slot: string;
  color: readonly number[];
  /** higher wins where rings overlap. It never sets a height. */
  priority: number;
  /** outer ring and holes, model metres, as the plan element gives them */
  rings: number[][][];
  /** Shading only: regions of one class share their normals where they meet at one height, so two lawns across a lot
   *  line shade as one lawn. 0 is open ground (every lawn-like finish). It never sets a height. */
  heightClass: number;
  /** A shortcut for the plan's height on this finish (a pad's level, a court's plane, a graded walk), where the plan
   *  has one. It saves plan reads and is allowed only where it agrees with the plan: `checkShortcuts` measures that. */
  exact?: (x: number, y: number) => number | null;
  /** paving: a thread of ground up to 3/4 in wide between two paved outlines is drawn as paving, not as lawn */
  paved?: boolean;
  /** false: its outline is cut and its ground is known to `heightAt`, but something else draws it (a stoop slab, a pool) */
  emit?: boolean;
  /** Level or one plane (a pad): its cells are not tested against the plan and are as large as its outline allows. */
  flat?: boolean;
  /** largest cell inside it, metres (never under one lattice square) */
  maxCellM?: number;
  /** Who owns a vertical face on this finish's edge, and what it is made of: `plinth:<id>` for a pad, `curb:<id>` for
   *  a curbed paving edge. Without it the face is drawn in the lower side's finish. */
  face?: { owner: string; slot: string; color: readonly number[] };
}

/** A line the ground is cut on that is not the edge of a finish. */
export interface GroundLine {
  /** crease: the plan bends here and does not step (a street's crown): every piece round a point takes the plan at the
   *  point itself. edge: the plan may bend or step here (the ring a pad was levelled on): each side takes its own
   *  reading, as on the edge of a finish, and a face spans the difference where there is one. wall: the plan steps
   *  here, and each side is the plan on its own side of the step: read as near the line as it is nearer the plan 20 in
   *  off the line on that side (where the grading found the wall from) than the plan 20 in off it on the other.
   *  face: a stretch of a wall's step that the outline of a finish carries (the parcel's line most often). It cuts
   *  nothing: the outline is cut already. A face drawn on it is the wall's, not a face of lawn. */
  kind: 'crease' | 'edge' | 'wall' | 'face';
  path: number[][];
  /** who owns the faces drawn on this line, and what they are made of: 'retaining:<n>' on a wall, 'plinth:<id>' on the
   *  ring a pad was levelled on. Without it a face on the line is drawn in the lower side's finish. */
  owner?: string;
  slot?: string;
  color?: readonly number[];
}

export interface GroundOptions {
  /** side of a lattice square, metres: 1 (3.3 ft) */
  pitchM?: number;
  /** largest cell in lattice squares, a power of two: 8 (26 ft) */
  rootCells?: number;
  /** largest cell a line may cross on the property: 2 (6.6 ft) */
  breakCells?: number;
  /** split a cell while the plan at its middle or an edge middle is further than this from the cell: 0.0127 (1/2 in) */
  tolM?: number;
  /** on the property (the parcel and a margin): the fine tolerance applies. Elsewhere the coarse one does. */
  fine?: (x: number, y: number) => boolean;
  /** off the property: 0.15 (6 in) */
  tolOutM?: number;
  /** off the property cells stop at this many lattice squares: 8 */
  minOutCells?: number;
  /** how far inside a piece the plan is read for a point on a line: 0.02 (3/4 in) */
  nudgeM?: number;
  /** two sides of a line closer than this are one height: 0.005 (3/16 in) */
  weldM?: number;
  /** Measure every `exact` shortcut against the plan's own reading at the same corner. A corner further than 1/16 in
   *  off is counted in `stats.shortcutMisses` and takes the plan's reading. It costs the reads the shortcut saves, so
   *  it is for tests and the measuring harness. */
  checkShortcuts?: boolean;
  /** The plan's retaining walls, each as the grading found it (its pieces on the 1 m squares' edges): the ground drawn
   *  within 3 ft of each is checked against the plan, and where it is more than 6 in off because the plan steps off
   *  every line there (its step more than 3/4 in from every line of the mesh, where the mesh reads a line's sides) the place is listed in
   *  stats.steps as a step of the plan off its line. */
  wallsToCheck?: ReadonlyArray<ReadonlyArray<readonly number[]>>;
  /** ground no region covers */
  open?: { owner: string; slot: string; color: readonly number[] };
}

/** One part of the mesh: every top of one owner and slot, or every vertical face of one. */
export interface GroundGroup {
  owner: string; slot: string; color: readonly number[];
  /** true for vertical faces (curb, wall, pad edge) */
  face: boolean;
  position: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint32Array;
}

/** A step that is drawn: the two finishes it lies between, how long it is and how high. "A step in the picture is a
 *  step in the plan", so this list goes in the grading report. */
export interface GroundStep {
  between: [string, string]; lengthFt: number; maxIn: number;
  /** A defect of the grading plan the mesh shows (between 'plan' and what it is: `PLAN_NO_LINE`, `PLAN_OFF_LINE`): how
   *  many places, and the first 400 of them: x, y in metres, how far off in inches, and the square of ground the defect
   *  is drawn in (its middle x, y and its side, metres: the cell the piece lies in). Its length is a lattice square a place. */
  places?: number;
  at?: Array<[number, number, number, number, number, number]>;
  /** A defect of the plan along lines rather than at places (`PLAN_SQUARES`): each line, and how far either side of it
   *  the defect reaches, metres. */
  along?: number[][][];
  bandM?: number;
}
/** stats.steps: the plan steps 6 in or more inside a 3.3 ft piece of ground, on no line it was cut on (no wall there) */
export const PLAN_NO_LINE = 'step on no line';
/** stats.steps: the plan's step lies a hair off the outline it runs along, so a corner read just inside fell across it */
export const PLAN_OFF_LINE = 'step off its line';
/** stats.steps: the plan keeps its readings in 1 cm squares (terrain.ts), and a square its step crosses takes whichever
 *  side was read first in it. Along every wall line, then, the plan's own step is known no closer than its squares: a
 *  point within `PLAN_SQUARES_BAND_M` of the line can read the far side of the step, the full height of the wall off
 *  the ground drawn there. Listed with every wall line and the highest step drawn on it. */
export const PLAN_SQUARES = 'step drawn in 1 cm squares';
/** how far either side of a wall line the plan's squares reach: a square's diagonal (0.56 in), plus how far the traced
 *  line may lie off the plan's step (the trace finds it to 1/16 in and keeps no point within 3/16 in of the straight line
 *  past it): 0.83 in */
export const PLAN_SQUARES_BAND_M = 0.0141 + 0.002 + 0.0048;

export interface GroundStats {
  /** triangles drawn (tops and faces of emitted regions) */
  triangles: number;
  /** of those, the vertical faces */
  faceTriangles: number;
  /** calls made to the plan */
  planReads: number;
  /** the plan's reads in each stage, and after the mesh is drawn (the wall check) */
  readsBy?: Record<string, number>;
  cells: number;
  cellsAtFloor: number;
  cutCells: number;
  pieces: number;
  /** Top edges inside the window that no neighbouring piece shares. Any is a slit in the ground: it must be 0. */
  openEdges: number;
  /** gaps of no width (pieces meeting within 0.1 mm of each other) that were sewn shut */
  sewn: number;
  steps: GroundStep[];
  /** places where the plan steps more than 6 in inside a 6.6 ft cell on no line the mesh was given: drawn as a ramp
   *  one cell wide. The list of where the plan needs a line. */
  unexplainedSteps: number;
  /** where (the cell's middle, x and y in metres) and how far the plan is off a straight cell there, inches: the first 60.
   *  A step of the plan with no wall and no edge of a finish on it is a defect of the plan to rule on. */
  unexplainedAt: Array<[number, number, number]>;
  /** `exact` corners checked against the plan, how many were more than 1/16 in off, and the worst, inches */
  shortcutChecks: number;
  shortcutMisses: number;
  shortcutWorstIn: number;
  /** misses by the first word of the owner */
  shortcutMissesBy: Record<string, number>;
  /** corners beside a wall that were read across the plan's step (it lies a fraction of an inch off the wall's line, the
   *  plan keeping its readings in 1 cm squares) and took the height of the pieces round their point on their own side */
  wallRereads: number;
  /** the ground drawn within 3 ft of the plan's walls (GroundOptions.wallsToCheck): points checked, and points more than 6 in off the plan */
  wallChecks?: { points: number; off: number };
  ms: Record<string, number>;
}

export interface GroundMesh {
  /** tops by owner and slot, then faces */
  groups: GroundGroup[];
  /** the drawn top at a point. On a line it is the side the point falls in. Outside the window it is the plan. */
  heightAt(x: number, y: number): number;
  /** index into the regions given, -1 where none covers the point (or outside the window) */
  finishAt(x: number, y: number): number;
  /** x, y, z round a region that is not emitted, at the height of the ground outside it; loops are separated by a NaN triple */
  rim(region: number): Float32Array;
  /** the square actually covered: the window asked for, grown to whole cells */
  window: [number, number, number, number];
  stats: GroundStats;
}

const IN_M = 0.0254, FT_M = 0.3048;
/** an `exact` shortcut further than this from the plan is a miss: 1/16 in */
const SHORTCUT_TOL_M = IN_M / 16;
/** one read leaves two sides this far apart or less and more than the weld: read twice and carry to the line (1 in) */
const TWO_READ_MAX_M = IN_M;
/** sides closer than this are one height without a further read: 1/32 in */
const WELD_FLAT_M = IN_M / 32;
/** a side read 3/4 in inside, this near the plan at its point, is the slope and not a step: 3/8 in */
const SLOPE_READ_M = 0.0095;
/** the two reads, inside the side: 2 in and 4 in */
const TWO_READ_M = 2 * IN_M;
/** a wall's sides are read this far off its line: 20 in, the half metre the grading's wall scan samples at */
const WALL_READ_M = 0.5;
/** a corner this near a wall's line is on it: 1/16 in (where an outline crosses the line at a slant, the crossing
 *  falls a hair off the line's own points, and a corner read as off the wall took the far side of the step) */
const WALL_ON_M = 0.0015;
/** a piece thinner than about 1/16 in across (area over twice its perimeter under 1/50 in) is a sliver */
const THIN_M = 0.0005;
/** a wall's step is looked for this far to each side of its line first: 3/4 in, 2 in; and is one where the plan
 *  differs by this much across it: 3 in */
const WALL_LOCAL_M = [0.02, 0.05];
const WALL_LOCAL_STEP_M = 0.075;
/** two reads of one side of a wall this close are one height: 1/2 in */
const WALL_WELD_M = 0.0127;
/** a corner this near a wall's line is read as the wall's side: 2 in */
const WALL_BESIDE_M = 0.05;
/** a piece's middle off its corners is looked at toward each corner where the plan is this far off straight halfway: 2 in */
const STEP_LOOK_M = 0.05;
/** and a step there is found to within 1/4 in */
const STEP_WITHIN_M = 0.006;
/** a piece beside a wall whose middle is this far from its line or more is checked against the plan there: 4 in */
const WALL_MIDDLE_M = 0.1;
/** a piece beside a wall is checked for a top on end only where it is this wide or more (area over twice its perimeter): 1/2 in */
const WALL_PIECE_MIN_M = 0.0127;
/** and is set right only where it is narrower than this (area over twice its perimeter: 1 in, a strip about 4 in across) */
const WALL_PIECE_MAX_M = 0.0254;
/** a cell is beside a wall whose line passes this near it: 2 1/2 in */
const WALL_CELL_M = 0.065;
/** the side of a wall a piece is on is read this far inside it from the corner: 1/8 in */
const SIDE_PROBE_M = 0.003;
/** a stretch of wall shorter than this (4 in) says little of the side of a piece whose middle lies past its end */
const SHORT_STRETCH_M = 0.1;
/** and nearer the line first: 3/4 in, 2 in, 4 in, 8 in */
const WALL_NEAR_M = [0.02, 0.05, 0.1, 0.2];
/** a face's edge this near an owned line lies on it: 1/16 in (a wall's line is found on the plan's step to 1/100 in, and
 *  a long edge of a piece can run past the line's own points) */
const OWNED_ON_M = 0.0015;
/** a piece of a cut cell this wide or more (area over twice its perimeter: 1/2 in, a strip about 2 in across) is
 *  clipped, not fanned */
const CLIP_MIN_M = 0.0127;
/** a piece of a least cell or a cut cell this wide or more (area over twice its perimeter: 2 in) is checked against the plan at its middle */
const BULGE_MIN_M = 0.05;
/** a thread of ground this thin (half width) between paved outlines is paving: 3/8 in */
const SLIVER_M = 0.0095;
/** two points closer than this are one point: 0.1 mm */
const SNAP_M = 1e-4;
/** two points this close (each way) are one point, where both are worked out from lines: 1/100 in */
const VERTEX_SNAP_M = 2.5e-4;
/** a cell a line crosses is split for a step across that line this high or more (half the step: 9 in), and for a smaller
 *  one only beside a wall (3 in): a curb's 6 in is drawn by the cut, a court 4 ft over the street needs pieces no larger
 *  than 3.3 ft for the check of a top on end */
const SPLIT_STEP_M = 0.23;
/** a step of the plan on no line: 6 in */
const UNEXPLAINED_M = 0.15;
/** a corner further off the plan at its piece's middle than a 1:1 slope allows, and this much more, read across the
 *  plan's step: 3 in */
const ON_END_M = 0.075;

/** the length of x, y (Math.hypot guards against overflow, which lengths in metres never reach, and is several times slower) */
const hyp = (x: number, y: number): number => Math.sqrt(x * x + y * y);
const inRing = (x: number, y: number, r: number[][]): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i]![0]!, yi = r[i]![1]!, xj = r[j]![0]!, yj = r[j]![1]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const distToSeg = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
  return hyp(x - ax - dx * t, y - ay - dy * t);
};

/** whether the segment a to b passes through the box (slab test) */
const segNearBox = (ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): boolean => {
  const dx = bx - ax, dy = by - ay;
  let ta = 0, tb = 1;
  for (let e = 0; e < 4; e++) {
    const p = e === 0 ? -dx : e === 1 ? dx : e === 2 ? -dy : dy;
    const q = e === 0 ? ax - x0 : e === 1 ? x1 - ax : e === 2 ? ay - y0 : y1 - ay;
    if (p === 0) { if (q < 0) return false; } else { const r = q / p; if (p < 0) { if (r > tb) return false; if (r > ta) ta = r; } else { if (r < ta) return false; if (r < tb) tb = r; } }
  }
  return true;
};

/** A table from a pair of whole numbers (each under 2^31) to a whole number, kept in typed arrays: a Map keyed by a
 *  number made of the two allocates a boxed number on every look-up once the key passes 2^31. -1: not there. */
class PairTable {
  private ka: Int32Array; private kb: Int32Array; private val: Int32Array; private used = 0; private mask: number;
  constructor(size = 1 << 12) { let n = 16; while (n < size * 2) n <<= 1; this.mask = n - 1; this.ka = new Int32Array(n); this.kb = new Int32Array(n); this.val = new Int32Array(n).fill(-1); }
  private slot(a: number, b: number): number {
    let h = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77)) >>> 0;
    for (;;) { const i = h & this.mask; if (this.val[i] === -1 || (this.ka[i] === a && this.kb[i] === b)) return i; h = i + 1; }
  }
  get(a: number, b: number): number { const i = this.slot(a, b); return this.val[i] === -1 ? -1 : this.val[i]!; }
  set(a: number, b: number, v: number): void {
    const i = this.slot(a, b);
    if (this.val[i] === -1) {
      this.ka[i] = a; this.kb[i] = b; this.val[i] = v;
      if (++this.used * 2 > this.mask) this.grow();
    } else this.val[i] = v;
  }
  private grow(): void {
    const ka = this.ka, kb = this.kb, val = this.val, n = (this.mask + 1) * 2;
    this.mask = n - 1; this.ka = new Int32Array(n); this.kb = new Int32Array(n); this.val = new Int32Array(n).fill(-1);
    for (let i = 0; i < val.length; i++) if (val[i] !== -1) { const j = this.slot(ka[i]!, kb[i]!); this.ka[j] = ka[i]!; this.kb[j] = kb[i]!; this.val[j] = val[i]!; }
  }
}

/** A list of numbers kept in a typed array that grows (an array of numbers pushed one by one was a large share of the
 *  mesh's time, in copies as it grew and in the collector). `a` holds `n` of them. */
class GF {
  a: Float64Array; n = 0;
  constructor(size = 1024) { this.a = new Float64Array(size); }
  push(v: number): void { if (this.n === this.a.length) { const b = new Float64Array(this.n * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
}
class GI {
  a: Int32Array; n = 0;
  constructor(size = 1024) { this.a = new Int32Array(size); }
  push(v: number): void { if (this.n === this.a.length) { const b = new Int32Array(this.n * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
}

/** Where the ground drawn near a wall is checked against the plan: 4, 12, 24 and 35 in to each side, every 20 in along. */
const WALL_CHECK_M = [-0.9, -0.6, -0.3, -0.1, 0.1, 0.3, 0.6, 0.9];
/** a plan's step looked for past the point checked: 20 in */
const WALL_CHECK_PAST_M = 0.5;

/**
 * The ground drawn within 3 ft of each wall against the plan (see GroundOptions.wallsToCheck). `drawn` is the mesh's
 * top (NaN off it); `listed` is called for each point drawn more than 6 in off the plan where the plan's own step of
 * 6 in or more is found square to the wall, with where that step is (the caller lists it if no line is there).
 */
function checkWalls(walls: ReadonlyArray<ReadonlyArray<readonly number[]>>, drawn: (x: number, y: number) => number, plan: (x: number, y: number) => number,
  listed: (x: number, y: number, off: number, sx: number, sy: number) => void, count: { points: number; off: number }): void {
  for (const path of walls) for (let s = 1; s < path.length; s++) {
    const ax = path[s - 1]![0]!, ay = path[s - 1]![1]!, bx = path[s]![0]!, by = path[s]![1]!, len = hyp(bx - ax, by - ay);
    if (len < 0.3) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len, n = Math.max(1, Math.floor(len / 0.5));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, lx = ax + (bx - ax) * t, ly = ay + (by - ay) * t;
      for (const d of WALL_CHECK_M) {
        const px = lx + uy * d, py = ly - ux * d, z = drawn(px, py);
        if (z !== z) continue;
        count.points++;
        const zp = plan(px, py), off = Math.abs(z - zp);
        if (off <= UNEXPLAINED_M) continue;
        count.off++;
        // the plan's step square to the wall, on this side: between the wall's line (3/4 in off it) and the point, or
        // between the point and 20 in past it
        const sg = d > 0 ? 1 : -1, at = (e: number) => plan(lx + uy * e * sg, ly - ux * e * sg);
        const near = Math.abs(d) > 0.02 ? at(0.02) : zp, past = at(Math.abs(d) + WALL_CHECK_PAST_M);
        let lo = -1, hi = -1, zl = 0, zh = 0;
        if (Math.abs(near - zp) > UNEXPLAINED_M) { lo = 0.02; hi = Math.abs(d); zl = near; zh = zp; }
        else if (Math.abs(past - zp) > UNEXPLAINED_M) { lo = Math.abs(d); hi = Math.abs(d) + WALL_CHECK_PAST_M; zl = zp; zh = past; }
        if (lo < 0) continue;
        // halved to 1/4 in, keeping the half the step is in
        while (hi - lo > 0.006) {
          const mid = (lo + hi) / 2, zm = at(mid);
          if (Math.abs(zm - zl) > Math.abs(zh - zm)) { hi = mid; zh = zm; } else { lo = mid; zl = zm; }
        }
        if (Math.abs(zh - zl) > UNEXPLAINED_M) listed(px, py, off, lx + uy * lo * sg, ly - ux * lo * sg);
      }
    }
  }
}

/** The drawn top at a point: the cell under it, then the few triangles of that cell. `tri` and `z` hold what `locate`
 *  found. */
class MeshLookup {
  tri = -1; z = NaN;
  private lastTri = -1;
  constructor(private readonly ox: number, private readonly oy: number, private readonly pitch: number, private readonly NX: number, private readonly NY: number,
    private readonly leafOf: Int32Array, private readonly leafTri: Int32Array, private readonly PX: Float64Array, private readonly PY: Float64Array,
    private readonly PZ: Float64Array, private readonly A: Int32Array, private readonly B: Int32Array, private readonly C: Int32Array) {}
  locate(x: number, y: number): boolean {
    const { PX, PY, PZ, A, B, C, leafTri } = this;
    const i = Math.floor((x - this.ox) / this.pitch), j = Math.floor((y - this.oy) / this.pitch);
    if (!(i >= 0 && j >= 0 && i < this.NX && j < this.NY)) return false;
    const l = this.leafOf[j * this.NX + i]!;
    // (the triangle found last, first: a part laid on the ground asks along its own edges, point after point, and most
    // fall in the triangle before. Taken only where the point is well inside it, so a point on an edge is found as before.)
    const lastTri = this.lastTri;
    if (lastTri >= leafTri[l]! && lastTri < leafTri[l + 1]!) {
      const t = lastTri, a = A[t]!, b = B[t]!, c = C[t]!, ax = PX[a]!, ay = PY[a]!, bx = PX[b]!, by = PY[b]!, cx = PX[c]!, cy = PY[c]!;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, q = 1 - u - w;
      if (Math.min(u, w, q) >= 1e-6) { this.tri = t; this.z = u * PZ[a]! + w * PZ[b]! + q * PZ[c]!; return true; }
    }
    let best = -Infinity;
    this.tri = -1;
    for (let t = leafTri[l]!; t < leafTri[l + 1]!; t++) {
      const a = A[t]!, b = B[t]!, c = C[t]!, ax = PX[a]!, ay = PY[a]!, bx = PX[b]!, by = PY[b]!, cx = PX[c]!, cy = PY[c]!;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-14) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, q = 1 - u - w;
      const inside = Math.min(u, w, q);
      if (inside > best) { best = inside; this.tri = t; this.z = u * PZ[a]! + w * PZ[b]! + q * PZ[c]!; if (inside >= -1e-9) break; }
    }
    if (this.tri >= 0 && best >= 1e-6) this.lastTri = this.tri;
    return this.tri >= 0;
  }
}

// ---- buildGroundMesh: the state of the build under way, and its passes (module level, so V8 keeps their optimized code from one
// build to the next: made inside the function they were new functions each build, recompiled each time)
let plan: (x: number, y: number) => number;
let regionsIn: GroundRegion[];
let lines: GroundLine[];
let win: [number, number, number, number];
let opts: GroundOptions;
let ROOT: number;
let BN: number;
let tol: number;
let tolOut: number;
let minOut: number;
let nudge: number;
let weld: number;
let open: Finish;
let t0: number;
let planReads: number;
let pitch: number;
let ox: number;
let oy: number;
let NX: number;
let NY: number;
let NXP: number;
let H: Float32Array<ArrayBuffer>;
let regions: { r: GroundRegion; orig: number; }[];
let NR: number;
let RB: Float64Array<ArrayBuffer>;
let sx0: number[];
let sy0: number[];
let sx1: number[];
let sy1: number[];
let sWall: number[];
let sRegion: number[];
let sLine: number[];
let NS: number;
let NSA: number;
let SX0: Float64Array<ArrayBuffer>;
let SY0: Float64Array<ArrayBuffer>;
let SX1: Float64Array<ArrayBuffer>;
let SY1: Float64Array<ArrayBuffer>;
let ownedAt: Map<number, number[]>;
let top: Int32Array<ArrayBuffer>;
let xs: Float64Array<ArrayBuffer>;
let BX: number;
let BY: number;
let bsize: number;
let pairBin: number[];
let pairSeg: number[];
let binStart: Int32Array<ArrayBuffer>;
let binSeg: Int32Array<ArrayBuffer>;
let fill: Int32Array<ArrayBuffer>;
let regStart: Int32Array<ArrayBuffer>;
let regIn: Int32Array<ArrayBuffer>;
let regFill: Int32Array<ArrayBuffer>;
let onEdge: Uint8Array<ArrayBuffer>;
let NEAR: number;
let tPaint: number;
let rPaint: number;
let leaves: GI;
let leafCut: GI;
let unexplained: number;
let cellsAtFloor: number;
let unexplainedAt: Array<[number, number, number]>;
let fineFn: ((x: number, y: number) => boolean) | undefined;
let NL: number;
let tRefine: number;
let rRefine: number;
let vid: PairTable;
let occupied: PairTable;
let VX: GF;
let VY: GF;
let VN: GI;
let nodeV: Int32Array<ArrayBuffer>;
let headX: Int32Array<ArrayBuffer>;
let headY: Int32Array<ArrayBuffer>;
let linkV: GI;
let linkNext: GI;
let registered: boolean[];
let scratch: Int32Array<ArrayBuffer>;
let scratchN: number;
let scratchKey: Float64Array<ArrayBuffer>;
let cellPieces: Array<Piece[] | undefined>;
let cellWalls: Array<number[] | undefined>;
let cellCreases: Array<number[] | undefined>;
let pieces: number;
let cutCells: number;
let noLine: number;
let noLineWorst: number;
let noLineAt: Array<[number, number, number, number, number, number]>;
let seen: Uint8Array<ArrayBuffer>;
let corner: Int32Array<ArrayBuffer>;
let tCut: number;
let rCut: number;
let pStart: GI;
let pRegion: GI;
let pLeaf: GI;
let pIn: GF;
let pCx: GF;
let pCy: GF;
let pSign: GI;
let CV: GI;
let CO: GI;
let leafPoly: Int32Array<ArrayBuffer>;
let cellEdgeA: GI;
let cellEdgeB: GI;
let quad: number[];
let NP: number;
let NC: number;
let cPoly: Int32Array<ArrayBuffer>;
let CH: Float64Array<ArrayBuffer>;
let CK: Uint8Array<ArrayBuffer>;
let CS: Float32Array<ArrayBuffer>;
let TWO: Uint8Array<ArrayBuffer>;
let OWN: Uint8Array<ArrayBuffer>;
let dir: number[];
let offLine: number;
let offLineWorst: number;
let wallReread: number;
let offLineAt: Array<[number, number, number, number, number, number]>;
let atPoint: Map<number, number>;
let wallSide: Map<number, [number, number, number, number, number]>;
let NV0: number;
let vStart: Int32Array<ArrayBuffer>;
let vCorner: Int32Array<ArrayBuffer>;
let shortcutChecks: number;
let shortcutMisses: number;
let shortcutWorst: number;
let shortcutMissesBy: Record<string, number>;
let NV: number;
let order: Int32Array<ArrayBuffer>;
let tHeights: number;
let rHeights: number;
let groupOf: Map<string, number>;
let groups: Array<{ owner: string; slot: string; color: readonly number[]; face: boolean; verts: number; tris: number }>;
let byColor: Map<readonly number[], Map<string, number>>;
let regionGroup: Int32Array<ArrayBuffer>;
let OX: GF;
let OY: GF;
let OZ: GF;
let OG: GI;
let ON: GI;
let OU: GF;
let OW: GF;
let NSX: GF;
let NSY: GF;
let NSZ: GF;
let eHead: Int32Array<ArrayBuffer>;
let eNext: GI;
let eOut: GI;
let eCls: GI;
let TA: GI;
let TB: GI;
let TC: GI;
let TR: GI;
let FA: GI;
let FB: GI;
let FC: GI;
let stepsBy: Map<string, GroundStep>;
let wallStepMax: number[];
let rims: number[];
let faceTris: number;
let wHead: Int32Array<ArrayBuffer>;
let wNext: GI;
let wC: GI;
let wEnd: GI;
let wState: GI;
let wOrd: GI;
let wTw: GI;
let wSeq: GI;
let wOrdN: number;
let wTwN: number;
let leafTri: Int32Array<ArrayBuffer>;
let stepAt: number;
let ids: Int32Array<ArrayBuffer>;
let straight: Uint8Array<ArrayBuffer>;
let ear: number[];
let loop: number[];
let openEdges: number;
let X1: number;
let Y1: number;
let startsAt: Map<number, number[]>;
let leftover: number[];
let left: number[];
let sewnUp: Set<number>;
let sewn: number;
let NO: number;
let local: Int32Array<ArrayBuffer>;
let out: GroundGroup[];
let nv: Int32Array<ArrayBuffer>;
let nt: Int32Array<ArrayBuffer>;
let triangles: number;
let tEmit: number;
let rEmit: number;

type Finish = Pick<GroundRegion, 'owner' | 'slot' | 'color' | 'priority' | 'face'>;
const now = () => performance.now();
const read = (x: number, y: number): number => { planReads++; return plan(x, y); };
const node = (i: number, j: number): number => {
  const k = j * NXP + i;
  let h = H[k]!;
  if (h !== h) { h = read(ox + i * pitch, oy + j * pitch); H[k] = h; }
  return h;
};
const seg = (ax: number, ay: number, bx: number, by: number, wall: number, region: number, line = -1) => {
  if (hyp(bx - ax, by - ay) < 1e-6) return;
  sx0.push(ax); sy0.push(ay); sx1.push(bx); sy1.push(by); sWall.push(wall); sRegion.push(region); sLine.push(line);
};
const sq = (x: number, y: number): number => (Math.floor(x) + 50000) * 100000 + Math.floor(y) + 50000;
const ownedLines = (): void => {
  for (let s = 0; s < NSA; s++) {
    if (sLine[s]! < 0 || !lines[sLine[s]!]!.owner) continue;
    for (let gx = Math.floor(Math.min(SX0[s]!, SX1[s]!) - 1e-3); gx <= Math.floor(Math.max(SX0[s]!, SX1[s]!) + 1e-3); gx++)
      for (let gy = Math.floor(Math.min(SY0[s]!, SY1[s]!) - 1e-3); gy <= Math.floor(Math.max(SY0[s]!, SY1[s]!) + 1e-3); gy++) {
        const k = sq(gx, gy), list = ownedAt.get(k);
        if (list) list.push(s); else ownedAt.set(k, [s]);
      }
  }
};
const ownedOn = (x: number, y: number): number => {
  for (const s of ownedAt.get(sq(x, y)) ?? []) if (distToSeg(x, y, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) < OWNED_ON_M) return s;
  return -1;
};
/** the owned line segment an edge lies on: its middle on it and both its ends on owned lines (a wall runs on as
 *  several lines, and an edge can span the joint of two), or -1 */
const ownedEdge = (ax: number, ay: number, bx: number, by: number): number => {
  if (!ownedAt.size) return -1;
  const s = ownedOn((ax + bx) / 2, (ay + by) / 2);
  return s >= 0 && ownedOn(ax, ay) >= 0 && ownedOn(bx, by) >= 0 ? s : -1;
};
/** Whether a point lies past the end of the line a segment is the first or last stretch of. (Off a wall's end the
 *  side of its last stretch says nothing: the plan's step can turn there and run on along a lot's edge, and a corner
 *  1 3/4 in past the end of a wall at 4701 Bowfield Dr was read on the far side of the step and stood on end.) */
const pastEnd = (s: number, x: number, y: number): boolean => {
  const path = lines[sLine[s]!]!.path, dx = SX1[s]! - SX0[s]!, dy = SY1[s]! - SY0[s]!, t = ((x - SX0[s]!) * dx + (y - SY0[s]!) * dy) / (dx * dx + dy * dy || 1);
  const a = path[0]!, b = path[path.length - 1]!;
  return (t <= 0 && Math.abs(SX0[s]! - a[0]!) < 1e-9 && Math.abs(SY0[s]! - a[1]!) < 1e-9) || (t >= 1 && Math.abs(SX1[s]! - b[0]!) < 1e-9 && Math.abs(SY1[s]! - b[1]!) < 1e-9);
};
const holds = (n: number, x: number, y: number): boolean => {
  if (x < RB[n * 4]! || x > RB[n * 4 + 1]! || y < RB[n * 4 + 2]! || y > RB[n * 4 + 3]!) return false;
  const rg = regions[n]!.r.rings;
  if (!inRing(x, y, rg[0]!)) return false;
  for (let h = 1; h < rg.length; h++) if (inRing(x, y, rg[h]!)) return false;
  return true;
};
/** The highest paved region above `under` whose outline passes within 3/8 in of a point. Never one something else
 *  draws: that code draws its own outline and no more, so a thread handed to it would be left open (1023 21st Ave N,
 *  beside its frontage walk). */
const pavedBeside = (x: number, y: number, under: number): number => {
  const b = binAt(x, y), lim = under < 0 ? NR : under;
  for (let k = regStart[b]!; k < regStart[b + 1]!; k++) {
    const n = regIn[k]!;
    if (n >= lim) break;
    const r = regions[n]!.r;
    if (!r.paved || r.emit === false || x < RB[n * 4]! - SLIVER_M || x > RB[n * 4 + 1]! + SLIVER_M || y < RB[n * 4 + 2]! - SLIVER_M || y > RB[n * 4 + 3]! + SLIVER_M) continue;
    for (const ring of r.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      if (distToSeg(x, y, ring[j]![0]!, ring[j]![1]!, ring[i]![0]!, ring[i]![1]!) <= SLIVER_M) return n;
    }
  }
  return -1;
};
const paintTops = (): void => {
  for (let n = NR - 1; n >= 0; n--) {
    const rg = regions[n]!.r.rings;
    const j0 = Math.max(0, Math.floor((RB[n * 4 + 2]! - oy) / pitch - 0.5)), j1 = Math.min(NY - 1, Math.ceil((RB[n * 4 + 3]! - oy) / pitch - 0.5));
    for (let j = j0; j <= j1; j++) {
      const y = oy + (j + 0.5) * pitch;
      let nx = 0;
      for (const ring of rg) for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const yi = ring[i]![1]!, yk = ring[k]![1]!;
        if ((yi > y) !== (yk > y)) {
          if (nx === xs.length) { const b = new Float64Array(nx * 2); b.set(xs); xs = b; }
          xs[nx++] = ((ring[k]![0]! - ring[i]![0]!) * (y - yi)) / (yk - yi) + ring[i]![0]!;
        }
      }
      xs.subarray(0, nx).sort();
      for (let q = 0; q + 1 < nx; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q]! - ox) / pitch - 0.5)), i1 = Math.min(NX - 1, Math.floor((xs[q + 1]! - ox) / pitch - 0.5));
        for (let i = i0; i <= i1; i++) top[j * NX + i] = n;
      }
    }
  }
};
const binLines = (): void => {
  for (let s = 0; s < NS; s++) {
    const ax = SX0[s]!, ay = SY0[s]!, bx = SX1[s]!, by = SY1[s]!, dx = bx - ax, dy = by - ay;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - ox) / bsize)), i1 = Math.min(BX - 1, Math.floor((Math.max(ax, bx) - ox) / bsize));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - oy) / bsize)), j1 = Math.min(BY - 1, Math.floor((Math.max(ay, by) - oy) / bsize));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      // the line against the square (slab test)
      const cx0 = ox + i * bsize, cy0 = oy + j * bsize;
      let ta = 0, tb = 1, ok = true;
      for (let e = 0; e < 4 && ok; e++) {
        const p = e === 0 ? -dx : e === 1 ? dx : e === 2 ? -dy : dy;
        const q = e === 0 ? ax - cx0 : e === 1 ? cx0 + bsize - ax : e === 2 ? ay - cy0 : cy0 + bsize - ay;
        if (p === 0) { if (q < 0) ok = false; } else { const r = q / p; if (p < 0) { if (r > tb) ok = false; else if (r > ta) ta = r; } else if (r < ta) ok = false; else if (r < tb) tb = r; }
      }
      if (ok) { pairBin.push(j * BX + i); pairSeg.push(s); }
    }
  }
};
const regBins = (n: number, f: (b: number) => void): void => {
  const i0 = Math.max(0, Math.floor((RB[n * 4]! - SLIVER_M - ox) / bsize)), i1 = Math.min(BX - 1, Math.floor((RB[n * 4 + 1]! + SLIVER_M - ox) / bsize));
  const j0 = Math.max(0, Math.floor((RB[n * 4 + 2]! - SLIVER_M - oy) / bsize)), j1 = Math.min(BY - 1, Math.floor((RB[n * 4 + 3]! + SLIVER_M - oy) / bsize));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * BX + i);
};
/** the bin a point lies in (clamped to the window) */
const binAt = (x: number, y: number): number => Math.min(BY - 1, Math.max(0, Math.floor((y - oy) / bsize))) * BX + Math.min(BX - 1, Math.max(0, Math.floor((x - ox) / bsize)));
const markOnEdge = (): void => {
  for (let s = 0; s < NS; s++) {
    const ax = SX0[s]!, ay = SY0[s]!, bx = SX1[s]!, by = SY1[s]!, dx = bx - ax, dy = by - ay;
    const mark = (i: number, j: number) => {
      if (i < 0 || j < 0 || i > NX || j > NY) return;
      if (distToSeg(ox + i * pitch, oy + j * pitch, ax, ay, bx, by) < NEAR) onEdge[j * NXP + i] = 1;
    };
    const i0 = Math.ceil((Math.min(ax, bx) - NEAR - ox) / pitch), i1 = Math.floor((Math.max(ax, bx) + NEAR - ox) / pitch);
    const j0 = Math.ceil((Math.min(ay, by) - NEAR - oy) / pitch), j1 = Math.floor((Math.max(ay, by) + NEAR - oy) / pitch);
    if (Math.abs(dx) >= Math.abs(dy)) for (let i = i0; i <= i1; i++) {
      const t = Math.abs(dx) < 1e-12 ? 0 : Math.max(0, Math.min(1, (ox + i * pitch - ax) / dx)), j = Math.round((ay + dy * t - oy) / pitch);
      mark(i, j - 1); mark(i, j); mark(i, j + 1);
    } else for (let j = j0; j <= j1; j++) {
      const t = Math.max(0, Math.min(1, (oy + j * pitch - ay) / dy)), i = Math.round((ax + dx * t - ox) / pitch);
      mark(i - 1, j); mark(i, j); mark(i + 1, j);
    }
  }
};
const hasLine = (i: number, j: number, n: number): boolean => {
  for (let b = Math.floor(j / BN); b < (j + n) / BN; b++) for (let a = Math.floor(i / BN); a < (i + n) / BN; a++) if (binStart[b * BX + a + 1]! > binStart[b * BX + a]!) return true;
  return false;
};
/** the segments of every line in the bins a cell lies in */
const linesIn = (i: number, j: number, n: number): number[] => {
  const out: number[] = [];
  for (let b = Math.floor(j / BN); b < (j + n) / BN; b++) for (let a = Math.floor(i / BN); a < (i + n) / BN; a++)
    for (let k = binStart[b * BX + a]!; k < binStart[b * BX + a + 1]!; k++) out.push(binSeg[k]!);
  return out;
};
/** whether no segment of `segs` crosses (or touches) the straight run between two lattice points */
const clearOf = (segs: number[], pi: number, pj: number, qi: number, qj: number): boolean => {
  const px = ox + pi * pitch, py = oy + pj * pitch, qx = ox + qi * pitch, qy = oy + qj * pitch;
  for (const s of segs) {
    const ax = SX0[s]!, ay = SY0[s]!, bx = SX1[s]!, by = SY1[s]!;
    const d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax), d2 = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    const d3 = (qx - px) * (ay - py) - (qy - py) * (ax - px), d4 = (qx - px) * (by - py) - (qy - py) * (bx - px);
    if (d1 * d2 <= 0 && d3 * d4 <= 0) return false;
  }
  return true;
};
const fineCell = (x: number, y: number, w: number): boolean => !fineFn || fineFn(x + w / 2, y + w / 2) || fineFn(x, y) || fineFn(x + w, y) || fineFn(x, y + w) || fineFn(x + w, y + w);
const refine = (i: number, j: number, n: number): void => {
  const x = ox + i * pitch, y = oy + j * pitch, w = n * pitch, h = n / 2;
  const cut = hasLine(i, j, n);
  let split = cut && n > BN && (n > Math.max(BN, minOut) || fineCell(x, y, w));
  if (!cut && n >= 2) {
    const r = top[j * NX + i]!, rg = r < 0 ? undefined : regions[r]!.r;
    if (rg?.maxCellM != null && w > Math.max(pitch, rg.maxCellM) + 1e-9) split = true;
    // a level pad or one plane is not tested: its cells are as large as its outline allows
    else if (!rg?.flat) {
      const a = node(i, j), b = node(i + n, j), c = node(i, j + n), d = node(i + n, j + n), m = node(i + h, j + h);
      const err = Math.max(Math.min(Math.abs(m - (a + d) / 2), Math.abs(m - (b + c) / 2)),
        Math.abs(node(i + h, j) - (a + b) / 2), Math.abs(node(i, j + h) - (a + c) / 2), Math.abs(node(i + n, j + h) - (b + d) / 2), Math.abs(node(i + h, j + n) - (c + d) / 2));
      const fine = fineCell(x, y, w);
      split = fine ? err > tol : n > minOut && err > tolOut;
      if (split && n === 2 && err > UNEXPLAINED_M) { unexplained++; if (unexplainedAt.length < 60) unexplainedAt.push([Math.round((x + w / 2) * 10) / 10, Math.round((y + w / 2) * 10) / 10, Math.round(err / IN_M * 10) / 10]); }
    }
  }
  // A cell a line crosses was not split for the plan's bends: at the break size it was cut on its lines and its pieces
  // took the plan at their corners only, so a 6.6 ft cell on a tie-in slope beside a wall was drawn up to 15 in off the
  // plan inside it (4701 Bowfield Dr). It is split where the plan bends inside it by more than 1/2 in on one side of its
  // lines: each of the tests above is made only where no line passes between the three lattice points it reads. (Across
  // a line the difference is the plan's step, which the cut draws: split for it, every cell on a curb or a wall was
  // split to 3.3 ft, a third of the mesh's time.)
  if (cut && !split && n >= 2 && fineCell(x, y, w)) {
    const segsHere = linesIn(i, j, n);
    let walled = false;
    for (const s of segsHere) if (sWall[s]! >= 0) { walled = true; break; }
    // (a lattice point is read only for a test that is made. A test across a line counts in a cell a wall's line
    // crosses, where the plan steps there by more than 3 in. There the cell is split as before, so that a corner the cut
    // reads across a step lying a hair off its line is found by the pieces' own check (a top on end), which needs pieces
    // no larger than 3.3 ft. Across any other line (a curb, a court's edge, a walk's edge, a lot line) the difference is
    // the step or the bend the cut draws: split for a curb's 6 in, every cell along every curb was split to 3.3 ft, a
    // third of the mesh's pieces at 4701 Bowfield Dr, and nothing was drawn closer to the plan for it.)
    let blocked = false, bend = 0;
    const test = (pi: number, pj: number, qi: number, qj: number, mi: number, mj: number): number => {
      const e = Math.abs(node(mi, mj) - (node(pi, pj) + node(qi, qj)) / 2);
      if (clearOf(segsHere, pi, pj, mi, mj) && clearOf(segsHere, mi, mj, qi, qj)) { bend = Math.max(bend, e); return e; }
      blocked = true;
      return e > (walled ? ON_END_M : SPLIT_STEP_M) ? e : 0;
    };
    const diag = Math.min(test(i, j, i + n, j + n, i + h, j + h), test(i + n, j, i, j + n, i + h, j + h));
    let err = diag;
    if (err <= tol) err = Math.max(err, test(i, j, i + n, j, i + h, j));
    if (err <= tol) err = Math.max(err, test(i, j, i, j + n, i, j + h));
    if (err <= tol) err = Math.max(err, test(i + n, j, i + n, j + n, i + n, j + h));
    if (err <= tol) err = Math.max(err, test(i, j + n, i + n, j + n, i + h, j + n));
    // (where a line keeps a test from being made and the tests that are made find the plan bending by more than half
    // the tolerance, the part of the cell no test reached bends too: split. On a rolling plan a 6.6 ft cell a lot line
    // crossed near its edge was drawn 1 1/4 in off the plan between the line and the cell's middle.)
    split = err > tol || (blocked && bend > tol / 2);
  }
  if (split) { refine(i, j, h); refine(i + h, j, h); refine(i, j + h, h); refine(i + h, j + h, h); return; }
  leaves.push(i); leaves.push(j); leaves.push(n); leafCut.push(cut ? 1 : 0);
  if (n === 1) cellsAtFloor++;
};
/** the square a cell covers: its middle, x and y, and its side, metres */
const cellOf = (l: number): [number, number, number] => [ox + (leaves.a[l * 3]! + leaves.a[l * 3 + 2]! / 2) * pitch, oy + (leaves.a[l * 3 + 1]! + leaves.a[l * 3 + 2]! / 2) * pitch, leaves.a[l * 3 + 2]! * pitch];
const vertex = (x: number, y: number): number => {
  // a lattice point that is a cell's corner is that point, for anything within 0.1 mm of it
  const ix = Math.round((x - ox) / pitch), iy = Math.round((y - oy) / pitch);
  if (Math.abs(ox + ix * pitch - x) < SNAP_M && Math.abs(oy + iy * pitch - y) < SNAP_M && nodeV[iy * NXP + ix]! >= 0) return nodeV[iy * NXP + ix]!;
  const kx = Math.round((x - ox) * 1e4), ky = Math.round((y - oy) * 1e4);
  let v = vid.get(kx, ky);
  if (v >= 0) return v;
  // two crossings of one border worked out from two lines a hair apart can fall either side of a rounding edge
  // (to 1/100 in: two crossings of one lattice line worked out by two roads, one from a line and one from the edge of
  // a piece cut on its extension, fell exactly 0.1 mm apart at 2400 W Heiman St, two points where there is one)
  // (the 48 keys round it are looked up only where a point lies in one of the 1 mm squares round it: nearly none do)
  const gx = Math.floor(kx / 8), gy = Math.floor(ky / 8);
  let near = false;
  for (let a = Math.floor((kx - 3) / 8); a <= Math.floor((kx + 3) / 8) && !near; a++) for (let b = Math.floor((ky - 3) / 8); b <= Math.floor((ky + 3) / 8); b++) if (occupied.get(a, b) >= 0) { near = true; break; }
  if (near) for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
    const w = a || b ? vid.get(kx + a, ky + b) : -1;
    if (w >= 0 && Math.abs(VX.a[w]! - x) < VERTEX_SNAP_M && Math.abs(VY.a[w]! - y) < VERTEX_SNAP_M) return w;
  }
  v = VX.n; VX.push(x); VY.push(y); VN.push(-1); vid.set(kx, ky, v); occupied.set(gx, gy, 1);
  return v;
};
const register = (v: number): void => {
  if (registered[v]) return;
  registered[v] = true;
  const fx = (VX.a[v]! - ox) / pitch, fy = (VY.a[v]! - oy) / pitch, ix = Math.round(fx), iy = Math.round(fy);
  if (Math.abs(fx - ix) < 1e-7) { const sq = Math.floor(fy + 1e-9); if (sq >= 0 && sq < NY) { linkV.push(v); linkNext.push(headX[ix * NY + sq]!); headX[ix * NY + sq] = linkV.n - 1; } }
  if (Math.abs(fy - iy) < 1e-7) { const sq = Math.floor(fx + 1e-9); if (sq >= 0 && sq < NX) { linkV.push(v); linkNext.push(headY[iy * NX + sq]!); headY[iy * NX + sq] = linkV.n - 1; } }
};
const latticePoint = (i: number, j: number): number => {
  const k = j * NXP + i;
  let v = nodeV[k]!;
  if (v < 0) { v = VX.n; VX.push(ox + i * pitch); VY.push(oy + j * pitch); VN.push(k); nodeV[k] = v; register(v); }
  return v;
};
/** add a point and its sorting key to `scratch` */
const scratchPush = (v: number, key: number): void => {
  if (scratchN === scratch.length) { const b = new Int32Array(scratchN * 2); b.set(scratch); scratch = b; const k = new Float64Array(scratchN * 2); k.set(scratchKey); scratchKey = k; }
  scratch[scratchN] = v; scratchKey[scratchN++] = key;
};
/** `scratch` in order of its keys (an insertion sort: it holds a few points; ties keep their order) */
const scratchSort = (): void => {
  for (let i = 1; i < scratchN; i++) {
    const v = scratch[i]!, k = scratchKey[i]!;
    let j = i - 1;
    while (j >= 0 && scratchKey[j]! > k) { scratch[j + 1] = scratch[j]!; scratchKey[j + 1] = scratchKey[j]!; j--; }
    scratch[j + 1] = v; scratchKey[j + 1] = k;
  }
};
/** points strictly between two points of one lattice line, in order from a to b (into `scratch`); false if the two are not on one */
const between = (a: number, b: number): boolean => {
  scratchN = 0;
  const ax = VX.a[a]!, ay = VY.a[a]!, bx = VX.a[b]!, by = VY.a[b]!;
  const vertical = Math.abs(ax - bx) < 2e-4;
  if (!vertical && Math.abs(ay - by) >= 2e-4) return false;
  const c = vertical ? (ax - ox) / pitch : (ay - oy) / pitch, line = Math.round(c);
  if (Math.abs(c - line) > 2e-4) return false;
  const p = vertical ? ay : ax, q = vertical ? by : bx, lo = Math.min(p, q), hi = Math.max(p, q), o0 = vertical ? oy : ox, V = vertical ? VY.a : VX.a;
  const s1 = Math.min((vertical ? NY : NX) - 1, Math.floor((hi - o0) / pitch - 1e-9));
  for (let sq = Math.max(0, Math.floor((lo - o0) / pitch + 1e-9)); sq <= s1; sq++) {
    for (let l = vertical ? headX[line * NY + sq]! : headY[line * NX + sq]!; l >= 0; l = linkNext.a[l]!) {
      const v = linkV.a[l]!, t = V[v]!;
      if (v !== a && v !== b && t > lo + 1e-5 && t < hi - 1e-5) scratchPush(v, p < q ? t : -t);
    }
  }
  if (scratchN > 1) scratchSort();
  return true;
};
// ---- every cell a line crosses is cut on its lines into convex pieces
interface Piece { v: number[]; region: number }
const cutCell = (l: number, i: number, j: number, n: number): Piece[] => {
  const x0 = ox + i * pitch, y0 = oy + j * pitch, x1 = ox + (i + n) * pitch, y1 = oy + (j + n) * pitch;
  let polys: number[][] = [[x0, y0, x1, y0, x1, y1, x0, y1]];
  const mine: number[] = [];
  for (let b = Math.floor(j / BN); b < (j + n) / BN; b++) for (let a = Math.floor(i / BN); a < (i + n) / BN; a++) {
    for (let k = binStart[b * BX + a]!; k < binStart[b * BX + a + 1]!; k++) { const s = binSeg[k]!; if (!seen[s]) { seen[s] = 1; mine.push(s); } }
  }
  for (const s of mine) {
    seen[s] = 0;
    // (a wall is the cell's only where it passes within 2 1/2 in of it: the bins are 6.6 ft, and a cell beside a
    // wall's bin was read as beside the wall, its pieces not checked against the plan at their middles, up to 10 in off
    // on a tie-in slope at 4701 Bowfield Dr)
    if (sWall[s]! >= 0 && segNearBox(SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!, x0 - WALL_CELL_M, y0 - WALL_CELL_M, x1 + WALL_CELL_M, y1 + WALL_CELL_M)) (cellWalls[l] ??= []).push(s);
    else if (sRegion[s] === -1) cellCreases[l] = mine;
    const ax = SX0[s]!, ay = SY0[s]!, bx = SX1[s]!, by = SY1[s]!, dx = bx - ax, dy = by - ay, len = hyp(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const next: number[][] = [];
    for (const p of polys) {
      const m = p.length / 2;
      // does the line itself (not its extension) run through this piece?
      let ta = 0, tb = 1, through = true;
      for (let k = 0; k < m && through; k++) {
        const px = p[k * 2]!, py = p[k * 2 + 1]!, qx = p[((k + 1) % m) * 2]!, qy = p[((k + 1) % m) * 2 + 1]!;
        const ex = qx - px, ey = qy - py;              // inside is to the left (counter-clockwise pieces)
        const da = ex * (ay - py) - ey * (ax - px), db = ex * (by - py) - ey * (bx - px);
        if (da < 0 && db < 0) through = false;
        else if (da < 0) ta = Math.max(ta, da / (da - db));
        else if (db < 0) tb = Math.min(tb, da / (da - db));
      }
      if (!through || (tb - ta) * len < 1e-4) { next.push(p); continue; }
      const left: number[] = [], right: number[] = [];
      let minD = 0, maxD = 0;
      for (let k = 0; k < m; k++) {
        const px = p[k * 2]!, py = p[k * 2 + 1]!, qx = p[((k + 1) % m) * 2]!, qy = p[((k + 1) % m) * 2 + 1]!;
        let dp = (px - ax) * nx + (py - ay) * ny, dq = (qx - ax) * nx + (qy - ay) * ny;
        // a corner within 0.1 mm of the line is on it. That is the distance at which two points are one point, so a
        // line a hair off an edge already cut never leaves a sliver whose ends merge and whose middle does not
        if (Math.abs(dp) < SNAP_M) dp = 0;
        if (Math.abs(dq) < SNAP_M) dq = 0;
        minD = Math.min(minD, dp); maxD = Math.max(maxD, dp);
        if (dp >= 0) left.push(px, py);
        if (dp <= 0) right.push(px, py);
        if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
          let ix: number, iy: number;
          // on a lattice line the crossing is worked out from the line alone, so both cells that share it agree
          if (px === qx && Math.abs(dx) > 1e-12) { ix = px; iy = ay + (px - ax) * (dy / dx); }
          else if (py === qy && Math.abs(dy) > 1e-12) { iy = py; ix = ax + (py - ay) * (dx / dy); }
          else { const t = dp / (dp - dq); ix = px + (qx - px) * t; iy = py + (qy - py) * t; }
          left.push(ix, iy); right.push(ix, iy);
        }
      }
      if (minD < 0 && maxD > 0 && left.length >= 6 && right.length >= 6) next.push(left, right); else next.push(p);
    }
    polys = next;
  }
  // The finish of a piece is the highest-priority region that holds its middle. Only a region whose outline passes
  // through the cell can hold one piece and not another; the best of the rest covers the whole cell, and is found once.
  const through: number[] = [];
  for (const s of mine) { const r = sRegion[s]!; if (r >= 0 && !through.includes(r)) through.push(r); }
  through.sort((a, b) => a - b);
  let under = -2;
  const cover = (): number => {
    for (let b = j; b < j + n; b++) for (let a = i; a < i + n; a++) { const r = top[b * NX + a]!; if (!through.includes(r)) return r; }
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const bm = binAt(mx, my);
    for (let k = regStart[bm]!; k < regStart[bm + 1]!; k++) { const r = regIn[k]!; if (!through.includes(r) && holds(r, mx, my)) return r; }
    return -1;
  };
  const regionAt = (x: number, y: number): number => {
    if (under === -2) under = cover();
    for (const r of through) { if (under >= 0 && r > under) break; if (holds(r, x, y)) return r; }
    return under;
  };
  const out: Piece[] = [];
  for (const p of polys) {
    const m = p.length / 2;
    const v: number[] = [];
    for (let k = 0; k < m; k++) { const id = vertex(p[k * 2]!, p[k * 2 + 1]!); if (v[v.length - 1] !== id && v[0] !== id) v.push(id); register(id); }
    if (v.length < 3) continue;
    let cx = 0, cy = 0, area = 0, per = 0;
    for (let k = 0; k < v.length; k++) {
      const a = v[k]!, b = v[(k + 1) % v.length]!;
      cx += VX.a[a]!; cy += VY.a[a]!; area += VX.a[a]! * VY.a[b]! - VX.a[b]! * VY.a[a]!; per += hyp(VX.a[b]! - VX.a[a]!, VY.a[b]! - VY.a[a]!);
    }
    cx /= v.length; cy /= v.length; area = Math.abs(area) / 2;
    // a piece is kept however thin: dropping a sliver would leave its neighbours' edges without a partner (a slit)
    let region = regionAt(cx, cy);
    // a thread of lawn between two paved outlines a hair apart is paving
    if (area / per <= SLIVER_M && (region < 0 || !regions[region]!.r.paved)) { const pv = pavedBeside(cx, cy, region); if (pv >= 0) region = pv; }
    out.push({ v, region });
  }
  pieces += out.length;
  return out;
};
const latticeLeaf = (l: number): void => {
  {
    const i = leaves.a[l * 3]!, j = leaves.a[l * 3 + 1]!, n = leaves.a[l * 3 + 2]!;
    corner[l * 4] = latticePoint(i, j); corner[l * 4 + 1] = latticePoint(i + n, j); corner[l * 4 + 2] = latticePoint(i + n, j + n); corner[l * 4 + 3] = latticePoint(i, j + n);
  }
};
const latticeCorners = (): void => { for (let l = 0; l < NL; l++) latticeLeaf(l); };
const cellHas = (a: number, b: number): boolean => { for (let k = 0; k < cellEdgeA.n; k++) if (cellEdgeA.a[k] === a && cellEdgeB.a[k] === b) return true; return false; };
const addPolygon = (v: number[], region: number, l: number, own: number[] | null): void => {
  const m = v.length;
  let cx = 0, cy = 0, area = 0, per = 0;
  for (let k = 0; k < m; k++) {
    const a = v[k]!, b = v[(k + 1) % m]!, ax = VX.a[a]!, ay = VY.a[a]!, bx = VX.a[b]!, by = VY.a[b]!;
    cx += ax; cy += ay; area += ax * by - bx * ay; per += hyp(bx - ax, by - ay);
    CV.push(a); CO.push(1);
    // the piece on the other side has this very edge: nothing lies on it
    if (own && cellHas(b, a)) continue;
    if (between(a, b)) { for (let k = 0; k < scratchN; k++) { CV.push(scratch[k]!); CO.push(0); } continue; }
    if (!own) continue;
    // an edge inside the cell that no piece shares whole: the cell's own points that lie on it (to 0.1 mm: a point
    // cut on a neighbour's version of this edge can be a hair off this one)
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    scratchN = 0;
    for (const w of own) {
      if (w === a || w === b) continue;
      const t = ((VX.a[w]! - ax) * dx + (VY.a[w]! - ay) * dy) / l2;
      if (t <= 1e-9 || t >= 1 - 1e-9) continue;
      const off = (VX.a[w]! - ax) * dy - (VY.a[w]! - ay) * dx;
      if (off * off < VERTEX_SNAP_M * VERTEX_SNAP_M * l2) scratchPush(w, VX.a[w]! * dx + VY.a[w]! * dy);
    }
    if (scratchN > 1) scratchSort();
    for (let k = 0; k < scratchN; k++) { CV.push(scratch[k]!); CO.push(0); }
  }
  pStart.push(CV.n); pRegion.push(region); pLeaf.push(l); pIn.push(Math.abs(area) / 2 / (per || 1)); pCx.push(cx / m); pCy.push(cy / m); pSign.push(area < 0 ? -1 : 1);
};
const polygons = (): void => {
  for (let l = 0; l < NL; l++) {
    leafPoly[l] = pRegion.n;
    const ps = cellPieces[l];
    if (!ps) { quad[0] = corner[l * 4]!; quad[1] = corner[l * 4 + 1]!; quad[2] = corner[l * 4 + 2]!; quad[3] = corner[l * 4 + 3]!; addPolygon(quad, top[leaves.a[l * 3 + 1]! * NX + leaves.a[l * 3]!]!, l, null); continue; }
    const uniq: number[] = [];
    cellEdgeA.n = 0; cellEdgeB.n = 0;
    for (const p of ps) for (let k = 0; k < p.v.length; k++) { if (!uniq.includes(p.v[k]!)) uniq.push(p.v[k]!); cellEdgeA.push(p.v[k]!); cellEdgeB.push(p.v[(k + 1) % p.v.length]!); }
    for (const p of ps) addPolygon(p.v, p.region, l, uniq);
  }
};
      // 1: read for its side by sideRead itself (not given another corner's reading)
/** whether a point lies in a piece (within `eps` metres of it, if given) */
const insidePoly = (p: number, x: number, y: number, eps = 0): boolean => {
  const c0 = pStart.a[p]!, m = pStart.a[p + 1]! - c0;
  for (let k = 0; k < m; k++) {
    const a = CV.a[c0 + k]!, b = CV.a[c0 + (k + 1) % m]!;
    const ex = VX.a[b]! - VX.a[a]!, ey = VY.a[b]! - VY.a[a]!;
    if (ex * (y - VY.a[a]!) - ey * (x - VX.a[a]!) < (eps ? -eps * hyp(ex, ey) : 0)) return false;
  }
  return true;
};
/** the direction into the piece at a corner: the bisector of its angle (straight in, for a point on an edge) */
const inward = (c: number): void => {
  const p = cPoly[c]!, c0 = pStart.a[p]!, m = pStart.a[p + 1]! - c0, k = c - c0;
  const v = CV.a[c]!, a = CV.a[c0 + (k + m - 1) % m]!, b = CV.a[c0 + (k + 1) % m]!;
  let ax = VX.a[a]! - VX.a[v]!, ay = VY.a[a]! - VY.a[v]!, bx = VX.a[b]! - VX.a[v]!, by = VY.a[b]! - VY.a[v]!;
  const la = hyp(ax, ay) || 1, lb = hyp(bx, by) || 1;
  ax /= la; ay /= la; bx /= lb; by /= lb;
  // the inside is left of the way on to the next point in a counter-clockwise piece, right of it in a clockwise one.
  // The halfway line between the two edges points in at a corner that turns in and out at one that turns back (over
  // 180 degrees inside), and the way in along a wall decides which side of it a corner is read on.
  const sg = pSign.a[p]!, wx = -by * sg, wy = bx * sg;
  let ux = ax + bx, uy = ay + by;
  if (hyp(ux, uy) < 1e-6) { ux = wx; uy = wy; } else if (ux * wx + uy * wy < 0) { ux = -ux; uy = -uy; }
  const lu = hyp(ux, uy) || 1;
  dir[0] = ux / lu; dir[1] = uy / lu;
};
/** how far along that direction, up to `d`, is still inside the piece (0: nowhere to speak of) */
const reach = (c: number, d: number): number => {
  const p = cPoly[c]!, v = CV.a[c]!;
  for (let k = 0; k < 6; k++, d /= 2) if (insidePoly(p, VX.a[v]! + dir[0]! * d, VY.a[v]! + dir[1]! * d)) return d;
  return 0;
};
const readAt = (c: number, d: number): number => { const v = CV.a[c]!; return read(VX.a[v]! + dir[0]! * d, VY.a[v]! + dir[1]! * d); };
/** the plan just inside the piece at a corner: 3/4 in in, or less in a piece thinner than that */
const oneRead = (c: number): number => {
  inward(c);
  const p = cPoly[c]!, d = reach(c, Math.min(nudge, pIn.a[p]!));
  if (d > 0) return readAt(c, d);
  const v = CV.a[c]!, dx = pCx.a[p]! - VX.a[v]!, dy = pCy.a[p]! - VY.a[v]!;
  return read(VX.a[v]! + dx / 2, VY.a[v]! + dy / 2);
};
/** two reads, 2 in and 4 in inside, carried to the line: right to 1/16 in where one read 3/4 in off a 3:1 slope is 1/4 in out */
const twoReads = (c: number): number => {
  inward(c);
  const d = reach(c, 2 * Math.min(TWO_READ_M, pIn.a[cPoly[c]!]!));
  if (d <= 0) return oneRead(c);
  const near = readAt(c, d / 2), far = readAt(c, d);
  CS[c] = Math.abs(near - far);
  // (the plan steps between the two reads, steeper than 1:1 there: carried to the line it overshoots by the step, up
  // to 10 in at 451 Ponder Pl where the plan steps beside a curb's back on no line. The nearer read is the side.)
  if (CS[c]! > d / 2) { CS[c] = 0; return near; }
  return 2 * near - far;
};
/** One side of a line at a corner: the plan 3/4 in inside its piece. (Where the sides of a point weld, the point takes
 *  the plan at itself, and where they differ by up to 1 in each is read twice and carried to the line: see below. Read
 *  twice at every corner, the sides cost 99,000 reads at 4701 Bowfield Dr, two fifths of the mesh's.) */
const sideRead = (c: number): number => {
  inward(c);
  const p = cPoly[c]!, d = reach(c, Math.min(nudge, pIn.a[p]!));
  if (d <= 0) return oneRead(c);
  OWN[c] = 1;
  return readAt(c, d);
};
/** (made only at a point where the plan steps across the line, more than 3 in) Where the read 2 in inside is across a
 *  step from the read 3/4 in inside (more than 3 in off), the plan steps within 2 in of the line, a hair off it: the
 *  side is the one past that step, and the place is listed as a step of the plan off its line. */
const offLineCheck = (c: number): void => {
  inward(c);
  const p = cPoly[c]!, d = reach(c, 2 * Math.min(TWO_READ_M, pIn.a[p]!)), h = CH[c]!;
  if (d <= Math.min(nudge, pIn.a[p]!) * 1.5) return;
  const far = readAt(c, d / 2);
  if (Math.abs(far - h) > ON_END_M + d / 2) {
    const v = CV.a[c]!;
    offLine++;
    offLineWorst = Math.max(offLineWorst, Math.abs(far - h));
    if (offLineAt.length < 400) offLineAt.push([Math.round(VX.a[v]! * 100) / 100, Math.round(VY.a[v]! * 100) / 100, Math.round(Math.abs(far - h) / IN_M * 10) / 10, ...cellOf(pLeaf.a[p]!)]);
    CH[c] = far;
  }
};
/** A corner at the same point, already read inside its own piece, on the same side of every line there: a corner of a
 *  piece of the same finish in the next cell, across the cells' border (where a line crosses a border, the two cells'
 *  pieces on each side of it meet at the crossing). It takes that reading: one read a side, not one a piece. -1: none. */
const sameSide = (c: number, p: number, v: number): number => {
  const c0 = pStart.a[p]!, m = pStart.a[p + 1]! - c0, k = c - c0, next = CV.a[c0 + (k + 1) % m]!, prev = CV.a[c0 + (k + m - 1) % m]!;
  for (let e = vStart[v]!; e < vStart[v + 1]!; e++) {
    const o = vCorner[e]!, q = cPoly[o]!;
    if (q >= p || CK[o] !== 2 || pRegion.a[q] !== pRegion.a[p] || pLeaf.a[q] === pLeaf.a[p]) continue;
    const q0 = pStart.a[q]!, qm = pStart.a[q + 1]! - q0, qk = o - q0, qNext = CV.a[q0 + (qk + 1) % qm]!, qPrev = CV.a[q0 + (qk + qm - 1) % qm]!;
    // (the edge they share runs along the cells' border: square to the lattice)
    const w = qPrev === next ? next : qNext === prev ? prev : -1;
    if (w >= 0 && (Math.abs(VX.a[w]! - VX.a[v]!) < 1e-9 || Math.abs(VY.a[w]! - VY.a[v]!) < 1e-9)) return o;
  }
  return -1;
};
const cornerPiece = (p: number): void => {
  {
    const r = pRegion.a[p]!, rg = r < 0 ? undefined : regions[r]!.r, walls = cellWalls[pLeaf.a[p]!], creases = cellCreases[pLeaf.a[p]!];
    // a sliver along a wall (where the cells cut the wall's line a hair from its own points) has no inside to read the
    // way into: its corners all take one side, the first one found, so its tops lie flat and the face beside it spans
    // the step. Read corner by corner, they took both sides and its tops stood on end over the wall's face.
    const thin = pIn.a[p]! < THIN_M;
    let thinX = 0, thinY = 0;
    for (let c = pStart.a[p]!; c < pStart.a[p + 1]!; c++) {
      const v = CV.a[c]!, x = VX.a[v]!, y = VY.a[v]!;
      if (walls) {
        // Beside a wall each side is the plan on that side of the step: the nearest read, square to the wall, that is
        // nearer the plan 20 in off the line on this side (where the grading found the wall from) than 20 in off it on
        // the other. The line runs on the plan's step to a fraction of an inch, but the step's own outline is ragged by
        // an inch or so, so a corner up to 2 in off the line is read the same way: read just inside its piece, as any
        // other corner, it could fall across the step and take the far side (a corner 1/2 in off wall 553 at 4701
        // Bowfield Dr read the low side, and the tops round it stood on end).
        let on = -1, dOn = WALL_BESIDE_M;
        for (const s of walls) { const d = distToSeg(x, y, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!); if (d < dOn && (d < WALL_ON_M || !pastEnd(s, x, y))) { dOn = d; on = s; } }
        // (a corner off the line is read so only where its piece reaches the line beside it: where the step leaves the
        // wall's line for the outline of a finish, a piece beyond that outline has corners within 2 in of the line that
        // the step does not pass, and read as the wall's far side they stood on end, 1 3/4 in slits at 4701 Bowfield Dr)
        // (to 0.1 mm: a corner on a cell's border whose line runs a hair past that border was read as off the wall, just
        // inside its piece, across the step, 25 in high at 4701 Bowfield Dr)
        if (on >= 0 && dOn >= WALL_ON_M) {
          const dx = SX1[on]! - SX0[on]!, dy = SY1[on]! - SY0[on]!, t = Math.max(0, Math.min(1, ((x - SX0[on]!) * dx + (y - SY0[on]!) * dy) / (dx * dx + dy * dy || 1)));
          if (!insidePoly(p, (x + SX0[on]! + dx * t) / 2, (y + SY0[on]! + dy * t) / 2, SNAP_M)) on = -1;
        }
        if (on >= 0) {
          // The side is that of a point inside the piece a little way (1/8 in) from this corner, against the stretch of
          // wall nearest that point. A piece lies on one side of the wall where it meets it, so every corner of it on
          // the wall takes the same side. (Taken from the piece's middle or its corner furthest off the stretch the corner
          // is on, a piece past a bend of the wall was on one side of one stretch and the other side of the next, and
          // two corners of one piece read opposite sides: tops crossing over each other, 6 1/2 in slits at Bowfield.)
          const ccx = pCx.a[p]! - x, ccy = pCy.a[p]! - y, cl = hyp(ccx, ccy), f = cl > SIDE_PROBE_M ? SIDE_PROBE_M / cl : 1;
          const tx = x + ccx * f, ty = y + ccy * f;
          let ts = on, td = Infinity;
          for (const s of walls) { const d = distToSeg(tx, ty, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!); if (d < td) { td = d; ts = s; } }
          // (at a joint of two stretches, the corner on both, it is read square to the stretch the piece lies beside:
          // read square to the other, the side of a corner where a wall turns 100 degrees was the wrong one, 11 1/2 in
          // slits at 4701 Bowfield Dr)
          if (ts !== on && distToSeg(x, y, SX0[ts]!, SY0[ts]!, SX1[ts]!, SY1[ts]!) <= dOn + 1e-7) on = ts;
          const tdx = SX1[ts]! - SX0[ts]!, tdy = SY1[ts]! - SY0[ts]!;
          const dx = SX1[on]! - SX0[on]!, dy = SY1[on]! - SY0[on]!, len = hyp(dx, dy) || 1;
          // (that side, as a side of the stretch the corner is on)
          const probe = -tdy * (tx - SX0[ts]!) + tdx * (ty - SY0[ts]!);
          let side = (probe >= 0 ? 1 : -1) * ((-tdy * -dy + tdx * dx) >= 0 ? 1 : -1);
          // a sliver along a wall (where the cells cut the wall's line a hair from its own points) has no inside to
          // speak of: its corners all take one side, the first one found, so its tops lie flat and the face beside it
          // spans the step
          if (thin) {
            if (thinX || thinY) side = (-dy * thinX + dx * thinY) >= 0 ? 1 : -1;
            else { thinX = -dy / len * side; thinY = dx / len * side; }
          }
          let nx = -dy / len * side, ny = dx / len * side;
          // (the reads 20 in off are made only where they are needed: the step is found within 2 in of the line nearly
          // everywhere)
          let far = NaN, other = NaN;
          const sides = (): void => { if (far !== far) { far = read(x + nx * WALL_READ_M, y + ny * WALL_READ_M); other = read(x - nx * WALL_READ_M, y - ny * WALL_READ_M); } };
          // (at a sharp bend of the wall (over 45 degrees), the corner on both stretches, the way square to one stretch
          // can run out across the other: there it is read near the line along the way into the piece)
          if (Math.min(hyp(x - SX0[on]!, y - SY0[on]!), hyp(x - SX1[on]!, y - SY1[on]!)) < WALL_ON_M) {
            const sideOf = (s: number, px: number, py: number) => (SX1[s]! - SX0[s]!) * (py - SY0[s]!) - (SY1[s]! - SY0[s]!) * (px - SX0[s]!) >= 0;
            for (const s of walls) {
              if (s === on || distToSeg(x, y, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) >= WALL_ON_M) continue;
              const ux = SX1[s]! - SX0[s]!, uy = SY1[s]! - SY0[s]!, ul = hyp(ux, uy) || 1;
              if (Math.abs(ux * dy - uy * dx) / (ul * len) > 0.7 && sideOf(s, tx, ty) !== sideOf(s, x + nx * WALL_LOCAL_M[0]!, y + ny * WALL_LOCAL_M[0]!) && cl > 1e-9) { nx = ccx / cl; ny = ccy / cl; }
              break;
            }
          }
          let h = NaN, found = false;
          // First the step where it is: the plan read 3/4 in and then 2 in to each side of the line, square to it. Where
          // the two reads differ by 3 in or more the step lies between them, and this side's read is the side. (The reads
          // 20 in off are for a step that lies further off the line than that. Where two or three walls meet they can
          // fall across another wall's step: at a corner of walls at 4701 Bowfield Dr, the read 20 in off on the high
          // side was below the low side, and a corner of the high side was drawn low.)
          const off = (x - SX0[on]!) * nx + (y - SY0[on]!) * ny, fx = x - nx * off, fy = y - ny * off;
          let own = NaN;
          // (a corner on the line takes what another corner on the line at the same point read square to the same stretch
          // on the same side: the same reads)
          // (a stretch of wall shorter than 4 in whose line, run on, misses the piece's middle says little of the piece's
          // side: where the plan's step leaves the wall at its end for the outline of a lot, a piece between the two
          // lay on the far side of the stretch's line and the near side of the step. Its corner is read again toward
          // the piece's middle, below, and its side is its own, not shared with the other corners at the point:
          // 0 Union Hill Rd, a lawn sloped 10 in off the plan from a corner that took the low side of a 21 in wall)
          const tOn = ((pCx.a[p]! - SX0[on]!) * dx + (pCy.a[p]! - SY0[on]!) * dy) / (len * len);
          const shortEnd = len < SHORT_STRETCH_M && (tOn < 0 || tOn > 1) && cl > len;
          const same = dOn < WALL_ON_M && !shortEnd ? wallSide.get(v) : undefined;
          if (same && same[0] === on && same[1] === side && same[2] === nx && same[3] === ny) { CH[c] = same[4]; CK[c] = 3; continue; }
          if (dOn >= WALL_ON_M) { const nd = VN.a[v]!; own = nd >= 0 && !onEdge[nd] ? node(nd % NXP, Math.floor(nd / NXP)) : oneRead(c); }
          for (const d of WALL_LOCAL_M) {
            const r = off > d && own === own ? own : read(fx + nx * Math.max(d, off), fy + ny * Math.max(d, off)), o = read(fx - nx * d, fy - ny * d);
            if (Math.abs(r - o) >= WALL_LOCAL_STEP_M) { h = r; found = true; break; }
          }
          // (a corner off the line keeps its own reading where that is this side's)
          if (!found && dOn >= WALL_ON_M) {
            sides();
            if (Math.abs(own - far) < Math.abs(own - other)) { h = own; found = true; }
          }
          if (!found) {
            sides(); h = far;
            for (const d of WALL_NEAR_M) {
              const r = read(x + nx * d, y + ny * d);
              if (Math.abs(r - far) < Math.abs(r - other)) { h = r; break; }
            }
          }
          if (shortEnd) {
            const g = Math.min(cl / 2, WALL_BESIDE_M) / cl, toward = read(x + ccx * g, y + ccy * g), across = read(fx - nx * WALL_LOCAL_M[0]!, fy - ny * WALL_LOCAL_M[0]!);
            if (Math.abs(toward - across) + WALL_LOCAL_STEP_M < Math.abs(toward - h)) h = across;
          } else if (dOn < WALL_ON_M) wallSide.set(v, [on, side, nx, ny, h]);
          CH[c] = h; CK[c] = 3;
          continue;
        }
      }
      if (creases) {
        // on a crease the plan bends and does not step: every piece round the point takes the plan at the point itself
        let on = false, other = false;
        for (const s of creases) if (distToSeg(x, y, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) < SNAP_M) { if (sRegion[s] === -1) on = true; else other = true; }
        if (on && !other) {
          let h = atPoint.get(v);
          if (h === undefined) { h = read(x, y); atPoint.set(v, h); }
          CH[c] = h; CK[c] = 3;
          continue;
        }
      }
      const e = rg?.exact ? rg.exact(x, y) : null;
      if (e != null && Number.isFinite(e)) {
        CH[c] = e; CK[c] = 1;
        if (opts.checkShortcuts) {
          const g = twoReads(c), off = Math.abs(g - e);
          shortcutChecks++;
          if (off > shortcutWorst) shortcutWorst = off;
          if (off > SHORTCUT_TOL_M) { shortcutMisses++; const k = rg!.owner.split(':')[0]!; shortcutMissesBy[k] = (shortcutMissesBy[k] ?? 0) + 1; CH[c] = g; CK[c] = 3; }
        }
        continue;
      }
      const nd = VN.a[v]!;
      if (nd >= 0 && !onEdge[nd]) { CH[c] = node(nd % NXP, Math.floor(nd / NXP)); continue; }
      // (read twice and carried to the line, once a side: read once 3/4 in inside, on a 3:1 slope each side was 1/4 in
      // off the plan at the line, and where the two sides fell within 3/16 in of each other they were welded so)
      const shared = sameSide(c, p, v);
      if (shared >= 0) { CH[c] = CH[shared]!; CS[c] = CS[shared]!; TWO[c] = TWO[shared]!; } else CH[c] = sideRead(c);
      CK[c] = 2;
    }
  }
};
const cornerHeights = (): void => { for (let p = 0; p < NP; p++) cornerPiece(p); };
// ---- one height per side. The corners round a point within 3/16 in of each other are one height (the highest
// priority's: paving and pads are what was designed, the lawn ties to them); further apart they stay apart and a face
// is drawn between them.
// A piece's top never stands on end: the plan steps only on lines, and a piece lies between them. A corner read just
// inside its piece can still fall across the plan's step where the step runs a hair inside the outline (468 Ponder
// Pl, where the court meets the street 4 ft 3 in below it: a corner 1/32 in inside the court read the street, and the
// court's and the gutter's tops rose 4 ft 3 in across 5/8 in). A corner further off the plan at the piece's middle than
// a 1:1 slope and 3 in allow is read again on the way to the middle, where it is on the piece's own side of the step.
// It is counted: the plan's step lies off its line there.
const steepPiece = (p: number): void => {
  {
    if (pIn.a[p]! < THIN_M || !leafCut.a[pLeaf.a[p]!] || cellWalls[pLeaf.a[p]!]) return;
    const r = pRegion.a[p]!, rg = r < 0 ? undefined : regions[r]!.r;
    if (rg?.flat) return;
    // (only a piece whose corners disagree by more than that is looked at: it costs a read)
    let steep = false, lo = Infinity, hi = -Infinity;
    for (let c = pStart.a[p]!; c < pStart.a[p + 1]!; c++) { if (CH[c]! < lo) lo = CH[c]!; if (CH[c]! > hi) hi = CH[c]!; }
    if (hi - lo > ON_END_M) for (let c = pStart.a[p]!; c < pStart.a[p + 1]! && !steep; c++) for (let o = c + 1; o < pStart.a[p + 1]!; o++) {
      if (Math.abs(CH[c]! - CH[o]!) > ON_END_M + hyp(VX.a[CV.a[c]!]! - VX.a[CV.a[o]!]!, VY.a[CV.a[c]!]! - VY.a[CV.a[o]!]!)) { steep = true; break; }
    }
    if (!steep) return;
    let zc = NaN;
    for (let c = pStart.a[p]!; c < pStart.a[p + 1]!; c++) {
      if (CK[c] !== 2) continue;
      const v = CV.a[c]!, dx = pCx.a[p]! - VX.a[v]!, dy = pCy.a[p]! - VY.a[v]!, d = hyp(dx, dy);
      if (zc !== zc) zc = read(pCx.a[p]!, pCy.a[p]!);
      const allow = (f: number) => ON_END_M + (1 - f) * d;
      if (Math.abs(CH[c]! - zc) <= allow(0)) continue;
      let h = zc;
      for (const f of [0.25, 0.5]) { const z = read(VX.a[v]! + dx * f, VY.a[v]! + dy * f); if (Math.abs(z - zc) <= allow(f)) { h = z; break; } }
      offLine++;
      offLineWorst = Math.max(offLineWorst, Math.abs(CH[c]! - h));
      if (offLineAt.length < 400) offLineAt.push([Math.round(VX.a[v]! * 100) / 100, Math.round(VY.a[v]! * 100) / 100, Math.round(Math.abs(CH[c]! - h) / IN_M * 10) / 10, ...cellOf(pLeaf.a[p]!)]);
      CH[c] = h;
    }
  }
};
const steepPieces = (): void => { for (let p = 0; p < NP; p++) steepPiece(p); };
// A sliver of one finish (two outlines a hair apart, 451 Ponder Pl's court against the street laid beside it) has no
// inside to read: read at its corners, its top stood on end between the two sides' heights, a slope of up to 8 in across
// 1/32 in. Each corner read inside it takes, instead, the height of a piece of its own finish with some width that
// shares the point, or else that of its own nearest corner that has one: the sliver lies flat with its finish, and the
// face beside it spans the plan's step.
const sliverPiece = (p: number): void => {
  {
    if (pIn.a[p]! >= THIN_M || pRegion.a[p]! < 0 || cellWalls[pLeaf.a[p]!]) return;
    const c0 = pStart.a[p]!, c1 = pStart.a[p + 1]!, own = new Float64Array(c1 - c0).fill(NaN), any = new Float64Array(c1 - c0).fill(NaN);
    let anyOwn = false;
    for (let c = c0; c < c1; c++) {
      if (CK[c] !== 2) continue;
      const v = CV.a[c]!;
      let at = NaN;
      for (let k = vStart[v]!; k < vStart[v + 1]!; k++) {
        const o = vCorner[k]!, q = cPoly[o]!;
        if (q === p || pIn.a[q]! < THIN_M) continue;
        if (pRegion.a[q] === pRegion.a[p]) { own[c - c0] = CH[o]!; anyOwn = true; break; }
        // (else the piece beside it with width whose height there is nearest the plan at the point)
        if (at !== at) at = read(VX.a[v]!, VY.a[v]!);
        if (any[c - c0] !== any[c - c0] || Math.abs(CH[o]! - at) < Math.abs(any[c - c0]! - at)) any[c - c0] = CH[o]!;
      }
    }
    for (let c = c0; c < c1; c++) {
      if (CK[c] !== 2) continue;
      if (own[c - c0] === own[c - c0]) { CH[c] = own[c - c0]!; CK[c] = 4; continue; }
      // A corner of a sliver with no piece of its own finish there (a thread of the parcel's lawn between its edge and a
      // yard's line laid 1/64 in inside it) takes the height of the pieces beside it there. Read inside itself, it was
      // read half way to its middle, which can lie a yard along it; given its own finish's height at its nearest corner
      // that has one, it took a height from a yard away. Either way it stood off both sides (2 1/2 in slits at 2400 W
      // Heiman St).
      if (any[c - c0] === any[c - c0] || !anyOwn) { if (any[c - c0] === any[c - c0]) { CH[c] = any[c - c0]!; CK[c] = 4; } continue; }
      let best = Infinity;
      for (let o = c0; o < c1; o++) {
        if (own[o - c0] !== own[o - c0]) continue;
        const d = hyp(VX.a[CV.a[o]!]! - VX.a[CV.a[c]!]!, VY.a[CV.a[o]!]! - VY.a[CV.a[c]!]!);
        if (d < best) { best = d; CH[c] = own[o - c0]!; CK[c] = 4; }
      }
    }
  }
};
const sliverHeights = (): void => { for (let p = 0; p < NP; p++) sliverPiece(p); };
// Beside a wall a piece's top never stands on end either. A corner on or by the wall's line takes one side of the step
// or the other, read square to the line; where the line bends sharply, or the plan's step lies a fraction of an inch
// off it (the plan keeps its readings in 1 cm squares, so its step is ragged by that much), a corner can take the far
// side (8 in slits at a bend of a wall's line, 25 in tops on end, at 4701 Bowfield Dr). So a piece whose corners
// disagree by more than a 1:1 slope and 3 in allow is read at its middle, and each of its corners
// takes, of the heights the pieces round its point have there (one on each side of the step), the one nearest that.
const wallPiece = (p: number): void => {
  {
    // (only a piece under about 4 in across: a wider one is read as the wall's sides where the plan steps up to 20 in off
    // the line, the face at the line, and that is kept)
    if (!cellWalls[pLeaf.a[p]!] || pIn.a[p]! < THIN_M || pIn.a[p]! >= WALL_PIECE_MAX_M) return;
    const c0 = pStart.a[p]!, c1 = pStart.a[p + 1]!;
    let steep = false, lo = Infinity, hi = -Infinity;
    for (let c = c0; c < c1; c++) { if (CH[c]! < lo) lo = CH[c]!; if (CH[c]! > hi) hi = CH[c]!; }
    if (hi - lo > ON_END_M) for (let c = c0; c < c1 && !steep; c++) for (let o = c + 1; o < c1; o++) {
      if (Math.abs(CH[c]! - CH[o]!) > ON_END_M + hyp(VX.a[CV.a[c]!]! - VX.a[CV.a[o]!]!, VY.a[CV.a[c]!]! - VY.a[CV.a[o]!]!)) { steep = true; break; }
    }
    if (!steep) return;
    // (a piece under 1/2 in across is too narrow for its middle to lie clear of the plan's ragged step: the height most
    // of its corners have is taken instead)
    let zc: number;
    if (pIn.a[p]! >= WALL_PIECE_MIN_M) zc = read(pCx.a[p]!, pCy.a[p]!);
    else { const hs: number[] = []; for (let c = c0; c < c1; c++) hs.push(CH[c]!); hs.sort((a, b) => a - b); zc = hs[(hs.length - 1) >> 1]!; }
    for (let c = c0; c < c1; c++) {
      const v = CV.a[c]!;
      let best = CH[c]!;
      for (let k = vStart[v]!; k < vStart[v + 1]!; k++) { const o = vCorner[k]!; if (Math.abs(CH[o]! - zc) < Math.abs(best - zc)) best = CH[o]!; }
      if (Math.abs(CH[c]! - zc) - Math.abs(best - zc) > ON_END_M) { CH[c] = best; wallReread++; }
    }
  }
};
const wallPieces = (): void => { for (let p = 0; p < NP; p++) wallPiece(p); };
// A sliver along a wall (a piece under about 1/16 in across, cut between the wall's line and a lattice line, an outline
// or the run of a line past its bend, a hair from it) has no inside to read: it lies flat with the piece beside its
// longest edge, taking at each corner that piece's height there (or, where that piece has no corner there, the height
// of the pieces round the point nearest that piece's), and the face beside its other edge spans the plan's step. Read
// corner by corner, a sliver where the line bends sharply took one side at one corner and the other side at the next,
// and stood on end over the wall's face (12 3/4 in slits at 4701 Bowfield Dr); read just inside itself, a corner took a
// height from neither side (1/2 in slits at 4701 Bowfield Dr and 2400 W Heiman St).
const sliversAlong = (): void => {
  {
    // (any sliver, beside a wall or not: two outlines a hair apart, two paths' outlines 1/250 in apart at 2400 W Heiman St)
    /** the last piece of a cut cell with the edge from a to b, or undefined */
    const edgeOwner = { get: (a: number, b: number): number | undefined => {
      let q = -1;
      for (let k = vStart[a]!; k < vStart[a + 1]!; k++) {
        const c = vCorner[k]!, o = cPoly[c]!;
        if (o > q && leafCut.a[pLeaf.a[o]!] && CV.a[pStart.a[o]! + (c - pStart.a[o]! + 1) % (pStart.a[o + 1]! - pStart.a[o]!)] === b) q = o;
      }
      return q < 0 ? undefined : q;
    } };
    for (let p = 0; p < NP; p++) {
      if (pIn.a[p]! >= THIN_M || !leafCut.a[pLeaf.a[p]!] || pRegion.a[p]! >= 0 && regions[pRegion.a[p]!]!.r.emit === false) continue;
      const c0 = pStart.a[p]!, c1 = pStart.a[p + 1]!, m = c1 - c0;
      // the piece with width across the sliver's longest edge that is not on the wall's line (across the wall's line is the
      // step, and the sliver is on the other side of it from the piece there: a sliver in the bend of a wall's line, between
      // the next stretch and the run of the last past the bend, took the far side's height and stood on end, 5 1/2 in at
      // 4701 Bowfield Dr)
      let side = -1, longest = 0, ea = -1, eb = -1;
      const walls = cellWalls[pLeaf.a[p]!] ?? [];
      const onWall = (a: number, b: number): boolean => {
        const mx = (VX.a[a]! + VX.a[b]!) / 2, my = (VY.a[a]! + VY.a[b]!) / 2;
        for (const s of walls) if (distToSeg(mx, my, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) < WALL_ON_M && distToSeg(VX.a[a]!, VY.a[a]!, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) < WALL_ON_M) return true;
        return false;
      };
      for (let k = 0; k < m; k++) {
        const a = CV.a[c0 + k]!, b = CV.a[c0 + (k + 1) % m]!, q = edgeOwner.get(b, a), l = hyp(VX.a[b]! - VX.a[a]!, VY.a[b]! - VY.a[a]!);
        if (q !== undefined && q !== p && pIn.a[q]! >= THIN_M && l > longest && !onWall(a, b)) { longest = l; side = q; ea = a; eb = b; }
      }
      if (side < 0) continue;
      const at = (v: number): number => { for (let c = pStart.a[side]!; c < pStart.a[side + 1]!; c++) if (CV.a[c] === v) return CH[c]!; return NaN; };
      const ref = (at(ea) + at(eb)) / 2;
      const ax = VX.a[ea]!, ay = VY.a[ea]!, edx = VX.a[eb]! - ax, edy = VY.a[eb]! - ay, el2 = edx * edx + edy * edy;
      for (let c = c0; c < c1; c++) {
        const v = CV.a[c]!, own = at(v);
        if (own === own) { CH[c] = own; continue; }
        // A corner lying on that edge (a sliver whose outline folds back onto its own long edge: two outlines 1/100 in
        // apart at 2400 W Heiman St) takes that piece's height there, along the edge: the piece's edge runs straight past
        // it, and at another height the two left a slit of 1/5 in between them.
        const t = ((VX.a[v]! - ax) * edx + (VY.a[v]! - ay) * edy) / (el2 || 1);
        if (t > 0 && t < 1 && Math.abs((VX.a[v]! - ax) * edy - (VY.a[v]! - ay) * edx) < VERTEX_SNAP_M * Math.sqrt(el2)) { CH[c] = at(ea) + (at(eb) - at(ea)) * t; continue; }
        let best = CH[c]!;
        for (let k = vStart[v]!; k < vStart[v + 1]!; k++) { const o = vCorner[k]!; if (cPoly[o] !== p && Math.abs(CH[o]! - ref) < Math.abs(best - ref)) best = CH[o]!; }
        CH[c] = best;
      }
    }
  }
};
// (a finish something else draws, a curb's top most often, never gives its height to the finish drawn beside it: the
// gutter's edge took the height of the ground behind the curb wherever that was within 3/16 in of the paving, and the
// curb, 6 in over the gutter's edge, stood 5.8 to 6.2 in over the paving at 468 Ponder Pl)
const prio = (c: number): number => { const r = pRegion.a[cPoly[c]!]!; return r < 0 ? -Infinity : regions[r]!.r.emit === false ? -1e9 : regions[r]!.r.priority; };
/** the corners from c0 to c1 in order of height, lowest first (in place, keeping the order of corners at one height: a point has a few) */
const byHeight = (c0: number, c1: number): void => {
  for (let i = c0 + 1; i < c1; i++) {
    const c = order[i]!, h = CH[c]!;
    let j = i - 1;
    while (j >= c0 && CH[order[j]!]! > h) { order[j + 1] = order[j]!; j--; }
    order[j + 1] = c;
  }
};
const weldPoint = (v: number): void => {
  {
    const c0 = vStart[v]!, c1 = vStart[v + 1]!;
    if (c1 - c0 < 2) return;
    let lo = Infinity, hi = -Infinity;
    for (let k = c0; k < c1; k++) { const h = CH[vCorner[k]!]!; if (h < lo) lo = h; if (h > hi) hi = h; }
    if (hi === lo) return;
    byHeight(c0, c1);
    // where the plan steps here, each side is checked for a step lying a hair off the line (offLineCheck)
    if (hi - lo > ON_END_M) { for (let k = c0; k < c1; k++) if (OWN[order[k]!]) offLineCheck(order[k]!); byHeight(c0, c1); }
    // Sides read 3/4 in inside their pieces that differ by more than 1/32 in and no more than 1 in are a slope read at
    // two places as often as a step: the point is read at itself, and each such side within 3/8 in of that (what a 2:1
    // slope makes across 3/4 in) is the plan at the point. A side further off is a step, and keeps its own reading.
    // (Before, both sides were read twice more and carried to the line: 25,000 reads at 4701 Bowfield Dr.)
    let unsure = false;
    for (let k = c0 + 1; k < c1 && !unsure; k++) {
      const gap = CH[order[k]!]! - CH[order[k - 1]!]!;
      unsure = gap > WELD_FLAT_M && gap <= TWO_READ_MAX_M && (CK[order[k]!] === 2 || CK[order[k - 1]!] === 2);
    }
    if (unsure) {
      const at = read(VX.a[v]!, VY.a[v]!);
      for (let k = c0; k < c1; k++) { const c = order[k]!; if (CK[c] === 2 && Math.abs(CH[c]! - at) <= SLOPE_READ_M) CH[c] = at; }
      byHeight(c0, c1);
    }
    for (let k = c0; k < c1;) {
      let e = k + 1, best = order[k]!;
      // (where the plan bends within the 4 in of the two reads, carrying them to the line is out by up to what the
      // slope makes between them: a difference no larger than that is the slope, not a step)
      // (two reads of one side of a wall, square to the two stretches that meet at a bend, differ by what the slope
      // makes between them: within 1/2 in they are one side, the wall's steps being 4 in and more. 1/4 in apart, the
      // two pieces beside such a corner were left a hair apart with a face of 1/4 in between them.)
      while (e < c1 && CH[order[e]!]! - CH[order[e - 1]!]! <= Math.max(weld + Math.max(CS[order[e]!]!, CS[order[e - 1]!]!), CK[order[e]!] === 3 && CK[order[e - 1]!] === 3 ? WALL_WELD_M : 0)) { if (prio(order[e]!) > prio(best)) best = order[e]!; e++; }
      const h = CH[best]!;
      for (let q = k; q < e; q++) CH[order[q]!] = h;
      k = e;
    }
  }
};
const weldPoints = (): void => { for (let v = 0; v < NV; v++) weldPoint(v); };
const group = (owner: string, slot: string, color: readonly number[], face: boolean): number => {
  let m = byColor.get(color);
  if (!m) { m = new Map(); byColor.set(color, m); }
  const ks = face ? `${owner}|${slot}|f` : `${owner}|${slot}|t`;
  let g = m.get(ks);
  if (g !== undefined) return g;
  const k = `${ks}|${color.join(',')}`;
  g = groupOf.get(k);
  if (g === undefined) { g = groups.length; groups.push({ owner, slot, color, face, verts: 0, tris: 0 }); groupOf.set(k, g); }
  m.set(ks, g);
  return g;
};
 // -1: not emitted
const groupFor = (r: number): number => {
  let g = regionGroup[r + 1]!;
  if (g === -2) {
    const rg = r < 0 ? open : regions[r]!.r;
    g = r >= 0 && regions[r]!.r.emit === false ? -1 : group(rg.owner, rg.slot, rg.color, false);
    regionGroup[r + 1] = g;
  }
  return g;
};
const drawn = (v: number, h: number, g: number, cls: number): number => {
  let slot = -1;
  for (let e = eHead[v]!; e >= 0; e = eNext.a[e]!) {
    const o = eOut.a[e]!;
    if (OZ.a[o] !== h) continue;
    if (OG.a[o] === g) return o;
    if (eCls.a[e] === cls) slot = ON.a[o]!;
  }
  if (slot < 0) { slot = NSX.n; NSX.push(0); NSY.push(0); NSZ.push(0); }
  const o = OX.n;
  OX.push(VX.a[v]!); OY.push(VY.a[v]!); OZ.push(h); OG.push(g); ON.push(slot); OU.push(VX.a[v]!); OW.push(VY.a[v]!);
  eOut.push(o); eCls.push(cls); eNext.push(eHead[v]!); eHead[v] = eOut.n - 1;
  if (g >= 0) groups[g]!.verts++;
  return o;
};
const loose = (x: number, y: number, z: number, g: number, slot: number, u: number, w: number): number => {
  const o = OX.n;
  OX.push(x); OY.push(y); OZ.push(z); OG.push(g); ON.push(slot); OU.push(u); OW.push(w);
  if (g >= 0) groups[g]!.verts++;
  return o;
};
                     // faces
const topTri = (a: number, b: number, c: number, r: number): void => {
  let ux = OX.a[b]! - OX.a[a]!, uy = OY.a[b]! - OY.a[a]!, uz = OZ.a[b]! - OZ.a[a]!, wx = OX.a[c]! - OX.a[a]!, wy = OY.a[c]! - OY.a[a]!, wz = OZ.a[c]! - OZ.a[a]!;
  if (Math.abs(ux * wy - uy * wx) <= 1e-14) return;      // no area in plan: nothing to draw
  // A triangle turned over in plan (a piece whose outline turns back by a hair, where two cut points a fraction of an
  // inch apart fall either side of the line between them) is drawn the right way up. Left out, its edges had no
  // partner and the ground beside them showed through (10 in slits beside a wall at 4701 Bowfield Dr).
  if (ux * wy - uy * wx < 0) {
    const t = b; b = c; c = t;
    let q = ux; ux = wx; wx = q; q = uy; uy = wy; wy = q; q = uz; uz = wz; wz = q;
  }
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
  TA.push(a); TB.push(b); TC.push(c); TR.push(r);
  let s = ON.a[a]!; NSX.a[s]! += nx; NSY.a[s]! += ny; NSZ.a[s]! += nz;
  s = ON.a[b]!; NSX.a[s]! += nx; NSY.a[s]! += ny; NSZ.a[s]! += nz;
  s = ON.a[c]!; NSX.a[s]! += nx; NSY.a[s]! += ny; NSZ.a[s]! += nz;
  const g = OG.a[a]!;
  if (g >= 0) groups[g]!.tris++;
};
const faceTri = (g: number, slot: number, x0: number, y0: number, z0: number, u0: number, x1: number, y1: number, z1: number, u1: number, x2: number, y2: number, z2: number, u2: number): void => {
  const nx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), ny = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
  const a = loose(x0, y0, z0, g, slot, u0, z0);
  const flip = nx * NSX.a[slot]! + ny * NSY.a[slot]! < 0;
  const b = flip ? loose(x2, y2, z2, g, slot, u2, z2) : loose(x1, y1, z1, g, slot, u1, z1);
  const c = flip ? loose(x1, y1, z1, g, slot, u1, z1) : loose(x2, y2, z2, g, slot, u2, z2);
  FA.push(a); FB.push(b); FC.push(c); groups[g]!.tris++; faceTris++;
};
/** the face between two pieces along the edge a to b: `pa`, `pb` on the left piece, `qa`, `qb` on the right; `wall`, a
 *  segment of the line it lies on, whose owner (a wall's, a pad's) then owns the face */
const face = (va: number, vb: number, pa: number, pb: number, qa: number, qb: number, rp: number, rq: number, wall: number): void => {
  const ax = VX.a[va]!, ay = VY.a[va]!, bx = VX.a[vb]!, by = VY.a[vb]!, len = hyp(bx - ax, by - ay);
  if (len < 1e-9) return;
  const P: Finish = rp < 0 ? open : regions[rp]!.r, Q: Finish = rq < 0 ? open : regions[rq]!.r;
  const leftHigher = pa - qa + pb - qb > 0, low = leftHigher ? Q : P;
  const line = wall >= 0 ? lines[sLine[wall]!] : undefined;
  if (line?.kind === 'wall' || line?.kind === 'face') wallStepMax[sLine[wall]!] = Math.max(wallStepMax[sLine[wall]!] ?? 0, Math.abs(pa - qa), Math.abs(pb - qb));
  const spec = line?.owner ? { owner: line.owner, slot: line.slot ?? low.slot, color: line.color ?? low.color }
    : ((Q.priority > P.priority ? Q.face ?? P.face : P.face ?? Q.face) ?? low);
  const g = group(spec.owner, spec.slot, spec.color, true);
  const key = P.owner < Q.owner ? `${P.owner}\n${Q.owner}` : `${Q.owner}\n${P.owner}`;
  const st = stepsBy.get(key) ?? { between: (P.owner < Q.owner ? [P.owner, Q.owner] : [Q.owner, P.owner]) as [string, string], lengthFt: 0, maxIn: 0 };
  st.lengthFt += len / FT_M; st.maxIn = Math.max(st.maxIn, Math.abs(pa - qa) / IN_M, Math.abs(pb - qb) / IN_M);
  stepsBy.set(key, st);
  // it is seen from the lower side: the normal points that way (the right of a to b when the left piece is higher)
  const rx = (by - ay) / len, ry = -(bx - ax) / len;
  const quad = (x0: number, y0: number, p0: number, q0: number, u0: number, x1: number, y1: number, p1: number, q1: number, u1: number): void => {
    const s = NSX.n, sign = p0 - q0 + p1 - q1 > 0 ? 1 : -1;
    NSX.push(rx * sign); NSY.push(ry * sign); NSZ.push(0);
    if (p0 !== q0) faceTri(g, s, x0, y0, p0, u0, x1, y1, p1, u1, x0, y0, q0, u0);
    if (p1 !== q1) faceTri(g, s, x1, y1, p1, u1, x1, y1, q1, u1, x0, y0, q0, u0);
  };
  const da = pa - qa, db = pb - qb;
  if (da * db < 0) {
    // the two sides cross along the edge: two faces, one seen from each side
    const t = da / (da - db), mx = ax + (bx - ax) * t, my = ay + (by - ay) * t, mz = pa + (pb - pa) * t;
    quad(ax, ay, pa, qa, 0, mx, my, mz, mz, len * t); quad(mx, my, mz, mz, len * t, bx, by, pb, qb, len);
  } else quad(ax, ay, pa, qa, 0, bx, by, pb, qb, len);
};
const waitingAt = (a: number, b: number, state: number): number => {
  for (let e = wHead[a]!; e >= 0; e = wNext.a[e]!) if (wEnd.a[e] === b && wState.a[e] === state) return e;
  return -1;
};
const wait = (ca: number, a: number, b: number): void => {
  const first = waitingAt(a, b, 0) < 0;
  let tw = -1;
  if (!first) for (let e = wHead[a]!; e >= 0; e = wNext.a[e]!) if (wEnd.a[e] === b && wTw.a[e]! >= 0) { tw = wTw.a[e]!; break; }
  if (!first && tw < 0) tw = wTwN++;
  wC.push(ca); wEnd.push(b); wState.push(first ? 0 : 1); wOrd.push(first ? wOrdN++ : -1); wTw.push(first ? -1 : tw); wSeq.push(wC.n);
  wNext.push(wHead[a]!); wHead[a] = wC.n - 1;
};
const stepIn = (ax: number, ay: number, za: number, bx: number, by: number): number => {
  let lo = 0, hi = 1, zl = za, zh = read(bx, by);
  const len = hyp(bx - ax, by - ay);
  while ((hi - lo) * len > STEP_WITHIN_M) {
    const t = (lo + hi) / 2, zm = read(ax + (bx - ax) * t, ay + (by - ay) * t);
    if (Math.abs(zm - zl) > Math.abs(zh - zm)) { hi = t; zh = zm; } else { lo = t; zl = zm; }
  }
  stepAt = (1 - lo) * len;
  return Math.abs(zh - zl);
};
const turn = (a: number, b: number, c: number): number => (OX.a[b]! - OX.a[a]!) * (OY.a[c]! - OY.a[a]!) - (OY.a[b]! - OY.a[a]!) * (OX.a[c]! - OX.a[a]!);
/** The outline in `ear` (places in `ids`) clipped corner by corner, shortest cut first, never across three points in
 *  a line where it can be helped. What is left when no corner will clip (three or more points in a line, a hair out
 *  of true) is fanned: left undrawn, its edges had no partner and the ground beside them showed through. */
const clip = (r: number): void => {
  while (ear.length > 3) {
    let best = -1, short = Infinity;
    // (the cut must not run along the piece's own edge past a point lying on it: that point has its own
    // height, and a triangle laid straight past it leaves a slit. If no corner is free of that, any will do.)
    for (let strict = 1; strict >= 0 && best < 0; strict--) for (let k = 0; k < ear.length; k++) {
      const n = ear.length, a = ids[ear[(k + n - 1) % n]!]!, b = ids[ear[k]!]!, c = ids[ear[(k + 1) % n]!]!;
      if (turn(a, b, c) <= 1e-12) continue;
      const d = (OX.a[c]! - OX.a[a]!) ** 2 + (OY.a[c]! - OY.a[a]!) ** 2;
      if (strict) {
        const along = SNAP_M * Math.sqrt(d);
        if (turn(ids[ear[(k + n - 2) % n]!]!, a, c) <= along || turn(a, c, ids[ear[(k + 2) % n]!]!) <= along) continue;
      }
      if (d < short) { short = d; best = k; }
    }
    if (best < 0) break;
    topTri(ids[ear[(best + ear.length - 1) % ear.length]!]!, ids[ear[best]!]!, ids[ear[(best + 1) % ear.length]!]!, r);
    ear.splice(best, 1);
  }
  for (let e = 1; e + 1 < ear.length; e++) topTri(ids[ear[0]!]!, ids[ear[e]!]!, ids[ear[e + 1]!]!, r);
};
const emitLeaf = (l: number): void => {
  {
    leafTri[l] = TA.n;
    const li = leaves.a[l * 3]!, lj = leaves.a[l * 3 + 1]!, ln = leaves.a[l * 3 + 2]!;
    for (let p = leafPoly[l]!; p < leafPoly[l + 1]!; p++) {
      const c0 = pStart.a[p]!, m = pStart.a[p + 1]! - c0, r = pRegion.a[p]!, rg = r < 0 ? undefined : regions[r]!.r, g = groupFor(r), cls = rg ? rg.heightClass : 0;
      if (m > ids.length) { ids = new Int32Array(m * 2); straight = new Uint8Array(m * 2); }
      let taken = false;
      for (let k = 0; k < m; k++) { ids[k] = drawn(CV.a[c0 + k]!, CH[c0 + k]!, g, cls); if (!CO.a[c0 + k]) taken = true; }
      // A corner on a straight run of the piece's outline (a cut along the line of an edge that ends inside the cell
      // lays a corner on the run of the piece beside it) is no corner to fan from or to fan to: a triangle from it
      // has no area, and the fan's next triangle runs straight past it and past its height (0.14 in slits at a curb's
      // corner, 468 Ponder Pl). Such a piece is clipped corner by corner, as one that took in points is.
      for (let k = 0; k < m; k++) {
        const a = CV.a[c0 + (k + m - 1) % m]!, b = CV.a[c0 + k]!, c = CV.a[c0 + (k + 1) % m]!;
        const ex = VX.a[c]! - VX.a[a]!, ey = VY.a[c]! - VY.a[a]!, cross = ex * (VY.a[b]! - VY.a[a]!) - ey * (VX.a[b]! - VX.a[a]!);
        const flat = cross * cross <= SNAP_M * SNAP_M * (ex * ex + ey * ey);
        straight[k] = flat ? 1 : 0;
        if (flat) taken = true;
      }
      const whole = !leafCut.a[l];
      // A piece whose outline passes one point twice (two cut lines a hair apart that meet again: an outline that runs
      // out along one and back along the other) is clipped as the loops it is made of, each on its own; a loop of two
      // points has no area and nothing to draw. Clipped whole, its cuts crossed the loops and left edges with no
      // partner (3 3/4 in slits at a driveway's edge, 2400 W Heiman St).
      let pinched = false;
      let bulge = NaN;
      for (let k = 1; k < m && !pinched; k++) for (let o = 0; o < k; o++) if (CV.a[c0 + k] === CV.a[c0 + o]) { pinched = true; break; }
      if (!pinched && (ln === 1 || (leafCut.a[l] && ln <= BN)) && !rg?.flat && !rg?.exact && pIn.a[p]! >= BULGE_MIN_M && (!opts.fine || opts.fine(pCx.a[p]!, pCy.a[p]!))) {
        let sum = 0, n = 0;
        for (let k = 0; k < m; k++) if (CO.a[c0 + k]) { sum += CH[c0 + k]!; n++; }
        const z = read(pCx.a[p]!, pCy.a[p]!);
        let off = n ? Math.abs(z - sum / n) : 0;
        // (a piece of four corners is drawn as two triangles on one diagonal or the other, and on a saddle the middle of
        // either can be off where the mean of the four is not: 1 1/4 in on a rolling plan beside a lot line)
        if (m === 4 && n === 4) off = Math.max(off, Math.min(Math.abs(z - (CH[c0]! + CH[c0 + 2]!) / 2), Math.abs(z - (CH[c0 + 1]! + CH[c0 + 3]!) / 2)));
        // (beside a wall, a piece whose middle is within 4 in of the wall's line is drawn from its corners, which read
        // the wall's sides: the plan's step runs ragged by up to an inch either side of the line, and the middle of a
        // narrow piece can fall across it. It is only checked.)
        // (nor where its middle is 6 in or more off its corners: the plan steps inside it, on no line, and the middle can
        // lie on either side of that step)
        let clear = !cellWalls[l] || off <= UNEXPLAINED_M;
        if (clear) for (const s of cellWalls[l] ?? []) if (distToSeg(pCx.a[p]!, pCy.a[p]!, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) < WALL_MIDDLE_M) { clear = false; break; }
        if (off > tol && clear) bulge = z;
        // The plan steps 6 in or more inside a 3.3 ft piece, on no line the mesh was given (a step with no wall, or one
        // that leaves its wall's line): a defect of the plan, listed in stats.steps with where it is.
        // (and halfway from the middle to each corner, where the middle is off: a step that passes between the middle
        // and a corner, 12 in at the parcel's edge at 4701 Bowfield Dr, leaves the middle near the corners' plane)
        // A middle that is off by 1 in or more but less than that is looked at on the way to each corner: where the plan is more than
        // 2 in off straight halfway there, the plan's step between them is found, and a step of 6 in or more within 1/4 in
        // is one (a step of 12 in at the parcel's edge at 4701 Bowfield Dr left the middle near the corners' plane).
        let worst = off;
        if (off > 2 * tol && off <= UNEXPLAINED_M) for (let k = 0; k < m && worst <= UNEXPLAINED_M; k++) {
          if (!CO.a[c0 + k]) continue;
          const v = CV.a[c0 + k]!;
          if (Math.abs(read((pCx.a[p]! + VX.a[v]!) / 2, (pCy.a[p]! + VY.a[v]!) / 2) - (z + CH[c0 + k]!) / 2) <= STEP_LOOK_M) continue;
          const jump = stepIn(pCx.a[p]!, pCy.a[p]!, z, VX.a[v]!, VY.a[v]!);
          // (a wall's step found within 2 in of a corner the wall's side was read for is the wall's, a hair off its line)
          if (CK[c0 + k] !== 3 || stepAt > WALL_BESIDE_M) worst = Math.max(worst, jump);
        }
        if (worst > UNEXPLAINED_M) { const off = worst; noLine++; noLineWorst = Math.max(noLineWorst, off); if (noLineAt.length < 400) noLineAt.push([Math.round(pCx.a[p]! * 100) / 100, Math.round(pCy.a[p]! * 100) / 100, Math.round(off / IN_M * 10) / 10, ...cellOf(l)]); }
      }
      if (pinched) {
        loop.length = 0;
        for (let k = 0; k <= m; k++) {
          const v = CV.a[c0 + (k % m)]!, at = loop.findIndex(o => CV.a[c0 + o] === v);
          if (at < 0) { loop.push(k); continue; }
          ear.length = 0;
          for (const o of loop.splice(at + 1)) ear.push(o);
          ear.unshift(loop[at]!);
          if (ear.length >= 3) clip(r);
        }
      } else if (bulge === bulge) {
        // A piece of a cell at the least size (3.3 ft), or of a cut cell (a cut cell is split only for the plan's bends on
        // one side of its lines, so its pieces can lie up to 6.6 ft across), whose middle the plan holds more than 1/2 in off the plane of its
        // corners (a tie-in slope that bends inside one lattice square, beside a wall the plan steps along: up to 13 in
        // off at 4701 Bowfield Dr) is fanned from its middle at the plan's height there. Every edge of its outline is
        // still an edge of one of its triangles, so it meets the pieces round it as before.
        const sl = NSX.n;
        NSX.push(0); NSY.push(0); NSZ.push(0);
        const mid = loose(pCx.a[p]!, pCy.a[p]!, bulge, g, sl, pCx.a[p]!, pCy.a[p]!);
        for (let k = 0; k < m; k++) topTri(mid, ids[k]!, ids[(k + 1) % m]!, r);
      } else if (!taken) {
        let q = 0;
        // a whole cell takes the diagonal that fits the plan at its middle
        if (whole && ln >= 2 && !rg?.flat && !rg?.exact) {
          const mid = node(li + ln / 2, lj + ln / 2);
          if (Math.abs(mid - (CH[c0 + 1]! + CH[c0 + 3]!) / 2) < Math.abs(mid - (CH[c0]! + CH[c0 + 2]!) / 2)) q = 1;
        }
        for (let e = 1; e + 1 < m; e++) topTri(ids[q]!, ids[(q + e) % m]!, ids[(q + e + 1) % m]!, r);
      } else {
        // A corner whose two edges took in no point fans a whole cell without a flat triangle. A piece of a cut cell 1 in
        // wide or more is clipped instead, shortest cut first: fanned from one corner, a strip 4 in wide along a line took
        // triangles from its far corner to two points on the line, needles that stood steeper than the plan either side.
        let q = -1;
        if (whole || pIn.a[p]! < CLIP_MIN_M) for (let k = 0; k < m && q < 0; k++) if (CO.a[c0 + k] && CO.a[c0 + (k + 1) % m] && CO.a[c0 + (k + m - 1) % m] && !straight[k] && !straight[(k + 1) % m] && !straight[(k + m - 1) % m]) q = k;
        if (q >= 0) for (let e = 1; e + 1 < m; e++) topTri(ids[q]!, ids[(q + e) % m]!, ids[(q + e + 1) % m]!, r);
        else if (whole && ln >= 2 && !rg?.flat && !rg?.exact) {
          // a whole cell with points on every side is fanned from its middle, where the plan has been read
          const cx = pCx.a[p]!, cy = pCy.a[p]!, s = NSX.n;
          NSX.push(0); NSY.push(0); NSZ.push(0);
          const mid = loose(cx, cy, node(li + ln / 2, lj + ln / 2), g, s, cx, cy);
          for (let k = 0; k < m; k++) topTri(mid, ids[k]!, ids[(k + 1) % m]!, r);
        } else {
          // anything else is clipped corner by corner
          ear.length = 0;
          for (let k = 0; k < m; k++) ear.push(k);
          clip(r);
        }
      }
      // each edge meets the piece on its other side: at the same two heights, or with a face between
      for (let k = 0; k < m; k++) {
        const ca = c0 + k, cb = c0 + (k + 1) % m, a = CV.a[ca]!, b = CV.a[cb]!;
        const met = waitingAt(b, a, 0);
        if (met < 0) { wait(ca, a, b); continue; }
        const other = wC.a[met]!;
        wState.a[met] = 2;
        // (the last edge queued behind it waits in its place)
        let next = -1;
        for (let e = wHead[b]!; e >= 0; e = wNext.a[e]!) if (wEnd.a[e] === a && wState.a[e] === 1 && (next < 0 || wSeq.a[e]! > wSeq.a[next]!)) next = e;
        if (next >= 0) { wState.a[next] = 0; wOrd.a[next] = wOrd.a[met]!; }
        const q = cPoly[other]!, q0 = pStart.a[q]!, qm = pStart.a[q + 1]! - q0, oa = q0 + (other - q0 + 1) % qm;   // `other` starts at b, `oa` is at a
        const pa = CH[ca]!, pb = CH[cb]!, qa = CH[oa]!, qb = CH[other]!, rq = pRegion.a[q]!;
        if (rq !== r) {
          if (g === -1 && groupFor(rq) !== -1) rims.push(r, VX.a[a]!, VY.a[a]!, qa, VX.a[b]!, VY.a[b]!, qb);
          else if (groupFor(rq) === -1 && g !== -1) rims.push(rq, VX.a[b]!, VY.a[b]!, pb, VX.a[a]!, VY.a[a]!, pa);
        }
        if (pa === qa && pb === qb) continue;
        if (g === -1 || groupFor(rq) === -1) continue;   // whatever draws that region draws its own sides
        // (on a wall the face is the wall's; on the ring a pad was levelled on, the pad's edge)
        const on = ownedEdge(VX.a[a]!, VY.a[a]!, VX.a[b]!, VY.a[b]!);
        face(a, b, pa, pb, qa, qb, r, rq, on);
      }
    }
  }
};
const emitPieces = (): void => { for (let l = 0; l < NL; l++) emitLeaf(l); };
const onBorder = (v: number, w: number): boolean => {
  const ax = VX.a[v]!, ay = VY.a[v]!, bx = VX.a[w]!, by = VY.a[w]!, e = 1e-6;
  return (Math.abs(ax - ox) < e && Math.abs(bx - ox) < e) || (Math.abs(ax - X1) < e && Math.abs(bx - X1) < e)
    || (Math.abs(ay - oy) < e && Math.abs(by - oy) < e) || (Math.abs(ay - Y1) < e && Math.abs(by - Y1) < e);
};
// Where pieces meet within a hair of each other (two outlines 0.1 mm apart, a corner a hair off a line) a few edges
// can be left facing a gap of no width. Such edges run in a ring round the gap: the ring is sewn shut, with a face
// wherever the pieces round it stand at different heights.
const endOf = (c: number): number => { const p = cPoly[c]!, c0 = pStart.a[p]!; return c0 + (c - c0 + 1) % (pStart.a[p + 1]! - c0); };
const sewGaps = (): void => {
  for (const c of leftover) {
    if (sewnUp.has(c)) continue;
    const ring = [c];
    sewnUp.add(c);
    let at = CV.a[endOf(c)]!;
    while (at !== CV.a[c]) {
      const next = startsAt.get(at)?.find(o => !sewnUp.has(o));
      if (next === undefined) break;
      sewnUp.add(next); ring.push(next); at = CV.a[endOf(next)]!;
    }
    if (at !== CV.a[c]) { openEdges += ring.length; continue; }
    sewn++;
    const k = ring.length, g = groupFor(pRegion.a[cPoly[c]!]!);
    // the gap takes, at each point, the height of the piece whose edge starts there
    for (let i = 0; i < k; i++) {
      const e = ring[i]!, n = ring[(i + 1) % k]!, rp = pRegion.a[cPoly[e]!]!, rq = pRegion.a[cPoly[n]!]!;
      if (CH[endOf(e)] !== CH[n] && groupFor(rp) !== -1 && groupFor(rq) !== -1) face(CV.a[e]!, CV.a[n]!, CH[e]!, CH[endOf(e)]!, CH[e]!, CH[n]!, rp, rq, -1);
    }
    if (g < 0) continue;
    const s = NSX.n; NSX.push(0); NSY.push(0); NSZ.push(1);
    const o = ring.map(e => loose(VX.a[CV.a[e]!]!, VY.a[CV.a[e]!]!, CH[e]!, g, s, VX.a[CV.a[e]!]!, VY.a[CV.a[e]!]!));
    for (let i = 1; i + 1 < k; i++) {
      const a = o[0]!, b = o[i + 1]!, d = o[i]!;      // the ring runs clockwise round the gap
      const nz = (OX.a[b]! - OX.a[a]!) * (OY.a[d]! - OY.a[a]!) - (OY.a[b]! - OY.a[a]!) * (OX.a[d]! - OX.a[a]!);
      if (nz === 0) continue;
      TA.push(a); TB.push(nz > 0 ? b : d); TC.push(nz > 0 ? d : b); TR.push(pRegion.a[cPoly[c]!]!); groups[g]!.tris++;
    }
  }
};
const outVertices = (): void => {
  for (let o = 0; o < NO; o++) {
    const g = OG.a[o]!;
    if (g < 0) continue;
    const G = out[g]!, k = nv[g]!++, s = ON.a[o]!;
    local[o] = k;
    G.position[k * 3] = OX.a[o]!; G.position[k * 3 + 1] = OY.a[o]!; G.position[k * 3 + 2] = OZ.a[o]!;
    const nx = NSX.a[s]!, ny = NSY.a[s]!, nz = NSZ.a[s]!, nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (nl > 0) { G.normal[k * 3] = nx / nl; G.normal[k * 3 + 1] = ny / nl; G.normal[k * 3 + 2] = nz / nl; } else G.normal[k * 3 + 2] = 1;
    G.uv[k * 2] = OU.a[o]!; G.uv[k * 2 + 1] = OW.a[o]!;
  }
};
const push = (a: number, b: number, c: number): void => {
  const g = OG.a[a]!;
  if (g < 0) return;
  const G = out[g]!, k = nt[g]!++;
  G.index[k * 3] = local[a]!; G.index[k * 3 + 1] = local[b]!; G.index[k * 3 + 2] = local[c]!;
};

/** After a build: the build's state let go (the mesh returned keeps what its look-ups need), so the last grading and
 *  its arrays are not held in memory until the next build. */
const release = (): void => {
  plan = null!;
  regionsIn = null!;
  lines = null!;
  win = null!;
  opts = null!;
  open = null!;
  H = null!;
  regions = null!;
  RB = null!;
  sx0 = null!;
  sy0 = null!;
  sx1 = null!;
  sy1 = null!;
  sWall = null!;
  sRegion = null!;
  sLine = null!;
  SX0 = null!;
  SY0 = null!;
  SX1 = null!;
  SY1 = null!;
  ownedAt = null!;
  top = null!;
  xs = null!;
  pairBin = null!;
  pairSeg = null!;
  binStart = null!;
  binSeg = null!;
  fill = null!;
  regStart = null!;
  regIn = null!;
  regFill = null!;
  onEdge = null!;
  leaves = null!;
  leafCut = null!;
  unexplainedAt = null!;
  fineFn = null!;
  vid = null!;
  occupied = null!;
  VX = null!;
  VY = null!;
  VN = null!;
  nodeV = null!;
  headX = null!;
  headY = null!;
  linkV = null!;
  linkNext = null!;
  registered = null!;
  scratch = null!;
  scratchKey = null!;
  cellPieces = null!;
  cellWalls = null!;
  cellCreases = null!;
  noLineAt = null!;
  seen = null!;
  corner = null!;
  pStart = null!;
  pRegion = null!;
  pLeaf = null!;
  pIn = null!;
  pCx = null!;
  pCy = null!;
  pSign = null!;
  CV = null!;
  CO = null!;
  leafPoly = null!;
  cellEdgeA = null!;
  cellEdgeB = null!;
  quad = null!;
  cPoly = null!;
  CH = null!;
  CK = null!;
  CS = null!;
  TWO = null!;
  OWN = null!;
  dir = null!;
  offLineAt = null!;
  atPoint = null!;
  wallSide = null!;
  vStart = null!;
  vCorner = null!;
  shortcutMissesBy = null!;
  order = null!;
  groupOf = null!;
  groups = null!;
  byColor = null!;
  regionGroup = null!;
  OX = null!;
  OY = null!;
  OZ = null!;
  OG = null!;
  ON = null!;
  OU = null!;
  OW = null!;
  NSX = null!;
  NSY = null!;
  NSZ = null!;
  eHead = null!;
  eNext = null!;
  eOut = null!;
  eCls = null!;
  TA = null!;
  TB = null!;
  TC = null!;
  TR = null!;
  FA = null!;
  FB = null!;
  FC = null!;
  stepsBy = null!;
  wallStepMax = null!;
  rims = null!;
  wHead = null!;
  wNext = null!;
  wC = null!;
  wEnd = null!;
  wState = null!;
  wOrd = null!;
  wTw = null!;
  wSeq = null!;
  leafTri = null!;
  ids = null!;
  straight = null!;
  ear = null!;
  loop = null!;
  startsAt = null!;
  leftover = null!;
  left = null!;
  sewnUp = null!;
  local = null!;
  out = null!;
  nv = null!;
  nt = null!;
};

export function buildGroundMesh(planArg: (x: number, y: number) => number, regionsInArg: GroundRegion[], linesArg: GroundLine[],
  windowArg: [number, number, number, number], optsArg: GroundOptions = {}): GroundMesh {
  plan = planArg; regionsIn = regionsInArg; lines = linesArg; win = windowArg; opts = optsArg;
  ROOT = opts.rootCells ?? 8; BN = Math.min(ROOT, opts.breakCells ?? 2);
  tol = opts.tolM ?? 0.0127; tolOut = opts.tolOutM ?? 0.15; minOut = opts.minOutCells ?? 8;
  nudge = opts.nudgeM ?? 0.02; weld = opts.weldM ?? 0.005;
  open = { ...(opts.open ?? { owner: 'ground', slot: 'grass|flat', color: [255, 255, 255, 255] }), priority: -Infinity };
  t0 = now();
  planReads = 0;

  // ---- the lattice. Its points sit on the half metre, where the grading's own wall scan has already read the plan.
  // A window too large for 4 million points is read at twice the pitch.
  pitch = opts.pitchM ?? 1; ox = 0; oy = 0; NX = 0; NY = 0;
  for (;;) {
    const span = ROOT * pitch;
    ox = Math.floor((win[0] - 0.5) / span) * span + 0.5; oy = Math.floor((win[2] - 0.5) / span) * span + 0.5;
    NX = Math.max(1, Math.ceil((win[1] - ox) / span - 1e-9)) * ROOT; NY = Math.max(1, Math.ceil((win[3] - oy) / span - 1e-9)) * ROOT;
    if ((NX + 1) * (NY + 1) <= 4_000_000) break;
    pitch *= 2;
  }
  NXP = NX + 1;
  H = new Float32Array(NXP * (NY + 1)).fill(NaN);

  // ---- regions, highest priority first, and every line the ground is cut on
  regions = regionsIn.map((r, orig) => ({ r, orig })).filter(q => (q.r.rings[0]?.length ?? 0) >= 3)
    .sort((a, b) => b.r.priority - a.r.priority || a.orig - b.orig);
  NR = regions.length;
  RB = new Float64Array(NR * 4);
  sx0 = []; sy0 = []; sx1 = []; sy1 = []; sWall = []; sRegion = []; sLine = [];
  regions.forEach(({ r }, n) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of r.rings[0]!) { x0 = Math.min(x0, p[0]!); x1 = Math.max(x1, p[0]!); y0 = Math.min(y0, p[1]!); y1 = Math.max(y1, p[1]!); }
    RB[n * 4] = x0; RB[n * 4 + 1] = x1; RB[n * 4 + 2] = y0; RB[n * 4 + 3] = y1;
    for (const ring of r.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) seg(ring[j]![0]!, ring[j]![1]!, ring[i]![0]!, ring[i]![1]!, -1, n);
  });
  // (a line's segments carry region -1 for a crease and -2 for an edge: neither is the outline of a finish)
  lines.forEach((l, n) => { if (l.kind !== 'face') for (let i = 1; i < l.path.length; i++) seg(l.path[i - 1]![0]!, l.path[i - 1]![1]!, l.path[i]![0]!, l.path[i]![1]!, l.kind === 'wall' ? n : -1, l.kind === 'edge' ? -2 : -1, n); });
  NS = sx0.length;
  // (a face line's segments come after every segment the ground is cut on: they only own faces)
  lines.forEach((l, n) => { if (l.kind === 'face') for (let i = 1; i < l.path.length; i++) seg(l.path[i - 1]![0]!, l.path[i - 1]![1]!, l.path[i]![0]!, l.path[i]![1]!, -1, -3, n); });
  NSA = sx0.length;
  SX0 = Float64Array.from(sx0); SY0 = Float64Array.from(sy0); SX1 = Float64Array.from(sx1); SY1 = Float64Array.from(sy1);
  // the segments of lines whose faces have an owner (a wall's, a pad's), by 1 m square, so a face on one is drawn as
  // that wall or that pad's edge wherever the cells cut it
  ownedAt = new Map<number, number[]>();
  ownedLines();

  // ---- the finish at the middle of every lattice square, painted lowest priority first: the finish of every cell no
  // line crosses, without a point-in-ring test per cell
  top = new Int32Array(NX * NY).fill(-1);
  // (lists cleared by setting their length to 0 give up their storage, and each push after allocates it again: the
  // mesh's scratch lists are typed arrays with a count instead)
  xs = new Float64Array(64);
  paintTops();

  // ---- lines binned by break cell (which lines pass through which 6.6 ft square)
  BX = NX / BN; BY = NY / BN; bsize = BN * pitch;
  pairBin = []; pairSeg = [];
  binLines();
  binStart = new Int32Array(BX * BY + 1);
  ((): void => { for (const b of pairBin) binStart[b + 1]!++; })();
  ((): void => { for (let b = 0; b < BX * BY; b++) binStart[b + 1]! += binStart[b]!; })();
  binSeg = new Int32Array(pairBin.length); fill = binStart.slice(0, BX * BY);
  ((): void => { for (let k = 0; k < pairBin.length; k++) binSeg[fill[pairBin[k]!]!++] = pairSeg[k]!; })();
  // the regions whose box (grown by 3/8 in, the reach of a paved thread) meets each 6.6 ft square, highest priority first:
  // the few a point there can lie in
  regStart = new Int32Array(BX * BY + 1);
  for (let n = 0; n < NR; n++) regBins(n, b => { regStart[b + 1]!++; });
  ((): void => { for (let b = 0; b < BX * BY; b++) regStart[b + 1]! += regStart[b]!; })();
  regIn = new Int32Array(regStart[BX * BY]!); regFill = regStart.slice(0, BX * BY);
  for (let n = 0; n < NR; n++) regBins(n, b => { regIn[regFill[b]!++] = n; });

  // ---- lattice points a line passes through. There the plan's one reading belongs to neither side, so each piece
  // round such a point reads its own side. Every other lattice point is the plan's reading, shared by all round it.
  onEdge = new Uint8Array(NXP * (NY + 1));
  NEAR = 1e-3;
  markOnEdge();
  tPaint = now(); rPaint = planReads;

  // ---- cells: split where a line crosses a cell larger than the break size, or where the plan bends inside it
  leaves = new GI(1 << 15);       // i, j, n (lattice squares)
  leafCut = new GI(1 << 14);      // 1 where a line crosses the cell
  unexplained = 0; cellsAtFloor = 0;
  unexplainedAt = [];
  // (asked only where it decides something: never in a cell at the least size)
  fineFn = opts.fine;
  ((): void => { for (let j = 0; j < NY; j += ROOT) for (let i = 0; i < NX; i += ROOT) refine(i, j, ROOT); })();
  NL = leafCut.n;
  tRefine = now(); rRefine = planReads;

  // ---- points. One id per place (to 0.1 mm), so a line's crossing of a cell border is the same point in both cells.
  vid = new PairTable(1 << 15);
  occupied = new PairTable(1 << 14);
  VX = new GF(1 << 15); VY = new GF(1 << 15); VN = new GI(1 << 15);   // VN: the lattice point it is, or -1
  nodeV = new Int32Array(NXP * (NY + 1)).fill(-1);
  // points lying on lattice lines, by line and lattice square along it, so every cell border carries the same points on
  // both sides: a cell takes in the points its neighbours put on its border, each at its own height (not at a height
  // interpolated along the border, which left a slit wherever the plan was not straight there)
  headX = new Int32Array(NXP * NY).fill(-1); headY = new Int32Array((NY + 1) * NX).fill(-1);
  linkV = new GI(1 << 15); linkNext = new GI(1 << 15);
  registered = [];
  scratch = new Int32Array(64); scratchN = 0; scratchKey = new Float64Array(64);
  cellPieces = new Array(NL);
  cellWalls = new Array(NL);
  cellCreases = new Array(NL);   // every line of a cell that has a crease in it
  pieces = 0; cutCells = 0;
  noLine = 0; noLineWorst = 0;
  noLineAt = [];
  seen = new Uint8Array(NS);
  corner = new Int32Array(NL * 4);
  latticeCorners();
  ((): void => { for (let l = 0; l < NL; l++) if (leafCut.a[l]) { cellPieces[l] = cutCell(l, leaves.a[l * 3]!, leaves.a[l * 3 + 1]!, leaves.a[l * 3 + 2]!); cutCells++; } })();
  tCut = now(); rCut = planReads;

  // ---- every piece and whole cell as a polygon that carries every point lying on its outline
  pStart = new GI(1 << 15); pRegion = new GI(1 << 15); pLeaf = new GI(1 << 15); pIn = new GF(1 << 15); pCx = new GF(1 << 15); pCy = new GF(1 << 15); pSign = new GI(1 << 15);
  pStart.push(0);
  CV = new GI(1 << 16); CO = new GI(1 << 16);      // per corner: the point, and 1 for a corner of the piece (0: a point taken in on an edge)
  leafPoly = new Int32Array(NL + 1);
  // the directed edges of the pieces of the cell in hand, as pairs of points (a cell has a few dozen)
  cellEdgeA = new GI(256); cellEdgeB = new GI(256);
  quad = [0, 0, 0, 0];
  polygons();
  leafPoly[NL] = pRegion.n;
  NP = pRegion.n; NC = CV.n;
  cPoly = new Int32Array(NC);
  ((): void => { for (let p = 0; p < NP; p++) for (let c = pStart.a[p]!; c < pStart.a[p + 1]!; c++) cPoly[c] = p; })();

  // ---- heights. A lattice point no line passes through is the plan there. Any other corner is the plan read just
  // inside its own piece: the height of that side of the line.
  CH = new Float64Array(NC);
  CK = new Uint8Array(NC);          // 0 the plan at a lattice point, 1 a shortcut, 2 read inside the piece, 3 beside a wall, 4 a sliver's, from the pieces beside it (not read again)
  CS = new Float32Array(NC);        // read twice: how much the plan changed between the two reads
  TWO = new Uint8Array(NC);        // 1: read twice already (or given the reading of a corner on its side that was)
  OWN = new Uint8Array(NC);
  dir = [0, 0];
  offLine = 0; offLineWorst = 0; wallReread = 0;
  offLineAt = [];
  atPoint = new Map<number, number>();
  wallSide = new Map<number, [number, number, number, number, number]>();
  // the corners at each point, so a point's corners can be looked at together
  NV0 = VX.n;
  vStart = new Int32Array(NV0 + 1);
  ((): void => { for (let c = 0; c < NC; c++) vStart[CV.a[c]! + 1]!++; })();
  ((): void => { for (let v = 0; v < NV0; v++) vStart[v + 1]! += vStart[v]!; })();
  vCorner = new Int32Array(NC);
  ((): void => { { const vFill = vStart.slice(0, NV0); for (let c = 0; c < NC; c++) vCorner[vFill[CV.a[c]!]!++] = c; } })();
  shortcutChecks = 0; shortcutMisses = 0; shortcutWorst = 0;
  shortcutMissesBy = {};
  cornerHeights();
  steepPieces();
  NV = NV0;
  sliverHeights();
  wallPieces();
  sliversAlong();
  // (the corners of a point are sorted in place in vCorner: nothing reads that list after this)
  order = vCorner;
  weldPoints();
  tHeights = now(); rHeights = planReads;

  // ---- triangles
  groupOf = new Map<string, number>();
  groups = [];
  // (looked up by the colour array itself first: a face asks for its group once per triangle)
  byColor = new Map<readonly number[], Map<string, number>>();
  regionGroup = new Int32Array(NR + 1).fill(-2);
  // drawn points: one per place, height, group. Normals are summed per place, height and shading class.
  OX = new GF(1 << 16); OY = new GF(1 << 16); OZ = new GF(1 << 16); OG = new GI(1 << 16); ON = new GI(1 << 16); OU = new GF(1 << 16); OW = new GF(1 << 16);
  NSX = new GF(1 << 16); NSY = new GF(1 << 16); NSZ = new GF(1 << 16);
  eHead = new Int32Array(NV).fill(-1);
  eNext = new GI(1 << 16); eOut = new GI(1 << 16); eCls = new GI(1 << 16);
  TA = new GI(1 << 16); TB = new GI(1 << 16); TC = new GI(1 << 16); TR = new GI(1 << 16);   // tops, cell by cell
  FA = new GI(1 << 12); FB = new GI(1 << 12); FC = new GI(1 << 12);
  stepsBy = new Map<string, GroundStep>();
  wallStepMax = [];
  rims = [];                 // region, x0, y0, z0, x1, y1, z1 with the region on the left
  faceTris = 0;
  // Directed edges waiting for the piece on their other side, listed at the point each starts from (a point has a few):
  // the corner it starts at, the point it ends at, and its state: 0 waiting, 1 queued behind another on the same edge (a
  // sliver pinched shut can run the same edge twice: the second waits behind the first), 2 met. `wOrd` keeps the order a
  // waiting edge was first listed in, `wTw` and `wSeq` the order of the queued ones, so the edges left over are taken in
  // a fixed order.
  wHead = new Int32Array(NV).fill(-1);
  wNext = new GI(1 << 16); wC = new GI(1 << 16); wEnd = new GI(1 << 16); wState = new GI(1 << 16); wOrd = new GI(1 << 16); wTw = new GI(1 << 16); wSeq = new GI(1 << 16);
  wOrdN = 0; wTwN = 0;
  leafTri = new Int32Array(NL + 1);
  /** the plan's largest jump on a to b: halved toward the larger difference until the two reads are within 1/4 in. How
   *  far it lies from b is left in `stepAt`. */
  stepAt = 0;
  ids = new Int32Array(64); straight = new Uint8Array(64);
  ear = []; loop = [];
  emitPieces();
  leafTri[NL] = TA.n;
  // an edge left without a partner is the window's own border, or a slit
  openEdges = 0;
  X1 = ox + NX * pitch; Y1 = oy + NY * pitch;
  startsAt = new Map<number, number[]>();
  leftover = [];
  left = [];
  for (let e = 0; e < wC.n; e++) if (wState.a[e]! < 2) left.push(e);
  left.sort((e, f) => wState.a[e]! - wState.a[f]! || (wState.a[e] === 0 ? wOrd.a[e]! - wOrd.a[f]! : wTw.a[e]! - wTw.a[f]! || wSeq.a[e]! - wSeq.a[f]!));
  for (const c of left.map(e => wC.a[e]!)) {
    if (onBorder(CV.a[c]!, CV.a[endOf(c)]!)) continue;
    leftover.push(c);
    const l = startsAt.get(CV.a[c]!);
    if (l) l.push(c); else startsAt.set(CV.a[c]!, [c]);
  }
  sewnUp = new Set<number>();
  sewn = 0;
  sewGaps();

  // ---- typed arrays per owner and slot
  NO = OX.n;
  local = new Int32Array(NO);
  out = groups.map(g => ({ owner: g.owner, slot: g.slot, color: g.color, face: g.face,
    position: new Float32Array(g.verts * 3), normal: new Float32Array(g.verts * 3), uv: new Float32Array(g.verts * 2), index: new Uint32Array(g.tris * 3) }));
  nv = new Int32Array(groups.length); nt = new Int32Array(groups.length);
  outVertices();
  ((): void => { for (let t = 0; t < TA.n; t++) push(TA.a[t]!, TB.a[t]!, TC.a[t]!); })();
  ((): void => { for (let t = 0; t < FA.n; t++) push(FA.a[t]!, FB.a[t]!, FC.a[t]!); })();
  triangles = 0;
  for (const g of groups) triangles += g.tris;
  tEmit = now(); rEmit = planReads;

  // ---- the drawn top at a point: the cell under it, then the few triangles of that cell
  const leafOf = new Int32Array(NX * NY);
  const leafIndex = (): void => {
    for (let l = 0; l < NL; l++) {
      const i = leaves.a[l * 3]!, j = leaves.a[l * 3 + 1]!, n = leaves.a[l * 3 + 2]!;
      for (let b = j; b < j + n; b++) leafOf.fill(l, b * NX + i, b * NX + i + n);
    }
  };
  leafIndex();
  // (the mesh's lookups keep what they need: the build's state at module level is the next build's)
  const look = new MeshLookup(ox, oy, pitch, NX, NY, leafOf, leafTri, OX.a, OY.a, OZ.a, TA.a, TB.a, TC.a);
  const R = TR.a, meshPlan = plan, meshRegions = regions, meshRims = rims;

  // ---- the ground within 3 ft of each of the plan's walls, against the plan. The grading finds a wall on the edge of
  // two 1 m squares, and the plan's own step can run anywhere up to 20 in or more off that edge, or across it on a slant
  // (4701 Bowfield Dr: 3 in off a 7 ft wall, drawn 81 in off the plan; 2 ft off a 2 ft wall, 9 in off). Where the plan
  // steps on no line of the mesh the ground there is drawn on one side of the step and the plan is on the other: a
  // defect of the plan, which is listed with where it is and how far off it is drawn. It is listed only where the plan's
  // own step is found, square to the wall between its line and 20 in past the point, 6 in high or more and more than
  // 3/4 in off every line of the mesh; anywhere else the ground drawn more than 6 in off the plan is the mesh's own, and
  // is not listed.
  const wallChecked = { points: 0, off: 0 };
  checkWalls(opts.wallsToCheck ?? [], (x, y) => (look.locate(x, y) ? look.z : NaN), read, (x, y, off, sx, sy) => {
    const i = Math.floor((x - ox) / pitch), j = Math.floor((y - oy) / pitch);
    if (!(i >= 0 && j >= 0 && i < NX && j < NY)) return;
    // (a step on a line of the mesh is drawn there: a wall's traced step, the outline of a finish. Within 3/4 in of one,
    // where the mesh reads that line's sides, it is the line's; further off it is a step a hair off its line, as
    // offLineCheck finds them)
    for (let s = 0; s < NSA; s++) {
      const ax = SX0[s]!, ay = SY0[s]!, bx = SX1[s]!, by = SY1[s]!;
      if (Math.min(ax, bx) > sx + nudge || Math.max(ax, bx) < sx - nudge || Math.min(ay, by) > sy + nudge || Math.max(ay, by) < sy - nudge) continue;
      if (distToSeg(sx, sy, ax, ay, bx, by) <= nudge) return;
    }
    offLine++;
    offLineWorst = Math.max(offLineWorst, off);
    if (offLineAt.length < 400) offLineAt.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(off / IN_M * 10) / 10, ...cellOf(leafOf[j * NX + i]!)]);
  }, wallChecked);

  /** a defect of the plan the mesh found, as a step of stats.steps: how many places, the worst, and where */
  const planDefect = (between: [string, string], n: number, worst: number, at: Array<[number, number, number, number, number, number]>): GroundStep[] =>
    n ? [{ between, lengthFt: Math.round(n * pitch / FT_M * 10) / 10, maxIn: Math.round(worst / IN_M * 100) / 100, places: n, at }] : [];
  const wallIdx = lines.map((l, n) => (l.kind === 'wall' || l.kind === 'face' ? n : -1)).filter(n => n >= 0);
  let wallLen = 0;
  for (const n of wallIdx) for (let k = 1; k < lines[n]!.path.length; k++) wallLen += hyp(lines[n]!.path[k]![0]! - lines[n]!.path[k - 1]![0]!, lines[n]!.path[k]![1]! - lines[n]!.path[k - 1]![1]!);
  const squares: GroundStep[] = wallIdx.length ? [{ between: ['plan', PLAN_SQUARES], lengthFt: Math.round(wallLen / FT_M * 10) / 10,
    maxIn: Math.round(Math.max(0, ...wallIdx.map(n => wallStepMax[n] ?? 0)) / IN_M * 100) / 100, places: wallIdx.length,
    along: wallIdx.map(n => lines[n]!.path.map(p => [p[0]!, p[1]!])), bandM: PLAN_SQUARES_BAND_M }] : [];
  const built: GroundMesh = {
    groups: out,
    heightAt: (x, y) => (look.locate(x, y) ? look.z : meshPlan(x, y)),
    finishAt: (x, y) => { if (!look.locate(x, y)) return -1; const r = R[look.tri]!; return r < 0 ? -1 : meshRegions[r]!.orig; },
    rim: region => {
      const rims = meshRims, n = meshRegions.findIndex(q => q.orig === region);
      const from = new Map<string, number>();
      const key = (x: number, y: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
      const mine: number[] = [];
      for (let k = 0; k < rims.length; k += 7) if (rims[k] === n) { from.set(key(rims[k + 1]!, rims[k + 2]!), k); mine.push(k); }
      const xyz: number[] = [];
      const used = new Set<number>();
      for (const start of mine) {
        if (used.has(start)) continue;
        if (xyz.length) xyz.push(NaN, NaN, NaN);
        for (let k: number | undefined = start; k !== undefined && !used.has(k); k = from.get(key(rims[k + 4]!, rims[k + 5]!))) {
          used.add(k);
          xyz.push(rims[k + 1]!, rims[k + 2]!, rims[k + 3]!);
        }
      }
      return Float32Array.from(xyz);
    },
    window: [ox, X1, oy, Y1],
    stats: {
      triangles, faceTriangles: faceTris, planReads, cells: NL, cellsAtFloor, cutCells, pieces, openEdges, sewn,
      steps: [...[...stepsBy.values()].map(s => ({ between: s.between, lengthFt: Math.round(s.lengthFt * 10) / 10, maxIn: Math.round(s.maxIn * 100) / 100 })).sort((a, b) => b.maxIn - a.maxIn),
        ...planDefect(['plan', PLAN_NO_LINE], noLine, noLineWorst, noLineAt), ...planDefect(['plan', PLAN_OFF_LINE], offLine, offLineWorst, offLineAt), ...squares],
      unexplainedSteps: unexplained, unexplainedAt,
      shortcutChecks, shortcutMisses, shortcutWorstIn: Math.round((shortcutWorst / IN_M) * 1000) / 1000, shortcutMissesBy, wallRereads: wallReread, wallChecks: wallChecked,
      readsBy: { paint: rPaint, refine: rRefine - rPaint, cut: rCut - rRefine, heights: rHeights - rCut, emit: rEmit - rHeights, after: planReads - rEmit },
      ms: { paint: tPaint - t0, refine: tRefine - tPaint, cut: tCut - tRefine, heights: tHeights - tCut, emit: tEmit - tHeights, total: tEmit - t0 },
    },
  };
  release();
  return built;
}
