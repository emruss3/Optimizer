import polygonClipping from 'polygon-clipping';
import { Frame, Kit, frontOf, mat, on, signedArea, wallsOf, type V2, type Wall } from './kit';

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
const fitsInside = (rings: number[][][], shape: V2[], minArea = Math.abs(signedArea(shape))) =>
  polygonClipping.intersection(rings as polygonClipping.Polygon, [closed(shape)])
    .reduce((sum, poly) => sum + area(poly), 0) >= minArea - 0.00001;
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
export function fitPool(rings: number[][][], twoSidesOnly = false): PoolFit | null {
  const outer = rings[0] ?? [];
  const walls = wallsOf([outer]).sort((a, b) => b.len - a.len);
  if (!walls.length) return null;
  const directions = walls.filter((w, i) => walls.slice(0, i).every(v => Math.abs(v.t[0] * w.t[0] + v.t[1] * w.t[1]) < 0.995)).slice(0, 4);
  const defaults = [
    [16, 6.5, FULL], [16, 6.5, COMPACT], [12, 5, FULL], [12, 5, COMPACT],
    [9, 4.3, COMPACT], [7.5, 3.5, COMPACT],
    [16, 6.5, BASIC], [12, 5.5, BASIC], [8, 4, BASIC], [5.5, 3, BASIC],
  ] as const;
  const profiles = twoSidesOnly
    ? [[16, 6.5, FULL], [12, 5, FULL], [10, 4.6, FULL], [9, 4.3, FULL]] as const : defaults;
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
        const box = f.ring(-w / 2 - end, w / 2 + end, -d / 2 - near, d / 2 + far);
        try {
          if (fitsInside(rings, box, (w + 2 * end) * (d + near + far))) return { f, w, d, room };
        } catch { return null; }
      }
    }
  }
  return null;
}

/** Count and place the same furniture in the scene schedule and render kit. */
export function poolSeating(fit: PoolFit) {
  if (!fit.room.seating) return [];
  return (fit.room.near >= 3.4 ? [1, -1] : [1]).map(side => {
    const centers: number[] = [];
    for (let s = -fit.w / 2 + 1.1; s < fit.w / 2 - 0.85; s += 1.52)
      if (side !== -1 || s >= -fit.w / 2 + 3.65) centers.push(s);
    return { side, centers };
  });
}

/** Low ornamental grasses in a compact built-in planter at the dry terrace.
 * Local coordinates keep the plant crown and planter attached to the deck. */
function terracePlanter(k: Kit, wall: Wall, s: number) {
  const stone = mat(201,188,171,'concrete');
  k.box(wall,s-.88,s+.88,.18,.86,DECK_TOP,.35,stone);
  k.box(wall,s-.82,s+.82,.24,.80,DECK_TOP+.35,.017,mat(115,96,79,'mulch'));
  const colors = [mat(108,119,70), mat(133,140,83), mat(159,153,99)];
  for (const [j,ds] of [-.57,-.28,.03,.34,.61].entries()) {
    const z = DECK_TOP + .365, x = s + ds, y = .49 + .13 * (j % 2);
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.4 + j * 1.17, span = .09 + ((i + 2 * j) % 4) * .035;
      const h = .15 + ((i * 7 + j * 3) % 10) * .021;
      const [px,py] = on(wall,x + Math.cos(angle) * span,y + Math.sin(angle) * span);
      const [ax,ay] = on(wall,x - .022 * Math.sin(angle),y + .022 * Math.cos(angle));
      const [bx,by] = on(wall,x + .022 * Math.sin(angle),y - .022 * Math.cos(angle));
      k.flat([[ax,ay,z],[bx,by,z],[px,py,z+h]],colors[(i + j) % colors.length]!);
      k.flat([[bx,by,z],[ax,ay,z],[px,py,z+h]],colors[(i + j) % colors.length]!);
    }
  }
}

/** Furnish only dry deck outside the enclosure. Leave a straight 1.3 m
 * gate approach and require the entire set to be inside the deck polygon. */
