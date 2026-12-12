/**
 * Multifamily site-plan generator client (Beat-TestFit M1+M2).
 *
 * fn_generate_mf_site_plan builds the whole site system server-side — entry
 * drive from the primary frontage, bar rows, parking streets, green courts,
 * amenity pad — grounded in typology_spec and the design context, with all
 * areas measured in EPSG:2274 true feet. The client renders it; it does not
 * re-measure or re-plan. Geometry converts 4326 → 3857 with the SAME function
 * the parcel outline uses, so alignment is guaranteed by construction.
 */
import { engineLong, isStatementTimeout } from './engineLong';
import { engineRpc, ENGINE_BUSY_CODE, ENGINE_BUSY_MESSAGE } from './engineGate';
import type { MfReworkToFit } from './reworkToFit';
import type { Element, SiteMetrics } from '../../../engine/types';
import type { LineString, MultiPolygon, Point, Polygon, Position } from 'geojson';
import { generateUnitMixForCount, UNIT_TYPE_DEFS, PARKING_RATIO_DEFAULTS, type UnitMixEntry } from '../../../engine/model';
import { lineToRect } from '../../../engine/seedToElements';
import { clipPolysToObstacles, unionPolys } from '../../../engine/validatePlan';
import { geom2274To4326 } from '../../../utils/tnStatePlane';
import { feature4326To3857 } from '../../../utils/reproject';
import { supabase } from '../../../lib/supabase';
import { hasSession } from '../../../lib/authSession';
import { withRpcDeadline } from '../../../lib/rpcRetry';
import type { ParcelFrontage } from './parcelFrontage';
import { toCanvasPolygon } from './generateSfPlan';
import polygonClipping from 'polygon-clipping';
import { isOutdoorAmenityName, outdoorAmenityKind } from '../scene/outdoorAmenity';
import { expandLargePoolDeck } from './largePoolDeck';
import { garageLevelStalls, withGarageLayout } from './parkingRecord';
import {
  attachParkingFacilityToElements,
  metricsFromParkingFacility,
  parkingFacilityFromElements,
  type ParkingFacility,
} from './parkingFacility';
import { isEntryRouteKind } from '../scene/entryRoute';
import { mfCountLimitsOf, noParkingRequiredBasis, type MfCountLimits, type MfCountLimitsRaw } from './countLimits';
import { readablePlanBasis } from './planBasisText';
import { planHomesOf } from './planHomes';
import {
  anchorSiteEntry,
  curbSpurPolygon,
  DRIVE_NEAR_FRONTAGE_FT,
  hasAccessLaneSide,
  nearestDriveFrontageContact,
  type Pt,
} from './entryAnchor';

/** Draw a connector for mid-block apron misses; gaps beyond entryAnchor tolerance are assumed. */
const GARAGE_CURB_CONNECT_FT = 200;
const FT_PER_M = 1 / 0.3048;

/** Planar area of a polygon's rings (outer minus holes), in the units of its coordinates. */
function planarArea(rings: Position[][]): number {
  const ring = (r: Position[]) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
  return rings.length ? ring(rings[0]) - rings.slice(1).reduce((s, r) => s + ring(r), 0) : 0;
}

/** Share of an amenity covered by planned residential buildings, and the building covering most of it. */

/**
 * The engine's grading for one apartment building (fn_mf_entry_grading, owner 2026-12-09: "the 3D, 2D, grading and
 * Proforma always need to work in tandem"). The floor travels as padElevationFt, which the 3D grading takes as the pad
 * (render3d/terrain enginePad) instead of fitting its own, so the view, the unit count and the pro forma use one floor.
 */
export function engineEntryProps(b: Record<string, unknown>, plan?: { entry_grading?: unknown } | null): Record<string, unknown> {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const out: Record<string, unknown> = {};
  const pad = n(b.pad_elevation_ft); if (pad != null) out.padElevationFt = pad;
  // the building's code program (engine fn_mf_building_code, owner 2026-12-09: two exit stairs where required, an elevator
  // only where height and homes justify it): the floor plates draw these stairs and this elevator, not their own count
  const stairs = n(b.exit_stairs); if (stairs != null) out.engineExitStairs = stairs;
  if (typeof b.elevator === 'boolean' && stairs != null) out.engineElevator = b.elevator;
  const code = b.building_code as { elevator_cars?: unknown; stories?: unknown; homes_per_floor?: unknown; homes?: unknown } | undefined;
  const cars = n(code?.elevator_cars); if (cars != null && stairs != null) out.engineElevatorCars = cars;
  // what the program was counted for: the plates take it only where it describes the building the plan draws
  // (scene/buildingCodeGuard; 1011 21st Ave N, 12-11: a 6-story bar counted as 1 story, no stair and no elevator)
  const codeStories = n(code?.stories); if (codeStories != null && stairs != null) out.engineCodeStories = codeStories;
  const codePerFloor = n(code?.homes_per_floor); if (codePerFloor != null && stairs != null) out.engineCodeHomesPerFloor = codePerFloor;
  const codeHomes = n(code?.homes); if (codeHomes != null && stairs != null) out.engineCodeHomes = codeHomes;
  if (typeof b.entry_tied === 'boolean') out.entryTied = b.entry_tied;
  if (typeof b.entry_reachable === 'boolean') out.entryReachable = b.entry_reachable;
  const gap = n(b.entry_gap_ft); if (gap != null) out.entryGapFt = gap;
  const bw = n(b.buried_wall_ft); if (bw != null && bw > 0) out.buriedWallFt = bw;
  const nu = n(b.nonunit_sf); if (nu != null && nu > 0) out.nonunitSf = nu;
  // the buried stretches of first-floor wall, canvas EPSG:3857: the ground-floor plan puts no homes along them
  const bl = b.buried_wall_geom_2274 as { type?: string; coordinates?: unknown } | undefined;
  if (bl && Array.isArray(bl.coordinates) && (bl.type === 'LineString' || bl.type === 'MultiLineString')) {
    const lines = (bl.type === 'LineString' ? [bl.coordinates] : bl.coordinates) as number[][][];
    try {
      const w = lines.filter(l => Array.isArray(l) && l.length >= 2).map(l => (seedTo3857({ type: 'LineString', coordinates: l } as LineString)).coordinates as number[][]);
      if (w.length) out.buriedWall3857 = w;
    } catch { /* a line that will not project is left off; the counts still carry the buried wall */ }
  }
  // the structure's entrance route, door to paving (on the bar the engine picked as its primary entrance): a walk, a ramp or
  // entry stairs, the same line on the 2D plan, the sheet and the 3D
  const route = b.entry_route_geom_2274 as { type?: string; coordinates?: unknown } | undefined;
  if (b.entry_primary === true && route?.type === 'LineString' && Array.isArray(route.coordinates) && route.coordinates.length >= 2) {
    try {
      out.entryRoute3857 = (seedTo3857({ type: 'LineString', coordinates: route.coordinates } as LineString)).coordinates as number[][];
      if (isEntryRouteKind(b.entry_route_kind)) out.entryRouteKind = b.entry_route_kind;
      const rise = n(b.entry_rise_ft); if (rise != null) out.entryRiseFt = rise;
      const risers = n(b.entry_risers); if (risers != null) out.entryRisers = risers;
      const runs = n(b.entry_ramp_runs); if (runs != null) out.entryRampRuns = runs;
      if (typeof b.entry_access === 'string') out.entryAccess = b.entry_access;
    } catch { /* a route that will not project is left off */ }
  }
  // the engine's parking court (three points on its plane, EPSG:2274 ft): the 3D paves this plane, not a fit of its own
  const court = (plan?.entry_grading as { court_plane_pts_2274?: unknown } | undefined)?.court_plane_pts_2274;
  if (Array.isArray(court) && court.length === 3 && court.every(q => Array.isArray(q) && q.length === 3 && q.every(v => typeof v === 'number' && Number.isFinite(v)))) {
    out.courtPlanePts2274 = court as number[][];
  }
  // parking terraces (fn_mf_terrace_plan): paving level with a building's floor near its entrance, ramped back to the court
  const terr = (plan?.entry_grading as { parking_terraces?: unknown } | undefined)?.parking_terraces;
  if (Array.isArray(terr) && terr.length) {
    const list = terr.flatMap(t => {
      const q = t as { x?: unknown; y?: unknown; z_ft?: unknown; r_ft?: unknown; ramp_ft?: unknown; ramp_geom_2274?: { type?: string; coordinates?: unknown } };
      const x = n(q.x), y = n(q.y), zFt = n(q.z_ft), rFt = n(q.r_ft), rampFt = n(q.ramp_ft);
      if (x == null || y == null || zFt == null || rFt == null || rampFt == null) return [];
      const ring = q.ramp_geom_2274?.type === 'Polygon' && Array.isArray(q.ramp_geom_2274.coordinates) ? (q.ramp_geom_2274.coordinates as number[][][])[0] : undefined;
      return [{ x, y, zFt, rFt, rampFt, ...(ring && ring.length >= 4 ? { ramp2274: ring } : {}) }];
    });
    if (list.length) out.parkingTerraces2274 = list;
  }
  return out;
}

export function amenityHost(amenity: Polygon, buildings: Element[]): { index: number; share: number } | null {
  const a = planarArea(amenity.coordinates as Position[][]);
  if (!(a > 0)) return null;
  let best: { index: number; share: number } | null = null;
  buildings.forEach((b, index) => {
    const g = b.geometry as Polygon | undefined;
    if (b.type !== 'building' || b.properties?.use !== 'residential' || g?.type !== 'Polygon') return;
    try {
      const inter = polygonClipping.intersection(amenity.coordinates as never, g.coordinates as never);
      const share = inter.reduce((s, poly) => s + planarArea(poly as Position[][]), 0) / a;
      if (share > (best?.share ?? 0)) best = { index, share };
    } catch { /* a malformed ring leaves the amenity standalone */ }
  });
  return best;
}

/** An amenity at least this share inside a residential building is that building's ground floor
 *  (engine flag amenity_program_ground_floor_v1: "a clubhouse occupies the ground floor of the building
 *  nearest the arrival"), not a second building on the same footprint. Below it, it is a standalone clubhouse. */
export const AMENITY_GROUND_FLOOR_SHARE = 0.5;

/** Puts each amenity either into its host building's ground floor or on the sheet as its own one-story building. */
function placeAmenity(elements: Element[], amenity: Element): void {
  if (amenity.properties?.outdoor === true || isOutdoorAmenityName(amenity.name)) {
    elements.push(amenity);
    return;
  }
  const host = amenityHost(amenity.geometry as Polygon, elements);
  if (host && host.share >= AMENITY_GROUND_FLOOR_SHARE) {
    const b = elements[host.index];
    b.properties = {
      ...b.properties,
      groundFloorUse: 'amenity',
      groundFloorAmenityName: amenity.name,
      groundFloorAmenitySqFt: (amenity.properties as { areaSqFt?: number } | undefined)?.areaSqFt,
    };
    return;
  }
  elements.push(amenity);
}

/** Matches the server's average-unit assumption (units = GFA / 950). */
const AVG_UNIT_SF = 950;

interface MfGeom {
  geom: unknown;
}
interface MfBuilding extends MfGeom {
  i: number;
  footprint_sqft?: number;
  floors?: number;
  /** Townhome rows: unit count the server placed (th_context_v1). Apartment bars: the homes the market program puts here */
  units?: number;
  /** Apartment bars: the market program's homes by type in this building (fn_mf_unit_program_feedback, owner 2026-11-30) */
  unit_mix?: Record<string, number> | null;
  /** User-pinned bar (edit-as-regeneration): kept verbatim by the generator */
  pinned?: boolean;
  pin_index?: number;
}

/** A pinned bar constraint: 4326 polygon + floors, echoed by the generator. */
export interface MfPin {
  geom: unknown;
  floors?: number;
}
interface MfParking extends MfGeom {
  stalls?: number;
}
interface MfAmenity extends MfGeom {
  name?: string;
  area_sqft?: number;
}
interface MfGreen extends MfGeom {
  area_sqft?: number;
  /** podium_v1: 'podium_deck_courtyard' (on the garage deck) or 'at_grade_courtyard' (an open pocket the wings wrap, podium-courts-1) */
  role?: string;
}

export interface MfPlanResponse {
  /** Present only after authenticating and reading a captured historical option. */
  archiveFrame?: { parcel: Polygon | MultiPolygon; frontage: ParcelFrontage };
  /** The design-model pick (fn_mf_ai_design): which plan won between the engine's own plan and the model's
   *  plans, by the rule in training.ai_config 'mf_ai_default'. Absent when no pick has run for this parcel yet. */
  ai_pick?: MfAiPick;
  /** What the engine applied from plan feedback (fn_mf_feedback_steer_plan, release feedback-steer-mf-1). Absent: no note reaches this parcel. */
  feedback?: {
    own_ids?: string[]; own_params?: Record<string, unknown>; own_pattern?: string; own?: 'applied' | 'failed';
    guidance_ids?: string[]; lessons?: string[]; guidance?: 'won' | 'lost';
    units?: { notes?: number; lessons?: number }; fails?: { notes?: number; lessons?: number };
  } | null;
  design_source?: string;
  /** The market's unit program on the plan (fn_mf_unit_program_feedback): sizes and rents by type from the rent comps */
  unit_program_feedback?: {
    units?: number | null; units_generator?: number | null; binding?: string | null;
    unit_mix?: Record<string, number> | null; by_type?: Record<string, { net_sf?: number | null; rent_month?: number | null }> | null;
    /** what limits the count and what it costs; the engine puts it in `metrics.unit_program.limits` (api/countLimits) */
    limits?: MfCountLimitsRaw | null;
  } | null;
  parcel_ogc_fid?: number;
  typology?: string;
  seed?: number;
  pins?: MfPin[];
  parent_candidate_id?: string | null;
  plan_basis?: string;
  session_id?: string;
  candidate_id?: string;
  persisted?: boolean;
  /** Context-contract fields (generator_version mf_context_v2*) */
  context_id?: string;
  context_version?: string;
  context_hash?: string;
  generator_version?: string;
  score_version?: string;
  program_prior_version?: string;
  score_total?: number;
  score_components?: Record<string, number>;
  /** How the Regrid precedent set was selected (planner_context_v2) */
  regrid_precedent_selection?: Record<string, unknown>;
  buildings?: MfBuilding[];
  parking?: MfParking[];
  drives?: MfGeom[];
  greens?: MfGreen[];
  amenity?: MfAmenity[];
  metrics?: Record<string, number | string | null>;
  flags?: unknown;
  /** The engine's redraw of the buildings until their floors hold the planned homes, or why it did not run (api/reworkToFit) */
  rework_to_fit?: MfReworkToFit | null;
  /** Degenerate-generation message (e.g. envelope too shallow) */
  generation?: string;
  error?: string;
}

