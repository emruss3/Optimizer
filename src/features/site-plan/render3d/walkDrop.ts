/**
 * Street-view drop points must land on open ground, not inside a home (LIVE / 3D-9: 4 of 16
 * accepted drops on 451 Ponder landed inside a townhome). Test the point against building
 * footprints with a margin and move it to the nearest open ground.
 */
import { pointInPolygon } from '../scene/frame';

type P = [number, number];

function dist(a: P, b: P) {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function insideAny(p: P, rings: P[][], marginM: number): boolean {
  if (rings.some(r => pointInPolygon(p[0], p[1], [r]))) return true;
  if (!(marginM > 0)) return false;
  // a point within margin of an edge counts as inside for the drop
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[j]!, b = r[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      if (Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) < marginM) return true;
    }
  }
  return false;
}

/** Nearest point on a ring's boundary (for pushing a drop out). */
function nearestEdge(p: P, r: P[]): { at: P; out: P } | null {
  let best: { at: P; d: number; nx: number; ny: number } | null = null;
  const cx = r.reduce((t, q) => t + q[0], 0) / r.length, cy = r.reduce((t, q) => t + q[1], 0) / r.length;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[j]!, b = r[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    const at: P = [a[0] + dx * t, a[1] + dy * t];
    const d = dist(p, at);
    // outward normal: away from the ring centre
    let nx = -dy, ny = dx;
    const n = Math.hypot(nx, ny) || 1;
    nx /= n; ny /= n;
    if ((cx - at[0]) * nx + (cy - at[1]) * ny > 0) { nx = -nx; ny = -ny; }
    if (!best || d < best.d) best = { at, d, nx, ny };
  }
  return best ? { at: best.at, out: [best.nx, best.ny] } : null;
}

/**
 * Move a drop that landed inside (or within `marginM` of) a building footprint to the nearest
 * open ground just outside the wall. Returns the original point when it is already clear.
 */
export function nudgeOffFootprints(
  point: P,
  footprints: ReadonlyArray<P[]>,
  marginM = 1.2,
): P {
  const rings = footprints.filter(r => r.length >= 3);
  if (!rings.length || !insideAny(point, rings, marginM)) return point;
  // try the nearest edge of each containing (or nearby) ring, then step out by the margin
  let best: P | null = null;
  let bestD = Infinity;
  for (const r of rings) {
    if (!insideAny(point, [r], marginM)) continue;
    const edge = nearestEdge(point, r);
    if (!edge) continue;
    for (const out of [marginM + 0.3, marginM + 1.5, marginM + 3, marginM + 6]) {
      const candidate: P = [edge.at[0] + edge.out[0] * out, edge.at[1] + edge.out[1] * out];
      if (insideAny(candidate, rings, marginM)) continue;
      const d = dist(point, candidate);
      if (d < bestD) { bestD = d; best = candidate; }
      break;
    }
  }
  return best ?? point;
}

/** Building footprints from massing polygons (buildings only, not provisional site surfaces). */
export function buildingFootprints(
  polygons: ReadonlyArray<{ building?: unknown; siteSurface?: boolean; polygon: number[][][] }>,
): P[][] {
  return polygons
    .filter(q => q.building && !q.siteSurface)
    .map(q => (q.polygon[0] ?? []).map(v => [v[0] ?? 0, v[1] ?? 0] as P))
    .filter(r => r.length >= 3);
}
