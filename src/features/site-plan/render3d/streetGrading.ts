/**
 * Public streets on a graded profile (owner, 12-09, 1023 21st Ave N: "The grading plan would completely level the sides of
 * the buildings (slight slope away from the building), and the sidewalks would all be graded. We're trying to stitch
 * between two points, and it's making the 3D viewer extremely hilly. We need all streets and sidewalks to be graded.").
 *
 * The mapped streets were draped on the survey: every bump of the 1 m model showed in the road, and where a street left the
 * survey's box the ground eased to the survey's mean level, a hump or a dip at the edge of coverage. Each street now gets
 * one longitudinal profile: the survey along its centreline where it has data, held level beyond, smoothed over a long
 * window and kept within a street grade. The road and its sidewalks stand on that profile with a crown; the ground eases to
 * it outside the sidewalks. Every later step (the site's grading, the frontage tie, the walks and the drawing) works on
 * this surface, so streets, curbs and sidewalks follow one graded line. The property itself is left to the site grading.
 */
import type { Terrain } from './terrain';

/** Half the street plus its curb, m (a 36 ft street). */
export const STREET_HALF_M = 5.5;
/** To the back of the sidewalk, m: curb, planting strip and a 5 ft walk. */
export const STREET_CORRIDOR_M = 9.5;
/** The ground eases to the street over this much beyond the sidewalk, m. */
export const STREET_TIE_M = 8;
/** The street's crown, as a fall from the centreline toward the curb. */
export const STREET_CROWN = 0.02;
/** A local street's steepest grade. */
export const STREET_MAX_GRADE = 0.1;
const STATION_M = 3;
/** Half the smoothing window, stations (about 30 m each way). */
const SMOOTH_HALF = 10;
const CELL_M = 16;

type XY = readonly [number, number];
interface Seg { a: XY; b: XY; s0: number; len: number; road: number }

/** The graded profile along a polyline: heights at stations every 3 m, or null when the survey covers too little of it. */
export function streetProfile(path: ReadonlyArray<XY>, ground: Pick<Terrain, 'heightAt' | 'outside'>): { stations: number[]; z: number[] } | null {
  const stations: number[] = [], pts: XY[] = [];
  let s = 0;
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1]!, b = path[k]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    for (let t = k === 1 ? 0 : STATION_M - ((s % STATION_M) || STATION_M); t < len; t += STATION_M) {
      stations.push(s + t); pts.push([a[0] + (b[0] - a[0]) * t / len, a[1] + (b[1] - a[1]) * t / len]);
    }
    s += len;
  }
  const last = path[path.length - 1];
  if (last) { stations.push(s); pts.push(last); }
  if (pts.length < 2) return null;
  const covered = pts.map(p => (ground.outside ? ground.outside(p[0], p[1]) : 0) <= 0);
  if (covered.filter(Boolean).length < 3) return null;
  // beyond the survey the street holds the nearest covered height: no easing to a mean level
  const raw = pts.map(p => ground.heightAt(p[0], p[1]));
  const first = covered.indexOf(true), lastCovered = covered.lastIndexOf(true);
  for (let i = 0; i < raw.length; i++) {
    if (covered[i]) continue;
    if (i < first) raw[i] = raw[first]!;
    else if (i > lastCovered) raw[i] = raw[lastCovered]!;
    else { // a gap inside: the line between its covered ends
      let j = i + 1; while (j < raw.length && !covered[j]) j++;
      const lo = raw[i - 1]!, hi = raw[j]!, t = 1 / (j - i + 1);
      for (let k = i; k < j; k++) raw[k] = lo + (hi - lo) * t * (k - i + 1);
      i = j - 1;
    }
  }
  // two passes of a moving mean over about 60 m: the survey's bumps go, the hill stays
  let z = raw.slice();
  for (let pass = 0; pass < 2; pass++) {
    const next = z.slice();
    for (let i = 0; i < z.length; i++) {
      let sum = 0, n = 0;
      for (let k = Math.max(0, i - SMOOTH_HALF); k <= Math.min(z.length - 1, i + SMOOTH_HALF); k++) { sum += z[k]!; n++; }
      next[i] = sum / n;
    }
    z = next;
  }
  // within a street's grade, both ways
  for (let i = 1; i < z.length; i++) {
    const run = stations[i]! - stations[i - 1]!;
    z[i] = Math.min(z[i - 1]! + run * STREET_MAX_GRADE, Math.max(z[i - 1]! - run * STREET_MAX_GRADE, z[i]!));
  }
  for (let i = z.length - 2; i >= 0; i--) {
    const run = stations[i + 1]! - stations[i]!;
    z[i] = Math.min(z[i + 1]! + run * STREET_MAX_GRADE, Math.max(z[i + 1]! - run * STREET_MAX_GRADE, z[i]!));
  }
  return { stations, z };
}

