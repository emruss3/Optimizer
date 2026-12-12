/**
 * Max-buildout envelope (fn_max_buildout): the developer's headline — how
 * many GSF the lot can carry, at what stories/unit size, and which constraint
 * binds first. The same block is composed into the planner context and remains
 * available through this read-only RPC for the headline.
 */
import { supabase } from '../../../lib/supabase';

export interface StoriesRung {
  stories: number;
  units: number;
  max_gsf: number;
  unit_gsf: number;
  footprint_sqft?: number;
  binding: string;
}

export interface UnitGsfBand {
  min: number;
  max: number;
  hard_constraint?: boolean;
}

export interface ProgramFrontierOption {
  stories: number;
  units: number;
  unit_gsf: number;
  /** GSF-max option uses max_gsf; units-max option historically used gsf. */
  max_gsf?: number;
  gsf?: number;
  footprint_sqft?: number;
  binding?: string;
}

export interface ProgramFrontier {
  gsf_max_option: ProgramFrontierOption;
  units_max_option?: ProgramFrontierOption;
  unit_gsf_band?: UnitGsfBand;
  note?: string;
}

export interface EntitlementCapacity {
  lot_sqft?: number;
  lot_acres?: number;
  max_units?: number | null;
  max_gfa_sqft?: number | null;
  max_units_source?: string;
  far_uncapped_for_mf?: boolean;
  max_impervious_sqft?: number | null;
  basis?: string;
}

/** Order-8 audit: the frontier's advisory ceiling with NO parking land
 *  consumed (podium/structured) — height, FAR, density and ISR caps only.
 *  The published max_gsf is a SURFACE-parking bound; on intensive districts
 *  this ceiling is 2–2.5× higher and is what a podium-parked scheme reaches. */
export interface StructuredParkingCeiling {
  gsf: number;
  stories?: number;
  binding?: string;
  basis?: string;
}

/** Normalized client contract. Compatibility aliases and hard band are present. */
export interface MaxBuildout {
  contract_version?: string;
  parcel_ogc_fid: number;
  typology: string;
  max_gsf: number;
  at_stories: number;
  at_unit_gsf: number;
  units_at_max: number;
  unit_gsf_min: number;
  unit_gsf_max: number;
  binding_constraint: string;
  footprint_at_max?: number;
  program_frontier?: ProgramFrontier;
  stories_ladder: StoriesRung[];
  entitlement_capacity?: EntitlementCapacity;
  assumptions?: Record<string, unknown>;
  note?: string;
  /** 'surface_parking' on every frontier published today. */
  frontier_basis?: string;
  structured_parking_ceiling?: StructuredParkingCeiling;
}

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function normalizeFrontierOption(value: unknown): ProgramFrontierOption | null {
  const option = asObject(value);
  if (!option) return null;

  const stories = asFiniteNumber(option.stories);
  const units = asFiniteNumber(option.units);
  const unitGsf = asFiniteNumber(option.unit_gsf);
  if (stories == null || units == null || unitGsf == null) return null;

  const maxGsf = asFiniteNumber(option.max_gsf);
  const gsf = asFiniteNumber(option.gsf);
  const footprint = asFiniteNumber(option.footprint_sqft);
  const binding = asText(option.binding);

  return {
    stories,
    units,
    unit_gsf: unitGsf,
    ...(maxGsf != null ? { max_gsf: maxGsf } : {}),
    ...(gsf != null ? { gsf } : {}),
    ...(footprint != null ? { footprint_sqft: footprint } : {}),
    ...(binding != null ? { binding } : {}),
  };
}

function normalizeUnitGsfBand(value: unknown): UnitGsfBand | null {
  const band = asObject(value);
  if (!band) return null;
  const min = asFiniteNumber(band.min);
  const max = asFiniteNumber(band.max);
  if (min == null || max == null || min <= 0 || max < min) return null;
  return {
    min,
    max,
    ...(typeof band.hard_constraint === 'boolean'
      ? { hard_constraint: band.hard_constraint }
      : {}),
  };
}

