/**
 * A drive that leaves the site across the parcel line where no street centre line is on record (ui/massingData
 * streetConnection: the apron runs from the drive's mouth on the line out onto the street the scene draws beyond it, on
 * the ground as it is). Before this the court stood on its plane right to the line with the street on the ground beyond
 * it (468 Ponder Pl, 12-10: the court 4 ft 3 in over the street at the line, no wall and no ramp).
 *
 * The grading plan now ties the drive to the street. The drive leaves the street, and crosses the sidewalk strip along
 * the frontage, on the ground as it is (the apron and the sidewalk both stand on it). Behind the strip the paving climbs
 * (or falls) to the court no steeper than the drive grade limit in any direction: the court is held within that grade
 * of the back of the strip, and where it already is, it is untouched. That takes the drive and whatever paving lies
 * within reach of the mouth (468 Ponder Pl: the drive forks 21 ft in, around a planted island, with the court 4 ft 5
 * in over the sidewalk), and the ground beside follows it through the plan's own tie-ins. Where the court does not
 * come within the limit inside the plan's tie-in reach (60 ft), the court is left as it is and the step on the parcel
 * line is a retaining wall across the drive, priced like any other wall, and the drive is reported as not reaching the
 * street within the limit (5525 Mt View Rd: the court 13 ft 7 in over the street at the line).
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
  /** false: the drive cannot climb to the court within the limit; a retaining wall stands across it on the parcel line */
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
}

/** A retaining wall the tie draws (terrain GradeWall's shape). */
export interface ParcelLineWall {
  path: Point[];
  bottomM: number;
  topM: number;
  height_ft: number;
  length_ft: number;
  face_sf: number;
  source: 'step';
}

/** The grade comes in and goes out over this run at the ends of the climb, metres (a vertical curve). */
export const PARCEL_TIE_CURVE_M = 2;
/** The sidewalk strip along the frontage, metres from the frontage line: the walk is centred 1.15 m inside it and is
 *  5 ft wide (entryWalk frontageWalks, walkGrading PROTECTED_WALK_M), so its back edge is 1.91 m in. The drive crosses
 *  it on the ground as it is, and begins to climb behind it. */
export const PARCEL_TIE_WALK_BAND_M = 1.15 + (5 * 0.3048) / 2;
/** The farthest the court is regraded from the back of the strip, metres (60 ft, the plan's tie-in reach). */
export const PARCEL_TIE_REACH_M = 18.3;
/** The least step that is a wall, metres (terrain's paved-edge walls: 0.25 m), the change in height that starts a new
 *  piece of one (0.15 m), and how far apart the wall is read, metres (2 m, as the paved-edge walls are). */
const MIN_WALL_M = 0.25, WALL_SPLIT_M = 0.15, WALL_STEP_M = 2;
const FT = 0.3048;

const tenth = (m: number) => Math.round((m / FT) * 10) / 10;
const dot = (ax: number, ay: number, bx: number, by: number) => ax * bx + ay * by;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** min(a, b) rounded where the two are within `k` of each other (a vertical curve where the climb meets the court),
 *  never above either and exactly the smaller elsewhere */
const softMin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };

/**
 * Tie the parcel-line aprons. `ground` is the ground as it is (the street, the apron and the sidewalk stand on it);
 * `plane` is the court; `onSite` says where the property is; `frontage` is the frontage line the sidewalk strip runs
 * along, when the plan has one. Returns the court held within the drive grade limit of each tied drive (unchanged
 * elsewhere), the walls where a drive cannot be tied within the reach, and a receipt per drive. An apron with no width
 * or length is left out.
 */
