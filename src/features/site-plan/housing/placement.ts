import polygonClipping from 'polygon-clipping';
import { measuredHeatedSf } from './measuredArea';
import type { Element } from '../../../engine/types';
import { isMappedAlley } from '../scene/mappedAlley';
import { createGroundFrame, type GroundFrame } from '../scene/frame';
import { type HomeDesign, type Point, type Rect, type Face } from './originalDesigns';
import { bounds, corners, designBounds, doorAnchors, floorArea, floorBase, normal, program, roofHeight } from './drawings';
import { isMappedHomeExclusion, lotGeometry } from './lotFit';
import { portfolioMeasurement } from './portfolioMeasurement';
import { authoredHomeName, authoredHomeRevision } from '../scene/homeRenderIdentity';

type Ring = Point[];
type Poly = Ring[];
type Region = polygonClipping.MultiPolygon;
export interface HomePlacement {
  elements: Element[];
  name: string;
  house: string;
  basis: string;
  /** Positive evidence for separately issuing an exact lot-fit verdict. */
  evidence?: {
    setbacksRecorded: boolean;
    frontageRecorded: boolean;
    heightRecorded: boolean;
    siteBoundaryChecked: boolean;
  };
}
/**
 * The check that turned a home back, with its numbers where it has them (owner, 12-10: "it feels very clunky": every
 * refusal was one sentence, "No full-size placement cleared the available footprint, setbacks and mapped approaches").
 * `needFt` is what the home takes, `haveFt` what the lot leaves.
 */
export interface FitCheck {
  kind: 'width' | 'depth' | 'outline' | 'height' | 'stories' | 'alley' | 'boundary' | 'overlap' | 'driveway' | 'parking' | 'walk';
  needFt?: number;
  haveFt?: number;
}
export type FitResult = { placement: HomePlacement; reason?: never; check?: never } | { placement?: never; reason: string; check?: FitCheck };
const add = (p: Point, q: Point): Point => [p[0] + q[0], p[1] + q[1]];
const scale = (p: Point, s: number): Point => [p[0] * s, p[1] * s];
const diff = (p: Point, q: Point): Point => [p[0] - q[0], p[1] - q[1]];
const dot = (p: Point, q: Point) => p[0] * q[0] + p[1] * q[1];
const dist = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const left = ([x, y]: Point): Point => [-y, x];
const unit = (p: Point): Point => scale(p, 1 / (Math.hypot(...p) || 1));
const closed = (pts: Ring): Ring => [...pts, pts[0]!];
const rect = (r: Rect): Poly => [closed(corners(r))];
const mean = (r: Ring): Point => scale(r.slice(0, -1).reduce(add, [0, 0]), 1 / (r.length - 1));
function nearest(p: Point, a: Point, b: Point): Point {
  const edge = diff(b, a);
  return add(a, scale(edge, Math.max(0, Math.min(1, dot(diff(p, a), edge) / (dot(edge, edge) || 1)))));
}
function closest(p: Point, polys: Poly[]) {
  let point: Point = p,
    distance = Infinity;
  for (const poly of polys)
    for (const ring of poly)
      for (let i = 1; i < ring.length; i++) {
        const q = nearest(p, ring[i - 1]!, ring[i]!),
          d = dist(p, q);
        if (d < distance) {
          distance = d;
          point = q;
        }
      }
  return { point, distance };
}
const ringArea = (r: Ring) =>
  Math.abs(
    r.reduce((s, p, i) => {
      const q = r[(i + 1) % r.length]!;
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0),
  ) / 2;
const area = (r: Region) =>
  r.reduce((s, p) => s + ringArea(p[0]!) - p.slice(1).reduce((v, h) => v + ringArea(h), 0), 0);
const rounded = new WeakMap<Poly, Poly>();
function snap(poly: Poly): Poly {
  const old = rounded.get(poly);
  if (old) return old;
  const result = poly.map((r) =>
    r.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000] as Point),
  );
  rounded.set(poly, result);
  return result;
}
const boxes = new WeakMap<Poly, [number, number, number, number]>();
function box(p: Poly) {
  const cached = boxes.get(p);
  if (cached) return cached;
  const r = p[0]!,
    xs = r.map((v) => v[0]),
    ys = r.map((v) => v[1]);
  const b: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  boxes.set(p, b);
  return b;
}
// A rectangle (every authored volume, porch and bay) with a corner at least 1 ft on the far side of another shape's
// boundary already overlaps or leaves it by more than either tolerance: a disk of 1 ft around that corner holds a
// quarter-disk of the rectangle (0.79 sf, over the 0.09 and 0.14 sf tolerances). This settles most candidate
// positions without polygon clipping, which the lot screening otherwise ran thousands of times per lot.
const DEEP_FT = 1;
function rectCorners(poly: Poly): Point[] | null {
  const r = poly.length === 1 ? poly[0]! : null;
  if (!r || r.length !== 5 || dist(r[0]!, r[4]!) > 1e-9) return null;
  const a = diff(r[1]!, r[0]!), b = diff(r[2]!, r[1]!);
  if (Math.hypot(...a) < 2 * DEEP_FT || Math.hypot(...b) < 2 * DEEP_FT || Math.abs(dot(unit(a), unit(b))) > 1e-6) return null;
  return r.slice(0, 4);
}
const deepOutside = (p: Point, limit: Poly) => !inside(p, limit) && closest(p, [limit]).distance >= DEEP_FT;
const deepInside = (p: Point, other: Poly) => inside(p, other) && closest(p, [other]).distance >= DEEP_FT;
// strictly inside the rectangle with corners c (in order)
function inRect(p: Point, c: Point[]) {
  const o = c[0]!, u = diff(c[1]!, o), v = diff(c[3]!, o), q = diff(p, o);
  const a = dot(q, u) / dot(u, u), b = dot(q, v) / dot(v, v);
  return a > 1e-9 && a < 1 - 1e-9 && b > 1e-9 && b < 1 - 1e-9;
}
function crosses(a: Point, b: Point, c: Point, d: Point) {
  const o = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
// Exact for a rectangle against a simple polygon (with holes): its corners are all inside and no vertex of the
// polygon is inside it, so no boundary enters it; or nothing of either lies inside the other and no edges cross.
function vertexIn(c: Point[], poly: Poly) {
  const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return poly.some(r => r.some(q => q[0] > x0 && q[0] < x1 && q[1] > y0 && q[1] < y1 && inRect(q, c)));
}
const rectWithin = (c: Point[], limit: Poly) => c.every(p => inside(p, limit)) && !vertexIn(c, limit);
const rectApart = (c: Point[], other: Poly) => !c.some(p => inside(p, other)) && !vertexIn(c, other) &&
  !other.some(r => r.some((q, i) => i > 0 && c.some((p, j) => crosses(p, c[(j + 1) % 4]!, r[i - 1]!, q))));
function footprintInside(poly: Poly, limit: Poly) {
  const corners = rectCorners(poly);
  if (corners?.some(p => deepOutside(p, limit))) return false;
  if (corners && rectWithin(corners, limit)) return true;
  try {
    return area(polygonClipping.difference(snap(poly), snap(limit))) < 0.09;
  } catch {
    return false;
  }
}
function conflicts(poly: Poly, others: Poly[]) {
  const a = box(poly);
  return others.some((p) => {
    const b = box(p);
    if (a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]) return false;
    const corners = rectCorners(poly);
    if (corners?.some(q => deepInside(q, p))) return true;
    if (corners && rectApart(corners, p)) return false;
    try {
      return area(polygonClipping.intersection(snap(poly), snap(p))) > 0.14;
    } catch {
      return true;
    }
  });
}
function segmentRect(a: Point, b: Point, width: number): Poly {
  const side = scale(left(unit(diff(b, a))), width / 2);
  return [closed([add(a, side), add(b, side), diff(b, side), diff(a, side)])];
}
function inside(p: Point, poly: Poly) {
  return poly.reduce((val, ring) => {
    let hit = false;
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!,
        b = ring[i]!;
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit ? !val : val;
  }, false);
}
function rayDistance(start: Point, direction: Point, pavement: Poly[], limit: number): number | null {
  // Both wheel tracks must meet the same paved polygon; the caller checks the whole route.
  if (pavement.some((p) => inside(start, p))) return 0;
  const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
  let best = Infinity;
  for (const poly of pavement)
    for (const ring of poly)
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1]!,
          edge = diff(ring[i]!, a),
          den = cross(direction, edge);
        if (Math.abs(den) < 1e-7) continue;
        const gap = diff(a, start),
          t = cross(gap, edge) / den,
          u = cross(gap, direction) / den;
        if (t >= 0 && t <= limit && u >= 0 && u <= 1) best = Math.min(best, t);
      }
  return Number.isFinite(best) ? best : null;
}
function groundRegions(geometry: Element['geometry'] | null | undefined, fr: GroundFrame): Poly[] {
  const g = geometry as unknown as { type?: string; coordinates?: unknown } | undefined;
  const raw = g?.type === 'MultiPolygon' ? g.coordinates : g?.type === 'Polygon' ? [g.coordinates] : [];
  if (!Array.isArray(raw)) return [];
  if (!raw.every(poly => Array.isArray(poly) && poly.length && poly.every(r => Array.isArray(r) && r.length >= 3 &&
    r.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))))) return [];
  return raw.map(poly =>
    (poly as number[][][]).map(r => {
      const ring = r.map((p: number[]) => fr.toFeet(p));
      return dist(ring[0]!, ring[ring.length - 1]!) < 1e-6 ? ring : closed(ring);
    }));
}
/** Where the line v = t crosses the region, as runs along u (the region already in the home's own axes). */
function runsAt(polys: Poly[], t: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const poly of polys) {
    const xs: number[] = [];
    for (const ring of poly)
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1]!, b = ring[i]!;
        if (a[1] > t !== b[1] > t) xs.push(a[0] + ((b[0] - a[0]) * (t - a[1])) / (b[1] - a[1]));
      }
    xs.sort((p, q) => p - q);
    for (let i = 1; i < xs.length; i += 2) out.push([xs[i - 1]!, xs[i]!]);
  }
  return out;
}
const shared = (a: Array<[number, number]>, b: Array<[number, number]>) =>
  a.flatMap(([a0, a1]) => b.flatMap(([b0, b1]): Array<[number, number]> => (Math.min(a1, b1) > Math.max(a0, b0) ? [[Math.max(a0, b0), Math.min(a1, b1)]] : [])));
