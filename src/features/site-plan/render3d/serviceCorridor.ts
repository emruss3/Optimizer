/**
 * Where the mains run on a plan with no designed street (owner, 12-10: "If the grading plan doesn't align with
 * somethign, we need to fix it. Tht's what should drive the sitework cost in the financials."). A townhome plan draws its
 * alleys and private streets as pavement with no centreline, so the utilities had nothing to follow, the takeoff was
 * empty and the pro forma fell back to a per-lot allowance (site audit 12-10, NUM-6 / GP-4 / TH-2: 2622 W Heiman St, 32
 * townhomes, $39,097 a lot with the alley, the guest stalls, the walks and the utilities all drawn).
 *
 * The centreline is read off the pavement itself, its heights off the grading plan, and one run ties each piece of
 * pavement to the public street. No street profile is designed here: the heights are the graded surface's.
 */
type P = [number, number];

const dist = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lineLength = (l: P[]) => l.slice(1).reduce((t, q, i) => t + dist(l[i]!, q), 0);

/** One run down the middle of a strip of pavement. */
export interface Centreline {
  path: P[];
  /** half the pavement's width along the run, metres */
  halfM: number;
  /** whether the run stops at its first and last point (a dead end or the pavement's mouth) rather than at a junction */
  ends: [boolean, boolean];
}

/** The most cells a pavement is read on: a larger one is read on a coarser grid. */
const MAX_CELLS = 400_000;

/** The direction most of the outline runs in, radians in [0, 90°): alleys and streets are laid out square to one
 *  another, so turned by this the strips lie along the grid and their middles come out straight. */
function grain(rings: P[][]): number {
  const bins = new Float64Array(90);
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const dx = r[i]![0] - r[j]![0], dy = r[i]![1] - r[j]![1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) % 90 + 90) % 90;
    bins[Math.min(89, Math.floor(deg))]! += l;
  }
  let best = 0;
  for (let k = 1; k < 90; k++) if (bins[k]! > bins[best]!) best = k;
  // the length-weighted mean of the directions in that degree and the two beside it
  let sum = 0, weight = 0;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const dx = r[i]![0] - r[j]![0], dy = r[i]![1] - r[j]![1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) % 90 + 90) % 90;
    const off = ((deg - (best + 0.5) + 135) % 90) - 45;
    if (Math.abs(off) <= 1.5) { sum += off * l; weight += l; }
  }
  return ((best + 0.5 + (weight ? sum / weight : 0)) * Math.PI) / 180;
}

