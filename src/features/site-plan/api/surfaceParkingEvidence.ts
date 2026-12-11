import clipping, { type MultiPolygon, type Polygon } from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { ringOf } from './mfAccess';
import type { StallTakeoff } from './stallTakeoff';

const { difference, intersection, union } = clipping;

type Ring = number[][];
type Point = [number, number];
type Exclusion = 'stall-size' | 'outside-envelope' | 'blocked' | 'overlapping-stall' | 'aisle-clearance' | 'frontage-unknown' | 'no-drawn-street-path';
const polygon = (r: Ring): Polygon => [r as Point[]];
const area = (m: MultiPolygon) => m.reduce((total, p) => total + p.reduce((a, r, index) => {
  if (!r.length) return a;
  const [x, y] = r[0]!;
  const doubled = r.reduce((acc, q, i) => {
    const n = r[(i + 1) % r.length]!;
    return acc + (q[0] - x) * (n[1] - y) - (n[0] - x) * (q[1] - y);
  }, 0);
  return a + Math.abs(doubled) / 2 * (index === 0 ? 1 : -1);
}, 0), 0);
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const box = (r: Ring) => r.reduce(([x0,y0,x1,y1], [x,y]) =>
  [Math.min(x0!,x!),Math.min(y0!,y!),Math.max(x1!,x!),Math.max(y1!,y!)],
  [Infinity,Infinity,-Infinity,-Infinity]);
const overlaps = ([a,b,c,d]: number[],[e,f,g,h]: number[]) =>
  a! < g! && b! < h! && c! > e! && d! > f!;

const edges = (r: Ring) => r.slice(1).map((p,i) => [r[i],p] as [Point,Point]);
/** Length of shared segment, tolerant only to drawing precision, not a navigable gap. */
function sharedEdge(a: Ring, b: Ring, epsilon: number) {
  let best = 0;
  for (const [u,v] of edges(a)) {
    const length = distance(u,v);
    if (length < epsilon) continue;
    const dx = (v[0] - u[0]) / length, dy = (v[1] - u[1]) / length;
    for (const [p,q] of edges(b)) {
      const from = (r: Point) => [r[0] - u[0], r[1] - u[1]];
      const [px,py] = from(p) as Point, [qx,qy] = from(q) as Point;
      if (Math.max(Math.abs(px * dy - py * dx),Math.abs(qx * dy - qy * dx)) > epsilon) continue;
      const t = px * dx + py * dy, w = qx * dx + qy * dy;
      best = Math.max(best,Math.min(length,Math.max(t,w)) - Math.max(0,Math.min(t,w)));
    }
  }
  return best;
}
function frontageSpan(drive: Ring, frontage: Ring) {
  let longest = 0;
  for (const [a,b] of edges(frontage)) {
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx,dy);
    if (!length) continue;
    const stops = [0,1];
    for (const [p,q] of edges(drive)) {
      const ex = q[0] - p[0], ey = q[1] - p[1];
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-10) continue;
      const px = p[0] - a[0], py = p[1] - a[1];
      const t = (px * ey - py * ex) / det, u = (px * dy - py * dx) / det;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) stops.push(t);
    }
    stops.sort((p,q) => p - q);
    for (let i = 1; i < stops.length; i++) {
      const lo = stops[i-1]!, hi = stops[i]!, t = (lo + hi) / 2;
      const x = a[0] + dx * t, y = a[1] + dy * t;
      const inside = edges(drive).reduce((yes,[[px,py],[qx,qy]]) =>
        (py > y) !== (qy > y) && x < (qx - px) * (y - py) / (qy - py) + px ? !yes : yes,false);
      if (inside) longest = Math.max(longest,(hi - lo) * length);
    }
  }
  return longest;
}
function connectedDrives(drives: Ring[], frontage: Ring, ftPerUnit: number) {
  const tolerance = 0.05 / ftPerUnit;
  // These are screening parameters for drawing connections, not curb-cut requirements.
  const join = 6 / ftPerUnit;
  const driveBounds = drives.map(box);
  const found = new Set<number>();
  const queue: number[] = [];
  for (const [i,drive] of drives.entries()) {
    if (Math.max(sharedEdge(drive,frontage,tolerance),frontageSpan(drive,frontage)) >= join) {
      found.add(i);
      queue.push(i);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]!;
    const a = drives[from]!;
    for (const [j,b] of drives.entries()) {
      if (found.has(j)) continue;
      const [xmin,ymin,xmax,ymax] = driveBounds[from]!;
      const [bx,by,bX,bY] = driveBounds[j]!;
      if (xmax! + tolerance < bx! || bX! + tolerance < xmin! || ymax! + tolerance < by! || bY! + tolerance < ymin!) continue;
      // A corner-touch or a sliver of overlap is not a traveled connection.
      const patch = intersection(polygon(a),polygon(b));
      const joins = sharedEdge(a,b,tolerance) >= join ||
        patch.some(p => {
          const [x0,y0,x1,y1] = box(p[0]!);
          return Math.hypot(x1! - x0!,y1! - y0!) >= join && area([p]) >= 0.5 * join ** 2;
        });
      if (joins) {
        found.add(j);
        queue.push(j);
      }
    }
  }
  return queue.map(i => drives[i]!);
}

