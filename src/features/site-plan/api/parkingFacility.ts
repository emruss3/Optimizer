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
import { ringDistance } from './mfAccess';

export const PARKING_FACILITY_VERSION = 'parking_facility_v1' as const;

/** Typical clear height and stall module (feet, site). Canvas frame uses metres. */
const STALL_W_M = 2.7;       // 9 ft
const STALL_D_M = 5.5;       // 18 ft
const AISLE_W_M = 7.3;       // 24 ft two-way
const LEVEL_H_FT = 10;
const RAMP_GRADE = 0.12;
const PORTAL_TOL_M = 4;
const CURB_TOL_M = 3;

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
}

export interface ParkingLevel {
  id: string;
  index: number;
  /** Negative = below grade. */
  elevationFt: number | null;
  clearHeightFt: number | null;
  slab: Polygon | null;
  openings: Polygon[];
  stallIds: string[];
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

export interface ParkingAisle {
  id: string;
  levelId: string;
  centerlineFt: ParkingPoint[];
  widthFt: number | null;
}

export interface ParkingRamp {
  id: string;
  fromLevelId: string;
  toLevelId: string;
  /** Both landings required for a counted ramp. */
  lowerLandingFt: ParkingPoint | null;
  upperLandingFt: ParkingPoint | null;
  gradePct: number | null;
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
  const drawnSurfaceCount = surface.some(e => stallCountOf(e) != null)
    ? drawnSurface
    : (num(metrics?.stallsDrawn) ?? null);

  const auth = elements.filter(isAuthoritativeStructured);
  const schematic = elements.filter(isSchematicParking);
  const clientOperable = elements.filter(isClientOperableGarage);

  const structuredAuthoritative = auth.length
    ? auth.reduce((s, e) => s + (stallCountOf(e) ?? 0), 0)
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
  if (clientOperable.length) {
    unknown.push('client garage plate is modeled, not authoritative supply');
  }

  const modeled = num(metrics?.stallsModeled)
    ?? num(metrics?.stallsReported)
    ?? (clientModeled != null && structuredAuthoritative == null ? clientModeled : null)
    ?? (schematicClaim != null && structuredAuthoritative == null ? schematicClaim : null)
    ?? num(metrics?.stallsStructured)
    ?? null;

  const codeRequired = metrics?.parkingStatus === 'not_evaluated'
    ? null
    : (num(metrics?.stallsRequired) != null && (metrics!.stallsRequired as number) > 0
      ? num(metrics!.stallsRequired)
      : null);
  if (metrics?.parkingStatus === 'not_evaluated') {
    unknown.push('code requirement not evaluated');
  } else if (codeRequired == null && metrics != null) {
    unknown.push('code requirement unknown');
  }

  const underwritingTarget = num(metrics?.parkingStallsTargetAtMax);
  const reachable = num(metrics?.stallsReachable);

