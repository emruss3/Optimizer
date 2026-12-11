/**
 * The cap the Overview measures the plan's homes against (owner, 12-01: "there should be a max lots"; "You aren't showing
 * max housing units for all zoning types"). By the housing type on the sheet, from the district's standards
 * (jurisdiction_zoning_standards, Metro code 17.12.020):
 *  - lots: parcel area ÷ the minimum lot area (17.12.020A); two-family districts say how many homes that allows;
 *  - townhomes: parcel area ÷ lot area per home (17.12.020B.1), and the density cap where the district has one;
 *  - apartments: density × acres (17.12.020B); with no density cap (MUL, MUG, ORI...), the homes the max buildout fits:
 *    for a plan that parks in a structure, the structured-parking ceiling ÷ the plan's floor area per home (the same
 *    ceiling the floor-area cap reads), otherwise the surface-parking bound's homes (owner, 12-01: "202 unit design and
 *    it says 126 unit max"). Where the code requires no parking (the Urban Zoning Overlay, 17.20.040.G) the surface
 *    lot's land is not a limit, so the same ceiling with no parking land applies to a surface-parked plan too
 *    (1011 21st Ave N, MUG, 2026-12-11: "Units 127 / 73 max", where 73 was 113,150 GSF of surface-parking bound
 *    ÷ 1,550 GSF, the largest average home the buildout allows; not a code cap).
 * The engine's own entitlement maximum wins when it has one. Nothing is invented: with no source the detail says why.
 */
import type { ZoningUnitCaps } from '../api/zoningCaps';
import { mfCountLimitLine, type CountLimitLine, type MfCountLimits } from '../api/countLimits';
import { captureBasis, maxBuildoutMostHomes, parksInStructure, type CaptureBasis, type MaxBuildout } from '../api/maxBuildout';
import type { OverviewFact } from './ProjectPages';

export type HousingKind = 'lots' | 'townhomes' | 'apartments';
export interface UnitCapInput {
  kind: HousingKind;
  entitlementMaxUnits: number | null | undefined;
  densityDuAc: number | null | undefined;
  acres: number | null | undefined;
  /** the district's caps for this parcel (fn_zoning_unit_caps_app) */
  caps?: ZoningUnitCaps | null;
  /** the minimum lot area the subdivision engine used (a fallback when the caps did not load) */
  minLotSf?: number | null | undefined;
  /** homes the max buildout envelope fits (FAR, height, parking) */
  unitsAtMax?: number | null | undefined;
  /** the plan parks in a structure, or the code requires no parking, and the ceiling with no parking land
   *  (fn_max_buildout structured_parking_ceiling). `codePlace` names where the code requires none. */
  structured?: { ceilingGsf: number; planGsf: number; planUnits: number; noParkingRequired?: boolean; codePlace?: string | null } | null;
  zoning: string;
}
export interface UnitCap { max: number | null; detail: string }

const n = (v: number) => Math.round(v).toLocaleString('en-US');

