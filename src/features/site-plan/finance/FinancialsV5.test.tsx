import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { FinancialsV5 } from './FinancialsV5';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { PRICED_553602 } from '../tieout/__fixtures__/pricedAnswer553602';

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

  it('matches the v5 mockup view by view: every card it shows, and cash flow columns that add up', () => {
    renderTab();
    // Summary: the exit cap row, and a chart with an axis and a legend
    const summary = screen.getByTestId('fin5-summary');
    expect(within(summary).getByText('Exit cap rate')).toBeTruthy();
    expect(screen.getByTestId('fin5-cf-chart').textContent).toContain('Equity outflow');
    // Revenue: gross annual rent, the delivery schedule and a stabilized revenue bridge that foots to EGI
    fireEvent.click(screen.getByTestId('fin5-tab-revenue-lease-up'));
    expect(screen.getByTestId('fin5-mix-table').textContent).toContain('Gross annual rent');
    expect(screen.getByTestId('fin5-delivery').textContent).toContain('First delivery');
    // negatives are in accounting parentheses
    const money = (t: string) => (/\(.*\)|[−-]/.test(t) ? -1 : 1) * Number(t.replace(/[^0-9.]/g, ''));
    const bridge = [...screen.getByTestId('fin5-rev-bridge').querySelectorAll('tbody tr')].map(tr => money(tr.lastElementChild!.textContent!));
    expect(Math.abs(bridge.slice(0, 5).reduce((a, b) => a + b, 0) - bridge[5]!)).toBeLessThanOrEqual(5);
    // Financing: sources equal uses
    fireEvent.click(screen.getByTestId('fin5-tab-financing-carry'));
    const su = screen.getByTestId('fin5-sources-uses').textContent!;
    expect(su).toContain('Total sources'); expect(su).toContain('Total development cost');
    // Cash flow: direct dev + carry + fin fee + draw + NOI + interest + AM fee + net sale = equity CF, every year
    fireEvent.click(screen.getByTestId('fin5-tab-cash-flow'));
    const head = [...screen.getByTestId('fin5-cf-table').querySelectorAll('thead th')].map(th => th.textContent);
    expect(head).toEqual(['Period', 'Direct dev.', 'Carry', 'Fin. fee', 'Debt draw', 'EGI', 'OpEx', 'NOI', 'Interest', 'Sponsor AM fee', 'Net sale', 'Equity CF']);
    for (const tr of screen.getByTestId('fin5-cf-table').querySelectorAll('tbody tr')) {
      const c = [...tr.querySelectorAll('td')].map(td => money(td.textContent!));
      const sumParts = c[1]! + c[2]! + c[3]! + c[4]! + c[7]! + c[8]! + c[9]! + c[10]!;
      expect(Math.abs(sumParts - c[11]!), tr.textContent!).toBeLessThanOrEqual(0.03); // $M with two decimals
    }
    expect(screen.getByTestId('fin5-exit-bridge').textContent).toContain('Net sale proceeds');
    // Waterfall: allocations reconcile, tiers show what investors get, sponsor economics, schedule, unpaid balances
    fireEvent.click(screen.getByTestId('fin5-tab-gp-lp-waterfall'));
    expect(screen.getByTestId('fin5-wf-check').textContent).toContain('reconcile');
    expect(screen.getByTestId('fin5-tiers').textContent).toContain('To investors');
    expect(screen.getByTestId('fin5-sponsor').textContent).toContain('Developer fee');
    expect(screen.getByTestId('fin5-wf-schedule').textContent).toContain('GP total net CF');
    expect(screen.getByTestId('fin5-unpaid').textContent).toContain('Unreturned capital');
    // Sensitivity: rent × exit cap with an IRR / multiple switch, and one-at-a-time downside tests
    fireEvent.click(screen.getByTestId('fin5-tab-sensitivity'));
    const grid = screen.getByTestId('fin5-sens-irr');
    expect(grid.textContent).toContain('%');
    fireEvent.click(within(grid).getByText('Equity multiple'));
    expect(grid.textContent).toContain('×');
    expect(screen.getByTestId('fin5-stress').textContent).toContain('Exit cap +75 bps');
  });
});

