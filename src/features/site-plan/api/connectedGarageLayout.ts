import type { Polygon } from 'geojson';
import type { ParkingAisle, ParkingPoint, ParkingStall } from './parkingFacility';
import { createGroundFrame } from '../scene/frame';

/**
 * The stall layout of one garage level (MF-4, audit 12-10).
 *
 * The plate is laid out one arm at a time. Every long wall of the plate offers aisle lines parallel to itself, so an
 * arm of a U or L plate gets bays on its own axis instead of one direction across the whole plate. Bays are taken
 * greatest first, a bay that crosses an aisle already drawn is cut back to it, and the arms are then joined into one
 * run of aisles. A strip 42 ft deep takes a single-loaded bay (an aisle with stalls on one side). After the bays, the
 * entry lane, one ramp bay with both landings, and the stair and elevator cores are reserved, and only then are the
 * stalls counted.
 *
 * All lengths are feet on the ground. Geometry in and out is in the slab's own map coordinates.
 */

/** A stall 9 ft by 18 ft on a 24 ft two-way aisle: a 60 ft double-loaded bay, a 42 ft single-loaded one. */
export const GARAGE_STALL_WIDTH_FT = 9;
export const GARAGE_STALL_DEPTH_FT = 18;
export const GARAGE_AISLE_FT = 24;
/** Slope of the ramp between two levels, and the flat landing at each end of it. */
export const GARAGE_RAMP_GRADE = 0.12;
export const GARAGE_RAMP_WIDTH_FT = 24;
export const GARAGE_RAMP_LANDING_FT = 24;

export interface GarageLayoutOptions {
  /**
   * Garage portals, map coordinates. The lane from each portal to the nearest aisle is kept clear of the ramp and
   * the cores on every level, so the levels stack; it is cut through the stalls only where `streetLevel` is set.
   */
  entries?: number[][];
  streetLevel?: boolean;
  /**
   * Reserve one ramp bay for this rise to the next level. `lower` is set on a level the ramp climbs from (it has the
   * lower landing), `upper` on a level the ramp arrives at. The bay itself is kept clear on both.
   */
  ramp?: { riseFt: number; lower: boolean; upper: boolean } | null;
  /** Stair and elevator cores to reserve: two stairs and one elevator bank unless said otherwise; `false` for none. */
  cores?: { stairs: number; elevators: number } | false;
}

export interface GarageLayoutRamp {
  /** Lower landing, foot of the ramp, head of the ramp, upper landing; map coordinates, low to high. */
  centerline: number[][];
  footprint: Polygon;
  landings: { lower: Polygon; upper: Polygon };
  widthFt: number;
  runFt: number;
  gradePct: number;
  /** The landing aisle drawn on this level, or null where this level does not have that landing. */
  lowerAisleId: string | null;
  upperAisleId: string | null;
}

export interface GarageLayoutReserve {
  kind: 'ramp' | 'core';
  label: string;
  polygon: Polygon;
}

export interface ConnectedGarageLayout {
  stalls: ParkingStall[];
  aisles: ParkingAisle[];
  edges: Array<[string, string]>;
  /** Stalls this level holds with the ramp, cores and entry lane taken out, before `want` trims the drawing. */
  capacity?: number;
  ramp?: GarageLayoutRamp | null;
  reserved?: GarageLayoutReserve[];
  /** Stalls the bays would hold that were given up, by what took them. */
  lost?: { ramp: number; cores: number; entries: number };
}

const empty = (): ConnectedGarageLayout => ({ stalls: [], aisles: [], edges: [], capacity: 0, ramp: null, reserved: [], lost: { ramp: 0, cores: 0, entries: 0 } });

const W = GARAGE_STALL_WIDTH_FT, D = GARAGE_STALL_DEPTH_FT, A = GARAGE_AISLE_FT, HALF = A / 2;
/** Shorter than this a wall does not set an axis; shorter than two stalls an aisle is not drawn. */
const MIN_WALL_FT = 3 * W, MIN_AISLE_FT = 2 * W;
/** A wall that wanders less than this from a straight line is one wall. */
const WALL_TOLERANCE_FT = 1.5, WALL_CLEAR_FT = 0.25;
/** A bay is not worth an aisle for fewer stalls than this. */
const MIN_BAY_STALLS = 2;
/** The main bays are drawn before the ramp and cores are placed; shorter bays fill the strips left after. */
const MAIN_BAY_STALLS = 10;
/** First bays tried before the plan that holds the most is kept. */
const OPENERS = 8;
/** How far outside the plate a portal may stand and still be joined by an entry lane. */
const ENTRY_REACH_FT = 45, ENTRY_MAX_FT = 150;
const STAIR_FT = [10, D] as const, ELEVATOR_FT = [2 * W, D] as const;
/** An aisle that ends at another may lap the row behind it by this much where the two are not square. */
const JOINT_FT = 0.6;
/** What joining a bay that touches no aisle is expected to cost: three stalls from each of two rows. */
const LINK_STALLS = 6;
const EPS = 0.01;