export function unitCap(i: UnitCapInput): UnitCap {
  const acres = i.acres != null && i.acres > 0 ? i.acres : i.caps?.acres ?? null;
  const c = i.caps ?? null;
  if (typeof i.entitlementMaxUnits === 'number' && i.entitlementMaxUnits > 0) return { max: i.entitlementMaxUnits, detail: 'the zoning\'s maximum' };
  if (c?.is_sp) return { max: null, detail: `${i.zoning}: the approved plan sets the number of homes, not a base district` };
  if (i.kind === 'lots') {
    const lots = c?.lots ?? (i.minLotSf && i.minLotSf > 0 && acres ? { max: Math.floor((acres * 43560) / i.minLotSf), min_lot_sf: i.minLotSf, homes_per_lot: 1, engine_arithmetic: null } : null);
    if (lots && lots.max > 0) {
      const parts = [`${acres != null ? acres.toFixed(2) : '?'} acres ÷ ${n(lots.min_lot_sf)} sf minimum lot in ${i.zoning}, before streets and open space`];
      if (lots.engine_arithmetic) parts.push(`about ${n(lots.engine_arithmetic)} after streets`);
      if (lots.homes_per_lot > 1) parts.push(`two-family district: up to ${n(lots.max * lots.homes_per_lot)} homes`);
      return { max: lots.max, detail: parts.join(' · ') };
    }
  }
  if (i.kind === 'townhomes') {
    const options = [
      c?.attached && c.attached.max > 0 ? { max: c.attached.max, detail: `${n(c.attached.lot_sf_per_home)} sf of lot per home in ${i.zoning}` } : null,
      c?.multifamily && c.multifamily.max > 0 ? { max: c.multifamily.max, detail: `${c.multifamily.density_du_ac} homes / acre in ${i.zoning}` } : null,
    ].filter((x): x is UnitCap & { max: number } => !!x);
    if (options.length) { const b = options.reduce((a, x) => (x.max < a.max ? x : a)); return { max: b.max, detail: options.length > 1 ? `${b.detail} (the lower of lot area per home and density)` : b.detail }; }
  }
  if (i.kind === 'apartments') {
    if (c?.multifamily && c.multifamily.max > 0) return { max: c.multifamily.max, detail: `${c.multifamily.density_du_ac} units / acre × ${acres != null ? acres.toFixed(2) : '?'} acres in ${i.zoning}` };
    if (i.densityDuAc && acres) return { max: Math.floor(i.densityDuAc * acres), detail: `${i.densityDuAc} units / acre × ${acres.toFixed(2)} acres` };
    const st = i.structured;
    if (st && st.ceilingGsf > 0 && st.planGsf > 0 && st.planUnits > 0) {
      const perHome = st.planGsf / st.planUnits;
      if (st.noParkingRequired) {
        return { max: Math.floor(st.ceilingGsf / perHome), detail: `no density cap in ${i.zoning}, and the code requires no parking here${st.codePlace ? ` (${st.codePlace})` : ''}: the floor-area ceiling (${n(st.ceilingGsf)} GSF by FAR, height and coverage) ÷ ${n(perHome)} GSF per home in this plan` };
      }
      return { max: Math.floor(st.ceilingGsf / perHome), detail: `no density cap in ${i.zoning}; the structured-parking ceiling (${n(st.ceilingGsf)} GSF) ÷ ${n(perHome)} GSF per home in this plan` };
    }
    if (i.unitsAtMax && i.unitsAtMax > 0) return { max: i.unitsAtMax, detail: `no density cap in ${i.zoning}; the most homes the max buildout fits with surface parking (floor area, height and parking)` };
  }
  if (i.densityDuAc && acres) return { max: Math.floor(i.densityDuAc * acres), detail: `${i.densityDuAc} units / acre × ${acres.toFixed(2)} acres` };
  return { max: null, detail: c && !c.has_standards ? `no district standards loaded for ${i.zoning}` : `no unit cap found for this housing type in ${i.zoning}` };
}

/**
 * The apartment cap while the plan is drawn under a rezoning (owner, 12-02: "make the planner draw and price under the
 * rezoned district"): the target district's density on the lot; a district with no density cap (MUL, MUG) by its
 * floor-area ceiling over the plan's floor area per home. Labelled a rezoning scenario.
 */
export function rezoneUnitCap(
  rz: { district: string; mf_max?: number | null; density_du_ac?: number | null; mixed_far?: number | null; mf_far?: number | null },
  lotSf: number | null, planGsf: number | null, planUnits: number,
): UnitCap {
  if (rz.mf_max && rz.mf_max > 0) return { max: rz.mf_max, detail: `rezoning scenario: ${rz.density_du_ac} units / acre in ${rz.district}` };
  const far = rz.mf_far ?? rz.mixed_far ?? null;
  if (far && lotSf && planGsf && planUnits > 0) {
    const perHome = planGsf / planUnits;
    return { max: Math.floor((far * lotSf) / perHome), detail: `rezoning scenario: no density cap in ${rz.district}; FAR ${far} × ${n(lotSf)} sf ÷ ${n(perHome)} GSF per home in this plan` };
  }
  return { max: null, detail: `rezoning scenario: no unit cap found in ${rz.district}` };
}