  const providedParts = [drawnSurfaceCount, structuredAuthoritative].filter((v): v is number => v != null);
  const provided = providedParts.length ? providedParts.reduce((a, b) => a + b, 0) : null;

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
 * Double-loaded stall modules along the long axis of a rectangular plate.
 * Returns stall centroids + a centerline aisle. Caps at `want` stalls.
 */
function layoutStallModules(
  ring: number[][],
  want: number,
  levelId: string,
  idPrefix: string,
  zFt: number,
): { stalls: ParkingStall[]; aisle: ParkingAisle | null } {
  if (want <= 0) return { stalls: [], aisle: null };
  const b = bboxOf(ring);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  if (!(w > 0 && h > 0)) return { stalls: [], aisle: null };

  const longX = w >= h;
  const along = longX ? w : h;
  const across = longX ? h : w;
  // Need aisle + two stall depths; if plate is too shallow, single-load one side.
  const double = across >= AISLE_W_M + 2 * STALL_D_M * 0.85;
  const usableAlong = Math.max(0, along - 2);
  const stallsPerRow = Math.max(1, Math.floor(usableAlong / STALL_W_M));
  const rows = double ? 2 : 1;
  const capacity = stallsPerRow * rows;
  const n = Math.min(want, capacity);

  const stalls: ParkingStall[] = [];
  const midAcross = (longX ? (b.minY + b.maxY) : (b.minX + b.maxX)) / 2;
  const aisleHalf = AISLE_W_M / 2;
  const stallCenterOffset = aisleHalf + STALL_D_M / 2;

  for (let i = 0; i < n; i++) {
    const row = double ? (i % 2) : 0;
    const col = double ? Math.floor(i / 2) : i;
    const t = (col + 0.5) / stallsPerRow;
    const alongPos = (longX ? b.minX : b.minY) + t * usableAlong + 1;
    const side = row === 0 ? -1 : 1;
    const acrossPos = midAcross + side * stallCenterOffset;
    const x = longX ? alongPos : acrossPos;
    const y = longX ? acrossPos : alongPos;
    const id = `${idPrefix}-stall-${i + 1}`;
    stalls.push({
      id,
      class: 'standard',
      levelId,
      centroidFt: { x, y, zFt },
      reachable: null,
    });
  }

  const a0: ParkingPoint = longX
    ? { x: b.minX + 1, y: midAcross, zFt }
    : { x: midAcross, y: b.minY + 1, zFt };
  const a1: ParkingPoint = longX
    ? { x: b.maxX - 1, y: midAcross, zFt }
    : { x: midAcross, y: b.maxY - 1, zFt };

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
  const levelsN = Math.max(1, num(primary.properties?.levels) ?? 1);
  const below = Math.max(0, num(primary.properties?.belowGradeLevels) ?? 0);
  const ring = ringOf(primary);
  const unknown: string[] = [...truth.unknown];

  const levels: ParkingLevel[] = [];
  for (let i = 0; i < levelsN + below; i++) {
    const belowGrade = i < below;
    const idx = belowGrade ? -(below - i) : i - below + 1;
    const id = `${primary.id}-L${belowGrade ? `B${below - i}` : idx}`;
    levels.push({
      id,
      index: idx,
      elevationFt: belowGrade ? idx * LEVEL_H_FT : (idx - 1) * LEVEL_H_FT,
      clearHeightFt: LEVEL_H_FT,
      // Schematic: do not promote the hull as an authoritative slab.
      slab: schematic ? null : ((primary.geometry as Polygon | undefined) ?? null),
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
  const claim = truth.structuredAuthoritative ?? (clientClaim || null) ?? truth.drawnSurface ?? 0;
  const perLevel = levelsN > 0 ? Math.ceil(claim / levelsN) : claim;

  if (ring && structured.length) {
    for (let li = 0; li < levels.length; li++) {
      const level = levels[li]!;
      const z = level.elevationFt ?? 0;
      const layout = layoutStallModules(ring, perLevel, level.id, `${primary.id}-L${level.index}`, z);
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

  // Portals from engine garageEntries (never invented when missing).
  const entries = Array.isArray(primary.properties?.garageEntries)
    ? (primary.properties!.garageEntries as number[][])
    : [];
  const portals: ParkingAccessPoint[] = [];
  for (let i = 0; i < entries.length; i++) {
    const pt = entries[i]!;
    if (!Number.isFinite(pt?.[0]) || !Number.isFinite(pt?.[1])) continue;
    const portal: ParkingAccessPoint = {
      id: `${primary.id}-portal-${i + 1}`,
      kind: 'portal',
      atFt: { x: pt[0]!, y: pt[1]!, zFt: levels[0]?.elevationFt ?? 0 },
      connectsLevelIds: levels[0] ? [levels[0].id] : [],
    };
    portals.push(portal);
    accessPoints.push(portal);
    nodes.push(portal.id);
  }
  if (!portals.length && structured.length) {
    unknown.push('no garage portal — engine did not emit an entry');
  }

  // Link portal → ground-level aisle when close enough.
  const groundAisle = aisles.find(a => a.levelId === levels[0]?.id);
  for (const portal of portals) {
    if (!portal.atFt || !groundAisle?.centerlineFt.length) continue;
    const near = groundAisle.centerlineFt.some(p => dist(portal.atFt!, p) <= PORTAL_TOL_M * 8)
      || dist(portal.atFt, groundAisle.centerlineFt[0]!) <= Math.max(PORTAL_TOL_M * 8, 40);
    if (near) edges.push([portal.id, groundAisle.id]);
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
  if (curb) {
    accessPoints.push(curb);
    nodes.push(curb.id);
    // Connect curb → nearest portal only when the curb is a real street edge.
    if (curbConnected && !curbAssumed && portals.length && curb.atFt) {
      let bestPortal: ParkingAccessPoint | null = null;
      let bestD = Infinity;
      for (const p of portals) {
        if (!p.atFt) continue;
        const d = dist(curb.atFt, p.atFt);
        if (d < bestD) { bestD = d; bestPortal = p; }
      }
      if (bestPortal) edges.push([curb.id, bestPortal.id]);
    }
  }

  // Multi-level ramps with both landings.
  if (levels.length >= 2 && portals[0]?.atFt && ring) {
    const b = bboxOf(ring);
    const portal = portals[0].atFt;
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
      if (i === 0 && portals[0]) edges.push([portals[0].id, ramp.id]);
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
    for (const s of stalls) s.reachable = seen.has(s.id);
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
  // Assumed / unevaluated curb → reachable null (never a counted 0 from a made-up edge).
  // Real ring + drive miss → 0. Real ring + connected → graph count.
  const reachableFinal = curbAssumed || (curb === null && unknown.some(u => /curb not evaluated|no parcel ring/i.test(u)))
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
    columns: [],
    walls: [],
    cores: [],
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
  if (facility.counts.reachable == null) return metrics;
  return { ...metrics, stallsReachable: facility.counts.reachable };
}
