import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FinancialsPanel } from './FinancialsPanel';
import { FINANCIALS_NO_SESSION, financialsPlan, readFlag, type Financials } from '../api/planFinancials';

// the engine's answer on the handoff's test plan (parcel 487850, podium, 123 units financed, 116 drawn), 11-30
const sample: Financials = {
  available: true, version: 'fin_v3', model: 'multifamily rental development', product: 'mf_podium', units: 123, months: 84,
  uses: { land: 19118400, building: 35262214, soft_costs: 3443569, city_fees: 467763, developer_fee: 1588250, financing_fee: 359745, interest_reserve: 3540639, operating_deficit: 277793, total_uses: 64058373, per_unit: 520800 },
  sources: { equity: 35474200, senior_debt_peak: 39647886, debt_share_of_cost: 0.619, all_in_rate: 0.0698 },
  revenue: { stabilized_noi: 2314385, exit_noi: 2721475, sale_value: 49481371, hold_years: 5, lease_up_months: 6, concessions: 552770, net_proceeds_and_income: 59852610 },
  returns: { profit: -13637462, margin_on_cost: -0.2129, irr_annual: -0.078, equity_multiple: 0.62 },
  scenarios: [{ case: 'Bear', exit_cap: 0.0675, sale_value: 40318154, profit: -22617414, irr_annual: -0.159, equity_multiple: 0.36, value_per_unit: 327790 }],
  yield_and_coverage: { stabilized_yield_on_cost: 0.0361, development_spread: -0.0189, value_to_cost: 0.77, target_value_to_cost: 1.35, debt_yield: 0.0584, dscr_interest_only: 0.84 },
  refinance: { month: 33, value: 40250181, loan: 29181381, rate: 0.0669, dscr: 1.03, cash_out: -11338937 },
  unit_program: { units: 123, units_engine: 116, binding: 'parking', n_comps: 8, by_type: [{ unit_type: 'studio', units: 12, share: 0.098, net_sf: 524, rent_month: 1602, share_cap: 0.216 }] },
  by_year: [{ year: 1, costs: 38160635, revenue: 0, equity_cash_flow: -24328129 }],
  budget: [{ line: 'Hard cost (GC contract, all in)', qty: 127172, qty_unit: 'GSF', rate: 277.28, amount: 35262214 }],
  flags: ['proxy:fin_mf.perm_spread', 'caveat:hard_cost_psf - High side: stick over podium', 'market_figure_used: exit_cap 0.055 (Matthews Q3 2026)', 'fees_not_modeled: trade_permits, impact_fees', 'land_is_assessed_value'],
};