/** Whether the code requires parking for this plan, from the engine's count limits (the Urban Zoning Overlay requires none). */
export function parkingByCode(limits: MfCountLimits | null | undefined): { noParkingRequired: boolean; codePlace: string | null } {
  return { noParkingRequired: limits?.parking?.codeRequiresParking === false, codePlace: limits?.parking?.codePlace ?? null };
}

/** The header's words for the floor-area ceiling a plan is measured against. */
export function floorAreaCapDetail(cap: CaptureBasis, codePlace: string | null): string {
  if (cap.label === 'structured-parking ceiling') return 'the ceiling when it parks in a structure';
  if (cap.label === 'floor-area ceiling') return `the floor-area ceiling by FAR, height and coverage; the code requires no parking here${codePlace ? ` (${codePlace})` : ''}`;
  return 'the upper bound with surface parking';
}

export interface ApartmentCeilingsInput {
  units: number;
  planGsf: number | null | undefined;
  parkingStrategy: string | null | undefined;
  maxBuildout: Pick<MaxBuildout, 'max_gsf' | 'units_at_max' | 'program_frontier' | 'structured_parking_ceiling'> | null | undefined;
  countLimits: MfCountLimits | null | undefined;
  caps?: ZoningUnitCaps | null | undefined;
  entitlementMaxUnits?: number | null | undefined;
  densityDuAc?: number | null | undefined;
  acres: number | null | undefined;
  zoning: string;
}

/**
 * One maximum for an apartment plan's homes and one for its floor area, on one basis (1011 21st Ave N, 12-11: "Units
 * 127 / 73 max" and "SF 111,127 / 113,150 max" on a parcel where the code requires no parking and FAR 3 allows
 * 240,239 GSF). The homes' maximum is the floor-area ceiling over the plan's floor area per home wherever the plan is
 * measured against a ceiling with no parking land; otherwise the district's density, else the most homes the
 * surface-parking buildout fits. The header, the plan basis and the exhibit read the same capture.
 */
export function apartmentCeilings(i: ApartmentCeilingsInput): { units: UnitCap; unitsFromCeiling: boolean; floorArea: { capture: CaptureBasis | null; detail: string | null } } {
  const { noParkingRequired, codePlace } = parkingByCode(i.countLimits);
  const capture = i.planGsf ? captureBasis(i.planGsf, i.maxBuildout, i.parkingStrategy, noParkingRequired) : null;
  const ceiling = i.maxBuildout?.structured_parking_ceiling?.gsf;
  const structured = capture && capture.label !== 'upper bound' && ceiling && i.planGsf && i.units > 0
    ? { ceilingGsf: ceiling, planGsf: i.planGsf, planUnits: i.units, noParkingRequired: !parksInStructure(i.parkingStrategy) && noParkingRequired, codePlace }
    : null;
  const units = unitCap({
    kind: 'apartments', entitlementMaxUnits: i.entitlementMaxUnits, densityDuAc: i.densityDuAc, acres: i.acres, caps: i.caps ?? null,
    unitsAtMax: maxBuildoutMostHomes(i.maxBuildout), zoning: i.zoning, structured,
  });
  const fromCeiling = !!structured && units.max === Math.floor(structured.ceilingGsf / (structured.planGsf / structured.planUnits));
  return { units, unitsFromCeiling: fromCeiling, floorArea: { capture, detail: capture ? floorAreaCapDetail(capture, codePlace) : null } };
}