type V = readonly [number, number];
type Span = [number, number];
/** A line with its own coordinates: `t` along it, `s` to its left. */
interface Axis { o: V; u: V; n: V }
/** A rectangle on an axis. */
interface Box { axis: Axis; t0: number; t1: number; s0: number; s1: number; pts: V[]; x0: number; x1: number; y0: number; y1: number }

const local = (a: Axis, p: V): V => {
  const dx = p[0] - a.o[0], dy = p[1] - a.o[1];
  return [dx * a.u[0] + dy * a.u[1], dx * a.n[0] + dy * a.n[1]];
};
const world = (a: Axis, t: number, s: number): V => [a.o[0] + a.u[0] * t + a.n[0] * s, a.o[1] + a.u[1] * t + a.n[1] * s];
const makeBox = (axis: Axis, t0: number, t1: number, s0: number, s1: number): Box => {
  const [lo, hi] = s0 <= s1 ? [s0, s1] : [s1, s0];
  const pts = [world(axis, t0, lo), world(axis, t1, lo), world(axis, t1, hi), world(axis, t0, hi)];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { axis, t0, t1, s0: lo, s1: hi, pts, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Where a closed shape (or a two-point segment), given in an axis's coordinates, lies inside the band s0..s1. */
function spanInBand(pts: V[], s0: number, s1: number): Span | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    let k0 = 0, k1 = 1;
    const ds = b[1] - a[1];
    if (Math.abs(ds) < 1e-12) {
      if (a[1] < s0 || a[1] > s1) continue;
    } else {
      const ka = (s0 - a[1]) / ds, kb = (s1 - a[1]) / ds;
      k0 = Math.max(k0, Math.min(ka, kb));
      k1 = Math.min(k1, Math.max(ka, kb));
      if (k0 > k1) continue;
    }
    const ta = a[0] + (b[0] - a[0]) * k0, tb = a[0] + (b[0] - a[0]) * k1;
    lo = Math.min(lo, ta, tb);
    hi = Math.max(hi, ta, tb);
  }
  return lo <= hi ? [lo, hi] : null;
}

/** `runs` with every `blocked` span taken out. */
function minus(runs: Span[], blocked: Span[]): Span[] {
  if (!blocked.length) return runs;
  const sorted = [...blocked].sort((a, b) => a[0] - b[0]);
  const out: Span[] = [];
  for (const [a, b] of runs) {
    let at = a;
    for (const [x, y] of sorted) {
      if (y <= at) continue;
      if (x >= b) break;
      if (x > at) out.push([at, x]);
      at = Math.max(at, y);
      if (at >= b) break;
    }
    if (at < b) out.push([at, b]);
  }
  return out;
}
const clip = (runs: Span[], a: number, b: number): Span[] =>
  runs.flatMap(([x, y]): Span[] => (Math.min(y, b) - Math.max(x, a) > EPS ? [[Math.max(x, a), Math.min(y, b)]] : []));
const stallsIn = (runs: Span[]) => runs.reduce((n, [a, b]) => n + Math.floor((b - a + 1e-6) / W), 0);

function inRing(ring: V[], [x, y]: V): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!, [bx, by] = ring[j]!;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}
const signedArea = (ring: V[]) => ring.reduce((sum, [x, y], i) => {
  const [u, v] = ring[(i + 1) % ring.length]!;
  return sum + x * v - y * u;
}, 0) / 2;

/** The corners of a ring that stay when a wall within `tolerance` of straight is treated as one wall. */
function corners(ring: V[], tolerance: number): number[] {
  const n = ring.length;
  if (n <= 3) return ring.map((_, i) => i);
  const cx = ring.reduce((s, p) => s + p[0], 0) / n, cy = ring.reduce((s, p) => s + p[1], 0) / n;
  let first = 0, second = 0, far = -1;
  ring.forEach((p, i) => { const d = dist(p, [cx, cy]); if (d > far) { far = d; first = i; } });
  far = -1;
  ring.forEach((p, i) => { const d = dist(p, ring[first]!); if (d > far) { far = d; second = i; } });
  const keep = new Set([first, second]);
  const split = (from: number, to: number) => {
    const a = ring[from]!, b = ring[to]!;
    const len = dist(a, b) || 1;
    let worst = -1, off = tolerance;
    for (let i = (from + 1) % n; i !== to; i = (i + 1) % n) {
      const p = ring[i]!;
      const d = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len;
      if (d > off) { off = d; worst = i; }
    }
    if (worst < 0) return;
    keep.add(worst);
    split(from, worst);
    split(worst, to);
  };
  split(first, second);
  split(second, first);
  return [...keep].sort((a, b) => a - b);
}

const overlap = (a: Box, b: Box) => {
  if (a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0) return false;
  const hit = spanInBand(b.pts.map(p => local(a.axis, p)), a.s0 + EPS, a.s1 - EPS);
  return !!hit && hit[1] > a.t0 + EPS && hit[0] < a.t1 - EPS;
};
const center = (b: Box): V => world(b.axis, (b.t0 + b.t1) / 2, (b.s0 + b.s1) / 2);