/** Server-plan elements are identified by prefix so a regenerate REPLACES. */
export function isMfPlanElement(el: Pick<Element, 'id'>): boolean {
  return el.id.startsWith('mfgen-');
}

const mNum = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/**
 * A bar's homes as the market program places them (owner 2026-11-30: the planner uses the market unit mix): counts by
 * type from the engine, sizes and rents from the program's rent comps. Null when the plan carries no program, and the
 * standard mix stands in.
 */
export function marketMixForBar(
  mix: Record<string, number> | null | undefined,
  byType: Record<string, { net_sf?: number | null; rent_month?: number | null }> | null | undefined,
): UnitMixEntry[] | null {
  if (!mix || typeof mix !== 'object') return null;
  const rows = UNIT_TYPE_DEFS
    .filter(d => Number(mix[d.type]) > 0)
    .map(d => ({
      type: d.type,
      count: Math.round(Number(mix[d.type])),
      avgSqft: Number(byType?.[d.type]?.net_sf) > 0 ? Number(byType?.[d.type]?.net_sf) : d.avgSqft,
      rentPerMonth: Number(byType?.[d.type]?.rent_month) > 0 ? Number(byType?.[d.type]?.rent_month) : d.rentPerMonth,
      parkingRatio: PARKING_RATIO_DEFAULTS[d.type],
    }));
  return rows.length ? rows : null;
}

/**
 * Map the generator response onto canvas elements + planner metrics.
 * Areas come from the response (EPSG:2274 backend truth), never re-measured.
 */
export function mfPlanToElements(resp: MfPlanResponse): {
  elements: Element[];
  metrics: SiteMetrics | null;
  basis: string | null;
  flags: string[];
  /** what limits the home count and what it costs, as the engine's unit program reports it */
  limits: MfCountLimits | null;
} {
  const now = new Date().toISOString();
  const elements: Element[] = [];
  const meta = { createdAt: now, updatedAt: now, source: 'ai-generated' as const };

  const isTownhome = resp.typology === 'townhome';
  const mNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  for (const b of resp.buildings ?? []) {
    const poly = toCanvasPolygon(b.geom);
    if (!poly) continue;
    // either name, as in the seed family (storyCount): this family says `floors`
    const floors = storyCount(b as { stories?: unknown; floors?: unknown }, (resp.metrics ?? {}) as { stories?: unknown; floors?: unknown }, b.footprint_sqft ?? null, null).stories;
    // Townhome rows carry their real unit count; apartment bars estimate
    // from GFA at the server's average-unit assumption.
    const unitsForBar = Math.max(
      1,
      Math.round(b.units ?? ((b.footprint_sqft ?? 0) * floors) / AVG_UNIT_SF)
    );
    // A townhome row is NOT an apartment floorplate: each unit is a
    // full-depth party-wall slice with its own entrance — no corridor, no
    // studio/1BR program. The row carries its true unit form (count + width
    // from the generator) and a single honest mix row; the canvas renders
    // party-wall slices from `th`, never computeFloorplate.
    const thRow = isTownhome && b.units
      ? {
          units: Math.max(1, Math.round(b.units)),
          unitWFt: mNum(resp.metrics?.unit_w_ft),
          unitDFt: mNum(resp.metrics?.unit_d_ft),
        }
      : null;
    elements.push({
      // Pinned bars keep a STABLE id across regenerations (index-based ids
      // renumber every solve, which would break live-drag element identity)
      id: b.pinned ? `mfgen-pin-${b.pin_index ?? 0}` : `mfgen-bldg-${b.i}`,
      type: 'building',
      name: thRow ? `Townhomes ${b.i} · ${b.units}u` : `Building ${b.i}`,
      geometry: poly,
      properties: {
        areaSqFt: b.footprint_sqft,
        floors,
        stories: floors,
        ...(thRow
          ? {
              th: thRow,
              unitMix: [{
                type: 'townhome' as const,
                count: thRow.units,
                avgSqft: thRow.units > 0 ? ((b.footprint_sqft ?? 0) * floors) / thRow.units : 0,
                rentPerMonth: 0,
                parkingRatio: 2.0, // garage + apron: each unit parks itself
              }],
            }
          : { unitMix: marketMixForBar(b.unit_mix, resp.unit_program_feedback?.by_type) ?? generateUnitMixForCount(unitsForBar) }),
        use: 'residential',
        color: b.pinned ? '#2563EB' : '#3B82F6',
        pinned: b.pinned ?? false,
        pinIndex: b.pin_index,
        ...engineEntryProps(b as unknown as Record<string, unknown>, resp as { entry_grading?: unknown }),
      },
      metadata: meta,
    });
  }

  (resp.amenity ?? []).forEach((a, idx) => {
    const poly = toCanvasPolygon(a.geom);
    if (!poly) return;
    placeAmenity(elements, {
      id: `mfgen-amenity-${idx + 1}`,
      type: 'building',
      name: a.name ?? 'Clubhouse',
      geometry: poly,
      properties: { areaSqFt: a.area_sqft, floors: 1, stories: 1, use: 'amenity', color: '#F59E0B' },
      metadata: meta,
    } as Element);
  });

  // Defensive family guard (Eric's 2026-08-04 console): a seed payload
  // reaching this LEGACY mapper crashed on `.forEach` — parking is an OBJECT
  // in the seed family. Family detection routes correctly upstream; if a
  // mixed/unknown shape ever lands here anyway, skip rather than throw.
  (Array.isArray(resp.parking) ? resp.parking : []).forEach((p, idx) => {
    const poly = toCanvasPolygon(p.geom);
    if (!poly) return;
    // Townhome "parking" is garage aprons — each dwelling parks itself off
    // the lane. Striping them like an apartment surface lot is exactly the
    // "small multifamily" misread; they render as plain driveway aprons.
    elements.push({
      id: `mfgen-park-${idx + 1}`,
      type: 'parking',
      name: isTownhome
        ? p.stalls ? `Aprons · ${p.stalls} stalls` : 'Garage aprons'
        : p.stalls ? `Parking · ${p.stalls} stalls` : 'Parking',
      geometry: poly,
      // parkingSpaces is the canvas's stall-count vocabulary (bay labels)
      properties: {
        stalls: p.stalls,
        parkingSpaces: p.stalls,
        color: isTownhome ? '#D8DEE6' : '#CBD5E1',
        ...(isTownhome ? { apron: true } : {}),
      },
      metadata: meta,
    });
  });

  (resp.drives ?? []).forEach((dr, idx) => {
    const poly = toCanvasPolygon(dr.geom);
    if (!poly) return;
    elements.push({
      id: `mfgen-drive-${idx + 1}`,
      type: 'circulation',
      name: idx === 0 ? 'Main Drive' : `Drive ${idx + 1}`,
      geometry: poly,
      properties: { color: '#94A3B8' },
      metadata: meta,
    });
  });

  (resp.greens ?? []).forEach((g, idx) => {
    const poly = toCanvasPolygon(g.geom);
    if (!poly) return;
    // named by role, so the deck courtyard reads as the deck and an at-grade courtyard is never taken for garage
    const name = g.role === 'podium_deck_courtyard' ? 'Podium deck courtyard' : g.role === 'at_grade_courtyard' ? 'Courtyard at grade' : 'Open space';
    elements.push({
      id: `mfgen-green-${idx + 1}`,
      type: 'greenspace',
      name,
      geometry: poly,
      properties: { areaSqFt: g.area_sqft, color: '#86EFAC', ...(g.role ? { role: g.role } : {}), ...(g.role === 'at_grade_courtyard' ? { label: 'Courtyard at grade', atGrade: true } : {}) },
      metadata: meta,
    });
  });

  const m = resp.metrics ?? {};
  const gfa = mNum(m.gfa_sqft);
  // Provided = what the drawn bays hold when each carries a count (the labels
  // on the sheet); the engine's summary rides along as reported.
  const parkingList = Array.isArray(resp.parking) ? resp.parking : [];
  const stallsDrawn = parkingList.length > 0 && parkingList.every(p => typeof p?.stalls === 'number' && (p.stalls as number) >= 0)
    ? parkingList.reduce((s, p) => s + Math.round(p.stalls as number), 0)
    : undefined;
  const stallsReported = mNum(m.stalls);
  const summaryDisagrees = stallsDrawn != null && stallsReported != null && stallsDrawn !== stallsReported;
  const metrics: SiteMetrics | null = gfa
    ? ({
        totalBuiltSF: gfa,
        siteCoveragePct: mNum(m.coverage_pct) ?? 0,
        achievedFAR: mNum(m.far) ?? 0,
        parkingRatio: mNum(m.parking_ratio_provided) ?? 0,
        openSpacePct: mNum(m.open_space_pct) ?? 0,
        totalUnits: planHomesOf(m as Record<string, unknown>) ?? undefined,
        stallsProvided: stallsDrawn ?? stallsReported,
        stallsRequired: mNum(m.stalls_required),
        stallsDrawn,
        stallsReported,
        ...parkingStatusOf(stallsDrawn, stallsReported),
        // Server plans are constructed inside the setback envelope; parking
        // shortfall is surfaced via stalls (red) + plan-basis flag, not as a
        // zoning violation. Consumers (KpiStrip) need these present.
        violations: [],
        zoningCompliant: true,
        // The solver's own optimization verdict travels VERBATIM — the UI
        // must never re-infer what the server has already proven.
        optimizationStatus: typeof m.optimization_status === 'string' ? m.optimization_status : undefined,
        optimizationProof:
          m.optimization_proof && typeof m.optimization_proof === 'object'
            ? (m.optimization_proof as Record<string, unknown>)
            : undefined,
        parkingRegime: typeof m.regime === 'string' ? m.regime : undefined,
        regimeComparison:
          m.regime_comparison && typeof m.regime_comparison === 'object'
            ? (m.regime_comparison as Record<string, unknown>)
            : undefined,
      } as SiteMetrics)
    : null;

  return {
    elements,
    metrics,
    basis: readablePlanBasis(resp.plan_basis, metrics),
    flags: [
      ...new Set([
        // Deduped: best-effort pinned solves append their marker once per
        // softened gate — counts ("+n") must reflect DISTINCT reasons.
        ...(Array.isArray(resp.flags) ? (resp.flags as unknown[]).filter((f): f is string => typeof f === 'string') : []),
        ...(summaryDisagrees ? ['parking_summary_disagrees'] : []),
      ]),
    ],
    limits: mfCountLimitsOf(resp),
  };
}

// ── seed_v2 payload family (order-6) ─────────────────────────────────────────
// The DEFAULT fn_generate_mf_site_plan_v2 is the deterministic seed generator:
// buildings arrive as ONE connected S/C-form polygon per structure in native
// EPSG:2274 (`geom_2274`, `is_single_polygon`), drives as {entry_2274,
// spine_2274} skeletons, parking as ONE object with structured dual ratios,
// metrics as {gsf, units, stalls, stories, capture_pct, parking_limited, mix}.
// The search core (deep/persist path) at fn_generate_mf_site_plan_v2_search
// still returns the legacy family above — both must render.

interface SeedFamilyGeom {
  type: string;
  coordinates: unknown;
}
export interface SeedFamilyStructure {
  structure_id?: number | string | null;
  structure_group?: number | string | null;
  building_code?: { construction?: string | null } | null;
  geom_2274?: SeedFamilyGeom | null;
  footprint_sqft?: number | null;
  gsf?: number | null;
  /** the market program's homes in this building and their mix (fn_mf_unit_program_feedback, owner 2026-11-30) */
  units?: number | null;
  unit_mix?: Record<string, number> | null;
  stories?: number | null;
  composition_note?: string | null;
  is_single_polygon?: boolean | null;
  /** L-form seeds carry per-leg metadata for continuous unit striping. */
  legs_meta?: unknown;
  /** 2026-10-07 wrap bars: the bar's name on the sheet ('frontage bar',
   *  'rear bar', 'side bar'), kind 'wrap_bar', the levels that are units and
   *  whether the bar stands on the garage deck. */
  name?: string | null;
  kind?: string | null;
  residential_levels?: number | null;
  over_garage?: boolean | null;
  /** 2026-11-27 podium_v1: parking levels in the plate under the homes. */
  podium_levels?: number | null;
  role?: string | null;
}
export interface SeedFamilyParking extends SeedGarageDetails {
  /** 2026-09-09 aisle-first seed: a bay is a stall band beside an aisle and
   *  carries its own stall count and row count (1, or 2 back to back) */
  bays?: Array<{ geom_2274?: SeedFamilyGeom | null; area_sqft?: number | null; stalls?: number | null; rows?: number | null }> | null;
  stalls?: number | null;
  strategy?: string | null;
  /** True when stalls live in a structure (podium_v1), even with no garage outline yet. */
  structured?: boolean | null;
  /** Podium: stalls on the ground / podium level of the plate. */
  ground_level_stalls?: number | null;
  /** Podium: parking levels below grade (ramps must reach them). */
  levels_below_grade?: number | null;
  stalls_per_level?: number | null;
  stalls_required?: number | null;
  /** Adequacy — stalls as % of the PLACED program's need (the honest number). */
  pct_of_placed_need?: number | null;
  /** Ambition — stalls as % of the max-target program's need. */
  pct_of_max_need?: number | null;
  stalls_required_at_placed?: number | null;
  stalls_target_at_max?: number | null;
  /** The code basis of stalls_required, e.g. "Urban Zoning Overlay: no minimum (Metro 2022)". */
  legal_basis?: string | null;
  /** The market ratio's stalls where the code asks for fewer (never a requirement). */
  market_target?: number | null;
  /** 2026-10-07 wrap: the garage under the deck — its footprint, levels and
   *  stalls; the surface `bays` are the visitor strip only. */
  garage?: SeedFamilyGarage | null;
}
interface SeedResidentRoute {
  id:string; garage_index:number; building_structure_id:number|string; story:number; shared_datum?:boolean; connection?:'same-level'|'core';
  garage_walk_2274?:SeedFamilyGeom; garage_door_2274?:SeedFamilyGeom;
  core?: { id:string; kind:'elevator'|'stair'; shaft_2274?:SeedFamilyGeom; garage_landing_2274?:SeedFamilyGeom; building_landing_2274?:SeedFamilyGeom };
  corridor_2274?:SeedFamilyGeom; unit_door_2274?:SeedFamilyGeom; unit_label?:string;
}
interface SeedGarageDetails {
  deck_zones?: Array<{index:number; label:string; elevation_ft:number; geom_2274:SeedFamilyGeom; deck_group?:string; street_entry?:boolean; stalls?:number}> | null;
  resident_routes?: SeedResidentRoute[] | null;
  ramps?: Array<{ from_index:number; to_index:number; width_ft:number; centerline_2274:SeedFamilyGeom }> | null;
  reservations?: Array<{ floor_index:number; kind:'column'|'wall'|'core'|'pedestrian'; geom_2274:SeedFamilyGeom }> | null;
}
export interface SeedFamilyGarage extends SeedGarageDetails {
  geom_2274?: SeedFamilyGeom | null;
  area_sqft?: number | null;
  levels?: number | null;
  stalls_per_level?: number | null;
  capacity_stalls?: number | null;
  stalls?: number | null;
  sf_per_stall?: number | null;
  entry_2274?: SeedFamilyGeom | null;
  entry_rear_2274?: SeedFamilyGeom | null;
}
/** A named open-space or amenity pad in native 2274 (the wrap's courtyard
 *  on the deck, its pool deck). */
