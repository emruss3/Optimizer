/**
 * Versioned ParkingFacility — the operable garage model (P0→G3, 2026-11-30).
 *
 * Schematic outlines (dashed client pictures with `schematic: true`) are a
 * fallback only. They must never fill missing base geometry as supply,
 * fabricate a usable entry, or count as placed / reachable stalls.
 *
 * Operable garages — engine wrap `parking.garage` or a client-built podium
 * plate marked `operable` — get a curb→portal→aisle→stall driving graph,
 * stall modules, and ramps with both landings so 2D / schedule / 3D /
 * section can share one revisioned object.
 */
import type { Element, SiteMetrics } from '../../../engine/types';
import type { Polygon } from 'geojson';
import polygonClipping, { type Polygon as ClipPolygon } from 'polygon-clipping';
import { ringDistance } from './mfAccess';
import { requiredByCode } from './parkingRequired';
import { createGroundFrame } from '../scene/frame';
import { GARAGE_LEVEL_FT, garageLevelCounts } from '../scene/garageLevels';
import { nearestDriveFrontageContact } from './entryAnchor';
import { readGarageDeckZones, readGarageRamps, readGarageReservations, type GarageReservation } from './garageGeometry';
import { connectedGarageLayout, type ConnectedGarageLayout, type GarageLayoutOptions, type GarageLayoutRamp } from './connectedGarageLayout';

export const PARKING_FACILITY_VERSION = 'parking_facility_v1' as const;

/**
 * Stall modules start in ground metres and convert into the facility frame.
 * Graph tolerances retain the carrier frame's nominal units. Field names
 * like `atFt` / `centerlineFt` are historical — coordinates match siteFrame,
 * not necessarily survey feet.
 */
const STALL_W_M = 2.7;       // 9 ft
const STALL_D_M = 5.5;       // 18 ft
const AISLE_W_M = 7.3;       // 24 ft two-way
const LEVEL_H_FT = GARAGE_LEVEL_FT;
const RAMP_GRADE = 0.12;
/** Portal↔drive link tolerance (siteFrame units). */
const PORTAL_DRIVE_TOL_M = 12; // ~40 ft — portal must touch the drive/curb, not merely the plate
/** Extra slack past half plate-across for portal↔aisle (siteFrame units). */
const PORTAL_AISLE_SLACK_M = 8;
const CURB_TOL_M = 3;

const garageLevelLabel = (index: number) => (index < 0 ? `B${-index}` : `P${index}`);

export type ParkingStallClass = 'standard' | 'ada' | 'ev' | 'compact' | 'visitor' | 'unknown';
export type ParkingProvenance =
  | 'engine_garage'
  | 'engine_surface_bay'
  | 'client_garage'
  | 'client_schematic'
  | 'unknown';

export interface ParkingPointFt {
  x: number;
  y: number;
  zFt?: number | null;
}

/** Raw canvas/site XY (metres when siteFrame is canvas_meters). */
export interface ParkingPoint {
  x: number;
  y: number;
  zFt?: number | null;
}

export interface ParkingStall {
  id: string;
  class: ParkingStallClass;
  levelId: string;
  /** Site/canvas coords when placed; null when the stall is only a count claim. */
  centroidFt: ParkingPoint | null;
  reachable: boolean | null;
  /** Generated module, not an as-built or approved stall. Null/absent for count-only bays. */
  footprint?: number[][];
}

export interface ParkingLevel {
  id: string;
  index: number;
  displayLabel?: string;
  streetEntry?: boolean;
  deckGroup?: string;
  /** Negative = below grade. */
  elevationFt: number | null;
  clearHeightFt: number | null;
  slab: Polygon | null;
  openings: Polygon[];
  stallIds: string[];
  candidateStalls?: number;
}

export interface ParkingAccessPoint {
  id: string;
  kind: 'curb' | 'portal' | 'elevator' | 'stair' | 'unknown';
  atFt: ParkingPoint | null;
  connectsLevelIds: string[];
  /**
   * True when the curb was inferred from a synthesized element envelope
   * (padded bbox), not a real parcel/street ring. Assumed curbs must not
   * seed reachability (Eric review #285).
   */
  assumed?: boolean;
}

/** How the parcel ring passed into the facility builder was obtained. */
export type ParcelRingSource = 'real' | 'synthesized' | 'none';
const CLIENT_PLATE_MODELED = 'client garage plate is modeled, not authoritative supply';

export interface ParkingAisle {
  id: string;
  levelId: string;
  centerlineFt: ParkingPoint[];
  widthFt: number | null;
  /**
   * What the aisle is in a connected layout: a parking bay, a link that joins two arms of the plate, the entry
   * lane from a portal, or a ramp landing.
   */
  kind?: 'bay' | 'link' | 'entry' | 'landing';
}

export interface ParkingRamp {
  id: string;
  fromLevelId: string;
  toLevelId: string;
  /** Both landings required for a counted ramp. */
  lowerLandingFt: ParkingPoint | null;
  upperLandingFt: ParkingPoint | null;
  gradePct: number | null;
  widthFt?: number;
  centerlineFt: ParkingPoint[];
}

export interface ParkingDrivingGraph {
  /** Node ids (access / aisle junctions / stall entries). */
  nodes: string[];
  /** Undirected edges: [fromId, toId]. */
  edges: Array<[string, string]>;
  /** Stall ids with a path from a curb access point. */
  reachableStallIds: string[];
}

export interface ParkingFacility {
  version: typeof PARKING_FACILITY_VERSION;
  id: string;
  planRevision: string | null;
  provenance: ParkingProvenance;
  /** True when this is a dashed schematic fallback — never a counted deliverable. */
  schematic: boolean;
  /** Site feet + transform frame note (EPSG site frame). */
  siteFrame: 'plan_feet' | 'canvas_meters' | 'unknown';
  verticalDatum: 'grade' | 'unknown';
  levels: ParkingLevel[];
  stalls: ParkingStall[];
  accessPoints: ParkingAccessPoint[];
  aisles: ParkingAisle[];
  ramps: ParkingRamp[];
  columns: Polygon[];
  walls: Polygon[];
  cores: Polygon[];
  reservations?: GarageReservation[];
  deckCourtyard: Polygon | null;
  drivingGraph: ParkingDrivingGraph;
  /**
   * Counts with provenance. `placed` is only stalls with geometry or an
   * authoritative engine garage. Schematic claims sit in `candidate` only.
   * `reachable` ≤ `placed` when the graph is evaluated.
   */
  counts: {
    candidate: number | null;
    placed: number | null;
    reachable: number | null;
    codeRequired: number | null;
    underwritingTarget: number | null;
    unknown: string[];
  };
}

export interface ParkingSupplyTruth {
  /** Engine/program claim (may include a garage that was never drawn). */
  modeled: number | null;
  /** Surface bays drawn on the sheet. */
  drawnSurface: number | null;
  /** Authoritative structured garage stalls (engine geom, not schematic). */
  structuredAuthoritative: number | null;
  /** Schematic / synthesized outline claim — never supply. */
  schematicClaim: number | null;
  /** Stalls a car can reach from the street through drawn drives. */
  reachable: number | null;
  /** Legal / code requirement when evaluated. */
  codeRequired: number | null;
  /** Underwriting / market target when distinct from code. */
  underwritingTarget: number | null;
  /** What may be shown as "provided" supply (never schematic). */
  provided: number | null;
  unknown: string[];
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
}