/**
 * What holds the plan below the homes maximum, and how many homes that costs (owner, 12-10: "When something does limit
 * the count, say what it is and how many homes it costs"). Only where the maximum is the floor-area ceiling over the
 * plan's floor area per home: the plan then stops where its buildings stop, which is the generator's layout, not a code
 * limit. 1011 21st Ave N (12-11): 127 homes on 111,127 GSF against 240,240 GSF and 274 homes; the generator's target
 * (81,000 GSF) was clamped by the land a surface lot takes, where the code requires no parking.
 */
export function floorAreaShortfall(i: {
  units: number; planGsf: number | null | undefined; unitsMax: number | null; capture: CaptureBasis | null;
  targetMaxGsf?: number | null | undefined; sizedBy?: string | null | undefined;
}): { text: string; homes: number } | null {
  const c = i.capture;
  if (!c || c.label === 'upper bound' || i.unitsMax == null || !i.planGsf || !(i.units > 0) || i.unitsMax <= i.units) return null;
  const homes = i.unitsMax - i.units;
  const target = i.targetMaxGsf != null && i.targetMaxGsf > 0 ? `${n(i.targetMaxGsf)} GSF` : null;
  const byParkingLand = /parking/i.test(i.sizedBy ?? '');
  const why = c.label === 'floor-area ceiling' && byParkingLand
    ? `the generator held land for a surface lot the code does not require here${target ? ` (its target, ${target}, was clamped by parking land)` : ''}`
    : `the generator's layout stops there${target ? ` (its target: ${target})` : ''}`;
  return {
    homes,
    text: `That is this plan's building area, not a code limit: it draws ${n(i.planGsf)} of the ${n(c.denominatorGsf)} GSF the ${c.label} allows, because ${why}. `
      + `That costs ${n(homes)} ${homes === 1 ? 'home' : 'homes'} against the ${n(i.unitsMax)} max.`,
  };
}

/** The floor-area maximum a page states for a plan, with the homes maximum on the same basis (MaxBuildoutHeadline, HbuStrip). */
export interface MaxStatement {
  /** the floor area the plan is measured against */
  gsf: number;
  /** what that is: 'floor-area ceiling', 'structured-parking ceiling', 'theoretical upper bound' */
  label: string;
  stories: number | null;
  binding: string | null;
  /** the homes maximum the header states, and its basis in a few words */
  homes: number | null;
  homesBasis: string | null;
  /** the surface-parking figures are the basis (no ceiling with no parking land applies) */
  surfaceIsBasis: boolean;
  /** the bound the plan is not measured against, named as a comparison and why it limits nothing */
  comparison: string | null;
}

/** The statement for a buildout with no plan's ceilings: the surface-parking bound and the most homes it fits. */
export function surfaceMaxStatement(mb: Pick<MaxBuildout, 'max_gsf' | 'at_stories' | 'binding_constraint' | 'units_at_max' | 'program_frontier'>): MaxStatement {
  const homes = maxBuildoutMostHomes(mb);
  return {
    gsf: mb.max_gsf, label: 'theoretical upper bound', stories: mb.at_stories ?? null, binding: mb.binding_constraint ?? null,
    homes, homesBasis: homes != null ? 'the most homes it fits with surface parking' : null, surfaceIsBasis: true, comparison: null,
  };
}

export interface ApartmentMaximaInput extends ApartmentCeilingsInput {
  maxBuildout: Pick<MaxBuildout, 'max_gsf' | 'units_at_max' | 'program_frontier' | 'structured_parking_ceiling' | 'at_stories' | 'binding_constraint'> | null | undefined;
  /** the generator's floor-area target and what clamped it (fn_engine_call metrics target_max_gsf, yield_clamp_reason) */
  targetMaxGsf?: number | null | undefined;
  sizedBy?: string | null | undefined;
}

export interface ApartmentMaxima {
  /** the header's Units and Building SF figures */
  facts: { units: OverviewFact; floorArea: OverviewFact | null };
  /** the plan-basis line's floor-area parts read the same capture */
  capture: CaptureBasis | null;
  shortfall: { text: string; homes: number } | null;
  /** what the max-buildout panel and the highest-and-best strip state */
  statement: MaxStatement | null;
}

