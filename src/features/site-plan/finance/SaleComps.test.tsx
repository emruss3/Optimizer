import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('./CompsMap', () => ({ CompsMap: (p: { comps: Array<{ inSet: boolean }> }) => <div data-testid="map" data-in={p.comps.filter(c => c.inSet).length} /> }));

import { SaleComps, median, type SaleCompSet } from './SaleComps';

const comp = (address: string, price_psf: number, finished_sf = 3000) => ({ address, sale_date: '2024-10-15', sale_price: price_psf * finished_sf, finished_sf, price_psf, year_built: 2023, structure_type: 'SINGLE FAMILY', lat: 36.12, lon: -86.84, dist_mi: 0.3 });
const SET: SaleCompSet = {
  subject: { lat: 36.12, lon: -86.84 }, radius_mi: 1, lookback_months: 48, since: '2022-12-02', min_n: 3, n: 4,
  price_psf: { p25: 450, p50: 500, p75: 600 }, latest_sale: '2024-10-15', basis: 'Recorded sales', caveat: 'Through 2024.',
  comps: [comp('1 A ST', 400), comp('2 B ST', 500), comp('3 C ST', 600), comp('4 D ST', 1200)],
};

describe('sale comps on the for-sale Financials (owner, 12-02)', () => {
  it('takes the median of a list', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('lists every sale, prices the design from the median, and leaves a sale out when unticked', () => {
    const use = vi.fn();
    render(<SaleComps ogcFid={1} homeSf={2000} pricePerHome={900000} onUsePrice={use} initial={SET} />);
    expect(screen.getByTestId('fs-comps-table').querySelectorAll('tbody tr')).toHaveLength(4);
    // median of 400, 500, 600, 1200 = 550 → 2,000 SF × $550 = $1,100,000
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('$550/SF');
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('$1,100,000');
    fireEvent.click(screen.getByLabelText('Count 4 D ST'));
    // without the outlier: median of 400, 500, 600 = 500 → $1,000,000
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('$500/SF');
    expect(screen.getByTestId('map').getAttribute('data-in')).toBe('3');
    fireEvent.click(screen.getByTestId('fs-comps-use'));
    expect(use).toHaveBeenCalledWith(1000000, expect.objectContaining({
      source: 'Recorded sales', medianPsf: 500, heatedSf: 2000, price: 1000000, sales: SET.comps.slice(0, 3),
    }));
  });

  it('warns when fewer sales are counted than the engine needs', () => {
    render(<SaleComps ogcFid={1} homeSf={2000} pricePerHome={1000000} onUsePrice={() => {}} initial={SET} />);
    expect(screen.queryByTestId('fs-comps-few')).toBeNull();
    fireEvent.click(screen.getByLabelText('Count 1 A ST'));
    fireEvent.click(screen.getByLabelText('Count 2 B ST'));
    expect(screen.getByTestId('fs-comps-few')).toBeTruthy();
  });

  it('states the window used and why it was widened (owner, 12-09)', () => {
    const base = { ...SET, lookback_months: 12, since: '2025-12-09', search_step: 'base' as const };
    const { unmount } = render(<SaleComps ogcFid={1} homeSf={2000} pricePerHome={1000000} onUsePrice={() => {}} initial={base} />);
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('within 1 mi in the last 12 months');
    expect(screen.queryByTestId('fs-comps-search')).toBeNull();
    unmount();
    const dense = { ...base, lookback_months: 18, search_step: 'dense_area_longer_window' as const, density_sales_1mi_12m: 202 };
    const r2 = render(<SaleComps ogcFid={1} homeSf={2000} pricePerHome={1000000} onUsePrice={() => {}} initial={dense} />);
    expect(screen.getByTestId('fs-comps-search').textContent).toContain('extended to 18 months');
    r2.unmount();
    const sparse = { ...base, radius_mi: 2, search_step: 'less_dense_area_wider_radius' as const, density_sales_1mi_12m: 40 };
    render(<SaleComps ogcFid={1} homeSf={2000} pricePerHome={1000000} onUsePrice={() => {}} initial={sparse} />);
    expect(screen.getByTestId('fs-comps-search').textContent).toContain('widened to 2 mi');
  });
});
