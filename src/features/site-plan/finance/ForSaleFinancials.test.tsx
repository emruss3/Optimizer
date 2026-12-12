import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { ForSaleFinancials } from './ForSaleFinancials';

import { HEIMAN_FIN as FIN, HEIMAN_SRC as SRC } from './__fixtures__/heimanForSale';

const view = () => { const result = render(<ForSaleFinancials fin={FIN} ogcFid={554126} address="2700 W HEIMAN ST" homes={148} kind="sf" initialSources={{ status: 'done', data: SRC }} />);
  const field = screen.getByTestId('fs-input-land');
  fireEvent.change(field, { target: { value: '879900' } }); fireEvent.blur(field);
  return result;
};
const go = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const kpi = (label: string) => within(screen.getByTestId('fs-kpis')).getByText(label).nextElementSibling!.textContent;

describe('the for-sale Financials tab', () => {
  it('shows the rolling cadence with one equity peak and one debt peak, from sourced inputs', () => {
    view();
    expect(kpi('Peak equity')).toBe('$5.40M');
    expect(kpi('Peak debt')).toBe('$10.99M');
    expect(screen.queryByTestId('fs-cashflow')).toBeNull();
    go('Financing & Cadence');
    expect(screen.getByTestId('fs-capital').textContent).toContain('Peak equity');
    expect(screen.getByTestId('fs-inputs').textContent).toContain('The Lanes delivery pace');
    go('Home Mix & Sales');
    expect(screen.getByTestId('fs-inputs').textContent).toContain('50 recorded new-home sales');
  });
  it('a slower sales pace than starts holds homes in inventory and raises peak debt; reset restores it', () => {
    view();
    go('Financing & Cadence');
    const field = screen.getByTestId('fs-input-sales_per_month');
    fireEvent.change(field, { target: { value: '3' } }); fireEvent.blur(field);
    go('Summary');
    expect(kpi('Peak debt')).toBe('$17.04M');
    go('Financing & Cadence');
    fireEvent.click(screen.getByTestId('fs-reset-sales_per_month'));
    go('Summary');
    expect(kpi('Peak debt')).toBe('$10.99M');
  });
  it('discloses where the drawn design ends and the lot allowance begins', () => {
    render(<ForSaleFinancials fin={{ ...FIN, house_pricing: {
      assignedHomes: 1, unassignedHomes: 147, assignedHeatedSf: 1600,
      homeSf: 2196, allowanceHomeSf: 2200,
      byDesign: [{ designId: 'front', design: 'Front-load study', version: '1', beds: 3, heatedSf: 1600, homes: 1 }],
    } }} ogcFid={554126} address="2700 W HEIMAN ST" homes={148} kind="sf" initialSources={{ status: 'done', data: SRC }} />);
    go('Home Mix & Sales');
    expect(within(screen.getByTestId('fs-house-mix')).getByText('Front-load study')).toBeTruthy();
    expect(within(screen.getByTestId('fs-house-mix')).getByText(/Lots without a home design/)).toBeTruthy();
    expect(screen.getByTestId('fs-inputs').textContent).toContain('Weighted from the homes drawn on the plan and the engine allowance');
  });
  it('the annual cash flow adds up to the equity profit', () => {
    view();
    go('Cash Flow');
    const rows = [...screen.getByTestId('fs-cashflow').querySelectorAll('tbody tr')];
    expect(rows[rows.length - 1]!.textContent).toContain('148');
  });
  it('shows the draw cutoff and funding source in monthly cash flow', () => {
    view();
    go('Financing & Cadence');
    fireEvent.click(screen.getByText('Borrowing cap and facility terms'));
    go('Add facility terms');
    fireEvent.change(screen.getByLabelText('Borrowing cap ($)'), { target: { value: '30000000' } });
    fireEvent.change(screen.getByLabelText('Initial maturity month'), { target: { value: '12' } });
    expect(screen.getByText(/Loan draws stop after month 12/).textContent).toContain('The balance at maturity requires new terms.');
    go('Cash Flow');
    go('Monthly');
    const table = within(screen.getByTestId('fs-cashflow'));
    const cells = table.getByText('Month 13').closest('tr')!.cells;
    const column = (name: string) => (table.getByRole('columnheader', { name }) as HTMLTableCellElement).cellIndex;
    expect(cells[column('Loan draws')]!.textContent).toBe('$0');
    expect(cells[column('Equity in')]!.textContent).toBe('$297,775');
    go('Financing & Cadence');
    go('Return to modeled LTC');
    go('Summary');
    expect(screen.queryByText(/Loan draws stop/)).toBeNull();
    expect(kpi('Peak debt')).toBe('$10.99M');
    expect(screen.getByTestId('fs-basis').textContent).toContain('1 edited input');
    go('Reset purchase price');
    expect(screen.getByTestId('fs-basis').textContent).toContain('Sourced inputs');
  });
});

