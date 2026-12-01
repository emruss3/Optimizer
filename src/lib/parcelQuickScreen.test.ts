import { describe, expect, it } from 'vitest';
import { assumedProgram, hardRate, parcelArea, quickScreen, readNumber, withHardRate } from './parcelQuickScreen';
import { DEFAULT_LINE_ITEMS } from './defaultLineItems';
import { computeBreakdown } from './computeCosts';

// 45 VANTAGE WAY (08104022100, MUG): 10.90 deeded acres and no square feet on the record (the audit's "0 sq ft")
const VANTAGE = { deeded_acres: 10.9, sqft: 0 };
const COSTS = { land_cost_per_acre: 500000, loan_to_cost: 75, interest_rate: 7.5, sale_price_per_unit: 350000, rent_per_unit_per_month: 1800, vacancy_rate: 5, operating_expense_ratio: 35, cap_rate: 5.5, development_months: 18 };

describe('the parcel quick screen: one calculation', () => {
  it('takes the area from the acres when the record has no square feet, and says so; unknown is not zero', () => {
    expect(parcelArea(VANTAGE)).toEqual({ acres: 10.9, sqft: 10.9 * 43560, source: 'acres' });
    expect(parcelArea({ sqft: 87120 })).toEqual({ acres: 2, sqft: 87120, source: 'record' });
    expect(parcelArea({})).toEqual({ acres: null, sqft: null, source: null });
  });

  it('reconciles the summary total, the editor total and the export to the same dollar', () => {
    const area = parcelArea(VANTAGE), program = assumedProgram(area);
    const items = withHardRate(DEFAULT_LINE_ITEMS, 180);
    const r = quickScreen({ area, program, lineItems: items, costs: COSTS, strategy: 'for-sale' });
    // the editor shows land + its line items; the summary's total is computeUnderwriting's; they are one number
    const editorCosts = computeBreakdown(items, program).tdc;
    expect(r.costsExLand).toBe(editorCosts);
    expect(r.tdc).toBe(r.land + editorCosts);
    expect(r.outputs.total_cost).toBeCloseTo(r.tdc, 6);
    expect(r.land).toBe(10.9 * 500000);
    expect(program.units).toBe(272);
  });

  it('gives identical results for unchanged inputs and moves only with a changed input', () => {
    const area = parcelArea(VANTAGE), program = assumedProgram(area);
    const a = quickScreen({ area, program, lineItems: DEFAULT_LINE_ITEMS, costs: COSTS, strategy: 'rental' });
    const b = quickScreen({ area, program, lineItems: DEFAULT_LINE_ITEMS.map(x => ({ ...x })), costs: { ...COSTS }, strategy: 'rental' });
    expect(b.tdc).toBe(a.tdc);
    expect(b.outputs).toEqual(a.outputs);
    const c = quickScreen({ area, program, lineItems: withHardRate(DEFAULT_LINE_ITEMS, 300), costs: COSTS, strategy: 'rental' });
    expect(c.tdc).toBeGreaterThan(a.tdc);
    // the rent field feeds the rental value (it fed nothing before)
    const d = quickScreen({ area, program, lineItems: DEFAULT_LINE_ITEMS, costs: { ...COSTS, rent_per_unit_per_month: 2400 }, strategy: 'rental' });
    expect(d.revenue).toBeGreaterThan(a.revenue);
    expect(hardRate(withHardRate(DEFAULT_LINE_ITEMS, 300))).toBe(300);
  });

  it('prices nothing without an area, and tells an empty field from a zero', () => {
    const area = parcelArea({}), r = quickScreen({ area, program: assumedProgram(area), lineItems: DEFAULT_LINE_ITEMS, costs: COSTS, strategy: 'for-sale' });
    expect(r.priced).toBe(false);
    expect(readNumber('')).toBeNull();
    expect(readNumber('abc')).toBeNull();
    expect(readNumber('0')).toBe(0);
    expect(readNumber('12.5')).toBe(12.5);
  });
});