export interface SeedFamilyPad {
  name?: string | null;
  geom_2274?: SeedFamilyGeom | null;
  area_sqft?: number | null;
  /** podium_v1: 'podium_deck_courtyard' or 'at_grade_courtyard' (podium-courts-1) */
  role?: string | null;
  /** an amenity's courtyard: 'podium_deck_courtyard' or 'at_grade_courtyard' (the pool's role is then 'courtyard_pool') */
  host?: string | null;
}
export interface SeedFamilyDrive {
  entry_2274?: SeedFamilyGeom | null;
  spine_2274?: SeedFamilyGeom | null;
  geom_2274?: SeedFamilyGeom | null;
  /** 'access' = the seed's drive network (2026-09-04): lane from the curb,
   *  aisle strip along the building, connectors to every bay head */
  kind?: string | null;
  /** podium_v1: 'garage_entry' is the apron from the street to the plate. */
  role?: string | null;
  /** the drive's name on the sheet when the generator gives one ('Rear drive') */
  name?: string | null;
  area_sqft?: number | null;
  lane_ft?: number | null;
}

/** Midpoint of a polygon ring (Mercator or 2274 — any planar frame). */
function ringMid(ring: number[][]): number[] | null {
  if (!ring.length) return null;
  let sx = 0, sy = 0, n = 0;
  for (const p of ring) {
    if (!Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) continue;
    sx += p[0]!; sy += p[1]!; n++;
  }
  return n ? [sx / n, sy / n] : null;
}

/**
 * Where a car enters structured parking when the engine gave an apron or curb
 * point but no garage.entry_*. Prefer a garage_entry drive, then any access entry.
 */
function garageEntriesFromDrives(drives: SeedFamilyDrive[] | null | undefined): number[][] {
  const out: number[][] = [];
  for (const dr of drives ?? []) {
    if (dr.role !== 'garage_entry' && dr.kind !== 'garage_entry') continue;
    try {
      if (dr.entry_2274 && (dr.entry_2274 as { type?: string }).type === 'Point') {
        const c = (seedTo3857(dr.entry_2274) as unknown as { coordinates: number[] }).coordinates;
        if (Number.isFinite(c?.[0]) && Number.isFinite(c?.[1])) out.push([c[0]!, c[1]!]);
        continue;
      }
      if (dr.geom_2274) {
        const poly = seedTo3857(dr.geom_2274 as Polygon);
        const mid = ringMid((poly.coordinates[0] ?? []) as number[][]);
        if (mid) out.push(mid);
      }
    } catch { /* one bad apron must not sink the plan */ }
  }
  if (out.length) return out;
  for (const dr of drives ?? []) {
    if (!dr.entry_2274 || (dr.entry_2274 as { type?: string }).type !== 'Point') continue;
    try {
      const c = (seedTo3857(dr.entry_2274) as unknown as { coordinates: number[] }).coordinates;
      if (Number.isFinite(c?.[0]) && Number.isFinite(c?.[1])) out.push([c[0]!, c[1]!]);
    } catch { /* skip */ }
  }
  return out;
}

/** Deck/court pads only — not perimeter landscape strips that would inflate a schematic plate. */
function isDeckCourtGreen(g: Element): boolean {
  if (g.type !== 'greenspace') return false;
  // a courtyard at grade (podium-courts-1) is open ground the wings wrap, not part of the garage plate
  if (g.properties?.atGrade === true || g.properties?.role === 'at_grade_courtyard') return false;
  const name = `${g.name ?? ''} ${String((g.properties as { label?: string } | undefined)?.label ?? '')}`.toLowerCase();
  return /court|deck|podium|garage/.test(name);
}

/**
 * Podium_v1 (and any structured plan) may count stalls with no garage outline.
 * Build the plate from the buildings that stand over the garage plus any court
 * on the deck, so 3D and Section have a volume to draw.
 * When pieces do not touch, take a convex hull of all vertices so the plate
 * keeps every bar/court (union's MultiPolygon would otherwise drop all but
 * the first piece — PR #276 review).
 */
function synthesizeGaragePlate(buildings: Element[], greens: Element[]): Polygon | null {
  const over = buildings.filter(b => b.type === 'building' && b.properties?.overGarage === true);
  // Prefer over-garage buildings. If none are tagged, fall back to residential
  // footprints but only court/deck greens — never perimeter landscape (PR #276).
  const base = over.length ? over : buildings.filter(b => b.type === 'building' && b.properties?.use === 'residential');
  const courtGreens = greens.filter(isDeckCourtGreen);
  const rings: number[][][][] = [];
  for (const el of [...base, ...courtGreens]) {
    const coords = el.geometry?.coordinates as number[][][] | number[][][][] | undefined;
    if (!coords?.length) continue;
    const polys = Array.isArray(coords[0]?.[0]?.[0]) ? coords as number[][][][] : [coords as number[][][]];
    for (const poly of polys) {
      const ring = poly[0];
      if (ring && ring.length >= 4) rings.push([ring as number[][]]);
    }
  }
  if (!rings.length) return null;
  const close = (outer: number[][]) => (
    outer[0]![0] === outer[outer.length - 1]![0] && outer[0]![1] === outer[outer.length - 1]![1]
      ? outer
      : [...outer, outer[0]!]
  );
  const hullOf = (pts: number[][]): number[][] => {
    const uniq = pts.filter((p, i, a) => Number.isFinite(p[0]) && Number.isFinite(p[1])
      && a.findIndex(q => q[0] === p[0] && q[1] === p[1]) === i) as Array<[number, number]>;
    if (uniq.length < 3) return close(uniq);
    const sorted = [...uniq].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
      (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list: Array<[number, number]>) => {
      const h: Array<[number, number]> = [];
      for (const p of list) {
        while (h.length >= 2 && cross(h[h.length - 2]!, h[h.length - 1]!, p) <= 0) h.pop();
        h.push(p);
      }
      h.pop();
      return h;
    };
    return close([...half(sorted), ...half([...sorted].reverse())]);
  };
  try {
    const u = rings.length === 1
      ? rings
      : (polygonClipping.union(rings[0] as never, ...rings.slice(1).map(r => r as never)) as number[][][][]);
    const pieces = u.map(poly => close(poly[0]!)).filter(r => r.length >= 4);
    if (!pieces.length) return null;
    if (pieces.length === 1) return { type: 'Polygon', coordinates: [pieces[0]!] };
    return { type: 'Polygon', coordinates: [hullOf(pieces.flat())] };
  } catch {
    const ring = base[0]?.geometry?.coordinates?.[0];
    return ring && ring.length >= 4 ? { type: 'Polygon', coordinates: [ring as number[][]] } : null;
  }
}
/** 2026-09-04: where the seed reserved the access lane. */
export interface SeedFamilyAccess {
  side?: string | null;
  lane_ft?: number | null;
  lane_fit_left?: number | null;
  lane_fit_right?: number | null;
}
export interface SeedFamilyResponse {
  parcel_ogc_fid?: number;
  typology?: string;
  seed?: number;
  context_id?: string;
  generator_version?: string;
  score_total?: number;
  persisted?: boolean;
  buildings?: SeedFamilyStructure[];
  unit_program_feedback?: MfPlanResponse['unit_program_feedback'];
  drives?: SeedFamilyDrive[];
  access?: SeedFamilyAccess | null;
  parking?: SeedFamilyParking | null;
  /** 2026-10-07 wrap: the courtyard on the deck and the pool deck in it */
  greens?: SeedFamilyPad[] | null;
  amenity?: SeedFamilyPad[] | null;
  metrics?: {
    gsf?: number | null;
    units?: number | null;
    stalls?: number | null;
    stories?: number | null;
    capture_pct?: number | null;
    parking_limited?: boolean | null;
    mix?: Array<{ pct?: number | null; type?: string | null; units?: number | null }> | null;
    /** the wrap generator reports these; the seed does not */
    garage_levels?: number | null;
    residential_levels?: number | null;
    far?: number | null;
    coverage_pct?: number | null;
    building_coverage_pct?: number | null;
    open_space_pct?: number | null;
    unit_program?: { net_sf?: number | null; efficiency?: number | null; avg_net_sf?: number | null } | null;
    density_du_ac?: number | null;
    capture_vs_surface_frontier_pct?: number | null;
    /** the generator's floor-area target and what clamped it (e.g. parking_land) */
    target_max_gsf?: number | null;
    yield_clamp_reason?: string | null;
  } | null;
  buildability?: Record<string, unknown> | null;
  plan_basis?: string;
  flags?: unknown;
  error?: string;
  generation?: string;
}

/** Seed-family payloads carry native EPSG:2274 structures; legacy payloads
 *  carry 4326 `geom`. The FIRST building decides — families never mix. */
export function isSeedFamilyResponse(resp: MfPlanResponse | SeedFamilyResponse | null | undefined): resp is SeedFamilyResponse {
  const b0 = resp?.buildings?.[0] as { geom_2274?: unknown } | undefined;
  return !!b0?.geom_2274;
}

const seedTo3857 = <T extends SeedFamilyGeom>(g: T): T => {
  // Strip GeoJSON CRS metadata before and after transform. Engine payloads
  // often carry { crs: { type: 'name', properties: { name: 'EPSG:2274' } } };
  // leaving it on the canvas geometry can break consumers that expect plain
  // GeoJSON (ported from cursor/fix-parcel-408571-667574-battery-failures-deec).
  const { crs: _inputCrs, ...cleanInput } = g as T & { crs?: unknown };
  const transformed = feature4326To3857(geom2274To4326(cleanInput as never) as never) as T;
  const { crs: _outputCrs, ...cleanOutput } = transformed as T & { crs?: unknown };
  return cleanOutput as T;
};

/** Geometry explicitly authored by the solver or plan, never from the legacy
 * illustrative facility ramp. The review facility validates it before use. */
function garageGeometryProperties(details:SeedGarageDetails| null | undefined,prefix:string) {
  const ramps=(Array.isArray(details?.ramps)?details.ramps:[]).flatMap(r=>{
    if(!r||r.centerline_2274?.type!=='LineString')return [];
    try{
      const line=seedTo3857(r.centerline_2274 as LineString);
      return [{fromIndex:r.from_index,toIndex:r.to_index,widthFt:r.width_ft,centerline:line.coordinates}];
    }catch{return [];}
  });
  const reservations=(Array.isArray(details?.reservations)?details.reservations:[]).flatMap(r=>{
    if(!r||r.geom_2274?.type!=='Polygon')return [];
    try{return [{floorIndex:r.floor_index,kind:r.kind,polygon:seedTo3857(r.geom_2274 as Polygon)}];}
    catch{return [];}
  });
  const projected=(g:SeedFamilyGeom|undefined,type:string)=>{
    try{return g?.type===type?seedTo3857(g):undefined;}catch{return undefined;}
  };
  // A rejected zone remains an invalid input for review, rather than being
  // silently dropped and treated as a smaller, valid zone collection.
  const deckZones=Array.isArray(details?.deck_zones)?details.deck_zones.map(z=>z?{
    index:z.index,label:z.label,elevationFt:z.elevation_ft,slab:projected(z.geom_2274,'Polygon'),
    deckGroup:z.deck_group,streetEntry:z.street_entry,candidateStalls:z.stalls,
  }:null):null;
  const residentRoutes=(Array.isArray(details?.resident_routes)?details.resident_routes:[]).slice(0,150).flatMap(r=>{
    if(!r||typeof r.id!=='string'||!r.id.trim()||!Number.isInteger(r.garage_index))return [];
    return [{
      id:r.id,garageIndex:r.garage_index,buildingId:`${prefix}-bldg-${r.building_structure_id}`,story:r.story,sharedDatum:r.shared_datum===true,connection:r.connection,
      garageWalk:projected(r.garage_walk_2274,'LineString')?.coordinates,garageDoor:projected(r.garage_door_2274,'Point')?.coordinates,
      ...(r.core?{core:{id:r.core.id,kind:r.core.kind,shaft:projected(r.core.shaft_2274,'Polygon'),
        garageLanding:projected(r.core.garage_landing_2274,'Point')?.coordinates,buildingLanding:projected(r.core.building_landing_2274,'Point')?.coordinates}}:{}),
      corridor:projected(r.corridor_2274,'LineString')?.coordinates,unitDoor:projected(r.unit_door_2274,'Point')?.coordinates,unitLabel:r.unit_label,
    }];
  });
  return {...(ramps.length?{garageRamps:ramps}:{}),...(reservations.length?{garageReservations:reservations}:{}),
    ...(residentRoutes.length?{garageResidentRoutes:residentRoutes}:{}),...(deckZones!=null?{garageDeckZones:deckZones}:{})};
}


/**
 * The engine builds mix counts with floor(units × pct / 100) and never returns
 * the remainder (535 Main St wrap: 131 headline, mix 13+52+45+19 = 129; seed
 * 75 → 74). Rebuild the integer counts from the row percentages with largest
 * remainder so the mix sums to the plan's unit count before it is shared
 * across buildings. Only tops up a short mix; never drops typed homes.
 */
export function reconcileMixToPlanUnits(
  mix: NonNullable<NonNullable<SeedFamilyResponse['metrics']>['mix']>,
  planUnits: number | null | undefined,
): NonNullable<NonNullable<SeedFamilyResponse['metrics']>['mix']> {
  if (!mix.length) return mix;
  const target = planUnits != null && Number.isFinite(planUnits) && planUnits > 0
    ? Math.round(planUnits)
    : 0;
  if (target <= 0) return mix;
  const current = mix.reduce((s, r) => s + Math.max(0, Math.round(r.units ?? 0)), 0);
  if (current <= 0 || current >= target) return mix;

  const pcts = mix.map(r => {
    const p = Number(r.pct);
    return Number.isFinite(p) && p > 0 ? p : 0;
  });
  const pctSum = pcts.reduce((a, b) => a + b, 0);
  if (!(pctSum > 0)) return mix;

  const raw = pcts.map(p => target * (p / pctSum));
  const counts = raw.map(Math.floor);
  let left = target - counts.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    counts[i] += 1;
    left -= 1;
  }
  return mix.map((r, i) => ({ ...r, units: counts[i] }));
}