/**
 * The widest clear run along `u` that a region holds across a band `band` ft deep along `v`, for the best such band, in
 * ft: the width a lot leaves a home of that depth. On a rectangular lot it is the lot width less both side setbacks; on a
 * pie lot it is the width where the home would have to sit, not the width at the lot's widest.
 */
export function clearRun(region: Poly[], u: Point, v: Point, band: number): number {
  const polys = region.map(poly => poly.map(r => r.map((p): Point => [dot(p, u), dot(p, v)])));
  const vs = polys.flatMap(poly => (poly[0] ?? []).map(p => p[1]));
  if (!vs.length) return 0;
  const lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi - lo < band) return 0;
  // A band is tried every 0.5 ft, and the region is read across it at each whole foot inside it. Those lines fall on one
  // 0.5 ft grid, so each is cut once and a band's lines are joined from two stored runs. Cutting every line afresh for
  // every band took up to 19 s for one refusal on a long lot with a curved street line (4830 Brittany Park, 540 points).
  const STEP = 0.5, last = hi - band;
  const inner = Math.ceil(band) - 1; // the whole feet strictly inside the band
  const widest = (t: number, inside: Array<[number, number]> | null): number => {
    let run = runsAt(polys, t + 0.01);
    if (inside && run.length) run = shared(run, inside);
    if (run.length) run = shared(run, runsAt(polys, t + band - 0.01));
    return run.reduce((w, [a, b]) => Math.max(w, b - a), 0);
  };
  let best = 0;
  let bands = 0; // the bands that start on the grid, short of the last one
  while (lo + bands * STEP < last) bands++;
  // a band starting at grid line k reads lines k + 2, k + 4, ...: the even and the odd lines are two separate rows
  for (let parity = 0; parity < 2 && inner > 0; parity++) {
    const starts = Math.ceil((bands - parity) / 2); // bands k = parity + 2q, q = 0 .. starts - 1
    if (starts <= 0) continue;
    const row = Array.from({ length: starts + inner }, (_, m) => runsAt(polys, lo + (parity + 2 * m) * STEP));
    // the lines q + 1 .. q + inner, joined: in blocks of `inner`, what a block shares from its start up to each line
    // and from each line to its end; a band is the tail of one block and the head of the next
    const head = row.slice(), tail = row.slice();
    for (let m = 1; m < row.length; m++) if (m % inner) head[m] = shared(head[m - 1]!, row[m]!);
    for (let m = row.length - 2; m >= 0; m--) if ((m + 1) % inner) tail[m] = shared(row[m]!, tail[m + 1]!);
    for (let q = 0; q < starts; q++)
      best = Math.max(best, widest(lo + (parity + 2 * q) * STEP, inner === 1 ? row[q + 1]! : shared(tail[q + 1]!, head[q + inner]!)));
  }
  if (inner <= 0) for (let k = 0; k < bands; k++) best = Math.max(best, widest(lo + k * STEP, null));
  // the last band sits against the far edge, off the grid: its lines are cut for it alone
  let inside: Array<[number, number]> | null = null;
  for (let d = 1; d < band; d += 1) inside = inside ? shared(inside, runsAt(polys, last + d)) : runsAt(polys, last + d);
  return Math.max(best, widest(last, inside));
}
const ft1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
/** How close the fine search brings a home to a setback line, a neighbour's edge or the street: 1/32 ft. */
const HUG_FT = 1 / 32;
/** The most positions the fine pass checks in full for one way of facing the street and one hand. */
const FINE_TRIES = 160;
/**
 * Where a home's outline box, `x0..x1` across and `y0..y1` deep in its own axes, sits wholly inside a region, as origins
 * (U, V) in the region's (u, v) frame (u along the home's width, v front to back). The coarse search steps 4 ft about the
 * engine's pad, so a home with less than 4 ft to spare could be refused where it fits (2400 W Heiman St, Lot 1: Station
 * Creek and Gladeview, "Fits by the numbers ... but no position tried held it"). This reads the region exactly: for each
 * depth V (every 2 ft, both ends, and each edge where the room opens or closes, found to 1/32 ft), the runs the region
 * holds across the whole band the home spans, and from each run the positions against either side line and the one
 * nearest the pad's centre. Every candidate is still checked by the placer like any other position.
 */
export function outlineOrigins(
  region: Poly[], u: Point, v: Point, [x0, x1, y0, y1]: [number, number, number, number], centreU: number,
): Point[] {
  const polys = region.map(poly => poly.map(r => r.map((p): Point => [dot(p, u), dot(p, v)])));
  const vs = polys.flatMap(poly => poly.flatMap(r => r.map(p => p[1])));
  if (!vs.length) return [];
  const w = x1 - x0, lo = Math.min(...vs) - y0, hi = Math.max(...vs) - y1;
  if (hi < lo) return [];
  const E = 1e-4;
  // the runs across the band at depth V: exact for straight edges, read at both ends and either side of every vertex in it
  const runsFor = (V: number): Array<[number, number]> => {
    const a = V + y0, b = V + y1;
    const lines = [a + E, b - E, ...vs.filter(t => t > a + E && t < b - E).flatMap(t => [t - E, t + E])];
    let run: Array<[number, number]> | null = null;
    for (const t of lines) {
      const r = runsAt(polys, t);
      run = run ? shared(run, r) : r;
      if (!run.length) return [];
    }
    return (run ?? []).filter(([p, q]) => q - p >= w + 2 * HUG_FT);
  };
  const fits = (V: number) => runsFor(V).length > 0;
  const Vs = new Set<number>([lo + HUG_FT, hi - HUG_FT]);
  const steps = Math.min(400, Math.ceil((hi - lo) / 2));
  let prevV: number | null = null, prevFit = false;
  for (let k = 0; k <= steps; k++) {
    const V = steps ? lo + ((hi - lo) * k) / steps : lo;
    const ok = fits(V);
    if (ok) Vs.add(V);
    // where the room opens or closes between two samples: halve the step down to 1/32 ft
    if (prevV != null && ok !== prevFit) {
      let [p, q] = ok ? [prevV, V] : [V, prevV]; // p: no room, q: room
      while (Math.abs(q - p) > HUG_FT) { const m = (p + q) / 2; if (fits(m)) q = m; else p = m; }
      Vs.add(q);
    }
    prevV = V; prevFit = ok;
  }
  const out: Point[] = [];
  for (const V of Vs)
    for (const [p, q] of runsFor(V)) {
      const from = p - x0 + HUG_FT, to = q - x1 - HUG_FT;
      for (const U of [from, to, Math.max(from, Math.min(to, centreU))])
        if (!out.some(o => Math.abs(o[0] - U) < 0.01 && Math.abs(o[1] - V) < 0.01)) out.push([U, V]);
    }
  return out;
}
/** What a home takes against what the lot leaves, to a tenth of a foot; to a hundredth where a tenth would print the two
 *  alike ("45.17 ft wide, 45.13 ft available"). */
