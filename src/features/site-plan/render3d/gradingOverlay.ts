/**
 * The grading plan as line work for any drawing frame (owner, 12-08: "All of these things need to communicate. The
 * grading plan, 2d design, 3d design, and financials."). One reading of the graded surface (gradingReport, the same
 * surface the 3D stands on and the pro forma's earthwork takes off) turned into proposed contours, finished-floor
 * elevations, retaining walls and slope arrows. The Grading view draws it in its own frame; the 2D plan draws it in the
 * canvas frame through `toFrame`.
 */
import { extent } from './extent';
import type { GradingReport } from './gradingReport';

/** Contour segments of `level` through a grid of values at cell centres (marching squares), in grid units. */
export function contourSegments(v: Float32Array, nx: number, ny: number, level: number, keep?: (i: number, j: number) => boolean): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (keep && !keep(i, j)) continue;
    const a = v[j * nx + i]!, b = v[j * nx + i + 1]!, c = v[(j + 1) * nx + i + 1]!, d = v[(j + 1) * nx + i]!;
    const pts: Array<[number, number]> = [];
    const edge = (p: number, q: number, x1: number, y1: number, x2: number, y2: number) => {
      if ((p - level) * (q - level) < 0) { const t = (level - p) / (q - p); pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]); }
    };
    edge(a, b, i, j, i + 1, j); edge(b, c, i + 1, j, i + 1, j + 1); edge(c, d, i + 1, j + 1, i, j + 1); edge(d, a, i, j + 1, i, j);
    if (pts.length >= 2) out.push([pts[0]![0], pts[0]![1], pts[1]![0], pts[1]![1]]);
    if (pts.length === 4) out.push([pts[2]![0], pts[2]![1], pts[3]![0], pts[3]![1]]);
  }
  return out;
}

type P = [number, number];

/** Join marching-squares segments that share an end into polylines (grid units). */
export function chainSegments(segs: ReadonlyArray<[number, number, number, number]>): P[][] {
  const key = (x: number, y: number) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
  const ends = new Map<string, number[]>();
  segs.forEach(([x1, y1, x2, y2], k) => { for (const q of [key(x1, y1), key(x2, y2)]) (ends.get(q) ?? ends.set(q, []).get(q)!).push(k); });
  const used = new Uint8Array(segs.length);
  const lines: P[][] = [];
  const grow = (line: P[], atEnd: boolean) => {
    for (;;) {
      const tip = atEnd ? line[line.length - 1]! : line[0]!;
      const next = (ends.get(key(tip[0], tip[1])) ?? []).find(k => !used[k]);
      if (next == null) return;
      used[next] = 1;
      const [x1, y1, x2, y2] = segs[next]!;
      const far: P = key(x1, y1) === key(tip[0], tip[1]) ? [x2, y2] : [x1, y1];
      if (atEnd) line.push(far); else line.unshift(far);
    }
  };
  segs.forEach(([x1, y1, x2, y2], k) => {
    if (used[k]) return;
    used[k] = 1;
    const line: P[] = [[x1, y1], [x2, y2]];
    grow(line, true); grow(line, false);
    lines.push(line);
  });
  return lines;
}

/** Douglas-Peucker simplification within `tol` (grid units): a staircase traced along the grid becomes the line it
 *  steps around. Ends are held. */
export function simplifyLine(line: P[], tol: number): P[] {
  if (line.length <= 2) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = 1; keep[line.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [ax, ay] = line[i]!, [bx, by] = line[j]!;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let far = -1, worst = tol;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = line[k]!;
      const d = len ? Math.abs((px - ax) * dy - (py - ay) * dx) / len : Math.hypot(px - ax, py - ay);
      if (d > worst) { worst = d; far = k; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([i, far], [far, j]); }
  }
  return line.filter((_, k) => keep[k]);
}

/** Corner-cutting (Chaikin) smoothing, ends held, closed loops kept closed: contours drawn as a civil sheet draws them,
 *  not as the grid they were traced on. */
