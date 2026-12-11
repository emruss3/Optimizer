/**
 * An open podium's at-grade courtyard is programmed, not left as one lawn (owner, 12-09, 1023 21st Ave N: "the entire inside
 * area needs to be graded. You would program that with dog park, grill areas, etc."). On the court's level terrace, clear
 * of the pool deck: a fenced dog run in one corner and covered grill stations with tables along a long side. Illustration:
 * placed in the open lawn the plan leaves, not a programmed amenity schedule.
 */
import type { RenderSlab } from '../renderModel';

type XY = [number, number];
type RGBA = [number, number, number, number];

/** The court's lawn sits this far above its pad (the lot lawn sheet); furnishings stand on it. */
const LAWN_Z = 0.12;
const EDGE_M = 1.5;
const POOL_CLEAR_M = 2;

function inRing(x: number, y: number, ring: ReadonlyArray<XY>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Furnishings for one at-grade court, as slabs under the court's grading id so they stand on its terrace. */
export function courtAmenities(id: string, court: ReadonlyArray<XY>, keepOut: ReadonlyArray<ReadonlyArray<XY>>,
  covered: ReadonlyArray<ReadonlyArray<ReadonlyArray<XY>>> = []): RenderSlab[] {
  // ground under the podium deck (a ring round the court, its hole the court) is not open lawn: even-odd over its rings
  const underDeck = (x: number, y: number) => covered.some(poly => poly.reduce((n, ring) => n + (inRing(x, y, ring) ? 1 : 0), 0) % 2 === 1);
  if (court.length < 4) return [];
  // the court's own frame: u along its longest edge
  let best = 0, ux = 1, uy = 0;
  for (let i = 1; i < court.length; i++) {
    const dx = court[i]![0] - court[i - 1]![0], dy = court[i]![1] - court[i - 1]![1], l = Math.hypot(dx, dy);
    if (l > best) { best = l; ux = dx / l; uy = dy / l; }
  }
  const toUV = ([x, y]: XY): XY => [x * ux + y * uy, -x * uy + y * ux];
  const toXY = ([u, v]: XY): XY => [u * ux - v * uy, u * uy + v * ux];
  const uv = court.map(toUV);
  const u0 = Math.min(...uv.map(p => p[0])), u1 = Math.max(...uv.map(p => p[0]));
  const v0 = Math.min(...uv.map(p => p[1])), v1 = Math.max(...uv.map(p => p[1]));
  const blocked = keepOut.map(r => {
    const q = r.map(toUV);
    return [Math.min(...q.map(p => p[0])) - POOL_CLEAR_M, Math.max(...q.map(p => p[0])) + POOL_CLEAR_M,
      Math.min(...q.map(p => p[1])) - POOL_CLEAR_M, Math.max(...q.map(p => p[1])) + POOL_CLEAR_M] as const;
  });
  const taken: Array<readonly [number, number, number, number]> = [];
  // a rectangle that lies in the court (every corner and edge midpoint) and clear of the pool deck and what is already placed
  const fits = (a0: number, b0: number, a1: number, b1: number) => {
    const probe: XY[] = [[a0, b0], [a1, b0], [a1, b1], [a0, b1], [(a0 + a1) / 2, b0], [(a0 + a1) / 2, b1], [a0, (b0 + b1) / 2], [a1, (b0 + b1) / 2]];
    if (!probe.every(p => { const [x, y] = toXY(p); return inRing(x, y, court) && !underDeck(x, y); })) return false;
    return ![...blocked, ...taken].some(([c0, c1, d0, d1]) => a0 < c1 && a1 > c0 && b0 < d1 && b1 > d0);
  };
  const slabs: RenderSlab[] = [];
  const box = (a0: number, b0: number, a1: number, b1: number, z0: number, h: number, color: RGBA, surface: RenderSlab['surface'], label: string) => {
    slabs.push({ id, building: true, polygon: [[[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(p => [...toXY(p as XY), z0])],
      elevation: h, color, ...(surface ? { surface } : {}), part: 'detail', label });
  };

  // the dog run: about 50 by 35 ft of pet turf, a 42 in fence, a waste station
  // the largest that fits a corner clear of the pool: about 50 x 35 ft, down to 30 x 20 ft
  let runL = 0, runW = 0, at: XY | undefined;
  for (const [l, w] of [[16, 11], [12, 9], [9, 6]] as XY[]) {
    const L = Math.min(l, (u1 - u0) * 0.4), W = Math.min(w, v1 - v0 - 2 * EDGE_M);
    if (L < 8 || W < 6) continue;
    const corners: XY[] = [[u0 + EDGE_M, v0 + EDGE_M], [u1 - EDGE_M - L, v0 + EDGE_M], [u0 + EDGE_M, v1 - EDGE_M - W], [u1 - EDGE_M - L, v1 - EDGE_M - W]];
    at = corners.find(([a, b]) => fits(a, b, a + L, b + W));
    if (at) { runL = L; runW = W; break; }
  }
  {
    if (at) {
      const [a0, b0] = at, a1 = a0 + runL, b1 = b0 + runW, t = 0.05, fence = 1.07, metal: RGBA = [44, 48, 50, 255];
      taken.push([a0 - 1, a1 + 1, b0 - 1, b1 + 1]);
      box(a0, b0, a1, b1, LAWN_Z, 0.03, [132, 172, 88, 255], 'grass', 'Dog run · pet turf');
      box(a0, b0, a1, b0 + t, LAWN_Z, fence, metal, 'railing', 'Dog run fence');
      box(a0, b1 - t, a1, b1, LAWN_Z, fence, metal, 'railing', 'Dog run fence');
      box(a0, b0, a0 + t, b1, LAWN_Z, fence, metal, 'railing', 'Dog run fence');
      // the gate side: the fence stops 1.2 m short for the gate
      box(a1 - t, b0, a1, b1 - 1.2, LAWN_Z, fence, metal, 'railing', 'Dog run fence');
      box(a0 + 0.6, b0 + 0.6, a0 + 0.8, b0 + 0.8, LAWN_Z, 1.1, [70, 96, 70, 255], 'metalwork', 'Pet waste station');
    }
  }

  // grill stations: a stone counter under a timber pergola on pavers, with two tables
  const stationL = 6, stationW = 5;
  const along: number[] = [];
  for (let a = u0 + EDGE_M; a + stationL <= u1 - EDGE_M; a += stationL + 2) along.push(a);
  let stations = 0;
  for (const side of [v1 - EDGE_M - stationW, v0 + EDGE_M]) {
    for (const a0 of along) {
      if (stations >= 2) break;
      const b0 = side, a1 = a0 + stationL, b1 = b0 + stationW;
      if (!fits(a0, b0, a1, b1)) continue;
      taken.push([a0 - 1, a1 + 1, b0 - 1, b1 + 1]);
      stations++;
      const wood: RGBA = [122, 92, 64, 255];
      box(a0, b0, a1, b1, LAWN_Z, 0.03, [176, 168, 154, 255], 'pavers', 'Grill area · pavers');
      // the counter along the back of the station, away from the open lawn
      const back = side > (v0 + v1) / 2 ? b1 - 0.9 : b0 + 0.15;
      box(a0 + 1.2, back, a0 + 4.6, back + 0.75, LAWN_Z + 0.03, 0.92, [150, 143, 132, 255], 'ashlar', 'Grill counter');
      box(a0 + 2.2, back + 0.1, a0 + 3.2, back + 0.65, LAWN_Z + 0.95, 0.22, [58, 60, 62, 255], 'metalwork', 'Grill');
      // the pergola: four posts and a slatted roof
      for (const [pa, pb] of [[a0 + 0.4, b0 + 0.4], [a1 - 0.6, b0 + 0.4], [a0 + 0.4, b1 - 0.6], [a1 - 0.6, b1 - 0.6]] as XY[])
        box(pa, pb, pa + 0.2, pb + 0.2, LAWN_Z + 0.03, 2.6, wood, 'wood', 'Pergola post');
      for (let s = a0 + 0.3; s < a1 - 0.3; s += 0.6) box(s, b0 + 0.2, s + 0.12, b1 - 0.2, LAWN_Z + 2.63, 0.14, wood, 'wood', 'Pergola slat');
      // two tables in the open half of the station
      const front = side > (v0 + v1) / 2 ? b0 + 0.8 : b1 - 1.7;
      for (const ta of [a0 + 0.8, a0 + 3.4]) box(ta, front, ta + 1.9, front + 0.9, LAWN_Z + 0.03, 0.76, wood, 'wood', 'Picnic table');
    }
  }
  return slabs;
}