/** Distribute the server's plan-level unit mix across structures by GSF share
 *  (largest remainder per type, so totals stay exact). */
function apportionMix(
  mix: NonNullable<NonNullable<SeedFamilyResponse['metrics']>['mix']>,
  shares: number[]
): UnitMixEntry[][] {
  const defs = new Map(UNIT_TYPE_DEFS.map(d => [d.type as string, d]));
  const perStructure: UnitMixEntry[][] = shares.map(() => []);
  for (const row of mix) {
    const def = row.type != null ? defs.get(row.type) : undefined;
    const total = Math.max(0, Math.round(row.units ?? 0));
    if (!def || total === 0) continue;
    const raw = shares.map(s => total * s);
    const counts = raw.map(Math.floor);
    let left = total - counts.reduce((a, b) => a + b, 0);
    const order = raw
      .map((r, i) => ({ i, frac: r - Math.floor(r) }))
      .sort((a, b) => b.frac - a.frac);
    for (const { i } of order) {
      if (left <= 0) break;
      counts[i] += 1;
      left -= 1;
    }
    counts.forEach((count, i) => {
      if (count > 0) {
        perStructure[i].push({
          type: def.type,
          count,
          avgSqft: def.avgSqft,
          rentPerMonth: def.rentPerMonth,
          parkingRatio: PARKING_RATIO_DEFAULTS[def.type],
        });
      }
    });
  }
  return perStructure;
}

/**
 * Map a seed-family response (default MF seed generator, SF seed) onto canvas
 * elements + planner metrics. Geometry: EPSG:2274 feet → 4326 → 3857 (the
 * canvas frame); every displayed AREA is the engine's own number.
 */
/**
 * Account for a summary total that differs from the drawn bays, from the
 * engine's own payload and nothing else. Two things must both hold:
 *  1. the summary equals the stalls of the bays that carry an area field,
 *     and some bays carry none (the summary skipped them);
 *  2. the engine's own parking ratio times its unit count lands on the drawn
 *     total (within 3 stalls or 3%).
 * 2600 W Heiman St, audit 2026-11-22: 127 drawn, 20 reported, 122 required.
 * The summary is the two area-bearing bays (10 + 10); 1.84 per home on 70
 * homes is 129. Anything short of both is left unexplained: null.
 * The ratio comes from the same bays, so this explains the summary and
 * verifies nothing: the status stays "needs verification".
 */
export function explainStallCounts(
  bays: ReadonlyArray<{ stalls?: number | null; area_sqft?: number | null }>,
  stallsReported: number | null | undefined,
  units: number | null | undefined,
  ratioProvided: number | null | undefined,
): string | null {
  if (stallsReported == null || bays.length === 0) return null;
  if (!bays.every(b => typeof b.stalls === 'number' && b.stalls >= 0)) return null;
  const drawn = bays.reduce((a, b) => a + Math.round(b.stalls as number), 0);
  if (drawn === stallsReported) return null;
  const withArea = bays.filter(b => typeof b.area_sqft === 'number' && b.area_sqft > 0);
  if (withArea.length === 0 || withArea.length === bays.length) return null;
  const counted = withArea.reduce((a, b) => a + Math.round(b.stalls as number), 0);
  if (counted !== stallsReported) return null;
  if (units == null || ratioProvided == null || !(units > 0) || !(ratioProvided > 0)) return null;
  const byRatio = Math.round(units * ratioProvided);
  if (Math.abs(byRatio - drawn) > Math.max(3, 0.03 * drawn)) return null;
  const rest = bays.length - withArea.length;
  return `the engine's summary of ${stallsReported} adds up only the ${withArea.length} of ${bays.length} bays that carry an area; the other ${rest} bay${rest === 1 ? '' : 's'} hold${rest === 1 ? 's' : ''} ${drawn - stallsReported} more. Its own ratio, ${ratioProvided} per home on ${units} homes, gives ${byRatio}, in line with the ${drawn} drawn`;
}

/** The parking status the sheet stands on (SiteMetrics.parkingStatus). */
export function parkingStatusOf(
  stallsDrawn: number | null | undefined,
  stallsReported: number | null | undefined,
  /** from explainStallCounts: where the difference comes from */
  explained?: string | null,
  countSource = 'the drawn bays',
): { parkingStatus: 'verified' | 'needs_verification'; parkingStatusReason?: string; parkingCountNote?: string } {
  if (explained && stallsDrawn != null && stallsReported != null && stallsDrawn !== stallsReported) {
    // Knowing where the difference comes from does not verify the supply. The ratio is
    // derived from the same bays (0 Todd Preis Dr: 428 drawn on 94 homes, summary 49,
    // accounted for the same way), so the count still passes nothing on its own.
    return {
      parkingStatus: 'needs_verification',
      parkingStatusReason: `${explained}. That accounts for the difference; it does not verify the supply, which needs each counted bay reached from the street through a drive and an aisle`,
      parkingCountNote: explained,
    };
  }
  if (stallsDrawn != null && stallsReported != null && stallsDrawn !== stallsReported) {
    return {
      parkingStatus: 'needs_verification',
      parkingStatusReason: `${countSource} hold ${stallsDrawn} stalls; the engine's summary says ${stallsReported}. Which count is accepted decides whether the plan clears its requirement, so it passes nothing until the engine reconciles them`,
    };
  }
  return { parkingStatus: 'verified' };
}

/**
 * How many stories a building of a plan has, and where that came from.
 *
 * The engines name the field two ways: the seed family says `stories`, the max-buildout family
 * says `floors`. A plan that carried only `floors` was drawn three stories high whatever it said
 * (2600 W Heiman, 2026-11-23: five floors in the answer, three on the sheet). The building's own
 * count is read first under either name, then the scheme's, then the count its floor area implies.
 * Only when the plan says nothing at all is three assumed, and the plan is flagged.
 */
export function storyCount(
  b: { stories?: unknown; floors?: unknown },
  m: { stories?: unknown; floors?: unknown },
  footprintSqft?: number | null,
  gsf?: number | null,
): { stories: number; basis: 'building' | 'scheme' | 'floor_area' | 'assumed'; conflict: boolean } {
  const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.round(v) : null);
  const own = [n(b.stories), n(b.floors)].filter((v): v is number => v != null);
  // two names that disagree on one building: the taller is drawn, and the plan is flagged
  if (own.length) return { stories: Math.max(...own), basis: 'building', conflict: own.length === 2 && own[0] !== own[1] };
  const scheme = [n(m.stories), n(m.floors)].filter((v): v is number => v != null);
  if (scheme.length) return { stories: Math.max(...scheme), basis: 'scheme', conflict: scheme.length === 2 && scheme[0] !== scheme[1] };
  if (footprintSqft && gsf && footprintSqft > 0 && gsf >= footprintSqft * 0.75) return { stories: Math.max(1, Math.round(gsf / footprintSqft)), basis: 'floor_area', conflict: false };
  return { stories: 3, basis: 'assumed', conflict: false };
}

/**
 * Parcel outer ring in canvas metres (EPSG:3857), for curb reachability.
 * Accepts 4326 or already-projected geometry. Callers pass this into
 * `seedFamilyPlanToElements` so a padded element envelope is never mistaken
 * for street frontage (Eric #285).
 */
export function parcelRingInCanvasMeters(
  geom: Polygon | MultiPolygon | null | undefined,
): number[][] | null {
  if (!geom) return null;
  try {
    const coords = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0]?.[0];
    const is3857 = Math.abs(coords?.[0]?.[0] ?? 0) > 1000 || Math.abs(coords?.[0]?.[1] ?? 0) > 1000;
    const reprojected = is3857 ? geom : (feature4326To3857(geom) as Polygon | MultiPolygon);
    const ring = (reprojected.type === 'Polygon'
      ? reprojected.coordinates[0]
      : reprojected.coordinates[0]?.[0]) as number[][] | undefined;
    return ring && ring.length >= 4 ? ring : null;
  } catch {
    return null;
  }
}

/** Loose site envelope from drawn elements — used only as a curb edge when the
 *  adapter has no real parcel ring. Padded so a drive that reaches past the
 *  buildings can still touch an edge (wrap_v1 side drive). */
function envelopeRingFromElements(elements: Element[], padM = 8): number[][] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let n = 0;
  for (const e of elements) {
    const ring = e.geometry?.coordinates?.[0] as number[][] | undefined;
    if (!ring) continue;
    for (const p of ring) {
      if (!Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) continue;
      if (p[0]! < minX) minX = p[0]!;
      if (p[1]! < minY) minY = p[1]!;
      if (p[0]! > maxX) maxX = p[0]!;
      if (p[1]! > maxY) maxY = p[1]!;
      n++;
    }
  }
  if (!n || !(maxX > minX) || !(maxY > minY)) return null;
  return [
    [minX - padM, minY - padM],
    [maxX + padM, minY - padM],
    [maxX + padM, maxY + padM],
    [minX - padM, maxY + padM],
    [minX - padM, minY - padM],
  ];
}

