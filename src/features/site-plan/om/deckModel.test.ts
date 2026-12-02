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
  refinance: {
    month: 36,
    value: 34_000_000,
    loan: 24_000_000,
    rate: 0.055,
    dscr: 1.4,
    cash_out: 2_000_000,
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
    { case: 'Base', exit_cap: 0.055, sale_value: 36_000_000, irr_annual: 0.18, equity_multiple: 1.9, value_per_unit: 300_000, profit: 8_000_000 },
    { case: 'Bear', exit_cap: 0.06, sale_value: 32_000_000, irr_annual: 0.14, equity_multiple: 1.5, value_per_unit: 266_667, profit: 4_000_000 },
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
  it('builds an institutional LP deck (Callington-class sequence)', () => {
    const model = buildOmDeckModel({ ...base, audience: 'lp' });
    expect(model.audienceLabel).toBe('LP Investor Deck');
    expect(model.fileStem).toContain('535-Main-St-lp-OM');
    const kinds = model.slides.map(s => s.kind);
    expect(kinds[0]).toBe('title');
    // Institutional depth — not a short chart pack
    expect(model.slides.length).toBeGreaterThanOrEqual(16);
    expect(kinds).toEqual(expect.arrayContaining([
      'overview', 'basis', 'site_context', 'program', 'operations', 'budget',
      'sources_uses', 'section_break', 'cashflow', 'returns', 'waterfall',
      'equity_ask', 'investment_terms', 'risks', 'module_gap', 'disclaimer',
    ]));
    expect(kinds).not.toContain('bank_coverage');
    expect(kinds).not.toContain('loan_request');
    expect(model.slides[0].bullets?.join(' ') + (model.slides[0].narrative ?? '')).toMatch(/equity|waterfall|LP/i);
    const overview = model.slides.find(s => s.kind === 'overview')!;
    expect(overview.narrative).toBeTruthy();
    expect(overview.rails?.length).toBeGreaterThan(0);
    expect(overview.steps?.length).toBe(4);
    expect(overview.tables?.[0].head).toContain('Per unit');
    const ask = model.slides.find(s => s.kind === 'equity_ask')!;
    expect(ask.callouts?.some(c => c.label === 'Equity ask')).toBe(true);
    const waterfall = model.slides.find(s => s.kind === 'waterfall')!;
    expect(waterfall.callouts?.some(c => c.label === 'GP promote')).toBe(true);
    const risks = model.slides.find(s => s.kind === 'risks')!;
    expect(risks.riskTable?.length).toBeGreaterThan(0);
    const terms = model.slides.find(s => s.kind === 'investment_terms')!;
    expect(terms.steps?.length).toBe(4);
    expect(model.slides.filter(s => s.kind === 'module_gap').length).toBeGreaterThanOrEqual(2);
  });

  it('builds a bank pack around loan request + coverage (no promote / returns)', () => {
    const model = buildOmDeckModel({ ...base, audience: 'bank' });
    const kinds = model.slides.map(s => s.kind);
    expect(kinds).toEqual(expect.arrayContaining([
      'loan_request', 'bank_coverage', 'construction_reserves', 'program', 'sources_uses', 'cashflow', 'risks',
    ]));
    expect(kinds).not.toContain('returns');
    expect(kinds).not.toContain('waterfall');
    expect(kinds).not.toContain('equity_ask');
    expect(model.slides[0].bullets?.[0]).toMatch(/Senior construction|loan package/i);
    expect(model.slides.find(s => s.kind === 'overview')!.title).toMatch(/Borrower|collateral/i);
    const bank = model.slides.find(s => s.kind === 'bank_coverage')!;
    expect(bank.callouts?.some(c => c.label === 'DSCR (IO)')).toBe(true);
  });

  it('builds a mezz deck around attachment / cushion / refi — not pref copy', () => {
    const model = buildOmDeckModel({ ...base, audience: 'mezz' });
    const kinds = model.slides.map(s => s.kind);
    expect(kinds).toContain('mezz_position');
    expect(kinds).toContain('refinance_path');
    expect(kinds).toContain('bank_coverage');
    expect(kinds).not.toContain('pref_position');
    expect(kinds).not.toContain('equity_ask');
    expect(kinds).not.toContain('waterfall');
    const mezz = model.slides.find(s => s.kind === 'mezz_position')!;
    expect(mezz.callouts?.some(c => c.label === 'Senior attach')).toBe(true);
    expect(mezz.callouts?.some(c => c.label === 'Equity cushion')).toBe(true);
    expect(model.gaps.some(g => /Mezz size/i.test(g))).toBe(true);
    expect((model.slides[0].bullets?.join(' ') ?? '') + (model.slides[0].narrative ?? '')).toMatch(/Junior capital|mezz|Mezzanine/i);
  });

  it('builds a pref deck around preference / NOI coverage — distinct from mezz', () => {
    const model = buildOmDeckModel({ ...base, audience: 'pref' });
    const kinds = model.slides.map(s => s.kind);
    expect(kinds).toContain('pref_position');
    expect(kinds).toContain('refinance_path');
    expect(kinds).toContain('program');
    expect(kinds).not.toContain('mezz_position');
    expect(kinds).not.toContain('bank_coverage');
    expect(kinds).not.toContain('loan_request');
    const pref = model.slides.find(s => s.kind === 'pref_position')!;
    expect(pref.callouts?.some(c => c.label === 'NOI / equity')).toBe(true);
    expect(pref.bullets?.join(' ')).toMatch(/Preferred coupon|liquidation preference/i);
    expect(model.gaps.some(g => /Pref coupon/i.test(g))).toBe(true);
  });

  it('builds a short IC memo with diligence + sensitivity (no marketed waterfall)', () => {
    const model = buildOmDeckModel({ ...base, audience: 'ic' });
    const kinds = model.slides.map(s => s.kind);
    expect(kinds).toContain('ic_memo');
    expect(kinds).toContain('sensitivity');
    expect(kinds).not.toContain('waterfall');
    expect(kinds).not.toContain('cashflow');
    expect(kinds).not.toContain('equity_ask');
    const ic = model.slides.find(s => s.kind === 'ic_memo')!;
    expect(ic.bullets?.join(' ')).toMatch(/Open diligence/);
    expect(ic.bullets?.join(' ')).toMatch(/Does not assert/);
    expect((model.slides[0].bullets?.join(' ') ?? '') + (model.slides[0].narrative ?? '')).toMatch(/IC decision|committee/i);
  });

  it('records a proforma gap when financials are missing', () => {
    const model = buildOmDeckModel({ ...base, audience: 'lp', financials: null });
    expect(model.gaps[0]).toMatch(/Proforma not priced/);
    const overview = model.slides.find(s => s.kind === 'overview')!;
    expect(overview.narrative).toMatch(/not priced/i);
    expect(overview.rails?.[1].rows.every(([, v]) => v === '—' || v)).toBeTruthy();
  });

  it('covers every audience enum with distinct title framing', () => {
    const titles = new Set<string>();
    const firstKinds = new Map<string, string>();
    for (const audience of OM_AUDIENCES) {
      const model = buildOmDeckModel({ ...base, audience });
      expect(model.slides.length).toBeGreaterThan(3);
      expect(model.slides.at(-1)?.kind).toBe('disclaimer');
      titles.add(model.slides[0].bullets?.[0] ?? '');
      firstKinds.set(audience, model.slides[1]?.kind ?? '');
    }
    expect(titles.size).toBe(OM_AUDIENCES.length);
    expect(firstKinds.get('lp')).toBe('overview');
    expect(firstKinds.get('bank')).toBe('loan_request');
    expect(firstKinds.get('mezz')).toBe('mezz_position');
    expect(firstKinds.get('pref')).toBe('pref_position');
    expect(firstKinds.get('ic')).toBe('ic_memo');
  });
});