interface AisleRec { box: Box; kind: NonNullable<ParkingAisle['kind']>; from: V; to: V; group: number }
interface StallRec { box: Box; aisle: AisleRec }
interface Pick { line: Line; s: number; e: number; net: number; worth: number }
interface Line { axis: Axis; rank: number; wall: number; range: Span; corridor?: Span[]; rows?: [Span[], Span[]]; pick?: Pick | null }
interface RampPlan { bay: Box; lower: Box; upper: Box; host: AisleRec; lowerAisle: AisleRec; upperAisle: AisleRec; run: number }
/** The layout of a plate before any one level's ramp landing or entry lane is taken out of it. */
interface PlatePlan {
  aisles: AisleRec[];
  stalls: StallRec[];
  entries: Array<{ aisle: AisleRec; host: AisleRec }>;
  ramp: RampPlan | null;
  cores: Array<{ box: Box; label: string }>;
  /** Stalls clear of every reserved shape: what the plans are compared on. */
  held: number;
}
const ROW: Array<[number, number]> = [[HALF, HALF + D], [-HALF - D, -HALF]];

function planPlate(rings: V[][], blocks: V[][], entryPoints: V[], riseFt: number | null, coreList: Array<{ label: string; size: readonly [number, number] }>): PlatePlan | null {
  const outer = rings[0]!;
  const holes = rings.slice(1);
  const segments: Array<[V, V]> = [...rings, ...blocks].flatMap(r => r.map((p, i): [V, V] => [p, r[(i + 1) % r.length]!]));
  const inPlate = (p: V) => inRing(outer, p) && !holes.some(h => inRing(h, p)) && !blocks.some(b => inRing(b, p));

  /** The parts of a band along an axis that are on the plate and clear of the shapes reserved by the caller. */
  const clearRuns = (axis: Axis, s0: number, s1: number, t0: number, t1: number): Span[] => {
    const blocked: Span[] = [];
    for (const [a, b] of segments) {
      const hit = spanInBand([local(axis, a), local(axis, b)], s0 + EPS, s1 - EPS);
      if (hit && hit[1] > t0 && hit[0] < t1) blocked.push(hit);
    }
    return minus([[t0, t1]], blocked).filter(([a, b]) => b - a > EPS && inPlate(world(axis, (a + b) / 2, (s0 + s1) / 2)));
  };
  const boxClear = (b: Box) => {
    const runs = clearRuns(b.axis, b.s0, b.s1, b.t0, b.t1);
    return runs.length === 1 && runs[0]![0] <= b.t0 + 1e-6 && runs[0]![1] >= b.t1 - 1e-6;
  };

  // ── Aisle lines: every long wall, inside and out, offers lines parallel to itself ──
  const lines: Line[] = [];
  const seen = new Map<string, number>();
  rings.forEach((ring, r) => {
    const ccw = signedArea(ring) > 0;
    const inward = r === 0 ? ccw : !ccw;
    const kept = corners(ring, WALL_TOLERANCE_FT);
    kept.forEach((ia, k) => {
      const ib = kept[(k + 1) % kept.length]!;
      const a = ring[ia]!, b = ring[ib]!;
      const len = dist(a, b);
      if (len < MIN_WALL_FT) return;
      const u: V = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const n: V = inward ? [-u[1], u[0]] : [u[1], -u[0]];
      // The wall's deepest point sets where its first row starts, so a kink in the wall does not cut the row.
      let bulge = 0;
      for (let i = (ia + 1) % ring.length; i !== ib; i = (i + 1) % ring.length) {
        const p = ring[i]!;
        bulge = Math.max(bulge, (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]);
      }
      const depth = Math.max(...outer.map(p => (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]));
      // A double-loaded bay has its aisle 30 ft off the wall, a single-loaded one 12 ft; then every 60 ft across.
      for (let k60 = 0; k60 * 60 + HALF <= depth; k60++) {
        for (const [i, off] of [D + HALF, HALF].entries()) {
          const reach = bulge + WALL_CLEAR_FT + off + k60 * 60;
          const o: V = [a[0] + n[0] * reach, a[1] + n[1] * reach];
          const flip = u[0] < -1e-9 || (Math.abs(u[0]) <= 1e-9 && u[1] < 0);
          const axis: Axis = flip ? { o, u: [-u[0], -u[1]], n: [-n[0], -n[1]] } : { o, u, n };
          const left: V = [-axis.u[1], axis.u[0]];
          const key = `${Math.round(Math.atan2(axis.u[1], axis.u[0]) * 360 / Math.PI)}|${Math.round(o[0] * left[0] + o[1] * left[1])}`;
          const rank = k60 * 2 + i;
          const at = seen.get(key);
          if (at != null) {
            const same = lines[at]!;
            same.rank = Math.min(same.rank, rank);
            same.wall = Math.max(same.wall, len);
            continue;
          }
          const ts = outer.map(p => local(axis, p)[0]);
          const line: Line = { axis, rank, wall: len, range: [Math.min(...ts) - 1, Math.max(...ts) + 1] };
          line.corridor = clearRuns(axis, -HALF, HALF, line.range[0], line.range[1]).filter(([x, y]) => y - x >= MIN_AISLE_FT);
          if (!line.corridor.length) continue;
          seen.set(key, lines.length);
          lines.push(line);
        }
      }
    });
  });
  // Between equal bays the one against the longer wall goes first: the long outside walls carry the full rows.
  lines.sort((a, b) => a.rank - b.rank || b.wall - a.wall);
  const rowsOf = (l: Line) => l.rows ??= [clearRuns(l.axis, HALF, HALF + D, l.range[0], l.range[1]), clearRuns(l.axis, -HALF - D, -HALF, l.range[0], l.range[1])];

  let aisles: AisleRec[] = [];
  let stalls: StallRec[] = [];
  /** The entry lane, the ramp bay with its landings, and the cores: no later bay or stall may stand on them. */
  let fixed: Box[] = [];
  let groups = 0;
  /** A line's best bay is kept until something is drawn within reach of it. */
  const touch = (b: Box | null) => {
    for (const line of lines) {
      if (!b) { delete line.pick; continue; }
      const ss = b.pts.map(p => local(line.axis, p)[1]);
      if (Math.min(...ss) < HALF + D && Math.max(...ss) > -HALF - D) delete line.pick;
    }
  };

  /** What is already drawn in the way of a stretch of an aisle line. */
  function survey(line: Line, a: number, b: number) {
    const { axis } = line;
    const crossings: Array<{ span: Span; mid: Span; aisle: AisleRec; along: boolean }> = [];
    const barred: Span[] = [];
    const rowBlocks: Array<Array<{ span: Span; stall: StallRec | null }>> = [[], []];
    const block = (pts: V[], stall: StallRec | null) => ROW.forEach(([s0, s1], side) => {
      const row = spanInBand(pts, s0 + EPS, s1 - EPS);
      if (row && row[1] > a && row[0] < b) rowBlocks[side]!.push({ span: row, stall });
    });
    for (const aisle of aisles) {
      const pts = aisle.box.pts.map(p => local(axis, p));
      const hit = spanInBand(pts, -HALF + EPS, HALF - EPS);
      if (hit && hit[1] > a + EPS && hit[0] < b - EPS) {
        // Where the aisle meets this line's centerline: two aisles a degree off square still meet edge to edge.
        crossings.push({ span: hit, mid: spanInBand(pts, -EPS, EPS) ?? hit, aisle, along: Math.abs(axis.u[0] * aisle.box.axis.u[0] + axis.u[1] * aisle.box.axis.u[1]) > 0.9 });
      }
      block(pts, null);
    }
    for (const box of fixed) {
      const pts = box.pts.map(p => local(axis, p));
      const hit = spanInBand(pts, -HALF + EPS, HALF - EPS);
      if (hit && hit[1] > a + EPS && hit[0] < b - EPS) barred.push(hit);
      block(pts, null);
    }
    const inLane: Array<{ span: Span; stall: StallRec }> = [];
    for (const stall of stalls) {
      const pts = stall.box.pts.map(p => local(axis, p));
      if (pts.every(p => p[1] > HALF + D) || pts.every(p => p[1] < -HALF - D) || pts.every(p => p[0] < a) || pts.every(p => p[0] > b)) continue;
      const hit = spanInBand(pts, -HALF + EPS, HALF - EPS);
      if (hit && hit[1] > a + EPS && hit[0] < b - EPS) inLane.push({ span: hit, stall });
      block(pts, stall);
    }
    for (const c of crossings) if (c.along) barred.push(c.span);
    return { crossings, barred, rowBlocks, inLane };
  }
  type Survey = ReturnType<typeof survey>;
  /** Stalls an aisle from `s` to `e` would add, less the stalls it would drive through. */
  function tally(line: Line, found: Survey, s: number, e: number) {
    const removed = new Set(found.inLane.filter(x => x.span[1] > s + JOINT_FT && x.span[0] < e - JOINT_FT).map(x => x.stall));
    const rows = rowsOf(line).map((row, side) => minus(clip(row, s, e),
      found.rowBlocks[side]!.filter(x => !x.stall || !removed.has(x.stall)).map(x => x.span)));
    return { removed, rows, net: stallsIn(rows[0]!) + stallsIn(rows[1]!) - removed.size };
  }
  function draw(line: Line, s: number, e: number, kind: AisleRec['kind'], group: number): AisleRec {
    const { removed, rows } = tally(line, survey(line, s, e), s, e);
    stalls = stalls.filter(x => !removed.has(x));
    const aisle: AisleRec = { box: makeBox(line.axis, s, e, -HALF, HALF), kind, from: world(line.axis, s, 0), to: world(line.axis, e, 0), group };
    aisles.push(aisle);
    rows.forEach((runs, side) => {
      for (const [a, b] of runs) {
        const n = Math.floor((b - a + 1e-6) / W);
        const lead = (b - a - n * W) / 2;
        for (let i = 0; i < n; i++) stalls.push({ box: makeBox(line.axis, a + lead + i * W, a + lead + (i + 1) * W, ROW[side]![0], ROW[side]![1]), aisle });
      }
    });
    touch(makeBox(line.axis, s, e, -HALF - D, HALF + D));
    return aisle;
  }
  /** A car can pass from one aisle to the other: the centerline of one runs into the other. */
  const joined = (a: AisleRec, b: AisleRec) => {
    const into = (x: AisleRec, y: AisleRec) => {
      const hit = spanInBand([local(y.box.axis, x.from), local(y.box.axis, x.to)], y.box.s0 - 0.5, y.box.s1 + 0.5);
      return !!hit && hit[1] >= y.box.t0 - 0.5 && hit[0] <= y.box.t1 + 0.5;
    };
    return into(a, b) || into(b, a);
  };

  /** Each line's best bay still to draw, the best first. */
  function candidates(): Pick[] {
    const found: Pick[] = [];
    for (const line of lines) {
      if (line.pick === undefined) {
        let best: Pick | null = null;
        for (const [ts, te] of line.corridor!) {
          const got = survey(line, ts, te);
          for (const [a, b] of minus([[ts, te]], got.barred).filter(([x, y]) => y - x >= MIN_AISLE_FT)) {
            // A bay that crosses an aisle may stop at it instead of driving on through a row.
            const across = got.crossings.filter(c => !c.along && c.span[0] >= a - EPS && c.span[1] <= b + EPS);
            const beside = got.crossings.filter(c => c.along);
            const starts = [a, ...across.map(c => c.mid[0]).filter(t => t > a + EPS)];
            const ends = [b, ...across.map(c => c.mid[1]).filter(t => t < b - EPS)];
            for (const s of starts) for (const e of ends) {
              if (e - s < MIN_AISLE_FT) continue;
              const { net } = tally(line, got, s, e);
              const meets = across.some(c => c.mid[1] > s - EPS && c.mid[0] < e + EPS)
                || beside.some(c => Math.abs(c.span[1] - s) < 0.5 || Math.abs(c.span[0] - e) < 0.5);
              const worth = net - (meets ? 0 : LINK_STALLS);
              if (!best || worth > best.worth || (worth === best.worth && e - s < best.e - best.s - EPS)) best = { line, s, e, net, worth };
            }
          }
        }
        line.pick = best;
      }
      if (line.pick && line.pick.net >= MIN_BAY_STALLS) found.push(line.pick);
    }
    // `lines` is in order of preference; a stable sort keeps that order between equal bays.
    return found.sort((a, b) => b.worth - a.worth);
  }
  const grow = (least: number) => {
    for (let guard = 0; guard < 120; guard++) {
      const next = candidates()[0];
      if (!next || next.net < least) break;
      draw(next.line, next.s, next.e, 'bay', groups++);
    }
  };
  const regroup = () => {
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < aisles.length; i++) for (let j = i + 1; j < aisles.length; j++) {
        const a = aisles[i]!, b = aisles[j]!;
        if (a.group !== b.group && joined(a, b)) {
          const from = b.group;
          for (const x of aisles) if (x.group === from) x.group = a.group;
          changed = true;
        }
      }
    }
  };
  /** Join the arms into one run of aisles, each link the one that costs the fewest stalls. */
  const connect = () => {
    const held = (group: number) => stalls.filter(s => s.aisle.group === group).length;
    regroup();
    for (let guard = 0; guard < 120; guard++) {
      const ids = [...new Set(aisles.map(a => a.group))].sort((a, b) => held(b) - held(a));
      if (ids.length < 2) break;
      const main = ids[0]!, other = ids[1]!;
      let link: Pick | null = null;
      for (const line of lines) {
        for (const [ts, te] of line.corridor!) {
          const got = survey(line, ts, te);
          const mine = got.crossings.filter(c => c.aisle.group === main), theirs = got.crossings.filter(c => c.aisle.group === other);
          for (const m of mine) for (const c of theirs) {
            const [near, far] = m.span[0] <= c.span[0] ? [m, c] : [c, m];
            const s = near.along ? near.span[1] : near.mid[0], e = far.along ? far.span[0] : far.mid[1];
            if (e - s < 1 || s < ts - EPS || e > te + EPS) continue;
            if (got.barred.some(x => x[1] > s + EPS && x[0] < e - EPS)) continue;
            const trial: AisleRec = { box: makeBox(line.axis, s, e, -HALF, HALF), kind: 'link', from: world(line.axis, s, 0), to: world(line.axis, e, 0), group: -1 };
            if (!joined(trial, near.aisle) || !joined(trial, far.aisle)) continue;
            const { net } = tally(line, got, s, e);
            if (!link || net > link.net || (net === link.net && e - s < link.e - link.s - EPS)) link = { line, s, e, net, worth: net };
          }
        }
      }
      if (link && link.net + held(other) > 0) {
        draw(link.line, link.s, link.e, 'link', main);
      } else {
        // An arm no aisle can reach is not parking.
        stalls = stalls.filter(s => s.aisle.group !== other);
        aisles = aisles.filter(a => a.group !== other);
        touch(null);
      }
      regroup();
    }
  };
  const under = (boxes: Box[]) => stalls.filter(s => boxes.some(b => overlap(b, s.box)));
  const centroid: V = [outer.reduce((s, p) => s + p[0], 0) / outer.length, outer.reduce((s, p) => s + p[1], 0) / outer.length];

  /** The lane from each portal straight to the nearest aisle. */
  function planEntries(): PlatePlan['entries'] {
    const lanes: PlatePlan['entries'] = [];
    for (const portal of entryPoints) {
      let lane: { aisle: AisleRec; host: AisleRec; length: number } | null = null;
      for (const host of aisles) {
        const [t] = local(host.box.axis, portal);
        const inset = Math.min(HALF, (host.box.t1 - host.box.t0) / 2);
        const meet = world(host.box.axis, Math.max(host.box.t0 + inset, Math.min(host.box.t1 - inset, t)), 0);
        const length = dist(portal, meet);
        if (length < 1 || length > ENTRY_MAX_FT || (lane && lane.length <= length)) continue;
        const u: V = [(meet[0] - portal[0]) / length, (meet[1] - portal[1]) / length];
        const axis: Axis = { o: portal, u, n: [-u[1], u[0]] };
        const reach = spanInBand(host.box.pts.map(p => local(axis, p)), -HALF + EPS, HALF - EPS);
        if (!reach) continue;
        const run = clearRuns(axis, -HALF, HALF, 0, length).find(([a, b]) => a <= ENTRY_REACH_FT && b >= Math.min(length, reach[0]) - 0.5);
        if (!run) continue;
        lane = { aisle: { box: makeBox(axis, run[0], length, -HALF, HALF), kind: 'entry', from: portal, to: meet, group: host.group }, host, length };
      }
      if (lane) lanes.push({ aisle: lane.aisle, host: lane.host });
    }
    return lanes;
  }

  /** The ramp bay: beside an aisle, with a landing at each end that opens onto that aisle. */
  function planRamp(rise: number, entries: PlatePlan['entries']): RampPlan | null {
    const run = rise / GARAGE_RAMP_GRADE;
    const pad = GARAGE_RAMP_LANDING_FT, width = GARAGE_RAMP_WIDTH_FT;
    const toward = entryPoints[0] ?? centroid;
    let ramp: RampPlan | null = null;
    let least = Infinity;
    for (const host of aisles) {
      const { axis, t0, t1 } = host.box;
      for (const side of [1, -1]) for (let near = HALF; near <= HALF + 2 * D; near += 6) {
        const far = near + width;
        for (let t = t0; t + 2 * pad + run <= t1 + 1e-6; t += 3) {
          const bay = makeBox(axis, t + pad, t + pad + run, side * near, side * far);
          const first = makeBox(axis, t, t + pad, side * HALF, side * far), last = makeBox(axis, t + pad + run, t + 2 * pad + run, side * HALF, side * far);
          const shapes = [bay, first, last];
          if (!shapes.every(boxClear)) continue;
          if (shapes.some(b => aisles.some(a => a !== host && overlap(b, a.box)) || entries.some(a => overlap(b, a.aisle.box)))) continue;
          const taken = under(shapes).length;
          for (const [lower, upper] of [[first, last], [last, first]] as const) {
            const cost = taken * 1000 + dist(world(axis, (upper.t0 + upper.t1) / 2, side * (near + width / 2)), toward);
            if (cost >= least) continue;
            least = cost;
            const lane = (b: Box): AisleRec => {
              const at = (b.t0 + b.t1) / 2;
              const o = world(axis, at, 0);
              const across: Axis = { o, u: [axis.n[0] * side, axis.n[1] * side], n: [-axis.n[1] * side, axis.n[0] * side] };
              return { box: makeBox(across, 0, far, -pad / 2, pad / 2), kind: 'landing', from: o, to: world(axis, at, side * (near + width / 2)), group: host.group };
            };
            ramp = { bay, lower, upper, host, lowerAisle: lane(lower), upperAisle: lane(upper), run };
          }
        }
      }
    }
    return ramp;
  }

  /** Stair and elevator cores: where they take the fewest stalls, the stairs far apart. */
  function planCores(): PlatePlan['cores'] {
    const cores: PlatePlan['cores'] = [];
    for (const { label, size: [wide, deep] } of coreList) {
      let pick: { box: Box; cost: number } | null = null;
      const stairs = cores.filter(c => c.label === 'Stair');
      const taken = [...aisles.map(a => a.box), ...fixed, ...cores.map(c => c.box)];
      for (const host of aisles) {
        const { axis, t0, t1 } = host.box;
        for (const side of [1, -1]) for (const near of [HALF, HALF + D]) for (let t = t0; t + wide <= t1 + 1e-6; t += 3) {
          const box = makeBox(axis, t, t + wide, side * near, side * (near + deep));
          const mid = center(box);
          const apart = label === 'Stair' ? (stairs.length ? Math.min(...stairs.map(s => dist(mid, center(s.box)))) : dist(mid, centroid)) : -dist(mid, centroid);
          if (pick && -apart >= pick.cost) continue;
          if (taken.some(b => overlap(box, b)) || !boxClear(box)) continue;
          const cost = under([box]).length * 60 - apart;
          if (!pick || cost < pick.cost) pick = { box, cost };
        }
      }
      if (pick) cores.push({ box: pick.box, label });
    }
    return cores;
  }

  /**
   * One plan from a given first bay: the main bays greatest first, joined; then the entry lane, the ramp and the
   * cores reserved; then whatever strips are left filled with short bays off the aisles.
   */
  function solve(first: Pick): PlatePlan {
    aisles = [];
    stalls = [];
    fixed = [];
    groups = 0;
    touch(null);
    draw(first.line, first.s, first.e, 'bay', groups++);
    grow(MAIN_BAY_STALLS);
    connect();
    const entries = planEntries();
    fixed.push(...entries.map(e => e.aisle.box));
    const ramp = riseFt != null && riseFt > 0 ? planRamp(riseFt, entries) : null;
    if (ramp) fixed.push(ramp.bay, ramp.lower, ramp.upper);
    const cores = planCores();
    fixed.push(...cores.map(c => c.box));
    touch(null);
    grow(MIN_BAY_STALLS);
    connect();
    return { aisles, stalls, entries, ramp, cores, held: stalls.length - under(fixed).length };
  }
  // The greatest bay is not always the right one to draw first: where two arms meet, the arm that takes the corner
  // decides how many stalls the other keeps. Try the leading first bays and keep the plan that holds the most.
  const openers = candidates();
  let plan: PlatePlan | null = null;
  for (const first of openers.filter(c => c.net * 2 >= openers[0]!.net).slice(0, OPENERS)) {
    const tried = solve(first);
    const better = !plan || (!!tried.ramp !== !!plan.ramp ? !!tried.ramp : tried.held > plan.held);
    if (better) plan = tried;
  }
  return plan;
}

