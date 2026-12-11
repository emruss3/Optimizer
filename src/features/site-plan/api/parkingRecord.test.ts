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

  it('lines off (no garage line at all): says what the podium rate is taken to include and what is not priced', () => {
    expect(garagePricing([LEVELS[0]!], [])?.note).toBe('The garage draws 157 stalls (P1 157). The pro forma has no garage cost line yet: the podium building rate is taken to include P1.');
    expect(garagePricing(LEVELS, [{ line: 'Vertical construction', amount: 1 }])?.note).toContain('B1 (196 stalls, 74,797 sq ft) and the excavation below grade are not priced');
  });
});
