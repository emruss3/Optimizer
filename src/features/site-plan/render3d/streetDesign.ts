// Streets designed the way they are built (owner, 11-30: "Think about how a street is built/designed. There are
// probably codes for this"): a profile along each centreline, then the cross-section swept along it, then the ground
// tied back to the existing grade. Assumed for the picture, not a construction drawing.
//
//  1. Profile. Stations along the centreline read the existing ground. The design follows the ground's trend, not its
//     bumps, held to the street's steepest grade, with grade changes rounded by parabolic vertical curves whose rate is
//     set by AASHTO's K for the design speed (a crest and a sag differ). A street end that meets another street takes
//     that street's elevation there; any other end meets the existing ground.
//  2. Section. A crown at the centreline above the pavement edge, a curb, then the walk and strip sloping to the curb.
//  3. Tie-in. Beyond the section the ground rises or falls to the existing grade no faster than the tie-in slope (cut
//     where the street is below the ground, fill where it is above). Building pads are set from the street at the
//     frontage, and tied back the same way.
import type { Terrain } from './terrain';

/** The design standards, each with where it comes from. Metres and fractions. */
export const STREET_STANDARDS = {
  /** Steepest grade of a residential local street: 10% (Metro Public Works subdivision street specifications; the
   *  engine's street_grade_max_pct). Minor local streets may reach 12%; this keeps the residential limit. */
  maxGrade: 0.10,
  /** Steepest grade of a private lane or shared drive: 15% (the engine's private_drive_grade_max_pct, the standard its
   *  test rows state since 11-10; 17% is allowed for 100 ft, not drawn here). */
  laneMaxGrade: 0.15,
  /** Flattest grade a curbed street keeps for drainage: 1% (Metro Stormwater Management Manual: curb-and-gutter grades
   *  not below 1% without approval). Reported where the ground leaves the profile flatter; not forced. */
  minGrade: 0.01,
  /** AASHTO K (feet of curve per percent of grade change) for a 30 mph local street (Metro Public Works design speed):
   *  crest 19, sag 37 (AASHTO Green Book, stopping sight distance). The Subdivision Regulations require K and design
   *  speed on the plans, to AASHTO. */
  kCrestFt: 19,
  kSagFt: 37,
  /** Crown: 4 in at the centreline above the edge of pavement (Metro Stormwater Manual; standard sections E-300 to E-302). */
  crownM: 4 * 0.0254,
  /** Curb height behind the gutter (a 6 in standard curb). */
  curbM: 6 * 0.0254,
  /** The pavement section under streets, alleys, drives and parking: 3 in asphalt on 8 in stone base (the cost set's
   *  rule_asphalt_in and rule_base_in, from the Classic Craft alley section on The Lanes). The ground is cut to the
   *  bottom of it, so the earthwork is measured to that subgrade (owner, 12-08: "Make sure you're taking into account the
   *  cut / fill for the cross section of the roads, alleys, driveways"). */
  pavementSectionM: (3 + 8) * 0.0254,
  /** The walk and planting strip behind the curb, and their slope toward it (2%). */
  verge: { widthM: 15 * 0.3048, slope: 0.02 },
  /** Cut and fill slopes back to the existing ground: 3 horizontal to 1 vertical (engine grading_tie_in_slope_run). */
  tieInRun: 3,
  /** How far a tie-in is searched before the ground is left as it is (engine grading_tie_in_reach_max_ft, 60 ft). */
  tieInReachM: 60 * 0.3048,
  /** Pad above the street at the frontage: 12 in plus 2% of the distance (IRC R403.1.7.3, as the engine applies it);
   *  a pad more than 3 ft below that is set to its own ground instead (engine grading_pad_fill_to_street_max_ft). */
  padRiseM: 12 * 0.0254, padRisePct: 0.02, padFillMaxM: 3 * 0.3048,
  /** Steepest driveway from the street to a pad: 12% (engine grading_drive_max_pct, confirmed by the owner). */
  driveMaxGrade: 0.12,
  /** Station spacing along a centreline. */
  stationM: 5,
  /** The ground's trend the profile follows: a running mean over this length, so a bump shorter than it is graded out. */
  trendM: 60,
} as const;

