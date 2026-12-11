// The check that the single ground mesh (groundMesh.ts) has no slit in it, made on what is drawn and not on the mesh's
// own bookkeeping (owner, 12-10: "the grading plane and the 3d model need ot match").
//
// `stats.openEdges` counts top edges with no partner in plan. It cannot see two tops that share an edge in plan and
// stand at different heights with nothing between them: the fault the build plan rejected in the prototype, and the one
// the review of the mesh module found again by another road (31 edges at 2400 W Heiman St). So every top edge is taken
// here in 3D: either another top has the same edge at the same two heights, or a face has it, or the tops and faces
// round it are looked at, and the edge is open only where the height between it and the top beside it is not covered
// by a face. It reads nothing but the triangles that are drawn. For tests and the measuring harness: it is not run when
// a model is built.
import type { GroundMesh } from './groundMesh';

export interface OpenTopEdges {
  /** top edges in all */
  edges: number;
  /** of them, those no other top and no face shares point for point (not counting the window's own border) */
  noTwin: number;
  /** of those, the ones that are open in 3D: a gap the eye can see through */
  open: number;
  openFt: number;
  worstIn: number;
  /** the first few, for a failing test to print */
  examples: string[];
}

const IN_M = 0.0254, FT_M = 0.3048;
/** a difference under this is one height: 0.2 mm */
const SAME_M = 2e-4;

/** `cutOut`: true where something else draws the ground (a region given to the mesh with `emit: false`), so no top is
 *  expected there and an edge beside it is that thing's to close. */
