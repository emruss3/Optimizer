/**
 * Fit a stock house footprint inside a drawn lot, in ground feet.
 *
 * The 2026-11-26 audit found the stock picker offering zero plans on every
 * tested lot: lot rings arrived in EPSG:3857 metres and were read as feet,
 * and the fit boxed each lot in an axis-aligned rectangle, which on a turned
 * lot is larger than the lot. This module works on the true polygon:
 *
 *   1. The lot ring is converted once to local ground feet (createGroundFrame).
 *   2. Prefer the recorded frontage. Otherwise, infer cautiously from the run
 *      shared with a mapped street or the apparent lot driveway. Inferred
 *      frontage is suitable for a preliminary listing screen only.
 *   3. Every lot edge is classed front, rear or side by its direction relative
 *      to the front, and the footprint must keep that setback from it.
 *   4. Keep the listed porch facing the frontage. Check the outline, holes,
 *      setbacks, driveway and mapped exclusions on each trial.
 *
 * Pie lots and outlines of more than four edges are fitted on their true
 * outline when their own driveway fixes the front edge; with only a street
 * nearby they are refused, because which edge is the front is not known.
 */
import polygonClipping from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { createGroundFrame, type GroundFrame } from '../scene/frame';
import { isMappedAlley } from '../scene/mappedAlley';
import type { DesignFitResult, HousingDesignRecord, HousingPlacement } from './types';

export type Pt = [number, number];
export interface Setbacks { front: number; side: number; rear: number }

export interface LotGeometry {
  lotId: string;
  /** Lot ring in ground feet, open (no repeated last point), counter-clockwise. */
  ringFt: Pt[];
  /** Index into ringFt of the front edge (ringFt[i] → ringFt[i+1]), or null when unresolved. */
  frontEdge: number | null;
  frontSource: 'recorded' | 'driveway' | 'street' | null;
  setbacks: Setbacks;
  lotKind: string | null;
  /** Driveway pieces on this lot, ground feet: the house must stay off them. */
  drivesFt: Pt[][];
  /** As-drawn polygon holes and mapped no-build polygons are never eligible extent. */
  holesFt?: Pt[][];
  exclusionsFt?: Pt[][][];
  missingExclusionGeometry?: boolean;
  frame: GroundFrame;
}

export interface LotFitResult extends DesignFitResult {
  /** Placed heated footprint, ground feet, closed ring. */
  footprintFt?: Pt[];
  /** Same footprint in the sheet's EPSG:3857 coordinates, closed ring. */
  footprint3857?: Pt[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const len = (a: Pt) => Math.hypot(a[0], a[1]);

function openRing(ring: Pt[]): Pt[] {
  if (ring.length > 1) {
    const f = ring[0]!, l = ring[ring.length - 1]!;
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) return ring.slice(0, -1);
  }
  return ring;
}

function signedArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) a += cross(ring[i]!, ring[(i + 1) % ring.length]!);
  return a / 2;
}

function ccw(ring: Pt[]): Pt[] {
  return signedArea(ring) < 0 ? [...ring].reverse() : ring;
}

/** Drop vertices that sit on a straight run (within 0.5 ft) or repeat: they are not edges. */
function dropCollinear(ring: Pt[]): Pt[] {
  let pts = ring;
  for (let pass = 0; pass < 3; pass++) {
    const out = pts.filter((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length]!, b = pts[(i + 1) % pts.length]!;
      return len(sub(p, a)) > 0.5 && pointSegDist(p, a, b) > 0.5;
    });
    if (out.length === pts.length || out.length < 3) break;
    pts = out;
  }
  return pts;
}

export function pointInPolygon(p: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const L2 = dot(ab, ab);
  const t = L2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2)) : 0;
  return len(sub(p, add(a, mul(ab, t))));
}

function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segsCross(a, b, c, d)) return 0;
  return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}

function polyPolyDist(p: Pt[], q: Pt[]): number {
  let m = Infinity;
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length; j++) {
      m = Math.min(m, segSegDist(p[i]!, p[(i + 1) % p.length]!, q[j]!, q[(j + 1) % q.length]!));
      if (m === 0) return 0;
    }
  }
  return m;
}