function normalizeLadder(value: unknown): StoriesRung[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item): StoriesRung[] => {
    const rung = asObject(item);
    if (!rung) return [];

    const stories = asFiniteNumber(rung.stories);
    const units = asFiniteNumber(rung.units);
    const maxGsf = asFiniteNumber(rung.max_gsf);
    const unitGsf = asFiniteNumber(rung.unit_gsf);
    const binding = asText(rung.binding);
    if (
      stories == null ||
      units == null ||
      maxGsf == null ||
      unitGsf == null ||
      binding == null
    ) {
      return [];
    }

    const footprint = asFiniteNumber(rung.footprint_sqft);
    return [{
      stories,
      units,
      max_gsf: maxGsf,
      unit_gsf: unitGsf,
      binding,
      ...(footprint != null ? { footprint_sqft: footprint } : {}),
    }];
  });
}

/**
 * Accept both contracts seen in production:
 *
 * - compatibility aliases at_stories / at_unit_gsf / units_at_max;
 * - program_frontier.gsf_max_option, introduced by the richer frontier API.
 *
 * Contract v3 publishes a hard unit-GSF band. Older compatible payloads derive
 * that band from the units-max and GSF-max corners (or the ladder) so the UI
 * remains available without ever accepting an impossible inverted range.
 */
export function normalizeMaxBuildout(value: unknown): MaxBuildout | null {
  const raw = asObject(value);
  if (!raw) return null;

  const frontierRaw = asObject(raw.program_frontier);
  const gsfMaxOption = normalizeFrontierOption(frontierRaw?.gsf_max_option);
  const unitsMaxOption = normalizeFrontierOption(frontierRaw?.units_max_option);
  const explicitBand = normalizeUnitGsfBand(frontierRaw?.unit_gsf_band);
  const ladder = normalizeLadder(raw.stories_ladder);
  const bestRung = [...ladder].sort(
    (a, b) => b.max_gsf - a.max_gsf || b.stories - a.stories
  )[0];

  const maxGsf =
    asFiniteNumber(raw.max_gsf) ??
    gsfMaxOption?.max_gsf ??
    gsfMaxOption?.gsf ??
    bestRung?.max_gsf ??
    null;
  const atStories =
    asFiniteNumber(raw.at_stories) ??
    gsfMaxOption?.stories ??
    bestRung?.stories ??
    null;
  const atUnitGsf =
    asFiniteNumber(raw.at_unit_gsf) ??
    gsfMaxOption?.unit_gsf ??
    bestRung?.unit_gsf ??
    null;
  const unitsAtMax =
    asFiniteNumber(raw.units_at_max) ??
    gsfMaxOption?.units ??
    bestRung?.units ??
    null;
  const binding =
    asText(raw.binding_constraint) ??
    gsfMaxOption?.binding ??
    bestRung?.binding ??
    null;
  const parcelOgcFid = asFiniteNumber(raw.parcel_ogc_fid);
  const typology = asText(raw.typology);

  const ladderUnitSizes = ladder.map(r => r.unit_gsf).filter(Number.isFinite);
  const unitGsfMin =
    asFiniteNumber(raw.unit_gsf_min) ??
    explicitBand?.min ??
    unitsMaxOption?.unit_gsf ??
    (ladderUnitSizes.length > 0 ? Math.min(...ladderUnitSizes) : null);
  const unitGsfMax =
    asFiniteNumber(raw.unit_gsf_max) ??
    explicitBand?.max ??
    gsfMaxOption?.unit_gsf ??
    (ladderUnitSizes.length > 0 ? Math.max(...ladderUnitSizes) : null);

  if (
    maxGsf == null || maxGsf <= 0 ||
    atStories == null || atStories <= 0 ||
    atUnitGsf == null || atUnitGsf <= 0 ||
    unitsAtMax == null || unitsAtMax <= 0 ||
    unitGsfMin == null || unitGsfMin <= 0 ||
    unitGsfMax == null || unitGsfMax < unitGsfMin ||
    atUnitGsf < unitGsfMin || atUnitGsf > unitGsfMax ||
    binding == null ||
    parcelOgcFid == null ||
    typology == null ||
    ladder.length === 0
  ) {
    return null;
  }

  const contractVersion = asText(raw.contract_version);
  const footprint =
    asFiniteNumber(raw.footprint_at_max) ??
    gsfMaxOption?.footprint_sqft ??
    bestRung?.footprint_sqft ??
    null;
  const frontierNote = asText(frontierRaw?.note);
  const normalizedBand: UnitGsfBand = {
    min: unitGsfMin,
    max: unitGsfMax,
    ...(explicitBand?.hard_constraint != null
      ? { hard_constraint: explicitBand.hard_constraint }
      : {}),
  };
  const programFrontier: ProgramFrontier | null = gsfMaxOption
    ? {
        gsf_max_option: gsfMaxOption,
        ...(unitsMaxOption ? { units_max_option: unitsMaxOption } : {}),
        unit_gsf_band: normalizedBand,
        ...(frontierNote ? { note: frontierNote } : {}),
      }
    : null;
  const entitlement = asObject(raw.entitlement_capacity);
  const assumptions = asObject(raw.assumptions);
  const note = asText(raw.note);
  const frontierBasis = asText(raw.frontier_basis);
  const ceilingRaw = asObject(raw.structured_parking_ceiling);
  const ceilingGsf = asFiniteNumber(ceilingRaw?.gsf);
  const structuredCeiling: StructuredParkingCeiling | null =
    ceilingGsf != null && ceilingGsf > 0
      ? {
          gsf: ceilingGsf,
          ...(asFiniteNumber(ceilingRaw?.stories) != null ? { stories: asFiniteNumber(ceilingRaw?.stories) as number } : {}),
          ...(asText(ceilingRaw?.binding) ? { binding: asText(ceilingRaw?.binding) as string } : {}),
          ...(asText(ceilingRaw?.basis) ? { basis: asText(ceilingRaw?.basis) as string } : {}),
        }
      : null;

  return {
    parcel_ogc_fid: parcelOgcFid,
    typology,
    max_gsf: maxGsf,
    at_stories: atStories,
    at_unit_gsf: atUnitGsf,
    units_at_max: unitsAtMax,
    unit_gsf_min: unitGsfMin,
    unit_gsf_max: unitGsfMax,
    binding_constraint: binding,
    stories_ladder: ladder,
    ...(contractVersion ? { contract_version: contractVersion } : {}),
    ...(footprint != null ? { footprint_at_max: footprint } : {}),
    ...(programFrontier ? { program_frontier: programFrontier } : {}),
    ...(entitlement ? { entitlement_capacity: entitlement as EntitlementCapacity } : {}),
    ...(assumptions ? { assumptions } : {}),
    ...(note ? { note } : {}),
    ...(frontierBasis ? { frontier_basis: frontierBasis } : {}),
    ...(structuredCeiling ? { structured_parking_ceiling: structuredCeiling } : {}),
  };
}