const against = (need: number, have: number): [string, string] =>
  ft1(need) === ft1(have) ? [need.toFixed(2), have.toFixed(2)] : [ft1(need), ft1(have)];
/** The least a home may overhang what the lot leaves and still be turned back: the placer allows 0.09 sq ft outside. */
const MISS_FT = 0.005;
/** How far a trial position got before a check turned it back, in the order the checks run. */
const TURN = { none: 0, outline: 1, boundary: 2, overlap: 3, driveway: 4, parking: 5, walk: 6 } as const;
type Turn = (typeof TURN)[keyof typeof TURN];
const setbackValues = (s: unknown): Record<'front' | 'rear' | 'side', number> | null => {
  if (!s || typeof s !== 'object') return null;
  const x = s as Record<string, number>;
  return ['front', 'rear', 'side'].every((k) => Number.isFinite(x[k]) && x[k]! >= 0)
    ? { front: x.front!, rear: x.rear!, side: x.side! }
    : null;
};
/**
 * The pad the engine drew for a lot, kept on the house once a home stands on it. Every fit on the lot starts from this
 * pad, whatever stands there now (owner, 12-10: "Look at the function of the single-family home selection and UI/UX -- it
 * feels very clunky"). 2400 W Heiman St: the starter placed Dogwood Craftsman on lots 20, 22 and 24 and Station Creek on
 * lot 33 from the engine's pads; the lot's own fit list then searched from the placed home's footprint, a different
 * centre and a different set of trial positions, and refused the home that was standing on the lot.
 */
export function enginePadOf(house: Element): Element['geometry'] | null {
  const rings = house.properties.homeEnginePad3857;
  return Array.isArray(rings) && rings.length > 0 && Array.isArray(rings[0]) ? { type: 'Polygon', coordinates: rings as number[][][] } : null;
}
export const residentialHomes = (elements: Element[]) =>
  elements.filter(
    (e) =>
      e.type === 'building' && (e.properties.house || e.properties.singleFamilyHouse || e.properties.townhome),
  );
