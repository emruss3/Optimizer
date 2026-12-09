/** DEM-based concept detail for a mapped public street and an entrance apron.
 * No roadway, sidewalk, easement or accessible route is established by this fit. */
import type { Terrain } from './terrain';
import { GROUND } from './groundLayers';

type Point = [number, number];
type Ring = Point[];
type Apron = { id: string; mouth: [Point, Point]; lengthM: number; toward: Point };
type Road = { id?: string; path: number[][] };
export const FRONTAGE_EDGE_M = 3.65;
export const FRONTAGE_WALK_NEAR_M = 5.25;
export const FRONTAGE_WALK_FAR_M = 6.60;
export const FRONTAGE_GRID_M = .75;
const ROAD_SURFACE_Z = .13;
const WALK_NEAR_LIFT = GROUND.streetWalkNear - ROAD_SURFACE_Z;
const WALK_FAR_LIFT = GROUND.streetWalkFar - ROAD_SURFACE_Z;
const at = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const dot = (ax: number, ay: number, bx: number, by: number) => ax * bx + ay * by;
const clamp = (t: number, lo: number, hi: number) => Math.max(lo, Math.min(t, hi));
const smooth = (t: number) => t * t * (3 - 2 * t);

export interface FrontageDrive {
  id: string;
  from: Point;
  to: Point;
  lengthM: number;
  walkClearWidthM: number;
  maxGrade: number;
  /** The only two areas where the illustrated apron is visible. The road
   * owns its pavement and the continuously graded sidewalk owns the crossing. */
  apronBands: [Ring, Ring];
  heightAt: (x: number, y: number) => number;
}
export interface FrontageGrade {
  drives: FrontageDrive[];
  pavingDatumShiftM: number;
  roadIds: ReadonlySet<string>;
  /** Mapped sections win here over speculative parcel-gap road and curb. */
  inferredRoadMasks: Ring[];
  walks: Array<{ id: string; path: Point[]; widthM: number }>;
  roadAt: (id: string, x: number, y: number) => number | null;
  roadSurface: (x: number, y: number) => number | null;
  apronAt: (x: number, y: number) => FrontageDrive | undefined;
}

