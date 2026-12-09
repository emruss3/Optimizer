/**
 * One interior rulebook for the site engine and the floor plates (owner, 12-09: "The engine for site layout and the
 * interior layouts need to work together"). The rules live in the engine's tables (public.unit_spec,
 * public.typology_spec, migration mf_interior_rulebook) and reach the app through fn_unit_program -> the solver
 * brief's unit_program. The engine counts homes floor by floor from the same values the plates draw with.
 *
 * DEFAULT_INTERIOR_RULES is what the plates use when a plan's brief is not loaded. It must equal the published
 * rulebook; interiorRules.test.ts checks it against the recorded fn_unit_program output.
 */
export type HomeType = 'studio' | '1br' | '2br' | '3br';

export interface InteriorRules {
  /** Window-wall frontage each home type needs, ft (living room and each bedroom on the exterior wall). */
  minFrontageFt: Record<HomeType, number>;
  /** Narrowest and shallowest module the concept room templates fit, ft. */
  templateMinWidthFt: Record<HomeType, number>;
  templateMinDepthFt: Record<HomeType, number>;
  /** A bank shallower than this is not a dwelling, ft. */
  minBankDepthFt: number;
  stairsPerBuilding: number;
  /** Stories at which a building gets an elevator. */
  elevatorMinStories: number;
  /** Hoistway width per car along the corridor, ft. */
  elevatorHoistwayFt: number;
  /** Dwellings one car serves before a second is added. */
  dwellingsPerCar: number;
  /** A bar too shallow for two rows of homes may hold one row entered from an open-air breezeway (owner, 12-09). */
  singleLoadedAllowed: boolean;
}

export const DEFAULT_INTERIOR_RULES: InteriorRules = {
  minFrontageFt: { studio: 14, '1br': 24, '2br': 34, '3br': 49.5 },
  templateMinWidthFt: { studio: 13.5, '1br': 22.5, '2br': 33, '3br': 49.5 },
  templateMinDepthFt: { studio: 21, '1br': 25, '2br': 25, '3br': 28.5 },
  minBankDepthFt: 13.1,
  stairsPerBuilding: 2,
  elevatorMinStories: 4,
  elevatorHoistwayFt: 8.5,
  dwellingsPerCar: 120,
  singleLoadedAllowed: true,
};

const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;

/** The published unit program, as fn_unit_program returns it. Every field is checked; a missing or out-of-range value keeps the default. */
export interface PublishedUnitProgram {
  units?: Array<{ type?: string; min_frontage_ft?: unknown; template_min_width_ft?: unknown; template_min_depth_ft?: unknown }> | null;
  min_bank_depth_ft?: unknown;
  stairs_per_building?: unknown;
  elevator?: { min_stories?: unknown; hoistway_ft?: unknown; dwellings_per_car?: unknown } | null;
  single_loaded?: { allowed?: unknown } | null;
}

export function interiorRulesFrom(program: PublishedUnitProgram | null | undefined): InteriorRules {
  const d = DEFAULT_INTERIOR_RULES;
  if (!program) return d;
  const byType = <K extends 'min_frontage_ft' | 'template_min_width_ft' | 'template_min_depth_ft'>(key: K, fallback: Record<HomeType, number>) => {
    const out = { ...fallback };
    for (const u of program.units ?? []) {
      const t = u.type as HomeType;
      const v = num(u[key], 6, 80);
      if (t in out && v != null) out[t] = v;
    }
    return out;
  };
  return {
    minFrontageFt: byType('min_frontage_ft', d.minFrontageFt),
    templateMinWidthFt: byType('template_min_width_ft', d.templateMinWidthFt),
    templateMinDepthFt: byType('template_min_depth_ft', d.templateMinDepthFt),
    minBankDepthFt: num(program.min_bank_depth_ft, 6, 40) ?? d.minBankDepthFt,
    stairsPerBuilding: num(program.stairs_per_building, 1, 6) ?? d.stairsPerBuilding,
    elevatorMinStories: num(program.elevator?.min_stories, 2, 20) ?? d.elevatorMinStories,
    elevatorHoistwayFt: num(program.elevator?.hoistway_ft, 5, 20) ?? d.elevatorHoistwayFt,
    dwellingsPerCar: num(program.elevator?.dwellings_per_car, 20, 1000) ?? d.dwellingsPerCar,
    singleLoadedAllowed: typeof program.single_loaded?.allowed === 'boolean' ? program.single_loaded.allowed : d.singleLoadedAllowed,
  };
}
