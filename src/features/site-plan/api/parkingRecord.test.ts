import { describe, expect, it } from 'vitest';
import { garagePricing } from './parkingRecord';

const LEVELS = [{ label: 'P1', drawn: 157, sqFt: 74797 }, { label: 'B1', drawn: 196, sqFt: 74797 }];

describe('garagePricing (NUM-9: the pro forma prices what is drawn)', () => {
  it('no garage levels: nothing to say', () => {
    expect(garagePricing(null, [])).toBeNull();
    expect(garagePricing([], [])).toBeNull();
  });

  it('every level on a line (one inside the podium rate, one priced): no note', () => {
    const p = garagePricing(LEVELS, [
      { line: 'Structured parking, level P1, above grade (157 stalls): inside the building rate', amount: 0 },
      { line: 'Structured parking, level B1, below grade (196 stalls)', amount: 5_000_000 },
    ]);
    expect(p?.levels.map(l => l.priced)).toEqual(['inside building rate', 'line']);
    expect(p?.note).toBeNull();
  });

  it('lines on, no garage rate loaded: names the level at $0', () => {
    const p = garagePricing(LEVELS, [
      { line: 'Structured parking, level P1, above grade (157 stalls): inside the building rate', amount: 0 },
      { line: 'Structured parking, level B1, below grade (196 stalls): no rate loaded', amount: 0 },
    ]);
    expect(p?.levels.map(l => l.priced)).toEqual(['inside building rate', 'not priced']);
    expect(p?.note).toBe('The garage draws 353 stalls (P1 157, B1 196). Not priced: B1 (196 stalls, 74,797 sq ft), with no garage rate loaded, and the excavation below grade.');
  });

  it('lines off (no garage line at all): says the garage is only inside the podium rate, and the basement is not priced', () => {
    expect(garagePricing([LEVELS[0]!], [])?.note).toBe('The garage draws 157 stalls (P1 157). The pricing answer has no garage line: the garage is priced only as part of the podium building rate, not level by level.');
    expect(garagePricing(LEVELS, [{ line: 'Vertical construction', amount: 1 }])?.note).toBe('The garage draws 353 stalls (P1 157, B1 196). The pricing answer has no garage line: the garage is priced only as part of the podium building rate, not level by level, and the excavation below grade is not priced.');
  });

  // the live answer for 1023 21st Ave N since release proforma_garage_delux_2026-12-11 (recorded 2026-12-11)
  it('every level priced by the engine (DELUX rates), no unpriced flag: no note', () => {
    const budget = [
      { line: 'Structured parking, level P1, above grade (157 stalls)', amount: 7_152_837 },
      { line: 'Structured parking, level B1, below grade (196 stalls)', amount: 7_965_881 },
      { line: 'Garage inside the building rate, taken out (each garage level is priced by its area)', amount: -13_805_149 },
    ];
    const flags = ['structured_parking: 1 level(s) above grade (74797 SF, 157 stalls), 1 below (74797 SF, 196 stalls); the building rate carries the first 0'];
    const p = garagePricing(LEVELS, budget, flags);
    expect(p?.levels.map(l => l.priced)).toEqual(['line', 'line']);
    expect(p?.note).toBeNull();
  });

  it('the engine flags garage area it could not price: the note follows the flag, not a fixed level', () => {
    const budget = [
      { line: 'Structured parking, level P1, above grade (157 stalls)', amount: 7_152_837 },
      { line: 'Structured parking, level B1, below grade (196 stalls): no rate loaded', amount: 0 },
    ];
    const flags = ['structured_parking_unpriced: 74797 SF of garage beyond the building rate has no rate in mf_garage_cost'];
    expect(garagePricing(LEVELS, budget, flags)?.note).toBe('The garage draws 353 stalls (P1 157, B1 196). Not priced: B1 (196 stalls, 74,797 sq ft), with no garage rate loaded, and the excavation below grade.');
    // a flag with every level on a priced line still shows: the engine is the authority on what it priced
    expect(garagePricing(LEVELS, [
      { line: 'Structured parking, level P1, above grade (157 stalls)', amount: 1 },
      { line: 'Structured parking, level B1, below grade (196 stalls)', amount: 1 },
    ], flags)?.note).toBe('The garage draws 353 stalls (P1 157, B1 196). The pro forma reports 74,797 sq ft of garage with no garage rate loaded.');
  });
});
