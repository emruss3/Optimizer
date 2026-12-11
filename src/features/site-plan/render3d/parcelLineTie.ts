/**
 * A drive that leaves the site across the parcel line where no street centre line is on record (ui/massingData
 * streetConnection: the apron runs from the drive's mouth on the line out onto the street the scene draws beyond it, on
 * the ground as it is). Before this the court stood on its plane right to the line with the street on the ground beyond
 * it (468 Ponder Pl, 12-10: the court 4 ft 3 in over the street at the line, no wall and no ramp).
 *
 * The grading plan now ties the drive to the street. The drive leaves the street, and crosses the sidewalk strip along
 * the frontage, on the ground as it is (the apron and the sidewalk both stand on it). Behind the strip the paving climbs
 * (or falls) to the court no steeper than the grade each surface allows: the drive and its aisles the drive limit (12%),
 * parking stalls the court's own limit (4%, a stall tilted with a 12% aisle is not a parking space). The court is held
 * within those grades of the back of the strip, measured along the paving (a stall is reached at its own grade, so the
 * aisle beside a row of stalls climbs no faster than the stalls can follow it), and where it already is, it is untouched.
 * That takes the drive and whatever paving lies within reach of the mouth (468 Ponder Pl: the drive forks 21 ft in,
 * around a planted island, beside a double row of stalls, with the court 4 ft 5 in over the sidewalk), and the ground
 * beside follows it through the plan's own tie-ins.
 *
 * Two cases are left as the plan draws them, each with its receipt:
 * - a step at the mouth no more than a curb's face (6 in) is a curb-height lip the plan draws at every paved edge, not a
 *   court standing over its street (451 Ponder Pl: 5.7 to 6.2 in, the court below the walk);
 * - where the drive cannot climb to the court within the limit inside the plan's tie-in reach (60 ft), the court is not
 *   regraded and nothing is drawn across the drive: a wall there would close the site's only way in. The receipt says
 *   the drive does not reach the street within the limit, and the Grading tab lists it so (5525 Mt View Rd: the court
 *   13 ft over the street at the line; that needs the court plane itself to change).
 *
 * A mapped street takes its aprons through frontageGrade (tiePublicFrontage); this takes the rest.
 */
type Point = [number, number];
type Ring = Point[];

export interface ParcelLineApron {
  id: string;
  /** the drive's mouth on the parcel line */
  mouth: [Point, Point];
  /** how far the apron runs from the mouth out to its end on the street, metres */
  lengthM: number;
  /** the apron as drawn */
  ring: Ring;
}

export interface ParcelLineTie {
  id: string;
  /** false: the drive cannot climb to the court within the limit inside the reach; the court is left as it is */
  ramped: boolean;
  /** the two ends of the drive's tie, plan metres: the middle of its mouth on the parcel line (the street side of the
   *  line is the street's own ground, which the plan does not grade) and where the court is met */
  from: Point;
  to: Point;
  /** the apron's length plus the tie's, and how much of it lies on the site (the tie itself), metres */
  lengthM: number;
  onSiteM: number;
  /** rise from the ground at the mouth to the court, metres (negative where the court is lower) */
  riseM: number;
  /** the grade the climb takes, a fraction: the limit where it is ramped; where it is not, the grade a climb within the
   *  tie-in reach would need */
  maxGrade: number;
  /** the tie's centre line, parcel line to court */
  path: Point[];
  /** how far in from the parcel line the drive holds the ground as it is (the sidewalk strip), metres */
  holdM: number;
  /** the court's step over the ground at the mouth before the tie, median across the mouth, metres (signed: positive
   *  where the court stands above the street) */
  stepM: number;
}

export interface ParcelLineOptions {
  /** the steepest grade the paving may take at a point, a fraction (parking stalls: the court's limit); default the
   *  drive limit everywhere */
  limitAt?: (x: number, y: number) => number;
  /** a step at the mouth no more than this, metres (median across the mouth), is left as the plan draws it; default a
   *  curb's face, 6 in */
  leaveStepM?: number;
}