describe('sale prices by product and home size (site audit LIVE-3)', () => {
  const pricing = { assignedHomes: 33, unassignedHomes: 1, assignedHeatedSf: 102010, homeSf: 3049.4, allowanceHomeSf: 1670,
    byDesign: ([['Compact Terrace', 1364, 2], ['Station Creek', 2291, 8], ['Dogwood Craftsman', 2884, 8], ['Gladeview Colonial', 3309, 9], ['Belmont Terrace', 4683, 6]] as const)
      .map(([design, heatedSf, homes]) => ({ designId: design, design, version: '1', beds: 3, heatedSf, homes })) };
  const budget = [{ line: 'Vertical construction', qty: 34 * 3049.4 }];
  // 4701 Bowfield Dr today (the switch off): one price a sq ft from 42 sales, none of them detached
  const OFF = { ...FIN, units: 34, budget, house_pricing: pricing, revenue: { gross_sales: 22187434 },
    flags: ['price_from_new_home_sales: 42 recorded new-home sales, 2 mi, 12 months (less dense area), latest 2026-10-29. Untrended'] };
  // the engine's answer with the switch on for one transaction (engine/eng-sale-comps/proposal.md, section 5)
  const row = (design: string, homes: number, heated_sf: number, price: number, price_psf: number, n_used: number, basis: string, more = {}) =>
    ({ design, homes, heated_sf, price, price_psf, n_used, basis, outside_comp_sizes: false, above_highest_sale: false, ...more });
  const ON = { ...OFF, revenue: { gross_sales: 18342243, price_by_plan: [
    row('Compact Terrace', 2, 1364, 340452, 250, 10, 'nearest sizes', { outside_comp_sizes: true, comp_sf_min: 1440, comp_sf_max: 1725 }),
    row('Station Creek', 8, 2291, 469058, 205, 86, 'size band'), row('Dogwood Craftsman', 8, 2884, 516094, 179, 51, 'size band'),
    row('Gladeview Colonial', 9, 3309, 549758, 166, 31, 'size band'),
    row('Belmont Terrace', 6, 4683, 738291, 158, 10, 'nearest sizes', { outside_comp_sizes: true, comp_sf_min: 2710, comp_sf_max: 3417 }),
    row('Lots without a home design', 1, 1670, 402555, 241, 45, 'size band'),
  ], price_search: { product: 'sfd', n: 99, min_n: 10, search: '4 mi, 12 months, new detached homes only (less dense area)', band_pct: 0.25, size_elasticity: 0.75, finished_sf: { min: 1440, p50: 2195, max: 3417 }, price: { p50: 450975, max: 749000 } } },
    flags: ['price_from_new_home_sales: 99 recorded sales, 4 mi, 12 months, new detached homes only (less dense area), latest 2026-10-29. Untrended. Priced by product and home size'] };
  const show = (fin: unknown) => {
    render(<ForSaleFinancials fin={fin as typeof FIN} ogcFid={682644} address="4701 BOWFIELD DR" homes={34} kind="sf" initialSources={{ status: 'done', data: SRC }} />);
    go('Home Mix & Sales');
  };

  it('with the engine switch off the tab reads as before: one price a home, no price by plan, no warning', () => {
    show(OFF);
    expect(screen.queryByTestId('fs-price-by-plan')).toBeNull();
    expect(screen.queryByTestId('fs-warning-price_per_home')).toBeNull();
    // $22,187,434 over 34 homes
    expect((screen.getByTestId('fs-input-price_per_home') as HTMLInputElement).value).toBe('652,571.59');
    expect(screen.getByTestId('fs-inputs').textContent).toContain('New-home sales: 42 recorded new-home sales, 2 mi, 12 months');
    expect(screen.getByTestId('fs-house-mix').querySelectorAll('tbody tr')).toHaveLength(6);
  });

  it('with it on, Home Mix & Sales shows a price for each house plan that adds up to gross sales', () => {
    show(ON);
    const rows = [...screen.getByTestId('fs-price-by-plan').querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent));
    expect(rows).toHaveLength(7);
    expect(rows[1]).toEqual(['Station Creek', '8', '2,291', '$469,058', '$205', '86', 'Sales within 25% of this size']);
    expect(rows[0]![6]).toBe('The 10 sales nearest in size (1,440 to 1,725 sq ft); smaller than any sale');
    expect(rows[4]![6]).toBe('The 10 sales nearest in size (2,710 to 3,417 sq ft); larger than any sale');
    // 34 homes, $18,342,243: $539,478 a home, the price the model then uses
    expect(rows[6]).toEqual(['All homes on the plan', '34', '3,049', '$539,478', '$177', '—', 'Gross sales $18,342,243']);
    expect(screen.getByTestId('fs-price-by-plan').textContent).toContain('99 recorded sales: 4 mi, 12 months, new detached homes only (less dense area)');
    expect((screen.getByTestId('fs-input-price_per_home') as HTMLInputElement).value).toBe('539,477.74');
  });

  it('marks a price above the highest recorded sale', () => {
    show({ ...ON, revenue: { ...ON.revenue, price_by_plan: ON.revenue.price_by_plan.map((p, i) => i === 4 ? { ...p, price: 760000, above_highest_sale: true } : p) } });
    expect(screen.getByTestId('fs-price-by-plan').textContent).toContain('larger than any sale; priced above the highest recorded sale ($749,000)');
  });

  it('warns beside the price when the product has too few sales and the price falls back', () => {
    // 335 Carp Ct (fid 307790), townhomes: six attached sales within 4 mi, so the price stays the every-product one
    show({ ...OFF, flags: [
      'too_few_new_home_sales_of_this_product: 6 recorded sales of new attached homes within 4 mi in 12 months; 10 are needed. Price falls back to new-home sales of every product, then to resale comps',
      'price_from_new_home_sales: 36 recorded new-home sales, 1 mi, 12 months (less dense area), latest 2026-10-28. Untrended'] });
    expect(screen.getByTestId('fs-warning-price_per_home').textContent).toBe(
      'Too few sales of this product: 6 recorded sales of new attached homes within 4 mi in 12 months; 10 are needed. Price falls back to new-home sales of every product, then to resale comps.');
    // the price source is still the sales the price came from, not the warning
    expect(screen.getByTestId('fs-inputs').textContent).toContain('New-home sales: 36 recorded new-home sales, 1 mi, 12 months');
    expect(screen.queryByTestId('fs-price-by-plan')).toBeNull();
  });
});