/**
 * Every maximum an apartment plan's page states, from one call (1011 21st Ave N, 12-11: the header said 274 homes and
 * 240,240 GSF while the max-buildout panel under the plan basis said "113,150 GSF theoretical upper bound · 73u @
 * 1,550 SF" and the highest-and-best strip "73u"). The header's facts, the panel, the exhibit and the strip all read
 * this, so a second maximum cannot appear beside the first.
 */
export function apartmentMaxima(i: ApartmentMaximaInput): ApartmentMaxima {
  const ceilings = apartmentCeilings(i);
  const capture = ceilings.floorArea.capture;
  const { codePlace } = parkingByCode(i.countLimits);
  const shortfall = ceilings.unitsFromCeiling
    ? floorAreaShortfall({ units: i.units, planGsf: i.planGsf, unitsMax: ceilings.units.max, capture, targetMaxGsf: i.targetMaxGsf, sizedBy: i.sizedBy })
    : null;
  const limit: CountLimitLine | null = i.countLimits
    ? { text: mfCountLimitLine(i.countLimits, i.units, shortfall?.text), binding: i.countLimits.binding }
    : shortfall ? { text: `${n(i.units)} homes. ${shortfall.text}`, binding: 'building area' } : null;
  const units: OverviewFact = {
    label: 'Units', value: n(i.units),
    max: ceilings.units.max != null ? n(ceilings.units.max) : null,
    pct: ceilings.units.max ? (i.units / ceilings.units.max) * 100 : null,
    detail: ceilings.units.detail,
    limit,
  };
  const floorArea: OverviewFact | null = i.planGsf ? {
    label: 'Building SF', value: n(i.planGsf),
    max: capture ? n(capture.denominatorGsf) : null,
    pct: capture?.pct ?? null,
    detail: capture ? floorAreaCapDetail(capture, codePlace) : 'no floor-area ceiling for this parcel yet',
  } : null;
  const mb = i.maxBuildout;
  const ceiling = mb?.structured_parking_ceiling;
  const homesBasis = ceilings.unitsFromCeiling && i.planGsf && i.units > 0
    ? `at ${n(i.planGsf / i.units)} GSF per home in this plan`
    : ceilings.units.detail;
  const statement: MaxStatement | null = !mb || !(mb.max_gsf > 0) ? null
    : capture && capture.label !== 'upper bound' && ceiling
      ? {
          gsf: capture.denominatorGsf, label: capture.label, stories: ceiling.stories ?? null, binding: ceiling.binding ?? null,
          homes: ceilings.units.max, homesBasis, surfaceIsBasis: false,
          comparison: `Surface-parking bound ${n(mb.max_gsf)} GSF: not a limit here, ${capture.comparison?.why ?? 'this plan parks in a structure'}.`,
        }
      : { ...surfaceMaxStatement(mb), homes: ceilings.units.max, homesBasis: ceilings.units.max != null ? homesBasis : null };
  return { facts: { units, floorArea }, capture, shortfall, statement };
}

/**
 * The floor area the schemes rail measures each saved scheme's utilization against. Where the code requires no parking,
 * the floor-area ceiling the header states applies to every apartment scheme on the parcel, so the rail reads it too
 * (1011 21st Ave N, 12-11: the rail's chip read 98% of the 113,150 GSF surface-parking bound beside a header of 46% of
 * 240,240). Otherwise the buildout's surface-parking bound, as before.
 */
export function schemesRailMaxGsf(
  maxima: Pick<ApartmentMaxima, 'statement'> | null | undefined,
  maxBuildout: Pick<MaxBuildout, 'max_gsf'> | null | undefined,
): number | null {
  const s = maxima?.statement;
  if (s && s.label === 'floor-area ceiling' && s.gsf > 0) return s.gsf;
  return maxBuildout?.max_gsf ?? null;
}
