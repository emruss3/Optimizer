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
import { editedParkingLimit, mfCountLimitLine, surfaceParkingLimitLine, type CountLimitLine, type MfCountLimits, type StallsAgainstTarget } from '../api/countLimits';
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
        // the code's own maximum, with parking in a garage: a multifamily plan is parked (owner, 2026-12-11)
        return { max: Math.floor(st.ceilingGsf / perHome), detail: `no density cap in ${i.zoning}; with parking in a garage, the floor-area ceiling (${n(st.ceilingGsf)} GSF by FAR, height and coverage) ÷ ${n(perHome)} GSF per home in this plan` };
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
export function floorAreaCapDetail(cap: CaptureBasis): string {
  if (cap.label === 'structured-parking ceiling') return 'the ceiling when it parks in a structure';
  // a multifamily plan is parked (owner, 2026-12-11): the code's maximum is the floor area with parking in a garage
  if (cap.label === 'floor-area ceiling') return 'the floor-area ceiling by FAR, height and coverage, with parking in a garage';
  return 'the upper bound with surface parking';
}

export interface ApartmentCeilingsInput {
  units: number;
  planGsf: number | null | undefined;
  parkingStrategy: string | null | undefined;
  parkingEdited?: boolean | undefined;
  maxBuildout: Pick<MaxBuildout, 'max_gsf' | 'units_at_max' | 'program_frontier' | 'structured_parking_ceiling'> | null | undefined;
  countLimits: MfCountLimits | null | undefined;
  caps?: ZoningUnitCaps | null | undefined;
  entitlementMaxUnits?: number | null | undefined;
  densityDuAc?: number | null | undefined;
  acres: number | null | undefined;
  zoning: string;
  /** what clamped the generator's floor-area target (fn_engine_call metrics yield_clamp_reason): parking land says the
   *  surface lot holds the plan (captureBasis) */
  sizedBy?: string | null | undefined;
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
  const capture = i.planGsf ? captureBasis(i.planGsf, i.maxBuildout, i.parkingStrategy, noParkingRequired, i.sizedBy, i.parkingEdited) : null;
  const ceiling = i.maxBuildout?.structured_parking_ceiling?.gsf;
  const structured = capture && capture.label !== 'upper bound' && ceiling && i.planGsf && i.units > 0
    ? { ceilingGsf: ceiling, planGsf: i.planGsf, planUnits: i.units, noParkingRequired: !parksInStructure(i.parkingStrategy) && noParkingRequired, codePlace }
    : null;
  const units = unitCap({
    kind: 'apartments', entitlementMaxUnits: i.entitlementMaxUnits, densityDuAc: i.densityDuAc, acres: i.acres, caps: i.caps ?? null,
    unitsAtMax: maxBuildoutMostHomes(i.maxBuildout), zoning: i.zoning, structured,
  });
  const fromCeiling = !!structured && units.max === Math.floor(structured.ceilingGsf / (structured.planGsf / structured.planUnits));
  return { units, unitsFromCeiling: fromCeiling, floorArea: { capture, detail: capture ? floorAreaCapDetail(capture) : null } };
}

/**
 * What holds the plan below the homes maximum, and how many homes that costs (owner, 12-10: "When something does limit
 * the count, say what it is and how many homes it costs"). Only where the maximum is the floor-area ceiling over the
 * plan's floor area per home.
 *
 * A plan that parks on a surface lot and is held there by the lot's land (the generator's target clamped by parking
 * land, or the plan at the surface-parking bound) is limited by surface parking: a multifamily plan is parked (owner,
 * 2026-12-11: "For multifamily, the reality is that you need parking"), so the lot is the limit, never a preference,
 * and a garage is what would allow the maximum. 1011 21st Ave N (12-11): 127 homes on 111,127 GSF against 240,240 GSF
 * and 274 homes; the generator's target (81,000 GSF) was clamped by parking land, and 111,127 is 98% of the 113,150
 * GSF surface-parking bound. Otherwise the plan stops where its buildings stop, which is the generator's layout.
 */
