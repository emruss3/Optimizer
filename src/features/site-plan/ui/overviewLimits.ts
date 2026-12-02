/**
 * The cap the Overview measures the plan's homes against (owner, 12-01: "there should be a max lots"; "You aren't showing
 * max housing units for all zoning types"). By the housing type on the sheet, from the district's standards
 * (jurisdiction_zoning_standards, Metro code 17.12.020):
 *  - lots: parcel area ÷ the minimum lot area (17.12.020A); two-family districts say how many homes that allows;
 *  - townhomes: parcel area ÷ lot area per home (17.12.020B.1), and the density cap where the district has one;
 *  - apartments: density × acres (17.12.020B); with no density cap (MUL, MUG, ORI...), the homes the max buildout fits:
 *    for a plan that parks in a structure, the structured-parking ceiling ÷ the plan's floor area per home (the same
 *    ceiling the floor-area cap reads), otherwise the surface-parking bound's homes (owner, 12-01: "202 unit design and
 *    it says 126 unit max").
 * The engine's own entitlement maximum wins when it has one. Nothing is invented: with no source the detail says why.
 */
import type { ZoningUnitCaps } from '../api/zoningCaps';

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
  /** the plan parks in a structure, and the ceiling with no parking land (fn_max_buildout structured_parking_ceiling) */
  structured?: { ceilingGsf: number; planGsf: number; planUnits: number } | null;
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
