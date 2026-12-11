/**
 * Court walks for townhome rows that face a green or a mews (GRD-6 / TH-1 / 3D-4).
 * One walk runs along the door fronts of each row and ties at its ends to the nearest
 * drive, alley or frontage sidewalk. The grading plan and the stoop targets both read
 * these walks; they are not illustration-only.
 */
import { frontOf, inRing, on, wallsOf, type V2, type Wall } from './kit';

/** Id prefix shared with SiteWorkspace when the sheet picks court walks out of massing walks. */
export const COURT_WALK_ID_PREFIX = 'court-walk-';
/** Width of a townhome court walk, metres (about 4 ft). */
export const TOWN_COURT_WALK_M = 1.22;
/** How far out from the door wall the court walk's centreline stands, metres. */
export const TOWN_COURT_STANDOFF_M = 3.95;
/** Farthest an end of a court walk reaches toward hard pavement, metres. */
export const TOWN_COURT_TIE_M = 30;

export type TownCourtWalk = {
  id: string;
  path: number[][];
  widthM: number;
  strip: boolean;
};

export type TownCourtWalkInput = {
  id: string;
  ring: number[][];
};

/**
 * Lay one court walk along each row of townhome door fronts that does not already
 * face hard pavement within a few metres, and densify the walks into stoop targets.
 */
export function buildTownCourtWalks(
  homes: readonly TownCourtWalkInput[],
  hard: readonly V2[],
  blockers: readonly number[][][] = homes.map(h => h.ring),
): { walks: TownCourtWalk[]; targets: V2[] } {
  if (homes.length < 1) return { walks: [], targets: [] };
  const rows = clusterRows(homes);
  const walks: TownCourtWalk[] = [];
  const targets: V2[] = [];
  rows.forEach((row, ri) => {
    const rowIds = new Set(row.map(h => h.id));
    // A tie may run past the end of the row; it must not be blocked by the row's own footprints.
    const others = blockers.filter((_, i) => !homes[i] || !rowIds.has(homes[i]!.id));
    const doors = row.flatMap(h => {
      const door = doorWall(h.ring, hard);
      return door ? [{ id: h.id, door, at: on(door, door.len / 2, TOWN_COURT_STANDOFF_M) }] : [];
    });
    if (doors.length < 1) return;
    // A row that already reaches hard pavement ahead of every door does not need a court walk.
    const needs = doors.some(d => nearestHardAhead(d.door, d.door.len / 2, hard, others) == null);
    if (!needs) return;
    const path = courtPath(doors.map(d => d.at), hard, others, doors[0]!.door.t);
    if (path.length < 2) return;
    const id = `${COURT_WALK_ID_PREFIX}row-${ri}`;
    walks.push({ id, path: path.map(p => [p[0], p[1]]), widthM: TOWN_COURT_WALK_M, strip: false });
    targets.push(...densifyPath(path, 0.6));
  });
  return { walks, targets };
}

/** Outline rings for a walk centerline, for the 2D sheet (TH-1 step 6). */
export function walkPathRings(path: readonly V2[], widthM: number): V2[][] {
  if (path.length < 2 || widthM < 0.2) return [];
  const hw = widthM / 2;
  const left: V2[] = [], right: V2[] = [];
  for (let i = 0; i < path.length; i++) {
    const prev = path[Math.max(0, i - 1)]!, next = path[Math.min(path.length - 1, i + 1)]!;
    const dx = next[0] - prev[0], dy = next[1] - prev[1], len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * hw, ny = (dx / len) * hw;
    const p = path[i]!;
    left.push([p[0] + nx, p[1] + ny]);
    right.push([p[0] - nx, p[1] - ny]);
  }
  const ring = [...left, ...right.reverse()];
  if (ring.length) ring.push(ring[0]!);
  return [ring];
}

/** Densify a polyline so stoops can aim at points along it. */
export function densifyPath(path: readonly V2[], step = 0.6): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!, b = path[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (path.length) out.push(path[path.length - 1]!);
  return out;
}

/**
 * How far straight out from a wall point the pavement is, ignoring points whose
 * ray crosses another building (GRD-6: refuse a stoop path through a neighbour).
 */
export function clearReachOf(
  w: Wall,
  pavement: readonly V2[],
  s: number,
  blockers: readonly number[][][],
  except: [number, number] | null = null,
): number | null {
  let best = Infinity;
  const start = on(w, s, 0.35);
  for (const p of pavement) {
    const vx = p[0] - w.a[0], vy = p[1] - w.a[1];
    const ps = vx * w.t[0] + vy * w.t[1], d = vx * w.n[0] + vy * w.n[1];
    if (d < 0.6 || Math.abs(ps - s) > 4.5) continue;
    if (except && ps > except[0] - 0.4 && ps < except[1] + 0.4) continue;
    if (!rayClear(start, p, blockers)) continue;
    if (d < best) best = d;
  }
  return best < 40 ? best : null;
}