it('keeps the negotiated basis while repricing, and falls back to the ask when unlocked', () => {
  render(<ForSaleFinancials fin={FIN} ogcFid={554126} address="W Heiman" homes={148} kind="sf" initialSources={{ status: 'done', data: SRC }} />);
  const card = within(screen.getByRole('region', { name: 'Land acquisition' }));
  const edit = (field: HTMLElement, value: string) => {
    fireEvent.change(field, { target: { value } }); fireEvent.blur(field);
  };
  const input = screen.getByTestId('fs-input-land') as HTMLInputElement;
  const initial = input.value;
  fireEvent.focus(input); fireEvent.blur(input);
  expect(card.getByRole('button', { name: 'Lock purchase price' })).toBeTruthy();
  fireEvent.click(card.getByRole('button', { name: 'Lock purchase price' }));
  edit(card.getByLabelText('Seller asking price'), '700000');
  go('Financing & Cadence');
  edit(screen.getByTestId('fs-input-sales_per_month'), '2');
  go('Summary');
  const summary = within(screen.getByRole('region', { name: 'Land acquisition' }));
  const land = screen.getByTestId('fs-input-land') as HTMLInputElement;
  expect(land.value).toBe(initial);
  fireEvent.click(summary.getByRole('button', { name: 'Reset purchase price' }));
  expect(land.value).toBe('700,000');
  edit(summary.getByLabelText('Seller asking price'), '');
  expect(land.value).not.toBe(initial);
});