const close = (ring: Pt[]): Pt[] => [...openRing(ring), ring[0]!];
const regionArea = (region: Pt[][][]): number => region.reduce(
  (sum, poly) => sum + Math.abs(signedArea(poly[0] ?? [])) - poly.slice(1).reduce((out, r) => out + Math.abs(signedArea(r)), 0), 0,
);
function overlapsPolygon(p: Pt[], q: Pt[][]): boolean {
  if (!q[0]?.length) return false;
  const bounds = (ring: Pt[]) => [
    Math.min(...ring.map(v => v[0])), Math.min(...ring.map(v => v[1])),
    Math.max(...ring.map(v => v[0])), Math.max(...ring.map(v => v[1])),
  ] as const;
  const a = bounds(p), b = bounds(q[0]);
  if (a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]) return false;
  try { return regionArea(polygonClipping.intersection([close(p)], q.map(close))) > 0.0001; }
  catch { return true; }
}
const polysOverlap = (p: Pt[], q: Pt[]): boolean => overlapsPolygon(p, [q]);

function polygonsOf(el: Element): Pt[][][] {
  const g = el.geometry as { type?: string; coordinates?: unknown } | undefined;
  const c = g?.coordinates;
  const raw = g?.type === 'MultiPolygon' ? c as number[][][][] : g?.type === 'Polygon' ? [c as number[][][]] : [];
  if (!Array.isArray(raw)) return [];
  const valid = raw.every(p => Array.isArray(p) && p.length && p.every(
    ring => Array.isArray(ring) && ring.length >= 3 && ring.every(v => Number.isFinite(v[0]) && Number.isFinite(v[1])),
  ));
  return valid ? raw as Pt[][][] : [];
}

/** Shared with the authored geometry path. Positive evidence only, not a colour heuristic. */
export function isMappedHomeExclusion(element: Element): boolean {
  const p = element.properties ?? {};
  return Boolean(p.hazardKind || p.constraintSource || p.accessStrip || p.noBuild === true || p.noBuildKind ||
    p.kind === 'row' || /easement|right.of.way|floodway|wetland|stream buffer|no.build|detention|stormwater/i.test(element.name ?? ''));
}

/** Edge of `ring` nearest to `target` (both ground feet), with that distance. */
type EdgeMatch = { index: number; dist: number; run: number };
/** Rank the amount of an edge adjoining infrastructure, not the distance to a shared corner. */
function edgeMatches(ring: Pt[], target: Pt[]): EdgeMatch[] {
  const found: EdgeMatch[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const edge = sub(b, a), length = len(edge);
    if (length <= 1e-6) continue;
    let d = Infinity;
    for (let j = 0; j < target.length; j++) d = Math.min(d, segSegDist(a, b, target[j]!, target[(j + 1) % target.length]!));
    if (d > FRONT_TOUCH_FT) continue;
    const samples = Math.max(2, Math.min(256, Math.ceil(length)));
    let hits = 0;
    for (let j = 0; j < samples; j++) {
      const p = add(a, mul(edge, (j + 0.5) / samples));
      if (pointInPolygon(p, target) || target.some((q, k) => pointSegDist(p, q, target[(k + 1) % target.length]!) <= FRONT_TOUCH_FT)) hits++;
    }
    const run = hits * length / samples;
    if (run >= 1) found.push({ index: i, dist: d, run });
  }
  return found;
}

function drivewayEdgeMatches(ring: Pt[], driveway: Pt[]): EdgeMatch[] {
  // The driveway's long direction must approach the lot edge. A corner drive
  // sharing a long side boundary does not turn that side into frontage.
  const segments = driveway.map((a, i) => sub(driveway[(i + 1) % driveway.length]!, a));
  const longest = segments.reduce((a, b) => len(b) > len(a) ? b : a, [0, 0] as Pt);
  const length = len(longest);
  if (length < 1) return [];
  return edgeMatches(ring, driveway).filter(({ index }) => {
    const v = sub(ring[(index + 1) % ring.length]!, ring[index]!);
    return Math.abs(cross(v, longest)) / (len(v) * length) >= 0.5;
  });
}