/** Strict guard for an already normalized MaxBuildout value. */
export function isMaxBuildout(value: unknown): value is MaxBuildout {
  const object = asObject(value);
  return !!object &&
    typeof object.max_gsf === 'number' &&
    typeof object.at_stories === 'number' &&
    typeof object.at_unit_gsf === 'number' &&
    typeof object.units_at_max === 'number' &&
    typeof object.unit_gsf_min === 'number' &&
    typeof object.unit_gsf_max === 'number' &&
    object.unit_gsf_min > 0 &&
    object.unit_gsf_max >= object.unit_gsf_min &&
    object.at_unit_gsf >= object.unit_gsf_min &&
    object.at_unit_gsf <= object.unit_gsf_max &&
    Array.isArray(object.stories_ladder);
}

/** "impervious_coverage" → "impervious coverage" for display. */
export function bindingLabel(constraint: string | undefined | null): string {
  if (!constraint) return 'unknown';
  return constraint.replace(/_/g, ' ').replace(/\bfar\b/gi, 'FAR');
}

const cache = new Map<string, Promise<MaxBuildout | null>>();

export function fetchMaxBuildout(
  ogcFid: number,
  typology: string = 'multifamily'
): Promise<MaxBuildout | null> {
  const key = `${ogcFid}|${typology}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const promise = (async (): Promise<MaxBuildout | null> => {
    try {
      if (!supabase) return null;
      const { data, error } = await supabase.rpc('fn_max_buildout', {
        p_ogc_fid: ogcFid,
        p_typology: typology,
      });
      if (error) {
        console.warn('[maxBuildout] RPC failed:', error.message ?? error);
        return null;
      }
      return normalizeMaxBuildout(data);
    } catch (error) {
      console.warn('[maxBuildout] RPC threw:', error);
      return null;
    }
  })();

  cache.set(key, promise);
  promise.then(result => {
    if (result == null) cache.delete(key); // failures must not poison the cache
  });
  return promise;
}

export function __clearMaxBuildoutCache(): void {
  cache.clear();
}

/**
 * Which ceiling a plan's floor area is measured against, and under what name.
 * `max_gsf` is the SURFACE-parking bound: land not used by parking is what
 * buildings may stand on. A plan that parks in a structure is not bound by it,
 * so measuring it against that bound gives more than 100% (535 Main St, audit
 * 2026-11-22: 232,425 GSF read "116% of a 199,950 GSF upper bound" beside
 * "54.8% of a 423,765 GSF structured ceiling"). One claim, one denominator:
 * a structure-parked plan is measured against the structured ceiling, and the
 * surface bound rides along as a named comparison.
 */
export interface CaptureBasis {
  /** the floor area the plan is measured against */
  denominatorGsf: number;
  /** what that ceiling is */
  label: 'structured-parking ceiling' | 'floor-area ceiling' | 'upper bound';
  /** plan floor area over the denominator, in percent */
  pct: number;
  /** the other ceiling, named, when the plan is not bound by it, and why it is not */
  /** `limits`: the plan parks on a surface lot and the lot holds it (its land clamped the generator's target, or the
   *  plan stands at 90% of the bound or more); `surface`: the plan parks on a surface lot, whether or not the lot holds it */
  comparison: { gsf: number; label: 'surface-parking bound'; pct: number; why?: string; limits?: boolean; surface?: boolean } | null;
}

/** A plan on a surface lot at this share of the surface-parking bound or more is held there by the lot. */
export const SURFACE_LOT_HOLDS_PCT = 90;

/** A plan parks in a structure when its strategy says so. */
export const parksInStructure = (strategy: string | null | undefined): boolean =>
  /garage|podium|structur|wrap|deck|tuck/i.test(strategy ?? '');

/**
 * `noParkingRequired`: the code requires no parking on this parcel (Nashville's Urban Zoning Overlay, 17.20.040.G),
 * so the code's own maximum is the ceiling with parking in a garage (height, FAR, density and coverage only): the
 * plan is measured against it (1011 21st Ave N, MUG, 2026-12-11: "SF 111,127 / 113,150 max" against FAR 3 × 80,080
 * sf). A multifamily plan is parked (owner, 2026-12-11: "For multifamily, the reality is that you need parking"), so
 * the surface-parking bound is named as the limit of a plan that parks on a surface lot, not as a comparison, where the
 * lot holds the plan: the generator's target was clamped by parking land (`sizedBy`, the engine's yield_clamp_reason),
 * or the plan stands at 90% of the bound or more. Below that, with no clamp, the plan stops where its layout stops,
 * and every view says that same thing (the header's limit line reads the same capture).
 */
export function captureBasis(
  builtGsf: number | null | undefined,
  buildout: Pick<MaxBuildout, 'max_gsf' | 'structured_parking_ceiling'> | null | undefined,
  parkingStrategy: string | null | undefined,
  noParkingRequired = false,
  sizedBy?: string | null,
  parkingEdited = false,
): CaptureBasis | null {
  if (!buildout || !(buildout.max_gsf > 0) || builtGsf == null || !(builtGsf > 0)) return null;
  const ceiling = buildout.structured_parking_ceiling?.gsf;
  if (noParkingRequired && !parksInStructure(parkingStrategy) && typeof ceiling === 'number' && ceiling > buildout.max_gsf) {
    const pctBound = (builtGsf / buildout.max_gsf) * 100;
    // a multifamily plan is parked (owner, 2026-12-11): the surface lot that holds it is its limit, not a preference
    const limits = /parking/i.test(sizedBy ?? '') || pctBound >= SURFACE_LOT_HOLDS_PCT;
    return {
      denominatorGsf: ceiling,
      label: 'floor-area ceiling',
      pct: (builtGsf / ceiling) * 100,
      // Removing the only garage clears the strategy. That does not put a surface lot on the drawing.
      comparison: parkingEdited ? null : { gsf: buildout.max_gsf, label: 'surface-parking bound', pct: pctBound, surface: true, limits,
        why: limits ? 'this plan parks on a surface lot' : 'the plan stops below it, where its layout stops' },
    };
  }
  if (parksInStructure(parkingStrategy) && typeof ceiling === 'number' && ceiling > 0) {
    return {
      denominatorGsf: ceiling,
      label: 'structured-parking ceiling',
      pct: (builtGsf / ceiling) * 100,
      comparison: { gsf: buildout.max_gsf, label: 'surface-parking bound', pct: (builtGsf / buildout.max_gsf) * 100 },
    };
  }
  return { denominatorGsf: buildout.max_gsf, label: 'upper bound', pct: (builtGsf / buildout.max_gsf) * 100, comparison: null };
}

/** The basis strip's words for it. */
export function captureBasisParts(c: CaptureBasis): string[] {
  const n = (v: number) => Math.round(v).toLocaleString();
  const parts = [`${n(c.denominatorGsf)} GSF ${c.label}${c.comparison?.surface || c.comparison?.limits ? ' with parking in a garage' : ''}`, `${Math.round(c.pct)}% capture`];
  // the bound the plan is not measured against is named without a percentage: a second capture on the same line read as
  // a second maximum (1011 21st Ave N, 12-11: "46% capture" beside "surface-parking bound 113,150 GSF (98% …)")
  if (c.comparison?.limits) parts.push(`${c.comparison.label} ${n(c.comparison.gsf)} GSF, this plan's limit: ${c.comparison.why ?? 'this plan parks on a surface lot'}`);
  else if (c.comparison?.surface) parts.push(`${c.comparison.label} ${n(c.comparison.gsf)} GSF: ${c.comparison.why ?? 'the plan stops below it, where its layout stops'}`);
  else if (c.comparison) parts.push(`${c.comparison.label} ${n(c.comparison.gsf)} GSF, not a limit here: ${c.comparison.why ?? 'this plan parks in a structure'}`);
  return parts;
}