export function tieAtParcelLine(
  ground: (x: number, y: number) => number,
  aprons: ReadonlyArray<ParcelLineApron>,
  plane: (x: number, y: number) => number,
  maxGrade: number,
  onSite: (x: number, y: number) => boolean,
  frontage: ReadonlyArray<Point> = [],
): {
  plane: (x: number, y: number) => number;
  walls: ParcelLineWall[];
  ties: ParcelLineTie[];
} | null {
  const fromFrontage = (x: number, y: number) => {
    let best = Infinity;
    for (let i = 1; i < frontage.length; i++) {
      const a = frontage[i - 1]!, b = frontage[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
      best = Math.min(best, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
    }
    return best;
  };
  const walls: ParcelLineWall[] = [];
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
    const across = [0.15, 0.5, 0.85].map(t => t * W);
    // the sidewalk strip: the drive holds the ground as it is until all of its width is behind the strip (no strip where
    // the mouth is not on the frontage)
    let hold = 0;
    if (frontage.length >= 2 && across.some(s => fromFrontage(...point(s, 0)) < PARCEL_TIE_WALK_BAND_M))
      while (hold < 2 * PARCEL_TIE_WALK_BAND_M && across.some(s => fromFrontage(...point(s, -hold)) < PARCEL_TIE_WALK_BAND_M)) hold = Math.min(2 * PARCEL_TIE_WALK_BAND_M, hold + 0.05);
    const lowAt = (s: number) => ground(...point(clamp(s, 0, W), -hold));
    // across the strip the drive runs straight from the ground at the parcel line (the apron's) to the ground at the back
    // of the strip: the ground as it is at both ends, without a dip it might have between them
    const stripAt = (s: number, depth: number) => {
      const atLine = ground(...point(clamp(s, 0, W), 0));
      return hold > 0 ? atLine + (lowAt(s) - atLine) * clamp(depth / hold, 0, 1) : atLine;
    };
    const mid = W / 2;
    // how far in behind the strip the court is met, the vertical curve included, read straight in at nine places across
    // the mouth: within the reach the drive is tied; past it, it is not
    const samples = Array.from({ length: 9 }, (_, i) => (i / 8) * W);
    let reach = 0;
    for (const s of samples) {
      const low = lowAt(s);
      let r = 0;
      while (r <= PARCEL_TIE_REACH_M && Math.abs(plane(...point(s, -hold - r)) - low) > maxGrade * r - curveK + 1e-6) r += 0.1;
      reach = Math.max(reach, r);
    }
    const rise = (r: number) => plane(...point(mid, -hold - r)) - ground(...point(mid, 0));
    if (reach > PARCEL_TIE_REACH_M) {
      // too far below or above the street to meet it within the limit and the reach: the court stays as it is and the
      // step on the parcel line is a wall across the drive, read every 2 m along the mouth (the court just inside, the
      // ground just outside) and split where its height changes, as the plan's paved-edge walls are
      const n = Math.max(1, Math.ceil(W / WALL_STEP_M)), eps = 0.25;
      let chain: Point[] | null = null, bottom = 0, top = 0;
      const flush = () => {
        if (chain && top - bottom >= MIN_WALL_M) {
          let len = 0;
          for (let i = 1; i < chain.length; i++) len += Math.hypot(chain[i]![0] - chain[i - 1]![0], chain[i]![1] - chain[i - 1]![1]);
          const height_ft = tenth(top - bottom), length_ft = tenth(len);
          if (height_ft > 0 && length_ft > 0) walls.push({ path: chain, bottomM: bottom, topM: top, height_ft, length_ft, face_sf: Math.round(height_ft * length_ft * 10) / 10, source: 'step' });
        }
        chain = null;
      };
      for (let k = 0; k < n; k++) {
        const s0 = (k / n) * W, s1 = ((k + 1) / n) * W, sm = (s0 + s1) / 2;
        const zIn = plane(...point(sm, -eps)), zOut = ground(...point(sm, eps));
        const lo = Math.min(zIn, zOut), hi = Math.max(zIn, zOut);
        if (hi - lo < MIN_WALL_M) { flush(); continue; }
        if (chain && Math.abs(lo - bottom) < WALL_SPLIT_M && Math.abs(hi - top) < WALL_SPLIT_M) {
          chain.push(point(s1, 0)); bottom = (bottom + lo) / 2; top = (top + hi) / 2;
        } else { flush(); chain = [point(s0, 0), point(s1, 0)]; bottom = lo; top = hi; }
      }
      flush();
      // the grade a straight climb from the back of the strip to the court at the reach would need
      const need = Math.abs(plane(...point(mid, -hold - PARCEL_TIE_REACH_M)) - lowAt(mid)) / PARCEL_TIE_REACH_M;
      return [{ ramped: false, a, W, hold, reach: 0, mid, point, lowAt, stripAt, maxGrade: need, rise: rise(0), end: point(mid, 0) }];
    }
    return [{ ramped: true, a, W, hold, reach, mid, point, lowAt, stripAt, maxGrade, rise: rise(reach), end: point(mid, -hold - reach) }];
  });
  if (!tied.length) return null;
  const live = tied.filter(t => t.ramped).map(t => {
    // the box the regrading can reach, for a quick test
    const corners = [t.point(0, 0), t.point(t.W, 0), t.point(0, -t.hold - t.reach), t.point(t.W, -t.hold - t.reach)];
    const pad = t.reach + 2 * PARCEL_TIE_CURVE_M;
    const box = [Math.min(...corners.map(c => c[0])) - pad, Math.max(...corners.map(c => c[0])) + pad, Math.min(...corners.map(c => c[1])) - pad, Math.max(...corners.map(c => c[1])) + pad] as const;
    const [p] = t.a.mouth, ux = (t.a.mouth[1][0] - p[0]) / t.W, uy = (t.a.mouth[1][1] - p[1]) / t.W;
    const o = t.point(0, -1), nx = p[0] - o[0], ny = p[1] - o[1];
    return { ...t, box, local: (x: number, y: number) => ({ s: dot(x - p[0], y - p[1], ux, uy), d: dot(x - p[0], y - p[1], nx, ny) }) };
  });
  // the plan reads the court many times at one point (once for each paved area whose tie-in reaches it): kept per cm
  const memo = new Map<number, number>();
  const tiedAt = (x: number, y: number) => {
    const base = plane(x, y);
    if (!onSite(x, y)) return base;
    let z = base;
    for (const t of live) {
      const b = t.box;
      if (x < b[0] || x > b[1] || y < b[2] || y > b[3]) continue;
      const { s, d } = t.local(x, y);
      const depth = -d, sc = clamp(s, 0, t.W);
      // across the sidewalk strip the drive runs from the ground at the line to the ground at the back of the strip, and
      // paving beside it is held within the limit of the drive's edge; behind the strip, within the limit of its back
      const inStrip = depth < t.hold;
      const low = inStrip ? t.stripAt(sc, Math.max(0, depth)) : t.lowAt(sc);
      const dist = inStrip ? Math.abs(s - sc) : Math.hypot(s - sc, depth - t.hold);
      if (dist > t.reach + 2 * PARCEL_TIE_CURVE_M) continue;
      // held within the drive limit of the back of the strip, the climb rounded into the court over the curve
      const dz = z - low, room = maxGrade * dist;
      if (Math.abs(dz) <= room - curveK) continue;
      z = low + Math.sign(dz) * Math.max(0, softMin(Math.abs(dz), room, curveK));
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
    const from = t.point(t.mid, 0), path: Point[] = [from, ...(t.ramped ? [t.point(t.mid, -t.hold), t.end] : [t.point(t.mid, -1)])];
    return {
      id: t.a.id, ramped: t.ramped, from, to: t.end, lengthM: Math.round((t.a.lengthM + t.hold + t.reach) * 100) / 100,
      onSiteM: Math.round((t.hold + t.reach) * 100) / 100, holdM: Math.round(t.hold * 100) / 100, riseM: Math.round(t.rise * 100) / 100,
      maxGrade: Math.round(t.maxGrade * 1000) / 1000, path,
    };
  });
  return { plane: tiedPlane, walls, ties };
}