export function isSchematicParking(e: Element): boolean {
  // Operable client plates (podium_v1) keep `synthesized` for provenance but
  // are not schematic — `schematic: true` is the dashed picture-only flag.
  if (e.type !== 'parking') return false;
  if (e.properties?.schematic === true) return true;
  if (e.properties?.operable === true) return false;
  return e.properties?.synthesized === true;
}

function isAuthoritativeStructured(e: Element): boolean {
  // Client-built operable plates keep geometry for 3D/section but are never
  // authoritative supply (Eric #301 — modeled, not provided).
  return e.type === 'parking'
    && e.properties?.structured === true
    && !isSchematicParking(e)
    && e.properties?.operable !== true
    && e.properties?.synthesized !== true;
}

function isClientOperableGarage(e: Element): boolean {
  return e.type === 'parking'
    && e.properties?.structured === true
    && e.properties?.operable === true
    && e.properties?.schematic !== true;
}

function stallCountOf(e: Element): number | null {
  const p = e.properties;
  return num(p?.stalls) ?? num(p?.parkingSpaces);
}

function ringOf(el: Element): number[][] | null {
  const r = el.geometry?.coordinates?.[0] as number[][] | undefined;
  return r && r.length >= 4 ? r : null;
}

function bboxOf(ring: number[][]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of ring) {
    const x = p[0] ?? 0, y = p[1] ?? 0;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function dist(a: ParkingPoint, b: ParkingPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Distance from a point to a polyline (vertices and intervening segments). */
function distToPolyline(p: ParkingPoint, line: ParkingPoint[]): number {
  if (!line.length) return Infinity;
  let best = Infinity;
  for (const q of line) best = Math.min(best, dist(p, q));
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const ex = b.x - a.x, ey = b.y - a.y;
    const len2 = ex * ex + ey * ey;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / len2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * ex), p.y - (a.y + t * ey)));
  }
  return best;
}

/** Distance from a point to a closed ring's boundary (siteFrame units). */
function distToRingBoundary(p: ParkingPoint, ring: number[][]): number {
  if (ring.length < 2) return Infinity;
  const line: ParkingPoint[] = ring.map(r => ({ x: r[0] ?? 0, y: r[1] ?? 0 }));
  return distToPolyline(p, line);
}

/**
 * Long-axis frame for a (possibly skewed) garage plate: along = longest edge
 * direction, across = perpendicular. Used so aisle centerlines follow the
 * plate instead of an axis-aligned bbox mid-line (Eric #294).
 */
function ringLongAxisFrame(ring: number[][]): {
  cx: number; cy: number;
  ux: number; uy: number;
  vx: number; vy: number;
  alongMin: number; alongMax: number;
  acrossMin: number; acrossMax: number;
} | null {
  const pts = ring.filter((p, i) => {
    if (!Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) return false;
    if (i > 0 && p[0] === ring[0]?.[0] && p[1] === ring[0]?.[1] && i === ring.length - 1) return false;
    return true;
  });
  if (pts.length < 3) return null;
  let bestLen = 0, ux = 1, uy = 0;
  for (let i = 1; i < ring.length; i++) {
    const dx = (ring[i]![0] ?? 0) - (ring[i - 1]![0] ?? 0);
    const dy = (ring[i]![1] ?? 0) - (ring[i - 1]![1] ?? 0);
    const len = Math.hypot(dx, dy);
    if (len > bestLen) {
      bestLen = len;
      const inv = len > 0 ? 1 / len : 1;
      ux = dx * inv;
      uy = dy * inv;
    }
  }
  if (!(bestLen > 0)) return null;
  const vx = -uy, vy = ux;
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p[0]!; cy += p[1]!; }
  cx /= pts.length;
  cy /= pts.length;
  let alongMin = Infinity, alongMax = -Infinity, acrossMin = Infinity, acrossMax = -Infinity;
  for (const p of pts) {
    const dx = p[0]! - cx, dy = p[1]! - cy;
    const along = dx * ux + dy * uy;
    const across = dx * vx + dy * vy;
    if (along < alongMin) alongMin = along;
    if (along > alongMax) alongMax = along;
    if (across < acrossMin) acrossMin = across;
    if (across > acrossMax) acrossMax = across;
  }
  return { cx, cy, ux, uy, vx, vy, alongMin, alongMax, acrossMin, acrossMax };
}

/**
 * Portal is on the curb→drive network when it sits within link tolerance of a
 * drive boundary or the curb access point. Do not use the full parcel ring —
 * a portal near a rear lot line is not street-reachable (Eric #294).
 */
function portalOnDriveNetwork(
  portal: ParkingPoint,
  driveRings: number[][][],
  curbAt: ParkingPoint | null,
  tolM: number,
): boolean {
  for (const dr of driveRings) {
    if (distToRingBoundary(portal, dr) <= tolM) return true;
  }
  if (curbAt && dist(portal, curbAt) <= tolM) return true;
  return false;
}

/**
 * Read supply truth off plan elements + metrics. Schematic hulls never enter
 * `provided` or `structuredAuthoritative`.
 */
export function parkingSupplyTruth(
  elements: Element[],
  metrics: SiteMetrics | null | undefined,
): ParkingSupplyTruth {
  const unknown: string[] = [];
  const surface = elements.filter(e =>
    (e.type === 'parking' || e.type === 'parking-bay')
    && e.properties?.structured !== true
    && e.properties?.apron !== true
    && !isSchematicParking(e),
  );
  const drawnSurface = surface.reduce((s, e) => {
    const n = stallCountOf(e);
    return n != null ? s + n : s;
  }, 0);
  // a plan whose only parking is a garage draws no surface stalls: 0, not an unknown (NUM-9)
  const garageOnly = elements.some(e => e.type === 'parking' && e.properties?.structured === true && !isSchematicParking(e));
  const drawnSurfaceCount = surface.length
    ? (surface.every(e => stallCountOf(e) != null) ? drawnSurface : null)
    : (num(metrics?.stallsDrawn) ?? (garageOnly ? 0 : null));

  const auth = elements.filter(isAuthoritativeStructured);
  const schematic = elements.filter(isSchematicParking);
  const clientOperable = elements.filter(isClientOperableGarage);

  const structuredAuthoritative = auth.length
    ? (auth.every(e => stallCountOf(e) != null) ? auth.reduce((s, e) => s + (stallCountOf(e) ?? 0), 0) : null)
    : (auth.length === 0 && metrics?.stallsStructured != null && !schematic.length && !clientOperable.length
      ? num(metrics.stallsStructured)
      : null);

  const schematicClaim = schematic.length
    ? schematic.reduce((s, e) => s + (stallCountOf(e) ?? 0), 0)
    : null;

  const clientModeled = clientOperable.length
    ? clientOperable.reduce((s, e) => s + (stallCountOf(e) ?? 0), 0)
    : null;

  if (schematic.length && (schematicClaim == null || schematicClaim === 0)) {
    unknown.push('schematic garage outline present without a counted stall claim');
  } else if (schematic.length) {
    unknown.push('schematic garage outline is not counted as supply');
  }
  // a plate the app lays out stall by stall, level by level, is drawn supply (NUM-9: api/parkingRecord); only a plate
  // whose stalls are not laid out is the engine's model
  if (clientOperable.length && !metrics?.garageLevelStalls?.length) {
    unknown.push(CLIENT_PLATE_MODELED);
  }

  const modeled = num(metrics?.stallsModeled)
    ?? num(metrics?.stallsReported)
    ?? (clientModeled != null && structuredAuthoritative == null ? clientModeled : null)
    ?? (schematicClaim != null && structuredAuthoritative == null ? schematicClaim : null)
    ?? num(metrics?.stallsStructured)
    ?? null;

  // a 0 with its code basis (the Urban Zoning Overlay requires none) is the requirement, not an unknown (NUM-9)
  const codeRequired = requiredByCode(metrics);
  if (metrics?.parkingStatus === 'not_evaluated') {
    unknown.push('code requirement not evaluated');
  } else if (codeRequired == null && metrics != null) {
    unknown.push('code requirement unknown');
  }

  const underwritingTarget = num(metrics?.parkingStallsTargetAtMax);
  const reachable = num(metrics?.stallsReachable);

  const providedParts = [drawnSurfaceCount, structuredAuthoritative].filter((v): v is number => v != null);
  const mixedUncounted = surface.length > 0 && auth.length > 0
    && (drawnSurfaceCount == null || structuredAuthoritative == null);
  if (mixedUncounted) unknown.push('surface and garage inventories do not both have independent counts');
  const provided = !mixedUncounted && providedParts.length ? providedParts.reduce((a, b) => a + b, 0) : null;

  return {
    modeled,
    drawnSurface: drawnSurfaceCount,
    structuredAuthoritative,
    schematicClaim,
    reachable,
    codeRequired,
    underwritingTarget,
    provided,
    unknown,
  };
}