export function seedFamilyPlanToElements(
  resp: SeedFamilyResponse,
  opts: {
    idPrefix?: string;
    house?: boolean;
    parcelRing?: number[][] | null;
    planRevision?: string | null;
    /** Mapped street-frontage polylines in the plan frame (EPSG:3857). */
    frontageLines?: number[][][] | null;
  } = {}
): { elements: Element[]; metrics: SiteMetrics | null; basis: string | null; flags: string[]; parkingFacility: ParkingFacility | null; limits: MfCountLimits | null } {
  const prefix = opts.idPrefix ?? 'mfgen';
  const now = new Date().toISOString();
  const meta = { createdAt: now, updatedAt: now, source: 'ai-generated' as const };
  const elements: Element[] = [];
  const m = resp.metrics ?? {};
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  const structures = (resp.buildings ?? []).filter(b => b?.geom_2274);
  const storyFlags = new Set<string>();
  const gsfShares = (() => {
    const gsfs = structures.map(s => num(s.gsf) ?? num(s.footprint_sqft) ?? 0);
    const total = gsfs.reduce((a, b) => a + b, 0);
    return total > 0 ? gsfs.map(g => g / total) : structures.map(() => 1 / Math.max(1, structures.length));
  })();
  // The plan's own unit count (the seed's `units`, the max-GSF generator's
  // `units_est`): with no mix to share, it is shared across the structures by
  // GSF (largest remainder), so the sheet's labels add up to the headline
  // (0 Smith Springs Rd: "37 units" on the bar under "42 apartments").
  const planUnits = num(m.units) ?? num((m as unknown as { units_est?: unknown }).units_est);
  // Top up a server mix that floor() left short of the plan count (Main St
  // 131 vs 129) before sharing it across bars, so header / sheet / 3D agree.
  const planMix = m.mix?.length ? reconcileMixToPlanUnits(m.mix, planUnits) : null;
  const mixes = planMix ? apportionMix(planMix, gsfShares) : null;
  const sharedUnits = !mixes && planUnits != null && structures.length > 0
    ? (() => {
        const raw = gsfShares.map(s => s * planUnits);
        const out = raw.map(Math.floor);
        let left = Math.round(planUnits) - out.reduce((a, b) => a + b, 0);
        const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
        for (let k = 0; left > 0 && k < order.length; k++, left--) { const at = order[k]![1]; out[at] = (out[at] ?? 0) + 1; }
        return out;
      })()
    : null;

  structures.forEach((b, i) => {
    let poly: Polygon;
    try {
      poly = seedTo3857(b.geom_2274 as Polygon);
    } catch {
      return; // one malformed geometry must not sink the plan
    }
    const footprint = num(b.footprint_sqft);
    const reportedGsf = num(b.gsf) ?? num((b as { gfa_sqft?: unknown }).gfa_sqft);
    const count = storyCount(b, m, footprint, reportedGsf);
    const stories = count.stories;
    if (count.basis === 'assumed') storyFlags.add('stories_assumed_no_count_in_plan');
    if (count.conflict) storyFlags.add('stories_conflict_in_plan');
    const gsf = reportedGsf ?? (footprint != null ? footprint * stories : null);
    const unitsEst = Math.max(1, Math.round((gsf ?? 0) / AVG_UNIT_SF));
    // The building is named by what it is — stories and units — never by the
    // generator's composition token ("bars connected S form × 5 st" read as
    // noise on the sheet; Eric, 2026-09-03). The token still travels in
    // properties.compositionNote for the headline and the receipts.
    // One structure carries the engine's own unit count (the headline reads
    // the same number); several share the server's mix by GSF. The mix was
    // reconciled to the plan count above, so bar labels add up to the headline.
    // the market program's mix on this building, when the plan carries it: its counts and the program's sizes and rents
    const market = opts.house ? null : marketMixForBar(b.unit_mix, resp.unit_program_feedback?.by_type);
    const mixUnits = market ? market.reduce((s, e) => s + e.count, 0) : mixes ? mixes[i].reduce((s, e) => s + e.count, 0) : null;
    const unitsHere = market
      ? (num(b.units) ?? mixUnits ?? unitsEst)
      : structures.length === 1
      ? (planUnits ?? mixUnits ?? unitsEst)
      : (mixUnits ?? (sharedUnits ? Math.max(1, sharedUnits[i] ?? unitsEst) : unitsEst));
    // A wrap bar is named by its place in the ring (2026-10-07): the frontage
    // bar, the rear bar, the side bars — the sheet reads as the Caroline's does.
    const isWrapBar = b.kind === 'wrap_bar' && typeof b.name === 'string' && b.name.length > 0;
    const barLabel = isWrapBar
      ? (b.name as string).charAt(0).toUpperCase() + (b.name as string).slice(1)
      : structures.length === 1 ? 'Apartments' : `Bldg ${b.structure_id ?? i + 1}`;
    elements.push({
      id: `${prefix}-bldg-${b.structure_id ?? i + 1}`,
      type: 'building',
      name: opts.house
        ? `House · ${footprint != null ? Math.round(footprint).toLocaleString() : '?'} sf`
        : `${barLabel} · ${stories} ${stories === 1 ? 'story' : 'stories'} · ${unitsHere} unit${unitsHere === 1 ? '' : 's'}`,
      geometry: poly,
      properties: {
        areaSqFt: footprint ?? undefined,
        floors: stories,
        stories,
        // where the story count came from: the building's own record, the scheme, its floor area, or an assumption
        storiesBasis: count.basis,
        // The unit count this building's caption states. The drawing scene
        // reads it, so a tag or a sheet cannot state another (the mix rows
        // below can sum one short of it).
        ...(opts.house ? {} : {
          planUnits: unitsHere,
          engineGrossSqFt: reportedGsf,
          engineStructureGroup: b.structure_group,
          engineConstruction: b.building_code?.construction,
        }),
        // When the server SENT a mix — even an all-zero one (the degenerate
        // 1-unit/no-parking seeds found in the 2026-07-28 sweep) — it travels
        // verbatim. The GFA-derived estimate exists only for payloads with NO
        // mix at all: fabricating 18 units beside metrics.units=1 was a lie.
        // The per-building mix is generated from the units THIS building
        // carries (its share of the engine's count), never from the GFA
        // estimate: 0 Whites Creek Pike (2026-11-09) estimated 64 + 23 units on
        // two bars under a 53-unit plan, so the headline read "35 one-beds"
        // while the tabulation, reconciled to 53, read "1 Bed 1".
        unitMix: opts.house
          ? [{ type: 'townhome' as const, count: 1, avgSqft: gsf ?? footprint ?? 0, rentPerMonth: 0, parkingRatio: 2.0 }]
          : (market ?? (mixes ? mixes[i] : generateUnitMixForCount(unitsHere))),
        use: 'residential',
        color: '#3B82F6',
        // a detached house for the tabulation; not `house` (that also drops the canvas caption)
        ...(opts.house ? { singleFamilyHouse: true } : {}),
        ...(b.composition_note ? { compositionNote: b.composition_note } : {}),
        ...(b.legs_meta != null ? { legsMeta: b.legs_meta } : {}),
        ...(isWrapBar ? { wrapBar: b.name, overGarage: b.over_garage === true } : {}),
        // a podium building stands over its own garage (podium_v1): the scene draws the lower levels as parking
        ...(!isWrapBar && b.over_garage === true ? { overGarage: true } : {}),
        ...(typeof b.residential_levels === 'number' ? { residentialLevels: b.residential_levels } : {}),
        ...(typeof b.podium_levels === 'number' ? { podiumLevels: b.podium_levels } : {}),
        ...engineEntryProps(b as unknown as Record<string, unknown>, resp as { entry_grading?: unknown }),
      },
      metadata: meta,
    } as Element);
  });

  const bays = resp.parking?.bays?.filter(b => b?.geom_2274) ?? [];
  const totalBayArea = bays.reduce((a, b) => a + (num(b.area_sqft) ?? 0), 0);
  const stallsTotal = num(resp.parking?.stalls) ?? num(m.stalls) ?? 0;
  // The summary can include a garage. An uncounted surface bay on a mixed
  // plan remains uncounted rather than inheriting the garage's stalls.
  const explicitGarageStalls = num(resp.parking?.garage?.stalls);
  const hasGarageOutline = resp.parking?.garage?.geom_2274?.type === 'Polygon';
  // What the drawn bays hold, when every bay carries its own count. This is
  // what the sheet labels, so it is what the header and the tabulation count;
  // the engine's summary total is kept beside it as `stallsReported`.
  const stallsDrawn = bays.length > 0 && bays.every(b => typeof b.stalls === 'number' && Number.isFinite(b.stalls) && b.stalls >= 0)
    ? bays.reduce((a, b) => a + Math.round(b.stalls as number), 0)
    : null;
  bays.forEach((b, i) => {
    let poly: Polygon;
    try {
      poly = seedTo3857(b.geom_2274 as Polygon);
    } catch {
      return;
    }
    const share = totalBayArea > 0 ? (num(b.area_sqft) ?? 0) / totalBayArea : 1 / bays.length;
    // the aisle-first seed counts each band's stalls itself; older payloads
    // are shared out by area
    const stalls = typeof b.stalls === 'number' && Number.isFinite(b.stalls) && b.stalls >= 0
      ? Math.round(b.stalls) : hasGarageOutline ? undefined : Math.max(0, Math.round(stallsTotal * share));
    elements.push({
      id: `${prefix}-park-${i + 1}`,
      type: 'parking',
      name: stalls ? `Parking · ~${stalls} stalls` : 'Parking',
      geometry: poly,
      properties: { stalls, parkingSpaces: stalls, color: '#CBD5E1' },
      metadata: meta,
    } as Element);
  });

  // The garage under the deck (2026-10-07, the wrap): one parking element
  // marked `structured` — its stalls are on levels below the plan, so the
  // canvas draws a dashed outline and a levels · stalls label instead of
  // surface stripes, and the geometry gate reads it as the same mass as the
  // bars standing on it, not as parking under a building.
  const garage = resp.parking?.garage;
  if (garage?.geom_2274) {
    try {
      const poly = seedTo3857(garage.geom_2274 as Polygon);
      const levels = Math.max(1, Math.round(num(garage.levels) ?? 1));
      const garageStalls = explicitGarageStalls != null && explicitGarageStalls >= 0 ? explicitGarageStalls : undefined;
      // where a car enters the garage, as the engine places it: the model and the plan mark the same points
      const entries: number[][] = [];
      for (const pt of [garage.entry_2274, garage.entry_rear_2274]) {
        if (!pt || (pt as { type?: string }).type !== 'Point') continue;
        try {
          const c = (seedTo3857(pt) as unknown as { coordinates: number[] }).coordinates;
          if (Number.isFinite(c?.[0]) && Number.isFinite(c?.[1])) entries.push([c[0] as number, c[1] as number]);
        } catch { /* an entry that cannot be placed is left off */ }
      }
      elements.push({
        id: `${prefix}-garage`,
        type: 'parking',
        name: `Garage · ${levels} level${levels === 1 ? '' : 's'} · ${garageStalls == null ? 'stall count unknown' : `${garageStalls} stalls`}`,
        geometry: poly,
        properties: {
          ...garageGeometryProperties(garage,prefix),
          stalls: garageStalls,
          parkingSpaces: garageStalls,
          structured: true,
          levels,
          ...(entries.length ? { garageEntries: entries } : {}),
          label: `Garage · ${levels} lvl · ${garageStalls == null ? 'stall count unknown' : `${garageStalls} stalls`}`,
          areaSqFt: num(garage.area_sqft) ?? undefined,
          styleOverride: true,
          color: '#E2E8F0',
          opacity: 0.35,
          strokeColor: '#475569',
          dashed: true,
        },
        metadata: meta,
      } as Element);
    } catch { /* one malformed geometry must not sink the plan */ }
  }

  // Named pads: the courtyard on the deck is open space. Amenity pads stay in
  // the amenity vocabulary for the legend and gate, but outdoor names (pool
  // deck) are flagged so massing draws a surface — not an enclosed pavilion
  // with windows and a roof (Main St live audit 2026-11-24).
  (resp.greens ?? []).forEach((g, i) => {
    if (!g?.geom_2274) return;
    try {
      elements.push({
        id: `${prefix}-green-${i + 1}`,
        type: 'greenspace',
        // podium_v1 names its courts by role: the deck courtyard, or a courtyard at grade the wings wrap (podium-courts-1)
        name: g.name ?? (g.role === 'podium_deck_courtyard' ? 'Podium deck courtyard' : g.role === 'at_grade_courtyard' ? 'Courtyard at grade' : 'Open space'),
        geometry: seedTo3857(g.geom_2274 as Polygon),
        properties: { areaSqFt: num(g.area_sqft) ?? undefined, color: '#86EFAC', ...(g.role ? { role: g.role } : {}), ...(g.role === 'at_grade_courtyard' ? { label: 'Courtyard at grade', atGrade: true } : {}) },
        metadata: meta,
      } as Element);
    } catch { /* skip malformed pad */ }
  });
  (resp.amenity ?? []).forEach((a, i) => {
    if (!a?.geom_2274) return;
    try {
      const name = a.name ?? 'Clubhouse';
      const outdoor = isOutdoorAmenityName(name);
      const pool = outdoorAmenityKind(name) === 'pool';
      // the pool stands on the courtyard the engine hosts it in (1023 21st Ave N, 12-09: a pool in the at-grade courtyard
      // of an inset podium was lifted to the garage deck and floated a level above the lawn round it)
      const level = a.host ?? a.role;
      const poolLevel = level === 'at_grade_courtyard' || level === 'at_grade_pool' ? 'grade'
        : level === 'podium_deck_courtyard' || level === 'garage_deck_pool' || resp.parking?.strategy === 'wrap_garage' ? 'garage-deck' : null;
      const el = {
        id: `${prefix}-amenity-${i + 1}`,
        type: 'building',
        name,
        geometry: seedTo3857(a.geom_2274 as Polygon),
        properties: {
          areaSqFt: num(a.area_sqft) ?? undefined,
          // Story count stays 1 for sheet/legend vocabulary; outdoor:true tells
          // massing to draw a deck surface instead of an enclosed pavilion.
          floors: 1,
          stories: 1,
          use: 'amenity',
          ...(outdoor ? { outdoor: true, outdoorUse: pool ? 'pool' : 'deck' } : {}),
          ...(pool && poolLevel ? { poolLevel } : {}),
          color: outdoor ? '#7DD3FC' : '#F59E0B',
        },
        metadata: meta,
      } as Element;
      // an outdoor deck is never inside a building; an enclosed clubhouse on a residential footprint is its ground floor
      if (outdoor) elements.push(el); else placeAmenity(elements, el);
    } catch { /* skip malformed pad */ }
  });

  // Drives. The engine's skeleton is a CENTERLINE + entry point — width is
  // client-fabricated (24 ft buffer, apron marker). Fabricated geometry must
  // become valid BY CONSTRUCTION before the zero-overlap gate sees it: the
  // skeleton pieces union into one network (a junction is one drive, not two
  // overlapping rectangles) and clip against buildings/bays — the engine's
  // centerline legitimately passes under masses it placed after routing.
  // REAL corridor polygons the engine emits (drives[].geom_2274) stay
  // first-class: only defensively clipped, never invented.
  const obstacles = [
    ...structures.map(b => {
      try { return seedTo3857(b.geom_2274 as Polygon); } catch { return null; }
    }),
    ...bays.map(b => {
      try { return seedTo3857(b.geom_2274 as Polygon); } catch { return null; }
    }),
  ].filter((p): p is Polygon => p != null)
    .map(p => ({ type: 'Polygon' as const, coordinates: p.coordinates as number[][][] }));

  const skeletonPolys: Array<{ type: 'Polygon'; coordinates: number[][][] }> = [];
  const accessSide = hasAccessLaneSide(resp.access?.side) ? resp.access!.side! : null;
  // Live audit Ocala/Gallatin: when the engine entry sits on the fabric midpoint
  // but the drawn network approaches the street elsewhere, re-anchor to the
  // drive↔frontage contact and spur the last few feet to the curb.
  const frontageLines = (opts.frontageLines ?? []).filter(l => l && l.length >= 2);
  let entryAnchor: ReturnType<typeof anchorSiteEntry> = null;
  if (frontageLines.length) {
    const driveRings = (resp.drives ?? [])
      .map(dr => {
        if (!dr?.geom_2274) return null;
        try {
          const poly = seedTo3857(dr.geom_2274 as Polygon);
          const ring = poly.coordinates?.[0];
          return ring && ring.length >= 4 ? (ring as number[][]) : null;
        } catch { return null; }
      })
      .filter((r): r is number[][] => !!r);
    const entry2274 = (resp.drives ?? []).find(d => d?.entry_2274)?.entry_2274 as Point | undefined
      ?? (resp.access as { entry_2274?: Point } | null | undefined)?.entry_2274
      ?? null;
    entryAnchor = anchorSiteEntry({
      entry2274,
      driveRings3857: driveRings,
      frontageLines3857: frontageLines,
    });
  }
  (resp.drives ?? []).forEach((dr, i) => {
    // 2026-09-04: a drive that carries its REAL polygon (the seed's access
    // network — lane from the curb, aisle strip along the building,
    // connectors to the bay heads) IS the drive; its spine and entry are then
    // the centreline and the curb point, not geometry to fabricate a second
    // rectangle from.
    const hasPolygon = !!dr?.geom_2274;
    if (dr?.spine_2274 && !hasPolygon) {
      try {
        const rect = lineToRect(seedTo3857(dr.spine_2274 as unknown as LineString), 7.3); // 24 ft drive
        if (rect) skeletonPolys.push({ type: 'Polygon', coordinates: rect.coordinates as number[][][] });
      } catch { /* skip malformed spine */ }
    }
    if (dr?.entry_2274 && !hasPolygon) {
      try {
        const anchored = entryAnchor?.reanchored ? entryAnchor.entry : null;
        const [ex, ey] = anchored
          ?? (seedTo3857(dr.entry_2274 as unknown as Point).coordinates as Position);
        const w = 3.7, d = 3.0; // 12×10 ft apron marker at the curb
        skeletonPolys.push({
          type: 'Polygon',
          coordinates: [[[ex - w, ey - d], [ex + w, ey - d], [ex + w, ey + d], [ex - w, ey + d], [ex - w, ey - d]]],
        });
      } catch { /* skip malformed entry */ }
    }
    if (dr?.geom_2274) {
      try {
        const poly = seedTo3857(dr.geom_2274 as Polygon);
        const clipped = clipPolysToObstacles(
          [{ type: 'Polygon' as const, coordinates: poly.coordinates as number[][][] }],
          obstacles,
          2
        );
        clipped.forEach((piece, pi) => {
          const garageEntry = dr.role === 'garage_entry' || dr.kind === 'garage_entry';
          elements.push({
            id: `${prefix}-drive-${i + 1}${pi > 0 ? `-${pi + 1}` : ''}`,
            type: 'circulation',
            name: garageEntry
              ? (pi === 0 ? 'Garage entry' : `Garage entry ${pi + 1}`)
              : dr.kind === 'driveway'
              ? 'Driveway'
              : dr.kind === 'access'
                ? (i === 0 && pi === 0 ? 'Access drive' : `Access drive ${i + 1}${pi > 0 ? `-${pi + 1}` : ''}`)
                : dr.kind === 'fire_lane'
                  ? `${dr.name ?? 'Fire lane'}${pi > 0 ? ` ${pi + 1}` : ''}`
                  : `Drive ${i + 1}`,
            geometry: piece as unknown as Polygon,
            properties: {
              // pavement, a shade darker than the striped bays so the road reads as a road
              styleOverride: true,
              color: dr.kind === 'access' || garageEntry ? '#9AA8B8' : '#94A3B8',
              opacity: 0.9,
              strokeColor: '#7B8794',
              kind: garageEntry ? 'garage_entry' : (dr.kind ?? 'drive'),
              ...(garageEntry ? { garageEntry: true, label: 'Garage entry' } : {}),
              ...(typeof dr.lane_ft === 'number' ? { widthFt: dr.lane_ft } : {}),
              ...(accessSide ? { accessSide } : {}),
              ...(i === 0 && pi === 0 && entryAnchor
                ? {
                    siteEntry: entryAnchor.entry,
                    ...(entryAnchor.reanchored ? { entryReanchored: true } : {}),
                  }
                : {}),
            },
            metadata: meta,
          } as Element);
        });
      } catch { /* skip malformed drive */ }
    }
  });
  if (entryAnchor?.spur) {
    try {
      const clipped = clipPolysToObstacles(
        [{ type: 'Polygon' as const, coordinates: entryAnchor.spur.coordinates as number[][][] }],
        obstacles,
        2,
      );
      clipped.forEach((piece, pi) => {
        elements.push({
          id: `${prefix}-drive-curb-${pi + 1}`,
          type: 'circulation',
          name: pi === 0 ? 'Curb connection' : `Curb connection ${pi + 1}`,
          geometry: piece as unknown as Polygon,
          properties: {
            styleOverride: true,
            color: '#9AA8B8',
            opacity: 0.9,
            strokeColor: '#7B8794',
            kind: 'access',
            curbSpur: true,
            ...(accessSide ? { accessSide } : {}),
            siteEntry: entryAnchor!.entry,
            entryReanchored: !!entryAnchor!.reanchored,
          },
          metadata: meta,
        } as Element);
      });
    } catch { /* spur is decorative connectivity; skip if clip fails */ }
  }
  clipPolysToObstacles(unionPolys(skeletonPolys), obstacles, 2).forEach((piece, i) => {
    elements.push({
      id: `${prefix}-drive-skel-${i + 1}`,
      type: 'circulation',
      name: i === 0 ? 'Access drive' : `Access drive ${i + 1}`,
      geometry: piece as unknown as Polygon,
      properties: {
        color: '#94A3B8',
        ...(entryAnchor ? { siteEntry: entryAnchor.entry, ...(entryAnchor.reanchored ? { entryReanchored: true } : {}) } : {}),
      },
      metadata: meta,
    } as Element);
  });

  // Podium garage_entry often stops short of the mapped street (535 Main live
  // audit: ~144 ft). Only mapped frontage is a curb target (Eric #301) — never
  // spur to a parcel side/rear as real curb. Gaps beyond entryAnchor ~10 ft are
  // drawn as assumed connectors (reachable stays null).
  {
    const alreadySpurred = elements.some(e => e.properties?.curbSpur === true);
    const wantsGarageAccess = resp.parking?.structured === true
      || resp.parking?.strategy === 'podium_garage'
      || resp.parking?.strategy === 'wrap_garage'
      || structures.some(b => b.over_garage === true);
    if (!alreadySpurred && wantsGarageAccess && frontageLines.length) {
      const driveRings = elements
        .filter(e => e.type === 'circulation')
        .map(e => (e.geometry?.coordinates?.[0] as number[][] | undefined))
        .filter((r): r is number[][] => !!r && r.length >= 4);
      if (driveRings.length) {
        const contact = nearestDriveFrontageContact(driveRings, frontageLines);
        const maxGapM = GARAGE_CURB_CONNECT_FT / FT_PER_M;
        const minGapM = 1 / FT_PER_M; // ~1 ft
        const nearFrontageM = DRIVE_NEAR_FRONTAGE_FT / FT_PER_M;
        if (contact && contact.gapM >= minGapM && contact.gapM <= maxGapM) {
          // Within ~10 ft: entryAnchor already owns real curb spurs. Longer → assumed.
          const curbAssumed = contact.gapM > nearFrontageM;
          if (curbAssumed) {
            const spur = curbSpurPolygon(contact.drivePt as Pt, contact.frontagePt as Pt);
            if (spur) {
              try {
                const clipped = clipPolysToObstacles(
                  [{ type: 'Polygon' as const, coordinates: spur.coordinates as number[][][] }],
                  obstacles,
                  2,
                );
                clipped.forEach((piece, pi) => {
                  elements.push({
                    id: `${prefix}-drive-garage-curb-${pi + 1}`,
                    type: 'circulation',
                    name: pi === 0 ? 'Assumed curb access' : `Assumed curb access ${pi + 1}`,
                    geometry: piece as unknown as Polygon,
                    properties: {
                      styleOverride: true,
                      color: '#CBD5E1',
                      opacity: 0.9,
                      strokeColor: '#94A3B8',
                      kind: 'access',
                      curbSpur: true,
                      garageCurbAccess: true,
                      curbAssumed: true,
                      dashed: true,
                      label: 'Assumed curb access',
                      ...(accessSide ? { accessSide } : {}),
                      siteEntry: contact.frontagePt,
                    },
                    metadata: meta,
                  } as Element);
                });
              } catch { /* assumed connector is for sheet continuity; skip if clip fails */ }
            }
          }
        }
      }
    }
  }

  // Structured parking with no garage outline (podium_v1): build an operable
  // plate from over-garage buildings ∪ deck court, with portal entries from the
  // garage_entry apron. Not a dashed schematic — ParkingFacility lays stalls /
  // aisles / ramps. Wrap that already ships parking.garage is left alone.
  {
    const park = resp.parking;
    const wantsStructure = park?.structured === true
      || park?.strategy === 'podium_garage'
      || park?.strategy === 'wrap_garage'
      || structures.some(b => b.over_garage === true);
    let garageEl = elements.find(e => e.type === 'parking' && e.properties?.structured === true);
    if (!garageEl && wantsStructure) {
      const plate = synthesizeGaragePlate(
        elements.filter(e => e.type === 'building'),
        elements.filter(e => e.type === 'greenspace'),
      );
      if (plate) {
        const aboveFromBldg = structures.reduce((mx, b) => {
          if (typeof b.podium_levels === 'number' && b.podium_levels > 0) return Math.max(mx, Math.round(b.podium_levels));
          const storiesN = num(b.stories);
          const resN = num(b.residential_levels);
          if (b.over_garage === true && storiesN != null && resN != null && storiesN > resN) {
            return Math.max(mx, Math.round(storiesN - resN));
          }
          return mx;
        }, 0);
        const below = Math.max(0, Math.round(num(park?.levels_below_grade) ?? 0));
        const levels = Math.max(1, aboveFromBldg || 1);
        const garageStalls = Math.max(0, Math.round(num(park?.stalls) ?? num(m.stalls) ?? 0));
        const entries = garageEntriesFromDrives(resp.drives);
        // Client-built plate — never report areaSqFt as engine area (Eric #276).
        const plateSf = Math.round(planarArea(plate.coordinates as Position[][]) / (0.3048 * 0.3048));
        const sfPerStall = levels > 0 && garageStalls > 0 && plateSf > 0
          ? Math.round(plateSf / (garageStalls / levels)) : undefined;
        const levelBit = `${levels} level${levels === 1 ? '' : 's'}${below ? ` + ${below} below grade` : ''}`;
        elements.push({
          id: `${prefix}-garage`,
          type: 'parking',
          name: `Garage · ${levelBit} · ${garageStalls} stalls`,
          geometry: plate,
          properties: {
            ...garageGeometryProperties(park,prefix),
            stalls: garageStalls,
            parkingSpaces: garageStalls,
            structured: true,
            levels,
            ...(below ? { belowGradeLevels: below } : {}),
            ...(num(park?.ground_level_stalls) != null ? { groundLevelStalls: num(park?.ground_level_stalls) } : {}),
            ...(below && num(park?.stalls_per_level) != null ? { belowGradeStallsPerLevel: num(park?.stalls_per_level) } : {}),
            ...(entries.length ? { garageEntries: entries } : {}),
            ...(sfPerStall ? { sfPerStall } : {}),
            synthesized: true,
            operable: true,
            schematic: false,
            note: 'operable client garage (podium_v1 did not emit parking.garage; plate from over-garage buildings ∪ deck court)',
            label: `Garage · ${levels} lvl · ${garageStalls} stalls`,
            styleOverride: true,
            color: '#CBD5E1',
            opacity: 0.55,
            strokeColor: '#64748B',
          },
          metadata: meta,
        } as Element);
        garageEl = elements[elements.length - 1];
      }
    } else if (garageEl) {
      // Wrap (and peers) may ship a garage without entry points; attach the apron/curb when present.
      const have = Array.isArray(garageEl.properties?.garageEntries) ? garageEl.properties!.garageEntries as number[][] : [];
      if (!have.length) {
        const entries = garageEntriesFromDrives(resp.drives);
        if (entries.length) garageEl.properties = { ...garageEl.properties, garageEntries: entries };
      }
    }
  }

  // The max-GSF generator (mf_max_gsf_v1, the one that answers where density
  // binds) draws native EPSG:2274 structures like the seed but reports its
  // figures under the legacy names (gfa_sqft, units_est, stalls_required).
  // Read both: 0 Smith Springs Rd (RM6, 2026-11-06) drew 42 apartments that
  // the sheet counted as none, so the layout choice called the plan undrawn.
  const legacy = m as unknown as { gfa_sqft?: unknown; units_est?: unknown; stalls_required?: unknown };
  const gsf = num(m.gsf) ?? num(legacy.gfa_sqft);
  const units = num(m.units) ?? num(legacy.units_est);
  // Provided = the drawn bays' stalls when they carry counts (what the canvas
  // labels), else the engine's summary. The summary rides along as reported.
  const stallsReported = num(m.stalls) ?? num(resp.parking?.stalls);
  // A podium or wrap garage holds its stalls inside the building: nothing is drawn as bays, so the count is the
  // garage's own, labelled as such, and never compared with drawn surface stalls.
  // Dashed schematic = picture-only. Operable client plates (podium_v1) are
  // modeled, not provided (Eric #301). Engine wrap parking.garage is structured supply.
  const schematicGarage = elements.some(e =>
    e.type === 'parking'
    && e.properties?.structured === true
    && e.properties?.schematic === true
    && e.properties?.operable !== true,
  );
  const operableClientGarage = elements.some(e =>
    e.type === 'parking'
    && e.properties?.structured === true
    && e.properties?.operable === true
    && e.properties?.schematic !== true,
  );
  const authoritativeGarage = elements.some(e =>
    e.type === 'parking'
    && e.properties?.structured === true
    && e.properties?.schematic !== true
    && e.properties?.synthesized !== true
    && e.properties?.operable !== true,
  );
  const structured = authoritativeGarage
    || (!schematicGarage && !operableClientGarage && (
      resp.parking?.structured === true
      || resp.parking?.strategy === 'podium_garage'
      || resp.parking?.strategy === 'wrap_garage'
    ));
  const mixed = authoritativeGarage && bays.length > 0;
  const garageSupply = authoritativeGarage && explicitGarageStalls != null && explicitGarageStalls >= 0
    ? explicitGarageStalls
    : null;
  const stallsStructured = structured && !schematicGarage && !operableClientGarage
    ? garageSupply ?? (mixed ? null : stallsReported)
    : null;
  const layoutCount = mixed
    ? stallsDrawn != null && garageSupply != null ? stallsDrawn + garageSupply : null
    : authoritativeGarage ? garageSupply : stallsDrawn;
  const stallsSchematic = schematicGarage && !authoritativeGarage ? stallsReported : null;
  // Client operable + schematic: engine claim is modeled, never provided.
  const stallsModeled = (operableClientGarage || (schematicGarage && !authoritativeGarage))
    ? stallsReported
    : null;
  // Provided supply never includes a schematic or client-modeled claim.
  const stalls = layoutCount ?? (mixed ? null :
    (schematicGarage || operableClientGarage) && !authoritativeGarage ? null : stallsReported
  );
  const summaryDisagrees = layoutCount != null && stallsReported != null && layoutCount !== stallsReported;
  // the code's requirement, where the unit program says the code requires no parking (the Urban Zoning Overlay): 0, with
  // its basis, and the engine's stall target kept as the market target it is (1011 21st Ave N, fid 487850: "108
  // required" on six views under a header that said the code requires none)
  const countLimits = mfCountLimitsOf(resp);
  const noneRequiredBasis = opts.house ? null : noParkingRequiredBasis(countLimits);
  const parkingField = (resp as { parking_field?: { stalls_required?: unknown; stalls_code_max?: unknown } | null }).parking_field ?? null;
  const engineTarget = num(resp.parking?.stalls_required_at_placed) ?? num(resp.parking?.stalls_required) ?? num(legacy.stalls_required);
  const stallsRequired = noneRequiredBasis ? 0 : engineTarget;
  // the parking code's maximum (release parking_code, PR #507's snapshot mf_parking_code_uzo_fit, off on live): a
  // ceiling, never a minimum. With it on, the engine writes metrics.stalls_code_max and holds metrics.stalls_required and
  // metrics.stalls_market_target to it, while parking_field.stalls_required keeps the redraw's uncapped target
  const codeMax = num((m as { stalls_code_max?: unknown }).stalls_code_max) ?? num(parkingField?.stalls_code_max);
  const targetRead = num(resp.parking?.market_target)
    ?? num((m as { stalls_market_target?: unknown }).stalls_market_target)
    ?? (noneRequiredBasis ? num(parkingField?.stalls_required) ?? (engineTarget && engineTarget > 0 ? engineTarget : null) : null);
  // a market target never stands above the most the code allows
  const marketTarget = targetRead != null && codeMax != null ? Math.min(targetRead, codeMax) : targetRead;
  // the engine's own modeled parking figures, kept so the page can name them beside the drawn count: the count its unit
  // program sized homes with (limits.parking.stalls_basis) and its ratio (metrics.parking_ratio_provided, stalls over
  // its first estimate of homes, units_est)
  const engineRatio = num((m as { parking_ratio_provided?: unknown }).parking_ratio_provided);
  const engineModeled = countLimits?.parking?.stallsBasis != null || engineRatio != null
    ? { engineParking: { unitProgramStalls: countLimits?.parking?.stallsBasis ?? null, ratio: engineRatio, ratioHomes: num(legacy.units_est) } }
    : {};
  const parkingStatus = opts.house
    ? { parkingStatus: 'not_evaluated' as const, parkingStatusReason: 'the house sketch draws no parking and the district\'s requirement for one house was not evaluated' }
    : operableClientGarage && !authoritativeGarage
      ? {
          parkingStatus: 'needs_verification' as const,
          parkingStatusReason: 'client garage plate — engine stall claim is modeled, not authoritative provided supply',
        }
      : schematicGarage && !authoritativeGarage
      ? {
          parkingStatus: 'needs_verification' as const,
          parkingStatusReason: 'schematic garage outline only — engine stall claim is modeled, not drawn supply; routes and stalls not verified',
        }
      : mixed && layoutCount == null
      ? {
          parkingStatus: 'needs_verification' as const,
          parkingStatusReason: 'the mixed parking plan lacks independent counts for the surface bays and garage',
        }
      : parkingStatusOf(layoutCount, stallsReported,
        authoritativeGarage ? null : explainStallCounts(bays, stallsReported, units, num((m as { parking_ratio_provided?: unknown }).parking_ratio_provided)),
        mixed ? 'the surface bays and garage' : authoritativeGarage ? 'the garage levels' : undefined);
  const metrics: SiteMetrics | null = gsf
    ? ({
        totalBuiltSF: gsf,
        // The seed payload doesn't report FAR/coverage/open-space and the
        // client never re-measures — zeros here mean "not reported" and the
        // KPI strip hides zero-valued stats rather than display fabricated 0s.
        // The wrap generator (2026-10-07) does report its block coverage and
        // FAR, and they show.
        siteCoveragePct: num(m.building_coverage_pct) ?? num(m.coverage_pct) ?? 0,
        achievedFAR: num(m.far) ?? 0,
        openSpacePct: num(m.open_space_pct) ?? 0,
        ...(!opts.house && m.unit_program ? { apartmentProgram: {
          netSqFt: num(m.unit_program.net_sf),
          efficiency: num(m.unit_program.efficiency),
          // Only quote rents and sizes from this program. The fallback mix uses typology assumptions.
          netSqFtByType: Object.fromEntries(Object.entries(resp.unit_program_feedback?.by_type ?? {}).flatMap(([type, row]) => {
            const area = num(row?.net_sf);
            return area && area > 0 ? [[type, area]] : [];
          })),
          monthlyRentPerSqFt: Object.fromEntries(Object.entries(resp.unit_program_feedback?.by_type ?? {}).flatMap(([type, row]) => {
            const rent = num(row?.rent_month), area = num(row?.net_sf);
            return rent && area && rent > 0 && area > 0 ? [[type, rent / area]] : [];
          })),
        } } : {}),
        parkingRatio: units && stalls != null ? stalls / units : 0,
        totalUnits: units ?? undefined,
        stallsProvided: stalls ?? undefined,
        // The house sketch draws no parking and the seed computes no
        // requirement for one house: unknown, not zero (1289 Currey Rd read
        // "0 / 0" in the strip under a table that said 2, 2026-11-09).
        stallsRequired: opts.house ? undefined : (stallsRequired ?? undefined),
        // a requirement of 0 is a requirement when the code says why (the Urban Zoning Overlay requires none, NUM-9)
        ...(!opts.house && stallsRequired != null && typeof resp.parking?.legal_basis === 'string' && resp.parking.legal_basis.trim()
          // the code's part only: "Urban Zoning Overlay: no minimum (Metro 2022); stalls toward market ratio 1.388" names
          // the market ratio after the semicolon, which is a target, not the basis of a requirement
          ? { parkingRequiredBasis: resp.parking.legal_basis.split(';')[0]!.trim() }
          : noneRequiredBasis ? { parkingRequiredBasis: noneRequiredBasis } : {}),
        ...(marketTarget != null ? { parkingMarketTarget: marketTarget } : {}),
        ...(!opts.house && codeMax != null ? { parkingCodeMax: codeMax } : {}),
        ...(!opts.house ? engineModeled : {}),
        stallsDrawn: stallsDrawn ?? undefined,
        stallsReported: ((structured && !summaryDisagrees && !(mixed && layoutCount == null)) || operableClientGarage || (schematicGarage && !authoritativeGarage))
          ? undefined
          : (stallsReported ?? undefined),
        stallsStructured: stallsStructured ?? undefined,
        stallsModeled: stallsModeled ?? undefined,
        stallsSchematic: stallsSchematic ?? undefined,
        ...parkingStatus,
        violations: [],
        warnings: [],
        zoningCompliant: true,
        parkingPctOfPlacedNeed: num(resp.parking?.pct_of_placed_need) ?? undefined,
        parkingPctOfMaxNeed: num(resp.parking?.pct_of_max_need) ?? undefined,
        parkingStallsTargetAtMax: num(resp.parking?.stalls_target_at_max) ?? undefined,
        parkingStrategy: resp.parking?.strategy ?? undefined,
        parkingLimited: m.parking_limited === true,
        capturePct: num(m.capture_pct) ?? undefined,
        ...(num(m.target_max_gsf) != null ? { targetMaxGsf: num(m.target_max_gsf)! } : {}),
        ...(typeof m.yield_clamp_reason === 'string' && m.yield_clamp_reason.trim() ? { sizedBy: m.yield_clamp_reason.trim() } : {}),
      } as SiteMetrics)
    : null;

  const flags = [
    ...new Set([
      ...(Array.isArray(resp.flags) ? (resp.flags as unknown[]).filter((f): f is string => typeof f === 'string') : []),
      ...(m.parking_limited === true ? ['parking_limited'] : []),
      ...(summaryDisagrees ? ['parking_summary_disagrees'] : []),
      ...(entryAnchor?.reanchored ? ['entry_reanchored_to_frontage_contact'] : []),
      ...storyFlags,
    ]),
  ];

  // One ParkingFacility shared across 2D / schedule / 3D / section. Operable
  // podium + wrap get curb→portal→aisle→stall + ramps; dashed schematic plates
  // stay candidate-only. Synthesized element envelopes are NOT street frontage
  // — pass source so reachable stays null (Eric review #285).
  const callerRing = opts.parcelRing ?? null;
  if (expandLargePoolDeck(elements, units, callerRing)) flags.push('pool_deck_large_courtyard_fit');
  const synthesizedRing = callerRing ? null : envelopeRingFromElements(elements);
  const parcelRing = callerRing ?? synthesizedRing;
  const parcelRingSource = callerRing ? 'real' as const
    : (synthesizedRing ? 'synthesized' as const : 'none' as const);
  const planRevision = opts.planRevision
    ?? `${resp.generator_version ?? 'mf'}:${resp.parcel_ogc_fid ?? ''}:${resp.seed ?? ''}`;
  // the garage plate the app builds under a podium is laid out stall by stall on each level (the Building stack's garage
  // plans), with its routes traced from the curb: those stalls are the plan's parking, counted as drawn, with the
  // engine's count kept as modeled (NUM-9). An engine-drawn garage keeps the engine's own count. Laid out before the
  // facility record, so the record and the metrics say the same thing about the plate.
  const garageLevels = metrics && operableClientGarage && !authoritativeGarage && !opts.house
    ? garageLevelStalls(elements, { parcelRing, parcelRingSource, frontageLines: frontageLines.length ? frontageLines : null })
    : null;
  const recordMetrics = metrics && garageLevels?.length ? withGarageLayout(metrics, garageLevels) : metrics;
  // the record attached to the garage is the same connected layout the garage levels were counted from, so the plan
  // carries one stall count (NUM-9: the default layout's record said 68 placed beside the levels' 353)
  const parkingFacility = parkingFacilityFromElements(elements, {
    ...(garageLevels?.length ? { layout: 'connected' as const } : {}),
    metrics: recordMetrics,
    parcelRing,
    parcelRingSource,
    planRevision,
    siteFrame: 'canvas_meters',
    frontageLines: frontageLines.length ? frontageLines : null,
  });
  const outElements = attachParkingFacilityToElements(elements, parkingFacility);
  const facilityMetrics = metricsFromParkingFacility(recordMetrics, parkingFacility);
  // the facility record clears a client plate's reachable count; the garage layout traced its own routes
  const outMetrics = facilityMetrics && recordMetrics?.stallsReachable != null && garageLevels?.length
    ? { ...facilityMetrics, stallsReachable: recordMetrics.stallsReachable }
    : facilityMetrics;
  if (parkingFacility?.schematic) {
    flags.push('parking_facility_schematic');
  } else if (parkingFacility && parkingFacility.counts.placed != null && parkingFacility.counts.placed > 0) {
    flags.push('parking_facility_operable');
  }
  if (parcelRingSource === 'synthesized'
    || parkingFacility?.accessPoints.some(a => a.kind === 'curb' && a.assumed)
    || elements.some(e => e.properties?.curbAssumed === true)) {
    flags.push('parking_facility_curb_assumed');
  }

  return {
    elements: outElements,
    metrics: outMetrics,
    basis: readablePlanBasis(resp.plan_basis, outMetrics),
    flags,
    parkingFacility,
    limits: countLimits,
  };
}