const FRONT_TOUCH_FT = 3;
/** A placed house must lie within this distance of its lot's driveway. */
const DRIVE_REACH_FT = 25;

const isStreetLike = (e: Element) =>
  !isMappedAlley(e) && (e.type === 'road' || /(^|[-:])(street|row|lane)-\d+$/.test(e.id) ||
    (e.type === 'circulation' && /street|private lane|shared private drive|mews/i.test(e.name ?? '')));

/**
 * Build the ground-feet geometry of one lot, with its front edge taken from
 * its driveway (or a street) and its setbacks from the lot's own engine
 * values when present, else the fallback.
 */
export function lotGeometry(lot: Element, elements: Element[], fallback: Setbacks): LotGeometry | null {
  const regions = polygonsOf(lot);
  // A detached home needs one documented connected lot; don't silently discard a split component.
  if (regions.length !== 1) return null;
  const raw = regions[0]?.[0];
  if (!raw) return null;
  const frame = createGroundFrame(raw[0]![0], raw[0]![1]);
  const toFt = (r: Pt[]) => ccw(openRing(r.map(p => frame.toFeet(p) as Pt)));
  const ringFt = dropCollinear(toFt(raw));
  if (ringFt.length < 3) return null;

  const drives: Pt[][] = [];
  const streetMatches: EdgeMatch[] = [];
  const driveMatches: EdgeMatch[] = [];
  const ownDriveMatches: EdgeMatch[] = [];
  const exclusionsFt: Pt[][][] = [];
  let missingExclusionGeometry = false;
  for (const e of elements) {
    if (e.id === lot.id) continue;
    const p = e.properties ?? {};
    const exclusion = isMappedHomeExclusion(e);
    const street = isStreetLike(e);
    if (p.kind !== 'driveway' && !street && !exclusion) continue;
    const mapped = polygonsOf(e);
    if (exclusion && !mapped.length) missingExclusionGeometry = true;
    for (const region of mapped) {
      const ft = toFt(region[0]!);
      if (exclusion) exclusionsFt.push(region.map(toFt));
      if (p.kind === 'driveway') {
        if (polyPolyDist(ringFt, ft) <= FRONT_TOUCH_FT || polysOverlap(ringFt, ft)) {
          drives.push(ft);
          const owner = p.lotId ?? p.forLot;
          const matches = drivewayEdgeMatches(ringFt, ft);
          if (owner == null) driveMatches.push(...matches);
          else if (String(owner) === lot.id || String(owner) === /(?:lot-|:)(\d+)$/.exec(lot.id)?.[1]) ownDriveMatches.push(...matches);
        }
      } else if (street) streetMatches.push(...edgeMatches(ringFt, ft));
    }
  }
  let frontEdge: number | null = null;
  let frontSource: LotGeometry['frontSource'] = null;
  const bestOf = (matches: EdgeMatch[]): EdgeMatch | undefined => {
    const [best, second] = matches.sort((a, b) => b.run - a.run || a.dist - b.dist || a.index - b.index)
      .filter((m, i, all) => all.findIndex(o => o.index === m.index) === i);
    return best && second && Math.abs(best.run - second.run) < 1 && Math.abs(best.dist - second.dist) < 0.5 ? undefined : best;
  };
  const front = lot.properties?.homeFrontage3857 as unknown;
  if (Array.isArray(front) && front.length === 2 && front.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
    const best = bestOf(edgeMatches(ringFt, (front as Pt[]).map(p => frame.toFeet(p) as Pt)));
    if (best) { frontEdge = best.index; frontSource = 'recorded'; }
  }
  if (frontEdge == null) {
    const bestStreet = bestOf(streetMatches);
    const bestDrive = bestOf(ownDriveMatches.length ? ownDriveMatches : driveMatches);
    // The street-facing property line defines frontage. The driveway may enter at the side or back.
    if (bestStreet) { frontEdge = bestStreet.index; frontSource = 'street'; }
    else if (bestDrive && !streetMatches.length) { frontEdge = bestDrive.index; frontSource = 'driveway'; }
  }

  const sb = lot.properties?.homeSetbacksFt as Record<string, unknown> | undefined;
  const own = sb && ['front', 'side', 'rear'].every(k => {
    const value = sb[k];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  })
    ? { front: Number(sb.front), side: Number(sb.side), rear: Number(sb.rear) }
    : null;

  return {
    lotId: lot.id,
    ringFt,
    frontEdge,
    frontSource,
    setbacks: own ?? fallback,
    lotKind: typeof lot.properties?.lotKind === 'string' ? lot.properties.lotKind : null,
    drivesFt: drives,
    holesFt: regions[0]!.slice(1).map(toFt),
    exclusionsFt,
    missingExclusionGeometry,
    frame,
  };
}

