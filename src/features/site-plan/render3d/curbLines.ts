/**
 * Where a plan has curb and gutter (owner, 12-10: "The streets need to have curbs/gutters"): the one set of lines the
 * 3D draws its curbs on, in the Review look and the rendering alike, and the takeoff prices by the foot. Before, a curb
 * followed each street's and drive's own outline in the rendering only, no parking lot or townhome drive had one, and
 * the takeoff counted two per street centre line: 0 ft on an apartment plan.
 */
import polygonClipping from 'polygon-clipping';
import { pointInPolygon } from '../scene/frame';
import { COURT_PAVEMENT, GRADED_KINDS } from './terrain';

type P = [number, number];

export interface CurbLine {
  /** The paving's id and the line's number on it. */
  id: string;
  /** The plan paving this curb edges, by its polygon's id and kind: the 3D stands the curb on that paving's surface. */
  paving: string;
  kind: string;
  mappedAlley?: true;
  /** Local metres. The paving is on the left of the direction of travel; a closed line repeats its first point. */
  path: P[];
}

export interface CurbPlan {
  polygons: ReadonlyArray<{ id?: string; kind?: string; building?: boolean; hazard?: unknown; stormwaterRole?: unknown; mappedAlley?: boolean; privateDrive?: boolean; ramp?: unknown; polygon: number[][][] }>;
  /** Paving the plan does not edge: a street or alley taken from the map, whose curb is the record's to give, and a
   *  garage inside a structure, which has walls. */
  uncurbed?: ReadonlySet<string>;
  /** Garage aprons and door walks that run from a building to the paving: the curb is dropped across each. */
  approaches?: ReadonlyArray<{ start: readonly number[]; end: readonly number[]; width: number }>;
  /** The block's public streets, centre lines: the plan's paving runs on into them. */
  roads?: ReadonlyArray<{ path: number[][] }>;
  /** The property line: paving that reaches it runs on to the street outside, and what lies past it is the street's. */
  site?: ReadonlyArray<readonly number[]>;
}

/** The kinds of paving that take a curb: streets, drives and the parking court's pieces. A house's driveway and a walk do not. */
const CURBED = new Set([...COURT_PAVEMENT, 'street']);
/** How far to each side of an edge the ground is read, m: past a sliver between two pieces, short of the next feature. */
const REACH_M = 0.3;
/** Spacing of the readings along an edge, m: under half the narrowest opening, a 3.5 ft door walk. */
const STEP_M = 0.4;
/** Half the width a mapped public street is drawn at (siteScene's 7.3 m ribbon), m. */
const ROAD_HALF_M = 3.65;
/** A run of curb shorter than this is a scrap between two openings, m. */
const MIN_RUN_M = 0.3;

