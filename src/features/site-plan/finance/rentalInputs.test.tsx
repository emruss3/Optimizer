import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { FinancialsV5, type Overrides } from './FinancialsV5';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { buildBasis, rentalInputIssue } from './inputs';
import { residualLand, runModel, type ModelKey } from './devModel';
import { publishRental, selectedRentalScenario } from './publishScenario';
import { selectedRentalHeadline } from './detailedResult';
import { buildWorkbook } from './excelExport';
import { exportRentalWorkbook } from './exportWorkbook';

vi.mock('../../../lib/supabase', () => ({ supabase: null }));

const plan = { fin: VANTAGE_FIN, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 };
const basis = buildBasis({ ...plan, src: VANTAGE_SOURCES });
const report = { fin: VANTAGE_FIN, address: '45 Vantage', zoning: 'MUG', planLine: null, current: 'Base case' as const };
const open = () => render(<FinancialsV5 {...plan} ogcFid={659493} address={report.address} initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);

describe('Rental assumptions', () => {
  it.each<[ModelKey, number, RegExp]>([
    ['exit_cap', 0, /exit cap/],
    ['exit_cap', -.05, /exit cap/],
    ['absorption_units_per_month', 0, /lease-up rate/],
    ['absorption_units_per_month', -1, /lease-up rate/],
    ['gp_coinvest_pct', 1.25, /GP co-invest/],
    ['gp_coinvest_pct', -.01, /GP co-invest/],
    ['tier2_lp_share', 0, /Tier 2/],
    ['tier2_lp_share', 1.01, /Tier 2/],
    ['tier3_lp_share', -.01, /Tier 3/],
    ['tier3_lp_share', 1.01, /Tier 3/],
    ['tax_rate_per_100', -1, /property tax/],
    ['assessment_ratio', -.4, /assessment ratio/],
    ['tax_appraisal_share_of_cost', -.75, /tax appraisal/],
    ['hard_cost_psf', -175, /building cost/],
    ['hard_cost_psf', NaN, /building cost/],
    ['exit_cap', Infinity, /exit cap/],
  ])('rejects %s = %s even on an unselected comparison', async (key, value, reason) => {
    const overrides = { Upside: { [key]: value } };
    const selected = selectedRentalScenario(basis, 'Base case', overrides);
    const { cases } = selected;
    expect(rentalInputIssue(cases)).toMatch(/^Upside/);
    expect(runModel(basis.program, cases.Upside).checks.some(c => !c.ok && reason.test(c.detail))).toBe(true);
    expect(residualLand(basis.program, cases.Upside).supported).toBe(false);
    expect(() => publishRental(VANTAGE_FIN, 'Base case', selected)).toThrow(reason);
    expect(() => selectedRentalHeadline(selected, 'Base case')).toThrow(reason);
    await expect(buildWorkbook({ ...report, basis, cases })).rejects.toThrow(reason);
    await expect(exportRentalWorkbook({ ...report, planBasis: basis, overrides })).rejects.toThrow(reason);
  });

  it.each([0, 1])('preserves allowed zeros and full partner shares (%s)', share => {
    const selected = selectedRentalScenario(basis, 'Base case', {
      purchasePrice: 1e6,
      'Base case': { tax_rate_per_100: 0, assessment_ratio: 0, tax_appraisal_share_of_cost: 1.2,
        gp_coinvest_pct: share, tier2_lp_share: 1, tier3_lp_share: share, hard_cost_psf: 0 },
    });
    expect(rentalInputIssue(selected.cases)).toBeNull();
    expect(selected.model.budget.hard).toBe(0);
    expect(() => publishRental(VANTAGE_FIN, 'Base case', selected)).not.toThrow();
  });

  it('keeps a credit inside a positive building allowance', () => {
    const selected = selectedRentalScenario(basis, 'Base case', {
      purchasePrice: 1e6, 'Base case': { hard_cost_psf: 175 },
      budgetLinesByCase: { 'Base case': { 'hard:Building:Credit': { amount: -300000, share: 0 } } },
    });
    expect(rentalInputIssue(selected.cases)).toBeNull();
    expect(selected.model.budget.hard).toBe(300000 * 175 - 300000);
  });

  it('removes the returns, save and export actions until a zero exit cap is corrected', () => {
    open();
    fireEvent.click(screen.getByTestId('fin5-tab-financing-carry'));
    const field = screen.getByTestId('fin5-input-exit_cap');
    fireEvent.change(field, { target: { value: '0' } });
    fireEvent.blur(field);
    expect(screen.getByRole('alert').textContent).toMatch(/Base case.*exit cap/);
    for (const id of ['fin5-kpis', 'fin5-save', 'fin5-export']) expect(screen.queryByTestId(id)).toBeNull();
    fireEvent.click(screen.getByTestId('fin5-reset-exit_cap'));
    expect(screen.getByTestId('fin5-kpis')).toBeTruthy();
  });

  it('keeps near-boundary percentages distinct so typing the exact limit repairs the case', () => {
    open();
    fireEvent.click(screen.getByTestId('fin5-tab-gp-lp-waterfall'));
    const edit = (key: string, value: string) => {
      const field = screen.getByTestId('fin5-input-' + key);
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
    };
    for (const [wrong, fixed] of [['100.00001', '100'], ['-0.00001', '0']] as const) {
      edit('gp_coinvest_pct', wrong);
      expect(screen.getByTestId('fin5-input-gp_coinvest_pct')).toHaveValue(wrong);
      expect(screen.getByTestId('fin5-funding-issue')).toHaveTextContent('GP co-invest');
      edit('gp_coinvest_pct', fixed);
      expect(screen.getByTestId('fin5-kpis')).toBeTruthy();
      expect(screen.getByTestId('fin5-input-gp_coinvest_pct')).toHaveValue(fixed);
    }
    edit('tier2_lp_share', '0.00001');
    expect(screen.getByTestId('fin5-input-tier2_lp_share')).toHaveValue('0.00001');
    expect(screen.getByText(/1% minimum investor share applied/)).toBeTruthy();
    edit('tier3_lp_share', '73.123456');
    expect(screen.getByTestId('fin5-input-tier3_lp_share')).toHaveValue('73.1235');
  });

  it('shows the effective Tier 2 split at the existing 1% calculation floor', () => {
    open();
    fireEvent.click(screen.getByTestId('fin5-tab-gp-lp-waterfall'));
    const field = screen.getByTestId('fin5-input-tier2_lp_share');
    fireEvent.change(field, { target: { value: '0.5' } });
    fireEvent.blur(field);
    expect(screen.getByText(/1% minimum investor share applied · 99% GP promote/)).toBeTruthy();
  });

  it('repairs restored comparison cases in order and resets an invalid aggregate from trade edits', () => {
    function Restored() {
      const [overrides, onOverrides] = useState<Overrides>({
        Downside: { tax_rate_per_100: -1 },
        budgetLinesByCase: { Upside: { 'hard:Building:Credit': { amount: -100, share: 1 } } },
      });
      return <FinancialsV5 {...plan} ogcFid={659493} address={report.address} overrides={overrides}
        onOverrides={onOverrides} initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />;
    }
    render(<Restored />);
    expect(screen.getByRole('alert').textContent).toMatch(/Downside.*property tax/);
    const tax = screen.getByTestId('fin5-input-tax_rate_per_100');
    fireEvent.change(tax, { target: { value: '0' } });
    fireEvent.blur(tax);
    expect(screen.getByRole('alert').textContent).toMatch(/Upside.*building cost/);
    expect(screen.queryByTestId('fin5-export')).toBeNull();
    fireEvent.click(screen.getByTestId('fin5-reset-hard_cost_psf'));
    expect(screen.getByTestId('fin5-kpis')).toBeTruthy();
  });
});