export interface MfGenerateOptions {
  seed?: number;
  typology?: string;
  /** Edit-as-regeneration: bars the generator must keep verbatim */
  pins?: MfPin[];
  /** Candidate this variation descends from (lineage) */
  parentId?: string | null;
  /** false = view-only re-render (no new candidate row) */
  persist?: boolean;
}

/** Fail-soft RPC call: null (with a console warning) on any failure. */
export async function generateMfSitePlan(
  ogcFid: number,
  opts: MfGenerateOptions = {}
): Promise<MfPlanResponse | null> {
  try {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('fn_generate_mf_site_plan', {
      p_ogc_fid: ogcFid,
      p_typology: opts.typology ?? 'multifamily',
      p_seed: opts.seed ?? 1,
      p_pins: opts.pins && opts.pins.length > 0 ? opts.pins : null,
      p_parent: opts.parentId ?? null,
      p_persist: opts.persist ?? true,
    });
    if (error) {
      console.warn('[generateMfPlan] RPC failed:', error.message ?? error);
      return null;
    }
    const resp = data as MfPlanResponse | null;
    if (!resp) return null;
    if (resp.error || resp.generation) {
      console.info('[generateMfPlan] generator declined:', resp.error ?? resp.generation);
      return resp; // caller can distinguish "declined" from "unreachable"
    }
    return resp;
  } catch (err) {
    console.warn('[generateMfPlan] RPC threw:', err);
    return null;
  }
}

