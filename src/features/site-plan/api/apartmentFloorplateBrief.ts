import type { SolverBrief } from './plannerContext';
import { interiorRulesFrom, type InteriorRules } from '../../../components/site-planner/interiorRules';

/** Geometry allowances from the plan's own compiled context. Concept inputs only. */
export interface ApartmentFloorplateBrief {
  contextId: string;
  corridorFt: number;
  coreWidthFt: number | null;
  coreLengthFt: number | null;
  /** The interior rulebook the engine counted homes with (fn_unit_program); the plates draw with the same values. */
  rules?: InteriorRules;
}

const dimension = (value: unknown, min: number, max: number): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;

export function apartmentFloorplateBrief(
  selected: { contextId: string; brief: SolverBrief } | null,
  expectedContextId: string | null | undefined,
  parcelId: number | null | undefined,
): ApartmentFloorplateBrief | null {
  if (!selected || !expectedContextId || selected.contextId !== expectedContextId || parcelId == null ||
      selected.brief.parcel_ogc_fid !== parcelId || selected.brief.typology !== 'multifamily') return null;
  const p = selected.brief.unit_program;
  const corridorFt = dimension(p?.corridor_clear_ft, 3, 18);
  if (corridorFt == null) return null;
  return {
    contextId: selected.contextId, corridorFt,
    coreWidthFt: dimension(p?.core?.width_ft, 3, 45),
    coreLengthFt: dimension(p?.core?.length_ft, 3, 65),
    rules: interiorRulesFrom(p),
  };
}