/** The grade comes in and goes out over this run at the ends of the climb, metres (a vertical curve). */
export const PARCEL_TIE_CURVE_M = 2;
/** The sidewalk strip along the frontage, metres from the frontage line: the walk is centred 1.15 m inside it and is
 *  5 ft wide (entryWalk frontageWalks, walkGrading PROTECTED_WALK_M), so its back edge is 1.91 m in. The drive crosses
 *  it on the ground as it is, and begins to climb behind it. */
export const PARCEL_TIE_WALK_BAND_M = 1.15 + (5 * 0.3048) / 2;
/** The farthest in from the back of the strip the drive's own climb may run, metres (60 ft, the plan's tie-in reach). */
export const PARCEL_TIE_REACH_M = 18.3;
/** A curb's face, metres: a step at the mouth no more than this is the plan's curb-height lip, left as it is. */
export const PARCEL_TIE_CURB_M = 6 * 0.0254;
/** How far round the mouth the paving may be regraded (stalls at their own grade spread the climb), metres, and the
 *  spacing the grade field is worked on, metres. */
const FIELD_REACH_M = 50, FIELD_STEP_M = 0.5;
/** A path over the grid's 16 directions is up to 2.75% longer than the straight line (1 / cos 13.3 deg), and reading
 *  between grid points on triangles adds up to as much again where two climbs meet: the field is worked a little under
 *  each limit so that no straight line on the paving is steeper than it. */
const GRID_SLACK = 0.95;

const dot = (ax: number, ay: number, bx: number, by: number) => ax * bx + ay * by;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** min(a, b) rounded where the two are within `k` of each other (a vertical curve where the climb meets the court),
 *  never above either and exactly the smaller elsewhere; its slope is always between the two slopes */
const softMin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };

/**
 * The highest and lowest the paving may stand at each point of a grid, given heights held at some of its cells and the
 * grade allowed per cell: the cheapest climb from any held cell, along any path over the grid (16 directions), where a
 * step between two cells may rise their mean grade times its length. Dijkstra over the grid, once for the top (held
 * height plus the climb) and once for the bottom.
 */
function gradeEnvelope(nx: number, ny: number, step: number, grade: Float64Array, held: Float64Array): { top: Float64Array; bottom: Float64Array } {
  const moves: Array<[number, number, number]> = [];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2]] as const)
    for (const sg of [1, -1]) moves.push([dx * sg, dy * sg, Math.hypot(dx, dy) * step]);
  const run = (sign: number) => {
    const dist = new Float64Array(nx * ny).fill(Infinity);
    // a binary heap of cell indices keyed by dist
    const heap = new Int32Array(nx * ny * 4); let size = 0;
    const push = (i: number) => {
      let k = size++; heap[k] = i;
      while (k > 0) { const p = (k - 1) >> 1; if (dist[heap[p]!]! <= dist[i]!) break; heap[k] = heap[p]!; k = p; }
      heap[k] = i;
    };
    const pop = () => {
      const top = heap[0]!, last = heap[--size]!;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1; if (l >= size) break;
        const r = l + 1, c = r < size && dist[heap[r]!]! < dist[heap[l]!]! ? r : l;
        if (dist[heap[c]!]! >= dist[last]!) break;
        heap[k] = heap[c]!; k = c;
      }
      heap[k] = last;
      return top;
    };
    for (let i = 0; i < nx * ny; i++) if (Number.isFinite(held[i]!)) { dist[i] = sign * held[i]!; push(i); }
    const done = new Uint8Array(nx * ny);
    while (size > 0) {
      const i = pop();
      if (done[i]) continue;
      done[i] = 1;
      const ix = i % nx, iy = (i - ix) / nx, d = dist[i]!, g = grade[i]!;
      for (const [dx, dy, len] of moves) {
        const jx = ix + dx, jy = iy + dy;
        if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) continue;
        const j = jy * nx + jx;
        if (done[j]) continue;
        const nd = d + len * GRID_SLACK * (g + grade[j]!) / 2;
        if (nd < dist[j]! && size < heap.length) { dist[j] = nd; push(j); }
      }
    }
    return dist;
  };
  const top = run(1), low = run(-1), bottom = new Float64Array(nx * ny);
  for (let i = 0; i < nx * ny; i++) bottom[i] = -low[i]!;
  return { top, bottom };
}