export function placeHome(
  h: HomeDesign,
  selected: Element,
  elements: Element[],
  siteBoundary?: Element['geometry'] | null,
  maxHeightFt?: number | null,
  /** the limit in stories, where the district states one (Metro Nashville R6: 3 stories): the starter and the lot's
   *  fit list screen by it alike */
  maxStories?: number | null,
): FitResult {
  if (maxHeightFt != null && maxHeightFt > 0 && roofHeight(h) > maxHeightFt)
    return { reason: `The roof height is ${ft1(roofHeight(h))} ft; the recorded limit is ${Number(maxHeightFt.toFixed(2))} ft.`, check: { kind: 'height', needFt: roofHeight(h), haveFt: maxHeightFt } };
  if (maxStories != null && maxStories > 0 && h.levels.length > maxStories)
    return { reason: `The home has ${h.levels.length} stories; the recorded limit is ${maxStories}.`, check: { kind: 'stories' } };
  try {
    // a garage home first gets its own driveway straight to the street (or, with no mapped street, to the frontage),
    // in place of the engine's driveway for the lot; when that finds no fit (a deep flag or access-strip lot), the
    // house may still drive onto the engine's own driveway as before
    const direct = fitHome(h, selected, elements, siteBoundary, maxHeightFt, true);
    if (direct.placement || !directTried.has(direct)) return direct;
    // (its refusal is not the one reported, so it is not worked out)
    const viaStub = fitHome(h, selected, elements, siteBoundary, maxHeightFt, false, true);
    return viaStub.placement ? viaStub : direct;
  } catch {
    return {
      reason: 'The geometry could not be checked reliably for this house. The original scheme is available.',
    };
  }
}
const directTried = new WeakSet<FitResult>();
function fitHome(
  h: HomeDesign,
  selected: Element,
  elements: Element[],
  siteBoundary?: Element['geometry'] | null,
  maxHeightFt?: number | null,
  directPass = false,
  /** true: a refusal from this pass is discarded by the caller, so its reason is not measured */
  unreported = false,
): FitResult {
  if (Boolean(selected.properties.townhome) !== Boolean(h.attached))
    return { reason: h.attached ? 'Choose an attached row home.' : 'Choose a detached house lot.' };
  // Preserve old placements without inferring a rear alley for new studies.
  const requiresAlley = (h.exteriorAsset != null && h.parking === 'rear') || !!h.rearLoadPrecedent || h.exteriorDetail?.pilot === 'row' ||
    (h.parking === 'rear' && !!h.exteriorDetail?.envelopeFinish);
  // Most detached schemes have no alley. Avoid projecting the whole plan for each rear-load candidate.
  if (requiresAlley && !elements.some(isMappedAlley))
    return { reason: 'The rear garage needs a separately mapped alley.', check: { kind: 'alley' } };
  // the engine's pad for the lot when a home already stands on it (enginePadOf), else the footprint drawn
  const padGeometry = enginePadOf(selected) ?? selected.geometry;
  const first = padGeometry.coordinates[0]?.[0];
  if (!first || !Number.isFinite(first[0]) || !Number.isFinite(first[1])) return { reason: 'The house has no placed footprint.' };
  const frame = createGroundFrame(first[0]!, first[1]!);
  const pads = groundRegions(padGeometry, frame);
  const pad = pads[0];
  if (!pad || pads.length !== 1) return { reason: 'The accepted house pad is not a single valid footprint.' };
  const centre = mean(pad[0]!);
  const local = elements.flatMap(el => groundRegions(el.geometry, frame).map(poly => ({ el, poly })));
  if (elements.some(el => isMappedHomeExclusion(el) && !local.some(p => p.el.id === el.id))) {
    return { reason: 'A mapped no-build area or easement could not be checked reliably.' };
  }
  const isLot = (el: Element) => el.type !== 'building' && (/(^|[-:])lot-\d+$/.test(el.id) || /^Lot\s+\d+$/i.test(el.name));
  const lot = local.find(({ el }) => isLot(el) && el.id === selected.properties.lotId) ??
    local.find(({ el, poly }) => isLot(el) && inside(centre, poly));
  const setbacks = setbackValues(lot?.el.properties.homeSetbacksFt);
  if (lot && local.filter(p => p.el.id === lot.el.id).length !== 1) {
    return { reason: 'The drawn lot has disconnected parts. Resolve the target buildable lot first.' };
  }
  const frontage = lot && lot.el.properties.homeFrontage3857 ? lotGeometry(lot.el, [], setbacks ?? { front: 0, side: 0, rear: 0 }) : null;
  const recordedFront = frontage?.frontSource === 'recorded' && frontage.frontEdge != null
    ? [frontage.ringFt[frontage.frontEdge]!, frontage.ringFt[(frontage.frontEdge + 1) % frontage.ringFt.length]!]
        .map(p => frame.toFeet(frontage.frame.fromFeet(p)))
    : null;
  const driveRegions = local
    .filter(({ el }) => el.name === 'Driveway' || el.properties.kind === 'driveway')
  const drives = driveRegions.map(o => o.poly);
  const pavedWays = local.filter(
    ({ el }) =>
      el.type === 'road' ||
      // a house's own stoop, walk or drive is not a street
      (el.type === 'circulation' && !/walk|sidewalk|driveway|stoop/i.test(el.name) && el.properties.kind !== 'walk' && el.properties.kind !== 'driveway') ||
      el.type === 'parking-aisle',
  );
  const mappedStreets = pavedWays.map((o) => o.poly);
  let rearLanes: Poly[] = [];
  let rearLoadFrontStreets: Poly[] = [];
  if (requiresAlley) {
    rearLoadFrontStreets = pavedWays
      .filter(({ el }) => !isMappedAlley(el) && (el.type === 'road' || /street|mews|private lane/i.test(el.name)))
      .map((o) => o.poly);
    if (!rearLoadFrontStreets.length) return { reason: 'A separate mapped front street is needed for this rear-load study.' };
    const alleys = pavedWays.filter(({ el }) => isMappedAlley(el)).map((o) => o.poly);
    if (!alleys.length) return { reason: 'The rear garage needs a separately mapped alley.', check: { kind: 'alley' } };
    // Check connected pavement in the drawn scheme, not legal access, turning radius or grade.
    const reaches = (a: Poly, b: Poly) =>
      area(polygonClipping.intersection(a, b)) > 0.01 ||
      a[0]!.some((p) => closest(p, [b]).distance <= 0.06) ||
      b[0]!.some((p) => closest(p, [a]).distance <= 0.06);
    const connectedWays = new Set(rearLoadFrontStreets);
    for (const pavement of connectedWays)
      for (const other of mappedStreets)
        if (!connectedWays.has(other) && reaches(pavement, other)) connectedWays.add(other);
    rearLanes = alleys.filter((lane) => connectedWays.has(lane));
    if (!rearLanes.length) return { reason: 'No drawn alley connects to the street for this rear-load study.', check: { kind: 'alley' } };
  }
  const walks = local.filter(({ el }) => /^(walk|sidewalk|footpath|stoop)/i.test(el.name)).map((o) => o.poly);
  const accessBands = local
    .filter(
      ({ el }) => el.properties.kind === 'row' || el.name === 'Access easement' || el.name === 'Right-of-way',
    )
    .map((o) => o.poly);
  const sites = groundRegions(siteBoundary, frame);
  const site = sites.find(p => inside(centre, p)) ?? (sites.length === 1 ? sites[0] : null);
  if (siteBoundary && !site) return { reason: 'The target lot could not be attributed to the supplied site boundary.' };
  if (!lot && !site) return { reason: 'A parcel or lot boundary is needed to check the porch and approaches.' };
  // Frontage lots with no new street (Brittany Park, Nashboro): pave/street geometry is empty,
  // but each lot still has a driveway that meets the parcel edge at the public street. Treat
  // those edge-meeting drives as the mapped vehicle approach so fit is not blocked wholesale.
  const FRONTAGE_TOUCH_FT = 1.25;
  const frontageApproaches =
    !mappedStreets.length && site
      ? drives.filter((d) => d[0]!.some((p) => closest(p, [site]).distance < FRONTAGE_TOUCH_FT))
      : [];
  // On such a lot the approach is the street frontage itself, not the engine's short stub: a garage wider than the
  // stub could never land both wheel tracks on it, so only narrow one-car designs fitted, and their new driveway met
  // the stub at an angle (3004 Brightwood Ave, owner 12-04: "two straight driveways trying to meet ... instead of one
  // driveway that's contiguous with proper road frontage"). The parcel edges the stub meets become the vehicle
  // surface, the house's own driveway runs straight to them, and the stub for this lot is replaced.
  const frontageBands: Poly[] = [];
  const garageHome = !h.attached && !requiresAlley && doorAnchors(h).some(a => a.kind === 'garage');
  if (directPass && garageHome && !mappedStreets.length && frontageApproaches.length && site) {
    const ring = site[0]!;
    const ap = frontageApproaches.flatMap(d => d[0]!);
    const near = [Math.min(...ap.map(p => p[0])) - 2, Math.min(...ap.map(p => p[1])) - 2, Math.max(...ap.map(p => p[0])) + 2, Math.max(...ap.map(p => p[1])) + 2];
    const signed = ring.reduce((s, a, i) => { const b = ring[(i + 1) % ring.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!, b = ring[i]!;
      if (dist(a, b) < 1) continue;
      if (Math.max(a[0], b[0]) < near[0] || Math.min(a[0], b[0]) > near[2] || Math.max(a[1], b[1]) < near[1] || Math.min(a[1], b[1]) > near[3]) continue;
      if (!frontageApproaches.some(d => d[0]!.some(p => dist(p, nearest(p, a, b)) < FRONTAGE_TOUCH_FT))) continue;
      const along = unit(diff(b, a)), out = scale(left(along), signed >= 0 ? -1 : 1);
      const a2 = diff(a, scale(along, 2)), b2 = add(b, scale(along, 2));
      frontageBands.push([closed([a2, b2, add(b2, scale(out, 24)), add(a2, scale(out, 24))])]);
    }
  }
  const streets = mappedStreets.length ? mappedStreets : frontageBands.length ? frontageBands : frontageApproaches;
  // On mapped streets too (667753, a 114-lot loop plan: 74 lots got no home), the engine's driveway is drawn for its own
  // narrow pad; a wider house either sat across it or met it at an angle. The direct pass gives the house its own
  // straight driveway to the street instead.
  const direct = directPass && garageHome && (mappedStreets.length > 0 || frontageBands.length > 0);
  if (!streets.length) return { reason: 'The scheme has no mapped vehicle approach for a driveway check.' };
  const frontStreets = requiresAlley ? rearLoadFrontStreets : streets;
  // The engine draws each lot 0.5 ft back from the street right-of-way (667753: every lot), so a driveway or walk
  // from the house to the street crossed a sliver outside both and was refused; only homes that could ride onto the
  // engine's own driveway (which bridges it) fitted. A lot edge within a foot of the right-of-way or a street gets a
  // 1-ft seam the approaches may cross. The parcel's own frontage gets one too: its street edge can bow past the engine's
  // straight lot line (3004 Brightwood Ave: 1.4 ft at a mid-frontage corner), and a driveway to it was refused, so the
  // house fell back onto the engine's stub and the drive was drawn in two pieces.
  const seams: Poly[] = [];
  if (lot) {
    const ring = lot.poly[0]!, ways = [...accessBands, ...mappedStreets, ...frontageBands];
    const signed = ring.reduce((s, a, i) => { const b = ring[(i + 1) % ring.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
    if (ways.length) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!, b = ring[i]!;
      if (dist(a, b) < 0.5 || closest(scale(add(a, b), 0.5), ways).distance > 1.5) continue;
      const out = scale(left(unit(diff(b, a))), signed >= 0 ? -1.55 : 1.55);
      seams.push([closed([a, b, add(b, out), add(a, out)])]);
    }
  }
  const routeLimit = lot ? polygonClipping.union(snap(lot.poly), ...accessBands.map(snap), ...seams.map(snap)) : site ? [site] : null;
  const allParts = local
    .filter(
      ({ el }) =>
        el.id !== selected.id &&
        (el.type === 'building' ||
          el.type === 'greenspace' ||
          isMappedHomeExclusion(el)),
    )
    .map((o) => o.poly);
  // A recorded access band may carry an approach, but never a house volume.
  const routeObstacles = allParts.filter(p => !accessBands.includes(p));
  const lotNumber = /(?:lot-|:)(\d+)$/.exec(lot?.el.id ?? '')?.[1];
  const ownerDrive = driveRegions
    .filter(({ el }) => {
      const owner = el.properties.lotId ?? el.properties.forLot;
      return owner == null || (lot && (String(owner) === lot.el.id || String(owner) === lotNumber));
    })
    .map(({ el, poly: d }) => ({ el, d, near: closest(centre, [d]).distance, recorded: (el.properties.lotId ?? el.properties.forLot) != null }))
    .sort((a, b) => Number(b.recorded) - Number(a.recorded) || a.near - b.near)[0];
  // in frontage mode the lot's stub is replaced by the house's own driveway to the frontage
  const replacedDrive = direct && ownerDrive && ownerDrive.near < 55 ? ownerDrive : null;
  const own = ownerDrive && ownerDrive.near < 55 && !replacedDrive ? ownerDrive.d : null;
  const keptDrives = replacedDrive ? drives.filter(d => d !== replacedDrive.d) : drives;
  // A driveway ending in isolation cannot establish vehicle access.
  const connected =
    own &&
    (streets.some((street) => area(polygonClipping.intersection(own, street)) > 0.01) ||
      own[0]!.some((p) => closest(p, streets).distance < 1.25));
  const vehicle = requiresAlley ? rearLanes : [...(connected && own ? [own] : []), ...streets];
  const approach = closest(centre, requiresAlley ? rearLanes : streets).point;
  const toward = unit(diff(approach, centre)),
    outer = lot?.poly[0];
  const edgeBands: Poly[] = [];
  if (outer && setbacks) {
    const lotMid = mean(outer),
      roadNormal = unit(diff(closest(lotMid, recordedFront ? [[closed(recordedFront)]] : frontStreets).point, lotMid));
    const signed = outer.reduce((s, a, i) => {
      const b = outer[(i + 1) % outer.length]!;
      return s + a[0] * b[1] - b[0] * a[1];
    }, 0);
    for (let i = 1; i < outer.length; i++) {
      const a = outer[i - 1]!,
        b = outer[i]!,
        insideN = scale(left(unit(diff(b, a))), signed >= 0 ? 1 : -1);
      const facing = -dot(insideN, roadNormal),
        setback = facing > 0.55 ? setbacks.front : facing < -0.55 ? setbacks.rear : setbacks.side;
      if (setback > 0)
        edgeBands.push([closed([a, b, add(b, scale(insideN, setback)), add(a, scale(insideN, setback))])]);
    }
  }
  const axes: Point[] = [];
  for (const ring of [pad[0]!, ...(outer ? [outer] : [])])
    for (let i = 1; i < ring.length; i++) {
      if (dist(ring[i]!, ring[i - 1]!) < 7) continue;
      const v = unit(diff(ring[i]!, ring[i - 1]!));
      for (const a of [v, scale(v, -1), left(v), scale(left(v), -1)])
        if (!axes.some((q) => dot(a, q) > 0.998)) axes.push(a);
    }
  const anchors = doorAnchors(h),
    entry = anchors.find((a) => a.kind === 'entry')!,
    garages = anchors.filter((a) => a.kind === 'garage');
  const serviceFace = garages[0]?.face ?? 'front',
    orientation = h.exteriorAsset?.court ? h.exteriorAsset.court.driveFace ?? entry.face : h.attached ? 'back' : serviceFace;
  const [bx, by, bw, bd] = designBounds(h);
  // The recorded hand applies to the fit transform, not just the rendered mesh.
  const recordedType = selected.properties.recordedType;
  const recordedReflected = selected.properties.hand === 'reversed' &&
    ((recordedType === 'E' && h.id === 'tn-west-heiman-e2-study-v1') ||
      (recordedType === 'F' && h.id === 'tn-west-heiman-f2-study-v1') ||
      (recordedType === 'A' && h.lanesPhotoFacade === 'A') ||
      (recordedType === 'G' && h.lanesPhotoFacade === 'G'));
  // A builder flips a plan to suit the lot. On a frontage lot whose street edge is narrower than the buildable land
  // behind it, the garage must sit on the side the frontage is on (3004 Brightwood Ave: a 53-ft frontage on a wedge
  // lot), so the reversed hand is tried when the drawn hand finds no fit. A recorded hand is never flipped.
  const hands = direct && selected.properties.hand == null && !h.attached ? [recordedReflected, !recordedReflected] : [recordedReflected];
  const mainPolys = h.volumes.filter((v) => v.first === 0).map((v) => rect(v.rect));
  const union = polygonClipping
    .union(mainPolys[0]!, ...mainPolys.slice(1))
    .sort((a, b) => ringArea(b[0]!) - ringArea(a[0]!));
  const positions = [0, -4, 4, -8, 8, -12, 12];
  const depthPositions = [...positions, -16, 16, -20, 20, -24, 24];
  // The check that turned back the position that got furthest is the one the refusal names: a home too wide for the lot
  // never gets past its outline; one that fits the lot and meets a neighbour is turned back there.
  const partOwner = new Map<Poly, Element>(local.map(o => [o.poly, o.el]));
  const nameOf = (part: Poly | undefined): string => {
    const el = part ? partOwner.get(part) : undefined;
    return !el ? 'the street' : el.type === 'building' ? 'the home next door'
      : el.type === 'road' || el.type === 'circulation' || el.type === 'parking-aisle' ? 'the street'
      : el.name ? el.name.charAt(0).toLowerCase() + el.name.slice(1) : 'a no-build area';
  };
  let reached: Turn = TURN.none, reachedNote = '';
  const turned = (stage: Turn, note?: () => string) => {
    if (stage > reached) { reached = stage; reachedNote = note?.() ?? ''; }
  };
  // The fine pass runs only once the 4 ft grid has found no position for the home on any axis or hand: the region the
  // outline must stay inside (the lot less its setbacks, or without a setback record the engine's pad) and the box the
  // outline takes in the home's own axes.
  const fineRegion = (): Poly[] => h.attached || !lot || !setbacks ? [pad]
    : edgeBands.length ? polygonClipping.difference(snap(lot.poly), ...edgeBands.map(snap)) : [lot.poly];
  const fineBox = ((): [number, number, number, number] => {
    const [x, y, w, d] = h.attached || !lot || !setbacks
      ? h.exteriorAsset?.screen ?? bounds([...h.volumes, ...(h.roofBulkhead ? [h.roofBulkhead] : [])].map(v => v.rect))
      : [bx, by, bw, bd];
    return [x, x + w, y, y + d];
  })();
  let fineRegionCache: Poly[] | null = null;
  for (const fine of [false, true]) {
  for (const reflected of hands) {
  const handX = (x: number) => reflected ? 2 * bx + bw - x : x;
  const direction = (axis: Point, face: Face) =>
    add(scale(axis, (reflected ? -1 : 1) * normal[face][0]), scale(left(axis), normal[face][1]));
  axes.sort((a, b) => dot(direction(b, orientation), toward) - dot(direction(a, orientation), toward));
  for (const axis of axes) {
    const depth = left(axis);
    if (dot(direction(axis, orientation), toward) < 0.3) continue;
    const centreOrigin = add(centre, add(scale(axis, -bx - bw / 2), scale(depth, -by - bd / 2)));
    const origins: Point[] = [];
    if (fine) {
      fineRegionCache ??= fineRegion();
      for (const [U, V] of outlineOrigins(fineRegionCache, axis, depth, fineBox, dot(centreOrigin, axis)))
        origins.push(add(scale(axis, U), scale(depth, V)));
    } else if (own && connected && garages.length && !h.attached && !requiresAlley) {
      const g = garages[0]!,
        out = direction(axis, g.face),
        ring = own[0]!.slice(0, -1);
      const start = Math.min(...ring.map((p) => dot(p, out)));
      const end = ring.filter((p) => dot(p, out) < start + 1.5);
      const meet = scale(end.reduce(add, [0, 0]), 1 / end.length);
      const local = add(scale(axis, handX(g.point[0])), scale(depth, g.point[1]));
      for (const gap of [0.25, 2, 5, 9, 13, 18, 24]) origins.push(diff(diff(meet, local), scale(out, gap)));
    }
    if (!fine)
      for (const offsetY of direct ? depthPositions : positions)
        for (const offsetX of positions)
          origins.push(add(centreOrigin, add(scale(axis, offsetX), scale(depth, offsetY))));
    // in the direct pass the house is tried nearest the street first, so it sits at the front setback, not behind it;
    // the fine pass otherwise tries the positions nearest the engine's pad first
    if (direct || fine) {
      const mid = (o: Point) => add(o, add(scale(axis, handX(bx + bw / 2)), scale(depth, by + bd / 2)));
      const keyed = origins.map(o => ({ o, d: direct ? closest(mid(o), frontStreets).distance : dist(o, centreOrigin) }));
      keyed.sort((p, q) => p.d - q.d);
      origins.splice(0, origins.length, ...keyed.slice(0, fine ? FINE_TRIES : keyed.length).map(k => k.o));
    }
    for (const origin of origins) {
      const pt = (p: Point) => add(origin, add(scale(axis, handX(p[0])), scale(depth, p[1])));
      if (recordedFront) {
        const threshold = pt(entry.point);
        const frontTarget = nearest(threshold, recordedFront[0]!, recordedFront[1]!);
        if (dot(direction(axis, h.exteriorAsset?.court?.driveFace ?? entry.face), unit(diff(frontTarget, threshold))) < 0.3) continue;
      }
      const poly = (shape: Poly): Poly => shape.map((r) => r.map(pt));
      const solids = [...h.volumes, ...(h.roofBulkhead ? [h.roofBulkhead] : [])].map(v => poly(rect(v.rect)));
      const accessSolids = h.volumes.filter((v) => floorBase(h, v.first) < 9).map((v) => poly(rect(v.rect)));
      const porches = h.porches.map((p) => poly(rect(p.rect)));
      const projections = [...(h.exteriorBalconies ?? []), ...(h.facadeAwnings ?? [])].map(p => poly(rect(p.rect)));
      const occupied = h.exteriorAsset ? [poly(rect(h.exteriorAsset.screen))] : [...solids, ...porches, ...projections];
      if (h.attached && solids.some((p) => !footprintInside(p, pad))) { turned(TURN.outline); continue; }
      if (lot && setbacks) {
        if (occupied.some((p) => !footprintInside(p, lot.poly) || conflicts(p, edgeBands))) { turned(TURN.outline); continue; }
      } else {
        // Older schemes have no setback record. Restrict new enclosed construction to the accepted pad.
        if ((h.exteriorAsset ? occupied : solids).some((p) => !footprintInside(p, pad))) { turned(TURN.outline); continue; }
        if (lot && [...porches, ...projections].some((p) => !footprintInside(p, lot.poly))) { turned(TURN.outline); continue; }
        if (!lot && !h.attached && porches.some((p) => !footprintInside(p, pad))) { turned(TURN.outline); continue; }
      }
      if (site && occupied.some((p) => !footprintInside(p, site))) { turned(TURN.boundary); continue; }
      if (occupied.some((p) => conflicts(p, [...allParts, ...accessBands, ...streets]))) {
        turned(TURN.overlap, () => nameOf([...allParts, ...accessBands, ...streets].find(o => occupied.some(p => conflicts(p, [o])))));
        continue;
      }
      if ([...accessSolids, ...porches].some((p) => conflicts(p, keptDrives))) { turned(TURN.overlap, () => 'a driveway already drawn'); continue; }
      const paths: Array<{ poly: Poly; kind: 'driveway' | 'walk' | 'pad' | 'court' | 'stoop' }> = [];
      const blocked = (path: Poly) =>
        (routeLimit && area(polygonClipping.difference(path, routeLimit)) > 0.09) ||
        conflicts(path, [...routeObstacles, ...accessSolids]);
      // what a blocked driveway, court or walk runs into, for the refusal
      const crossing = (parts: Poly[]): string => {
        if (routeLimit && parts.some(part => area(polygonClipping.difference(part, routeLimit)) > 0.09)) return 'run outside the lot lines';
        if (parts.some(part => conflicts(part, accessSolids))) return 'run through the home itself';
        const hit = routeObstacles.find(o => parts.some(part => conflicts(part, [o])));
        return `cross ${nameOf(hit)}`;
      };
      const ride = (from: Point, out: Point, width: number, maxReach = 65) => {
        const edges = [-1, 1].map((side) => add(from, scale(left(out), side * (width / 2 - 0.35))));
        let reach = Infinity;
        for (const surface of vehicle) {
          const gaps = edges.map((p) => rayDistance(p, out, [surface], maxReach));
          if (gaps.every((g): g is number => g != null)) reach = Math.min(reach, Math.max(...(gaps as number[])));
        }
        if (!Number.isFinite(reach)) { turned(TURN.driveway, () => `No ${requiresAlley ? 'alley' : 'street'} lies within ${maxReach} ft straight out from its garage door.`); return false; }
        if (reach < 0.15) return true;
        const route = segmentRect(from, add(from, scale(out, reach)), width);
        // The last few inches may lie inside the recorded street at a skewed boundary.
        const newParts = polygonClipping.difference(snap(route), snap(vehicle[0]!), ...vehicle.slice(1).map(snap));
        if (newParts.some(blocked)) {
          turned(TURN.driveway, () => `Its ${ft1(width)} ft wide driveway, ${ft1(reach)} ft from the garage door to the ${requiresAlley ? 'alley' : 'street'}, would ${crossing(newParts)}.`);
          return false;
        }
        for (const part of newParts) paths.push({ poly: part, kind: 'driveway' });
        return true;
      };
      let walkTarget: Poly[] = requiresAlley ? frontStreets : [...walks, ...(own && connected ? [own] : []), ...streets];
      if (garages.length) {
        if (h.exteriorAsset?.court) {
          const { apron, driveStart, driveWidth, driveFace } = h.exteriorAsset.court;
          const court = poly(rect(apron));
          // The apron starts at the actual door and meets a single front drive at its outer edge.
          // Its full clear width, not a centreline, must be free of structures and exclusions.
          if (blocked(court)) { turned(TURN.driveway, () => `The motor court in front of its garage would ${crossing([court])}.`); continue; }
          if (!ride(pt(driveStart), direction(axis, driveFace ?? entry.face), driveWidth, 130)) continue;
          paths.push({ poly: court, kind: 'court' });
        } else if (h.parking === 'side') {
          const v = h.volumes.find(
            (v) => v.rect[0] + v.rect[2] === Math.max(...h.volumes.map((w) => w.rect[0] + w.rect[2])),
          )!;
          const courtEdge = v.rect[0] + v.rect[2] + 28;
          const court = poly(rect([v.rect[0] + v.rect[2], v.rect[1], 28, v.rect[3]]));
          if (blocked(court)) { turned(TURN.driveway, () => `The 28 ft court beside its side-load garage would ${crossing([court])}.`); continue; }
          if (h.exteriorDetail?.depthFinish && garages.every(g => g.face === 'right')) {
            // Both doors open onto one clear court. It meets the road through
            // one driveway, not by extending each garage bay to the curb.
            const primary = [...garages].sort((a,b) => b.width-a.width)[0]!;
            if (!ride(pt([courtEdge, primary.point[1]]), direction(axis, primary.face), primary.width + .5)) continue;
          } else if (!garages.every(g => ride(pt(g.point), direction(axis, g.face), g.width + .5))) continue;
          paths.push({ poly: court, kind: 'court' });
        } else if (h.exteriorAsset && garages.length > 1 && garages.every(g =>
          g.face === garages[0]!.face && (g.face === 'front' || g.face === 'back') && Math.abs(g.point[1] - garages[0]!.point[1]) < .05)) {
          // Side-by-side coplanar doors on the same building share one approach, including the centre pier.
          const min = Math.min(...garages.map(g => g.point[0] - g.width / 2));
          const max = Math.max(...garages.map(g => g.point[0] + g.width / 2));
          if (!ride(pt([(min + max) / 2, garages[0]!.point[1]]), direction(axis, garages[0]!.face), max - min + .5)) continue;
        } else if (!garages.every(g => ride(pt(g.point), direction(axis, g.face), g.width + .5))) continue;
      } else {
        // A dimensioned parking space can sit on the already connected driveway independently
        // of the house. This retains the recorded curb opening on the Delk private lane.
        let stall: Poly | null = null;
        if (own && connected) {
          const c = mean(own[0]!);
          for (const shift of [0, 2, -2, 4, -4]) {
            const middle = add(c, scale(depth, shift));
            const a = add(middle, scale(depth, -9)),
              b = add(middle, scale(depth, 9));
            const candidate = segmentRect(a, b, 9);
            if (
              footprintInside(candidate, own) &&
              (!lot || footprintInside(candidate, lot.poly)) &&
              !blocked(candidate) &&
              !conflicts(candidate, occupied)
            ) {
              stall = candidate;
              break;
            }
          }
        }
        if (!stall) {
          // Keep the usual street-facing space first. On a clear lot a wider
          // porch may need the space beside the house, not through its posts.
          const preferred = bx + bw - 5.25;
          const candidates = h.exteriorDetail?.envelopeFinish && mappedStreets.length > 0
            ? [preferred, bx + bw + 5, bx - 5, bx + 5.25]
            : [preferred];
          for (const x of candidates) {
            const candidate = poly(rect([x - 4.5, -18, 9, 18]));
            if ((lot && !footprintInside(candidate, lot.poly)) ||
              blocked(candidate) || conflicts(candidate, [...porches, ...accessBands, ...streets])) continue;
            if (!ride(pt([x, -18]), direction(axis, 'front'), 9)) continue;
            stall = candidate;
            break;
          }
          if (!stall) { turned(TURN.parking); continue; }
        }
        paths.push({ poly: stall, kind: 'pad' });
        walkTarget = [stall, ...walkTarget];
      }
      const en = entry.point;
      const porch = h.porches.find(
        (p) => en[0] >= p.rect[0] && en[0] <= p.rect[0] + p.rect[2] && en[1] === p.rect[1] + p.rect[3],
      );
      // A home whose model carries no porch floor (the Middle Tennessee exterior studies) gets a concrete stoop under its
      // door: across the porch, 8 ft wide, where the entry stands out in front of the house, else a 5 x 4 ft stoop (owner,
      // 12-07: "the stoop/sidewalk doesn't match" - the porch posts stood on the lawn and the walk began short of them).
      const deepPorch = en[1] < -0.5;
      const stoopFrontY = deepPorch ? en[1] : -4;
      const stoopW = deepPorch && -en[1] > 5 ? 8 : 5;
      let stoop: Poly | null = h.exteriorAsset && !h.exteriorAsset.builtEntryLanding && !porch ? poly(rect([en[0] - stoopW / 2, stoopFrontY, stoopW, -stoopFrontY])) : null;
      // steps and a stoop may stand in the front yard; only the lot, the route obstacles and the house's own walls bar one
      if (stoop && blocked(stoop)) stoop = null;
      const threshold = pt([en[0], stoop ? stoopFrontY : porch ? porch.rect[1] : en[1]]),
        front = direction(axis, entry.face),
        landing = add(threshold, scale(front, 2.4));
      const nearestWalk = closest(landing, requiresAlley ? walkTarget : [...walkTarget, ...paths.map((p) => p.poly)]);
      if (nearestWalk.distance > 90) { turned(TURN.walk, () => `Its front door is ${ft1(nearestWalk.distance)} ft from the nearest walk or street; a front walk runs 90 ft at most.`); continue; }
      const target = nearestWalk.point;
      if (requiresAlley && dot(diff(target, landing), front) < -0.06) { turned(TURN.walk); continue; }
      // a 4-ft walk straight out from the door, then square across to the drive or walk it meets (it used to run 3.5 ft
      // wide on the diagonal from a short stub)
      const WALK_FT = 4;
      const out = dot(diff(target, threshold), front);
      const corner = out > 2.4 ? add(threshold, scale(front, out)) : landing;
      const squared = [
        segmentRect(threshold, add(corner, scale(front, WALK_FT / 2)), WALK_FT),
        ...(dist(corner, target) > 0.5 ? [segmentRect(corner, add(target, scale(unit(diff(target, corner)), 0.5)), WALK_FT)] : []),
      ];
      const direct = [segmentRect(threshold, landing, 3.5), ...(dist(landing, target) > 0.5 ? [segmentRect(landing, target, 3.5)] : [])];
      const legs = squared.every(l => !blocked(l)) ? squared : direct;
      if (legs.some(blocked)) { turned(TURN.walk, () => `Its front walk would ${crossing(legs)}.`); continue; }
      if (stoop) paths.push({ poly: stoop, kind: 'stoop' });
      for (const leg of legs) paths.push({ poly: leg, kind: 'walk' });
      const geometry = (g: Poly): Element['geometry'] => ({
        type: 'Polygon',
        coordinates: g.map((r) => r.map((p) => frame.fromFeet(p))),
      });
      const detachedGarage = h.exteriorAsset?.detachedGarage || h.id === 'tn-garden-infill-v1';
      const info = program(h), measured = portfolioMeasurement(h),
        homeName = authoredHomeName(h), houseName = homeName + ' · concept';
      const accessory = union.slice(1);
      const placed: Element = {
        ...selected,
        name: houseName,
        geometry: geometry(poly(union[0]!)),
        properties: {
          ...selected.properties,
          housingDesignId: h.id,
          housingAssetVersion: authoredHomeRevision(h),
          // the engine's pad, kept so a later fit on this lot starts where this one did; a house that already
          // carries a home without one (an older drawing, a recorded home) has no engine pad to keep
          homeEnginePad3857: selected.properties.homeEnginePad3857 ?? (selected.properties.housingDesignId == null ? selected.geometry.coordinates : undefined),
          housingAssignmentSource: 'manual',
          housingPreviousEnginePlan: undefined,
          housingPlacementStatus: 'placed',
          // These flags describe the replaced home, not the stable lot beneath it.
          // Preserve the recorded lot ID/type above, but do not mark its new assignment as a reference.
          housingPlacementKind: undefined,
          housingStandIn: undefined,
          housingNeedsRecheck: undefined,
          housingParking:
            h.parking === 'pad' ? 'pad' : detachedGarage ? 'detached-garage' : 'attached-garage',
          housingElevation: 'Original',
          housingMirror: reflected ? 'left-right' : 'none',
          housingRotationDeg: (Math.atan2(axis[1], axis[0]) * 180) / Math.PI,
          housingBeds: h.exteriorAsset ? measured?.beds ?? h.sourceProgram?.beds : info.beds,
          housingBaths: h.exteriorAsset ? h.sourceProgram?.baths : info.baths,
          housingHeatedSf: h.exteriorAsset ? measured?.conditionedSf ?? measuredHeatedSf(h) ?? undefined : info.heated,
          housingHeatedSfBasis: h.exteriorAsset ? (measured ? 'measured from the revision-linked plan' : measuredHeatedSf(h) != null ? 'measured from the 3D model' : undefined) : 'drawn floor plan',
          housingAreaBasis: measured ? 'revision-linked-schematic' : undefined,
          housingGarageSf: measured ? measured.attachedGarageSf + measured.detachedGarageSf : undefined,
          housingOutdoorSf: measured?.outdoorSf,
          housingStories: h.levels.length,
          housingSource: h.rearLoadPrecedent?.source ?? 'Parcel Proforma original schematic design',
          housingVerification: 'provisional',
          housingAttachedGarage: garages.length > 0 && !detachedGarage,
          housingFitReason:
            lot && setbacks
              ? 'Full-size study with the recorded setbacks and mapped approaches.'
              : 'Full-size study within the accepted enclosed pad.',
          homeEntry3857: frame.fromFeet(pt(entry.point)),
          homeVehicle3857: garages.length ? frame.fromFeet(pt(garages[0]!.point)) : null,
          homeOrigin: frame.fromFeet(origin),
          homeAxis: frame.fromFeet(add(origin, axis)),
          floors: h.levels.length,
          stories: h.levels.length,
          storiesAssumed: false,
          heightFt: roofHeight(h),
          housePlan: homeName,
          floorplanId: undefined,
          houseSource: h.rearLoadPrecedent?.source ?? 'Parcel Proforma original design',
          houseGarage: garages.length > 0 && !detachedGarage,
          houseBeds: h.exteriorAsset ? measured?.beds : info.beds,
          houseBaths: h.exteriorAsset ? undefined : info.baths,
          houseFootprintSf: h.exteriorAsset ? area([union[0]!]) : floorArea(h, 0),
          areaSqFt: area([union[0]!]),
          homeGrossSf: h.exteriorAsset ? measured?.enclosedHouseSf : h.levels.reduce((sum, level, i) => sum + floorArea(h, i)
            - level.rooms.filter(r => r.name === 'Covered balcony').reduce((out, r) => out + r.rect[2] * r.rect[3], 0), 0),
          label: homeName,
        },
      };
      const extra = (
        id: string,
        name: string,
        type: Element['type'],
        geom: Poly,
        properties: Element['properties'],
      ): Element => ({
        id: selected.id + '-home-' + id,
        name,
        type,
        geometry: geometry(geom),
        properties: { ...properties, homeStudyPart: true },
        metadata: selected.metadata,
      });
      const additions: Element[] = [];
      accessory.forEach((a, i) =>
        additions.push(
          extra('wing-' + i, 'Carriage house', 'other', poly(a), {
            styleOverride: true,
            color: '#b8a765',
            strokeColor: '#756642',
            label: 'Carriage house',
          }),
        ),
      );
      for (const [i, p] of porches.entries())
        additions.push(
          extra('porch-' + i, 'Porch', 'other', p, {
            styleOverride: true,
            color: '#d8c6aa',
            strokeColor: '#9f896b',
          }),
        );
      const parkingSpace = paths.find((path) => path.kind === 'pad');
      if (parkingSpace)
        additions.push(
          extra('parking-space', 'Parking pad · 9 × 18 ft', 'other', parkingSpace.poly, {
            styleOverride: true,
            opacity: 0.15,
            color: '#b3a593',
            strokeColor: '#89775f',
            label: '9 × 18 ft parking pad',
          }),
        );
      const paved = [...streets, ...keptDrives, ...walks];
      for (const [i, path] of paths.entries()) {
        const pieces = paved.length
          ? polygonClipping.difference(snap(path.poly), snap(paved[0]!), ...paved.slice(1).map(snap))
          : [path.poly];
        for (const [j, part] of pieces.entries())
          if (area([part]) > 0.2) {
            const walk = path.kind === 'walk' || path.kind === 'stoop';
            additions.push(
              extra('path-' + i + '-' + j, path.kind === 'stoop' ? 'Stoop' : walk ? 'Walk' : 'Driveway', 'circulation', part, {
                kind: walk ? 'walk' : 'driveway',
                ...(path.kind === 'court' ? { homeManeuveringCourt: true } : {}),
                styleOverride: true,
                color: walk ? '#e2d9c8' : '#c3bcb1',
                strokeColor: '#a69c8c',
              }),
            );
          }
        paved.push(path.poly);
      }
      const result = elements.flatMap((el) =>
        replacedDrive && el.id === replacedDrive.el.id && paths.some(p => p.kind === 'driveway')
          ? []
          : el.id === selected.id
          ? [placed, ...additions]
          : el.id === lot?.el.id
            ? [
                {
                  ...el,
                  properties: {
                    ...el.properties,
                    houseBeds: h.exteriorAsset ? measured?.beds : info.beds,
                    houseBaths: h.exteriorAsset ? undefined : info.baths,
                    houseLabel: h.exteriorAsset ? homeName + ' · exterior study' : homeName + ' · ' + info.beds + ' bed',
                    houseFootprintSf: h.exteriorAsset ? area([union[0]!]) : floorArea(h, 0),
                  },
                },
              ]
            : [el],
      );
      return {
        placement: {
          elements: result,
          name: homeName,
          house: selected.id,
          basis:
            lot && setbacks
              ? 'Screened against the drawn lot, reported setbacks and mapped access.'
              : 'Enclosed footprint fits the existing pad with mapped access.',
          evidence: {
            setbacksRecorded: Boolean(setbacks),
            frontageRecorded: Boolean(recordedFront),
            heightRecorded: maxHeightFt != null && Number.isFinite(maxHeightFt) && maxHeightFt > 0,
            siteBoundaryChecked: Boolean(site),
          },
        },
      };
    }
  }
  }
  }
  // Why, from the check that turned back the position that got furthest, with its numbers.
  const refusal = (): FitResult => {
    if (unreported) return { reason: 'It does not fit the lot.' };
    if (reached === TURN.boundary) return { reason: 'Its outline would cross the parcel boundary.', check: { kind: 'boundary' } };
    if (reached === TURN.overlap) return { reason: `It would overlap ${reachedNote} wherever it sits on the lot.`, check: { kind: 'overlap' } };
    if (reached === TURN.driveway) return { reason: reachedNote, check: { kind: 'driveway' } };
    if (reached === TURN.parking) return { reason: 'There is no room on the lot for its 9 × 18 ft parking pad with a way to the street.', check: { kind: 'parking' } };
    if (reached === TURN.walk) return { reason: reachedNote || `Its front walk to the ${requiresAlley ? 'front street' : 'street'} would leave the lot or cross another building.`, check: { kind: 'walk' } };
    // Its outline went nowhere on the lot: measure the home against what the setbacks leave, across the lot and front
    // to back, the way it would face the street. Without recorded setbacks (an older drawing) the limit is the pad.
    const padLimited = h.attached || !lot || !setbacks;
    const region: Poly[] = padLimited ? [pad]
      : edgeBands.length ? polygonClipping.difference(snap(lot.poly), ...edgeBands.map(snap)) : [lot.poly];
    const where = padLimited ? ' on the building pad' : '';
    // what must sit inside: the whole outline, porches included, within the setbacks; the enclosed walls within a pad
    const [, , bw, bd] = padLimited && !h.exteriorAsset ? bounds([...h.volumes, ...(h.roofBulkhead ? [h.roofBulkhead] : [])].map(v => v.rect)) : designBounds(h);
    const facing = axes.filter(a => dot(add(scale(a, (hands[0] ? -1 : 1) * normal[orientation][0]), scale(left(a), normal[orientation][1])), toward) >= 0.3);
    let best: { short: number; reason: string; check: FitCheck } | null = null;
    for (const axis of facing) {
      const across = clearRun(region, axis, left(axis), 1), deep = clearRun(region, left(axis), axis, 1);
      const parts: Array<{ short: number; text: string; check: FitCheck }> = [];
      const says = (need: number, have: number, way: 'wide' | 'deep', tail = '') => { const [n, v] = against(need, have); return `${n} ft ${way}, ${v} ft available${tail}`; };
      if (bw - across > MISS_FT) parts.push({ short: bw - across, text: says(bw, across, 'wide'), check: { kind: 'width', needFt: bw, haveFt: across } });
      if (bd - deep > MISS_FT) parts.push({ short: bd - deep, text: says(bd, deep, 'deep'), check: { kind: 'depth', needFt: bd, haveFt: deep } });
      // each way it fits somewhere on the lot: the width the lot holds across the home's full depth is what counts (a pie
      // lot, a lot that narrows). It read "42.9 ft available where the lot is 49.6 ft deep": 49.6 ft is the home's
      // depth, and the lot is 110 ft deep
      const acrossForDepth = parts.length ? 0 : clearRun(region, axis, left(axis), bd);
      if (!parts.length && bw - acrossForDepth > MISS_FT) parts.push({ short: bw - acrossForDepth, text: says(bw, acrossForDepth, 'wide', ` for a home ${ft1(bd)} ft deep`), check: { kind: 'width', needFt: bw, haveFt: acrossForDepth } });
      // the tightest check leads: the one the home misses by most
      parts.sort((p, q) => q.short - p.short);
      const short = parts[0]?.short ?? 0;
      // By the numbers it fits, and no position tried held it: the search steps 4 ft at a time about the engine's pad,
      // then along the setback lines to 1/32 ft, which reads the lot by the home's outline box; an outline that needs
      // its notches to clear the lot can still go unfound. Said as it is, with the margin.
      const deepForWidth = parts.length ? 0 : clearRun(region, left(axis), axis, bw);
      const reason = parts.length ? `${parts.map(x => x.text).join('; ')}${where}.`
        : `Fits by the numbers${where}, ${ft1(bw)} ft wide in ${ft1(acrossForDepth)} ft and ${ft1(bd)} ft deep in ${ft1(deepForWidth)} ft, but no position tried held it. Positions are tried 4 ft apart, then along the setback lines to within 1/2 in.`;
      const check: FitCheck = parts[0]?.check ?? { kind: 'outline' };
      // the way of facing the street in which it comes closest
      if (!best || short < best.short) best = { short, reason: reason.charAt(0).toUpperCase() + reason.slice(1), check };
    }
    return best ? { reason: best.reason, check: best.check }
      : { reason: 'No side of this lot faces a street the home could front.', check: { kind: 'outline' } };
  };
  const failed = refusal();
  if (direct) directTried.add(failed);
  return failed;
}