const flat = (rings: number[][][]): P[][] => rings.map(r => r.map(v => [v[0] ?? 0, v[1] ?? 0] as P));
const signedArea = (r: P[]) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]!; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
type Boxed<T> = T & { rings: P[][]; x0: number; x1: number; y0: number; y1: number };
const boxed = <T>(item: T, rings: P[][]): Boxed<T> => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of rings[0] ?? []) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  return { ...item, rings, x0, x1, y0, y1 };
};
const holds = (b: Boxed<unknown>, x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && pointInPolygon(x, y, b.rings);

/**
 * The plan's curb lines: the free edges of its streets, drives and parking courts (the joined outline of a court's
 * bays, aisles and drives, islands included) and of a townhome plan's drives. A line is open where the paving runs on
 * (another piece, a mapped street, an apron out to the street, the property line), at a driveway or garage apron, where
 * a walk meets the paving, and against a building.
 */
export function planCurbLines(plan: CurbPlan): CurbLine[] {
  const ground = plan.polygons.filter(p => !p.building && !p.hazard && !p.stormwaterRole && (p.polygon[0]?.length ?? 0) >= 3);
  // an apron out to the street and a shared private drive are a driveway's kind of paving: flush, no curb of their own
  const takesCurb = (p: CurbPlan['polygons'][number]) => CURBED.has(p.kind ?? '') && !p.ramp && !p.privateDrive
    && !plan.uncurbed?.has(p.id ?? '') && !p.id?.startsWith('illustration:');
  const curbed = ground.filter(takesCurb).map(p => boxed({ id: p.id ?? '', kind: p.kind ?? '', mappedAlley: !!p.mappedAlley }, flat(p.polygon)));
  if (!curbed.length) return [];
  const open = [
    ...ground.filter(p => !takesCurb(p) && (GRADED_KINDS.includes(p.kind ?? '') || p.kind === 'walk')).map(p => boxed({}, flat(p.polygon))),
    ...(plan.approaches ?? []).flatMap(a => {
      const dx = a.end[0]! - a.start[0]!, dy = a.end[1]! - a.start[1]!, length = Math.hypot(dx, dy);
      if (length < 0.05) return [];
      // carried a step past its end, so an apron that stops at the paving's edge still reads from outside it
      const ux = dx / length, uy = dy / length, h = a.width / 2, far = length + REACH_M * 1.5;
      const at = (t: number, w: number): P => [a.start[0]! + ux * t - uy * w, a.start[1]! + uy * t + ux * w];
      return [boxed({}, [[at(0, -h), at(far, -h), at(far, h), at(0, h)]])];
    }),
  ];
  const buildings = plan.polygons.filter(p => p.building && (p.polygon[0]?.length ?? 0) >= 3).map(p => boxed({}, flat(p.polygon)));
  const roads = (plan.roads ?? []).flatMap(r => r.path.slice(1).map((b, i) => {
    const a = r.path[i]!;
    return { ax: a[0] ?? 0, ay: a[1] ?? 0, dx: (b[0] ?? 0) - (a[0] ?? 0), dy: (b[1] ?? 0) - (a[1] ?? 0) };
  }));
  const onRoad = (x: number, y: number) => roads.some(s => {
    const l2 = s.dx * s.dx + s.dy * s.dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (y - s.ay) * s.dy) / l2)) : 0;
    return (x - s.ax - t * s.dx) ** 2 + (y - s.ay - t * s.dy) ** 2 < ROAD_HALF_M ** 2;
  });
  const site = plan.site && plan.site.length >= 3 ? boxed({}, flat([plan.site as number[][]])) : null;
  const pavingAt = (x: number, y: number) => curbed.find(c => holds(c, x, y));

  // one outline for paving that touches or overlaps, so two bays that share a line carry no curb between them
  let outline: P[][][];
  try {
    const [first, ...rest] = curbed.map(c => c.rings);
    outline = polygonClipping.union(first!, ...rest) as P[][][];
  } catch {
    outline = curbed.map(c => c.rings);
  }

  const lines: CurbLine[] = [];
  const count = new Map<string, number>();
  const emit = (owner: typeof curbed[number], path: P[]) => {
    const tidy = path.filter((p, i) => !i || Math.hypot(p[0] - path[i - 1]![0], p[1] - path[i - 1]![1]) > 1e-4);
    const length = tidy.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - tidy[i]![0], p[1] - tidy[i]![1]), 0);
    if (tidy.length < 2 || length < MIN_RUN_M) return;
    const n = count.get(owner.id) ?? 0;
    count.set(owner.id, n + 1);
    lines.push({ id: `${owner.id}:${n}`, paving: owner.id, kind: owner.kind, ...(owner.mappedAlley ? { mappedAlley: true as const } : {}), path: tidy });
  };

  for (const polygon of outline) polygon.forEach((raw, ringIndex) => {
    let ring = raw.filter((p, i) => !i || Math.hypot(p[0] - raw[i - 1]![0], p[1] - raw[i - 1]![1]) > 1e-6);
    if (ring.length > 1 && Math.hypot(ring[0]![0] - ring[ring.length - 1]![0], ring[0]![1] - ring[ring.length - 1]![1]) < 1e-6) ring = ring.slice(0, -1);
    if (ring.length < 3) return;
    // the paving on the left: an outline runs counter-clockwise, an island inside it clockwise
    if ((signedArea(ring) > 0) !== (ringIndex === 0)) ring = [...ring].reverse();
    const n = ring.length;
    const start: number[] = [0];
    for (let i = 0; i < n; i++) { const a = ring[i]!, b = ring[(i + 1) % n]!; start.push(start[i]! + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const total = start[n]!;
    if (total < MIN_RUN_M) return;
    /** The point `s` metres round the ring, the edge it is on, and which paving that edge curbs (null: open). */
    const read = (s: number) => {
      let i = 0;
      while (i < n - 1 && start[i + 1]! <= s) i++;
      const a = ring[i]!, b = ring[(i + 1) % n]!, length = start[i + 1]! - start[i]! || 1;
      const ux = (b[0] - a[0]) / length, uy = (b[1] - a[1]) / length;
      const x = a[0] + ux * (s - start[i]!), y = a[1] + uy * (s - start[i]!);
      const ox = uy * REACH_M, oy = -ux * REACH_M;
      const out = [x + ox, y + oy] as const, inside = [x - ox, y - oy] as const;
      const wall = buildings.some(b => holds(b, ...out) || holds(b, ...inside));
      const runsOn = wall || open.some(o => holds(o, ...out)) || !!pavingAt(...out) || onRoad(...out) || (!!site && !holds(site, ...out));
      return { at: [x, y] as P, edge: i, owner: runsOn ? null : pavingAt(...inside) ?? pavingAt(x - ox / 6, y - oy / 6) ?? null };
    };
    // a reading every STEP_M along each edge, then each change found between two readings to within a few mm
    const marks = new Set<number>();
    for (let i = 0; i < n; i++) {
      const length = start[i + 1]! - start[i]!, parts = Math.max(1, Math.ceil(length / STEP_M));
      for (let k = 0; k < parts; k++) marks.add(start[i]! + (length * (k + 0.5)) / parts);
    }
    const stations = [...marks].sort((a, b) => a - b).map(s => ({ s, ...read(s) }));
    if (!stations.length) return;
    if (stations.every(q => q.owner === stations[0]!.owner)) {
      if (stations[0]!.owner) emit(stations[0]!.owner, [...ring, ring[0]!]);
      return;
    }
    const change = (a: typeof stations[number], b: typeof stations[number]) => {
      let lo = a.s, hi = b.s < a.s ? b.s + total : b.s;
      for (let k = 0; k < 8; k++) {
        const mid = (lo + hi) / 2;
        if (read(mid % total).owner === a.owner) lo = mid; else hi = mid;
      }
      return ((lo + hi) / 2) % total;
    };
    // start the walk round the ring at a change, so no run is split by where the ring happens to begin
    const first = stations.findIndex((q, i) => q.owner !== stations[(i + stations.length - 1) % stations.length]!.owner);
    const order = [...stations.slice(first), ...stations.slice(0, first)];
    let from = change(stations[(first + stations.length - 1) % stations.length]!, order[0]!);
    let run = [order[0]!];
    const close = (to: number) => {
      const owner = run[0]!.owner;
      if (!owner) return;
      // the run's own ends, with the ring's corners between them
      const span = (to - from + total) % total;
      const corners = ring.map((p, i) => ({ p, d: (start[i]! - from + total) % total })).filter(c => c.d > 1e-6 && c.d < span - 1e-6).sort((a, b) => a.d - b.d);
      emit(owner, [read(from).at, ...corners.map(c => c.p), read(to).at]);
    };
    for (let k = 1; k <= order.length; k++) {
      const next = order[k % order.length]!;
      if (k < order.length && next.owner === run[0]!.owner) { run.push(next); continue; }
      const to = change(run[run.length - 1]!, next);
      close(to);
      from = to;
      run = [next];
    }
  });
  return lines;
}

/** The length of a plan's curb lines, m. */
export const curbLength = (lines: ReadonlyArray<Pick<CurbLine, 'path'>>): number =>
  lines.reduce((t, l) => t + l.path.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l.path[i]![0], p[1] - l.path[i]![1]), 0), 0);