function arrivalTerrace(k: Kit, rings: number[][][], wall: Wall) {
  const s = wall.len / 2;
  const box = (a: number, b: number, c: number, d: number) => [on(wall, a, c), on(wall, b, c), on(wall, b, d), on(wall, a, d)];
  const path = [4, 3, 2, 1.2].find(length => fitsInside(rings, box(s - 0.65, s + 0.65, 0.03, length)));
  if (!path) return;
  k.flat(box(s - 0.65, s + 0.65, 0.03, path).map(([x, y]) => [x, y, DECK_TOP + .004]), mat(218, 210, 194, 'concrete'));
  for (const sign of [-1, 1]) {
    const planter = s + sign * 4.25;
    // Allow the blade tips and the planter body only on surplus paving.
    if (planter - .95 > .12 && planter + .95 < wall.len - .12 &&
      fitsInside(rings, box(planter - .95, planter + .95, .12, .93))) terracePlanter(k,wall,planter);
    const a = s + sign * 1.85;
    if (!fitsInside(rings, box(a - 1.05, a + 1.05, 0.35, 2.55))) continue;
    k.box(wall, a - .045, a + .045, 1.39, 1.49, DECK_TOP, .60, METAL);
    k.box(wall, a - .36, a + .36, 1.08, 1.80, DECK_TOP + .60, .05, LOUNGER_FRAME);
    for (const [y, direction] of [[.65, -1], [2.17, 1]] as const) {
      for (const x of [a - .18, a + .18]) k.box(wall, x - .018, x + .018, y - .16, y + .16, DECK_TOP, .40, METAL);
      k.box(wall, a - .23, a + .23, y - .20, y + .20, DECK_TOP + .39, .065, LOUNGER_FRAME);
      const b = y + direction * .17;
      k.box(wall, a - .23, a + .23, b - .024, b + .024, DECK_TOP + .45, .41, SHADE);
    }
  }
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
  // Furnish the second side only on full decks. Leave the existing water-side
  // circulation clear, including the stair approach on the near side.
  const twoSided = room.near >= 3.4;
  const foot = d / 2 + 1.50;
  for (const { side, centers } of poolSeating(fit)) {
    const back = Math.min(foot + 1.66, d / 2 + (side === 1 ? room.far : room.near) - 0.20);
    const breakAt = foot + (back - foot) * 0.67;
    const plan = (s0: number, s1: number, y0: number, y1: number) =>
      f.ring(s0, s1, Math.min(side * y0, side * y1), Math.max(side * y0, side * y1));
    for (const s of centers) {
      const left = s - 0.31, right = s + 0.31;
      for (const rail of [left + 0.04, right - 0.04]) {
        k.prism(plan(rail - 0.026, rail + 0.026, foot, back), 0.355, 0.072, LOUNGER_FRAME);
        for (const leg of [foot + 0.09, back - 0.11])
          k.prism(plan(rail - 0.024, rail + 0.024, leg - 0.026, leg + 0.026), DECK_TOP, 0.21, LOUNGER_FRAME);
      }
      k.prism(plan(left, right, foot, breakAt), 0.40, 0.065, FABRIC);
      const head = back - foot < 1.3 ? 0.88 : 0.78;
      k.flat([f.p3(left, side * breakAt, 0.465), f.p3(right, side * breakAt, 0.465),
        f.p3(right, side * back, head), f.p3(left, side * back, head)], FABRIC);
    }
    for (let i = 1; i < centers.length; i += 2) {
      const center = (centers[i - 1]! + centers[i]!) / 2;
      const round = (y: number, radius: number, n: number) => Array.from({length:n}, (_, j) => {
        const a = j * Math.PI * 2 / n;
        return [center + radius * Math.cos(a), y + radius * Math.sin(a)] as const;
      });
      const umbrellaAt = (foot + back) / 2;
      const r = twoSided ? 1.11 : .63;
      const eave = round(umbrellaAt, r, 8);
      const crown = f.p3(center, side * umbrellaAt, 2.53);
      k.prism(plan(center - .028, center + .028, umbrellaAt - .028, umbrellaAt + .028), DECK_TOP, 2.30, METAL);
      const umbrellaBase = round(umbrellaAt, .15, 8);
      k.prism(umbrellaBase.map(([x,y]) => f.p(x,side * y)), DECK_TOP, .077, METAL);
      for (let j = 0; j < eave.length; j++) {
        const [x,y] = eave[j]!, [u,v] = eave[(j + 1) % eave.length]!;
        const fabric = j % 2 ? SHADE : mat(232, 222, 200);
        k.flat([crown, f.p3(x,side * y,2.18), f.p3(u,side * v,2.18)], fabric);
      }
      const tableAt = foot + .17;
      const table = round(tableAt, .19, 10).map(([x,y]) => f.p(x,side * y));
      k.prism(plan(center - .045, center + .045, tableAt - .045, tableAt + .045), DECK_TOP, .34, LOUNGER_FRAME);
      k.prism(table, .49, .041, LOUNGER_FRAME);
    }
  }
  const fence = Object.values(f.faces(-w / 2 - room.end + 0.09, w / 2 + room.end - 0.09,
    -d / 2 - room.near + 0.09, d / 2 + room.far - 0.09));
  // Keep the gate off the row of loungers; favor a face toward the amenity entry.
  const entryFaces = fence.filter((_, i) => i !== 2 && (!twoSided || i !== 0));
  const entry = fence.indexOf(entryFaces[frontOf(entryFaces, arrival).index]!);
  if (twoSided && arrival.length && fence[entry]) arrivalTerrace(k, rings, fence[entry]);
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
