import { describe, it, expect } from 'vitest';
import { vi } from 'vitest';
vi.mock('../lib/supabase', () => ({ supabase: null }));
import { compareTable, type ComparedScenario } from './SavedScenarioCompare';

const sc = (id: string, strategy: 'for-sale' | 'rental', results: Record<string, unknown>): ComparedScenario => ({ id, name: id, strategy, created_at: '2026-12-01T00:00:00Z', results });

describe('compareTable', () => {
  it('reads each saved scenario\'s own figures and measures the difference from the first', () => {
    const rows = compareTable([
      sc('sale', 'for-sale', { tdc: 100, revenue: 130, profit: 30, yield_on_cost_pct: 30, noi: null }),
      sc('rent', 'rental', { tdc: 110, revenue: 150, profit: 40, yield_on_cost_pct: 36.4, noi: 9 }),
    ]);
    const tdc = rows.find(r => r.key === 'tdc')!;
    expect(tdc.cells.map(c => c.text)).toEqual(['$100', '$110']);
    expect(tdc.cells[1].delta).toBe(10);
    const noi = rows.find(r => r.key === 'noi')!;
    expect(noi.cells.map(c => c.text)).toEqual(['Not saved', '$9']);
    expect(noi.cells[1].delta).toBeNull();
    // a measure no scenario saved is left out
    expect(rows.find(r => r.key === 'irr_annual_pct')).toBeUndefined();
  });
});