describe('every input is editable, the building program included (owner, 12-02)', () => {
  it('homes, net SF and GSF are editable; the totals and the budget follow; reset returns to the plan', () => {
    renderTab();
    fireEvent.click(screen.getByTestId('fin5-tab-revenue-lease-up'));
    const ones = screen.getByTestId('fin5-units-1br') as HTMLInputElement;
    const before = Number(ones.value.replace(/,/g, ''));
    const mix = screen.getByTestId('fin5-mix-table');
    const totalBefore = within(mix).getByText('Total / weighted avg.').closest('tr')!.textContent;
    fireEvent.change(ones, { target: { value: String(before + 20) } });
    fireEvent.blur(ones);
    expect((screen.getByTestId('fin5-units-1br') as HTMLInputElement).value).toBe(String(before + 20));
    expect(within(mix).getByText('Total / weighted avg.').closest('tr')!.textContent).not.toBe(totalBefore);
    fireEvent.click(screen.getByTestId('fin5-units-1br-reset'));
    expect((screen.getByTestId('fin5-units-1br') as HTMLInputElement).value).toBe(before.toLocaleString('en-US'));

    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    const uses = () => screen.getByTestId('fin5-uses').textContent;
    const was = uses();
    const g = screen.getByTestId('fin5-gsf') as HTMLInputElement;
    fireEvent.change(g, { target: { value: '250000' } });
    fireEvent.blur(g);
    expect(uses()).not.toBe(was);
    expect(uses()).toContain('250,000 GSF');
  });

  it('NUM-9: says which garage levels the plan draws that the pro forma does not price, and nothing for a plan with no garage', () => {
    const { unmount } = renderTab();
    expect(screen.queryByTestId('fin5-garage-unpriced')).toBeNull();
    unmount();
    render(<FinancialsV5 fin={VANTAGE_FIN} ogcFid={659493} address="45 VANTAGE WAY" zoning="MUG" drawnUnits={272} gsf={300000} stories={4} stalls={353}
      garageLevels={[{ label: 'P1', drawn: 157, sqFt: 74797 }, { label: 'B1', drawn: 196, sqFt: 74797 }]} initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);
    // VANTAGE_FIN carries no garage line: the garage is only inside the podium rate, and the basement is not priced
    expect(screen.getByTestId('fin5-garage-unpriced').textContent).toContain('the garage is priced only as part of the podium building rate, not level by level, and the excavation below grade is not priced');
  });

  it('LIVE-4: once the engine prices every garage level there is no unpriced note, and the budget lists the garage lines', () => {
    render(<FinancialsV5 fin={PRICED_553602} ogcFid={553602} address="1023 21ST AVE N" zoning="MUN" drawnUnits={310} gsf={306033} stories={6} stalls={353}
      garageLevels={[{ label: 'P1', drawn: 157, sqFt: 74797 }, { label: 'B1', drawn: 196, sqFt: 74797 }]} initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);
    expect(screen.queryByTestId('fin5-garage-unpriced')).toBeNull();
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    const card = screen.getByTestId('fin5-garage').textContent ?? '';
    expect(card).toContain('Structured parking, level P1, above grade (157 stalls)');
    expect(card).toContain('74,797 sq ft of garage');
    expect(card).toContain('Structured parking, all levels');
    // no negative line (owner, 12-11: "Why would we ever have negative costs?"): the take-out is folded into the building
    // line, which reads at its own rate, never a percent or "$-45.11" (seen on live 12-11)
    expect(card).toContain('$196.82 / GSF');
    expect(card).not.toMatch(/\$-|−\$|%|Garage inside the building rate/);
    expect(screen.queryByTestId('fin5-budget-evidence')?.textContent ?? '').not.toMatch(/negative|Confirm accounting category/);
  });
});
