import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { FinancialsV5 } from './FinancialsV5';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';

const renderTab = () => render(<FinancialsV5 fin={VANTAGE_FIN} ogcFid={659493} address="45 VANTAGE WAY" zoning="MUG" drawnUnits={272} gsf={300000} stories={4} stalls={400} initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);
const kpi = (label: string) => within(screen.getByTestId('fin5-kpis')).getByText(label).nextElementSibling!.textContent;

describe('the Financials tab (finance v5)', () => {
  it('opens on the summary with the nine views, the KPI strip and the three cases', () => {
    renderTab();
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Summary', 'Market Comps', 'Revenue & Lease-up', 'Development Budget', 'Operating Expenses', 'Financing & Carry', 'Cash Flow', 'GP / LP Waterfall', 'Sensitivity']);
    expect(kpi('Total development cost')).toMatch(/^\$\d+\.\d\dM$/);
    const summary = screen.getByTestId('fin5-summary');
    expect(within(summary).getByText('Downside')).toBeTruthy();
    expect(screen.getByTestId('fin5-reconcile')).toBeTruthy();
    expect(screen.getByTestId('fin5-program').textContent).toContain('the proforma finances 293');
  });

  it('shows each input with its database source, recomputes on an edit, and resets to the source', () => {
    renderTab();
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    expect(screen.getByText('cost.assumption · mf_garden.hard_cost_psf')).toBeTruthy();
    expect(screen.getAllByText('Chosen').length).toBeGreaterThan(0);
    const before = kpi('Total development cost');
    const field = screen.getByTestId('fin5-input-hard_cost_psf');
    fireEvent.change(field, { target: { value: '200' } });
    fireEvent.blur(field);
    expect(kpi('Total development cost')).not.toBe(before);
    expect(screen.getByTestId('fin5-program').textContent).toContain('1 input edited in Base case');
    fireEvent.click(screen.getByTestId('fin5-reset-hard_cost_psf'));
    expect(kpi('Total development cost')).toBe(before);
  });

  it('the downside case moves the exit cap by the registry spread and an edit stays in its case', () => {
    renderTab();
    fireEvent.click(screen.getByTestId('fin5-tab-financing-carry'));
    expect((screen.getByTestId('fin5-input-exit_cap') as HTMLInputElement).value).toBe('5.5');
    fireEvent.change(screen.getByTestId('fin5-case'), { target: { value: 'Downside' } });
    expect((screen.getByTestId('fin5-input-exit_cap') as HTMLInputElement).value).toBe('6.75');
    // an alternative from the database is one click away
    fireEvent.click(screen.getByText(/Use Underwriting exit cap/));
    expect((screen.getByTestId('fin5-input-exit_cap') as HTMLInputElement).value).toBe('5');
    fireEvent.change(screen.getByTestId('fin5-case'), { target: { value: 'Base case' } });
    expect((screen.getByTestId('fin5-input-exit_cap') as HTMLInputElement).value).toBe('5.5');
  });

  it('applies a comp recommendation to the rent for the selected case', () => {
    renderTab();
    fireEvent.click(screen.getByTestId('fin5-tab-market-comps'));
    expect(screen.getByTestId('fin5-comp-rec').textContent).toContain('$2,061');
    fireEvent.click(screen.getByTestId('fin5-use-rec'));
    fireEvent.click(screen.getByTestId('fin5-tab-revenue-lease-up'));
    expect((screen.getByTestId('fin5-input-rent_1br') as HTMLInputElement).value).toBe('2,061');
  });

  it('renders every view without error', () => {
    renderTab();
    const views: Array<[string, string]> = [['cash-flow', 'fin5-cashflow'], ['gp-lp-waterfall', 'fin5-waterfall'], ['operating-expenses', 'fin5-staff'], ['sensitivity', 'fin5-sens-irr']];
    for (const [t, id] of views) {
      fireEvent.click(screen.getByTestId(`fin5-tab-${t}`));
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    expect(screen.getByTestId('fin5-residual')).toBeTruthy();
  });
});