/** A polyline with the points that lie within `tol` of the line between their neighbours dropped. */
function simplify(l: P[], tol: number): P[] {
  if (l.length <= 2) return l;
  const keep = new Uint8Array(l.length);
  keep[0] = keep[l.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, l.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = l[a]!, [bx, by] = l[b]!, dx = bx - ax, dy = by - ay, n = Math.hypot(dx, dy);
    let far = -1, worst = tol;
    for (let k = a + 1; k < b; k++) {
      // a loop starts and ends at one point: there the distance is from that point, not from a line of no length
      const d = n > 1e-9 ? Math.abs((l[k]![0] - ax) * dy - (l[k]![1] - ay) * dx) / n : dist(l[k]!, l[a]!);
      if (d > worst) { worst = d; far = k; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return l.filter((_, k) => keep[k]);
}

/**
 * The centrelines of a strip of pavement: a polygon (its outline, then its holes) thinned to the lines down its middle,
 * one per run between junctions and ends. A stub shorter than the pavement is wide is not a run: what stands along it is
 * reached from the run it meets.
 */
export function centrelines(shape: P[][], cellM = 0.5): Centreline[] {
  const outline = shape.filter(r => r.length >= 3);
  if (!outline.length) return [];
  const a = grain(outline), c = Math.cos(a), s = Math.sin(a);
  const turn = (p: P): P => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
  const back = (p: P): P => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  const rings = outline.map(r => r.map(turn));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const r of rings) for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  let cell = cellM;
  while (((x1 - x0) / cell + 4) * ((y1 - y0) / cell + 4) > MAX_CELLS) cell *= 1.5;
  const nx = Math.ceil((x1 - x0) / cell) + 4, ny = Math.ceil((y1 - y0) / cell) + 4, ox = x0 - 2 * cell, oy = y0 - 2 * cell;
  const at = (k: number): P => back([ox + ((k % nx) + 0.5) * cell, oy + (Math.floor(k / nx) + 0.5) * cell]);

  // the pavement on the grid: a cell is paved when its middle is inside the outline and outside the holes
  const paved = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = oy + (j + 0.5) * cell, xs: number[] = [];
    for (const r of rings) for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
      const p = r[k]!, q = r[i]!;
      if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(1, Math.ceil((xs[k]! - ox) / cell - 0.5)), to = Math.min(nx - 2, Math.floor((xs[k + 1]! - ox) / cell - 0.5));
      for (let i = from; i <= to; i++) paved[j * nx + i] = 1;
    }
  }
  // each paved cell's distance to the pavement's edge, in cells: the half width where the middle line passes
  const edge = new Float32Array(nx * ny), D = Math.SQRT2;
  for (let k = 0; k < edge.length; k++) edge[k] = paved[k] ? 1e9 : 0;
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i;
    if (paved[k]) edge[k] = Math.min(edge[k]!, edge[k - 1]! + 1, edge[k - nx]! + 1, edge[k - nx - 1]! + D, edge[k - nx + 1]! + D);
  }
  for (let j = ny - 2; j >= 1; j--) for (let i = nx - 2; i >= 1; i--) {
    const k = j * nx + i;
    if (paved[k]) edge[k] = Math.min(edge[k]!, edge[k + 1]! + 1, edge[k + nx]! + 1, edge[k + nx + 1]! + D, edge[k + nx - 1]! + D);
  }

  // thinned to one cell wide (Zhang and Suen, 1984): cells come off the edge in turn until only the middle is left
  const mid = paved.slice();
  let live: number[] = [];
  for (let k = 0; k < mid.length; k++) if (mid[k]) live.push(k);
  for (let changed = true; changed;) {
    changed = false;
    for (const pass of [0, 1]) {
      const off: number[] = [];
      for (const k of live) {
        const n = mid[k + nx]!, ne = mid[k + nx + 1]!, e = mid[k + 1]!, se = mid[k - nx + 1]!, so = mid[k - nx]!, sw = mid[k - nx - 1]!, w = mid[k - 1]!, nw = mid[k + nx - 1]!;
        const count = n + ne + e + se + so + sw + w + nw;
        if (count < 2 || count > 6) continue;
        const steps = (!n && ne ? 1 : 0) + (!ne && e ? 1 : 0) + (!e && se ? 1 : 0) + (!se && so ? 1 : 0) + (!so && sw ? 1 : 0) + (!sw && w ? 1 : 0) + (!w && nw ? 1 : 0) + (!nw && n ? 1 : 0);
        if (steps !== 1) continue;
        if (pass === 0 ? (n && e && so) || (e && so && w) : (n && e && w) || (n && so && w)) continue;
        off.push(k);
      }
      if (off.length) { changed = true; for (const k of off) mid[k] = 0; live = live.filter(k => mid[k]); }
    }
  }

  // the middle cells as a network: a cell links to the cells beside it, and cornerwise only where no cell beside both
  // already joins them
  type Run = { a: number; b: number; cells: number[] };
  const network = () => {
    const links = (k: number): number[] => {
      const out: number[] = [];
      for (const d of [1, -1, nx, -nx]) if (mid[k + d]) out.push(k + d);
      for (const [dx, dy] of [[1, nx], [1, -nx], [-1, nx], [-1, -nx]] as const) if (mid[k + dx + dy] && !mid[k + dx] && !mid[k + dy]) out.push(k + dx + dy);
      return out;
    };
    // junctions and ends: cells with other than two links, the ones that touch taken together as one
    const knot = new Map<number, number>(), knots: number[][] = [];
    for (const k of live) {
      if (links(k).length === 2 || knot.has(k)) continue;
      const cells = [k];
      knot.set(k, knots.length);
      for (let h = 0; h < cells.length; h++) for (const q of links(cells[h]!)) if (links(q).length !== 2 && !knot.has(q)) { knot.set(q, knots.length); cells.push(q); }
      knots.push(cells);
    }
    const seen = new Set<number>(), runs: Run[] = [];
    const walk = (from: number, first: number): { cells: number[]; end: number } => {
      const cells: number[] = [];
      let prev = from, cur = first;
      while (!knot.has(cur) && !seen.has(cur)) {
        seen.add(cur); cells.push(cur);
        const next = links(cur).find(q => q !== prev);
        if (next == null) break;
        prev = cur; cur = next;
      }
      return { cells, end: cur };
    };
    for (const [k, id] of knot) for (const q of links(k)) {
      if (knot.has(q) || seen.has(q)) continue;
      const { cells, end } = walk(k, q);
      if (knot.has(end)) runs.push({ a: id, b: knot.get(end)!, cells });
    }
    // a ring with no junction on it (a loop alley with nothing branching off)
    for (const k of live) {
      if (knot.has(k) || seen.has(k)) continue;
      const { cells } = walk(-1, k);
      if (cells.length >= 4) runs.push({ a: -1, b: -1, cells });
    }
    const ends = knots.map(() => 0);
    for (const r of runs) { if (r.a >= 0) ends[r.a]!++; if (r.b >= 0) ends[r.b]!++; }
    const middle = (id: number): P => { const q = knots[id]!.map(at); return [q.reduce((t, p) => t + p[0], 0) / q.length, q.reduce((t, p) => t + p[1], 0) / q.length]; };
    const line = (r: Run): P[] => r.a < 0 ? [...r.cells.map(at), at(r.cells[0]!)] : [middle(r.a), ...r.cells.map(at), middle(r.b)];
    return { knots, runs, ends, line };
  };

  let net = network();
  const whole = net;
  // a stub shorter than the pavement is wide where it leaves the run: a notch in the outline, or a pocket off the alley
  for (let round = 0; round < 8; round++) {
    const stubs = net.runs.filter(r => {
      if (r.a < 0 || r.a === r.b) return false;
      const dead = net.ends[r.a] === 1 ? r.a : net.ends[r.b] === 1 ? r.b : -1, from = dead === r.a ? r.b : r.a;
      if (dead < 0 || net.ends[from]! < 3) return false;
      const width = 2 * Math.max(...net.knots[from]!.map(k => edge[k]!)) * cell;
      return lineLength(net.line(r)) < width;
    });
    if (!stubs.length) break;
    for (const r of stubs) for (const k of [...r.cells, ...net.knots[net.ends[r.a] === 1 ? r.a : r.b]!]) mid[k] = 0;
    live = live.filter(k => mid[k]);
    net = network();
  }
  if (!net.runs.length) net = whole;

  return net.runs.map(r => {
    const widths = r.cells.map(k => edge[k]!).sort((u, v) => u - v);
    return {
      path: simplify(net.line(r), Math.max(0.75, cell * 1.5)),
      halfM: Math.max(cell, ((widths[Math.floor(widths.length / 2)] ?? 1) - 0.5) * cell),
      ends: [r.a >= 0 && net.ends[r.a] === 1, r.b >= 0 && net.ends[r.b] === 1] as [boolean, boolean],
    };
  }).filter(r => r.path.length >= 2 && lineLength(r.path) > cell);
}

