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
  // The design: the trend, then projected onto every limit at once (alternating projections onto convex sets): each pin,
  // each pair of stations within the grade limit, each triple within the vertical curve limit (crest or sag). The pull
  // toward the trend is eased off so the last passes only enforce the limits.
  const z = trend.slice();
  const project = () => {
    for (let i = 0; i < n - 1; i++) {
      const d = z[i + 1]! - z[i]!;
      if (d > g) { const e = (d - g) / 2; z[i] = z[i]! + e; z[i + 1] = z[i + 1]! - e; }
      else if (d < -g) { const e = (-g - d) / 2; z[i] = z[i]! - e; z[i + 1] = z[i + 1]! + e; }
    }
    for (let i = 1; i < n - 1; i++) {
      const a = (z[i + 1]! - z[i]!) - (z[i]! - z[i - 1]!);
      const lim = a < 0 ? -crest * ds : sag * ds;
      const over = a < 0 ? Math.min(0, a - lim) : Math.max(0, a - lim);
      if (over !== 0) { const e = over / 6; z[i - 1] = z[i - 1]! - e; z[i] = z[i]! + 2 * e; z[i + 1] = z[i + 1]! - e; }
    }
    for (const [i, v] of pins) z[i] = v;
  };
  for (let pass = 0; pass < 3000; pass++) {
    const pull = pass < 2000 ? 0.05 * (1 - pass / 2000) : 0;
    if (pull > 0) for (let i = 0; i < n; i++) z[i] = z[i]! + pull * (trend[i]! - z[i]!);
    project();
  }
  // the grade limit, exactly: outward from the pins, no station further than the limit from its neighbour
  const order = [...pins.keys()].sort((a, b) => a - b);
  const first = order[0] ?? 0, last = order[order.length - 1] ?? 0;
  for (let i = first + 1; i < n; i++) if (!pins.has(i)) z[i] = Math.min(z[i - 1]! + g, Math.max(z[i - 1]! - g, z[i]!));
  for (let i = last - 1; i >= 0; i--) if (!pins.has(i)) z[i] = Math.min(z[i + 1]! + g, Math.max(z[i + 1]! - g, z[i]!));
  return z;
}

/** Design every street: the longest first, so a through street governs and a street meeting it takes its elevation. */
export function designStreets(survey: Pick<Terrain, 'heightAt'>, lines: Array<{ id: string; line: Line; privateLane?: boolean }>, std = STREET_STANDARDS): StreetProfile[] {
  const ordered = lines.filter(l => l.line.length >= 2)
    .map(l => ({ ...l, len: l.line.slice(1).reduce((t, p, i) => t + dist(l.line[i]!, p), 0) }))
    .sort((a, b) => b.len - a.len);
  const done: StreetProfile[] = [];
  const nearestDesign = (p: [number, number], within: number): number | null => {
    let best = within, z: number | null = null;
    for (const pr of done) pr.pts.forEach((q, i) => { const d = dist(p, q); if (d < best) { best = d; z = pr.design[i]!; } });
    return z;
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
    done.push({ id: l.id, pts, s, ground, design, maxGrade, minK, flatM });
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

/** nearestStation, answered from a grid of the profiles' segments (each query looks only at nearby cells). */
export function stationIndex(profiles: StreetProfile[], cell = 16): (x: number, y: number) => { z: number; d: number } | null {
  type Seg = { ax: number; ay: number; bx: number; by: number; za: number; zb: number };
  const segs: Seg[] = [];
  for (const pr of profiles) for (let i = 0; i < pr.pts.length - 1; i++) {
    const a = pr.pts[i]!, b = pr.pts[i + 1]!;
    segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], za: pr.design[i]!, zb: pr.design[i + 1]! });
  }
  if (!segs.length) return () => null;
  const buckets = new Map<number, Seg[]>();
  const key = (i: number, j: number) => i * 1_000_003 + j;
  for (const s of segs) {
    const i0 = Math.floor(Math.min(s.ax, s.bx) / cell), i1 = Math.floor(Math.max(s.ax, s.bx) / cell);
    const j0 = Math.floor(Math.min(s.ay, s.by) / cell), j1 = Math.floor(Math.max(s.ay, s.by) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); const l = buckets.get(k); if (l) l.push(s); else buckets.set(k, [s]); }
  }
  const all = (x: number, y: number) => nearestStation(profiles, x, y);
  return (x: number, y: number) => {
    const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
    let best = Infinity, z = 0;
    for (let r = 0; r <= 6; r++) {
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        if (r > 0 && i > ci - r && i < ci + r && j > cj - r && j < cj + r) continue;
        const l = buckets.get(key(i, j));
        if (!l) continue;
        for (const s of l) {
          const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2));
          const d = Math.hypot(x - (s.ax + dx * t), y - (s.ay + dy * t));
          if (d < best) { best = d; z = s.za + (s.zb - s.za) * t; }
        }
      }
      // every cell within r of the query is searched: a segment nearer than r * cell has been seen
      if (best <= r * cell) return { z, d: best };
    }
    return all(x, y);
  };
}