it('prices a single house at the negotiated lot and seller ask with one timeline', () => {
  render(<ForSaleFinancials fin={FIN} ogcFid={1} address="House fixture" homes={1} kind="sf"
    initialSources={{ status: 'done', data: SRC }}
    overrides={{ land: 75000, askingPrice: 85000, home_sf: 2110, vertical_psf: 175.93,
      price_per_home: 605570, sitework: 25000, city_fees: 8000, soft_pct: 0.09766,
      site_months: 1, build_months: 7, sale_lag_months: 1, price_growth: 0, cost_growth: 0 }} />);
  const decision = within(screen.getByTestId('fs-house-decision'));
  expect(decision.getByText('$711,803')).toBeTruthy();
  expect(decision.getByText('($39,032)')).toBeTruthy();
  expect(decision.getByText('Seller ask')).toBeTruthy();
  expect(decision.getByText('Closing delayed 3 months')).toBeTruthy();
  expect(screen.queryByTestId('fs-input-sales_per_month')).toBeNull();
  expect(screen.getByTestId('fs-timeline').textContent).toContain('Month 9');
});

it('compares a sourced closing and allows editing or excluding it without repricing the house', () => {
  render(<ForSaleFinancials fin={FIN} ogcFid={1} address="House" homes={1} kind="sf"
    initialSources={{ status: 'done', data: SRC }} />);
  const before = kpi('Profit');
  fireEvent.click(screen.getByText('Add a closed sale'));
  for (const [label, value] of [['Street address', '12 Test Street'], ['Closing date', '2024-06-28'],
    ['Closed price ($)', '600000'], ['Finished area (SF)', '2000'], ['Source or record reference', 'Test deed']]) {
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  }
  fireEvent.click(screen.getByText('Add sale'));
  expect(screen.getByText(/1 included/).textContent).toContain('$300–$300');
  fireEvent.click(screen.getByLabelText('Edit 12 Test Street'));
  fireEvent.change(screen.getByLabelText('Closed price ($)'), { target: { value: '640000' } });
  fireEvent.click(screen.getByText('Save changes'));
  expect(screen.getByText(/1 included/).textContent).toContain('$320–$320');
  fireEvent.click(screen.getByLabelText('Include 12 Test Street'));
  expect(screen.queryByText(/1 included/)).toBeNull();
  expect(kpi('Profit')).toBe(before);
});

it('keeps the sale inputs editable but does not publish a zero-resale case', () => {
  render(<ForSaleFinancials fin={FIN} ogcFid={2} address="Townhome draft" homes={18} kind="th"
    initialSources={{ status: 'done', data: SRC }} overrides={{ price_per_home: 0 }} />);
  expect((screen.getByTestId('fs-export') as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByTestId('fs-kpis')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open sale assumptions' }));
  expect(screen.getByTestId('fs-input-price_per_home')).toBeTruthy();
});