/** How far an aisle may fall short of its clear depth and still read as the depth drawn: drawing precision, 1.2 in. */
export const DRAWING_PRECISION_FT = 0.1;

/**
 * Model-only screening of drawn surface stalls. Keeps the legacy near-contact
 * screen separate. No source stripe IDs, approved curb cut, turning-path or
 * finished-grade evidence is implied by a modeled count.
 */
type SurfaceEvidenceInput = {
  takeoff: StallTakeoff; elements: Element[]; parcel: Ring; mappedFrontage: Ring | null; ftPerUnit: number;
  aisleWidthFt?: number;
};
export function surfaceParkingEvidence(input: SurfaceEvidenceInput) {
  // An invalid input ring must never take down the plan or be read as zero supply.
  try {
    return readSurfaceParkingEvidence(input);
  } catch {
    return null;
  }
}
function readSurfaceParkingEvidence(input: SurfaceEvidenceInput) {
  const { takeoff, elements, parcel, mappedFrontage, ftPerUnit, aisleWidthFt = 24 } = input;
  if (!Number.isFinite(ftPerUnit) || ftPerUnit <= 0 || !Number.isFinite(aisleWidthFt) || aisleWidthFt <= 0) return null;
  const modeled = mappedFrontage != null && mappedFrontage.length >= 2;
  const blocked = elements.filter(e => e.type === 'building' || e.properties?.closed === true || e.properties?.parkingExcluded === true)
    .map(ringOf).filter((r): r is Ring => r != null);
  const blockedPolygons = blocked.map(polygon);
  const driveElements = elements.filter(e => e.type === 'circulation' && e.properties?.closed !== true
    && e.properties?.parkingExcluded !== true && e.properties?.schematic !== true && ringOf(e) != null);
  const drives = driveElements.map(ringOf) as Ring[];
  // the drive as drawn, holes included: a loop round an island of stalls is paved round the island, not over it
  const driveShapes = driveElements.map(e => (e.geometry.coordinates as Ring[]).filter(r => Array.isArray(r) && r.length >= 4).map(r => r as Point[]) as Polygon);
  const eps = 0.02 / (ftPerUnit ** 2);
  // an aisle pad short of the drawn pavement by no more than the drawing's precision along its front (1011 21st Ave N:
  // 0.2 to 0.3 sq ft of each 216 sq ft pad, a third of an inch, failed every stall on three bays)
  const precision = DRAWING_PRECISION_FT / ftPerUnit;
  // Do not route through a closed or obstructed approach. Keep the local aisle
  // calculation separate so it can still describe parking with no street tie.
  const connected = modeled ? connectedDrives(drives.filter(r => !blockedPolygons.some(
    b => area(intersection(polygon(r),b)) > eps)), mappedFrontage,ftPerUnit) : [];
  const pavement = (rings: Ring[]) => {
    const [first, ...rest] = rings.map(r => driveShapes[drives.indexOf(r)] ?? polygon(r));
    if (!first) return [];
    const merged = union(first, ...rest);
    return blockedPolygons.length ? difference(merged, ...blockedPolygons) : merged;
  };
  const stallBoxes = takeoff.receipts.map(s => box(s.footprint));
  const colliding = new Set<number>();
  const order = stallBoxes.map((_, i) => i).sort((a,b) => stallBoxes[a]![0]! - stallBoxes[b]![0]!);
  for (let k = 0; k < order.length; k++) {
    const i = order[k]!;
    for (let a = k + 1; a < order.length; a++) {
      const j = order[a]!;
      if (stallBoxes[j]![0]! >= stallBoxes[i]![2]!) break;
      if (overlaps(stallBoxes[i]!,stallBoxes[j]!) && area(intersection(
        polygon(takeoff.receipts[i]!.footprint), polygon(takeoff.receipts[j]!.footprint))) > eps) {
        colliding.add(i);
        colliding.add(j);
      }
    }
  }
  const localPavement = pavement(drives);
  const tracedPavement = pavement(connected);
  const receipts = takeoff.receipts.map((stall,i) => {
    const reasons: Exclusion[] = [];
    const p = polygon(stall.footprint);
    const [a,b,c,d] = stall.footprint as [Point,Point,Point,Point];
    if (Math.min(distance(a,b), distance(c,d)) * ftPerUnit < 8.99
      || Math.min(distance(a,d), distance(b,c)) * ftPerUnit < 17.99) reasons.push('stall-size');
    if (area(difference(p, polygon(parcel))) > eps) reasons.push('outside-envelope');
    if (blockedPolygons.some(b => area(intersection(p,b)) > eps)) reasons.push('blocked');
    if (colliding.has(i)) reasons.push('overlapping-stall');
    const aislePads = stall.fronts.map(([u,v]) => {
      const mx = (u[0] + v[0]) / 2, my = (u[1] + v[1]) / 2;
      const dx = mx - stall.center[0], dy = my - stall.center[1];
      const scale = aisleWidthFt / (ftPerUnit * (Math.hypot(dx,dy) || 1));
      const offset = ([x,y]: Point): Point => [x + dx * scale, y + dy * scale];
      return polygon([u,v,offset(v),offset(u),u]);
    });
    const covered = (pads: Polygon[], surface: MultiPolygon) =>
      !!surface.length && pads.some(pad => area(difference(pad,surface)) <= Math.max(eps, distance(pad[0]![0]!, pad[0]![1]!) * precision));
    const clearAisle = covered(aislePads,localPavement);
    // how much of the clear aisle in front of the stall is not paved, sq ft (the better front of a single row)
    const aisleShortSf = aislePads.length
      ? Math.round(Math.min(...aislePads.map(pad => localPavement.length ? area(difference(pad,localPavement)) : area([pad]))) * ftPerUnit ** 2 * 10) / 10
      : null;
    if (!clearAisle) reasons.push('aisle-clearance');
    const geometryPass = !reasons.length;
    const reachesMappedFrontage = modeled ? covered(aislePads,tracedPavement) : null;
    if (!modeled) reasons.push('frontage-unknown');
    else if (!reachesMappedFrontage) reasons.push('no-drawn-street-path');
    return { id:stall.id, bayId:stall.bayId, footprint:stall.footprint, geometryPass, reachesMappedFrontage,
      eligible: geometryPass && reachesMappedFrontage === true, reasons, aisleShortSf };
  });
  return { receipts, connected, aisleWidthFt, frontage: modeled ? 'mapped-model' as const : 'unknown' as const,
    geometryPass: receipts.filter(r => r.geometryPass).length,
    eligible: modeled ? receipts.filter(r => r.eligible).length : null };
}