const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

function inRing(x: number, y: number, ring: ReadonlyArray<XY>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function ringDistance(x: number, y: number, ring: ReadonlyArray<XY>): number {
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) best = Math.min(best, segDistance(x, y, ring[i - 1]!, ring[i]!).d);
  return best;
}
function segDistance(x: number, y: number, a: XY, b: XY): { d: number; t: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
  return { d: Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t), t };
}

/**
 * The survey with every mapped street graded. The property (inside its line, past the tie distance) keeps the survey: the
 * site grading designs it.
 */
export function gradePublicStreets(ground: Terrain, roads: ReadonlyArray<{ path: ReadonlyArray<ReadonlyArray<number>> }>, site?: ReadonlyArray<XY>): Terrain {
  const profiles: Array<{ stations: number[]; z: number[] }> = [];
  const segs: Seg[] = [];
  for (const r of roads) {
    const path = r.path.map(p => [p[0] ?? 0, p[1] ?? 0] as XY).filter((p, i, all) => i === 0 || Math.hypot(p[0] - all[i - 1]![0], p[1] - all[i - 1]![1]) > 1e-6);
    if (path.length < 2) continue;
    const profile = streetProfile(path, ground);
    if (!profile) continue;
    const road = profiles.push(profile) - 1;
    let s = 0;
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1]!, b = path[k]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push({ a, b, s0: s, len, road });
      s += len;
    }
  }
  if (!segs.length) return ground;
  const reach = STREET_CORRIDOR_M + STREET_TIE_M;
  const cells = new Map<string, number[]>();
  segs.forEach((g, i) => {
    const x0 = Math.floor((Math.min(g.a[0], g.b[0]) - reach) / CELL_M), x1 = Math.floor((Math.max(g.a[0], g.b[0]) + reach) / CELL_M);
    const y0 = Math.floor((Math.min(g.a[1], g.b[1]) - reach) / CELL_M), y1 = Math.floor((Math.max(g.a[1], g.b[1]) + reach) / CELL_M);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const key = `${cx},${cy}`; const list = cells.get(key); if (list) list.push(i); else cells.set(key, [i]);
    }
  });
  const profileAt = (road: number, s: number) => {
    const { stations, z } = profiles[road]!;
    if (s <= stations[0]!) return z[0]!;
    if (s >= stations[stations.length - 1]!) return z[z.length - 1]!;
    let lo = 0, hi = stations.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (stations[mid]! <= s) lo = mid; else hi = mid; }
    const t = (s - stations[lo]!) / (stations[hi]! - stations[lo]!);
    return z[lo]! + (z[hi]! - z[lo]!) * t;
  };
  const graded = (x: number, y: number): number => {
    const base = ground.heightAt(x, y);
    const list = cells.get(`${Math.floor(x / CELL_M)},${Math.floor(y / CELL_M)}`);
    if (!list) return base;
    // the nearest point on each street; where two meet, their heights are weighted by nearness
    const best = new Map<number, { d: number; s: number }>();
    for (const i of list) {
      const g = segs[i]!, { d, t } = segDistance(x, y, g.a, g.b);
      if (d > reach) continue;
      const prev = best.get(g.road);
      if (!prev || d < prev.d) best.set(g.road, { d, s: g.s0 + g.len * t });
    }
    if (!best.size) return base;
    let wsum = 0, zsum = 0, nearest = Infinity;
    for (const [road, { d, s }] of best) {
      const street = profileAt(road, s) - STREET_CROWN * Math.min(d, STREET_HALF_M);
      const w = 1 / (d + 0.5) ** 2;
      wsum += w; zsum += w * street; nearest = Math.min(nearest, d);
    }
    let k = 1 - smooth((nearest - STREET_CORRIDOR_M) / STREET_TIE_M);
    // the property is the site grading's: the street reaches in only over its own tie-in at the line
    if (site && site.length >= 3 && inRing(x, y, site)) k *= 1 - smooth(ringDistance(x, y, site) / 3);
    return base + (zsum / wsum - base) * k;
  };
  return {
    ...ground,
    heightAt: graded,
    elevationFt: (x, y) => ground.elevationFt(x, y) + (graded(x, y) - ground.heightAt(x, y)) / 0.3048,
  };
}