/** an edge of a curb line shorter than this is a stub of the line before it: 1.5 mm (1/16 in) */
const STUB_M = 0.0015;
/** The curb's top and back: this far behind its line, m (the section's 0.175 m, 7 in). */
export const CURB_BACK_M = 0.175;
/** The concrete gutter in front of it: this far into the paving, m (24 in). */
export const GUTTER_M = 0.61;

/**
 * A curb line's points and, at each, the direction its section runs in, away from the paving: along the mitre at a
 * corner, so the two edges' sections meet in one line, square to its edge at a hairpin and at a line's two ends (the
 * rule the swept curb has kept since the wedge island at 451 Ponder Pl). The single ground mesh is cut on these and the
 * curb is drawn on them, so the two meet edge for edge. Where another curb runs on from an end (`join`, from
 * curbJoins), that end is a corner like any other: its section runs along the mitre with the other curb's edge, so the
 * two curbs' strips and sections meet in one line there too.
 */
export function curbFrame(path: ReadonlyArray<readonly number[]>, join?: CurbJoin): { pts: P[]; closed: boolean; out: P[]; mitre: Array<P | null> } | null {
  // (a stub under 1/16 in long is no edge: its own direction, square to nothing on the plan, set the mitre at the point
  // before it. 468 Ponder Pl's bay curbs end in a 1/32 in stub at the court corner, past the paving's own corner, and
  // its drives start with one before it: the paving's corner is kept, the stub's far end dropped.)
  const pts: P[] = [];
  const raw = join?.from || join?.to ? path.map((q, i) => (i === 0 && join.from) ? join.from : (i === path.length - 1 && join.to) ? join.to : q) : path;
  for (const q of raw) {
    const p: P = [q[0] ?? 0, q[1] ?? 0], last = pts[pts.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > STUB_M) pts.push(p);
    else if (pts.length === 1) pts[0] = p;
  }
  const closed = pts.length > 3 && Math.hypot(pts[0]![0] - pts[pts.length - 1]![0], pts[0]![1] - pts[pts.length - 1]![1]) < 1e-3;
  if (closed) pts.pop();
  const n = pts.length, edges = closed ? n : n - 1;
  if (edges < 1) return null;
  const out = Array.from({ length: edges }, (_, i) => {
    const a = pts[i]!, b = pts[(i + 1) % n]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / length, -(b[0] - a[0]) / length] as P;
  });
  const mitre = pts.map((_, i) => {
    const before = closed || i > 0 ? out[(i + edges - 1) % edges] : join?.before ?? undefined, after = closed || i < edges ? out[i % edges] : join?.after ?? undefined;
    if (!before || !after) return null;
    const k = 1 + before[0] * after[0] + before[1] * after[1];
    return k < 0.3 ? null : [(before[0] + after[0]) / k, (before[1] + after[1]) / k] as P;
  });
  return { pts, closed, out, mitre };
}