/**
 * Context-contract errors: the v2 generator REJECTED the request because the
 * context snapshot is wrong (missing, stale, for another parcel/use) or
 * generation is legally blocked. These must surface to the user — silently
 * regenerating on the legacy six-argument path would produce a plan that
 * ignores the compiled context while the UI still claims one exists.
 * The legacy generator remains ONLY the compatibility path for when the v2
 * RPC itself is unreachable (transport failure / not yet deployed).
 */
export const CONTEXT_CONTRACT_ERRORS = new Set([
  'planner_context_required',
  'planner_context_not_found',
  'planner_context_parcel_mismatch',
  'planner_context_use_mismatch',
  'planner_generation_not_allowed',
  'planner_solver_brief_invalid',
  'context_id and expected parcel are required',
]);

export function isContextContractError(err: string | null | undefined): boolean {
  return err != null && (CONTEXT_CONTRACT_ERRORS.has(err) || err.startsWith('planner_'));
}

/** An apartment design adjusted from plan feedback (owner, 11-27): the parcel's design-model massing with a new parti,
 *  building count, depth or length, built by the engine (fn_mf_plan_feedback_realize) with its design checks and the
 *  checks of the design it started from. Nothing is saved. */
export interface MfFeedbackRealized {
  plan: MfPlanResponse | null;
  checks: { units?: number | null; fails?: string[] } | null;
  baseChecks: { units?: number | null; fails?: string[] } | null;
  applied: Record<string, unknown> | null;
  error: string | null;
}

export async function realizeMfFeedback(
  ogcFid: number,
  contextId: string,
  changes: { pattern: string | null; params: Record<string, number | boolean> },
  /** the plan on the sheet is the podium drafter's: rebuild it with its own settings (fn_mf_podium_feedback_realize) */
  opts: { podium?: boolean } = {},
): Promise<MfFeedbackRealized> {
  const empty = { plan: null, checks: null, baseChecks: null, applied: null };
  try {
    if (!supabase) return { ...empty, error: 'the plan service is not configured' };
    const { data, error } = await supabase.rpc(opts.podium ? 'fn_mf_podium_feedback_realize' : 'fn_mf_plan_feedback_realize', { p_ogc_fid: ogcFid, p_context_id: contextId, p_changes: changes });
    if (error) return { ...empty, error: String(error.message ?? error) };
    const d = (data ?? {}) as { plan?: MfPlanResponse; checks?: MfFeedbackRealized['checks']; base_checks?: MfFeedbackRealized['baseChecks']; applied_settings?: Record<string, unknown>; error?: string };
    return { plan: d.plan ?? null, checks: d.checks ?? null, baseChecks: d.base_checks ?? null, applied: d.applied_settings ?? null, error: d.error ?? (d.plan ? null : 'the engine returned no design') };
  } catch (err) {
    return { ...empty, error: String(err) };
  }
}

/** Most follow-up requests the app makes for the engine's leveling passes (training.ai_config mf_entry_grading.level_max_passes is 2). */
export const LEVELING_MAX_REQUESTS = 3;

/** True when the engine asks for (more of) its leveling pass in another request (fn_mf_level_site ran out of time). */
export function needsLeveling(plan: unknown): boolean {
  const lv = (plan as { leveling?: { pending?: unknown } } | null)?.leveling;
  return lv?.pending === true;
}

/**
 * Context-driven generation (mf_context_v2): all planning values come from
 * the verified solver brief behind p_context_id. Contract errors surface in
 * the response's `error` (planner_generation_not_allowed,
 * planner_context_parcel_mismatch, …); transport failures return null.
 */
// why the last generateMfSitePlanV2 gave no plan, for the error card (multifamily audit, 12-10: every failure read "The
// massing service did not respond (transport failure)", whether the engine was busy, out of time or had raised an error)
let lastPlanFailure: string | null = null;
/** Why the last generateMfSitePlanV2 call returned null, in words for the person at the sheet; null when it answered. */
export const mfPlanFailureCause = (): string | null => lastPlanFailure;
export function planFailureCause(error: { code?: string | null; message?: string } | null | undefined): string {
  const code = String(error?.code ?? ''), message = String(error?.message ?? '').trim();
  if (code === ENGINE_BUSY_CODE) return ENGINE_BUSY_MESSAGE;
  if (isStatementTimeout(error)) return 'The plan took longer than the engine allows (over 2 minutes). Try again; a large parcel can need a second try.';
  if (/^(42501|PGRST301)$/.test(code) || /permission denied|JWT/i.test(message)) return 'The plan engine refused the request (sign-in or permission). Reload the page and try again.';
  if (/^(22|23|2F|38|39|42|P0|XX)/.test(code)) return `The plan engine reported an error: ${message.slice(0, 200) || code}.`;
  return 'The massing service did not respond (transport failure).';
}

