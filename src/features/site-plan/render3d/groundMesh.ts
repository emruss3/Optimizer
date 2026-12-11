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
   *  off the line on that side (where the grading found the wall from) than the plan 20 in off it on the other. */
  kind: 'crease' | 'edge' | 'wall';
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
   *  many places, and the first 400 of them (x, y in metres, how far off in inches). Its length is a lattice square a place. */
  places?: number;
  at?: Array<[number, number, number]>;
}
/** stats.steps: the plan steps 6 in or more inside a 3.3 ft piece of ground, on no line it was cut on (no wall there) */
export const PLAN_NO_LINE = 'step on no line';
/** stats.steps: the plan's step lies a hair off the outline it runs along, so a corner read just inside fell across it */
export const PLAN_OFF_LINE = 'step off its line';

export interface GroundStats {
  /** triangles drawn (tops and faces of emitted regions) */
  triangles: number;
  /** of those, the vertical faces */
  faceTriangles: number;
  /** calls made to the plan */
  planReads: number;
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
/** a cell is beside a wall whose line passes this near it: 2 1/2 in */
const WALL_CELL_M = 0.065;
/** the side of a wall a piece is on is read this far inside it from the corner: 1/8 in */
const SIDE_PROBE_M = 0.003;
/** and nearer the line first: 3/4 in, 2 in, 4 in, 8 in */
const WALL_NEAR_M = [0.02, 0.05, 0.1, 0.2];
/** a face's edge this near an owned line lies on it: 1/16 in (a wall's line is found on the plan's step to 1/100 in, and
 *  a long edge of a piece can run past the line's own points) */
const OWNED_ON_M = 0.0015;
/** a piece of a cut cell this wide or more (area over twice its perimeter: 1/2 in, a strip about 2 in across) is
 *  clipped, not fanned */
const CLIP_MIN_M = 0.0127;
/** a piece of a least cell this wide or more (area over twice its perimeter: 2 in) is checked against the plan at its middle */
const BULGE_MIN_M = 0.05;
/** a thread of ground this thin (half width) between paved outlines is paving: 3/8 in */
const SLIVER_M = 0.0095;
/** two points closer than this are one point: 0.1 mm */
const SNAP_M = 1e-4;
/** a step of the plan on no line: 6 in */
const UNEXPLAINED_M = 0.15;
/** a corner further off the plan at its piece's middle than a 1:1 slope allows, and this much more, read across the
 *  plan's step: 3 in */
const ON_END_M = 0.075;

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
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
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

export function buildGroundMesh(plan: (x: number, y: number) => number, regionsIn: GroundRegion[], lines: GroundLine[],
  window: [number, number, number, number], opts: GroundOptions = {}): GroundMesh {
  const ROOT = opts.rootCells ?? 8, BN = Math.min(ROOT, opts.breakCells ?? 2);
  const tol = opts.tolM ?? 0.0127, tolOut = opts.tolOutM ?? 0.15, minOut = opts.minOutCells ?? 8;
  const nudge = opts.nudgeM ?? 0.02, weld = opts.weldM ?? 0.005;
  type Finish = Pick<GroundRegion, 'owner' | 'slot' | 'color' | 'priority' | 'face'>;
  const open: Finish = { ...(opts.open ?? { owner: 'ground', slot: 'grass|flat', color: [255, 255, 255, 255] }), priority: -Infinity };
  const now = () => performance.now();
  const t0 = now();
  let planReads = 0;
  const read = (x: number, y: number): number => { planReads++; return plan(x, y); };

  // ---- the lattice. Its points sit on the half metre, where the grading's own wall scan has already read the plan.
  // A window too large for 4 million points is read at twice the pitch.
  let pitch = opts.pitchM ?? 1, ox = 0, oy = 0, NX = 0, NY = 0;
  for (;;) {
    const span = ROOT * pitch;
    ox = Math.floor((window[0] - 0.5) / span) * span + 0.5; oy = Math.floor((window[2] - 0.5) / span) * span + 0.5;
    NX = Math.max(1, Math.ceil((window[1] - ox) / span - 1e-9)) * ROOT; NY = Math.max(1, Math.ceil((window[3] - oy) / span - 1e-9)) * ROOT;
    if ((NX + 1) * (NY + 1) <= 4_000_000) break;
    pitch *= 2;
  }
  const NXP = NX + 1;
  const H = new Float32Array(NXP * (NY + 1)).fill(NaN);
  const node = (i: number, j: number): number => {
    const k = j * NXP + i;
    let h = H[k]!;
    if (h !== h) { h = read(ox + i * pitch, oy + j * pitch); H[k] = h; }
    return h;
  };

  // ---- regions, highest priority first, and every line the ground is cut on
  const regions = regionsIn.map((r, orig) => ({ r, orig })).filter(q => (q.r.rings[0]?.length ?? 0) >= 3)
    .sort((a, b) => b.r.priority - a.r.priority || a.orig - b.orig);
  const NR = regions.length;
  const RB = new Float64Array(NR * 4);
  const sx0: number[] = [], sy0: number[] = [], sx1: number[] = [], sy1: number[] = [], sWall: number[] = [], sRegion: number[] = [], sLine: number[] = [];
  const seg = (ax: number, ay: number, bx: number, by: number, wall: number, region: number, line = -1) => {
    if (Math.hypot(bx - ax, by - ay) < 1e-6) return;
    sx0.push(ax); sy0.push(ay); sx1.push(bx); sy1.push(by); sWall.push(wall); sRegion.push(region); sLine.push(line);
  };
  regions.forEach(({ r }, n) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of r.rings[0]!) { x0 = Math.min(x0, p[0]!); x1 = Math.max(x1, p[0]!); y0 = Math.min(y0, p[1]!); y1 = Math.max(y1, p[1]!); }
    RB[n * 4] = x0; RB[n * 4 + 1] = x1; RB[n * 4 + 2] = y0; RB[n * 4 + 3] = y1;
    for (const ring of r.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) seg(ring[j]![0]!, ring[j]![1]!, ring[i]![0]!, ring[i]![1]!, -1, n);
  });
  // (a line's segments carry region -1 for a crease and -2 for an edge: neither is the outline of a finish)
  lines.forEach((l, n) => { for (let i = 1; i < l.path.length; i++) seg(l.path[i - 1]![0]!, l.path[i - 1]![1]!, l.path[i]![0]!, l.path[i]![1]!, l.kind === 'wall' ? n : -1, l.kind === 'edge' ? -2 : -1, n); });
  const NS = sx0.length;
  const SX0 = Float64Array.from(sx0), SY0 = Float64Array.from(sy0), SX1 = Float64Array.from(sx1), SY1 = Float64Array.from(sy1);
  // the segments of lines whose faces have an owner (a wall's, a pad's), by 1 m square, so a face on one is drawn as
  // that wall or that pad's edge wherever the cells cut it
  const ownedAt = new Map<number, number[]>();
  const sq = (x: number, y: number): number => (Math.floor(x) + 50000) * 100000 + Math.floor(y) + 50000;
  for (let s = 0; s < NS; s++) {
    if (sLine[s]! < 0 || !lines[sLine[s]!]!.owner) continue;
    for (let gx = Math.floor(Math.min(SX0[s]!, SX1[s]!) - 1e-3); gx <= Math.floor(Math.max(SX0[s]!, SX1[s]!) + 1e-3); gx++)
      for (let gy = Math.floor(Math.min(SY0[s]!, SY1[s]!) - 1e-3); gy <= Math.floor(Math.max(SY0[s]!, SY1[s]!) + 1e-3); gy++) {
        const k = sq(gx, gy), list = ownedAt.get(k);
        if (list) list.push(s); else ownedAt.set(k, [s]);
      }
  }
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
    for (let n = 0; n < (under < 0 ? NR : under); n++) {
      const r = regions[n]!.r;
      if (!r.paved || r.emit === false || x < RB[n * 4]! - SLIVER_M || x > RB[n * 4 + 1]! + SLIVER_M || y < RB[n * 4 + 2]! - SLIVER_M || y > RB[n * 4 + 3]! + SLIVER_M) continue;
      for (const ring of r.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        if (distToSeg(x, y, ring[j]![0]!, ring[j]![1]!, ring[i]![0]!, ring[i]![1]!) <= SLIVER_M) return n;
      }
    }
    return -1;
  };

  // ---- the finish at the middle of every lattice square, painted lowest priority first: the finish of every cell no
  // line crosses, without a point-in-ring test per cell
  const top = new Int32Array(NX * NY).fill(-1);
  const xs: number[] = [];
  for (let n = NR - 1; n >= 0; n--) {
    const rg = regions[n]!.r.rings;
    const j0 = Math.max(0, Math.floor((RB[n * 4 + 2]! - oy) / pitch - 0.5)), j1 = Math.min(NY - 1, Math.ceil((RB[n * 4 + 3]! - oy) / pitch - 0.5));
    for (let j = j0; j <= j1; j++) {
      const y = oy + (j + 0.5) * pitch;
      xs.length = 0;
      for (const ring of rg) for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const yi = ring[i]![1]!, yk = ring[k]![1]!;
        if ((yi > y) !== (yk > y)) xs.push(((ring[k]![0]! - ring[i]![0]!) * (y - yi)) / (yk - yi) + ring[i]![0]!);
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q]! - ox) / pitch - 0.5)), i1 = Math.min(NX - 1, Math.floor((xs[q + 1]! - ox) / pitch - 0.5));
        for (let i = i0; i <= i1; i++) top[j * NX + i] = n;
      }
    }
  }

  // ---- lines binned by break cell (which lines pass through which 6.6 ft square)
  const BX = NX / BN, BY = NY / BN, bsize = BN * pitch;
  const pairBin: number[] = [], pairSeg: number[] = [];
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
  const binStart = new Int32Array(BX * BY + 1);
  for (const b of pairBin) binStart[b + 1]!++;
  for (let b = 0; b < BX * BY; b++) binStart[b + 1]! += binStart[b]!;
  const binSeg = new Int32Array(pairBin.length), fill = binStart.slice(0, BX * BY);
  for (let k = 0; k < pairBin.length; k++) binSeg[fill[pairBin[k]!]!++] = pairSeg[k]!;

  // ---- lattice points a line passes through. There the plan's one reading belongs to neither side, so each piece
  // round such a point reads its own side. Every other lattice point is the plan's reading, shared by all round it.
  const onEdge = new Uint8Array(NXP * (NY + 1));
  const NEAR = 1e-3;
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
  const tPaint = now();

  // ---- cells: split where a line crosses a cell larger than the break size, or where the plan bends inside it
  const leaves: number[] = [];       // i, j, n (lattice squares)
  const leafCut: number[] = [];      // 1 where a line crosses the cell
  let unexplained = 0, cellsAtFloor = 0;
  const unexplainedAt: Array<[number, number, number]> = [];
  const hasLine = (i: number, j: number, n: number): boolean => {
    for (let b = Math.floor(j / BN); b < (j + n) / BN; b++) for (let a = Math.floor(i / BN); a < (i + n) / BN; a++) if (binStart[b * BX + a + 1]! > binStart[b * BX + a]!) return true;
    return false;
  };
  const refine = (i: number, j: number, n: number): void => {
    const x = ox + i * pitch, y = oy + j * pitch, w = n * pitch, h = n / 2;
    const f = opts.fine;
    const fine = !f || f(x + w / 2, y + w / 2) || f(x, y) || f(x + w, y) || f(x, y + w) || f(x + w, y + w);
    const cut = hasLine(i, j, n);
    let split = cut && n > (fine ? BN : Math.max(BN, minOut));
    if (!cut && n >= 2) {
      const r = top[j * NX + i]!, rg = r < 0 ? undefined : regions[r]!.r;
      if (rg?.maxCellM != null && w > Math.max(pitch, rg.maxCellM) + 1e-9) split = true;
      // a level pad or one plane is not tested: its cells are as large as its outline allows
      else if (!rg?.flat) {
        const a = node(i, j), b = node(i + n, j), c = node(i, j + n), d = node(i + n, j + n), m = node(i + h, j + h);
        const err = Math.max(Math.min(Math.abs(m - (a + d) / 2), Math.abs(m - (b + c) / 2)),
          Math.abs(node(i + h, j) - (a + b) / 2), Math.abs(node(i, j + h) - (a + c) / 2), Math.abs(node(i + n, j + h) - (b + d) / 2), Math.abs(node(i + h, j + n) - (c + d) / 2));
        split = fine ? err > tol : n > minOut && err > tolOut;
        if (split && n === 2 && err > UNEXPLAINED_M) { unexplained++; if (unexplainedAt.length < 60) unexplainedAt.push([Math.round((x + w / 2) * 10) / 10, Math.round((y + w / 2) * 10) / 10, Math.round(err / IN_M * 10) / 10]); }
      }
    }
    // A cell a line crosses was not split for the plan's bends: at the break size it was cut on its lines and its pieces
    // took the plan at their corners only, so a 6.6 ft cell on a tie-in slope beside a wall was drawn up to 15 in off the
    // plan inside it (4701 Bowfield Dr). It is split as any other cell where the plan bends inside it by more than 1/2 in.
    if (cut && !split && n >= 2 && fine) {
      const a = node(i, j), b = node(i + n, j), c = node(i, j + n), d = node(i + n, j + n), m = node(i + h, j + h);
      const err = Math.max(Math.min(Math.abs(m - (a + d) / 2), Math.abs(m - (b + c) / 2)),
        Math.abs(node(i + h, j) - (a + b) / 2), Math.abs(node(i, j + h) - (a + c) / 2), Math.abs(node(i + n, j + h) - (b + d) / 2), Math.abs(node(i + h, j + n) - (c + d) / 2));
      split = err > tol;
    }
    if (split) { refine(i, j, h); refine(i + h, j, h); refine(i, j + h, h); refine(i + h, j + h, h); return; }
    leaves.push(i, j, n); leafCut.push(cut ? 1 : 0);
    if (n === 1) cellsAtFloor++;
  };
  for (let j = 0; j < NY; j += ROOT) for (let i = 0; i < NX; i += ROOT) refine(i, j, ROOT);
  const NL = leafCut.length;
  const tRefine = now();

  // ---- points. One id per place (to 0.1 mm), so a line's crossing of a cell border is the same point in both cells.
  const vid = new Map<number, number>();
  const VX: number[] = [], VY: number[] = [], VN: number[] = [];   // VN: the lattice point it is, or -1
  const nodeV = new Int32Array(NXP * (NY + 1)).fill(-1);
  const vertex = (x: number, y: number): number => {
    // a lattice point that is a cell's corner is that point, for anything within 0.1 mm of it
    const ix = Math.round((x - ox) / pitch), iy = Math.round((y - oy) / pitch);
    if (Math.abs(ox + ix * pitch - x) < SNAP_M && Math.abs(oy + iy * pitch - y) < SNAP_M && nodeV[iy * NXP + ix]! >= 0) return nodeV[iy * NXP + ix]!;
    const kx = Math.round((x - ox) * 1e4), ky = Math.round((y - oy) * 1e4);
    let v = vid.get(kx * 67108864 + ky);
    if (v !== undefined) return v;
    // two crossings of one border worked out from two lines a hair apart can fall either side of a rounding edge
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const w = a || b ? vid.get((kx + a) * 67108864 + ky + b) : undefined;
      if (w !== undefined && Math.abs(VX[w]! - x) < SNAP_M && Math.abs(VY[w]! - y) < SNAP_M) return w;
    }
    v = VX.length; VX.push(x); VY.push(y); VN.push(-1); vid.set(kx * 67108864 + ky, v);
    return v;
  };
  // points lying on lattice lines, by line and lattice square along it, so every cell border carries the same points on
  // both sides: a cell takes in the points its neighbours put on its border, each at its own height (not at a height
  // interpolated along the border, which left a slit wherever the plan was not straight there)
  const headX = new Int32Array(NXP * NY).fill(-1), headY = new Int32Array((NY + 1) * NX).fill(-1);
  const linkV: number[] = [], linkNext: number[] = [];
  const registered: boolean[] = [];
  const register = (v: number): void => {
    if (registered[v]) return;
    registered[v] = true;
    const fx = (VX[v]! - ox) / pitch, fy = (VY[v]! - oy) / pitch, ix = Math.round(fx), iy = Math.round(fy);
    if (Math.abs(fx - ix) < 1e-7) { const sq = Math.floor(fy + 1e-9); if (sq >= 0 && sq < NY) { linkV.push(v); linkNext.push(headX[ix * NY + sq]!); headX[ix * NY + sq] = linkV.length - 1; } }
    if (Math.abs(fy - iy) < 1e-7) { const sq = Math.floor(fx + 1e-9); if (sq >= 0 && sq < NX) { linkV.push(v); linkNext.push(headY[iy * NX + sq]!); headY[iy * NX + sq] = linkV.length - 1; } }
  };
  const latticePoint = (i: number, j: number): number => {
    const k = j * NXP + i;
    let v = nodeV[k]!;
    if (v < 0) { v = VX.length; VX.push(ox + i * pitch); VY.push(oy + j * pitch); VN.push(k); nodeV[k] = v; register(v); }
    return v;
  };
  const scratch: number[] = [];
  /** points strictly between two points of one lattice line, in order from a to b (into `scratch`); false if the two are not on one */
  const between = (a: number, b: number): boolean => {
    scratch.length = 0;
    const ax = VX[a]!, ay = VY[a]!, bx = VX[b]!, by = VY[b]!;
    const vertical = Math.abs(ax - bx) < 2e-4;
    if (!vertical && Math.abs(ay - by) >= 2e-4) return false;
    const c = vertical ? (ax - ox) / pitch : (ay - oy) / pitch, line = Math.round(c);
    if (Math.abs(c - line) > 2e-4) return false;
    const p = vertical ? ay : ax, q = vertical ? by : bx, lo = Math.min(p, q), hi = Math.max(p, q), o0 = vertical ? oy : ox, V = vertical ? VY : VX;
    const s1 = Math.min((vertical ? NY : NX) - 1, Math.floor((hi - o0) / pitch - 1e-9));
    for (let sq = Math.max(0, Math.floor((lo - o0) / pitch + 1e-9)); sq <= s1; sq++) {
      for (let l = vertical ? headX[line * NY + sq]! : headY[line * NX + sq]!; l >= 0; l = linkNext[l]!) {
        const v = linkV[l]!, t = V[v]!;
        if (v !== a && v !== b && t > lo + 1e-5 && t < hi - 1e-5) scratch.push(v);
      }
    }
    if (scratch.length > 1) scratch.sort((u, w) => (p < q ? V[u]! - V[w]! : V[w]! - V[u]!));
    return true;
  };

  // ---- every cell a line crosses is cut on its lines into convex pieces
  interface Piece { v: number[]; region: number }
  const cellPieces: Array<Piece[] | undefined> = new Array(NL);
  const cellWalls: Array<number[] | undefined> = new Array(NL);
  const cellCreases: Array<number[] | undefined> = new Array(NL);   // every line of a cell that has a crease in it
  let pieces = 0, cutCells = 0;
  let noLine = 0, noLineWorst = 0;
  const noLineAt: Array<[number, number, number]> = [];
  const seen = new Uint8Array(NS);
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
      const ax = SX0[s]!, ay = SY0[s]!, bx = SX1[s]!, by = SY1[s]!, dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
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
      for (let r = 0; r < NR; r++) if (!through.includes(r) && holds(r, mx, my)) return r;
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
        cx += VX[a]!; cy += VY[a]!; area += VX[a]! * VY[b]! - VX[b]! * VY[a]!; per += Math.hypot(VX[b]! - VX[a]!, VY[b]! - VY[a]!);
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
  const corner = new Int32Array(NL * 4);
  for (let l = 0; l < NL; l++) {
    const i = leaves[l * 3]!, j = leaves[l * 3 + 1]!, n = leaves[l * 3 + 2]!;
    corner[l * 4] = latticePoint(i, j); corner[l * 4 + 1] = latticePoint(i + n, j); corner[l * 4 + 2] = latticePoint(i + n, j + n); corner[l * 4 + 3] = latticePoint(i, j + n);
  }
  for (let l = 0; l < NL; l++) if (leafCut[l]) { cellPieces[l] = cutCell(l, leaves[l * 3]!, leaves[l * 3 + 1]!, leaves[l * 3 + 2]!); cutCells++; }
  const tCut = now();

  // ---- every piece and whole cell as a polygon that carries every point lying on its outline
  const pStart: number[] = [0], pRegion: number[] = [], pLeaf: number[] = [], pIn: number[] = [], pCx: number[] = [], pCy: number[] = [], pSign: number[] = [];
  const CV: number[] = [], CO: number[] = [];      // per corner: the point, and 1 for a corner of the piece (0: a point taken in on an edge)
  const leafPoly = new Int32Array(NL + 1);
  const cellEdges = new Set<number>();   // the directed edges of the pieces of the cell in hand
  const addPolygon = (v: number[], region: number, l: number, own: number[] | null): void => {
    const m = v.length;
    let cx = 0, cy = 0, area = 0, per = 0;
    for (let k = 0; k < m; k++) {
      const a = v[k]!, b = v[(k + 1) % m]!, ax = VX[a]!, ay = VY[a]!, bx = VX[b]!, by = VY[b]!;
      cx += ax; cy += ay; area += ax * by - bx * ay; per += Math.hypot(bx - ax, by - ay);
      CV.push(a); CO.push(1);
      // the piece on the other side has this very edge: nothing lies on it
      if (own && cellEdges.has(b * 67108864 + a)) continue;
      if (between(a, b)) { for (const w of scratch) { CV.push(w); CO.push(0); } continue; }
      if (!own) continue;
      // an edge inside the cell that no piece shares whole: the cell's own points that lie on it (to 0.1 mm: a point
      // cut on a neighbour's version of this edge can be a hair off this one)
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      scratch.length = 0;
      for (const w of own) {
        if (w === a || w === b) continue;
        const t = ((VX[w]! - ax) * dx + (VY[w]! - ay) * dy) / l2;
        if (t <= 1e-9 || t >= 1 - 1e-9) continue;
        const off = (VX[w]! - ax) * dy - (VY[w]! - ay) * dx;
        if (off * off < SNAP_M * SNAP_M * l2) scratch.push(w);
      }
      if (scratch.length > 1) scratch.sort((u, w) => ((VX[u]! - VX[w]!) * dx + (VY[u]! - VY[w]!) * dy));
      for (const w of scratch) { CV.push(w); CO.push(0); }
    }
    pStart.push(CV.length); pRegion.push(region); pLeaf.push(l); pIn.push(Math.abs(area) / 2 / (per || 1)); pCx.push(cx / m); pCy.push(cy / m); pSign.push(area < 0 ? -1 : 1);
  };
  for (let l = 0; l < NL; l++) {
    leafPoly[l] = pRegion.length;
    const ps = cellPieces[l];
    if (!ps) { addPolygon([corner[l * 4]!, corner[l * 4 + 1]!, corner[l * 4 + 2]!, corner[l * 4 + 3]!], top[leaves[l * 3 + 1]! * NX + leaves[l * 3]!]!, l, null); continue; }
    const own = new Set<number>();
    cellEdges.clear();
    for (const p of ps) for (let k = 0; k < p.v.length; k++) { own.add(p.v[k]!); cellEdges.add(p.v[k]! * 67108864 + p.v[(k + 1) % p.v.length]!); }
    const uniq = Array.from(own);
    for (const p of ps) addPolygon(p.v, p.region, l, uniq);
  }
  leafPoly[NL] = pRegion.length;
  const NP = pRegion.length, NC = CV.length;
  const cPoly = new Int32Array(NC);
  for (let p = 0; p < NP; p++) for (let c = pStart[p]!; c < pStart[p + 1]!; c++) cPoly[c] = p;

  // ---- heights. A lattice point no line passes through is the plan there. Any other corner is the plan read just
  // inside its own piece: the height of that side of the line.
  const CH = new Float64Array(NC);
  const CK = new Uint8Array(NC);          // 0 the plan at a lattice point, 1 a shortcut, 2 read inside the piece, 3 beside a wall, 4 a sliver's, from the pieces beside it (not read again)
  const CS = new Float32Array(NC);        // read twice: how much the plan changed between the two reads
  const insidePoly = (p: number, x: number, y: number): boolean => {
    const c0 = pStart[p]!, m = pStart[p + 1]! - c0;
    for (let k = 0; k < m; k++) {
      const a = CV[c0 + k]!, b = CV[c0 + (k + 1) % m]!;
      if ((VX[b]! - VX[a]!) * (y - VY[a]!) - (VY[b]! - VY[a]!) * (x - VX[a]!) < 0) return false;
    }
    return true;
  };
  const dir = [0, 0];
  /** the direction into the piece at a corner: the bisector of its angle (straight in, for a point on an edge) */
  const inward = (c: number): void => {
    const p = cPoly[c]!, c0 = pStart[p]!, m = pStart[p + 1]! - c0, k = c - c0;
    const v = CV[c]!, a = CV[c0 + (k + m - 1) % m]!, b = CV[c0 + (k + 1) % m]!;
    let ax = VX[a]! - VX[v]!, ay = VY[a]! - VY[v]!, bx = VX[b]! - VX[v]!, by = VY[b]! - VY[v]!;
    const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
    ax /= la; ay /= la; bx /= lb; by /= lb;
    // the inside is left of the way on to the next point in a counter-clockwise piece, right of it in a clockwise one.
    // The halfway line between the two edges points in at a corner that turns in and out at one that turns back (over
    // 180 degrees inside), and the way in along a wall decides which side of it a corner is read on.
    const sg = pSign[p]!, wx = -by * sg, wy = bx * sg;
    let ux = ax + bx, uy = ay + by;
    if (Math.hypot(ux, uy) < 1e-6) { ux = wx; uy = wy; } else if (ux * wx + uy * wy < 0) { ux = -ux; uy = -uy; }
    const lu = Math.hypot(ux, uy) || 1;
    dir[0] = ux / lu; dir[1] = uy / lu;
  };
  /** how far along that direction, up to `d`, is still inside the piece (0: nowhere to speak of) */
  const reach = (c: number, d: number): number => {
    const p = cPoly[c]!, v = CV[c]!;
    for (let k = 0; k < 6; k++, d /= 2) if (insidePoly(p, VX[v]! + dir[0]! * d, VY[v]! + dir[1]! * d)) return d;
    return 0;
  };
  const readAt = (c: number, d: number): number => { const v = CV[c]!; return read(VX[v]! + dir[0]! * d, VY[v]! + dir[1]! * d); };
  /** the plan just inside the piece at a corner: 3/4 in in, or less in a piece thinner than that */
  const oneRead = (c: number): number => {
    inward(c);
    const p = cPoly[c]!, d = reach(c, Math.min(nudge, pIn[p]!));
    if (d > 0) return readAt(c, d);
    const v = CV[c]!, dx = pCx[p]! - VX[v]!, dy = pCy[p]! - VY[v]!;
    return read(VX[v]! + dx / 2, VY[v]! + dy / 2);
  };
  /** two reads, 2 in and 4 in inside, carried to the line: right to 1/16 in where one read 3/4 in off a 3:1 slope is 1/4 in out */
  const twoReads = (c: number): number => {
    inward(c);
    const d = reach(c, 2 * Math.min(TWO_READ_M, pIn[cPoly[c]!]!));
    if (d <= 0) return oneRead(c);
    const near = readAt(c, d / 2), far = readAt(c, d);
    CS[c] = Math.abs(near - far);
    // (the plan steps between the two reads, steeper than 1:1 there: carried to the line it overshoots by the step, up
    // to 10 in at 451 Ponder Pl where the plan steps beside a curb's back on no line. The nearer read is the side.)
    if (CS[c]! > d / 2) { CS[c] = 0; return near; }
    return 2 * near - far;
  };
  const atPoint = new Map<number, number>();
  let shortcutChecks = 0, shortcutMisses = 0, shortcutWorst = 0;
  const shortcutMissesBy: Record<string, number> = {};
  for (let p = 0; p < NP; p++) {
    const r = pRegion[p]!, rg = r < 0 ? undefined : regions[r]!.r, walls = cellWalls[pLeaf[p]!], creases = cellCreases[pLeaf[p]!];
    // a sliver along a wall (where the cells cut the wall's line a hair from its own points) has no inside to read the
    // way into: its corners all take one side, the first one found, so its tops lie flat and the face beside it spans
    // the step. Read corner by corner, they took both sides and its tops stood on end over the wall's face.
    const thin = pIn[p]! < THIN_M;
    let thinX = 0, thinY = 0;
    for (let c = pStart[p]!; c < pStart[p + 1]!; c++) {
      const v = CV[c]!, x = VX[v]!, y = VY[v]!;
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
        if (on >= 0 && dOn >= WALL_ON_M) {
          const dx = SX1[on]! - SX0[on]!, dy = SY1[on]! - SY0[on]!, t = Math.max(0, Math.min(1, ((x - SX0[on]!) * dx + (y - SY0[on]!) * dy) / (dx * dx + dy * dy || 1)));
          if (!insidePoly(p, (x + SX0[on]! + dx * t) / 2, (y + SY0[on]! + dy * t) / 2)) on = -1;
        }
        if (on >= 0) {
          // The side is that of a point inside the piece a little way (1/8 in) from this corner, against the stretch of
          // wall nearest that point. A piece lies on one side of the wall where it meets it, so every corner of it on
          // the wall takes the same side. (Taken from the piece's middle or its corner furthest off the stretch the corner
          // is on, a piece past a bend of the wall was on one side of one stretch and the other side of the next, and
          // two corners of one piece read opposite sides: tops crossing over each other, 6 1/2 in slits at Bowfield.)
          const ccx = pCx[p]! - x, ccy = pCy[p]! - y, cl = Math.hypot(ccx, ccy), f = cl > SIDE_PROBE_M ? SIDE_PROBE_M / cl : 1;
          const tx = x + ccx * f, ty = y + ccy * f;
          let ts = on, td = Infinity;
          for (const s of walls) { const d = distToSeg(tx, ty, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!); if (d < td) { td = d; ts = s; } }
          // (at a joint of two stretches, the corner on both, it is read square to the stretch the piece lies beside:
          // read square to the other, the side of a corner where a wall turns 100 degrees was the wrong one, 11 1/2 in
          // slits at 4701 Bowfield Dr)
          if (ts !== on && distToSeg(x, y, SX0[ts]!, SY0[ts]!, SX1[ts]!, SY1[ts]!) <= dOn + 1e-7) on = ts;
          const tdx = SX1[ts]! - SX0[ts]!, tdy = SY1[ts]! - SY0[ts]!;
          const dx = SX1[on]! - SX0[on]!, dy = SY1[on]! - SY0[on]!, len = Math.hypot(dx, dy) || 1;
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
          const far = read(x + nx * WALL_READ_M, y + ny * WALL_READ_M), other = read(x - nx * WALL_READ_M, y - ny * WALL_READ_M);
          // (at a sharp bend of the wall (over 45 degrees), the corner on both stretches, the way square to one stretch
          // can run out across the other: there it is read near the line along the way into the piece)
          if (Math.min(Math.hypot(x - SX0[on]!, y - SY0[on]!), Math.hypot(x - SX1[on]!, y - SY1[on]!)) < WALL_ON_M) {
            const sideOf = (s: number, px: number, py: number) => (SX1[s]! - SX0[s]!) * (py - SY0[s]!) - (SY1[s]! - SY0[s]!) * (px - SX0[s]!) >= 0;
            for (const s of walls) {
              if (s === on || distToSeg(x, y, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) >= WALL_ON_M) continue;
              const ux = SX1[s]! - SX0[s]!, uy = SY1[s]! - SY0[s]!, ul = Math.hypot(ux, uy) || 1;
              if (Math.abs(ux * dy - uy * dx) / (ul * len) > 0.7 && sideOf(s, tx, ty) !== sideOf(s, x + nx * WALL_LOCAL_M[0]!, y + ny * WALL_LOCAL_M[0]!) && cl > 1e-9) { nx = ccx / cl; ny = ccy / cl; }
              break;
            }
          }
          let h = far, found = false;
          // First the step where it is: the plan read 3/4 in and then 2 in to each side of the line, square to it. Where
          // the two reads differ by 3 in or more the step lies between them, and this side's read is the side. (The reads
          // 20 in off are for a step that lies further off the line than that. Where two or three walls meet they can
          // fall across another wall's step: at a corner of walls at 4701 Bowfield Dr, the read 20 in off on the high
          // side was below the low side, and a corner of the high side was drawn low.)
          const off = (x - SX0[on]!) * nx + (y - SY0[on]!) * ny, fx = x - nx * off, fy = y - ny * off;
          let own = NaN;
          if (dOn >= WALL_ON_M) { const nd = VN[v]!; own = nd >= 0 && !onEdge[nd] ? node(nd % NXP, Math.floor(nd / NXP)) : oneRead(c); }
          for (const d of WALL_LOCAL_M) {
            const r = off > d && own === own ? own : read(fx + nx * Math.max(d, off), fy + ny * Math.max(d, off)), o = read(fx - nx * d, fy - ny * d);
            if (Math.abs(r - o) >= WALL_LOCAL_STEP_M) { h = r; found = true; break; }
          }
          // (a corner off the line keeps its own reading where that is this side's)
          if (!found && dOn >= WALL_ON_M) {
            if (Math.abs(own - far) < Math.abs(own - other)) { h = own; found = true; }
          }
          if (!found) for (const d of WALL_NEAR_M) {
            const r = read(x + nx * d, y + ny * d);
            if (Math.abs(r - far) < Math.abs(r - other)) { h = r; break; }
          }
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
      const nd = VN[v]!;
      if (nd >= 0 && !onEdge[nd]) { CH[c] = node(nd % NXP, Math.floor(nd / NXP)); continue; }
      CH[c] = oneRead(c); CK[c] = 2;
    }
  }
  // ---- one height per side. The corners round a point within 3/16 in of each other are one height (the highest
  // priority's: paving and pads are what was designed, the lawn ties to them); further apart they stay apart and a face
  // is drawn between them.
  // A piece's top never stands on end: the plan steps only on lines, and a piece lies between them. A corner read just
  // inside its piece can still fall across the plan's step where the step runs a hair inside the outline (468 Ponder
  // Pl, where the court meets the street 4 ft 3 in below it: a corner 1/32 in inside the court read the street, and the
  // court's and the gutter's tops rose 4 ft 3 in across 5/8 in). A corner further off the plan at the piece's middle than
  // a 1:1 slope and 3 in allow is read again on the way to the middle, where it is on the piece's own side of the step.
  // It is counted: the plan's step lies off its line there.
  let offLine = 0, offLineWorst = 0;
  const offLineAt: Array<[number, number, number]> = [];
  for (let p = 0; p < NP; p++) {
    if (pIn[p]! < THIN_M || !leafCut[pLeaf[p]!] || cellWalls[pLeaf[p]!]) continue;
    const r = pRegion[p]!, rg = r < 0 ? undefined : regions[r]!.r;
    if (rg?.flat) continue;
    // (only a piece whose corners disagree by more than that is looked at: it costs a read)
    let steep = false;
    for (let c = pStart[p]!; c < pStart[p + 1]! && !steep; c++) for (let o = c + 1; o < pStart[p + 1]!; o++) {
      if (Math.abs(CH[c]! - CH[o]!) > ON_END_M + Math.hypot(VX[CV[c]!]! - VX[CV[o]!]!, VY[CV[c]!]! - VY[CV[o]!]!)) { steep = true; break; }
    }
    if (!steep) continue;
    let zc = NaN;
    for (let c = pStart[p]!; c < pStart[p + 1]!; c++) {
      if (CK[c] !== 2) continue;
      const v = CV[c]!, dx = pCx[p]! - VX[v]!, dy = pCy[p]! - VY[v]!, d = Math.hypot(dx, dy);
      if (zc !== zc) zc = read(pCx[p]!, pCy[p]!);
      const allow = (f: number) => ON_END_M + (1 - f) * d;
      if (Math.abs(CH[c]! - zc) <= allow(0)) continue;
      let h = zc;
      for (const f of [0.25, 0.5]) { const z = read(VX[v]! + dx * f, VY[v]! + dy * f); if (Math.abs(z - zc) <= allow(f)) { h = z; break; } }
      offLine++;
      offLineWorst = Math.max(offLineWorst, Math.abs(CH[c]! - h));
      if (offLineAt.length < 400) offLineAt.push([Math.round(VX[v]! * 100) / 100, Math.round(VY[v]! * 100) / 100, Math.round(Math.abs(CH[c]! - h) / IN_M * 10) / 10]);
      CH[c] = h;
    }
  }
  const NV = VX.length;
  const vStart = new Int32Array(NV + 1);
  for (let c = 0; c < NC; c++) vStart[CV[c]! + 1]!++;
  for (let v = 0; v < NV; v++) vStart[v + 1]! += vStart[v]!;
  const vCorner = new Int32Array(NC), vFill = vStart.slice(0, NV);
  for (let c = 0; c < NC; c++) vCorner[vFill[CV[c]!]!++] = c;
  // A sliver of one finish (two outlines a hair apart, 451 Ponder Pl's court against the street laid beside it) has no
  // inside to read: read at its corners, its top stood on end between the two sides' heights, a slope of up to 8 in across
  // 1/32 in. Each corner read inside it takes, instead, the height of a piece of its own finish with some width that
  // shares the point, or else that of its own nearest corner that has one: the sliver lies flat with its finish, and the
  // face beside it spans the plan's step.
  for (let p = 0; p < NP; p++) {
    if (pIn[p]! >= THIN_M || pRegion[p]! < 0 || cellWalls[pLeaf[p]!]) continue;
    const c0 = pStart[p]!, c1 = pStart[p + 1]!, own = new Float64Array(c1 - c0).fill(NaN), any = new Float64Array(c1 - c0).fill(NaN);
    let anyOwn = false;
    for (let c = c0; c < c1; c++) {
      if (CK[c] !== 2) continue;
      const v = CV[c]!;
      let at = NaN;
      for (let k = vStart[v]!; k < vStart[v + 1]!; k++) {
        const o = vCorner[k]!, q = cPoly[o]!;
        if (q === p || pIn[q]! < THIN_M) continue;
        if (pRegion[q] === pRegion[p]) { own[c - c0] = CH[o]!; anyOwn = true; break; }
        // (else the piece beside it with width whose height there is nearest the plan at the point)
        if (at !== at) at = read(VX[v]!, VY[v]!);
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
        const d = Math.hypot(VX[CV[o]!]! - VX[CV[c]!]!, VY[CV[o]!]! - VY[CV[c]!]!);
        if (d < best) { best = d; CH[c] = own[o - c0]!; CK[c] = 4; }
      }
    }
  }
  // (a finish something else draws, a curb's top most often, never gives its height to the finish drawn beside it: the
  // gutter's edge took the height of the ground behind the curb wherever that was within 3/16 in of the paving, and the
  // curb, 6 in over the gutter's edge, stood 5.8 to 6.2 in over the paving at 468 Ponder Pl)
  const prio = (c: number): number => { const r = pRegion[cPoly[c]!]!; return r < 0 ? -Infinity : regions[r]!.r.emit === false ? -1e9 : regions[r]!.r.priority; };
  const order: number[] = [];
  for (let v = 0; v < NV; v++) {
    const c0 = vStart[v]!, c1 = vStart[v + 1]!;
    if (c1 - c0 < 2) continue;
    let lo = Infinity, hi = -Infinity;
    for (let k = c0; k < c1; k++) { const h = CH[vCorner[k]!]!; if (h < lo) lo = h; if (h > hi) hi = h; }
    if (hi === lo) continue;
    order.length = 0;
    for (let k = c0; k < c1; k++) order.push(vCorner[k]!);
    order.sort((a, b) => CH[a]! - CH[b]!);
    // one read each leaves two sides between 3/16 in and 1 in apart: that is a slope read at two places as often as a
    // step, so both sides are read twice and carried to the line
    let unsure = false;
    for (let k = 1; k < order.length && !unsure; k++) { const gap = CH[order[k]!]! - CH[order[k - 1]!]!; unsure = gap > weld && gap <= TWO_READ_MAX_M; }
    if (unsure) {
      for (const c of order) if (CK[c] === 2) CH[c] = twoReads(c);
      order.sort((a, b) => CH[a]! - CH[b]!);
    }
    for (let k = 0; k < order.length;) {
      let e = k + 1, best = order[k]!;
      // (where the plan bends within the 4 in of the two reads, carrying them to the line is out by up to what the
      // slope makes between them: a difference no larger than that is the slope, not a step)
      // (two reads of one side of a wall, square to the two stretches that meet at a bend, differ by what the slope
      // makes between them: within 1/2 in they are one side, the wall's steps being 4 in and more. 1/4 in apart, the
      // two pieces beside such a corner were left a hair apart with a face of 1/4 in between them.)
      while (e < order.length && CH[order[e]!]! - CH[order[e - 1]!]! <= Math.max(weld + Math.max(CS[order[e]!]!, CS[order[e - 1]!]!), CK[order[e]!] === 3 && CK[order[e - 1]!] === 3 ? WALL_WELD_M : 0)) { if (prio(order[e]!) > prio(best)) best = order[e]!; e++; }
      const h = CH[best]!;
      for (let q = k; q < e; q++) CH[order[q]!] = h;
      k = e;
    }
  }
  const tHeights = now();

  // ---- triangles
  const groupOf = new Map<string, number>();
  const groups: Array<{ owner: string; slot: string; color: readonly number[]; face: boolean; verts: number; tris: number }> = [];
  const group = (owner: string, slot: string, color: readonly number[], face: boolean): number => {
    const k = `${owner}|${slot}|${face ? 'f' : 't'}|${color.join(',')}`;
    let g = groupOf.get(k);
    if (g === undefined) { g = groups.length; groups.push({ owner, slot, color, face, verts: 0, tris: 0 }); groupOf.set(k, g); }
    return g;
  };
  const regionGroup = new Int32Array(NR + 1).fill(-2);   // -1: not emitted
  const groupFor = (r: number): number => {
    let g = regionGroup[r + 1]!;
    if (g === -2) {
      const rg = r < 0 ? open : regions[r]!.r;
      g = r >= 0 && regions[r]!.r.emit === false ? -1 : group(rg.owner, rg.slot, rg.color, false);
      regionGroup[r + 1] = g;
    }
    return g;
  };
  // drawn points: one per place, height, group. Normals are summed per place, height and shading class.
  const OX: number[] = [], OY: number[] = [], OZ: number[] = [], OG: number[] = [], ON: number[] = [], OU: number[] = [], OW: number[] = [];
  const NSX: number[] = [], NSY: number[] = [], NSZ: number[] = [];
  const eHead = new Int32Array(NV).fill(-1);
  const eNext: number[] = [], eOut: number[] = [], eCls: number[] = [];
  const drawn = (v: number, h: number, g: number, cls: number): number => {
    let slot = -1;
    for (let e = eHead[v]!; e >= 0; e = eNext[e]!) {
      const o = eOut[e]!;
      if (OZ[o] !== h) continue;
      if (OG[o] === g) return o;
      if (eCls[e] === cls) slot = ON[o]!;
    }
    if (slot < 0) { slot = NSX.length; NSX.push(0); NSY.push(0); NSZ.push(0); }
    const o = OX.length;
    OX.push(VX[v]!); OY.push(VY[v]!); OZ.push(h); OG.push(g); ON.push(slot); OU.push(VX[v]!); OW.push(VY[v]!);
    eOut.push(o); eCls.push(cls); eNext.push(eHead[v]!); eHead[v] = eOut.length - 1;
    if (g >= 0) groups[g]!.verts++;
    return o;
  };
  const loose = (x: number, y: number, z: number, g: number, slot: number, u: number, w: number): number => {
    const o = OX.length;
    OX.push(x); OY.push(y); OZ.push(z); OG.push(g); ON.push(slot); OU.push(u); OW.push(w);
    if (g >= 0) groups[g]!.verts++;
    return o;
  };
  const TA: number[] = [], TB: number[] = [], TC: number[] = [], TR: number[] = [];   // tops, cell by cell
  const FA: number[] = [], FB: number[] = [], FC: number[] = [];                       // faces
  const topTri = (a: number, b: number, c: number, r: number): void => {
    let ux = OX[b]! - OX[a]!, uy = OY[b]! - OY[a]!, uz = OZ[b]! - OZ[a]!, wx = OX[c]! - OX[a]!, wy = OY[c]! - OY[a]!, wz = OZ[c]! - OZ[a]!;
    if (Math.abs(ux * wy - uy * wx) <= 1e-14) return;      // no area in plan: nothing to draw
    // A triangle turned over in plan (a piece whose outline turns back by a hair, where two cut points a fraction of an
    // inch apart fall either side of the line between them) is drawn the right way up. Left out, its edges had no
    // partner and the ground beside them showed through (10 in slits beside a wall at 4701 Bowfield Dr).
    if (ux * wy - uy * wx < 0) { [b, c] = [c, b]; [ux, uy, uz, wx, wy, wz] = [wx, wy, wz, ux, uy, uz]; }
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    TA.push(a); TB.push(b); TC.push(c); TR.push(r);
    for (const o of [a, b, c]) { const s = ON[o]!; NSX[s]! += nx; NSY[s]! += ny; NSZ[s]! += nz; }
    const g = OG[a]!;
    if (g >= 0) groups[g]!.tris++;
  };
  const stepsBy = new Map<string, GroundStep>();
  const rims: number[] = [];                 // region, x0, y0, z0, x1, y1, z1 with the region on the left
  let faceTris = 0;
  const faceTri = (g: number, slot: number, x0: number, y0: number, z0: number, u0: number, x1: number, y1: number, z1: number, u1: number, x2: number, y2: number, z2: number, u2: number): void => {
    const nx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), ny = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
    const a = loose(x0, y0, z0, g, slot, u0, z0);
    const flip = nx * NSX[slot]! + ny * NSY[slot]! < 0;
    const b = flip ? loose(x2, y2, z2, g, slot, u2, z2) : loose(x1, y1, z1, g, slot, u1, z1);
    const c = flip ? loose(x1, y1, z1, g, slot, u1, z1) : loose(x2, y2, z2, g, slot, u2, z2);
    FA.push(a); FB.push(b); FC.push(c); groups[g]!.tris++; faceTris++;
  };
  /** the face between two pieces along the edge a to b: `pa`, `pb` on the left piece, `qa`, `qb` on the right; `wall`, a
   *  segment of the line it lies on, whose owner (a wall's, a pad's) then owns the face */
  const face = (va: number, vb: number, pa: number, pb: number, qa: number, qb: number, rp: number, rq: number, wall: number): void => {
    const ax = VX[va]!, ay = VY[va]!, bx = VX[vb]!, by = VY[vb]!, len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-9) return;
    const P: Finish = rp < 0 ? open : regions[rp]!.r, Q: Finish = rq < 0 ? open : regions[rq]!.r;
    const leftHigher = pa - qa + pb - qb > 0, low = leftHigher ? Q : P;
    const line = wall >= 0 ? lines[sLine[wall]!] : undefined;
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
      const s = NSX.length, sign = p0 - q0 + p1 - q1 > 0 ? 1 : -1;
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
  const edges = new Map<number, number>();    // a directed edge waiting for the piece on its other side: the corner it starts at
  const twice = new Map<number, number[]>();
  const leafTri = new Int32Array(NL + 1);
  /** the plan's largest jump on a to b: halved toward the larger difference until the two reads are within 1/4 in. How
   *  far it lies from b is left in `stepAt`. */
  let stepAt = 0;
  const stepIn = (ax: number, ay: number, za: number, bx: number, by: number): number => {
    let lo = 0, hi = 1, zl = za, zh = read(bx, by);
    const len = Math.hypot(bx - ax, by - ay);
    while ((hi - lo) * len > STEP_WITHIN_M) {
      const t = (lo + hi) / 2, zm = read(ax + (bx - ax) * t, ay + (by - ay) * t);
      if (Math.abs(zm - zl) > Math.abs(zh - zm)) { hi = t; zh = zm; } else { lo = t; zl = zm; }
    }
    stepAt = (1 - lo) * len;
    return Math.abs(zh - zl);
  };
  const ids: number[] = [], ear: number[] = [], straight: number[] = [], loop: number[] = [];
  const turn = (a: number, b: number, c: number): number => (OX[b]! - OX[a]!) * (OY[c]! - OY[a]!) - (OY[b]! - OY[a]!) * (OX[c]! - OX[a]!);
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
        const d = (OX[c]! - OX[a]!) ** 2 + (OY[c]! - OY[a]!) ** 2;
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
  for (let l = 0; l < NL; l++) {
    leafTri[l] = TA.length;
    const li = leaves[l * 3]!, lj = leaves[l * 3 + 1]!, ln = leaves[l * 3 + 2]!;
    for (let p = leafPoly[l]!; p < leafPoly[l + 1]!; p++) {
      const c0 = pStart[p]!, m = pStart[p + 1]! - c0, r = pRegion[p]!, rg = r < 0 ? undefined : regions[r]!.r, g = groupFor(r), cls = rg ? rg.heightClass : 0;
      ids.length = 0;
      let taken = false;
      for (let k = 0; k < m; k++) { ids.push(drawn(CV[c0 + k]!, CH[c0 + k]!, g, cls)); if (!CO[c0 + k]) taken = true; }
      // A corner on a straight run of the piece's outline (a cut along the line of an edge that ends inside the cell
      // lays a corner on the run of the piece beside it) is no corner to fan from or to fan to: a triangle from it
      // has no area, and the fan's next triangle runs straight past it and past its height (0.14 in slits at a curb's
      // corner, 468 Ponder Pl). Such a piece is clipped corner by corner, as one that took in points is.
      straight.length = 0;
      for (let k = 0; k < m; k++) {
        const a = CV[c0 + (k + m - 1) % m]!, b = CV[c0 + k]!, c = CV[c0 + (k + 1) % m]!;
        const ex = VX[c]! - VX[a]!, ey = VY[c]! - VY[a]!, cross = ex * (VY[b]! - VY[a]!) - ey * (VX[b]! - VX[a]!);
        const flat = Math.abs(cross) <= SNAP_M * Math.hypot(ex, ey);
        straight.push(flat ? 1 : 0);
        if (flat) taken = true;
      }
      const whole = !leafCut[l];
      // A piece whose outline passes one point twice (two cut lines a hair apart that meet again: an outline that runs
      // out along one and back along the other) is clipped as the loops it is made of, each on its own; a loop of two
      // points has no area and nothing to draw. Clipped whole, its cuts crossed the loops and left edges with no
      // partner (3 3/4 in slits at a driveway's edge, 2400 W Heiman St).
      let pinched = false;
      let bulge = NaN;
      for (let k = 1; k < m && !pinched; k++) for (let o = 0; o < k; o++) if (CV[c0 + k] === CV[c0 + o]) { pinched = true; break; }
      if (!pinched && ln === 1 && !rg?.flat && !rg?.exact && pIn[p]! >= BULGE_MIN_M && (!opts.fine || opts.fine(pCx[p]!, pCy[p]!))) {
        let sum = 0, n = 0;
        for (let k = 0; k < m; k++) if (CO[c0 + k]) { sum += CH[c0 + k]!; n++; }
        const z = read(pCx[p]!, pCy[p]!), off = n ? Math.abs(z - sum / n) : 0;
        // (beside a wall, a piece whose middle is within 4 in of the wall's line is drawn from its corners, which read
        // the wall's sides: the plan's step runs ragged by up to an inch either side of the line, and the middle of a
        // narrow piece can fall across it. It is only checked.)
        // (nor where its middle is 6 in or more off its corners: the plan steps inside it, on no line, and the middle can
        // lie on either side of that step)
        let clear = !cellWalls[l] || off <= UNEXPLAINED_M;
        if (clear) for (const s of cellWalls[l] ?? []) if (distToSeg(pCx[p]!, pCy[p]!, SX0[s]!, SY0[s]!, SX1[s]!, SY1[s]!) < WALL_MIDDLE_M) { clear = false; break; }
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
          if (!CO[c0 + k]) continue;
          const v = CV[c0 + k]!;
          if (Math.abs(read((pCx[p]! + VX[v]!) / 2, (pCy[p]! + VY[v]!) / 2) - (z + CH[c0 + k]!) / 2) <= STEP_LOOK_M) continue;
          const jump = stepIn(pCx[p]!, pCy[p]!, z, VX[v]!, VY[v]!);
          // (a wall's step found within 2 in of a corner the wall's side was read for is the wall's, a hair off its line)
          if (CK[c0 + k] !== 3 || stepAt > WALL_BESIDE_M) worst = Math.max(worst, jump);
        }
        if (worst > UNEXPLAINED_M) { const off = worst; noLine++; noLineWorst = Math.max(noLineWorst, off); if (noLineAt.length < 400) noLineAt.push([Math.round(pCx[p]! * 100) / 100, Math.round(pCy[p]! * 100) / 100, Math.round(off / IN_M * 10) / 10]); }
      }
      if (pinched) {
        loop.length = 0;
        for (let k = 0; k <= m; k++) {
          const v = CV[c0 + (k % m)]!, at = loop.findIndex(o => CV[c0 + o] === v);
          if (at < 0) { loop.push(k); continue; }
          ear.length = 0;
          for (const o of loop.splice(at + 1)) ear.push(o);
          ear.unshift(loop[at]!);
          if (ear.length >= 3) clip(r);
        }
      } else if (bulge === bulge) {
        // A piece of a cell at the least size (3.3 ft) whose middle the plan holds more than 1/2 in off the plane of its
        // corners (a tie-in slope that bends inside one lattice square, beside a wall the plan steps along: up to 13 in
        // off at 4701 Bowfield Dr) is fanned from its middle at the plan's height there. Every edge of its outline is
        // still an edge of one of its triangles, so it meets the pieces round it as before.
        const sl = NSX.length;
        NSX.push(0); NSY.push(0); NSZ.push(0);
        const mid = loose(pCx[p]!, pCy[p]!, bulge, g, sl, pCx[p]!, pCy[p]!);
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
        if (whole || pIn[p]! < CLIP_MIN_M) for (let k = 0; k < m && q < 0; k++) if (CO[c0 + k] && CO[c0 + (k + 1) % m] && CO[c0 + (k + m - 1) % m] && !straight[k] && !straight[(k + 1) % m] && !straight[(k + m - 1) % m]) q = k;
        if (q >= 0) for (let e = 1; e + 1 < m; e++) topTri(ids[q]!, ids[(q + e) % m]!, ids[(q + e + 1) % m]!, r);
        else if (whole && ln >= 2 && !rg?.flat && !rg?.exact) {
          // a whole cell with points on every side is fanned from its middle, where the plan has been read
          const cx = pCx[p]!, cy = pCy[p]!, s = NSX.length;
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
        const ca = c0 + k, cb = c0 + (k + 1) % m, a = CV[ca]!, b = CV[cb]!;
        const back = b * 67108864 + a, other = edges.get(back);
        if (other === undefined) {
          // (a sliver pinched shut can run the same edge twice: the second waits behind the first)
          const fwd = a * 67108864 + b;
          if (!edges.has(fwd)) edges.set(fwd, ca);
          else { const l = twice.get(fwd); if (l) l.push(ca); else twice.set(fwd, [ca]); }
          continue;
        }
        const waiting = twice.get(back);
        if (waiting?.length) edges.set(back, waiting.pop()!); else edges.delete(back);
        const q = cPoly[other]!, q0 = pStart[q]!, qm = pStart[q + 1]! - q0, oa = q0 + (other - q0 + 1) % qm;   // `other` starts at b, `oa` is at a
        const pa = CH[ca]!, pb = CH[cb]!, qa = CH[oa]!, qb = CH[other]!, rq = pRegion[q]!;
        if (rq !== r) {
          if (g === -1 && groupFor(rq) !== -1) rims.push(r, VX[a]!, VY[a]!, qa, VX[b]!, VY[b]!, qb);
          else if (groupFor(rq) === -1 && g !== -1) rims.push(rq, VX[b]!, VY[b]!, pb, VX[a]!, VY[a]!, pa);
        }
        if (pa === qa && pb === qb) continue;
        if (g === -1 || groupFor(rq) === -1) continue;   // whatever draws that region draws its own sides
        // (on a wall the face is the wall's; on the ring a pad was levelled on, the pad's edge)
        const on = ownedEdge(VX[a]!, VY[a]!, VX[b]!, VY[b]!);
        face(a, b, pa, pb, qa, qb, r, rq, on);
      }
    }
  }
  leafTri[NL] = TA.length;
  // an edge left without a partner is the window's own border, or a slit
  let openEdges = 0;
  const X1 = ox + NX * pitch, Y1 = oy + NY * pitch;
  const onBorder = (v: number, w: number): boolean => {
    const ax = VX[v]!, ay = VY[v]!, bx = VX[w]!, by = VY[w]!, e = 1e-6;
    return (Math.abs(ax - ox) < e && Math.abs(bx - ox) < e) || (Math.abs(ax - X1) < e && Math.abs(bx - X1) < e)
      || (Math.abs(ay - oy) < e && Math.abs(by - oy) < e) || (Math.abs(ay - Y1) < e && Math.abs(by - Y1) < e);
  };
  // Where pieces meet within a hair of each other (two outlines 0.1 mm apart, a corner a hair off a line) a few edges
  // can be left facing a gap of no width. Such edges run in a ring round the gap: the ring is sewn shut, with a face
  // wherever the pieces round it stand at different heights.
  const endOf = (c: number): number => { const p = cPoly[c]!, c0 = pStart[p]!; return c0 + (c - c0 + 1) % (pStart[p + 1]! - c0); };
  const startsAt = new Map<number, number[]>();
  const leftover: number[] = [];
  for (const c of [...edges.values(), ...[...twice.values()].flat()]) {
    if (onBorder(CV[c]!, CV[endOf(c)]!)) continue;
    leftover.push(c);
    const l = startsAt.get(CV[c]!);
    if (l) l.push(c); else startsAt.set(CV[c]!, [c]);
  }
  const sewnUp = new Set<number>();
  let sewn = 0;
  for (const c of leftover) {
    if (sewnUp.has(c)) continue;
    const ring = [c];
    sewnUp.add(c);
    let at = CV[endOf(c)]!;
    while (at !== CV[c]) {
      const next = startsAt.get(at)?.find(o => !sewnUp.has(o));
      if (next === undefined) break;
      sewnUp.add(next); ring.push(next); at = CV[endOf(next)]!;
    }
    if (at !== CV[c]) { openEdges += ring.length; continue; }
    sewn++;
    const k = ring.length, g = groupFor(pRegion[cPoly[c]!]!);
    // the gap takes, at each point, the height of the piece whose edge starts there
    for (let i = 0; i < k; i++) {
      const e = ring[i]!, n = ring[(i + 1) % k]!, rp = pRegion[cPoly[e]!]!, rq = pRegion[cPoly[n]!]!;
      if (CH[endOf(e)] !== CH[n] && groupFor(rp) !== -1 && groupFor(rq) !== -1) face(CV[e]!, CV[n]!, CH[e]!, CH[endOf(e)]!, CH[e]!, CH[n]!, rp, rq, -1);
    }
    if (g < 0) continue;
    const s = NSX.length; NSX.push(0); NSY.push(0); NSZ.push(1);
    const o = ring.map(e => loose(VX[CV[e]!]!, VY[CV[e]!]!, CH[e]!, g, s, VX[CV[e]!]!, VY[CV[e]!]!));
    for (let i = 1; i + 1 < k; i++) {
      const a = o[0]!, b = o[i + 1]!, d = o[i]!;      // the ring runs clockwise round the gap
      const nz = (OX[b]! - OX[a]!) * (OY[d]! - OY[a]!) - (OY[b]! - OY[a]!) * (OX[d]! - OX[a]!);
      if (nz === 0) continue;
      TA.push(a); TB.push(nz > 0 ? b : d); TC.push(nz > 0 ? d : b); TR.push(pRegion[cPoly[c]!]!); groups[g]!.tris++;
    }
  }

  // ---- typed arrays per owner and slot
  const NO = OX.length;
  const local = new Int32Array(NO);
  const out: GroundGroup[] = groups.map(g => ({ owner: g.owner, slot: g.slot, color: g.color, face: g.face,
    position: new Float32Array(g.verts * 3), normal: new Float32Array(g.verts * 3), uv: new Float32Array(g.verts * 2), index: new Uint32Array(g.tris * 3) }));
  const nv = new Int32Array(groups.length), nt = new Int32Array(groups.length);
  for (let o = 0; o < NO; o++) {
    const g = OG[o]!;
    if (g < 0) continue;
    const G = out[g]!, k = nv[g]!++, s = ON[o]!;
    local[o] = k;
    G.position[k * 3] = OX[o]!; G.position[k * 3 + 1] = OY[o]!; G.position[k * 3 + 2] = OZ[o]!;
    const nx = NSX[s]!, ny = NSY[s]!, nz = NSZ[s]!, nl = Math.hypot(nx, ny, nz);
    if (nl > 0) { G.normal[k * 3] = nx / nl; G.normal[k * 3 + 1] = ny / nl; G.normal[k * 3 + 2] = nz / nl; } else G.normal[k * 3 + 2] = 1;
    G.uv[k * 2] = OU[o]!; G.uv[k * 2 + 1] = OW[o]!;
  }
  const push = (a: number, b: number, c: number): void => {
    const g = OG[a]!;
    if (g < 0) return;
    const G = out[g]!, k = nt[g]!++;
    G.index[k * 3] = local[a]!; G.index[k * 3 + 1] = local[b]!; G.index[k * 3 + 2] = local[c]!;
  };
  for (let t = 0; t < TA.length; t++) push(TA[t]!, TB[t]!, TC[t]!);
  for (let t = 0; t < FA.length; t++) push(FA[t]!, FB[t]!, FC[t]!);
  let triangles = 0;
  for (const g of groups) triangles += g.tris;
  const tEmit = now();

  // ---- the drawn top at a point: the cell under it, then the few triangles of that cell
  const leafOf = new Int32Array(NX * NY);
  for (let l = 0; l < NL; l++) {
    const i = leaves[l * 3]!, j = leaves[l * 3 + 1]!, n = leaves[l * 3 + 2]!;
    for (let b = j; b < j + n; b++) leafOf.fill(l, b * NX + i, b * NX + i + n);
  }
  const PX = Float64Array.from(OX), PY = Float64Array.from(OY), PZ = Float64Array.from(OZ);
  const A = Int32Array.from(TA), B = Int32Array.from(TB), C = Int32Array.from(TC), R = Int32Array.from(TR);
  const found = { tri: -1, z: NaN };
  const locate = (x: number, y: number): boolean => {
    const i = Math.floor((x - ox) / pitch), j = Math.floor((y - oy) / pitch);
    if (!(i >= 0 && j >= 0 && i < NX && j < NY)) return false;
    const l = leafOf[j * NX + i]!;
    let best = -Infinity;
    found.tri = -1;
    for (let t = leafTri[l]!; t < leafTri[l + 1]!; t++) {
      const a = A[t]!, b = B[t]!, c = C[t]!, ax = PX[a]!, ay = PY[a]!, bx = PX[b]!, by = PY[b]!, cx = PX[c]!, cy = PY[c]!;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-14) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, q = 1 - u - w;
      const inside = Math.min(u, w, q);
      if (inside > best) { best = inside; found.tri = t; found.z = u * PZ[a]! + w * PZ[b]! + q * PZ[c]!; if (inside >= -1e-9) break; }
    }
    return found.tri >= 0;
  };

  /** a defect of the plan the mesh found, as a step of stats.steps: how many places, the worst, and where */
  const planDefect = (between: [string, string], n: number, worst: number, at: Array<[number, number, number]>): GroundStep[] =>
    n ? [{ between, lengthFt: Math.round(n * pitch / FT_M * 10) / 10, maxIn: Math.round(worst / IN_M * 100) / 100, places: n, at }] : [];
  return {
    groups: out,
    heightAt: (x, y) => (locate(x, y) ? found.z : plan(x, y)),
    finishAt: (x, y) => { if (!locate(x, y)) return -1; const r = R[found.tri]!; return r < 0 ? -1 : regions[r]!.orig; },
    rim: region => {
      const n = regions.findIndex(q => q.orig === region);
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
        ...planDefect(['plan', PLAN_NO_LINE], noLine, noLineWorst, noLineAt), ...planDefect(['plan', PLAN_OFF_LINE], offLine, offLineWorst, offLineAt)],
      unexplainedSteps: unexplained, unexplainedAt,
      shortcutChecks, shortcutMisses, shortcutWorstIn: Math.round((shortcutWorst / IN_M) * 1000) / 1000, shortcutMissesBy,
      ms: { paint: tPaint - t0, refine: tRefine - tPaint, cut: tCut - tRefine, heights: tHeights - tCut, emit: tEmit - tHeights, total: tEmit - t0 },
    },
  };
}