export function tiePublicFrontage(survey: Terrain, roads: Road[], aprons: Apron[],
  plane: (x: number, y: number) => number, maxGrade: number, onPaved?: (x: number, y: number) => boolean,
): { frontage?: FrontageGrade; plane: (x: number, y: number) => number } {
  const lines = roads.flatMap((r, ri) => r.path.slice(1).flatMap((b, i) => {
    const a = r.path[i]!, dx = b[0]! - a[0]!, dy = b[1]! - a[1]!;
    const length = Math.hypot(dx, dy);
    if (length < 4) return [];
    const p: Point = [a[0]!, a[1]!];
    return [{ id: r.id ?? String(ri), p, ux: dx / length, uy: dy / length, length }];
  }));
  const accepted = aprons.flatMap(apron => {
    const [a, b] = apron.mouth;
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (width < 1 || apron.lengthM < 1) return [];
    const mouth = at(a, b, .5);
    const matches = lines.flatMap(line => {
      const station = dot(mouth[0] - line.p[0], mouth[1] - line.p[1], line.ux, line.uy);
      if (station < .25 * width || station > line.length - .25 * width) return [];
      const cross = dot(mouth[0] - line.p[0], mouth[1] - line.p[1], -line.uy, line.ux);
      const depth = Math.abs(cross);
      // The mouth must point toward this specific mapped road, not a
      // different parallel road or an illustrative parcel-boundary stub.
      const alignment = Math.abs(dot((b[0] - a[0]) / width, (b[1] - a[1]) / width, line.ux, line.uy));
      const sign = Math.sign(cross);
      const ox = -line.uy * sign, oy = line.ux * sign;
      const mouthFacing = dot(apron.toward[0], apron.toward[1], -ox, -oy);
      if (depth <= FRONTAGE_WALK_FAR_M + .1 || depth > FRONTAGE_EDGE_M + apron.lengthM + .9 || alignment < .85 || mouthFacing < .85) return [];
      const point = (s: number, d: number): Point => [line.p[0] + s * line.ux + d * ox, line.p[1] + s * line.uy + d * oy];
      const lo = Math.max(0, station - 18), hi = Math.min(line.length, station + 18);
      const taps = Array.from({ length: 13 }, (_, j) => lo + (hi - lo) * j / 12)
        .map(s => ({ s, p: point(s, FRONTAGE_EDGE_M) }))
        .filter(t => survey.outside(...t.p) <= 2);
      if (taps.length < 4 || taps[taps.length - 1]!.s - taps[0]!.s < 5) return [];
      const n = taps.length, sm = taps.reduce((t, q) => t + q.s, 0) / n;
      const zs = taps.map(t => survey.heightAt(...t.p));
      const zm = zs.reduce((t, z) => t + z, 0) / n;
      const slope = taps.reduce((t, q, j) => t + (q.s - sm) * (zs[j]! - zm), 0)
        / taps.reduce((t, q) => t + (q.s - sm) ** 2, 0);
      if (![zm, slope].every(Number.isFinite)) return [];
      const roadZ = (s: number) => zm + (s - sm) * slope;
      return [{ apron, line, station, depth, point, ox, oy, width, mouth, roadZ, lo, hi }];
    });
    matches.sort((x, y) => Math.abs(x.depth - FRONTAGE_EDGE_M - apron.lengthM) - Math.abs(y.depth - FRONTAGE_EDGE_M - apron.lengthM));
    return matches.slice(0, 1);
  });
  if (!accepted.length) return { plane };

  // Carry the vertical curve into the existing on-site throat, not just
  // through the narrow right-of-way strip. Never extend through a corner,
  // planting, parking bays or a geometry gap just to hit the grade target.
  const runs = new Map<typeof accepted[number], number>();
  for (const e of accepted) {
    let run = 0;
    if (onPaved) {
      const edge = e.apron.mouth;
      const cross = [.09, .25, .5, .75, .91].map(t => at(edge[0], edge[1], t));
      for (let d = .4; d <= 24; d += .4) {
        if (!cross.every(([x,y]) => onPaved(x + e.ox*d, y + e.oy*d))) break;
        run = d;
      }
    }
    runs.set(e, run);
  }
  // Set the concept paving datum within a modest on-site adjustment. A
  // constrained tie that still fails stays visible with the actual slope.
  let low = -Infinity, high = Infinity;
  for (const e of accepted) for (const p of [e.apron.mouth[0], e.mouth, e.apron.mouth[1]]) {
    const s = dot(p[0] - e.line.p[0], p[1] - e.line.p[1], e.line.ux, e.line.uy);
    const d = dot(p[0] - e.line.p[0], p[1] - e.line.p[1], e.ox, e.oy) + runs.get(e)!;
    const diff = e.roadZ(s) + WALK_FAR_LIFT - plane(...e.point(s,d));
    const span = Math.max(0, (d - FRONTAGE_WALK_FAR_M) * maxGrade / 1.55);
    low = Math.max(low, diff - span);
    high = Math.min(high, diff + span);
  }
  const shift = low <= high ? clamp(0, low, high) : (low + high) / 2;
  // The small apron-only adjustment is not enough on a hillside. If a
  // continuous on-site throat was located, allow a concept regrade of the
  // whole paved court (up to six feet), keeping building pads as separate
  // controls. Earthwork and retaining breaks follow this same surface.
  const shiftLimit = [...runs.values()].every(run => run >= 1) ? 1.83 : .9;
  const dz = clamp(shift, -shiftLimit, shiftLimit);
  const adjusted = (x: number, y: number) => plane(x, y) + dz;
  const crossLevel = (d: number) => d <= FRONTAGE_EDGE_M ? 0
    : d < FRONTAGE_WALK_NEAR_M ? WALK_NEAR_LIFT * (d - FRONTAGE_EDGE_M) / (FRONTAGE_WALK_NEAR_M - FRONTAGE_EDGE_M)
      : d <= FRONTAGE_WALK_FAR_M ? WALK_NEAR_LIFT + (WALK_FAR_LIFT - WALK_NEAR_LIFT) * (d - FRONTAGE_WALK_NEAR_M) / (FRONTAGE_WALK_FAR_M - FRONTAGE_WALK_NEAR_M)
        : WALK_FAR_LIFT;
  const local = (e: typeof accepted[number], x: number, y: number) => {
    const dx = x - e.line.p[0], dy = y - e.line.p[1];
    return { s: dot(dx, dy, e.line.ux, e.line.uy), d: dot(dx, dy, e.ox, e.oy) };
  };
  const mouthDepth = (e: typeof accepted[number], s: number) => {
    const [a,b] = e.apron.mouth;
    const p = local(e, ...a), q = local(e, ...b);
    return p.d + (q.d - p.d) * clamp((s - p.s) / ((q.s - p.s) || 1), 0, 1);
  };
  const evalApron = (e: typeof accepted[number], x: number, y: number) => {
    const {s,d} = local(e,x,y), end = mouthDepth(e,s) + runs.get(e)!;
    if (d <= FRONTAGE_WALK_FAR_M) return e.roadZ(s) + crossLevel(d);
    const t = smooth(clamp((d - FRONTAGE_WALK_FAR_M) / Math.max(.1, end - FRONTAGE_WALK_FAR_M), 0, 1));
    return (e.roadZ(s) + WALK_FAR_LIFT) * (1 - t) + adjusted(x, y) * t;
  };
  const drives = accepted.map(e => {
    const from = e.point(e.station, FRONTAGE_EDGE_M), end = e.depth + runs.get(e)!, to = e.point(e.station,end);
    const lengthM = end - FRONTAGE_EDGE_M;
    const steps = Math.max(2, Math.ceil(lengthM / .1));
    let max = 0;
    const [a, b] = e.apron.mouth;
    for (const p of [at(a,b,.15),e.mouth,at(a,b,.85)]) {
      const {s} = local(e,...p), d = mouthDepth(e,s) + runs.get(e)!, length = d - FRONTAGE_EDGE_M;
      if (length <= 0) continue;
      const nodes = [...Array.from({length: steps + 1}, (_, i) => FRONTAGE_EDGE_M + length * i / steps), FRONTAGE_WALK_NEAR_M, FRONTAGE_WALK_FAR_M].sort((l,r)=>l-r);
      for(let i=1;i<nodes.length;i++){
        const l=nodes[i-1]!, r=nodes[i]!;
        if (r-l < .0001 || r > d) continue;
        max=Math.max(max,Math.abs(evalApron(e,...e.point(s,r))-evalApron(e,...e.point(s,l)))/(r-l));
      }
    }
    const [s0, s1] = [Math.max(0, e.station - 2 * e.width), Math.min(e.line.length, e.station + 2 * e.width)];
    const band = (inner: number, outer: number): Ring => [e.point(s0,inner), e.point(s1,inner), e.point(s1,outer), e.point(s0,outer), e.point(s0,inner)];
    const landSide = Math.max(local(e,...a).d, local(e,...b).d, FRONTAGE_WALK_FAR_M) + .25;
    return { id: e.apron.id, from, to, lengthM, maxGrade: max, walkClearWidthM: FRONTAGE_WALK_FAR_M - FRONTAGE_WALK_NEAR_M,
      apronBands: [band(FRONTAGE_EDGE_M, FRONTAGE_WALK_NEAR_M), band(FRONTAGE_WALK_FAR_M, landSide)] as [Ring, Ring],
      heightAt: (x: number, y: number) => evalApron(e, x, y) };
  });
  const nearby = (x: number, y: number, id?: string) => {
    let best: { e: typeof accepted[number]; s: number; d: number } | undefined;
    for (const e of accepted) {
      if (id != null && id !== e.line.id) continue;
      const {s,d}=local(e,x,y);
      if (s < e.lo || s > e.hi || Math.abs(d) > FRONTAGE_WALK_FAR_M + .1) continue;
      if (!best || Math.abs(d) < Math.abs(best.d)) best={e,s,d};
    }
    return best;
  };
  return { plane: adjusted, frontage: {
    drives, pavingDatumShiftM: dz, roadIds: new Set(accepted.map(e=>e.line.id)),
    inferredRoadMasks: accepted.map(e => {
      // A parcel gap is a right-of-way hint, not a pavement width. Remove the
      // local guess, and let just the mapped streets and real drives draw.
      const corridor = 17;
      return [e.point(e.lo,-corridor), e.point(e.hi,-corridor), e.point(e.hi,corridor), e.point(e.lo,corridor), e.point(e.lo,-corridor)];
    }),
    walks: accepted.map(e => ({id: e.apron.id + ':sidewalk', widthM: FRONTAGE_WALK_FAR_M - FRONTAGE_WALK_NEAR_M,
      path: [e.point(Math.max(e.lo,e.station-e.width), (FRONTAGE_WALK_NEAR_M+FRONTAGE_WALK_FAR_M)/2),
        e.point(Math.min(e.hi,e.station+e.width), (FRONTAGE_WALK_NEAR_M+FRONTAGE_WALK_FAR_M)/2)]})),
    roadAt: (id,x,y) => { const n=nearby(x,y,id); return n ? n.e.roadZ(n.s) : null; },
    roadSurface: (x,y) => { const n=nearby(x,y); return n ? n.e.roadZ(n.s) + crossLevel(Math.abs(n.d)) : null; },
    apronAt: (x,y) => {
      const i=accepted.findIndex(e=>{
        const {s,d}=local(e,x,y), [a,b]=e.apron.mouth.map(p=>local(e,...p));
        return s>=Math.min(a!.s,b!.s)-.025&&s<=Math.max(a!.s,b!.s)+.025&&d>=FRONTAGE_EDGE_M-.65&&d<=mouthDepth(e,s)+runs.get(e)!+.025;
      });
      return drives[i];
    },
  }};
}