interface Field { key: string; limitAt: (x: number, y: number) => number; nx: number; ny: number; s0: number; top: Float64Array; bottom: Float64Array }
/** The grade field depends on the ground, the mouth and the grades, not on the court's height (the plan is balanced by
 *  moving the court up and down, and ties the drive at every try): kept per apron. */
const fields = new WeakMap<ParcelLineApron, Field>();

/**
 * Tie the parcel-line aprons. `ground` is the ground as it is (the street, the apron and the sidewalk stand on it);
 * `plane` is the court; `onSite` says where the property is; `frontage` is the frontage line the sidewalk strip runs
 * along, when the plan has one. Returns the court held within the grade limits of each tied drive (unchanged elsewhere)
 * and a receipt per drive. An apron with no width or length is left out.
 */
export function tieAtParcelLine(
  ground: (x: number, y: number) => number,
  aprons: ReadonlyArray<ParcelLineApron>,
  plane: (x: number, y: number) => number,
  maxGrade: number,
  onSite: (x: number, y: number) => boolean,
  frontage: ReadonlyArray<Point> = [],
  options: ParcelLineOptions = {},
): {
  plane: (x: number, y: number) => number;
  ties: ParcelLineTie[];
} | null {
  const limitAt = options.limitAt ?? (() => maxGrade);
  const leaveStepM = options.leaveStepM ?? PARCEL_TIE_CURB_M;
  const fromFrontage = (x: number, y: number) => {
    let best = Infinity;
    for (let i = 1; i < frontage.length; i++) {
      const a = frontage[i - 1]!, b = frontage[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
      best = Math.min(best, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
    }
    return best;
  };
  const curveK = maxGrade * PARCEL_TIE_CURVE_M;
  const tied = aprons.flatMap(a => {
    const [p, q] = a.mouth;
    const W = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!(W >= 1) || !(a.lengthM >= 1) || a.ring.length < 3) return [];
    const ux = (q[0] - p[0]) / W, uy = (q[1] - p[1]) / W;
    // toward the street: the side of the mouth the apron lies on
    let nx = -uy, ny = ux;
    const cx = a.ring.reduce((t, v) => t + v[0], 0) / a.ring.length, cy = a.ring.reduce((t, v) => t + v[1], 0) / a.ring.length;
    if (dot(cx - p[0], cy - p[1], nx, ny) < 0) { nx = -nx; ny = -ny; }
    // `s` along the mouth, `d` toward the street (negative on the site)
    const point = (s: number, d: number): Point => [p[0] + ux * s + nx * d, p[1] + uy * s + ny * d];
    const local = (x: number, y: number) => ({ s: dot(x - p[0], y - p[1], ux, uy), depth: -dot(x - p[0], y - p[1], nx, ny) });
    const across = [0.15, 0.5, 0.85].map(t => t * W);
    // the sidewalk strip: the drive holds the ground as it is until all of its width is behind the strip (no strip where
    // the mouth is not on the frontage)
    let hold = 0;
    if (frontage.length >= 2 && across.some(s => fromFrontage(...point(s, 0)) < PARCEL_TIE_WALK_BAND_M))
      while (hold < 2 * PARCEL_TIE_WALK_BAND_M && across.some(s => fromFrontage(...point(s, -hold)) < PARCEL_TIE_WALK_BAND_M)) hold = Math.min(2 * PARCEL_TIE_WALK_BAND_M, hold + 0.05);
    // across the strip the drive runs straight from the ground at the parcel line (the apron's) toward the ground at the
    // back of the strip, without a dip the ground might have between them, and no steeper than the drive limit: where the
    // ground falls or climbs faster across the strip (468 Ponder Pl: 10 in over its 6 ft 5 in), the drive's back edge
    // stands that much off the ground and the climb behind takes it up
    const lineAt = (s: number) => ground(...point(clamp(s, 0, W), 0));
    const lowAt = (s: number) => {
      const atLine = lineAt(s), room = maxGrade * GRID_SLACK * hold;
      return atLine + clamp(ground(...point(clamp(s, 0, W), -hold)) - atLine, -room, room);
    };
    const stripAt = (s: number, depth: number) => {
      const atLine = lineAt(s);
      return hold > 0 ? atLine + (lowAt(s) - atLine) * clamp(depth / hold, 0, 1) : atLine;
    };
    const mid = W / 2;
    const samples = Array.from({ length: 9 }, (_, i) => (i / 8) * W);
    // the court's step over the ground at the mouth, read just either side of the line
    const steps = samples.map(s => plane(...point(s, -0.25)) - ground(...point(s, 0.25))).sort((x, y) => x - y);
    const stepM = steps[4]!;
    const rise = (r: number) => plane(...point(mid, -hold - r)) - ground(...point(mid, 0));
    const base = { a, W, hold, mid, point, local, lowAt, stripAt, stepM };
    if (Math.abs(stepM) <= leaveStepM) return [];
    // how far in behind the strip the drive's own climb meets the court, the vertical curve included, read straight in
    // at nine places across the mouth: within the reach the drive is tied; past it, it is not
    let reach = 0;
    for (const s of samples) {
      const low = lowAt(s);
      let r = 0;
      while (r <= PARCEL_TIE_REACH_M && Math.abs(plane(...point(s, -hold - r)) - low) > maxGrade * r - curveK + 1e-6) r += 0.1;
      reach = Math.max(reach, r);
    }
    if (reach > PARCEL_TIE_REACH_M) {
      // the grade a straight climb from the back of the strip to the court at the reach would need
      const need = Math.abs(plane(...point(mid, -hold - PARCEL_TIE_REACH_M)) - lowAt(mid)) / PARCEL_TIE_REACH_M;
      return [{ ...base, ramped: false, live: false, reach: 0, maxGrade: need, rise: rise(0), end: point(mid, 0) }];
    }
    // the grade field round the mouth, on a grid in (s, depth): the drive across the strip is held at its own heights,
    // and every other cell may stand within the grade its surface allows of them, measured along the paving
    const R = FIELD_REACH_M, h = FIELD_STEP_M, s0 = -R;
    const fx = Math.ceil((W + 2 * R) / h) + 1, fy = Math.ceil((hold + R) / h) + 1;
    const key = `${W.toFixed(3)}:${hold.toFixed(3)}:${maxGrade}:${lowAt(mid).toFixed(4)}`;
    let field = fields.get(a);
    if (!field || field.key !== key || field.limitAt !== limitAt) {
      const grade = new Float64Array(fx * fy), held = new Float64Array(fx * fy).fill(NaN);
      for (let iy = 0; iy < fy; iy++) for (let ix = 0; ix < fx; ix++) {
        const s = s0 + ix * h, depth = iy * h, i = iy * fx + ix;
        grade[i] = limitAt(...point(s, -depth));
        // the drive across the strip, held one grid step past each of its edges so that the grid meets it where it ends
        if (depth < hold + h && s > -h && s < W + h) held[i] = stripAt(s, depth);
      }
      // a cell takes the least grade within one grid step of it, so a stall's edge is read between points that all hold the
      // stall's grade (the aisle's first half metre beside a stall climbs with the stall)
      const least = new Float64Array(fx * fy);
      for (let iy = 0; iy < fy; iy++) for (let ix = 0; ix < fx; ix++) {
        let g = Infinity;
        for (let jy = Math.max(0, iy - 1); jy <= Math.min(fy - 1, iy + 1); jy++) for (let jx = Math.max(0, ix - 1); jx <= Math.min(fx - 1, ix + 1); jx++) g = Math.min(g, grade[jy * fx + jx]!);
        least[iy * fx + ix] = g;
      }
      field = { key, limitAt, nx: fx, ny: fy, s0, ...gradeEnvelope(fx, fy, h, least, held) };
      fields.set(a, field);
    }
    // the field must let the court be by its edge, or the court would jump back to its plane there: if it does not, the
    // drive is not tied within reach
    const f = field;
    let relaxed = true;
    for (let iy = 0; iy < fy && relaxed; iy++) for (let ix = 0; ix < fx; ix++) {
      if (iy !== fy - 1 && ix !== 0 && ix !== fx - 1) continue;
      const pt = point(s0 + ix * h, -iy * h);
      if (!onSite(...pt)) continue;
      const z = plane(...pt), i = iy * fx + ix;
      if (z > f.top[i]! - curveK || z < f.bottom[i]! + curveK) { relaxed = false; break; }
    }
    if (!relaxed) {
      const need = Math.abs(plane(...point(mid, -hold - PARCEL_TIE_REACH_M)) - lowAt(mid)) / PARCEL_TIE_REACH_M;
      return [{ ...base, ramped: false, live: false, reach: 0, maxGrade: need, rise: rise(0), end: point(mid, 0) }];
    }
    return [{ ...base, ramped: true, live: true, reach, field: f, maxGrade, rise: rise(reach), end: point(mid, -hold - reach) }];
  });
  if (!tied.length) return null;
  const live = tied.flatMap(t => t.live && 'field' in t && t.field ? [{ ...t, field: t.field as Field }] : []);
  const read = (arr: Float64Array, f: Field, s: number, depth: number) => {
    const gx = clamp((s - f.s0) / FIELD_STEP_M, 0, f.nx - 1 - 1e-9), gy = clamp(depth / FIELD_STEP_M, 0, f.ny - 1 - 1e-9);
    const ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy, i = iy * f.nx + ix;
    // on the cell's two triangles, split along the diagonal that changes more (the way the climb runs), so a read between
    // grid points is not steeper than the grid points themselves allow beyond the slack
    const z00 = arr[i]!, z10 = arr[i + 1]!, z01 = arr[i + f.nx]!, z11 = arr[i + f.nx + 1]!;
    if (Math.abs(z11 - z00) >= Math.abs(z10 - z01)) return tx >= ty ? z00 + (z10 - z00) * tx + (z11 - z10) * ty : z00 + (z01 - z00) * ty + (z11 - z01) * tx;
    return tx + ty <= 1 ? z00 + (z10 - z00) * tx + (z01 - z00) * ty : z11 + (z01 - z11) * (1 - tx) + (z10 - z11) * (1 - ty);
  };
  // the plan reads the court many times at one point (once for each paved area whose tie-in reaches it): kept per cm
  const memo = new Map<number, number>();
  const tiedAt = (x: number, y: number) => {
    let z = plane(x, y);
    if (!onSite(x, y)) return z;
    for (const t of live) {
      const { s, depth } = t.local(x, y);
      if (depth < 0 || depth > t.hold + FIELD_REACH_M || s < -FIELD_REACH_M || s > t.W + FIELD_REACH_M) continue;
      // the drive across the strip, at its own heights
      if (depth <= t.hold && s >= 0 && s <= t.W) { z = t.stripAt(s, depth); continue; }
      const top = read(t.field.top, t.field, s, depth), bottom = read(t.field.bottom, t.field, s, depth);
      // held within the field, the climb rounded into the court over the curve
      z = Math.min(top, -softMin(-softMin(z, top, curveK), -bottom, curveK));
    }
    return z;
  };
  const tiedPlane = live.length ? (x: number, y: number) => {
    const key = Math.round(x * 100) * 4_000_037 + Math.round(y * 100);
    const kept = memo.get(key);
    if (kept !== undefined) return kept;
    const z = tiedAt(x, y);
    if (memo.size < 2_000_000) memo.set(key, z);
    return z;
  } : plane;
  const ties: ParcelLineTie[] = tied.map(t => {
    const from = t.point(t.mid, 0), path: Point[] = [from, ...(t.live ? [t.point(t.mid, -t.hold), t.end] : [t.point(t.mid, -1)])];
    return {
      id: t.a.id, ramped: t.ramped, from, to: t.end, lengthM: Math.round((t.a.lengthM + t.hold + t.reach) * 100) / 100,
      onSiteM: Math.round((t.hold + t.reach) * 100) / 100, holdM: Math.round(t.hold * 100) / 100, riseM: Math.round(t.rise * 100) / 100,
      maxGrade: Math.round(t.maxGrade * 1000) / 1000, path, stepM: Math.round(t.stepM * 1000) / 1000,
    };
  });
  return { plane: tiedPlane, ties };
}
