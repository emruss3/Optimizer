import { describe, it, expect } from 'vitest';
import { runModel, irrAnnual, byYear, residualLand, sensitivity, type ModelValues } from './devModel';
import { buildBasis, caseValues, compRecommendations } from './inputs';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';

const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
const base = caseValues(basis, 'Base case');

describe('sourced inputs (45 Vantage Way)', () => {
  it('every input carries a source from the database, the plan, the engine or the comps', () => {
    for (const s of Object.values(basis.inputs)) {
      expect(s.source.ref, s.key).toBeTruthy();
      expect(s.source.text, s.key).toBeTruthy();
      expect(Number.isFinite(s.value), s.key).toBe(true);
    }
  });
  it('uses the selected fitted mix only when the pricing engine accepts its count', () => {
    const count=VANTAGE_FIN.unit_program!.units!;
    const common={fin:VANTAGE_FIN,src:VANTAGE_SOURCES,drawnUnits:count,gsf:300000};
    const fitted=buildBasis({...common,fittedMix:{'1br':count-30,'2br':30}});
    expect(fitted.program.units).toEqual({studio:0,'1br':count-30,'2br':30,'3br':0});
    expect(fitted.programNote).toMatch(/typical-floor test fit/);
    expect(buildBasis({...common,fittedMix:{'1br':count+10}}).program.units).toEqual(basis.program.units);
  });
  it('takes the figures the engine priced with', () => {
    expect(basis.program.units).toEqual({ studio: 3, '1br': 178, '2br': 100, '3br': 12 });
    expect(base.rent_1br).toBe(2115);
    expect(base.hard_cost_psf).toBe(175);
    expect(basis.inputs.hard_cost_psf.source.ref).toContain('mf_garden.hard_cost_psf');
    expect(basis.inputs.hard_cost_psf.source.proxy).toBe(true);
    expect(base.city_fees).toBe(999620);
    expect(base.land).toBe(19747033);
    expect(caseValues(basis, 'Base case', { askingPrice: 85167900 }).land).toBe(85167900);
    expect(basis.inputs.land.source.alternatives?.map(a => a.ref)).toContain('public.parcels.landval');
    // the engine used the market figures for occupancy and the exit cap; the underwriting values stay one click away
    expect(base.vacancy).toBeCloseTo(0.063, 6);
    expect(base.exit_cap).toBe(0.055);
    expect(basis.inputs.exit_cap.source.alternatives?.[0]?.value).toBe(0.05);
    expect(base.tax_rate_per_100).toBe(2.814);
    expect(basis.inputs.tax_rate_per_100.source.text).toContain("parcel's district");
    expect(base.payroll_per_unit).toBe(1845);
  });
  it('derives the downside and upside from the registry spreads, and a user override wins for its case only', () => {
    expect(caseValues(basis, 'Downside').exit_cap).toBeCloseTo(0.0675, 6);
    expect(caseValues(basis, 'Upside').exit_cap).toBeCloseTo(0.05, 6);
    const o = { Downside: { rent_1br: 2000 } };
    expect(caseValues(basis, 'Downside', o).rent_1br).toBe(2000);
    expect(caseValues(basis, 'Base case', o).rent_1br).toBe(2115);
  });
  it('recommends the median comp rent within the radius, by unit type', () => {
    const r = compRecommendations(VANTAGE_SOURCES.comps, 3);
    expect(r.find(x => x.unitType === '1br')).toMatchObject({ rent: 2061, n: 3 });
    expect(r.find(x => x.unitType === '3br')).toMatchObject({ rent: 5465, n: 1 });
    expect(compRecommendations(VANTAGE_SOURCES.comps, 3, new Set([6])).find(x => x.unitType === '1br')?.rent).toBe((2061 + 1871) / 2);
  });
});