/** BFS reachable node set from seeds over undirected edges. */
function reachableFrom(seeds: string[], edges: Array<[string, string]>): Set<string> {
  const adj = new Map<string, string[]>();
  for (const [a, b] of edges) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }
  const seen = new Set<string>();
  const q = [...seeds];
  for (const s of seeds) seen.add(s);
  while (q.length) {
    const n = q.shift()!;
    for (const nxt of adj.get(n) ?? []) {
      if (seen.has(nxt)) continue;
      seen.add(nxt);
      q.push(nxt);
    }
  }
  return seen;
}

/**
 * Double-loaded stall modules along the plate's long edge axis (skew-aware).
 * Returns stall centroids + a centerline aisle in siteFrame units.
 */
function layoutStallModules(
  slab: Polygon,
  want: number,
  levelId: string,
  idPrefix: string,
  zFt: number,
  siteFrame: ParkingFacility['siteFrame'],
): { stalls: ParkingStall[]; aisle: ParkingAisle | null } {
  if (want <= 0) return { stalls: [], aisle: null };
  const ring = slab.coordinates[0] ?? [];
  const frame = ringLongAxisFrame(ring);
  if (!frame) return { stalls: [], aisle: null };
  const along = frame.alongMax - frame.alongMin;
  const across = frame.acrossMax - frame.acrossMin;
  if (!(along > 0 && across > 0)) return { stalls: [], aisle: null };

  const ground = siteFrame === 'canvas_meters' ? createGroundFrame(frame.cx,frame.cy) : null;
  const aScale = ground ? 1 / Math.hypot(frame.ux * ground.kx, frame.uy * ground.ky) : siteFrame === 'plan_feet' ? 1/0.3048 : 1;
  const cScale = ground ? 1 / Math.hypot(frame.vx * ground.kx, frame.vy * ground.ky) : siteFrame === 'plan_feet' ? 1/0.3048 : 1;
  const stallW = STALL_W_M * aScale, stallD = STALL_D_M * cScale, aisleW = AISLE_W_M * cScale;
  const local = (coords: number[][]): [number,number][] => coords.map(([x,y]) => [x! - frame.cx, y! - frame.cy]);
  const localSlab = slab.coordinates.map(local) as ClipPolygon;
  // Need aisle + two stall depths; if plate is too shallow, single-load one side.
  if (across < aisleW + stallD) return { stalls: [], aisle: null };
  const double = across >= aisleW + 2 * stallD;
  const usableAlong = Math.max(0, along - 2);
  const stallsPerRow = Math.floor(usableAlong / stallW);
  const rows = double ? 2 : 1;
  const capacity = stallsPerRow * rows;

  const stalls: ParkingStall[] = [];
  const midAcross = (frame.acrossMin + frame.acrossMax + (double ? 0 : stallD)) / 2;
  const aisleHalf = aisleW / 2;
  const stallCenterOffset = aisleHalf + stallD / 2;
  const toXy = (alongPos: number, acrossPos: number): ParkingPoint => ({
    x: frame.cx + frame.ux * alongPos + frame.vx * acrossPos,
    y: frame.cy + frame.uy * alongPos + frame.vy * acrossPos,
    zFt,
  });

  for (let i = 0; i < capacity && stalls.length < want; i++) {
    const row = double ? (i % 2) : 0;
    const col = double ? Math.floor(i / 2) : i;
    const t = (col + 0.5) / stallsPerRow;
    const alongPos = frame.alongMin + 1 + t * usableAlong;
    const side = row === 0 ? -1 : 1;
    const acrossPos = midAcross + side * stallCenterOffset;
    const id = `${idPrefix}-stall-${i + 1}`;
    const [l, r] = [alongPos - stallW / 2, alongPos + stallW / 2];
    const [b, t0] = [acrossPos - stallD / 2, acrossPos + stallD / 2];
    const footprint = ([[l,b],[r,b],[r,t0],[l,t0],[l,b]] as Array<[number, number]>).map(([x,y]): [number, number] => {
      const pt = toXy(x,y);
      return [pt.x,pt.y];
    });
    // Translate before clipping to avoid cancellation on large projected world coordinates.
    let open: ReturnType<typeof polygonClipping.difference>;
    try { open = polygonClipping.difference([local(footprint)], localSlab); }
    catch { continue; } // Malformed outline cannot contribute a placed stall.
    if (open.some(poly => poly.some(ring => Math.abs(ring.reduce((a, p, j) => {
      const q = ring[(j + 1) % ring.length]!;
      return a + p[0]*q[1] - q[0]*p[1];
    }, 0)) > 0.0002))) continue;
    stalls.push({
      id,
      class: 'standard',
      levelId,
      centroidFt: toXy(alongPos, acrossPos),
      footprint,
      reachable: null,
    });
  }

  const a0 = toXy(frame.alongMin + 1, midAcross);
  const a1 = toXy(frame.alongMax - 1, midAcross);

  return {
    stalls,
    aisle: {
      id: `${idPrefix}-aisle-1`,
      levelId,
      centerlineFt: [a0, a1],
      widthFt: Math.round(AISLE_W_M / 0.3048),
    },
  };
}

