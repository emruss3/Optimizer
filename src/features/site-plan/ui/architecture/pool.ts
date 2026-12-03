import polygonClipping from 'polygon-clipping';
import { Frame, Kit, frontOf, mat, signedArea, wallsOf, type V2, type Wall } from './kit';

const DECK = mat(206, 193, 172, 'pool-deck');
const COPING = mat(231, 224, 205, 'concrete');
const TILE = mat(78, 134, 141, 'pool-tile');
const WATER = mat(78, 154, 164, 'pool-water');
const METAL = mat(97, 106, 112, 'metalwork');
const FABRIC = mat(226, 220, 200);
const LOUNGER_FRAME = mat(140, 104, 72, 'wood');
const SHADE = mat(215, 207, 187);
const FENCE = mat(46, 51, 48, 'metalwork');
const DECK_TOP = 0.15;

const closed = (ring: V2[]): V2[] => [...ring, ring[0]!];
const area = (rings: number[][][]) => Math.abs(signedArea(rings[0] ?? []))
  - rings.slice(1).reduce((sum, hole) => sum + Math.abs(signedArea(hole)), 0);
const bounds = (axis: V2, ring: number[][]): [number, number] => {
  const values = ring.map(p => (p[0] ?? 0) * axis[0] + (p[1] ?? 0) * axis[1]);
  return [Math.min(...values), Math.max(...values)];
};

/** A resort pool is illustration inside the reserved deck, not a new plan
 * element. Fit the entire amenity kit to the real polygon, courts included. */
export interface PoolFit {
  f: Frame;
  w: number;
  d: number;
  room: { end: number; near: number; far: number; seating: boolean };
}

const FULL = { end: 3.45, near: 3.45, far: 3.45, seating: true };
const COMPACT = { end: 1.35, near: 1.25, far: 2.65, seating: true };
const BASIC = { end: 1.1, near: 1.1, far: 1.1, seating: false };

/** Prefer a usable deck over a larger basin. These are concept layout targets, not code checks. */
export function fitPool(rings: number[][][]): PoolFit | null {
  const outer = rings[0] ?? [];
  const walls = wallsOf([outer]).sort((a, b) => b.len - a.len);
  if (!walls.length) return null;
  const directions = walls.filter((w, i) => walls.slice(0, i).every(v => Math.abs(v.t[0] * w.t[0] + v.t[1] * w.t[1]) < 0.995)).slice(0, 4);
  const profiles = [
    [16, 6.5, FULL], [16, 6.5, COMPACT], [12, 5, FULL], [12, 5, COMPACT],
    [9, 4.3, COMPACT], [7.5, 3.5, COMPACT],
    [16, 6.5, BASIC], [12, 5.5, BASIC], [8, 4, BASIC], [5.5, 3, BASIC],
  ] as const;
  for (const [w, d, room] of profiles) {
    const { end, near, far } = room;
    for (const { t } of directions) {
      const n: V2 = [t[1], -t[0]];
      const [s0, s1] = bounds(t, outer), [d0, d1] = bounds(n, outer);
      const sRoom = s1 - s0 - w - 2 * end, dRoom = d1 - d0 - d - near - far;
      if (sRoom < 0 || dRoom < 0) continue;
      for (const sy of [0.5, 0.25, 0.75, 0, 1]) for (const dx of [0.5, 0.25, 0.75, 0, 1]) {
        const s = s0 + w / 2 + end + sy * sRoom;
        const depth = d0 + d / 2 + near + dx * dRoom;
        const a: V2 = [t[0] * s + n[0] * depth, t[1] * s + n[1] * depth];
        const wall: Wall = { a, t, n: [-n[0], -n[1]], len: w };
        const f = new Frame(wall);
        const box = closed(f.ring(-w / 2 - end, w / 2 + end, -d / 2 - near, d / 2 + far));
        const expected = (w + 2 * end) * (d + near + far);
        try {
          const overlap = polygonClipping.intersection(rings as polygonClipping.Polygon, [box]);
          if (overlap.reduce((sum, poly) => sum + area(poly), 0) >= expected - 0.00001) return { f, w, d, room };
        } catch { return null; }
      }
    }
  }
  return null;
}

