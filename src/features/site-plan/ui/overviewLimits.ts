/**
 * The cap the Overview measures the plan's homes against (owner, 12-01: "there should be a max lots"). In order:
 * the engine's entitlement maximum, the district's density × acres, and for a lot subdivision the parcel area
 * ÷ the district's minimum lot area (R6: 6,000 sf). The last is the zoning ceiling before streets and open space,
 * and the detail says so. None is invented: with no source the cap is null and the detail names why.
 */
export interface UnitCapInput {
  entitlementMaxUnits: number | null | undefined;
  densityDuAc: number | null | undefined;
  acres: number | null | undefined;
  /** the district's minimum lot area the subdivision engine used; only for a lot plan */
  minLotSf: number | null | undefined;
  zoning: string;
  lots: boolean;
}
export interface UnitCap { max: number | null; detail: string }

export function unitCap(i: UnitCapInput): UnitCap {
  const acres = i.acres != null && i.acres > 0 ? i.acres : null;
  if (typeof i.entitlementMaxUnits === 'number' && i.entitlementMaxUnits > 0) return { max: i.entitlementMaxUnits, detail: 'the zoning\'s maximum' };
  if (i.densityDuAc && acres) return { max: Math.floor(i.densityDuAc * acres), detail: `${i.densityDuAc} units / acre × ${acres.toFixed(2)} acres` };
  if (i.lots && i.minLotSf && i.minLotSf > 0 && acres) {
    return {
      max: Math.floor((acres * 43560) / i.minLotSf),
      detail: `${acres.toFixed(2)} acres ÷ ${Math.round(i.minLotSf).toLocaleString()} sf minimum lot in ${i.zoning}, before streets and open space`,
    };
  }
  return { max: null, detail: i.lots ? `no density cap or minimum lot area loaded for ${i.zoning}` : `no density cap in ${i.zoning}` };
}