const plans = new WeakMap<Polygon, Map<string, { plan: PlatePlan | null }>>();

/**
 * Lay out one garage level. `want` caps the stalls drawn (the plan never shows more than the count it reports);
 * `capacity` on the result is what the level holds.
 */
export function connectedGarageLayout(slab: Polygon, want: number, levelId: string, zFt: number, exclusions: Polygon[] = [], options: GarageLayoutOptions = {}): ConnectedGarageLayout {
  const first = slab.coordinates[0]?.[0];
  if (!first || !Number.isFinite(first[0]) || !Number.isFinite(first[1]) || want < 1) return empty();
  const frame = createGroundFrame(first[0]!, first[1]!);
  const open = (ring: number[][]): V[] => {
    const pts = ring.map(p => frame.toFeet(p) as V);
    const a = pts[0], b = pts[pts.length - 1];
    return a && b && pts.length > 1 && dist(a, b) < 1e-6 ? pts.slice(0, -1) : pts;
  };
  const rings = slab.coordinates.map(open);
  if (rings.some(r => r.length < 3 || r.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1])))) return empty();
  const blocks = exclusions.map(p => open(p.coordinates[0] ?? [])).filter(r => r.length >= 3);
  const entryPoints = (options.entries ?? []).filter(p => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1])).map(p => frame.toFeet(p) as V);
  const riseFt = options.ramp && options.ramp.riseFt > 0 ? options.ramp.riseFt : null;
  const coreList = options.cores === false ? [] : [
    ...Array.from({ length: options.cores?.stairs ?? 2 }, () => ({ label: 'Stair', size: STAIR_FT })),
    ...Array.from({ length: options.cores?.elevators ?? 1 }, () => ({ label: 'Elevators', size: ELEVATOR_FT })),
  ];
  // The levels of a garage share one plate, so they share one plan: the ramp and the cores stack.
  const key = JSON.stringify([blocks, entryPoints, riseFt, coreList.map(c => c.label)]);
  const kept = plans.get(slab) ?? new Map<string, { plan: PlatePlan | null }>();
  plans.set(slab, kept);
  const plan = (kept.get(key) ?? kept.set(key, { plan: planPlate(rings, blocks, entryPoints, riseFt, coreList) }).get(key)!).plan;
  if (!plan) return empty();

  // ── This level: take out what the cores, the ramp and the entry lane stand on ──
  const { ramp } = plan;
  const hasLower = !!ramp && !!options.ramp?.lower, hasUpper = !!ramp && !!options.ramp?.upper;
  const rampBoxes = ramp && (hasLower || hasUpper) ? [ramp.bay, ...(hasLower ? [ramp.lower] : []), ...(hasUpper ? [ramp.upper] : [])] : [];
  const entries = options.streetLevel ? plan.entries : [];
  let stalls = plan.stalls;
  const take = (boxes: Box[]) => {
    const before = stalls.length;
    stalls = stalls.filter(s => !boxes.some(b => overlap(b, s.box)));
    return before - stalls.length;
  };
  const lost = { cores: take(plan.cores.map(c => c.box)), ramp: take(rampBoxes), entries: take(entries.map(e => e.aisle.box)) };
  const capacity = stalls.length;
  const drawn = stalls.slice(0, Math.max(0, Math.floor(want)));

  const extra: PlatePlan['entries'] = [
    ...entries,
    ...(ramp && hasLower ? [{ aisle: ramp.lowerAisle, host: ramp.host }] : []),
    ...(ramp && hasUpper ? [{ aisle: ramp.upperAisle, host: ramp.host }] : []),
  ];
  // An aisle is drawn when it serves a drawn stall, or lies between ones that do, the ramp or the entry.
  const needed = new Set<AisleRec>([...drawn.map(s => s.aisle), ...extra.map(x => x.host)]);
  const joined = (a: AisleRec, b: AisleRec) => {
    const into = (x: AisleRec, y: AisleRec) => {
      const hit = spanInBand([local(y.box.axis, x.from), local(y.box.axis, x.to)], y.box.s0 - 0.5, y.box.s1 + 0.5);
      return !!hit && hit[1] >= y.box.t0 - 0.5 && hit[0] <= y.box.t1 + 0.5;
    };
    return into(a, b) || into(b, a);
  };
  let live = [...plan.aisles];
  const pairs: Array<[AisleRec, AisleRec]> = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) if (joined(live[i]!, live[j]!)) pairs.push([live[i]!, live[j]!]);
  for (let pruned = true; pruned;) {
    pruned = false;
    for (const a of live) {
      if (needed.has(a)) continue;
      const ties = pairs.filter(([x, y]) => (x === a && live.includes(y)) || (y === a && live.includes(x))).length;
      if (ties <= 1) { live = live.filter(x => x !== a); pruned = true; }
    }
  }

  const point = (p: V): ParkingPoint => { const [x, y] = frame.fromFeet(p); return { x, y, zFt }; };
  const polygon = (b: Box): Polygon => ({ type: 'Polygon', coordinates: [[...b.pts, b.pts[0]!].map(p => frame.fromFeet(p) as number[])] });
  const names = new Map<AisleRec, string>();
  live.forEach((a, i) => names.set(a, `${levelId}-aisle-${i}`));
  entries.forEach((e, i) => names.set(e.aisle, `${levelId}-entry-${i}`));
  if (ramp && hasLower) names.set(ramp.lowerAisle, `${levelId}-landing-lower`);
  if (ramp && hasUpper) names.set(ramp.upperAisle, `${levelId}-landing-upper`);

  const layout: ConnectedGarageLayout = { stalls: [], aisles: [], edges: [], capacity, lost, ramp: null, reserved: [] };
  for (const a of [...live, ...extra.map(x => x.aisle)]) {
    layout.aisles.push({ id: names.get(a)!, levelId, centerlineFt: [point(a.from), point(a.to)], widthFt: A, kind: a.kind });
  }
  for (const [a, b] of pairs) if (live.includes(a) && live.includes(b)) layout.edges.push([names.get(a)!, names.get(b)!]);
  for (const { aisle, host } of extra) layout.edges.push([names.get(aisle)!, names.get(host)!]);
  const counts = new Map<AisleRec, number>();
  for (const s of drawn) {
    const n = counts.get(s.aisle) ?? 0;
    counts.set(s.aisle, n + 1);
    const aisleId = names.get(s.aisle)!;
    const id = `${aisleId}-stall-${n}`;
    layout.stalls.push({ id, class: 'standard', levelId, centroidFt: point(center(s.box)), reachable: null, footprint: polygon(s.box).coordinates[0]! });
    layout.edges.push([aisleId, id]);
  }
  if (ramp) {
    const climbs = ramp.lower.t0 < ramp.upper.t0;
    const s = (ramp.bay.s0 + ramp.bay.s1) / 2;
    const foot = world(ramp.bay.axis, climbs ? ramp.bay.t0 : ramp.bay.t1, s), head = world(ramp.bay.axis, climbs ? ramp.bay.t1 : ramp.bay.t0, s);
    const landing = (b: Box): V => world(b.axis, (b.t0 + b.t1) / 2, s);
    layout.ramp = {
      centerline: [landing(ramp.lower), foot, head, landing(ramp.upper)].map(p => frame.fromFeet(p) as number[]),
      footprint: polygon(ramp.bay),
      landings: { lower: polygon(ramp.lower), upper: polygon(ramp.upper) },
      widthFt: GARAGE_RAMP_WIDTH_FT,
      runFt: ramp.run,
      gradePct: Math.round(GARAGE_RAMP_GRADE * 1000) / 10,
      lowerAisleId: hasLower ? names.get(ramp.lowerAisle)! : null,
      upperAisleId: hasUpper ? names.get(ramp.upperAisle)! : null,
    };
    if (rampBoxes.length) layout.reserved!.push({ kind: 'ramp', label: 'Ramp', polygon: polygon(ramp.bay) });
  }
  for (const c of plan.cores) layout.reserved!.push({ kind: 'core', label: c.label, polygon: polygon(c.box) });
  return layout;
}