export async function generateMfSitePlanV2(
  ogcFid: number,
  contextId: string,
  opts: MfGenerateOptions = {}
): Promise<MfPlanResponse | null> {
  lastPlanFailure = null;
  try {
    if (!supabase) return null;
    // the app's call (release feedback-steer-mf-1): the engine's plan, with the parcel's stored notes and the lessons
    // that reach it applied to its default plan; fn_generate_mf_site_plan_v2 itself stays the engine without notes
    const args = {
      p_ogc_fid: ogcFid,
      p_typology: opts.typology ?? 'multifamily',
      p_seed: opts.seed ?? 1,
      p_pins: opts.pins && opts.pins.length > 0 ? opts.pins : null,
      p_parent: opts.parentId ?? null,
      p_persist: opts.persist ?? true,
      p_context_id: contextId,
    };
    // through the engine gate: with every engine slot taken the call waits its turn (engineGate.ts)
    let { data, error } = await engineRpc<MfPlanResponse>('fn_generate_mf_site_plan_v2_app', args);
    // a large parcel's plan can outlast the app role's 20 s statement limit (451 Ponder Pl, 12-09: 16-23 s, then "the solve
    // failed"): the same plan through the long-running engine path (140 s; it does not save, the plan is drawn unsaved)
    if (error && isStatementTimeout(error)) {
      const long = await engineLong<MfPlanResponse>('fn_generate_mf_site_plan_v2_app', { ...args, p_persist: false });
      data = long.data as typeof data; error = long.error as typeof error;
    }
    if (error) {
      console.warn('[generateMfPlan] v2 RPC failed:', error.message ?? error);
      lastPlanFailure = planFailureCause(error);
      return null;
    }
    let plan = (data as MfPlanResponse) ?? null;
    // a building whose entrance sits more than a few steps above or below its parking: the engine lays the site out again
    // without it (fn_mf_level_site). Each request stays inside its time limit; while the engine reports leveling.pending the
    // plan goes back for the next pass, at most LEVELING_MAX_REQUESTS times
    for (let i = 0; plan && needsLeveling(plan) && i < LEVELING_MAX_REQUESTS; i++) {
      const leveled = await engineRpc<MfPlanResponse>('fn_mf_level_site_app', {
        p_ogc_fid: ogcFid,
        p_plan: plan,
        p_typology: opts.typology ?? 'multifamily',
        p_seed: opts.seed ?? 1,
        p_persist: opts.persist ?? true,
        p_context_id: contextId,
      });
      if (leveled.error || !leveled.data) {
        console.warn('[generateMfPlan] leveling RPC failed, keeping the plan so far:', leveled.error?.message ?? leveled.error);
        break;
      }
      plan = leveled.data as MfPlanResponse;
    }
    return plan;
  } catch (err) {
    console.warn('[generateMfPlan] v2 RPC threw:', err);
    return null;
  }
}

/**
 * Townhome product (th_context_v1): same context gate and response shape as
 * the MF generator, but a row/motor-court grammar with attached-dwelling
 * ordinance standards and townhome-typology Regrid unit form. Reuses the
 * MfPlanResponse pipeline (mapper, pins, rail, money) end to end.
 */
export async function generateThSitePlan(
  ogcFid: number,
  contextId: string,
  opts: Omit<MfGenerateOptions, 'typology'> = {}
): Promise<MfPlanResponse | null> {
  try {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('fn_generate_th_site_plan', {
      p_ogc_fid: ogcFid,
      p_seed: opts.seed ?? 1,
      p_pins: opts.pins && opts.pins.length > 0 ? opts.pins : null,
      p_parent: opts.parentId ?? null,
      p_persist: opts.persist ?? true,
      p_context_id: contextId,
    });
    if (error) {
      console.warn('[generateThPlan] RPC failed:', error.message ?? error);
      return null;
    }
    return (data as MfPlanResponse) ?? null;
  } catch (err) {
    console.warn('[generateThPlan] RPC threw:', err);
    return null;
  }
}

export interface MfAiPickSide { units?: number | null; n_fail?: number | null; fails?: string[] | null; regime?: string | null }
export interface MfAiPick {
  /** model: a design-model plan won; podium: the podium drafter (structured parking) won; engine: the engine's own plan */
  /** engine_alternative: another engine layout won; it was tried from a model proposal the engine did not follow, so it is not the model's design */
  picked?: 'model' | 'podium' | 'engine_alternative' | 'engine';
  model_version?: string | null;
  rule?: string;
  engine?: MfAiPickSide;
  winner?: MfAiPickSide;
  n_model_designs?: number;
  cached?: boolean;
  reason?: string | null;
  message?: string | null;
  seconds?: number;
}

/** A3: the money block — local-sales revenue vs cost, with provenance. */
export interface MfMoney {
  available: boolean;
  gdv?: number;
  total_cost?: number;
  land?: number;
  hard_cost_psf?: number;
  cost_source?: string;
  price_psf_p50?: number;
  n_sales?: number;
  pricing_confidence?: string;
  margin_on_cost?: number;
  basis?: string;
  flags?: string[];
  reason?: string;
}

/** Value a scheme against LOCAL pricing. Fail-soft: null when unreachable. */
// Fail-QUIET, not just fail-soft: when the endpoint is broken (404/405/…),
// stop asking for the rest of the session instead of flooding the console —
// the rail enriches many candidates per refresh. Identical inputs share one
// in-flight/settled promise (same parcel+GFA ⇒ same margin).
let moneyConsecutiveFailures = 0;
let moneyUnavailable = false;
const moneyCache = new Map<string, Promise<MfMoney | null>>();

export function fetchMfMoney(
  ogcFid: number,
  gfaSqft: number,
  units?: number
): Promise<MfMoney | null> {
  if (!supabase || !gfaSqft || moneyUnavailable) return Promise.resolve(null);
  const key = `${ogcFid}|${Math.round(gfaSqft)}`;
  const hit = moneyCache.get(key);
  if (hit) return hit;

  const p = (async (): Promise<MfMoney | null> => {
    try {
      const { data, error } = await supabase!.rpc('fn_mf_money', {
        p_ogc_fid: ogcFid,
        p_gfa_sqft: gfaSqft,
        p_units: units ?? null,
      });
      if (error || !data) {
        moneyConsecutiveFailures += 1;
        if (moneyConsecutiveFailures >= 2 && !moneyUnavailable) {
          moneyUnavailable = true;
          console.info('[generateMfPlan] fn_mf_money unavailable — market margin hidden for this session:', error?.message ?? 'no data');
        }
        moneyCache.delete(key);
        return null;
      }
      moneyConsecutiveFailures = 0;
      return data as MfMoney;
    } catch {
      moneyCache.delete(key);
      return null;
    }
  })();
  moneyCache.set(key, p);
  return p;
}

/** Test hook. */
export function __resetMfMoneyAvailability(): void {
  moneyConsecutiveFailures = 0;
  moneyUnavailable = false;
  moneyCache.clear();
}

/** One persisted scheme (candidate) in a parcel's design history. */
export interface MfCandidate {
  id: string;
  createdAt: string;
  seed: number;
  pins: MfPin[];
  parentId: string | null;
  metrics: Record<string, number | string | null>;
  /** Context snapshot the candidate was generated from (v2 candidates only).
   *  A saved scheme stays explainable from the context that PRODUCED it — a
   *  view re-render must use this id, never today's context. */
  contextId: string | null;
  contextHash: string | null;
  /** Generator lineage for the rail's version tag (tolerant read) */
  generatorVersion?: string | null;
  /** Revision-locked recovery of a named historical option. */
  archivedOptionNumber?: number | null;
  expectedDrawingRevision?: string | null;
  /** Local-sales margin on cost (A3 ranking) — enriched client-side */
  marginOnCost?: number | null;
}

// A legacy rail number changed whenever automatic runs added candidates. This
// receipt pins the confirmed saved record, not an equivalent-looking fresh solve.
const RECOVERED_OPTIONS: Readonly<Record<number,{id:string;option:number;revision:string;producer:string}>> = {
  488278:{id:'2b9a28c9-c163-4082-a2f7-bf67ff569e38',option:20,revision:'7328defd',producer:'mf_frontage_v2'},
};

/** Work within the existing authenticated archive permissions. The old rail
 * RPC drops context_id for frontage entries, even though the row has it. */
async function readRecoveredOption(ogcFid:number):Promise<MfCandidate|null> {
  const receipt=RECOVERED_OPTIONS[ogcFid];
  if(!receipt||!supabase)return null;
  const db=supabase;
  type ArchivedRow = { id:string; created_at:string; parent_candidate_id:string|null; context_id:string|null;
    generator_version:string|null; metrics:Record<string,number|string|null>|null };
  const result=await withRpcDeadline<{data:ArchivedRow|null;error:unknown}>(signal=>db.from('siteplanner_candidate')
    .select('id,created_at,parent_candidate_id,context_id,generator_version,metrics,siteplanner_session!inner(parcel_id)')
    .eq('id',receipt.id).eq('siteplanner_session.parcel_id',String(ogcFid)).abortSignal(signal).maybeSingle(),
  12_000,'The saved option record did not respond in 12 seconds.').catch(()=>null);
  if(!result)return null;
  const {data,error}=result;
  if(error||!data||data.generator_version!==receipt.producer||!data.context_id||!data.metrics)return null;
  const m=data.metrics;
  return {id:data.id,createdAt:data.created_at,seed:Number(m.seed)||1,pins:[],parentId:data.parent_candidate_id,
    metrics:m,contextId:data.context_id,contextHash:null,generatorVersion:data.generator_version,
    archivedOptionNumber:receipt.option,expectedDrawingRevision:receipt.revision};
}

/** Rehydrate the captured historical payload after confirming access to the
 * saved record. Live generation is not replay: the same seed and context can
 * produce different geometry after a generator revision. The workspace must
 * still validate geometry, quantities and the exact drawing hash. */
export async function readMfCandidateArchive(ogcFid: number, candidate: MfCandidate): Promise<MfPlanResponse | null> {
  const receipt=RECOVERED_OPTIONS[ogcFid];
  if(!receipt||candidate.id!==receipt.id||candidate.archivedOptionNumber!==receipt.option||
    candidate.expectedDrawingRevision!==receipt.revision||candidate.generatorVersion!==receipt.producer)return null;
  if (!(await hasSession())) return null;
  const saved=await readRecoveredOption(ogcFid);
  if(!saved||saved.id!==candidate.id||saved.contextId!==candidate.contextId||saved.seed!==candidate.seed)return null;
  const [{default:capture},{default:frame}]=await Promise.all([
    import('./fixtures/meharry-option20-recovered.json'),import('./fixtures/meharry-option20-frame.json'),
  ]);
  const {units,stalls,gsf}=capture.metrics;
  const count=(primary:string,secondary:string)=>Number(saved.metrics[primary]??saved.metrics[secondary]??NaN);
  if(capture.context_id!==saved.contextId||capture.parcel_ogc_fid!==ogcFid||
    capture.generator_version!==saved.generatorVersion||capture.seed!==saved.seed||
    units!==count('units','units_est')||stalls!==count('stalls','stalls_provided')||gsf!==count('gsf','gfa_sqft'))return null;
  return structuredClone({...capture,archiveFrame:frame}) as unknown as MfPlanResponse;
}

/**
 * How many schemes the rail prices, however long the saved list is (CAP-4 step 2).
 * The list arrives newest first and the rail shows those first, so this is the
 * rows on screen. The rest stay unpriced until a shorter list would include them.
 */
export const SCHEMES_MONEY_LIMIT = 4;

/** Enrich the schemes on screen with their local-sales margin so the rail can rank those. */
export async function enrichCandidatesWithMoney(
  ogcFid: number,
  candidates: MfCandidate[]
): Promise<MfCandidate[]> {
  if (!(await hasSession())) return candidates;
  const shown = await Promise.all(
    candidates.slice(0, SCHEMES_MONEY_LIMIT).map(async c => {
      const gfa = Number(c.metrics.gfa_sqft);
      // the plan's homes, as the rail and the header state them (never the pre-layout estimate)
      const units = planHomesOf(c.metrics) ?? NaN;
      if (!Number.isFinite(gfa) || gfa <= 0) return c;
      const m = await fetchMfMoney(ogcFid, gfa, Number.isFinite(units) ? units : undefined);
      return { ...c, marginOnCost: m?.available ? m.margin_on_cost ?? null : null };
    })
  );
  return [...shown, ...candidates.slice(SCHEMES_MONEY_LIMIT)];
}

/** A1 schemes rail: list a parcel's persisted candidates, newest first. */
/** The options list refused a visitor who is not signed in (audit 12-10: 401 twice on the live site, and the empty
 *  list said nothing about why). */
export function optionsListNeedsSignIn(status: number | null | undefined, error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return status === 401 || status === 403 || error.code === '42501' || error.code === 'PGRST301'
    || /permission denied|row-level security|jwt/i.test(error.message ?? '');
}

/** Runs `then` each time a visitor signs in, so a list that was refused is read again; returns the way to stop. */
export function whenSignedIn(then: () => void): () => void {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((event: string, session: unknown) => { if (event === 'SIGNED_IN' && session) then(); });
  return () => data?.subscription?.unsubscribe?.();
}

export async function listMfCandidates(ogcFid: number, limit = 20, onNeedsSignIn?: (needed: boolean) => void): Promise<MfCandidate[]> {
  try {
    if (!supabase) return [];
    // Saved options are a member's: with nobody signed in the list is not asked for (it answered 401, twice per
    // parcel open). The pinned recovered option is still read, as it was.
    if (!(await hasSession())) {
      onNeedsSignIn?.(true);
      // The list RPC is the 401. The one pinned archive row is still read; a refusal there is an empty list.
      const recovered = await readRecoveredOption(ogcFid).catch(() => null);
      return recovered ? [recovered] : [];
    }
    const [{data,error,status},recovered]=await Promise.all([
      supabase.rpc('fn_list_mf_candidates',{p_ogc_fid:ogcFid,p_limit:limit}),
      readRecoveredOption(ogcFid).catch(()=>null),
    ]);
    onNeedsSignIn?.(optionsListNeedsSignIn(status, error));
    if (error || !Array.isArray(data)) return recovered?[recovered]:[];
    const listed=(data as Record<string, unknown>[]).map(r => {
      const metrics = (r.metrics as Record<string, number | string | null>) ?? {};
      // Context lineage reads tolerantly: v2 candidates persist context_hash
      // (and, on newer list RPCs, context_id) in/next to their metrics;
      // v1 candidates have neither and stay null.
      const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
      return {
        id: String(r.id),
        createdAt: String(r.created_at ?? ''),
        seed: Number(r.seed) || 1,
        pins: Array.isArray(r.pins) ? (r.pins as MfPin[]) : [],
        parentId: (r.parent_candidate_id as string | null) ?? null,
        metrics,
        contextId: str(r.context_id) ?? str(metrics.context_id),
        contextHash: str(r.context_hash) ?? str(metrics.context_hash),
        generatorVersion: str(r.generator_version) ?? str(metrics.generator_version),
      };
    });
    return recovered?[recovered,...listed.filter(c=>c.id!==recovered.id).slice(0,Math.max(0,limit-1))]:listed;
  } catch {
    return [];
  }
}
