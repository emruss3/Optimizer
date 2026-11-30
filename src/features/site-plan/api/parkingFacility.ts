/**
 * Versioned ParkingFacility — the operable garage model (P0, 2026-11-30).
 *
 * Schematic outlines (client-synthesized convex hulls / dashed plates) are a
 * picture fallback only. They must never fill missing base geometry as
 * authoritative supply, fabricate a usable entry, or count as placed /
 * reachable stalls. A full G3 driving graph may arrive in later iterations;
 * this scaffold stops counting schematic hulls as supply and gives every
 * view one typed object with stable IDs.
 */
import type { Element, SiteMetrics } from '../../../engine/types';
import type { Polygon } from 'geojson';

export const PARKING_FACILITY_VERSION = 'parking_facility_v1' as const;

export type ParkingStallClass = 'standard' | 'ada' | 'ev' | 'compact' | 'visitor' | 'unknown';
export type ParkingProvenance =
  | 'engine_garage'
  | 'engine_surface_bay'
  | 'client_schematic'
  | 'unknown';

export interface ParkingPointFt {
  x: number;
  y: number;
  zFt?: number | null;
}

export interface ParkingStall {
  id: string;
  class: ParkingStallClass;
  levelId: string;
  /** Site feet when placed; null when the stall is only a count claim. */
  centroidFt: ParkingPointFt | null;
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
  atFt: ParkingPointFt | null;
  connectsLevelIds: string[];
}

export interface ParkingAisle {
  id: string;
  levelId: string;
  centerlineFt: ParkingPointFt[];
  widthFt: number | null;
}

export interface ParkingRamp {
  id: string;
  fromLevelId: string;
  toLevelId: string;
  /** Both landings required for a counted ramp. */
  lowerLandingFt: ParkingPointFt | null;
  upperLandingFt: ParkingPointFt | null;
  gradePct: number | null;
  centerlineFt: ParkingPointFt[];
}

export interface ParkingDrivingGraph {
  /** Node ids (access / aisle junctions / stall entries). */
  nodes: string[];
  /** Undirected edges: [fromId, toId]. Empty until a solver fills them. */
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

function isSchematicParking(e: Element): boolean {
  return e.type === 'parking'
    && (e.properties?.schematic === true || e.properties?.synthesized === true);
}

function isAuthoritativeStructured(e: Element): boolean {
  return e.type === 'parking'
    && e.properties?.structured === true
    && !isSchematicParking(e);
}

function stallCountOf(e: Element): number | null {
  const p = e.properties;
  return num(p?.stalls) ?? num(p?.parkingSpaces);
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

  const structuredAuthoritative = auth.length
    ? auth.reduce((s, e) => s + (stallCountOf(e) ?? 0), 0)
    : (auth.length === 0 && metrics?.stallsStructured != null && !schematic.length
      ? num(metrics.stallsStructured)
      : null);

  const schematicClaim = schematic.length
    ? schematic.reduce((s, e) => s + (stallCountOf(e) ?? 0), 0)
    : null;

  if (schematic.length && (schematicClaim == null || schematicClaim === 0)) {
    unknown.push('schematic garage outline present without a counted stall claim');
  } else if (schematic.length) {
    unknown.push('schematic garage outline is not counted as supply');
  }

  const modeled = num(metrics?.stallsReported)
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

/**
 * Build a ParkingFacility from rendered elements. Schematic plates keep
 * provenance `client_schematic` and `schematic: true` with candidate counts
 * only — never invent access, ramps, or reachable stalls.
 */
export function parkingFacilityFromElements(
  elements: Element[],
  opts: {
    planRevision?: string | null;
    metrics?: SiteMetrics | null;
    siteFrame?: ParkingFacility['siteFrame'];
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
  const schematic = isSchematicParking(primary) || structured.every(isSchematicParking);
  const truth = parkingSupplyTruth(elements, opts.metrics);
  const levelsN = Math.max(1, num(primary.properties?.levels) ?? 1);
  const below = Math.max(0, num(primary.properties?.belowGradeLevels) ?? 0);

  const levels: ParkingLevel[] = [];
  const stalls: ParkingStall[] = [];
  for (let i = 0; i < levelsN + below; i++) {
    const belowGrade = i < below;
    const id = `${primary.id}-L${belowGrade ? `B${below - i}` : i - below + 1}`;
    levels.push({
      id,
      index: belowGrade ? -(below - i) : i - below + 1,
      elevationFt: null,
      clearHeightFt: null,
      // Schematic: do not promote the hull as an authoritative slab.
      slab: schematic ? null : ((primary.geometry as Polygon | undefined) ?? null),
      openings: [],
      stallIds: [],
    });
  }

  // Authoritative garage may carry a stall count without per-stall geometry —
  // record count-only stalls with null centroids so IDs are stable later.
  const placedCount = schematic ? 0 : (truth.structuredAuthoritative ?? truth.drawnSurface ?? 0);
  if (!schematic && placedCount > 0 && levels[0]) {
    for (let i = 0; i < placedCount; i++) {
      const level = levels[i % levels.length]!;
      const id = `${primary.id}-stall-${i + 1}`;
      stalls.push({
        id,
        class: 'unknown',
        levelId: level.id,
        centroidFt: null,
        reachable: null,
      });
      level.stallIds.push(id);
    }
  }

  const entries = Array.isArray(primary.properties?.garageEntries)
    ? (primary.properties!.garageEntries as number[][])
    : [];
  const accessPoints: ParkingAccessPoint[] = schematic
    ? [] // never fabricate a usable entry from a schematic plate
    : entries.map((pt, i) => ({
      id: `${primary.id}-access-${i + 1}`,
      kind: 'portal' as const,
      atFt: Number.isFinite(pt?.[0]) && Number.isFinite(pt?.[1])
        ? { x: pt[0]!, y: pt[1]!, zFt: null }
        : null,
      connectsLevelIds: levels[0] ? [levels[0].id] : [],
    }));

  const deck = elements.find(e => e.type === 'greenspace');
  const candidate = schematic
    ? (truth.schematicClaim ?? truth.modeled)
    : (truth.structuredAuthoritative ?? truth.drawnSurface ?? truth.modeled);

  return {
    version: PARKING_FACILITY_VERSION,
    id: `facility:${primary.id}`,
    planRevision: opts.planRevision ?? null,
    provenance: schematic
      ? 'client_schematic'
      : (structured.length ? 'engine_garage' : 'engine_surface_bay'),
    schematic,
    siteFrame: opts.siteFrame ?? 'unknown',
    verticalDatum: 'unknown',
    levels,
    stalls,
    accessPoints,
    aisles: [],
    ramps: [],
    columns: [],
    walls: [],
    cores: [],
    deckCourtyard: schematic ? null : ((deck?.geometry as Polygon | undefined) ?? null),
    drivingGraph: { nodes: [], edges: [], reachableStallIds: [] },
    counts: {
      candidate: candidate ?? null,
      placed: schematic ? 0 : (truth.provided ?? 0),
      reachable: schematic ? null : truth.reachable,
      codeRequired: truth.codeRequired,
      underwritingTarget: truth.underwritingTarget,
      unknown: [
        ...truth.unknown,
        ...(schematic ? ['schematic facility — not a counted deliverable'] : []),
        ...(!schematic && truth.reachable == null ? ['reachable graph not evaluated'] : []),
      ],
    },
  };
}

/** Serialize with the plan revision for shared 2D / schedule / 3D / export. */
export function serializeParkingFacility(facility: ParkingFacility): string {
  return JSON.stringify(facility);
}