export type Line = Array<[number, number]>;
export interface StreetProfile {
  id: string;
  /** stations: position, distance along, existing ground and design elevation, metres */
  pts: Array<[number, number]>;
  s: number[];
  ground: number[];
  design: number[];
  /** the steepest design grade, and the tightest vertical curve as K (feet per percent) */
  maxGrade: number;
  minK: number | null;
  /** runs flatter than the drainage minimum, metres of street */
  flatM: number;
  /** where this street takes another street's elevation: its station index, the other street, and the difference
   *  between the two designs there (metres; 0 when the junction holds) */
  junctions: Array<{ at: number; with: string; dz: number }>;
}

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Points every `step` metres along a polyline, with their distance along it. */
export function stationsAlong(line: Line, step: number): { pts: Array<[number, number]>; s: number[] } {
  const pts: Array<[number, number]> = [], s: number[] = [];
  let total = 0;
  for (let i = 1; i < line.length; i++) total += dist(line[i - 1]!, line[i]!);
  if (!(total > 0)) return { pts: line.length ? [line[0]!] : [], s: line.length ? [0] : [] };
  const n = Math.max(1, Math.round(total / step));
  let seg = 0, segStart = 0;
  for (let k = 0; k <= n; k++) {
    const at = (total * k) / n;
    while (seg < line.length - 2 && segStart + dist(line[seg]!, line[seg + 1]!) < at) { segStart += dist(line[seg]!, line[seg + 1]!); seg++; }
    const a = line[seg]!, b = line[seg + 1] ?? a, len = dist(a, b) || 1, t = Math.min(1, Math.max(0, (at - segStart) / len));
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    s.push(at);
  }
  return { pts, s };
}

/**
 * A street profile: stations `ground`, spacing `ds`; `pins` fix an elevation at a station (an end at the existing
 * ground, or at another street). The design follows the ground's trend inside the grade limit, and each grade change is
 * spread over a vertical curve no sharper than K allows. Returns the design elevations.
 */
export function designProfile(ground: number[], ds: number, pins: Map<number, number>, std: { maxGrade: number; kCrestFt: number; kSagFt: number; trendM: number } = STREET_STANDARDS): number[] {
  const n = ground.length;
  if (n === 0) return [];
  if (n === 1) return [pins.get(0) ?? ground[0]!];
  // the ground's trend: a running mean over trendM, so a bump shorter than that is graded out
  const half = Math.max(1, Math.round(std.trendM / ds / 2));
  const trend = ground.map((_, i) => {
    let t = 0, c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) { t += ground[j]!; c++; }
    return t / c;
  });
  const g = std.maxGrade * ds;
  // the largest change of grade between stations a vertical curve allows: L(ft) = K * A(%), so A per foot is 1/K
  const crest = (ds / 0.3048) / std.kCrestFt / 100, sag = (ds / 0.3048) / std.kSagFt / 100;
  // Audit 99ebcc9 (4701 Bowfield Dr: the longest street's sag curve at K 21 against 37): alternating projections did not
  // converge, and the grade clamp after them put kinks back. The design is now the closest profile to the trend that
  // holds every limit at once: the pins, each grade within the limit, each change of grade within the crest and sag K.
  let z = solveProfile(trend, pins, g, -crest * ds, sag * ds);
  // Drainage: a curbed street keeps 1% beyond a vertical curve's level point (2·K·1%, about 74 ft at K 37). Where the
  // ground leaves a longer level run, the run is aimed at a 1.2% fall toward its lower end and the profile solved
  // again within every limit (audit 99ebcc9, Bowfield: runs of 121 to 195 ft were reported, not cured).
  const minGrade = (std as { minGrade?: number }).minGrade ?? STREET_STANDARDS.minGrade;
  const levelRun = Math.ceil((2 * std.kSagFt * minGrade * 100 * 0.3048) / ds) + 1;
  const target = trend.slice();
  for (let round = 0; round < 3; round++) {
    let changed = false;
    for (let i = 0; i < n - 1;) {
      if (Math.abs(z[i + 1]! - z[i]!) / ds >= minGrade) { i++; continue; }
      let j = i;
      while (j < n - 1 && Math.abs(z[j + 1]! - z[j]!) / ds < minGrade) j++;
      if (j - i > levelRun) {
        // fall toward the lower end of the run (or along the street's overall fall where it is level)
        const dir = Math.sign((z[j]! - z[i]!) || (trend[n - 1]! - trend[0]!) || 1);
        const mid = (i + j) / 2, zm = (z[i]! + z[j]!) / 2, fall = 1.2 * minGrade * ds;
        for (let k = i; k <= j; k++) target[k] = zm + dir * fall * (k - mid);
        changed = true;
      }
      i = j + 1;
    }
    if (!changed) break;
    z = solveProfile(target, pins, g, -crest * ds, sag * ds);
  }
  // the grade limit, exactly: outward from the pins, no station further than the limit from its neighbour
  const order = [...pins.keys()].sort((a, b) => a - b);
  const first = order[0] ?? 0, last = order[order.length - 1] ?? 0;
  for (let i = first + 1; i < n; i++) if (!pins.has(i)) z[i] = Math.min(z[i - 1]! + g, Math.max(z[i - 1]! - g, z[i]!));
  for (let i = last - 1; i >= 0; i--) if (!pins.has(i)) z[i] = Math.min(z[i + 1]! + g, Math.max(z[i + 1]! - g, z[i]!));
  return z;
}

