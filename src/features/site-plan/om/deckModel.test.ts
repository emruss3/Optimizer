import { describe, expect, it } from 'vitest';
import type { FinancialsResult } from '../api/planFinancials';
import { buildOmDeckModel } from './deckModel';
import { OM_AUDIENCES } from './audiences';

const FIN: FinancialsResult = {
  available: true,
  version: 'fin_v3',
  model: 'mf_rental',
  product: 'mf',
  units: 120,
  uses: {
    land: 10_000_000,
    building: 20_000_000,
    soft_costs: 3_000_000,
    total_uses: 40_000_000,
    per_unit: 333_333,
    interest_reserve: 1_200_000,
  },
  sources: {
    equity: 14_000_000,
    senior_debt_peak: 26_000_000,
    debt_share_of_cost: 0.65,
    all_in_rate: 0.072,
  },
  revenue: {
    stabilized_noi: 2_400_000,
    exit_noi: 2_600_000,
    sale_value: 36_000_000,
    hold_years: 5,
    lease_up_months: 18,
    net_proceeds_and_income: 8_000_000,
  },
  returns: { profit: 8_000_000, irr_annual: 0.18, equity_multiple: 1.9 },
  yield_and_coverage: {
    stabilized_yield_on_cost: 0.06,
    debt_yield: 0.092,
    dscr_interest_only: 1.35,
    value_to_cost: 1.15,
  },
  waterfall: {
    lp: { equity: 12_000_000, profit: 6_000_000, irr_annual: 0.16, equity_multiple: 1.7 },
    gp_promote: 1_500_000,
  },
  by_year: [
    { year: 0, costs: 20_000_000, revenue: 0, equity_cash_flow: -8_000_000 },
    { year: 1, costs: 15_000_000, revenue: 500_000, equity_cash_flow: -4_000_000 },
    { year: 5, costs: 0, revenue: 2_600_000, equity_cash_flow: 10_000_000 },
  ],
  scenarios: [
    { case: 'Base', exit_cap: 0.055, sale_value: 36_000_000, irr_annual: 0.18, equity_multiple: 1.9, value_per_unit: 300_000 },
    { case: 'Bear', exit_cap: 0.06, sale_value: 32_000_000, irr_annual: 0.14, equity_multiple: 1.5, value_per_unit: 266_667 },
  ],
  unit_program: {
    units: 120,
    n_comps: 8,
    by_type: [
      { unit_type: '1 bed', units: 48, share: 0.4, net_sf: 700, rent_month: 1450 },
      { unit_type: '2 bed', units: 72, share: 0.6, net_sf: 950, rent_month: 1750 },
    ],
  },
  flags: ['caveat: land is assessed value', 'proxy: rent growth 2%'],
};

const base = {
  address: '535 Main St',
  schemeName: 'Scheme A',
  revision: 'abc123',
  zoning: 'MUL',
  acres: 2.4,
  marketLabel: 'Nashville, TN',
  financials: FIN,
  openDiligence: ['Parking aisle check open', 'SP ordinance not loaded'],
};

describe('buildOmDeckModel', () => {
  it('builds an LP deck with overview, program, S&U, cash flow, returns, risks, disclaimer', () => {
    const model = buildOmDeckModel({ ...base, audience: 'lp' });
    expect(model.audienceLabel).toBe('LP Investor Deck');
    expect(model.fileStem).toContain('535-Main-St-lp-OM');
    const kinds = model.slides.map(s => s.kind);
    expect(kinds[0]).toBe('title');
    expect(kinds).toContain('overview');
    expect(kinds).toContain('program');
    expect(kinds).toContain('sources_uses');
    expect(kinds).toContain('cashflow');
    expect(kinds).toContain('returns');
    expect(kinds).toContain('risks');
    expect(kinds.at(-1)).toBe('disclaimer');
    const returns = model.slides.find(s => s.kind === 'returns')!;
    expect(returns.callouts?.some(c => c.label === 'LP IRR' && c.value.includes('%'))).toBe(true);
  });

  it('puts bank coverage ahead of returns narrative for bank audience', () => {
    const model = buildOmDeckModel({ ...base, audience: 'bank' });
    const kinds = model.slides.map(s => s.kind);
    expect(kinds).toContain('bank_coverage');
    expect(kinds).not.toContain('returns');
    const bank = model.slides.find(s => s.kind === 'bank_coverage')!;
    expect(bank.callouts?.some(c => c.label === 'DSCR (IO)')).toBe(true);
  });

  it('builds a short IC memo with diligence bullets', () => {
    const model = buildOmDeckModel({ ...base, audience: 'ic' });
    const ic = model.slides.find(s => s.kind === 'ic_memo')!;
    expect(ic.bullets?.join(' ')).toMatch(/Open diligence/);
    expect(ic.bullets?.join(' ')).toMatch(/Does not assert/);
  });

  it('marks mezz and pref decks as thin stack gaps', () => {
    for (const audience of ['mezz', 'pref'] as const) {
      const model = buildOmDeckModel({ ...base, audience });
      expect(model.gaps.some(g => /thin until capital-stack/i.test(g))).toBe(true);
      expect(model.slides.some(s => s.kind === 'mezz_pref_note')).toBe(true);
    }
  });

  it('records a proforma gap when financials are missing', () => {
    const model = buildOmDeckModel({ ...base, audience: 'lp', financials: null });
    expect(model.gaps[0]).toMatch(/Proforma not priced/);
    const overview = model.slides.find(s => s.kind === 'overview')!;
    expect(overview.callouts?.every(c => c.value === '—' || c.label)).toBeTruthy();
  });

  it('covers every audience enum', () => {
    for (const audience of OM_AUDIENCES) {
      const model = buildOmDeckModel({ ...base, audience });
      expect(model.slides.length).toBeGreaterThan(3);
      expect(model.slides.at(-1)?.kind).toBe('disclaimer');
    }
  });
});
