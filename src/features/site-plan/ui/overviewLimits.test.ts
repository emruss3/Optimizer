import { describe, it, expect } from 'vitest';
import { unitCap } from './overviewLimits';

describe('the Overview unit cap', () => {
  it('gives an R6 subdivision a max lots from the minimum lot area (2400 W Heiman St, 13.18 acres)', () => {
    const c = unitCap({ entitlementMaxUnits: null, densityDuAc: null, acres: 13.18, minLotSf: 6000, zoning: 'R6', lots: true });
    expect(c.max).toBe(95);
    expect(c.detail).toBe('13.18 acres ÷ 6,000 sf minimum lot in R6, before streets and open space');
  });
  it('prefers the entitlement maximum, then density × acres', () => {
    expect(unitCap({ entitlementMaxUnits: 120, densityDuAc: 20, acres: 10, minLotSf: 6000, zoning: 'RM20', lots: false }).max).toBe(120);
    expect(unitCap({ entitlementMaxUnits: null, densityDuAc: 20, acres: 2.5, minLotSf: null, zoning: 'RM20', lots: false })).toEqual({ max: 50, detail: '20 units / acre × 2.50 acres' });
  });
  it('invents nothing: apartments without a density cap, or lots without a minimum lot area, have no max', () => {
    expect(unitCap({ entitlementMaxUnits: null, densityDuAc: null, acres: 3, minLotSf: 6000, zoning: 'MUG-A', lots: false })).toEqual({ max: null, detail: 'no density cap in MUG-A' });
    expect(unitCap({ entitlementMaxUnits: null, densityDuAc: null, acres: 3, minLotSf: null, zoning: 'R6', lots: true }).max).toBeNull();
  });
});