/**
 * The closest profile to `target` (least squares) with each pin held, every step within ±g and every second difference
 * within [lo2, hi2]: a small quadratic programme, solved by ADMM over a five-band system (the constraints scaled to one,
 * the pins held by a heavy weight). A few thousand cheap iterations; the residual is far below a millimetre.
 */
export function solveProfile(target: number[], pins: Map<number, number>, g: number, lo2: number, hi2: number, iters = 2500, rho = 4): number[] {
  const n = target.length;
  if (n < 3) return target.map((v, i) => pins.get(i) ?? v);
  const s1 = 1 / g, s2 = 1 / Math.max(Math.abs(lo2), Math.abs(hi2), 1e-9);
  const W = 1e7;
  // A = I + rho (s1² DᵀD + s2² D2ᵀD2) + W on the pins: diagonal and two upper bands
  const d0 = new Float64Array(n).fill(1), d1 = new Float64Array(n), d2 = new Float64Array(n);
  const k1 = rho * s1 * s1, k2 = rho * s2 * s2;
  for (let i = 0; i + 1 < n; i++) { d0[i]! += k1; d0[i + 1]! += k1; d1[i]! -= k1; }
  for (let i = 1; i + 1 < n; i++) {
    const c = [1, -2, 1], idx = [i - 1, i, i + 1];
    for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) {
      const v = k2 * c[a]! * c[b]!, r = idx[a]!, off = idx[b]! - r;
      if (off === 0) d0[r]! += v; else if (off === 1) d1[r]! += v; else d2[r]! += v;
    }
  }
  for (const i of pins.keys()) if (i >= 0 && i < n) d0[i]! += W;
  // LDLᵀ of the five-band matrix
  const D = new Float64Array(n), L1 = new Float64Array(n), L2 = new Float64Array(n);
  // L1[k] = L(k+1, k), L2[k] = L(k+2, k)
  for (let i = 0; i < n; i++) {
    const l2 = i >= 2 ? d2[i - 2]! / D[i - 2]! : 0;
    const l1 = i >= 1 ? (d1[i - 1]! - (i >= 2 ? l2 * L1[i - 2]! * D[i - 2]! : 0)) / D[i - 1]! : 0;
    D[i] = d0[i]! - (i >= 1 ? l1 * l1 * D[i - 1]! : 0) - (i >= 2 ? l2 * l2 * D[i - 2]! : 0);
    if (i >= 1) L1[i - 1] = l1;
    if (i >= 2) L2[i - 2] = l2;
  }
  const solve = (b: Float64Array): Float64Array => {
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) y[i] = b[i]! - (i >= 1 ? L1[i - 1]! * y[i - 1]! : 0) - (i >= 2 ? L2[i - 2]! * y[i - 2]! : 0);
    for (let i = 0; i < n; i++) y[i] = y[i]! / D[i]!;
    for (let i = n - 1; i >= 0; i--) y[i] = y[i]! - (i + 1 < n ? L1[i]! * y[i + 1]! : 0) - (i + 2 < n ? L2[i]! * y[i + 2]! : 0);
    return y;
  };
  const u1 = new Float64Array(n - 1), w1 = new Float64Array(n - 1), u2 = new Float64Array(n - 2), w2 = new Float64Array(n - 2);
  const lo = lo2 * s2, hi = hi2 * s2;
  let z = Float64Array.from(target);
  const rhs = new Float64Array(n);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) rhs[i] = target[i]!;
    for (const [i, v] of pins) if (i >= 0 && i < n) rhs[i]! += W * v;
    // + rho s1 Dᵀ(u1 - w1) + rho s2 D2ᵀ(u2 - w2)
    for (let i = 0; i + 1 < n; i++) { const q = rho * s1 * (u1[i]! - w1[i]!); rhs[i]! -= q; rhs[i + 1]! += q; }
    for (let i = 1; i + 1 < n; i++) { const q = rho * s2 * (u2[i - 1]! - w2[i - 1]!); rhs[i - 1]! += q; rhs[i]! -= 2 * q; rhs[i + 1]! += q; }
    z = solve(rhs);
    for (let i = 0; i + 1 < n; i++) { const v = s1 * (z[i + 1]! - z[i]!); const u = Math.max(-1, Math.min(1, v + w1[i]!)); w1[i]! += v - u; u1[i] = u; }
    for (let i = 1; i + 1 < n; i++) { const v = s2 * (z[i + 1]! - 2 * z[i]! + z[i - 1]!); const u = Math.max(lo, Math.min(hi, v + w2[i - 1]!)); w2[i - 1]! += v - u; u2[i - 1] = u; }
  }
  return Array.from(z, (v, i) => pins.get(i) ?? v);
}

