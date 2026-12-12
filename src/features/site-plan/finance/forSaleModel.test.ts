import { describe, it, expect } from 'vitest';
import { forSaleLand, runForSale, schedule, forSaleByYear, type ForSaleValues } from './forSaleModel';

// 2700 W Heiman St (R6, 148 lots): the engine's for-sale proforma and cost.assumption fin_res, 2026-12-01
export const HEIMAN: ForSaleValues = {
  target_margin_on_cost: 0.10, homes: 148, home_sf: 2196, price_per_home: 93602304 / 148, land: 879900, closing_pct: 0.0037, sitework: 5786413, city_fees: 1055044,
  vertical_psf: 175.93, gc_fee_per_home: 30000, gc_fee_rate: 0.175, gc_sitework_share: 0, soft_pct: 0.0977, site_months: 12, build_months: 7, starts_per_month: 4, sales_per_month: 4,
  sale_lag_months: 1, selling_cost_pct: 0.06, price_growth: 0, cost_growth: 0, loan_ltc: 0.7, sofr: 0.0398, loan_spread: 0.035, loan_fee_pct: 0.01,
  gp_coinvest_pct: 0.1, pref_rate: 0.08, tier2_hurdle_irr: 0.15, tier2_lp_share: 0.8, tier3_lp_share: 0.7,
};

describe('for-sale development on a rolling cadence', () => {
  it('starts at the starts pace after the site work and closes at the sales pace after the build', () => {
    const s = schedule(HEIMAN);
    expect(s.start[0]).toBe(13); expect(s.start[3]).toBe(13); expect(s.start[4]).toBe(14);
    expect(s.close[0]).toBe(13 + 7 - 1 + 1);
    // no month closes more than the sales pace
    const perMonth = new Map<number, number>(); for (const c of s.close) perMonth.set(c, (perMonth.get(c) ?? 0) + 1);
    expect(Math.max(...perMonth.values())).toBeLessThanOrEqual(4);
    // a slower market leaves finished homes waiting: closings stretch past the last finish
    const slow = schedule({ ...HEIMAN, sales_per_month: 2 });
    expect(Math.max(...slow.close)).toBeGreaterThan(Math.max(...s.close) + 30);
  });

  it('recycles sales into the next homes: every dollar of equity goes in before any comes out, so equity peaks once', () => {
    const r = runForSale(HEIMAN);
    const lastIn = Math.max(...r.months.filter(m => m.contribution > 0.5).map(m => m.m));
    const firstOut = Math.min(...r.months.filter(m => m.distribution > 0.5).map(m => m.m));
    expect(lastIn).toBeLessThan(firstOut);
    expect(r.capital.peakEquity).toBeCloseTo(r.capital.equityIn, 0);
    // equity outstanding rises to its peak and then only falls
    const eq = r.months.map(m => m.equityOut);
    const k = eq.indexOf(Math.max(...eq));
    for (let i = 1; i <= k; i++) expect(eq[i]!).toBeGreaterThanOrEqual(eq[i - 1]! - 0.5);
    for (let i = k + 1; i < eq.length; i++) expect(eq[i]!).toBeLessThanOrEqual(eq[i - 1]! + 0.5);
  });

  it('repays the loan from closings, keeps cash identities, and reports the peaks', () => {
    const r = runForSale(HEIMAN);
    expect(r.months[r.months.length - 1]!.balance).toBeLessThan(1);
    expect(r.months.reduce((s, m) => s + m.draw, 0)).toBeCloseTo(r.months.reduce((s, m) => s + m.repay, 0), 0);
    // equity profit = sales less all cost, interest and the fee
    expect(r.returns.profit).toBeCloseTo(r.totals.profit, 0);
    expect(r.months[r.months.length - 1]!.held).toBeLessThan(1);
    expect(r.capital.peakDebt).toBeGreaterThan(0);
    expect(r.capital.peakDebtMonth).toBeGreaterThan(r.timeline.siteReady);
    // a rolling program borrows far less at peak than the whole budget times loan-to-cost
    expect(r.capital.peakDebt).toBeLessThan(0.7 * (r.totals.totalCost - r.totals.interest - r.totals.loanFee) * 0.6);
    const ys = forSaleByYear(r);
    expect(ys.reduce((s, y) => s + y.cf, 0)).toBeCloseTo(r.returns.profit, 0);
    expect(ys.reduce((s, y) => s + y.closings, 0)).toBe(148);
  });

  it('a faster cadence needs less peak equity than building everything at once', () => {
    const rolling = runForSale(HEIMAN);
    const allAtOnce = runForSale({ ...HEIMAN, starts_per_month: 148, sales_per_month: 148 });
    expect(rolling.capital.peakEquity).toBeLessThan(allAtOnce.capital.peakEquity);
  });
});