/** True when the open segment from a to b stays outside every blocker ring. */
export function rayClear(a: V2, b: V2, blockers: readonly number[][][]): boolean {
  if (!blockers.length) return true;
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  if (len < 0.2) return true;
  const n = Math.max(2, Math.ceil(len / 0.35));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = a[0] + dx * t, y = a[1] + dy * t;
    if (blockers.some(r => r.length >= 3 && inRing(x, y, r))) return false;
  }
  return true;
}

function doorWall(ring: number[][], hard: readonly V2[]): Wall | null {
  const walls = wallsOf([ring]);
  if (walls.length !== 4) return null;
  const shortest = Math.min(...walls.map(w => w.len));
  const cand = walls.filter(w => w.len <= shortest + 0.6);
  if (!cand.length) return null;
  const near = frontOf(cand, hard as V2[]);
  const garage = cand[near.index] ?? cand[0]!;
  const gi = walls.indexOf(garage);
  return walls[(gi + 2) % walls.length] ?? null;
}

function nearestHardAhead(w: Wall, s: number, hard: readonly V2[], blockers: readonly number[][][]): number | null {
  return clearReachOf(w, hard, s, blockers);
}

/** Group homes that share a party wall into rows, left-to-right along the door wall. */
function clusterRows(homes: readonly TownCourtWalkInput[]): TownCourtWalkInput[][] {
  const unused = new Set(homes.map((_, i) => i));
  const rows: TownCourtWalkInput[][] = [];
  const touch = (a: number[][], b: number[][]) => {
    for (const p of a) {
      if (p.length < 2) continue;
      const x = p[0] ?? 0, y = p[1] ?? 0;
      // a point just outside a sits inside b when the two share a wall
      for (const [dx, dy] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]] as const) {
        if (inRing(x + dx, y + dy, b) && !inRing(x, y, b)) return true;
      }
    }
    return false;
  };
  while (unused.size) {
    const seed = unused.values().next().value as number;
    unused.delete(seed);
    const row = [homes[seed]!];
    let grew = true;
    while (grew) {
      grew = false;
      for (const i of [...unused]) {
        const h = homes[i]!;
        if (row.some(r => touch(r.ring, h.ring) || touch(h.ring, r.ring))) {
          row.push(h);
          unused.delete(i);
          grew = true;
        }
      }
    }
    rows.push(row);
  }
  return rows;
}

/** Sort door points along the row, then stretch each end out to the nearest hard pavement. */
function courtPath(doors: readonly V2[], hard: readonly V2[], blockers: readonly number[][][], doorAxis: V2): V2[] {
  const cx = doors.reduce((s, p) => s + p[0], 0) / doors.length;
  const cy = doors.reduce((s, p) => s + p[1], 0) / doors.length;
  let xx = 0, xy = 0, yy = 0;
  for (const p of doors) {
    const dx = p[0] - cx, dy = p[1] - cy;
    xx += dx * dx; xy += dx * dy; yy += dy * dy;
  }
  // One door: walk along the door wall. Several: along the row of door points.
  const span = Math.sqrt(Math.max(xx, yy));
  const axis: V2 = span < 0.5
    ? norm(doorAxis)
    : Math.abs(xx) >= Math.abs(yy)
      ? norm([1, xx === 0 ? 0 : xy / xx])
      : norm([yy === 0 ? 0 : xy / yy, 1]);
  const ordered = doors.length === 1
    ? [
        [doors[0]![0] - axis[0] * 2.5, doors[0]![1] - axis[1] * 2.5] as V2,
        doors[0]!,
        [doors[0]![0] + axis[0] * 2.5, doors[0]![1] + axis[1] * 2.5] as V2,
      ]
    : [...doors].sort((a, b) => (a[0] - cx) * axis[0] + (a[1] - cy) * axis[1] - ((b[0] - cx) * axis[0] + (b[1] - cy) * axis[1]));
  const start = ordered[0]!, end = ordered[ordered.length - 1]!;
  const before = extendEnd(start, [-axis[0], -axis[1]], hard, blockers);
  const after = extendEnd(end, axis, hard, blockers);
  const path: V2[] = [];
  if (before) path.push(before);
  path.push(...ordered);
  if (after) path.push(after);
  return path;
}

function extendEnd(from: V2, dir: V2, hard: readonly V2[], blockers: readonly number[][][]): V2 | null {
  let best: V2 | null = null, bestD = TOWN_COURT_TIE_M;
  for (const p of hard) {
    const vx = p[0] - from[0], vy = p[1] - from[1];
    const along = vx * dir[0] + vy * dir[1];
    if (along < 0.4 || along > bestD) continue;
    const across = Math.abs(vx * -dir[1] + vy * dir[0]);
    if (across > 6) continue;
    if (!rayClear(from, p, blockers)) continue;
    best = p;
    bestD = along;
  }
  return best;
}

function norm(v: V2): V2 {
  const L = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / L, v[1] / L];
}