export function outdoorAmenity(k: Kit, rings: number[][][], pool: boolean, arrival: V2[], plannedFit?: PoolFit | null): void {
  const fit = pool ? (plannedFit === undefined ? fitPool(rings) : plannedFit) : null;
  if (!fit) {
    k.mass(rings, 0, DECK_TOP, DECK, 'base');
    return;
  }
  const { f, w, d, room } = fit;
  const water = closed(f.ring(-w / 2, w / 2, -d / 2, d / 2));
  const rim = closed(f.ring(-w / 2 - 0.28, w / 2 + 0.28, -d / 2 - 0.28, d / 2 + 0.28));
  // Separate coplanar rings with real openings. No opaque deck or coping over the water.
  k.mass([...rings, rim], 0, DECK_TOP, DECK, 'base');
  k.mass([rim, water], 0, DECK_TOP + 0.035, COPING, 'detail');
  k.prism(water, 0, 0.063, WATER, 'base');
  const basin = Object.values(f.faces(-w / 2, w / 2, -d / 2, d / 2));
  for (const side of basin) k.panel(side, 0, side.len, 0.06, DECK_TOP + 0.027, -0.004, TILE);
  // Corner entry treads at the shallow end.
  for (let i = 0; i < 3; i++) {
    k.prism(f.ring(-w / 2 + 0.04 + i * 0.30, -w / 2 + 0.34 + i * 0.30, -d / 2 + 0.04, -d / 2 + 1.25),
      0.064, 0.060 - i * 0.017, TILE);
  }
  const long = basin[0]!;
  // Tubular handrails at the entry, plus a compact row of loungers.
  for (const s of [0.45, 1.06]) {
    k.post(long, s, -0.26, 0.08, 0.71, 0.047, METAL);
    k.post(long, s, 0.43, DECK_TOP, 0.64, 0.047, METAL);
    k.box(long, s - 0.024, s + 0.024, -0.26, 0.43, 0.74, 0.047, METAL);
  }
  if (!room.seating) return;
  // The feet face the water, with the raised back toward the fence. Use a
  // shorter, more upright recliner on compact decks to keep the existing
  // 1.22 m band between coping and furniture clear.
  const foot = d / 2 + 1.50;
  const back = Math.min(foot + 1.66, d / 2 + room.far - 0.20);
  const breakAt = foot + (back - foot) * 0.67;
  for (let s = -w / 2 + 1.1; s < w / 2 - 0.85; s += 2.12) {
    const left = s - 0.31, right = s + 0.31;
    for (const rail of [left + 0.04, right - 0.04]) {
      k.prism(f.ring(rail - 0.026, rail + 0.026, foot, back), 0.355, 0.072, LOUNGER_FRAME);
      for (const leg of [foot + 0.09, back - 0.11])
        k.prism(f.ring(rail - 0.024, rail + 0.024, leg - 0.026, leg + 0.026), DECK_TOP, 0.21, LOUNGER_FRAME);
    }
    k.prism(f.ring(left, right, foot, breakAt), 0.40, 0.065, FABRIC);
    const head = back - foot < 1.3 ? 0.88 : 0.78;
    k.flat([f.p3(left, breakAt, 0.465), f.p3(right, breakAt, 0.465),
      f.p3(right, back, head), f.p3(left, back, head)], FABRIC);
  }
  // Offset supports into the gaps between chairs, with the fabric extending
  // back over the recliners. Leave the pool-side circulation strip open.
  for (let s = -w / 2 + 1.2; s <= w / 2 - 1.2; s += 4.24) {
    const edge = back + 0.01, post = s + 0.65;
    k.prism(f.ring(post - 0.035, post + 0.035, edge - 0.035, edge + 0.035), DECK_TOP, 2.25, METAL, 'detail');
    k.prism(f.ring(s - 0.9, s + 0.9, foot - 0.05, edge + 0.06), DECK_TOP + 2.25, 0.055, SHADE, 'detail');
  }
  const fence = Object.values(f.faces(-w / 2 - room.end + 0.09, w / 2 + room.end - 0.09,
    -d / 2 - room.near + 0.09, d / 2 + room.far - 0.09));
  // Keep the gate off the row of loungers; favor a face toward the amenity entry.
  const entryFaces = fence.filter((_, i) => i !== 2);
  const entry = fence.indexOf(entryFaces[frontOf(entryFaces, arrival).index]!);
  fence.forEach((side, i) => {
    if (i !== entry) k.rail(side, 0, side.len, 0, DECK_TOP, 'bars', FENCE, 1.22);
    else {
      const s = side.len / 2;
      k.rail(side, 0, s - 0.64, 0, DECK_TOP, 'bars', FENCE, 1.22);
      k.rail(side, s + 0.64, side.len, 0, DECK_TOP, 'bars', FENCE, 1.22);
      k.rail(side, s - 0.60, s + 0.60, 0, DECK_TOP, 'bars', FENCE, 1.16);
    }
  });
}
