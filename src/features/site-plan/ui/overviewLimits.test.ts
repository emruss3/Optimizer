import { describe, it, expect } from 'vitest';
import { unitCap, rezoneUnitCap } from './overviewLimits';

const R6 = { district: 'R6', acres: 42.35, subtype: 'Two Family', has_standards: true, lots: { max: 307, min_lot_sf: 6000, engine_arithmetic: 230, homes_per_lot: 2 } };
const RM20 = { district: 'RM20', acres: 4.44, has_standards: true, lots: { max: 51, min_lot_sf: 3750, homes_per_lot: 1 }, attached: { max: 129, lot_sf_per_home: 1500 }, multifamily: { max: 88, density_du_ac: 20 } };
const MUL = { district: 'MUL', acres: 1.39, has_standards: true, attached: { max: 40, lot_sf_per_home: 1500 }, mixed_far: 1 };

describe('the Overview unit cap, for every zoning type (owner, 12-01)', () => {
  it('lots in a two-family district: the lot cap, after streets, and the homes it allows (2700 W Heiman St, R6)', () => {
    const c = unitCap({ kind: 'lots', entitlementMaxUnits: null, densityDuAc: null, acres: 42.35, caps: R6, zoning: 'R6' });
    expect(c.max).toBe(307);
    expect(c.detail).toBe('42.35 acres ÷ 6,000 sf minimum lot in R6, before streets and open space · about 230 after streets · two-family district: up to 614 homes');
  });
  it('falls back to the engine\'s minimum lot when the caps did not load', () => {
    expect(unitCap({ kind: 'lots', entitlementMaxUnits: null, densityDuAc: null, acres: 13.18, minLotSf: 6000, zoning: 'R6' }).max).toBe(95);
  });
  it('townhomes take the lower of lot area per home and density; apartments take density', () => {
    expect(unitCap({ kind: 'townhomes', entitlementMaxUnits: null, densityDuAc: null, acres: 4.44, caps: RM20, zoning: 'RM20' }))
      .toEqual({ max: 88, detail: '20 homes / acre in RM20 (the lower of lot area per home and density)' });
    expect(unitCap({ kind: 'apartments', entitlementMaxUnits: null, densityDuAc: null, acres: 4.44, caps: RM20, zoning: 'RM20' }).max).toBe(88);
  });
  it('apartments with no density cap (MUL) use the most homes the max buildout fits; townhomes use lot area per home', () => {
    expect(unitCap({ kind: 'apartments', entitlementMaxUnits: null, densityDuAc: null, acres: 1.39, caps: MUL, unitsAtMax: 62, zoning: 'MUL' }))
      .toEqual({ max: 62, detail: 'no density cap in MUL; the most homes the max buildout fits with surface parking (floor area, height and parking)' });
    expect(unitCap({ kind: 'townhomes', entitlementMaxUnits: null, densityDuAc: null, acres: 1.39, caps: MUL, zoning: 'MUL' }).max).toBe(40);
  });
  it('a structure-parked plan reads the structured ceiling for homes, as it does for floor area (808 Garfield St, MUG-A: 202 drawn, not 126 max)', () => {
    const cap = unitCap({ kind: 'apartments', entitlementMaxUnits: null, densityDuAc: null, acres: 3.17, caps: MUL, unitsAtMax: 126, zoning: 'MUG-A',
      structured: { ceilingGsf: 413394, planGsf: 211983, planUnits: 202 } });
    expect(cap.max).toBe(393);
    expect(cap.detail).toBe('no density cap in MUG-A; the structured-parking ceiling (413,394 GSF) ÷ 1,049 GSF per home in this plan');
    // the share of the home cap equals the share of the floor-area cap
    expect(202 / cap.max!).toBeCloseTo(211983 / 413394, 2);
    // a density cap is an ordinance limit and still wins
    expect(unitCap({ kind: 'apartments', entitlementMaxUnits: null, densityDuAc: 40, acres: 3.17, zoning: 'RM40', unitsAtMax: 126, structured: { ceilingGsf: 413394, planGsf: 211983, planUnits: 202 } }).max).toBe(126);
  });
  it('an SP says the approved plan sets it; the engine maximum wins when it has one', () => {
    expect(unitCap({ kind: 'apartments', entitlementMaxUnits: null, densityDuAc: null, acres: 2, caps: { is_sp: true }, zoning: 'SP' }).max).toBeNull();
    expect(unitCap({ kind: 'lots', entitlementMaxUnits: 120, densityDuAc: null, acres: 10, caps: R6, zoning: 'R6' }).max).toBe(120);
  });
});

describe('caps under a rezoning (owner, 12-02: draw and price under the rezoned district)', () => {
  it('a district with a density cap: its units per acre on the lot', () => {
    expect(rezoneUnitCap({ district: 'RM40', mf_max: 526, density_du_ac: 40 }, 573000, 341251, 374))
      .toEqual({ max: 526, detail: 'rezoning scenario: 40 units / acre in RM40' });
  });
  it('a district with no density cap: its floor-area ceiling over the plan floor area per home', () => {
    const cap = rezoneUnitCap({ district: 'MUL', mixed_far: 1 }, 225640, 227624, 252);
    expect(cap.max).toBe(Math.floor(225640 / (227624 / 252)));
    expect(cap.detail).toContain('no density cap in MUL');
  });
});
