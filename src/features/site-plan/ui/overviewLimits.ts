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
import type { MfCountLimits } from '../api/countLimits';
import { captureBasis, maxBuildoutMostHomes, parksInStructure, type CaptureBasis, type MaxBuildout } from '../api/maxBuildout';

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
export function apartmentCeilings(i: ApartmentCeilingsInput): { units: UnitCap; floorArea: { capture: CaptureBasis | null; detail: string | null } } {
  const { noParkingRequired, codePlace } = parkingByCode(i.countLimits);
  const capture = i.planGsf ? captureBasis(i.planGsf, i.maxBuildout, i.parkingStrategy, noParkingRequired) : null;
  const ceiling = i.maxBuildout?.structured_parking_ceiling?.gsf;
  const units = unitCap({
    kind: 'apartments', entitlementMaxUnits: i.entitlementMaxUnits, densityDuAc: i.densityDuAc, acres: i.acres, caps: i.caps ?? null,
    unitsAtMax: maxBuildoutMostHomes(i.maxBuildout), zoning: i.zoning,
    structured: capture && capture.label !== 'upper bound' && ceiling && i.planGsf
      ? { ceilingGsf: ceiling, planGsf: i.planGsf, planUnits: i.units, noParkingRequired: !parksInStructure(i.parkingStrategy) && noParkingRequired, codePlace }
      : null,
  });
  return { units, floorArea: { capture, detail: capture ? floorAreaCapDetail(capture, codePlace) : null } };
}