/** Design every street: the longest first, so a through street governs and a street meeting it takes its elevation. */
export function designStreets(survey: Pick<Terrain, 'heightAt'>, lines: Array<{ id: string; line: Line; privateLane?: boolean }>, std = STREET_STANDARDS): StreetProfile[] {
  const ordered = lines.filter(l => l.line.length >= 2)
    .map(l => ({ ...l, len: l.line.slice(1).reduce((t, p, i) => t + dist(l.line[i]!, p), 0) }))
    .sort((a, b) => b.len - a.len);
  const done: StreetProfile[] = [];
  const nearestDesign = (p: [number, number], within: number): number | null => nearestOf(p, within)?.z ?? null;
  const nearestOf = (p: [number, number], within: number): { z: number; id: string } | null => {
    let best = within, hit: { z: number; id: string } | null = null;
    for (const pr of done) pr.pts.forEach((q, i) => { const d = dist(p, q); if (d < best) { best = d; hit = { z: pr.design[i]!, id: pr.id }; } });
    return hit;
  };
  for (const l of ordered) {
    const { pts, s } = stationsAlong(l.line, std.stationM);
    if (pts.length < 2) continue;
    const ds = s[1]! - s[0]!;
    const ground = pts.map(p => survey.heightAt(p[0], p[1]));
    const pins = new Map<number, number>();
    const limit = l.privateLane ? std.laneMaxGrade : std.maxGrade;
    const ends = [0, pts.length - 1].map(end => ({ end, junction: nearestDesign(pts[end]!, std.stationM * 2.5) }));
    for (const e of ends) pins.set(e.end, e.junction ?? ground[e.end]!);
    // both ends cannot be met within the grade limit (steep land): the street holds its grade and its free end meets the
    // ground in cut or fill; a junction end always holds
    const span = s[s.length - 1]! - s[0]!;
    if (Math.abs(pins.get(0)! - pins.get(pts.length - 1)!) > limit * span) {
      const free = ends.find(e => e.junction == null && e.end !== 0) ?? ends.find(e => e.junction == null);
      if (free) pins.delete(free.end);
    }
    // a junction along this street's length, where an earlier street's end or station meets it
    pts.forEach((p, i) => { if (i > 0 && i < pts.length - 1) { const zj = nearestDesign(p, std.stationM * 0.6); if (zj != null) pins.set(i, zj); } });
    const design = designProfile(ground, ds, pins, l.privateLane ? { ...std, maxGrade: std.laneMaxGrade } : std);
    let maxGrade = 0, minK: number | null = null, flatM = 0;
    for (let i = 1; i < design.length; i++) {
      const gr = Math.abs(design[i]! - design[i - 1]!) / ds;
      maxGrade = Math.max(maxGrade, gr);
      if (gr < std.minGrade) flatM += ds;
      if (i < design.length - 1) {
        const a = Math.abs((design[i + 1]! - design[i]!) / ds - (design[i]! - design[i - 1]!) / ds) * 100;
        if (a > 0.05) { const k = (ds / 0.3048) / a; minK = minK == null ? k : Math.min(minK, k); }
      }
    }
    // the junctions this street was pinned to, and whether its design holds the other street's elevation there
    const junctions: StreetProfile['junctions'] = [];
    pts.forEach((p, i) => {
      const within = i === 0 || i === pts.length - 1 ? std.stationM * 2.5 : std.stationM * 0.6;
      const hit = nearestOf(p, within);
      if (hit && pins.has(i)) junctions.push({ at: i, with: hit.id, dz: design[i]! - hit.z });
    });
    done.push({ id: l.id, pts, s, ground, design, maxGrade, minK, flatM, junctions });
  }
  return done;
}