/** A run the mains follow, with the grading plan's finished height at each station. */
export interface ServiceCorridor {
  id: string;
  pts: P[];
  /** the graded surface at each station, metres */
  z: number[];
  /** half the pavement's width, metres */
  halfM: number;
  /** paved as a court (an alley, a drive): drained and lit with the parking courts, not as a kerbed street */
  court: boolean;
  /** the run from the plan's mains out to the public street */
  tie?: true;
}

function nearestOn(lines: P[][], p: P): { at: P; d: number } | null {
  let best: { at: P; d: number } | null = null;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = l[i - 1]!, b = l[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    const q: P = [a[0] + dx * t, a[1] + dy * t], d = dist(q, p);
    if (!best || d < best.d) best = { at: q, d };
  }
  return best;
}
const inside = (p: P, r: P[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
/** A line with a station at every vertex and at most every `step` metres between. */
function stations(l: P[], step: number): P[] {
  const out: P[] = [l[0]!];
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1]!, b = l[i]!, n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * The runs the mains follow on a plan with no designed street: the centrelines of its own alleys and streets, and for
 * each separate piece of pavement the shortest run that joins it to the public street (or to pavement already joined)
 * without passing under a building. Heights are read from the grading plan.
 */
export function serviceCorridors(input: {
  /** the plan's alleys and streets: an id, the outline with its holes, and whether it is paved as a court */
  paving: Array<{ id: string; shape: P[][]; court: boolean }>;
  /** the public streets' centrelines, where the public mains run */
  existing: P[][];
  /** building outlines: a run does not pass under one where another way is open */
  buildings: P[][];
  /** the graded surface, metres */
  heightAt: (x: number, y: number) => number;
  stepM?: number;
}): ServiceCorridor[] {
  const step = input.stepM ?? 5;
  const pieces = input.paving.map(p => ({ ...p, lines: centrelines(p.shape) })).filter(p => p.lines.length);
  if (!pieces.length) return [];
  const out: ServiceCorridor[] = [];
  const run = (id: string, path: P[], halfM: number, court: boolean, tie = false) => {
    const pts = stations(path, step);
    out.push({ id, pts, z: pts.map(p => input.heightAt(p[0], p[1])), halfM, court, ...(tie ? { tie: true as const } : {}) });
  };
  pieces.forEach(p => p.lines.forEach((l, k) => run(`${p.id}:run${k}`, l.path, l.halfM, p.court)));

  const under = (a: P, b: P) => {
    const n = Math.ceil(dist(a, b) / 0.5);
    for (let k = 1; k < n; k++) {
      const q: P = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (input.buildings.some(r => inside(q, r))) return true;
    }
    return false;
  };
  const existing = input.existing.filter(l => l.length >= 2);
  const joined: P[][] = [...existing];
  const left = pieces.slice();
  if (!joined.length) {
    // no public street on record: the largest piece stands as the network and the others join it
    left.sort((u, v) => v.lines.reduce((t, l) => t + lineLength(l.path), 0) - u.lines.reduce((t, l) => t + lineLength(l.path), 0));
    joined.push(...left.shift()!.lines.map(l => l.path));
  }
  while (left.length) {
    let best: { piece: number; from: P; to: P; d: number; clear: boolean } | null = null;
    left.forEach((p, pi) => {
      for (const l of p.lines) for (const from of stations(l.path, step)) {
        const n = nearestOn(joined, from);
        if (!n) continue;
        // a run in the open always beats one under a building; of the same kind, the shorter
        if (best && best.clear && n.d >= best.d) continue;
        const clear = !under(from, n.at);
        if (!best || (clear && !best.clear) || (clear === best.clear && n.d < best.d)) best = { piece: pi, from, to: n.at, d: n.d, clear };
      }
    });
    if (!best) break;
    const chosen: { piece: number; from: P; to: P; d: number } = best;
    const p = left.splice(chosen.piece, 1)[0]!;
    if (chosen.d > 0.5) { run(`${p.id}:tie`, [chosen.from, chosen.to], 1.5, true, true); joined.push([chosen.from, chosen.to]); }
    joined.push(...p.lines.map(l => l.path));
  }
  return out;
}