export function smoothLine(line: P[], passes = 2): P[] {
  let out = line;
  for (let n = 0; n < passes && out.length >= 3; n++) {
    const closed = out[0]![0] === out[out.length - 1]![0] && out[0]![1] === out[out.length - 1]![1];
    const next: P[] = closed ? [] : [out[0]!];
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i]!, b = out[i + 1]!;
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (closed) next.push(next[0]!); else next.push(out[out.length - 1]!);
    out = next;
  }
  return out;
}
export interface GradingOverlay {
  /** Proposed contours, only where the grading changes the ground (|cut or fill| of 0.05 m or more), as smoothed lines. */
  contours: Array<{ elevationFt: number; index: boolean; lines: P[][] }>;
  /** Finished floor of each house, at its centre. */
  floors: Array<{ at: P; text: string }>;
  /** Every retaining wall piece, as drawn in the 3D. */
  walls: P[][];
  /** Top and bottom of each wall worth calling out (1.5 ft or more high, 10 ft or more long). */
  wallLabels: Array<{ at: P; text: string }>;
  /** Driveway and street slopes: where, a unit vector downhill in the frame, the grade, and whether it is over the limit. */
  arrows: Array<{ at: P; down: P; text: string; over: boolean }>;
  /** The contour interval used (2 ft on very steep sites), and the index interval. */
  stepFt: number;
  indexFt: number;
}

/** The grading plan's line work in a drawing frame. `toFrame` maps the report's local metres to that frame. */
export function gradingOverlay(report: GradingReport, toFrame: (p: P) => P): GradingOverlay {
  const { map } = report;
  const local = (gi: number, gj: number): P => [map.x0 + (gi + 0.5) * map.cellM, map.y0 + (gj + 0.5) * map.cellM];
  const [e0, e1] = extent(map.existingFt), [f0, f1] = extent(map.finishedFt);
  const lo = Number.isFinite(Math.min(e0, f0)) ? Math.floor(Math.min(e0, f0)) : 0, hi = Number.isFinite(Math.max(e1, f1)) ? Math.ceil(Math.max(e1, f1)) : 0;
  const stepFt = hi - lo > 80 ? 2 : 1, indexFt = stepFt * 5;
  const graded = (i: number, j: number) => [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]
    .some(([a, b]) => a! < map.nx && b! < map.ny && Math.abs(map.depthM[b! * map.nx + a!]!) >= 0.05);
  const contours: GradingOverlay['contours'] = [];
  for (let L = Math.ceil(lo / stepFt) * stepFt; L <= hi; L += stepFt) {
    const segs = contourSegments(map.finishedFt, map.nx, map.ny, L, graded);
    if (segs.length) contours.push({ elevationFt: L, index: L % indexFt === 0, lines: chainSegments(segs).map(l => smoothLine(simplifyLine(l, 0.75), 3).map(([x, y]) => toFrame(local(x, y)))) });
  }
  // the vertex average, without a closing vertex that repeats the first
  const centre = (ring: P[]): P => {
    const open = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring;
    return open.reduce<P>((t, p) => [t[0] + p[0] / open.length, t[1] + p[1] / open.length], [0, 0]);
  };
  const ffe = new Map(report.pads.map(p => [p.id, p.modelFt]));
  const floors: GradingOverlay['floors'] = [];
  for (const o of report.outlines) {
    const f = o.kind === 'building' && o.id ? ffe.get(o.id) : undefined;
    if (f != null && o.ring.length >= 3) floors.push({ at: toFrame(centre(o.ring)), text: `FF ${f.toFixed(1)}` });
  }
  const walls = report.walls.filter(w => w.path.length >= 2).map(w => w.path.map(p => toFrame(p)));
  const wallLabels = report.wallGroups
    .filter(g => g.at && g.topFt != null && g.bottomFt != null && g.height_ft >= 1.5 && g.length_ft >= 10)
    .map(g => ({ at: toFrame(g.at!), text: `TW ${g.topFt!.toFixed(1)} / BW ${g.bottomFt!.toFixed(1)}` }));
  // a downhill direction in the frame: map a short step and normalise
  const direction = (at: P, d: P): P => {
    const a = toFrame(at), b = toFrame([at[0] + d[0], at[1] + d[1]]);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const arrows: GradingOverlay['arrows'] = [];
  for (const d of report.drives) if (d.from && d.to && d.stations.length >= 2) {
    const up = d.stations[d.stations.length - 1]!.finishedFt >= d.stations[0]!.finishedFt;
    const mid: P = [(d.from[0] + d.to[0]) / 2, (d.from[1] + d.to[1]) / 2];
    const along: P = up ? [d.from[0] - d.to[0], d.from[1] - d.to[1]] : [d.to[0] - d.from[0], d.to[1] - d.from[1]];
    arrows.push({ at: toFrame(mid), down: direction(mid, along), text: `${d.maxGradePct}%`, over: d.maxGradePct > 12.5 });
  }
  for (const a of report.streetArrows) arrows.push({ at: toFrame(a.at), down: direction(a.at, a.down), text: `${a.pct}%`, over: a.pct > 10.05 });
  return { contours, floors, walls, wallLabels, arrows, stepFt, indexFt };
}