/**
 * The strip between two offsets from a curb line (positive: away from the paving), one outline: the curb's own ground
 * (0 to CURB_BACK_M) or its gutter (-GUTTER_M to 0). Each edge's piece runs between its two ends' section directions,
 * so neighbouring pieces share an edge and join without a seam.
 */
export function curbStrip(path: ReadonlyArray<readonly number[]>, from: number, to: number, join?: CurbJoin): P[][][] {
  const f = curbFrame(path, join);
  if (!f) return [];
  const { pts, closed, out, mitre } = f, n = pts.length, edges = closed ? n : n - 1;
  const pieces: P[][][] = [];
  for (let i = 0; i < edges; i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!, ma = mitre[i] ?? out[i]!, mb = mitre[(i + 1) % n] ?? out[i]!;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-3) continue;
    const ring: P[] = [[a[0] + ma[0] * from, a[1] + ma[1] * from], [b[0] + mb[0] * from, b[1] + mb[1] * from], [b[0] + mb[0] * to, b[1] + mb[1] * to], [a[0] + ma[0] * to, a[1] + ma[1] * to]];
    if (signedArea(ring) < 0) ring.reverse();
    pieces.push([[...ring, ring[0]!]]);
  }
  if (pieces.length < 2) return pieces;
  try { return polygonClipping.union(pieces[0]!, ...pieces.slice(1)) as P[][][]; } catch { return pieces; }
}

/** Where another curb line runs on from an end of this one (one ends where the next begins, the paving on the same
 *  side of both): the direction away from the paving of that line's edge at the joint, and the joint itself, one point
 *  for both lines. Null where no line runs on. */
export interface CurbJoin { before: P | null; after: P | null; from?: P; to?: P }

/**
 * Where curb lines run on from one another. The plan breaks one curb into several lines where its paving changes (a
 * parking bay's curb runs on into the drive's at a court corner): 47 such joints at 468 Ponder Pl. Each line's ends were
 * square to its own last edge, so at a corner the two lines' gutters and curb strips overlapped on one side and left a
 * wedge on the other, and the sliver between them read the ground behind the curb (15 in below the paving there) and
 * stood as a slit. With the join, each end takes the mitre with the next line's edge, as a corner inside one line does.
 * The two lines' ends are made one point (the plan gives them up to 1/16 in apart, round a stub).
 */
export function curbJoins(paths: ReadonlyArray<ReadonlyArray<readonly number[]>>): CurbJoin[] {
  const frames = paths.map(p => curbFrame(p));
  const out: CurbJoin[] = paths.map(() => ({ before: null, after: null }));
  frames.forEach((f, i) => {
    if (!f || f.closed) return;
    const end = f.pts[f.pts.length - 1]!;
    let j = -1, best = 2 * STUB_M;
    frames.forEach((g, k) => {
      if (!g || g.closed || k === i || out[k]!.before) return;
      const d = Math.hypot(g.pts[0]![0] - end[0], g.pts[0]![1] - end[1]);
      if (d < best) { best = d; j = k; }
    });
    if (j < 0) return;
    out[i]!.to = end; out[j]!.from = end;
  });
  // each line's edges again with its ends made one point with the next line's, so both lines take the same mitre
  const joined = paths.map((p, i) => curbFrame(p, out[i]));
  out.forEach((o, i) => {
    if (!o.to) return;
    const j = out.findIndex(q => q.from === o.to), f = joined[i], g = joined[j];
    if (!f || !g) return;
    o.after = g.out[0]!; out[j]!.before = f.out[f.out.length - 1]!;
  });
  return out;
}