export function floorAreaShortfall(i: {
  units: number; planGsf: number | null | undefined; unitsMax: number | null; capture: CaptureBasis | null;
  targetMaxGsf?: number | null | undefined; sizedBy?: string | null | undefined;
  /** the plan's stalls and the market target it parks toward, for the surface-parking line */
  stallsDrawn?: number | null | undefined; marketTarget?: number | null | undefined; targetHomes?: number | null | undefined;
  /** the code's floor-area ratio, where it sets the ceiling */
  far?: number | null | undefined;
  /** the engine's limits on the plan: its parking cost and the homes parking at the market ratio would hold */
  limits?: MfCountLimits | null | undefined;
}): { text: string; homes: number; bySurfaceParking: boolean } | null {
  const c = i.capture;
  if (!c || c.label === 'upper bound' || i.unitsMax == null || !i.planGsf || !(i.units > 0) || i.unitsMax <= i.units) return null;
  const homes = i.unitsMax - i.units;
  const target = i.targetMaxGsf != null && i.targetMaxGsf > 0 ? `${n(i.targetMaxGsf)} GSF` : null;
  // the surface lot holds the plan (its land clamped the generator's target, or the plan stands at the surface bound):
  // captureBasis decides it once, so the plan basis, the max-buildout panel and this line name the same limit
  if (c.comparison?.limits) {
    return {
      homes, bySurfaceParking: true,
      text: surfaceParkingLimitLine({ homes: i.units, garageHomes: i.unitsMax, garageGsf: c.denominatorGsf, far: i.far ?? null,
        stallsDrawn: i.stallsDrawn ?? null, marketTarget: i.marketTarget ?? null, targetHomes: i.targetHomes ?? null, limits: i.limits ?? null }),
    };
  }
  return {
    homes, bySurfaceParking: false,
    text: `That is this plan's building area, not a code limit: it draws ${n(i.planGsf)} of the ${n(c.denominatorGsf)} GSF the ${c.label} allows, because the generator's layout stops there${target ? ` (its target: ${target})` : ''}. `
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
  /** the bound the plan is not measured against, named: as a comparison and why it limits nothing, or as the limit of
   *  a plan that parks on a surface lot */
  comparison: string | null;
  /** the plan parks on a surface lot and is measured against the ceiling with parking in a garage: the surface-parking
   *  figures are its limit, not a comparison, where the lot holds it (owner, 2026-12-11: multifamily plans are parked) */
  surfaceLimits?: boolean;
  /** the plan parks on a surface lot, held there or not: the ceiling is the one with parking in a garage */
  surfaceParks?: boolean;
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
  /** the plan's stalls drawn and the market target it parks toward (SiteMetrics stallsDrawn, parkingMarketTarget), and
   *  the homes the target was set for (SiteMetrics engineParking.ratioHomes) */
  stallsDrawn?: number | null | undefined;
  marketTarget?: number | null | undefined;
  targetHomes?: number | null | undefined;
}

export interface ApartmentMaxima {
  /** the header's Units and Building SF figures */
  facts: { units: OverviewFact; floorArea: OverviewFact | null };
  /** the plan-basis line's floor-area parts read the same capture */
  capture: CaptureBasis | null;
  shortfall: { text: string; homes: number; bySurfaceParking: boolean } | null;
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
  // the code's floor-area ratio where it sets the ceiling: the entitlement's floor area over the lot
  const ent = (i.maxBuildout as Pick<MaxBuildout, 'entitlement_capacity'> | null | undefined)?.entitlement_capacity;
  const far = /far/i.test(i.maxBuildout?.structured_parking_ceiling?.binding ?? '') && ent?.max_gfa_sqft && ent.lot_sqft ? ent.max_gfa_sqft / ent.lot_sqft : null;
  const shortfall = ceilings.unitsFromCeiling && !i.parkingEdited
    ? floorAreaShortfall({ units: i.units, planGsf: i.planGsf, unitsMax: ceilings.units.max, capture, targetMaxGsf: i.targetMaxGsf, sizedBy: i.sizedBy,
        stallsDrawn: i.stallsDrawn, marketTarget: i.marketTarget, targetHomes: i.targetHomes, far, limits: i.countLimits })
    : null;
  // the plan's stalls against the market target, as the KPI strip states them: where it is short of parking for its
  // homes, the limit line says so, so the header never reads as unlimited by parking over a short Stalls tile
  const stalls: StallsAgainstTarget = { drawn: i.stallsDrawn, target: i.marketTarget, targetHomes: i.targetHomes };
  // the surface lot that holds the plan is the limit, said in its own line (a multifamily plan is parked, 12-11)
  const limit: CountLimitLine | null = i.parkingEdited ? editedParkingLimit(i.units, stalls)
    : shortfall?.bySurfaceParking ? { text: shortfall.text, binding: 'surface parking' }
    : i.countLimits ? { text: mfCountLimitLine(i.countLimits, i.units, shortfall?.text, stalls), binding: i.countLimits.binding }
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
    detail: capture ? floorAreaCapDetail(capture) : 'no floor-area ceiling for this parcel yet',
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
          homes: ceilings.units.max, homesBasis, surfaceIsBasis: false, surfaceLimits: !!capture.comparison?.limits, surfaceParks: !!capture.comparison?.surface,
          comparison: !capture.comparison ? null : capture.comparison.limits
            ? `Surface-parking bound ${n(mb.max_gsf)} GSF: this plan's limit, ${capture.comparison.why ?? 'this plan parks on a surface lot'}; a garage would allow the ceiling above.`
            : capture.comparison?.surface
              // on a surface lot that does not hold it: the plan stops where its layout stops, as the header says
              ? `Surface-parking bound ${n(mb.max_gsf)} GSF: ${capture.comparison.why ?? 'the plan stops below it, where its layout stops'}; a garage would allow the ceiling above.`
              : `Surface-parking bound ${n(mb.max_gsf)} GSF: not a limit here, ${capture.comparison?.why ?? 'this plan parks in a structure'}.`,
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