/** Ramp between two levels with both landings; null if rise cannot be spanned. */
function buildRamp(
  id: string,
  fromLevelId: string,
  toLevelId: string,
  portal: ParkingPoint,
  into: { dx: number; dy: number },
  riseFt: number,
): ParkingRamp | null {
  if (!(riseFt > 0)) return null;
  const runM = (riseFt * 0.3048) / RAMP_GRADE;
  if (!(runM >= 4)) return null;
  const len = Math.hypot(into.dx, into.dy) || 1;
  const ux = into.dx / len, uy = into.dy / len;
  const lower: ParkingPoint = { x: portal.x, y: portal.y, zFt: portal.zFt ?? 0 };
  const upper: ParkingPoint = {
    x: portal.x + ux * runM,
    y: portal.y + uy * runM,
    zFt: (portal.zFt ?? 0) + riseFt,
  };
  return {
    id,
    fromLevelId,
    toLevelId,
    lowerLandingFt: lower,
    upperLandingFt: upper,
    gradePct: Math.round(RAMP_GRADE * 1000) / 10,
    centerlineFt: [lower, upper],
  };
}

/** Open frontage polyline distance (not a closed ring). */
function distanceToOpenEdge(drive: number[][], edge: number[][]): number {
  let best = Infinity;
  for (const pt of drive) {
    const px = pt[0] ?? 0, py = pt[1] ?? 0;
    for (let i = 1; i < edge.length; i++) {
      const ax = edge[i - 1]?.[0] ?? 0, ay = edge[i - 1]?.[1] ?? 0;
      const bx = edge[i]?.[0] ?? 0, by = edge[i]?.[1] ?? 0;
      const ex = bx - ax, ey = by - ay;
      const len2 = ex * ex + ey * ey;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / len2)) : 0;
      const d = Math.hypot(px - (ax + t * ex), py - (ay + t * ey));
      if (d < best) best = d;
    }
  }
  return best;
}

function curbAccessFromDrives(
  elements: Element[],
  parcelRing: number[][] | null,
  idPrefix: string,
  ringSource: ParcelRingSource,
  /** Mapped street frontage polylines — when present, only these count as real curb (Eric #301). */
  frontageLines: number[][][] | null = null,
): { curb: ParkingAccessPoint | null; curbConnected: boolean; curbAssumed: boolean; unknown: string[] } {
  const unknown: string[] = [];
  const circ = elements.filter(e => e.type === 'circulation');
  const drives = circ.map(ringOf).filter((r): r is number[][] => r != null);
  if (ringSource === 'synthesized') {
    // Element bbox (+ pad) is not street frontage — never count as curb-connected
    // or seed reachable stalls (Eric review #285 / false-green).
    unknown.push('curb assumed — parcel ring is a synthesized element envelope, not street frontage');
    let pt: ParkingPoint | null = null;
    if (drives.length) {
      const bb = bboxOf(drives[0]!);
      pt = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2, zFt: 0 };
    }
    return {
      curb: {
        id: `${idPrefix}-curb-1`,
        kind: 'curb',
        atFt: pt,
        connectsLevelIds: [],
        assumed: true,
      },
      curbConnected: false,
      curbAssumed: true,
      unknown,
    };
  }
  const fronts = (frontageLines ?? []).filter(l => l && l.length >= 2);
  const edgeIsFrontage = fronts.length > 0;
  if (!edgeIsFrontage && (ringSource === 'none' || !parcelRing || parcelRing.length < 4)) {
    unknown.push('curb not evaluated — no parcel ring');
    return { curb: null, curbConnected: false, curbAssumed: false, unknown };
  }
  if (!drives.length) {
    unknown.push('no drive network to curb');
    return { curb: null, curbConnected: false, curbAssumed: false, unknown };
  }

  const distToEdge = (r: number[][]): number => {
    if (edgeIsFrontage) {
      let best = Infinity;
      for (const fl of fronts) best = Math.min(best, distanceToOpenEdge(r, fl));
      return best;
    }
    return ringDistance(r, parcelRing!);
  };

  // Eric #301: assumed spurs (gap > entryAnchor ~10 ft) and side/rear parcel
  // contact must not seed curb-connected reachable when frontage is known.
  const assumedSpurTouches = circ.some(e => {
    if (e.properties?.curbAssumed !== true) return false;
    const r = ringOf(e);
    return !!r && distToEdge(r) <= CURB_TOL_M;
  });
  const realTouching = circ.filter(e => {
    if (e.properties?.curbAssumed === true) return false;
    const r = ringOf(e);
    return !!r && distToEdge(r) <= CURB_TOL_M;
  });
  let best: { ring: number[][]; d: number; pt: ParkingPoint } | null = null;
  for (const dr of drives) {
    const d = distToEdge(dr);
    const bb = bboxOf(dr);
    const pt = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2, zFt: 0 };
    if (!best || d < best.d) best = { ring: dr, d, pt };
  }
  if (!best || best.d > CURB_TOL_M) {
    // Drive may touch a side/rear parcel line while missing mapped frontage.
    if (edgeIsFrontage && parcelRing && parcelRing.length >= 4) {
      const sideHit = drives.some(dr => ringDistance(dr, parcelRing) <= CURB_TOL_M);
      if (sideHit || assumedSpurTouches) {
        unknown.push('curb assumed — drive reaches parcel edge but not mapped street frontage (or connector is assumed)');
        return {
          curb: {
            id: `${idPrefix}-curb-1`,
            kind: 'curb',
            atFt: best?.pt ?? null,
            connectsLevelIds: [],
            assumed: true,
          },
          curbConnected: false,
          curbAssumed: true,
          unknown,
        };
      }
    }
    unknown.push('drive does not reach the street / parcel edge');
    return { curb: null, curbConnected: false, curbAssumed: false, unknown };
  }
  if (assumedSpurTouches && realTouching.length === 0) {
    unknown.push('curb assumed — connector is not mapped street frontage within entryAnchor tolerance');
    return {
      curb: {
        id: `${idPrefix}-curb-1`,
        kind: 'curb',
        atFt: best.pt,
        connectsLevelIds: [],
        assumed: true,
      },
      curbConnected: false,
      curbAssumed: true,
      unknown,
    };
  }
  return {
    curb: {
      id: `${idPrefix}-curb-1`,
      kind: 'curb',
      atFt: best.pt,
      connectsLevelIds: [],
    },
    curbConnected: true,
    curbAssumed: false,
    unknown,
  };
}

/**
 * Build a ParkingFacility from rendered elements. Schematic plates keep
 * provenance `client_schematic` and `schematic: true` with candidate counts
 * only — never invent access, ramps, or reachable stalls.
 *
 * Authoritative garages get stall modules, aisle, portals, optional curb link,
 * multi-level ramps with both landings, and a driving graph.
 */
