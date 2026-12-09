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