describe('supported land on the six-home Delk design', () => {
  const delk = { ...HEIMAN, homes: 6, home_sf: 2110, price_per_home: 605570, sitework: 234584, city_fees: 46793, soft_pct: 0.09766 };
  it('finds the maximum whole-dollar bid and reports an unreachable hurdle', () => {
    expect(forSaleLand(delk)).toBe(56917);
    expect(runForSale({ ...delk, land: 56917 }).totals.marginOnCost).toBeGreaterThanOrEqual(0.10);
    expect(runForSale({ ...delk, land: 56918 }).totals.marginOnCost).toBeLessThan(0.10);
    expect(forSaleLand({ ...delk, target_margin_on_cost: 0.15 })).toBeNull();
    expect(forSaleLand({ ...delk, sales_per_month: 1 })).toBeLessThan(56917);
  });
});

it('applies the single-house GC percentage to its direct construction scope once', () => {
  const v = { ...HEIMAN, homes: 1, home_sf: 2110, vertical_psf: 175.93, sitework: 25000 };
  const hard = 2110 * 175.93;
  for (const rate of [0.15, 0.175, 0.20]) {
    expect(runForSale({ ...v, gc_fee_rate: rate }).totals.vertical).toBeCloseTo(hard * (1 + rate), 4);
    expect(runForSale({ ...v, gc_fee_rate: rate, gc_sitework_share: 1, land: 75000 }).totals.vertical)
      .toBeCloseTo(hard + (hard + 25000) * rate, 4);
  }
});

it('allows borrowing through the entered extension, charges the fee once and stops at the new maturity', () => {
  const facility = { cap: 30000000, advance: .7, interestReserve: 0, maturityMonth: 12, extensionMonths: 2, extensionFee: 3000, basis: 'modeled' as const, reference: '' };
  const r = runForSale({ ...HEIMAN, facility });
  expect(r.facility?.dueMonth).toBe(14);
  expect(r.months[13]!.facilityExtensionFee).toBe(3000);
  expect(r.months.reduce((sum, m) => sum + m.facilityExtensionFee, 0)).toBe(3000);
  expect(r.months[14]!.draw).toBeGreaterThan(0);
  expect(r.months[15]!.spend).toBeGreaterThan(0);
  expect(r.months.slice(15).every(m => m.draw === 0)).toBe(true);
  expect(runForSale(HEIMAN).months[15]!.draw).toBeGreaterThan(0);
});

it('does not open an unused line for construction starting after maturity', () => {
  const r = runForSale({ ...HEIMAN, land: 0, city_fees: 0, sitework: 0,
    facility: { cap: 30000000, advance: .7, interestReserve: 0, maturityMonth: 12, extensionMonths: 0, extensionFee: 0, basis: 'modeled', reference: '' },
  });
  expect(r.facility?.debtBeyondTerm).toBe(false);
  expect(r.months.every(m => m.draw === 0 && m.interest === 0)).toBe(true);
  expect(r.months[13]!.contribution).toBeGreaterThan(0);
});

it('matches the draw count, totals and payoffs for overlapping phases with a capped facility', () => {
  const v: ForSaleValues = { ...HEIMAN, homes: 5, site_months: 0, sitework: 100000, city_fees: 15000,
    land: 50000, cost_growth: .02,
    phases: [
      { label: 'First release', homes: 2, heatedSf: 1850, price: 560000, verticalPsf: 170, startMonth: 1, buildMonths: 4, closingLag: 1, startsPerMonth: 1.5, closesPerMonth: 1.5, releasePerHome: 110000 },
      { label: 'Second release', homes: 3, heatedSf: 2300, price: 720000, verticalPsf: 180, startMonth: 3, buildMonths: 6, closingLag: 2, startsPerMonth: 1.5, closesPerMonth: 1 },
    ],
    facility: { cap: 460000, advance: .72, interestReserve: 17000, maturityMonth: 3, extensionMonths: 2, extensionFee: 3000, basis: 'modeled', reference: '' },
  };
  const r = runForSale(v);
  expect(r.phaseSchedule?.map(p => p.lastClosing)).toEqual([5, 12]);
  expect(r.totals.revenue).toBe(2 * 560000 + 3 * 720000);
  expect(r.months.every((m, idx) => (r.months[idx - 1]?.balance ?? 0) + m.draw <= 460000.01)).toBe(true);
  expect(r.facility?.debtBeyondTerm).toBe(true);
  expect(r.months[4]?.facilityExtensionFee).toBe(3000);
  expect(r.months[5]?.repay).toBe(220000);
  expect(r.months.slice(6).every(m => m.draw === 0)).toBe(true);
  expect(r.months[r.months.length - 1]?.reserveBalance).toBe(0);
  expect(r.months[r.months.length - 1]?.balance).toBe(0);
  expect(r.returns.profit).toBeCloseTo(r.totals.profit, 5);
  expect(forSaleLand({ ...v, homes: 4 })).toBeNull();
});
