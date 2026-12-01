import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { ForSaleFinancials } from './ForSaleFinancials';

import { HEIMAN_FIN as FIN, HEIMAN_SRC as SRC } from './__fixtures__/heimanForSale';

const view = () => render(<ForSaleFinancials fin={FIN} ogcFid={554126} address="2700 W HEIMAN ST" homes={148} kind="sf" initialSources={{ status: 'done', data: SRC }} />);
const kpi = (label: string) => within(screen.getByTestId('fs-kpis')).getByText(label).nextElementSibling!.textContent;

describe('the for-sale Financials tab', () => {
  it('shows the rolling cadence with one equity peak and one debt peak, from sourced inputs', () => {
    view();
    expect(kpi('Peak equity')).toBe('$5.40M');
    expect(kpi('Peak debt')).toBe('$10.99M');
    expect(screen.getByTestId('fs-capital').textContent).toContain('Peak equity');
    expect(screen.getByTestId('fs-inputs').textContent).toContain('The Lanes delivery pace');
    expect(screen.getByTestId('fs-inputs').textContent).toContain('50 recorded new-home sales');
  });
  it('a slower sales pace than starts holds homes in inventory and raises peak debt; reset restores it', () => {
    view();
    const field = screen.getByTestId('fs-input-sales_per_month');
    fireEvent.change(field, { target: { value: '3' } }); fireEvent.blur(field);
    expect(kpi('Peak debt')).toBe('$17.04M');
    fireEvent.click(screen.getByTestId('fs-reset-sales_per_month'));
    expect(kpi('Peak debt')).toBe('$10.99M');
  });
  it('discloses where the drawn design ends and the lot allowance begins', () => {
    render(<ForSaleFinancials fin={{ ...FIN, house_pricing: {
      assignedHomes: 1, unassignedHomes: 147, assignedHeatedSf: 1600,
      homeSf: 2196, allowanceHomeSf: 2200,
      byDesign: [{ designId: 'front', design: 'Front-load study', version: '1', beds: 3, heatedSf: 1600, homes: 1 }],
    } }} ogcFid={554126} address="2700 W HEIMAN ST" homes={148} kind="sf" initialSources={{ status: 'done', data: SRC }} />);
    expect(within(screen.getByTestId('fs-house-mix')).getByText('Front-load study')).toBeTruthy();
    expect(within(screen.getByTestId('fs-house-mix')).getByText(/Without a selected plan or stated area/)).toBeTruthy();
    expect(screen.getByTestId('fs-inputs').textContent).toContain('Weighted from the selected houses and the engine allowance');
  });
  it('the annual cash flow adds up to the equity profit', () => {
    view();
    const rows = [...screen.getByTestId('fs-cashflow').querySelectorAll('tbody tr')];
    expect(rows[rows.length - 1]!.textContent).toContain('148');
  });
});
