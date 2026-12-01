import polygonClipping from 'polygon-clipping';
import { Frame, Kit, frontOf, mat, signedArea, wallsOf, type V2, type Wall } from './kit';

const DECK = mat(191, 182, 166, 'pool-deck');
const COPING = mat(231, 224, 205, 'concrete');
const TILE = mat(54, 121, 136, 'panel');
const WATER = mat(64, 164, 184, 'pool-water');
const METAL = mat(97, 106, 112, 'metalwork');
const FABRIC = mat(226, 220, 200);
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
function fitPool(rings: number[][][]) {
  const outer = rings[0] ?? [];
  const walls = wallsOf([outer]).sort((a, b) => b.len - a.len);
  if (!walls.length) return null;
  const directions = walls.filter((w, i) => walls.slice(0, i).every(v => Math.abs(v.t[0] * w.t[0] + v.t[1] * w.t[1]) < 0.995)).slice(0, 4);
  for (const [w, d] of [[16, 6.5], [12, 5.5], [8, 4], [5.5, 3]] as const) {
    for (const m of [3.45, 1.1]) for (const { t } of directions) {
      const n: V2 = [t[1], -t[0]];
      const [s0, s1] = bounds(t, outer), [d0, d1] = bounds(n, outer);
      if (s1 - s0 < w + 2 * m || d1 - d0 < d + 2 * m) continue;
      for (const sy of [0.5, 0.25, 0.75, 0, 1]) for (const dx of [0.5, 0.25, 0.75, 0, 1]) {
        const s = s0 + w / 2 + m + sy * (s1 - s0 - w - 2 * m);
        const depth = d0 + d / 2 + m + dx * (d1 - d0 - d - 2 * m);
        const a: V2 = [t[0] * s + n[0] * depth, t[1] * s + n[1] * depth];
        const wall: Wall = { a, t, n: [-n[0], -n[1]], len: w };
        const f = new Frame(wall);
        const box = closed(f.ring(-w / 2 - m, w / 2 + m, -d / 2 - m, d / 2 + m));
        const expected = (w + 2 * m) * (d + 2 * m);
        try {
          const overlap = polygonClipping.intersection(rings as polygonClipping.Polygon, [box]);
          if (overlap.reduce((sum, poly) => sum + area(poly), 0) >= expected - 0.00001) return { f, w, d, m };
        } catch { return null; }
      }
    }
  }
  return null;
}

export function outdoorAmenity(k: Kit, rings: number[][][], pool: boolean, clubhouse: V2[]): void {
  const fit = pool ? fitPool(rings) : null;
  if (!fit) {
    k.mass(rings, 0, DECK_TOP, DECK, 'base');
    return;
  }
  const { f, w, d, m } = fit;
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
  if (m < 3) return;
  for (let s = -w / 2 + 2.1; s < w / 2 - 0.6; s += 1.65) {
    const d0 = d / 2 + 0.47, d1 = d0 + 1.72;
    for (const off of [-0.29, 0.29]) {
      k.prism(f.ring(s + off - 0.026, s + off + 0.026, d0, d1), DECK_TOP, 0.29, FENCE);
    }
    k.prism(f.ring(s - 0.31, s + 0.31, d0, d1 - 0.56), 0.40, 0.065, FABRIC);
    k.flat([f.p3(s - 0.31, d1 - 0.56, 0.465), f.p3(s + 0.31, d1 - 0.56, 0.465),
      f.p3(s + 0.31, d1, 0.78), f.p3(s - 0.31, d1, 0.78)], FABRIC);
  }
  const offset = m - 0.09;
  const fence = Object.values(f.faces(-w / 2 - offset, w / 2 + offset, -d / 2 - offset, d / 2 + offset));
  const entry = frontOf(fence, clubhouse).index;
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