describe('the Financials tab (platform financials, 11-30)', () => {
  it('keeps the financial model and version in the tooltip only', () => {
    const { container } = render(<FinancialsPanel state={{ status: 'done', data: { ...sample, version: 'fin_v4' } }}
      drawnUnits={116} options={{}} onOptions={() => {}} onRun={() => {}} />);
    expect(container.textContent).not.toMatch(/fin_v4|multifamily rental development/);
    expect(screen.getByText('Pro forma').title).toBe('multifamily rental development · fin_v4');
  });
  it('leads with yield on cost, shows uses and sources, returns, refinance, and both unit counts', () => {
    render(<FinancialsPanel state={{ status: 'done', data: sample }} drawnUnits={116} options={{ hold_years: 5 }} onOptions={() => {}} onRun={() => {}} />);
    expect(screen.getByTestId('financials-yoc').textContent).toBe('3.61%');
    expect(screen.getByTestId('financials-headline').textContent).toMatch(/Total cost \$64\.1M/);
    expect(screen.getByTestId('financials-headline').textContent).toMatch(/5-year IRR −7\.8%/);
    const units = screen.getByTestId('financials-units');
    expect(units.getAttribute('data-differ')).toBe('true');
    expect(units.textContent).toMatch(/Units financed: 123 · in the plan: 116/);
    expect(units.textContent).toMatch(/bound by parking/);
    expect(screen.getByTestId('financials-uses').textContent).toMatch(/Total\$64,058,373/);
    expect(screen.getByTestId('financials-refinance').textContent).toMatch(/Cash out \(negative: equity in\)−\$11,338,937/);
  });
  it('names a mix that differs from the drawing even when the count matches (Meharry, 35 units, 11-30)', () => {
    const meharry: Financials = { ...sample, units: 35, uses: { ...sample.uses, interest_paid_from_operations: 2311722 },
      unit_program: { units: 35, units_engine: 35, binding: 'legal unit cap', unit_mix: { studio: 4, '1br': 20, '2br': 10, '3br': 1 },
        by_type: [{ unit_type: 'studio', units: 4 }, { unit_type: '1br', units: 20 }, { unit_type: '2br', units: 10 }, { unit_type: '3br', units: 1 }] } };
    render(<FinancialsPanel state={{ status: 'done', data: meharry }} drawnUnits={35} drawnMix={{ studio: 4, '1br': 14, '2br': 12, '3br': 5 }} options={{}} onOptions={() => {}} onRun={() => {}} />);
    expect(screen.getByTestId('financials-units').getAttribute('data-differ')).toBe('false');
    expect(screen.getByTestId('financials-units').textContent).toMatch(/the same count as the plan/);
    expect(screen.getByTestId('financials-mix-differ').textContent).toMatch(/in the plan 4 studio · 14 1br · 12 2br · 5 3br; financed 4 studio · 20 1br · 10 2br · 1 3br/);
    expect(screen.getByTestId('financials-program').textContent).toMatch(/In the plan/);
    expect(screen.getByTestId('financials-uses').textContent).toMatch(/Interest paid from operations \(outside the total\)\$2,311,722/);
  });
  it('offers sign-in, not a dead end, when guest sessions are off (owner 2026-11-30: the feedback portal did not work)', () => {
    render(<FinancialsPanel state={{ status: 'done', data: { available: false, reason: FINANCIALS_NO_SESSION } }} drawnUnits={35} options={{}} onOptions={() => {}} onRun={() => {}} />);
    expect(screen.getByTestId('financials-signin').textContent).toMatch(/goes with your account/);
  });
  it('names every flag for what it is: chosen values, caveats, market figures, gaps', () => {
    render(<FinancialsPanel state={{ status: 'done', data: sample }} drawnUnits={123} options={{}} onOptions={() => {}} onRun={() => {}} />);
    const flags = screen.getByTestId('financials-flags');
    expect(flags.querySelector('[data-flag-kind="proxy"]')!.textContent).toMatch(/Chosen value \(proxy\): fin_mf\.perm_spread/);
    expect(flags.querySelector('[data-flag-kind="market"]')!.textContent).toMatch(/Market figure: exit_cap 0\.055/);
    expect(flags.querySelector('[data-flag-kind="gap"]')!.textContent).toMatch(/fees not modeled/);
    expect(screen.getByTestId('financials-units').getAttribute('data-differ')).toBe('false');
  });
  it('says why when there is no proforma, and lets the hold change', () => {
    const onOptions = vi.fn();
    render(<FinancialsPanel state={{ status: 'done', data: { available: false, reason: 'missing cost inputs: vertical_psf' } }} drawnUnits={20} options={{ hold_years: 5 }} onOptions={onOptions} onRun={() => {}} />);
    expect(screen.getByTestId('financials').textContent).toMatch(/No cost basis for this product here: missing vertical_psf/);
    fireEvent.change(screen.getByTestId('financials-hold'), { target: { value: '10' } });
    expect(onOptions).toHaveBeenCalledWith({ hold_years: 10 });
  });
});

describe('the plan as the engine reads it', () => {
  it('apartments carry metrics and the generator; for-sale homes carry the product and count', () => {
    expect(financialsPlan({ kind: 'mf', units: 116, gsf: 127172, stories: 5, stalls: 140, generatorVersion: 'mf_podium_v1' })).toEqual({ metrics: { units: 116, gsf: 127172, stories: 5, stalls: 140 }, generator_version: 'mf_podium_v1' });
    expect(financialsPlan({ kind: 'sf', units: 20, siteAcres: 4, streetFt: 900 })).toEqual({ product: 'sfd', n_homes: 20, metrics: { street_ft: 900 }, site_acres: 4 });
    expect(financialsPlan({ kind: 'th', units: 29, unitWidthFt: 22 })).toEqual({ product: 'th', metrics: { units: 29, unit_w_ft: 22 } });
    expect(financialsPlan({ kind: 'mf', units: 10, gsf: null })).toBeNull();
    expect(readFlag('caveat:x - y').kind).toBe('caveat');
  });
});