export function parkingFacilityFromElements(
  elements: Element[],
  opts: {
    planRevision?: string | null;
    metrics?: SiteMetrics | null;
    siteFrame?: ParkingFacility['siteFrame'];
    layout?: 'connected';
    /** Parcel ring in the same frame as element geometry (canvas metres). */
    parcelRing?: number[][] | null;
    /**
     * `real` — caller passed the parcel / street frontage ring.
     * `synthesized` — element bbox envelope; curb is assumed, reachable stays null.
     * `none` — no ring.
     */
    parcelRingSource?: ParcelRingSource;
    /** Mapped street-frontage polylines (canvas metres). When set, only these count as real curb. */
    frontageLines?: number[][][] | null;
  } = {},
): ParkingFacility | null {
  const structured = elements.filter(e => e.type === 'parking' && e.properties?.structured === true);
  const surface = elements.filter(e =>
    (e.type === 'parking' || e.type === 'parking-bay')
    && e.properties?.structured !== true
    && e.properties?.apron !== true
    && !isSchematicParking(e),
  );
  if (!structured.length && !surface.length) return null;

  const primary = structured[0] ?? surface[0]!;
  const schematic = isSchematicParking(primary) || (structured.length > 0 && structured.every(isSchematicParking));
  const truth = parkingSupplyTruth(elements, opts.metrics);
  // the one level list the section and the Code Compliance schedule read too (scene/garageLevels.ts)
  const { aboveGrade: levelsN, belowGrade: below } = garageLevelCounts(primary.properties);
  const ring = ringOf(primary);
  const unknown: string[] = [...truth.unknown];

  const authoredZones=opts.layout==='connected'&&!schematic&&structured.length>0
    ?readGarageDeckZones(primary.properties?.garageDeckZones,primary.id):null;
  const invalidDeckZones=opts.layout==='connected'&&primary.properties?.garageDeckZones!=null&&!authoredZones;
  if(invalidDeckZones){
    unknown.push('Authored garage deck zones are incomplete or invalid');
  }
  const levels: ParkingLevel[] = authoredZones??[];
  for (let i = 0; !authoredZones&&i < levelsN + below; i++) {
    const belowGrade = i < below;
    const idx = belowGrade ? -(below - i) : i - below + 1;
    const id = `${primary.id}-L${belowGrade ? `B${below - i}` : idx}`;
    levels.push({
      id,
      index: idx,
      elevationFt: belowGrade ? idx * LEVEL_H_FT : (idx - 1) * LEVEL_H_FT,
      clearHeightFt: LEVEL_H_FT,
      // Schematic: do not promote the hull as an authoritative slab.
      slab: schematic || invalidDeckZones ? null : ((primary.geometry as Polygon | undefined) ?? null),
      openings: [],
      stallIds: [],
    });
  }

  const stalls: ParkingStall[] = [];
  const aisles: ParkingAisle[] = [];
  const ramps: ParkingRamp[] = [];
  const accessPoints: ParkingAccessPoint[] = [];
  const edges: Array<[string, string]> = [];
  const nodes: string[] = [];

  if (schematic) {
    // Picture only — candidate claim, no placed geometry, no fabricated entry.
    const candidate = truth.schematicClaim ?? truth.modeled;
    return {
      version: PARKING_FACILITY_VERSION,
      id: `facility:${primary.id}`,
      planRevision: opts.planRevision ?? null,
      provenance: 'client_schematic',
      schematic: true,
      siteFrame: opts.siteFrame ?? 'canvas_meters',
      verticalDatum: 'unknown',
      levels,
      stalls: [],
      accessPoints: [],
      aisles: [],
      ramps: [],
      columns: [],
      walls: [],
      cores: [],
      deckCourtyard: null,
      drivingGraph: { nodes: [], edges: [], reachableStallIds: [] },
      counts: {
        candidate: candidate ?? null,
        placed: 0,
        reachable: null,
        codeRequired: truth.codeRequired,
        underwritingTarget: truth.underwritingTarget,
        unknown: [...unknown, 'schematic facility — not a counted deliverable'],
      },
    };
  }

  // ── Authoritative garage / surface / client operable modules ───────────
  // Client operable plates lay modules from the engine stall claim but do not
  // enter structuredAuthoritative / provided (Eric #301).
  const clientClaim = isClientOperableGarage(primary)
    ? (stallCountOf(primary) ?? truth.modeled ?? 0)
    : 0;
  const claim = structured.length ? (stallCountOf(primary) ?? clientClaim) : (truth.drawnSurface ?? 0);
  const perLevel = Math.floor(claim / levels.length);
  const allocation = levels.map(l=>authoredZones?(l.candidateStalls??null):l.index===1?num(primary.properties?.groundLevelStalls):
    l.index<0?num(primary.properties?.belowGradeStallsPerLevel):null);
  const useAllocation=opts.layout==='connected'&&allocation.every(n=>n!=null&&n>=0)
    && allocation.reduce<number>((sum,n)=>sum+(n??0),0)===claim;
  const authoredReservations=opts.layout==='connected'?readGarageReservations(primary.properties?.garageReservations,levels):[];
  const generatedReservations: GarageReservation[]=[];
  let generatedRamp: GarageLayoutRamp | null = null;
  const rampLowerAisle = new Map<string, string>();
  const rampUpperAisle = new Map<string, string>();
  const authoredRamps=opts.layout==='connected'?readGarageRamps(primary.properties?.garageRamps,levels,authoredReservations):[];
  const haveAuthoredGeometry=!!authoredZones||authoredReservations.length>0||authoredRamps.length>0;
  if(opts.layout==='connected'&&Array.isArray(primary.properties?.garageRamps)&&authoredRamps.length<primary.properties.garageRamps.length){
    unknown.push('One or more ramp corridors are invalid or do not fit within the modeled slab');
  }

  const garageEntries = Array.isArray(primary.properties?.garageEntries)
    ? (primary.properties!.garageEntries as number[][])
    : [];
  const byElev = [...levels].sort((a, b) => (a.elevationFt ?? 0) - (b.elevationFt ?? 0));
  let adjacentRise = 0;
  for (let i = 1; i < byElev.length; i++) {
    const step = Math.abs((byElev[i]!.elevationFt ?? 0) - (byElev[i - 1]!.elevationFt ?? 0));
    if (step > 0 && (adjacentRise === 0 || step < adjacentRise)) adjacentRise = step;
  }
  if (!(adjacentRise > 0)) adjacentRise = LEVEL_H_FT;
  // Street deck is the authored entry, else P1, else the level closest to grade.
  const streetDeck = levels.find(l => l.streetEntry)
    ?? (!authoredZones && !invalidDeckZones
      ? (levels.find(l => l.index === 1) ?? [...byElev].reverse()[0])
      : undefined);

  if (ring && structured.length && primary.geometry?.type === 'Polygon') {
    const targetOf=(li:number)=>useAllocation?allocation[li]!:authoredZones?0:perLevel+(li<claim%levels.length?1:0);
    // Connected layout: each level is laid out to its share of the garage's stalls. A level that cannot hold its share
    // passes the rest to a level with room, so the plan draws the stalls it counts (NUM-9, owner rule "fix the lower
    // number upward": 1023 21st Ave N laid 196 of B1's 202 while P1 had room for 192 and was asked for 151).
    const multiLevel=!haveAuthoredGeometry&&byElev.length>=2&&byElev[0]!.id!==byElev[byElev.length-1]!.id;
    const layoutLevel=(li:number,target:number):ConnectedGarageLayout=>{
      const level=levels[li]!;
      const exclusions=[...authoredReservations.filter(r=>r.floorIndex===level.index).map(r=>r.polygon),
        ...authoredRamps.filter(r=>r.ramp.fromLevelId===level.id||r.ramp.toLevelId===level.id).flatMap(r=>r.footprints)];
      const elevAt=byElev.findIndex(l=>l.id===level.id);
      const layoutOpts: GarageLayoutOptions={
        ramp:multiLevel?{riseFt:adjacentRise,lower:elevAt>=0&&elevAt<byElev.length-1,upper:elevAt>0}:null,
      };
      if(garageEntries.length)layoutOpts.entries=garageEntries;
      if(streetDeck&&level.id===streetDeck.id)layoutOpts.streetLevel=true;
      if(haveAuthoredGeometry)layoutOpts.cores=false;
      return level.slab
        ?connectedGarageLayout(level.slab,target,'module',0,exclusions,layoutOpts)
        :{stalls:[],aisles:[],edges:[]};
    };
    const laid:Array<ConnectedGarageLayout|null>=levels.map(()=>null);
    if(opts.layout==='connected'){
      levels.forEach((_,li)=>{laid[li]=layoutLevel(li,targetOf(li));});
      if(useAllocation&&!authoredZones){
        let short=levels.reduce((t,_,li)=>t+Math.max(0,targetOf(li)-laid[li]!.stalls.length),0);
        for(let li=0;short>0&&li<levels.length;li++){
          if(laid[li]!.stalls.length<targetOf(li)||!levels[li]!.slab)continue;
          const more=layoutLevel(li,targetOf(li)+short);
          const gain=more.stalls.length-laid[li]!.stalls.length;
          if(gain>0){laid[li]=more;short-=gain;}
        }
      }
    }
    for (let li = 0; li < levels.length; li++) {
      const level = levels[li]!;
      const z = level.elevationFt ?? 0;
      const target=targetOf(li);
      if(authoredZones&&!useAllocation&&claim>0&&li===0)unknown.push('Deck zone stall counts do not reconcile with the garage total; no zone stall layout generated');
      if(opts.layout==='connected'){
        if(useAllocation)level.candidateStalls=target;
        const candidate=laid[li]!;
        const key=(id:string)=>level.id+id.slice('module'.length);
        for(const s of candidate.stalls){
          const id=key(s.id);
          stalls.push({...s,id,levelId:level.id,centroidFt:s.centroidFt?{...s.centroidFt,zFt:z}:null});
          level.stallIds.push(id);nodes.push(id);
        }
        for(const a of candidate.aisles){
          const id=key(a.id);
          aisles.push({...a,id,levelId:level.id,centerlineFt:a.centerlineFt.map(p=>({...p,zFt:z}))});nodes.push(id);
        }
        edges.push(...candidate.edges.map(([a,b]):[string,string]=>[key(a),key(b)]));
        for(const r of candidate.reserved??[]){
          if(r.kind==='core')generatedReservations.push({kind:'core',floorIndex:level.index,polygon:r.polygon});
        }
        if(candidate.ramp&&multiLevel){
          generatedRamp??=candidate.ramp;
          const lowerAisleId=candidate.ramp.lowerAisleId?key(candidate.ramp.lowerAisleId):null;
          const upperAisleId=candidate.ramp.upperAisleId?key(candidate.ramp.upperAisleId):null;
          if(lowerAisleId)rampLowerAisle.set(level.id,lowerAisleId);
          if(upperAisleId)rampUpperAisle.set(level.id,upperAisleId);
        }
        continue;
      }
      const layout = layoutStallModules(primary.geometry as Polygon,target,level.id,`${primary.id}-L${level.index}`,z,opts.siteFrame??'canvas_meters');
      for (const s of layout.stalls) {
        stalls.push(s);
        level.stallIds.push(s.id);
        nodes.push(s.id);
      }
      if (layout.aisle) {
        aisles.push(layout.aisle);
        nodes.push(layout.aisle.id);
        // aisle ↔ every stall on this level
        for (const s of layout.stalls) edges.push([layout.aisle.id, s.id]);
      }
    }
  } else if (!structured.length && surface.length) {
    // Surface bays: one stall-count node per bay, no fabricated centroids.
    for (const bay of surface) {
      const n = stallCountOf(bay) ?? 0;
      const level = levels[0]!;
      for (let i = 0; i < n; i++) {
        const id = `${bay.id}-stall-${i + 1}`;
        stalls.push({ id, class: 'standard', levelId: level.id, centroidFt: null, reachable: null });
        level.stallIds.push(id);
        nodes.push(id);
      }
    }
  } else if (!ring) {
    unknown.push('malformed garage geometry — no ring for stall modules');
  }

  const entryLevel = levels.find(level => level.streetEntry)??(!authoredZones&&!invalidDeckZones?levels.find(level => level.index === 1):undefined);
  if(authoredZones&&!entryLevel)unknown.push('Street entry deck zone is not documented');
  // Portals from engine garageEntries (never invented when missing).
  const portals: ParkingAccessPoint[] = [];
  for (let i = 0; i < garageEntries.length; i++) {
    const pt = garageEntries[i]!;
    if (!Number.isFinite(pt?.[0]) || !Number.isFinite(pt?.[1]) || ((authoredZones||invalidDeckZones)&&!entryLevel)) continue;
    const portal: ParkingAccessPoint = {
      id: `${primary.id}-portal-${i + 1}`,
      kind: 'portal',
      atFt: { x: pt[0]!, y: pt[1]!, zFt: entryLevel?.elevationFt ?? 0 },
      connectsLevelIds: entryLevel ? [entryLevel.id] : [],
    };
    portals.push(portal);
    accessPoints.push(portal);
    nodes.push(portal.id);
  }
  if (!portals.length && structured.length) {
    unknown.push('no garage portal — engine did not emit an entry');
  }

  // Link portal → ground-level aisle only when within tolerance of the real
  // (skew-aware) aisle centerline — never by "on the garage plate" fiat (Eric #294).
  // Tol = half plate-across + slack so an entry on the plate edge can reach the mid aisle.
  const groundAisles = aisles.filter(a => a.levelId === entryLevel?.id);
  const plateFrame = ring ? ringLongAxisFrame(ring) : null;
  const portalAisleTol = plateFrame
    ? ((plateFrame.acrossMax - plateFrame.acrossMin) / 2) + PORTAL_AISLE_SLACK_M
    : PORTAL_AISLE_SLACK_M + AISLE_W_M;
  const portalsOnAisle = new Set<string>();
  for (const portal of portals) {
    if (!portal.atFt) continue;
    const point=portal.atFt;
    const groundAisle=opts.layout==='connected'?[...groundAisles].sort((a,b)=>distToPolyline(point,a.centerlineFt)-distToPolyline(point,b.centerlineFt))[0]:groundAisles[0];
    if(!groundAisle?.centerlineFt.length)continue;
    const dAisle = distToPolyline(portal.atFt, groundAisle.centerlineFt);
    const tol=opts.layout==='connected'
      ? ((groundAisle.widthFt??24)*0.5+2)*0.3048/createGroundFrame(point.x,point.y).groundScale
      : portalAisleTol;
    if (dAisle <= tol) {
      edges.push([portal.id, groundAisle.id]);
      portalsOnAisle.add(portal.id);
    } else {
      unknown.push(`${portal.id} ${dAisle.toFixed(1)} site-frame units from ground aisle (tol ${tol.toFixed(1)})`);
    }
  }

  // Curb from drives + parcel ring. Synthesized envelopes never count as connected.
  const ringSource: ParcelRingSource = opts.parcelRingSource
    ?? (opts.parcelRing ? 'real' : 'none');
  const { curb, curbConnected, curbAssumed, unknown: curbUnknown } = curbAccessFromDrives(
    elements,
    opts.parcelRing ?? null,
    primary.id,
    ringSource,
    opts.frontageLines ?? null,
  );
  unknown.push(...curbUnknown);
  const driveRings = elements
    .filter(e => e.type === 'circulation'&&(opts.layout!=='connected'||e.properties?.curbAssumed!==true))
    .map(ringOf)
    .filter((r): r is number[][] => r != null);
  const fronts=opts.frontageLines??[];
  const curbTouching=opts.layout==='connected'&&fronts.length?driveRings.filter(r=>fronts.some(f=>distanceToOpenEdge(r,f)<=CURB_TOL_M)):[];
  const frontageContact=opts.layout==='connected'?nearestDriveFrontageContact(curbTouching,fronts):null;
  const roadNetwork=frontageContact?curbTouching.filter(r=>distToRingBoundary({x:frontageContact.drivePt[0],y:frontageContact.drivePt[1]},r)<=.75):[];
  for(let i=0;i<roadNetwork.length;i++)for(const ring of driveRings){
    if(!roadNetwork.includes(ring)&&ringDistance(ring,roadNetwork[i]!)<=.75)roadNetwork.push(ring);
  }
  if(curb&&frontageContact&&!curb.assumed)curb.atFt={x:frontageContact.frontagePt[0],y:frontageContact.frontagePt[1],zFt:0};
  const portalsOnCurb = new Set<string>();
  if (curb) {
    accessPoints.push(curb);
    nodes.push(curb.id);
    // Link curb→portal only when that portal touches the drive / curb / frontage
    // network. curbConnected ≠ every portal is served (Eric #294).
    if (curbConnected && !curbAssumed) {
      for (const p of portals) {
        if (!p.atFt) continue;
        const onRoad=opts.layout==='connected'
          ? !!frontageContact&&roadNetwork.some(r=>distToRingBoundary(p.atFt!,r)<=CURB_TOL_M)
          : portalOnDriveNetwork(p.atFt,driveRings,curb.atFt,PORTAL_DRIVE_TOL_M);
        if (onRoad) {
          edges.push([curb.id, p.id]);
          portalsOnCurb.add(p.id);
        } else {
          unknown.push(`${p.id} has no drive/curb within ${PORTAL_DRIVE_TOL_M} site-frame units — not curb-linked`);
        }
      }
    }
  }

  // Multi-level ramps with both landings.
  const rampSeed = portals.find(p => portalsOnAisle.has(p.id) && portalsOnCurb.has(p.id) && p.atFt)
    ?? portals.find(p => portalsOnAisle.has(p.id) && p.atFt)
    ?? portals[0];
  if(opts.layout==='connected'){
    const joinLanding=(id:string,p:ParkingPoint)=>{
      const aisle=aisles.filter(a=>a.levelId===id).map(a=>({a,d:distToPolyline(p,a.centerlineFt)})).sort((a,b)=>a.d-b.d)[0];
      const scale=createGroundFrame(p.x,p.y).groundScale;
      return aisle && aisle.d*scale<=(.5*(aisle.a.widthFt??24)+2)*.3048?aisle.a:null;
    };
    for(const {ramp} of authoredRamps){
      ramps.push(ramp);nodes.push(ramp.id);
      const a=joinLanding(ramp.fromLevelId,ramp.lowerLandingFt!);
      const b=joinLanding(ramp.toLevelId,ramp.upperLandingFt!);
      if(a&&b)edges.push([a.id,ramp.id],[ramp.id,b.id]);
      else unknown.push(`${ramp.id} has a landing without an aisle connection`);
    }
    if(generatedRamp){
      for(let i=0;i<byElev.length-1;i++){
        const from=byElev[i]!,to=byElev[i+1]!;
        const z0=from.elevationFt??0,z1=to.elevationFt??0;
        const centerlineFt=generatedRamp.centerline.map(([x,y],k)=>{
          const t=generatedRamp!.centerline.length>1?k/(generatedRamp!.centerline.length-1):0;
          return {x:x!,y:y!,zFt:z0+t*(z1-z0)};
        });
        const parkingRamp: ParkingRamp={
          id:`${primary.id}-ramp-${i+1}`,
          fromLevelId:from.id,
          toLevelId:to.id,
          lowerLandingFt:centerlineFt[0]??null,
          upperLandingFt:centerlineFt[centerlineFt.length-1]??null,
          gradePct:generatedRamp.gradePct,
          widthFt:generatedRamp.widthFt,
          centerlineFt,
        };
        ramps.push(parkingRamp);nodes.push(parkingRamp.id);
        const lowerAisleId=rampLowerAisle.get(from.id),upperAisleId=rampUpperAisle.get(to.id);
        if(lowerAisleId&&upperAisleId){
          edges.push([lowerAisleId,parkingRamp.id],[parkingRamp.id,upperAisleId]);
        }else unknown.push(`${parkingRamp.id} has a landing without an aisle connection`);
      }
    }else if(levels.length>=2&&!ramps.length)unknown.push('Ramp and landings are not modeled; inter-level access not evaluated');
  } else if (levels.length >= 2 && rampSeed?.atFt && ring) {
    const b = bboxOf(ring);
    const portal = rampSeed.atFt;
    // Ramp runs inward from the portal toward plate center.
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    const into = { dx: cx - portal.x, dy: cy - portal.y };
    for (let i = 0; i < levels.length - 1; i++) {
      const from = levels[i]!;
      const to = levels[i + 1]!;
      const rise = Math.abs((to.elevationFt ?? 0) - (from.elevationFt ?? 0)) || LEVEL_H_FT;
      const ramp = buildRamp(`${primary.id}-ramp-${i + 1}`, from.id, to.id, {
        ...portal,
        zFt: from.elevationFt ?? 0,
      }, into, rise);
      if (!ramp || !ramp.lowerLandingFt || !ramp.upperLandingFt) {
        unknown.push(`ramp ${from.id}→${to.id} missing a landing`);
        continue;
      }
      ramps.push(ramp);
      nodes.push(ramp.id);
      // Connect ground aisle → ramp → upper aisle
      const fromAisle = aisles.find(a => a.levelId === from.id);
      const toAisle = aisles.find(a => a.levelId === to.id);
      if (fromAisle) edges.push([fromAisle.id, ramp.id]);
      if (toAisle) edges.push([ramp.id, toAisle.id]);
      // Direct portal→ramp only when that portal is already on the aisle graph.
      if (from.id === entryLevel?.id && portalsOnAisle.has(rampSeed.id)) edges.push([rampSeed.id, ramp.id]);
    }
  } else if (levels.length >= 2) {
    unknown.push('multi-level garage without portal — ramp not placed');
  }

  // Driving graph reachability — only from a real (non-assumed) curb.
  let reachableStallIds: string[] = [];
  if (curbAssumed) {
    // Synthesized envelope: leave stall.reachable null; counts.reachable null.
    for (const s of stalls) s.reachable = null;
  } else if (curbConnected && curb) {
    const seen = reachableFrom([curb.id], edges);
    reachableStallIds = stalls.filter(s => seen.has(s.id)).map(s => s.id);
    for (const s of stalls) s.reachable = opts.layout==='connected'&&s.levelId!==entryLevel?.id&&!seen.has(s.id)?null:seen.has(s.id);
  } else if (curb === null && unknown.some(u => /drive does not reach/i.test(u))) {
    // Real ring evaluated; drive misses curb → reachable 0.
    for (const s of stalls) s.reachable = false;
    reachableStallIds = [];
    unknown.push('portal/aisles not reachable from curb');
  } else if (stalls.length) {
    unknown.push('reachable graph not evaluated');
  }

  // Deduplicate nodes
  const nodeSet = [...new Set([...nodes, ...accessPoints.map(a => a.id), ...aisles.map(a => a.id), ...ramps.map(r => r.id), ...stalls.map(s => s.id)])];

  const placed = stalls.length;
  const candidate = Math.max(claim, placed);
  if(opts.layout==='connected'&&claim>0&&placed<claim){
    const detail=useAllocation?levels.map(l=>{
      const n=l.stallIds.length,rep=l.candidateStalls;
      return rep!=null&&n<rep?`${garageLevelLabel(l.index)} ${n}/${rep}`:null;
    }).filter(Boolean).join(', '):'';
    unknown.push(`${claim-placed} garage stall${claim-placed===1?'':'s'} short of the reported ${claim}${detail?` (${detail})`:''}`);
  }
  // a client plate laid out stall by stall on every level is drawn supply, not the engine's model (NUM-9)
  if(opts.layout==='connected'&&isClientOperableGarage(primary)&&levels.length&&levels.every(l=>l.stallIds.length>0)){
    const at=unknown.indexOf(CLIENT_PLATE_MODELED);
    if(at>=0)unknown.splice(at,1);
  }
  // Assumed / unevaluated curb → reachable null (never a counted 0 from a made-up edge).
  // Real ring + drive miss → 0. Real ring + connected → graph count.
  const reachableFinal = (opts.layout==='connected'&&levels.some(l=>l.id!==entryLevel?.id&&(!l.stallIds.length||!stalls.some(s=>s.levelId===l.id&&s.reachable===true)))) || curbAssumed || (curb === null && unknown.some(u => /curb not evaluated|no parcel ring/i.test(u)))
    ? null
    : (curbConnected ? reachableStallIds.length : (unknown.some(u => /drive does not reach|not reachable from curb/i.test(u)) ? 0 : null));

  const deck = elements.find(e => e.type === 'greenspace');
  const clientOperable = isClientOperableGarage(primary)
    || (primary.properties?.synthesized === true && primary.properties?.schematic !== true);

  return {
    version: PARKING_FACILITY_VERSION,
    id: `facility:${primary.id}`,
    planRevision: opts.planRevision ?? null,
    provenance: structured.length
      ? (clientOperable ? 'client_garage' : 'engine_garage')
      : 'engine_surface_bay',
    schematic: false,
    siteFrame: opts.siteFrame ?? 'canvas_meters',
    verticalDatum: 'grade',
    levels,
    stalls,
    accessPoints,
    aisles,
    ramps,
    columns: authoredReservations.filter(r=>r.kind==='column').map(r=>r.polygon),
    walls: authoredReservations.filter(r=>r.kind==='wall').map(r=>r.polygon),
    cores: [...authoredReservations,...generatedReservations].filter(r=>r.kind==='core').map(r=>r.polygon),
    reservations: [...authoredReservations,...generatedReservations],
    deckCourtyard: (deck?.geometry as Polygon | undefined) ?? null,
    drivingGraph: {
      nodes: nodeSet,
      edges,
      reachableStallIds,
    },
    counts: {
      candidate,
      placed,
      reachable: reachableFinal,
      codeRequired: truth.codeRequired,
      underwritingTarget: truth.underwritingTarget,
      unknown: [
        ...unknown,
        ...(reachableFinal != null && placed > 0 && reachableFinal > placed
          ? ['invariant broken: reachable > placed']
          : []),
      ],
    },
  };
}