/** The nearest station of any profile to a point, with its distance: what a point beside a street reads its level from. */
export function nearestStation(profiles: StreetProfile[], x: number, y: number): { z: number; d: number } | null {
  let best = Infinity, z = 0, found = false;
  for (const pr of profiles) {
    const pts = pr.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!, b = pts[i + 1]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      const d = Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t));
      if (d < best) { best = d; z = pr.design[i]! + (pr.design[i + 1]! - pr.design[i]!) * t; found = true; }
    }
  }
  return found ? { z, d: best } : null;
}

/** nearestStation, answered from a grid of the profiles' segments (each query looks only at nearby cells). The grid and
 *  the segments are flat arrays, and a segment whose squared distance is plainly past the nearest found is not measured
 *  (the plan reads this for every point near a street: 23% of the 3D ground's time at 2400 W Heiman St). The cells are
 *  searched in the order they always were, but a cell farther than the nearest segment found is passed over, so a segment
 *  filed in it can be measured later, from another of its cells. Where two segments are exactly as near (two profiles that
 *  meet at an end point), the one the full cell-by-cell search measured first is kept, as it always was: each is ranked by
 *  the first cell of its box in the search's order, then by its place in that cell. */
export function stationIndex(profiles: StreetProfile[], cell = 16): (x: number, y: number) => { z: number; d: number } | null {
  let n = 0;
  for (const pr of profiles) n += Math.max(0, pr.pts.length - 1);
  if (!n) return () => null;
  // segment s: from (S[6s], S[6s+1]) to (S[6s+2], S[6s+3]), its profile's design levels S[6s+4] and S[6s+5]
  const S = new Float64Array(n * 6);
  let k = 0, gi0 = Infinity, gi1 = -Infinity, gj0 = Infinity, gj1 = -Infinity;
  for (const pr of profiles) for (let i = 0; i < pr.pts.length - 1; i++) {
    const a = pr.pts[i]!, b = pr.pts[i + 1]!;
    S[k * 6] = a[0]; S[k * 6 + 1] = a[1]; S[k * 6 + 2] = b[0]; S[k * 6 + 3] = b[1]; S[k * 6 + 4] = pr.design[i]!; S[k * 6 + 5] = pr.design[i + 1]!;
    gi0 = Math.min(gi0, Math.floor(Math.min(a[0], b[0]) / cell)); gi1 = Math.max(gi1, Math.floor(Math.max(a[0], b[0]) / cell));
    gj0 = Math.min(gj0, Math.floor(Math.min(a[1], b[1]) / cell)); gj1 = Math.max(gj1, Math.floor(Math.max(a[1], b[1]) / cell));
    k++;
  }
  const all = (x: number, y: number) => nearestStation(profiles, x, y);
  // a plan with a grid too large to hold (segments thousands of cells apart) keeps the plain scan
  const ni = gi1 - gi0 + 1, nj = gj1 - gj0 + 1;
  if (!(ni * nj <= 4_000_000)) return all;
  // each cell's segments, in segment order
  const count = new Int32Array(ni * nj + 1);
  const span = (s: number): [number, number, number, number] => [
    Math.floor(Math.min(S[s * 6]!, S[s * 6 + 2]!) / cell) - gi0, Math.floor(Math.max(S[s * 6]!, S[s * 6 + 2]!) / cell) - gi0,
    Math.floor(Math.min(S[s * 6 + 1]!, S[s * 6 + 3]!) / cell) - gj0, Math.floor(Math.max(S[s * 6 + 1]!, S[s * 6 + 3]!) / cell) - gj0];
  for (let s = 0; s < n; s++) { const [i0, i1, j0, j1] = span(s); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) count[i * nj + j + 1]!++; }
  for (let c = 0; c < ni * nj; c++) count[c + 1]! += count[c]!;
  const start = count.slice(), list = new Int32Array(count[ni * nj]!);
  for (let s = 0; s < n; s++) { const [i0, i1, j0, j1] = span(s); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) list[start[i * nj + j]!++] = s; }
  // (each segment is measured once a query, however many cells it lies in)
  const seen = new Int32Array(n);
  let query = 0;
  // (the place of segment s in the full search from cell (ci, cj): the ring, column and row of the first cell of its box
  // that the search reaches, as one number, then s itself; only asked where two segments are exactly as near)
  const firstCell = (s: number, ci: number, cj: number): number => {
    const [i0, i1, j0, j1] = span(s);
    const r = Math.max(i0 > ci ? i0 - ci : ci > i1 ? ci - i1 : 0, j0 > cj ? j0 - cj : cj > j1 ? cj - j1 : 0);
    for (let i = Math.max(i0, ci - r); i <= Math.min(i1, ci + r); i++) {
      let j = -1;
      if (i === ci - r || i === ci + r) { const a = Math.max(j0, cj - r); if (a <= Math.min(j1, cj + r)) j = a; }
      else if (cj - r >= j0 && cj - r <= j1) j = cj - r;
      else if (cj + r >= j0 && cj + r <= j1) j = cj + r;
      if (j >= 0) return (r * (2 * ni + 13) + (i - ci + r)) * (2 * nj + 13) + (j - cj + r);
    }
    return Infinity;
  };
  const before = (s: number, t: number, ci: number, cj: number): boolean => {
    const a = firstCell(s, ci, cj), b = firstCell(t, ci, cj);
    return a < b || (a === b && s < t);
  };
  // Each 4 m square within 48 m of the profiles keeps, once asked, the segments that can be nearest to some point in it,
  // or exactly as near: those no farther from its middle than the nearest plus the square's diagonal. A point in such a
  // square measures only those (the cell search measured 30 to 60 segments a point at 4701 Bowfield Dr).
  const FINE = 4, PAD = 48, fx0 = gi0 * cell - PAD, fy0 = gj0 * cell - PAD;
  const fnx = Math.ceil(((gi1 + 1) * cell + PAD - fx0) / FINE), fny = Math.ceil(((gj1 + 1) * cell + PAD - fy0) / FINE);
  const fine: Array<Int32Array | undefined> | null = fnx * fny <= 1_000_000 ? new Array<Int32Array | undefined>(fnx * fny) : null;
  // (A square's list is taken from the list of the 16 m square it lies in, which holds every segment that can be nearest
  // to some point of the 16 m square, or nearly: the same segments, in the same order, as a scan of every segment gives.
  // Scanned whole, each 4 m square measured every segment of every profile, some 5 million distances a model at 4701
  // Bowfield Dr. A segment within the 4 m square's reach of its middle is within the 16 m square's of the 16 m square's
  // middle: the two middles are no farther apart than half the difference of the two diagonals.)
  const BLOCK = 4, bnx = Math.ceil(fnx / BLOCK), blocks: Array<Int32Array | undefined> | null = fine ? new Array<Int32Array | undefined>(bnx * Math.ceil(fny / BLOCK)) : null;
  const dist = new Float64Array(n);
  const near = (cx: number, cy: number, from: Int32Array | null, reach: number): Int32Array => {
    const m = from ? from.length : n;
    let nearest = Infinity;
    for (let q = 0; q < m; q++) {
      const s = from ? from[q]! : q, o = s * 6, ax = S[o]!, ay = S[o + 1]!, dx = S[o + 2]! - ax, dy = S[o + 3]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2));
      dist[q] = Math.hypot(cx - (ax + dx * t), cy - (ay + dy * t));
      if (dist[q]! < nearest) nearest = dist[q]!;
    }
    let kept = 0;
    for (let q = 0; q < m; q++) if (dist[q]! <= nearest + reach) kept++;
    const keep = new Int32Array(kept);
    kept = 0;
    for (let q = 0; q < m; q++) if (dist[q]! <= nearest + reach) keep[kept++] = from ? from[q]! : q;
    return keep;
  };
  const candidates = (f: number): Int32Array => {
    const fi = f % fnx, fj = Math.floor(f / fnx), b = Math.floor(fj / BLOCK) * bnx + Math.floor(fi / BLOCK);
    // (the 16 m square's list holds a millimetre more than its reach: what a rounding of the distances could leave out)
    const block = blocks![b] ?? (blocks![b] = near(fx0 + (Math.floor(fi / BLOCK) * BLOCK + BLOCK / 2) * FINE, fy0 + (Math.floor(fj / BLOCK) * BLOCK + BLOCK / 2) * FINE, null, BLOCK * FINE * Math.SQRT2 + 1e-3));
    return near(fx0 + (fi + 0.5) * FINE, fy0 + (fj + 0.5) * FINE, block, FINE * Math.SQRT2 + 1e-6);
  };
  return (x: number, y: number) => {
    const ci = Math.floor(x / cell) - gi0, cj = Math.floor(y / cell) - gj0;
    let best = Infinity, best2 = Infinity, z = 0, bestSeg = -1;
    const fi = Math.floor((x - fx0) / FINE), fj = Math.floor((y - fy0) / FINE);
    if (fine && fi >= 0 && fj >= 0 && fi < fnx && fj < fny) {
      const f = fj * fnx + fi, list = fine[f] ?? (fine[f] = candidates(f));
      for (let q = 0; q < list.length; q++) {
        const sg = list[q]!, o = sg * 6, ax = S[o]!, ay = S[o + 1]!, dx = S[o + 2]! - ax, dy = S[o + 3]! - ay, l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        const ex = x - (ax + dx * t), ey = y - (ay + dy * t), e2 = ex * ex + ey * ey;
        if (e2 > best2 * (1 + 1e-9)) continue;
        const d = Math.hypot(ex, ey);
        if (e2 < best2) best2 = e2;
        if (d < best || (d === best && before(sg, bestSeg, ci, cj))) { best = d; bestSeg = sg; z = S[o + 4]! + (S[o + 5]! - S[o + 4]!) * t; }
      }
      return best > 6 * cell ? all(x, y) : { z, d: best };
    }
    if (++query === 0x7fffffff) { seen.fill(0); query = 1; }
    for (let r = 0; r <= 6; r++) {
      for (let i = ci - r; i <= ci + r; i++) {
        if (i < 0 || i >= ni) continue;
        // (how far the point is from this column of cells, and below from each cell: a cell farther than the nearest
        // segment found holds no part of a nearer one)
        const ox = Math.max((i + gi0) * cell - x, 0, x - (i + gi0 + 1) * cell);
        for (let j = cj - r; j <= cj + r; j++) {
          if (r > 0 && i > ci - r && i < ci + r && j > cj - r && j < cj + r) continue;
          if (j < 0 || j >= nj) continue;
          const oy = Math.max((j + gj0) * cell - y, 0, y - (j + gj0 + 1) * cell);
          if (ox * ox + oy * oy > best2 * (1 + 1e-9)) continue;
          for (let q = count[i * nj + j]!, q1 = count[i * nj + j + 1]!; q < q1; q++) {
            const sg = list[q]!;
            if (seen[sg] === query) continue;
            seen[sg] = query;
            const o = sg * 6, ax = S[o]!, ay = S[o + 1]!, dx = S[o + 2]! - ax, dy = S[o + 3]! - ay, l2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
            const ex = x - (ax + dx * t), ey = y - (ay + dy * t), e2 = ex * ex + ey * ey;
            // (plainly farther than the nearest found: its distance, measured, could not be less)
            if (e2 > best2 * (1 + 1e-9)) continue;
            const d = Math.hypot(ex, ey);
            if (e2 < best2) best2 = e2;
            if (d < best || (d === best && before(sg, bestSeg, ci, cj))) { best = d; bestSeg = sg; z = S[o + 4]! + (S[o + 5]! - S[o + 4]!) * t; }
          }
        }
      }
      // every cell within r of the query is searched: a segment nearer than r * cell has been seen (and nearer than the
      // edge of the searched square, which is at least that far: any other segment lies wholly outside it)
      const edge = Math.min(x - (ci - r + gi0) * cell, (ci + r + 1 + gi0) * cell - x, y - (cj - r + gj0) * cell, (cj + r + 1 + gj0) * cell - y);
      // (a nearest segment more than six cells off is the full scan's, which keeps the first of equals in segment order)
      if (best <= r * cell || best < edge) return best > 6 * cell ? all(x, y) : { z, d: best };
    }
    return all(x, y);
  };
}