/** Binding constraints that are ordinance caps; anything else (parking land, a unit band) is a design estimate. */
const ORDINANCE_BINDINGS = /far|height|stor|density|units?_cap|max_units|isr|impervious|coverage/i;

/**
 * What a plan's floor area is over, named (audit cf4f0e8: Ocala and Main read "over the upper
 * bound" without saying whether the bound is a hard limit or a comparator). A plan with structured
 * parking is measured against the structured-parking ceiling, the surface figure's assumption not
 * being its own. Null when the plan is within the bound, or there is no bound.
 */
export function upperBoundFinding(gsf: number, mb: Pick<MaxBuildout, 'max_gsf' | 'binding_constraint' | 'structured_parking_ceiling'> | null | undefined, structuredParking: boolean, noParkingRequired = false): string | null {
  if (!mb || !(gsf > 0)) return null;
  const ceiling = structuredParking || noParkingRequired ? mb.structured_parking_ceiling : undefined;
  const cap = ceiling?.gsf ?? mb.max_gsf;
  const binding = (ceiling ? ceiling.binding : mb.binding_constraint) ?? '';
  if (!(cap > 0) || gsf <= cap + 0.5) return null;
  const over = `${Math.round(gsf - cap).toLocaleString()} GSF over`;
  const named = binding ? ` (binding: ${binding.replace(/_/g, ' ')})` : '';
  if (ceiling) return `${over} the ${Math.round(cap).toLocaleString()} GSF ceiling ${structuredParking ? 'with structured parking' : 'with parking in a garage'}${named}`;
  return ORDINANCE_BINDINGS.test(binding)
    ? `${over} the ${Math.round(cap).toLocaleString()} GSF ordinance cap${named}`
    : `${over} the ${Math.round(cap).toLocaleString()} GSF surface-parking estimate${named}, an estimate rather than an ordinance cap`;
}

/**
 * The most homes the surface-parking buildout fits: its smallest-home corner (`program_frontier.units_max_option`),
 * not `units_at_max`, which is the homes at the LARGEST average home the band allows (1011 21st Ave N, 12-11:
 * 113,150 GSF ÷ 1,550 = 73 printed as the max, where the same response fits 108 at 750 GSF). Null when neither is given.
 */
export function maxBuildoutMostHomes(mb: Pick<MaxBuildout, 'units_at_max' | 'program_frontier'> | null | undefined): number | null {
  if (!mb) return null;
  const most = mb.program_frontier?.units_max_option?.units;
  const atMax = mb.units_at_max;
  const best = Math.max(typeof most === 'number' && most > 0 ? most : 0, typeof atMax === 'number' && atMax > 0 ? atMax : 0);
  return best > 0 ? best : null;
}