describe('the development model', () => {
  const r = runModel(basis.program, base);
  it('builds the budget from its lines and passes its own checks', () => {
    expect(r.budget.hard).toBe(52_500_000);
    expect(r.budget.contingency).toBe(2_625_000);
    expect(r.budget.direct).toBeCloseTo(base.land * 1.0137 + 999620 + 52_500_000 * (1 + 0.05 + 0.09765607563553409 + 0.04504112021304139), 0);
    for (const c of r.checks) expect(c.ok, c.label).toBe(true);
  });
  it('runs the timeline: build, deliver, lease up, sell on the next 12 months of NOI', () => {
    expect(r.timeline).toEqual({ construction: 24, leaseUp: 15, delivery: 25, stabilization: 39, exit: 84 });
    expect(r.months[24]!.egi).toBe(0);
    expect(r.months[25]!.egi).toBeGreaterThan(0);
    expect(r.months[39]!.occupancy).toBeCloseTo(0.937, 6);
    expect(r.exit.gross).toBeCloseTo(r.exit.forwardNoi / 0.055, 0);
  });
  it('the loan pays off what it drew and the cash flow sums to profit', () => {
    expect(r.exit.payoff).toBeCloseTo(r.budget.direct * base.loan_ltc, 0);
    const cf = r.months.slice(0, r.timeline.exit + 1).map(x => x.cf);
    expect(cf.reduce((a, b) => a + b, 0)).toBeCloseTo(r.returns.profit, 0);
    expect(byYear(r).reduce((a, y) => a + y.cf, 0)).toBeCloseTo(r.returns.profit, 0);
  });
  it('stabilized NOI and yield on cost come from the untrended stabilized year', () => {
    const units = 293;
    const gpr = (3 * 1884 + 178 * 2115 + 100 * 3410 + 12 * 4927) * 12;
    expect(r.stabilized.gpr).toBe(gpr);
    expect(r.returns.yieldOnCost).toBeCloseTo(r.stabilized.noi / r.budget.total, 10);
    expect(r.stabilized.egi).toBeCloseTo(gpr * 0.937 * (1 - 0.025) + units * 0.937 * 3013, 0);
  });
  it('a richer case returns more, and the downside less', () => {
    const up = runModel(basis.program, caseValues(basis, 'Upside')), down = runModel(basis.program, caseValues(basis, 'Downside'));
    expect(up.returns.profit).toBeGreaterThan(r.returns.profit);
    expect(down.returns.profit).toBeLessThan(r.returns.profit);
  });
  it('splits the equity: LP + GP co-invest + promote = project distributions', () => {
    const w = r.waterfall;
    expect(w.lp.distributed + w.gpCo.distributed + w.promote).toBeCloseTo(r.returns.distributions, 0);
    expect(w.tier1 + w.tier2 + w.tier3).toBeCloseTo(r.returns.distributions, 0);
  });
});

describe('the waterfall tiers on a profitable deal', () => {
  it('pays pref and capital first, then the hurdle, then the residual split, with promote only after tier 1', () => {
    const v: ModelValues = { ...base, land: 5_000_000, exit_cap: 0.045 };
    const r = runModel(basis.program, v);
    expect(r.returns.profit).toBeGreaterThan(0);
    expect(r.waterfall.tier3).toBeGreaterThan(0);
    expect(r.waterfall.promote).toBeCloseTo(r.waterfall.tier2 * 0.2 + r.waterfall.tier3 * 0.3, 0);
    expect(r.waterfall.lp.irr).toBeLessThan(r.returns.irr);
  });
});

describe('helpers', () => {
  it('irr: 100 out, 110 back a year later is 10%', () => {
    const flows = [-100, ...Array(11).fill(0), 110];
    expect(irrAnnual(flows)).toBeCloseTo(0.1, 4);
    expect(irrAnnual([1, 2])).toBeNaN();
  });
  it('residual land meets the target value-to-cost, or says the plan cannot carry land', () => {
    const v: ModelValues = { ...base, exit_cap: 0.045, hard_cost_psf: 150 };
    const res = residualLand(basis.program, v);
    expect(res.supported).toBe(true);
    expect(runModel(basis.program, { ...v, land: res.land }).returns.valueToCost).toBeCloseTo(1.35, 3);
    // a plan that misses the target even on free land says so instead of a price
    const weak = residualLand(basis.program, { ...base, exit_cap: 0.09 });
    expect(weak.supported).toBe(false);
    expect(weak.vtcAtZero).toBeLessThan(1.35);
  });
  it('sensitivity: a lower exit cap or higher rents raise the IRR', () => {
    const g = sensitivity(basis.program, { ...base, land: 5_000_000 }, 'exit_cap', [-0.005, 0, 0.005], 'rent_all', [-0.05, 0, 0.05], x => x.returns.irr, { row: 'add', col: 'mul' });
    expect(g[0]![1]!).toBeGreaterThan(g[1]![1]!);
    expect(g[1]![2]!).toBeGreaterThan(g[1]![0]!);
  });
});

it('adding $3M of garage construction reduces the bid while a negotiated price stays fixed', () => {
  const garage = { hard_cost_psf: base.hard_cost_psf + 3000000 / basis.program.gsf };
  const automatic = caseValues(basis, 'Base case', { 'Base case': garage });
  expect(automatic.land).toBeLessThan(base.land - 3000000);
  const locked = caseValues(basis, 'Base case', { askingPrice: 25000000, 'Base case': { ...garage, land: base.land } });
  expect(locked.land).toBe(base.land);
  expect(runModel(basis.program, locked).returns.valueToCost).toBeLessThan(base.target_value_to_cost);
});

it('keeps the Vantage acquisition basis fixed while each case prices its own risk', () => {
  for (const [c, ratio] of [['Base case', 1.445], ['Downside', 1.177], ['Upside', 1.589]] as const) {
    const v = caseValues(basis, c, { purchasePrice: 15000000 });
    expect(v.land).toBe(15000000);
    expect(runModel(basis.program, v).returns.valueToCost).toBeCloseTo(ratio, 3);
  }
  expect(caseValues(basis, 'Downside', { 'Base case': { land: 15000000 } }).land).toBe(15000000);
  expect(caseValues(basis, 'Downside', { purchasePrice: 15000000, Downside: { land: 10000000 } }).land).toBe(10000000);
});