export function openTopEdges(mesh: GroundMesh, cutOut?: (x: number, y: number) => boolean, opts: { atEdge?: boolean } = {}): OpenTopEdges {
  const atEdge = opts.atEdge ?? true;
  const [wx0, wx1, wy0, wy1] = mesh.window;
  const bin = 2, gx = Math.max(1, Math.ceil((wx1 - wx0) / bin)), gy = Math.max(1, Math.ceil((wy1 - wy0) / bin));
  const cell = (x: number, y: number): number => Math.min(gx - 1, Math.max(0, Math.floor((x - wx0) / bin))) + gx * Math.min(gy - 1, Math.max(0, Math.floor((y - wy0) / bin)));
  const T: number[] = [], F: number[] = [];                  // nine numbers a triangle: tops, faces
  const topsIn: Array<number[] | undefined> = new Array(gx * gy), facesIn: Array<number[] | undefined> = new Array(gx * gy);
  const tops = new Map<string, number>(), faces = new Set<string>(), border = new Set<string>();
  const onBorder = (xa: number, ya: number, xb: number, yb: number): boolean => {
    const e = 1e-3;
    return (Math.abs(xa - wx0) < e && Math.abs(xb - wx0) < e) || (Math.abs(xa - wx1) < e && Math.abs(xb - wx1) < e)
      || (Math.abs(ya - wy0) < e && Math.abs(yb - wy0) < e) || (Math.abs(ya - wy1) < e && Math.abs(yb - wy1) < e);
  };
  for (const g of mesh.groups) for (let t = 0; t < g.index.length; t += 3) {
    const into = g.face ? F : T, at = into.length;
    for (let c = 0; c < 3; c++) { const i = g.index[t + c]!; into.push(g.position[i * 3]!, g.position[i * 3 + 1]!, g.position[i * 3 + 2]!); }
    const xs = [into[at]!, into[at + 3]!, into[at + 6]!], ys = [into[at + 1]!, into[at + 4]!, into[at + 7]!];
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - wx0) / bin)), i1 = Math.min(gx - 1, Math.floor((Math.max(...xs) - wx0) / bin));
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - wy0) / bin)), j1 = Math.min(gy - 1, Math.floor((Math.max(...ys) - wy0) / bin));
    const index = g.face ? facesIn : topsIn;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) (index[j * gx + i] ??= []).push(at);
    for (let a = 0; a < 3; a++) {
      const p = at + a * 3, q = at + ((a + 1) % 3) * 3;
      const kp = `${into[p]},${into[p + 1]},${into[p + 2]}`, kq = `${into[q]},${into[q + 1]},${into[q + 2]}`;
      const k = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
      if (g.face) { faces.add(k); continue; }
      tops.set(k, (tops.get(k) ?? 0) + 1);
      if (onBorder(into[p]!, into[p + 1]!, into[q]!, into[q + 1]!)) border.add(k);
    }
  }
  /** the drawn top under a point, NaN where there is none */
  const topAt = (x: number, y: number): number => {
    for (const k of topsIn[cell(x, y)] ?? []) {
      const ax = T[k]!, ay = T[k + 1]!, bx = T[k + 3]!, by = T[k + 4]!, cx = T[k + 6]!, cy = T[k + 7]!;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, r = 1 - u - w;
      if (u < -1e-6 || w < -1e-6 || r < -1e-6) continue;
      return u * T[k + 2]! + w * T[k + 5]! + r * T[k + 8]!;
    }
    return NaN;
  };
  /** The drawn top at a point on an edge, from a triangle that holds the point (to 1/1000 mm) and lies on the side the
   *  way (sx, sy) points: its plane at the point itself. `fallback` where none does. */
  const topOnSide = (x: number, y: number, sx: number, sy: number, fallback: number): number => {
    let best = NaN, bestIn = -Infinity;
    for (const k of topsIn[cell(x, y)] ?? []) {
      const ax = T[k]!, ay = T[k + 1]!, bx = T[k + 3]!, by = T[k + 4]!, cx = T[k + 6]!, cy = T[k + 7]!;
      if (((ax + bx + cx) / 3 - x) * sx + ((ay + by + cy) / 3 - y) * sy <= 0) continue;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, r = 1 - u - w;
      // (how far outside the triangle the point lies, metres: its least barycentric times the triangle's span)
      const span = Math.max(Math.hypot(ax - bx, ay - by), Math.hypot(bx - cx, by - cy), Math.hypot(cx - ax, cy - ay));
      const inside = Math.min(u, w, r) * span;
      if (inside < -1e-6 || inside <= bestIn) continue;
      bestIn = inside; best = u * T[k + 2]! + w * T[k + 5]! + r * T[k + 8]!;
    }
    return best === best ? best : fallback;
  };
  /** how much of the height from z0 to z1 at a point no face covers, metres */
  const uncovered = (x: number, y: number, z0: number, z1: number): number => {
    const spans: Array<[number, number]> = [];
    for (const k of facesIn[cell(x, y)] ?? []) {
      const P = [[F[k]!, F[k + 1]!, F[k + 2]!], [F[k + 3]!, F[k + 4]!, F[k + 5]!], [F[k + 6]!, F[k + 7]!, F[k + 8]!]] as const;
      // a face stands on a line in plan: two of its corners that are apart give it
      const A = P[0];
      const B = Math.hypot(A[0] - P[1][0], A[1] - P[1][1]) < 1e-7 ? P[2] : P[1];
      const dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy;
      if (l2 < 1e-14) continue;
      const s = ((x - A[0]) * dx + (y - A[1]) * dy) / l2;
      if (s < -1e-4 || s > 1 + 1e-4 || Math.abs((x - A[0]) * dy - (y - A[1]) * dx) / Math.sqrt(l2) > 5e-4) continue;
      // the heights the triangle reaches above this point of its line
      const zs: number[] = [];
      for (let e = 0; e < 3; e++) {
        const p = P[e]!, q = P[(e + 1) % 3]!;
        const sp = ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / l2, sq = ((q[0] - A[0]) * dx + (q[1] - A[1]) * dy) / l2;
        if (Math.abs(sp - sq) < 1e-9) { if (Math.abs(sp - s) < 1e-4) zs.push(p[2], q[2]); continue; }
        const u = (s - sp) / (sq - sp);
        if (u >= -1e-6 && u <= 1 + 1e-6) zs.push(p[2] + (q[2] - p[2]) * u);
      }
      if (zs.length) spans.push([Math.min(...zs), Math.max(...zs)]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    let at = z0, gap = 0;
    for (const [a, b] of spans) {
      if (b <= at) continue;
      if (a > at) gap += Math.min(a, z1) - at;
      at = Math.max(at, b);
      if (at >= z1) break;
    }
    if (at < z1) gap += z1 - at;
    return Math.max(0, gap);
  };
  const out: OpenTopEdges = { edges: tops.size, noTwin: 0, open: 0, openFt: 0, worstIn: 0, examples: [] };
  for (const [k, count] of tops) {
    if (count !== 1 || border.has(k) || faces.has(k)) continue;
    out.noTwin++;
    const [p, q] = k.split('|').map(s => s.split(',').map(Number)) as [number[], number[]];
    const len = Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!);
    if (len < 1e-6) continue;
    const nx = -(q[1]! - p[1]!) / len, ny = (q[0]! - p[0]!) / len, off = Math.min(2e-3, len / 4);
    let gap = 0;
    for (const t of [0.2, 0.5, 0.8]) {
      const x = p[0]! + (q[0]! - p[0]!) * t, y = p[1]! + (q[1]! - p[1]!) * t, z = p[2]! + (q[2]! - p[2]!) * t;
      const left = topAt(x + nx * off, y + ny * off), right = topAt(x - nx * off, y - ny * off);
      // nothing drawn on one side, away from the window's border: a hole
      if (left !== left || right !== right) {
        const hole = left !== left ? [x + nx * off, y + ny * off] as const : [x - nx * off, y - ny * off] as const;
        if (!cutOut?.(hole[0], hole[1])) gap = Math.max(gap, 1);
        continue;
      }
      // The side that is not this edge's own triangle, read at the edge itself: the top that holds the point on its
      // border and lies on that side. (Read 1/16 in off the edge, on a slope it is not the height at the edge: a top
      // falling 1 in 2 beside the edge read 1/32 in off a face that met it exactly, and was counted a slit. Read off the
      // edge twice and carried back to it, across a sliver whose two triangles slope differently the carrying was out by
      // 1/50 in, and that too was counted a slit.)
      const le = atEdge ? topOnSide(x, y, nx, ny, left) : left, re = atEdge ? topOnSide(x, y, -nx, -ny, right) : right;
      const other = Math.abs(le - z) > Math.abs(re - z) ? le : re;
      const lo = Math.min(other, z), hi = Math.max(other, z);
      if (hi - lo < SAME_M) continue;
      gap = Math.max(gap, uncovered(x, y, lo + SAME_M / 2, hi - SAME_M / 2));
    }
    if (gap <= SAME_M) continue;
    out.open++; out.openFt += len / FT_M; out.worstIn = Math.max(out.worstIn, gap / IN_M);
    if (out.examples.length < 8) out.examples.push(`${p.map(v => v.toFixed(3)).join(',')} to ${q.map(v => v.toFixed(3)).join(',')}: ${(gap / IN_M).toFixed(2)} in`);
  }
  out.openFt = Math.round(out.openFt * 10) / 10; out.worstIn = Math.round(out.worstIn * 100) / 100;
  return out;
}
