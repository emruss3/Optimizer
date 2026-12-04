type Point = [number, number];
type Segment = [Point, Point];
const ROAD_HALF_WIDTH_M = 3.65;

/** A residential driveway may bridge a verge only to a known, finite road segment.
 * Each edge must reach the same road in the natural direction of travel. */
export function residentialStreetTie(ring: Point[], roads: Point[][], mouth: { min: number; max: number } = { min: 2.5, max: 8 }): Point[] | null {
  if (!roads.length || ring.length < 3) return null;
  const segments: Segment[] = roads.flatMap(line => line.slice(1).map((b, i) => [line[i]!, b] as Segment));
  let best: { reach: number; bridge: Point[] } | null = null;
  const inside = (x: number, y: number) => {
    let crossed = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!, b = ring[j]!;
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) crossed = !crossed;
    }
    return crossed;
  };
  for (const [p, q] of segments) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!(len > 0.1)) continue;
    const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    const station = ([x,y]: Point) => (x-p[0])*ux + (y-p[1])*uy;
    const lateral = ([x,y]: Point) => (x-p[0])*(-uy) + (y-p[1])*ux;
    // Already connected to the represented pavement. Don't widen or reroute it.
    if (ring.some(v => station(v) >= 0 && station(v) <= len && Math.abs(lateral(v)) <= ROAD_HALF_WIDTH_M + .025)) return null;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i+1) % ring.length]!;
      const w = Math.hypot(b[0]-a[0], b[1]-a[1]);
      if (w < mouth.min || w > mouth.max) continue;
      const mid: Point = [(a[0]+b[0])/2,(a[1]+b[1])/2];
      let nx = (b[1]-a[1])/w, ny = (a[0]-b[0])/w;
      if (inside(mid[0]+nx*.12,mid[1]+ny*.12)) { nx = -nx; ny = -ny; }
      const sign = Math.sign(lateral(mid));
      const approach = -sign * (nx*(-uy) + ny*ux);
      if (approach < 0.65) continue;
      const distance = (v: Point) => (sign*lateral(v) - ROAD_HALF_WIDTH_M + .11)/approach;
      const da = distance(a), db = distance(b), reach = Math.max(da, db);
      if (Math.min(da, db) <= 0.04 || reach > 12 || (best && reach >= best.reach)) continue;
      const ta: Point = [a[0]+nx*da,a[1]+ny*da], tb: Point = [b[0]+nx*db,b[1]+ny*db];
      if (station(ta) < 0 || station(ta) > len || station(tb) < 0 || station(tb) > len) continue;
      best = { reach, bridge: [a, b, tb, ta] };
    }
  }
  return best?.bridge ?? null;
}