/** Serialize with the plan revision for shared 2D / schedule / 3D / export. */
export function serializeParkingFacility(facility: ParkingFacility): string {
  return JSON.stringify(facility);
}

/** Attach facility snapshot onto the primary garage element for downstream views. */
export function attachParkingFacilityToElements(
  elements: Element[],
  facility: ParkingFacility | null,
): Element[] {
  if (!facility) return elements;
  const id = facility.id.replace(/^facility:/, '');
  return elements.map(e => {
    if (e.id !== id) return e;
    return {
      ...e,
      properties: {
        ...e.properties,
        parkingFacilityId: facility.id,
        parkingFacilityVersion: facility.version,
        parkingFacilitySchematic: facility.schematic,
        parkingFacilityPlaced: facility.counts.placed,
        parkingFacilityReachable: facility.counts.reachable,
        parkingFacilityCandidate: facility.counts.candidate,
        // Ramps with landings for section/3D consumers
        ...(facility.ramps.length ? {
          facilityRamps: facility.ramps.map(r => ({
            id: r.id,
            fromLevelId: r.fromLevelId,
            toLevelId: r.toLevelId,
            gradePct: r.gradePct,
            lower: r.lowerLandingFt,
            upper: r.upperLandingFt,
          })),
        } : {}),
        ...(facility.aisles.length ? {
          facilityAisles: facility.aisles.map(a => ({
            id: a.id,
            levelId: a.levelId,
            centerline: a.centerlineFt,
            widthFt: a.widthFt,
          })),
        } : {}),
        ...(facility.stalls.some(s => s.centroidFt) ? {
          facilityStallCount: facility.stalls.length,
          facilityReachableStallCount: facility.drivingGraph.reachableStallIds.length,
        } : {}),
      },
    };
  });
}

/**
 * Apply facility counts onto SiteMetrics: attach graph-reachable when evaluated
 * for an authoritative structured garage. Surface bays keep reachability to
 * mfAccess (SiteWorkspace) — a facility envelope curb miss must not rewrite
 * seed_v2 surface plans to "0 reachable" (KPI regression). Never promote
 * schematic or client_garage into provided/structured (Eric #301 — modeled
 * only). Never overwrite engine structured/provided with module `placed`.
 */
export function metricsFromParkingFacility(
  metrics: SiteMetrics | null,
  facility: ParkingFacility | null,
): SiteMetrics | null {
  if (!metrics || !facility) return metrics;
  if (facility.schematic || facility.provenance === 'client_garage') {
    return {
      ...metrics,
      stallsReachable: undefined,
    };
  }
  if (facility.provenance !== 'engine_garage') return metrics;
  // The facility graph here traces the garage only. Surface reachability
  // must be checked separately before either count is labeled as a site total.
  if (metrics.stallsDrawn != null && metrics.stallsDrawn > 0) return metrics;
  if (facility.counts.reachable == null) return metrics;
  return { ...metrics, stallsReachable: facility.counts.reachable };
}