/** The setback each edge of the lot requires, classed front, rear or side by its direction relative to the front
 *  edge. Null when the front edge is unresolved. */
export function lotEdgeSetbacks(lot: LotGeometry): number[] | null {
  if (lot.frontEdge == null) return null;
  const ring = lot.ringFt;
  const fa = ring[lot.frontEdge]!, fb = ring[(lot.frontEdge + 1) % ring.length]!;
  const u = mul(sub(fb, fa), 1 / len(sub(fb, fa)));
  // counter-clockwise ring: the interior is to the left of each edge
  const n: Pt = [-u[1], u[0]];
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const e = sub(b, a);
    const out: Pt = mul([e[1], -e[0]], 1 / len(e)); // outward normal
    const c = dot(out, n);
    return c < -0.7 ? lot.setbacks.front : c > 0.7 ? lot.setbacks.rear : lot.setbacks.side;
  });
}

/** Fit one stock design inside one lot. Never invents a front, a garage or a smaller house. */
export function fitStockDesignInLot(design: HousingDesignRecord, lot: LotGeometry, lotIndex: number): LotFitResult {
  const W = design.footprint.widthFt, D = design.footprint.depthFt;
  if (!(W > 0) || !(D > 0)) return { placement: null, status: 'unplaced', reason: 'design footprint not stated' };
  if (lot.missingExclusionGeometry) return { placement: null, status: 'unplaced', reason: 'mapped no-build geometry cannot be checked' };
  if (lot.frontEdge == null) {
    return { placement: null, status: 'unplaced', reason: 'frontage unresolved: no driveway or street meets this lot' };
  }
  // A pie or many-sided lot is fitted on its true outline only when its own
  // driveway says which edge is the front; a street merely nearby does not.
  const irregular = lot.lotKind === 'pie' || lot.ringFt.length > 4;
  if (irregular && lot.frontSource === 'street') {
    return {
      placement: null,
      status: 'unplaced',
      reason: lot.lotKind === 'pie'
        ? 'pie lot with no driveway: its front edge is unresolved'
        : `irregular lot outline (${lot.ringFt.length} edges) with no driveway: its front edge is unresolved`,
    };
  }

  const ring = lot.ringFt;
  const fa = ring[lot.frontEdge]!, fb = ring[(lot.frontEdge + 1) % ring.length]!;
  const u = mul(sub(fb, fa), 1 / len(sub(fb, fa)));
  // counter-clockwise ring: the interior is to the left of each edge
  const n: Pt = [-u[1], u[0]];
  const edgeSetback = lotEdgeSetbacks(lot)!;
  const sMin = Math.min(...ring.map(p => dot(sub(p, fa), u)));
  const sMax = Math.max(...ring.map(p => dot(sub(p, fa), u)));
  const tMax = Math.max(...ring.map(p => dot(sub(p, fa), n)));
  const frontMid = dot(sub(fb, fa), u) / 2;

  const porchAlong = design.porchFace === 'width' ? W : D;
  const porchBack = design.porchFace === 'width' ? D : W;
  const orientations = [{ along: porchAlong, back: porchBack }];

  const rectAt = (s: number, t: number, along: number, back: number): Pt[] => {
    const o = add(add(fa, mul(u, s)), mul(n, t));
    return [o, add(o, mul(u, along)), add(add(o, mul(u, along)), mul(n, back)), add(o, mul(n, back))];
  };
  const driveBoxes = lot.drivesFt.map(d => ({
    x0: Math.min(...d.map(p => p[0])), x1: Math.max(...d.map(p => p[0])),
    y0: Math.min(...d.map(p => p[1])), y1: Math.max(...d.map(p => p[1])),
  }));
  const needReach = lot.frontSource === 'driveway' && lot.drivesFt.length > 0;
  const failedChecks = new Set<string>();
  const fits = (rect: Pt[]): boolean => {
    // cheapest first: corners inside the lot
    if (!rect.every(p => pointInPolygon(p, ring) || ring.some((q, i) => pointSegDist(p, q, ring[(i + 1) % ring.length]!) < 1e-6))) return false;
    // a quick box test before the exact reach: no drive box within reach → out
    if (needReach) {
      const x0 = Math.min(rect[0]![0], rect[1]![0], rect[2]![0], rect[3]![0]), x1 = Math.max(rect[0]![0], rect[1]![0], rect[2]![0], rect[3]![0]);
      const y0 = Math.min(rect[0]![1], rect[1]![1], rect[2]![1], rect[3]![1]), y1 = Math.max(rect[0]![1], rect[1]![1], rect[2]![1], rect[3]![1]);
      if (!driveBoxes.some(b => Math.max(0, b.x0 - x1, x0 - b.x1) <= DRIVE_REACH_FT && Math.max(0, b.y0 - y1, y0 - b.y1) <= DRIVE_REACH_FT)) return false;
    }
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      for (let k = 0; k < 4; k++) {
        if (segSegDist(rect[k]!, rect[(k + 1) % 4]!, a, b) < edgeSetback[i]! - 1e-6) return false;
      }
    }
    if (!lot.drivesFt.every(d => !polysOverlap(rect, d))) { failedChecks.add('driveway conflicts'); return false; }
    if (lot.holesFt?.some(h => polysOverlap(rect, h))) { failedChecks.add('excluded lot holes'); return false; }
    if (lot.exclusionsFt?.some(p => overlapsPolygon(rect, p))) { failedChecks.add('mapped no-build areas'); return false; }
    if (edgeSetback.some(v => v === 0)) {
      try { if (regionArea(polygonClipping.difference([close(rect)], [close(ring)])) > 0.0001) return false; }
      catch { return false; }
    }
    // the lot's driveway still has to reach the house (or its parking beside it)
    if (needReach && Math.min(...lot.drivesFt.map(d => polyPolyDist(rect, d))) > DRIVE_REACH_FT) return false;
    return true;
  };

  // The house must sit within DRIVE_REACH_FT of the driveway, so only the window around the
  // drives is searched (a 33-edge lot with a long drive took 46 s scanning the whole lot).
  const reach = lot.frontSource === 'driveway' && lot.drivesFt.length > 0;
  const dPts = reach ? lot.drivesFt.flat() : [];
  const dS = dPts.map(p => dot(sub(p, fa), u)), dT = dPts.map(p => dot(sub(p, fa), n));
  const win = reach
    ? { s0: Math.min(...dS) - DRIVE_REACH_FT, s1: Math.max(...dS) + DRIVE_REACH_FT, t0: Math.min(...dT) - DRIVE_REACH_FT, t1: Math.max(...dT) + DRIVE_REACH_FT }
    : null;
  for (const o of orientations) {
    const tStart = Math.max(lot.setbacks.front, win ? Math.floor(win.t0 - o.back) : -Infinity);
    const tEnd = Math.min(tMax - o.back, win ? win.t1 : Infinity);
    const sLo = Math.max(sMin, win ? win.s0 - o.along : -Infinity);
    const sHi = Math.min(sMax - o.along, win ? win.s1 : Infinity);
    if (sHi < sLo - 1e-6) continue;
    // Include exact edge-alignment events (a narrow clear slot may sit between
    // two grid samples), then use 1 or 2 ft trials for the broad search.
    const step = (tEnd - tStart) * (sHi - sLo) > 20000 ? 2 : 1;
    const obstacles = [...lot.drivesFt, ...(lot.holesFt ?? []), ...(lot.exclusionsFt ?? []).map(p => p[0] ?? [])];
    const boundsAlong = (r: Pt[], axis: Pt) => {
      const projected = r.map(p => dot(sub(p, fa), axis));
      return [Math.min(...projected), Math.max(...projected)];
    };
    const bounded = (v: number, low: number, high: number) => v >= low - 1e-6 && v <= high + 1e-6;
    const candidateS = [sLo, sHi, ...obstacles.flatMap(r => {
      const [lo = Infinity, hi = -Infinity] = boundsAlong(r, u);
      return [lo - o.along - 0.001, hi + 0.001];
    })].filter(v => bounded(v, sLo, sHi));
    const candidateT = [tStart, tEnd, ...obstacles.flatMap(r => {
      const [lo = Infinity, hi = -Infinity] = boundsAlong(r, n);
      return [lo - o.back - 0.001, hi + 0.001];
    })].filter(v => bounded(v, tStart, tEnd));
    for (let t = tStart + step; t <= tEnd + 1e-6; t += step) candidateT.push(t);
    // centred on the front edge first (clamped into the window), then outward
    const centre = Math.min(Math.max(frontMid - o.along / 2, sLo), sHi);
    const span = Math.ceil(Math.max(centre - sLo, sHi - centre) / step) + 1;
    for (let k = 0; k <= 2 * span; k++) candidateS.push(centre + step * (k % 2 === 0 ? k / 2 : -(k + 1) / 2));
    const sortedS = [...new Set(candidateS)].sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre));
    for (const t of [...new Set(candidateT)].sort((a, b) => a - b)) {
      for (const s of sortedS) {
        if (s < sLo - 1e-6 || s > sHi + 1e-6) continue;
        const rect = rectAt(s, t, o.along, o.back);
        if (!fits(rect)) continue;
        const rotationDeg = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
        const entry = add(add(add(fa, mul(u, s)), mul(n, t)), mul(u, Math.min(design.entry.alongFt, o.along)));
        const placement: HousingPlacement = {
          designId: design.id,
          assetVersion: design.assetVersion,
          elevation: design.elevations[0] ?? 'front',
          mirror: 'none',
          rotationDeg: r2(rotationDeg),
          originFt: [r2(rect[0]![0]), r2(rect[0]![1])],
          entryAnchorFt: [r2(entry[0]), r2(entry[1])],
          vehicleAnchorFt: null,
          parking: design.parking,
          status: 'placed',
          reason: `listing outline clears the drawn lot ${r2(t)} ft back from the ${lot.frontSource === 'recorded' ? 'recorded frontage' : lot.frontSource === 'driveway' ? 'driveway-inferred front' : 'street-inferred front'}, using ${lot.setbacks.front}/${lot.setbacks.side}/${lot.setbacks.rear} ft setbacks. Parking, vertical envelope and full-scale plan geometry are not verified`,
          lotIndex,
        };
        const closed = [...rect, rect[0]!];
        return {
          placement,
          status: 'placed',
          reason: placement.reason,
          footprintFt: closed,
          footprint3857: closed.map(p => lot.frame.fromFeet(p) as Pt),
        };
      }
    }
  }
  const depthAvail = r2(tMax - lot.setbacks.front - lot.setbacks.rear);
  const widthAvail = r2(sMax - sMin - 2 * lot.setbacks.side);
  return {
    placement: null,
    status: 'unplaced',
    reason: `screened footprint ${r2(W)}×${r2(D)} ft does not fit inside the lot with its setbacks (about ${widthAvail} ft wide × ${depthAvail} ft deep)${failedChecks.size ? `. Search encountered ${[...failedChecks].join(', ')}` : ''}`,
  };
}
