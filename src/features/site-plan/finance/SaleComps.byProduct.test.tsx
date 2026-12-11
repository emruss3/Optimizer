/**
 * Sale comps by product (site audit LIVE-3: detached homes were priced from townhome sales). The call names the plan's
 * product and home sizes. With the engine's switch off its answer is the one it gives today, and the view reads as it
 * did, with the product shown on each sale; with it on, the list is the plan's product and the price is by home size.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('./CompsMap', () => ({ CompsMap: () => <div data-testid="map" /> }));

import { SaleComps, priceAtSize, type SaleComp, type SaleCompSet } from './SaleComps';

const sale = (address: string, finished_sf: number, sale_price: number, product: 'sfd' | 'th', sale_date = '2026-10-01'): SaleComp => ({
  address, sale_date, sale_price, finished_sf, price_psf: Math.round(sale_price / finished_sf), year_built: 2026,
  structure_type: product === 'th' ? 'TOWNHOME' : 'SINGLE FAMILY', lat: 36.07, lon: -86.67, dist_mi: 1.5, product,
});
const HEAD = { subject: { lat: 36.067, lon: -86.67 }, lookback_months: 12, since: '2025-12-10', min_n: 3, latest_sale: '2026-10-29', basis: 'Recorded new-home sales', caveat: 'Untrended.' };
// the switch off: every product in the search, the product on each row, and null where the by-product answer would be
const OFF: SaleCompSet = {
  ...HEAD, radius_mi: 2, n: 3, price_psf: { p25: 200, p50: 214, p75: 230 }, search_step: 'less_dense_area_wider_radius', density_sales_1mi_12m: 40,
  comps: [sale('1 POPLAR LOOP', 1700, 340000, 'th'), sale('2 POPLAR LOOP', 1750, 374500, 'th'), sale('3 POPLAR LOOP', 2000, 460000, 'th')],
  product: null, price_by_size: null, price_basis: null, price_fallback: null, shared_deed_left_out: null,
};
const DETACHED = [sale('10 OAK CT', 2200, 462000, 'sfd'), sale('11 OAK CT', 2400, 480000, 'sfd'), sale('12 OAK CT', 3000, 540000, 'sfd'), sale('13 OAK CT', 3400, 578000, 'sfd')];
const ON = (sizes: number[]): SaleCompSet => ({
  ...HEAD, radius_mi: 4, n: 4, price_psf: { p25: 180, p50: 195, p75: 205 }, search_step: 'less_dense_area_wider_radius', density_sales_1mi_12m: 40,
  comps: DETACHED, product: 'sfd', price_basis: 'recorded sales of new detached homes (public records); each home plan is priced from the sales within 25% of its heated area',
  price_by_size: sizes.map(home_sf => ({ home_sf, price: Math.round(150 * home_sf + 100000), n_used: 3, basis: 'size band' })),
  price_fallback: null, shared_deed_left_out: 2,
});
const sentTo = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args as { p_ogc_fid: number; p_opt?: { product: string; sizes: unknown[] } });

beforeEach(() => { rpc.mockReset(); });

describe('the comps call names the product and the home sizes', () => {
  it('asks for the plan\'s product with each home size as a JSON number', async () => {
    rpc.mockResolvedValue({ data: OFF, error: null });
    render(<SaleComps ogcFid={682644} homeSf={3049.4} pricePerHome={652572} onUsePrice={() => {}} product="sfd"
      mix={[{ heatedSf: 2291, homes: 8 }, { heatedSf: 3309, homes: 9 }]} />);
    await screen.findByTestId('fs-comps-table');
    const call = sentTo('fn_new_home_comps')[0]!;
    expect(call).toEqual({ p_ogc_fid: 682644, p_opt: { product: 'sfd', sizes: [2291, 3309] } });
    expect((JSON.parse(JSON.stringify(call)) as typeof call).p_opt!.sizes.every(s => typeof s === 'number')).toBe(true);
  });

  it('asks for the one home size when the plan has no homes placed, and a townhome plan asks for attached sales', async () => {
    rpc.mockResolvedValue({ data: OFF, error: null });
    render(<SaleComps ogcFid={659461} homeSf={2064} pricePerHome={551088} onUsePrice={() => {}} product="th" />);
    await screen.findByTestId('fs-comps-table');
    expect(sentTo('fn_new_home_comps')).toEqual([{ p_ogc_fid: 659461, p_opt: { product: 'th', sizes: [2064] } }]);
  });
});

describe('with the engine switch off the view reads as it does today', () => {
  it('keeps the count, the median, the price and the button, and shows the product on each sale', async () => {
    rpc.mockResolvedValue({ data: OFF, error: null });
    const use = vi.fn();
    render(<SaleComps ogcFid={682644} homeSf={3000} pricePerHome={652572} onUsePrice={use} product="sfd" />);
    const table = await screen.findByTestId('fs-comps-table');
    const summary = screen.getByTestId('fs-comps-summary').textContent!;
    // median of $200, $214 and $230 a sq ft; 3,000 sq ft at $214 = $642,000: the median times the area, as before
    expect(summary).toContain('3 new-home sales within 2 mi in the last 12 months');
    expect(summary).toContain('Median $214/SF across the 3 counted; at 3,000 SF a home that is $642,000.');
    expect(summary).toContain('The model uses $652,572 a home now.');
    expect(summary).not.toMatch(/detached|attached|Priced by home size/);
    expect(screen.queryByTestId('fs-comps-product-fallback')).toBeNull();
    expect(screen.getByTestId('fs-comps-search').textContent).toContain('Too few sales within 1 mi.');
    // the one thing added: each sale says what it is, so a detached plan priced from attached sales can be seen
    expect([...table.querySelectorAll('thead th')].map(th => th.textContent)).toContain('Product');
    expect(screen.getAllByTestId('fs-comps-product').map(td => td.textContent)).toEqual(['Attached', 'Attached', 'Attached']);
    fireEvent.click(screen.getByTestId('fs-comps-use'));
    expect(use).toHaveBeenCalledWith(642000, expect.objectContaining({ source: 'Recorded new-home sales', medianPsf: 214, heatedSf: 3000, price: 642000 }));
  });

  it('does not ask again when the home size changes: the sizes change nothing in that answer', async () => {
    rpc.mockResolvedValue({ data: OFF, error: null });
    const { rerender } = render(<SaleComps ogcFid={682644} homeSf={3000} pricePerHome={652572} onUsePrice={() => {}} product="sfd" />);
    await screen.findByTestId('fs-comps-table');
    rerender(<SaleComps ogcFid={682644} homeSf={2500} pricePerHome={652572} onUsePrice={() => {}} product="sfd" />);
    rerender(<SaleComps ogcFid={682644} homeSf={2500} pricePerHome={652572} onUsePrice={() => {}} product="sfd" mix={[{ heatedSf: 2000, homes: 3 }, { heatedSf: 3000, homes: 3 }]} />);
    await new Promise(r => setTimeout(r, 20));
    expect(sentTo('fn_new_home_comps')).toHaveLength(1);
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('at 2,500 SF a home that is $535,000');
  });

  it('shows no product column for an answer without one', () => {
    const plain = { ...OFF, comps: OFF.comps.map(c => { const rest = { ...c }; delete rest.product; return rest; }) };
    render(<SaleComps ogcFid={1} homeSf={3000} pricePerHome={1} onUsePrice={() => {}} product="sfd" initial={plain} />);
    expect([...screen.getByTestId('fs-comps-table').querySelectorAll('thead th')].map(th => th.textContent)).not.toContain('Product');
  });
});

describe('with the engine switch on the list is the plan\'s product and the price is by home size', () => {
  const mix = [{ heatedSf: 2400, homes: 2 }, { heatedSf: 3200, homes: 1 }];

  it('names the product, and "Use" takes the engine\'s price for each size averaged over the homes on the plan', async () => {
    rpc.mockResolvedValue({ data: ON([2400, 3200]), error: null });
    const use = vi.fn();
    render(<SaleComps ogcFid={682644} homeSf={2666.67} pricePerHome={500000} onUsePrice={use} product="sfd" mix={mix} sizeRule={{ bandPct: 0.25, elasticity: 0.75 }} />);
    await screen.findByTestId('fs-comps-table');
    const summary = screen.getByTestId('fs-comps-summary').textContent!;
    expect(summary).toContain('4 sales of new detached homes within 4 mi in the last 12 months');
    // 2 homes at $460,000 and 1 at $580,000: $500,000 a home
    expect(summary).toContain('Priced by home size from the sales nearest each size, the homes on the plan average $500,000.');
    expect(summary).toContain('2 sales are left out: several homes recorded on one deed at one price.');
    expect(screen.getByTestId('fs-comps-search').textContent).toContain('Too few sales of new detached homes within 1 mi.');
    fireEvent.click(screen.getByTestId('fs-comps-use'));
    expect(use).toHaveBeenCalledWith(500000, expect.objectContaining({ price: 500000, heatedSf: 2666.67, source: expect.stringContaining('new detached homes') }));
  });

  it('prices by the same size rule from the sales that remain when one is left out', async () => {
    rpc.mockResolvedValue({ data: ON([2400, 3200]), error: null });
    const use = vi.fn();
    render(<SaleComps ogcFid={682644} homeSf={2666.67} pricePerHome={500000} onUsePrice={use} product="sfd" mix={mix} sizeRule={{ bandPct: 0.25, elasticity: 0.75 }} />);
    await screen.findByTestId('fs-comps-table');
    fireEvent.click(screen.getByLabelText('Count 13 OAK CT'));
    const kept = DETACHED.slice(0, 3);
    const rule = { bandPct: 0.25, elasticity: 0.75 };
    const expected = Math.round((2 * priceAtSize(kept, 2400, rule, 3)! + priceAtSize(kept, 3200, rule, 3)!) / 3);
    fireEvent.click(screen.getByTestId('fs-comps-use'));
    expect(use).toHaveBeenCalledWith(expected, expect.objectContaining({ price: expected, sales: kept }));
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('Priced by home size');
  });

  it('asks again for a new home size, once', async () => {
    rpc.mockImplementation(async (_name: string, args: { p_opt: { sizes: number[] } }) => ({ data: ON(args.p_opt.sizes), error: null }));
    const { rerender } = render(<SaleComps ogcFid={682644} homeSf={2400} pricePerHome={500000} onUsePrice={() => {}} product="sfd" />);
    await screen.findByTestId('fs-comps-table');
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('a home of 2,400 sq ft is $460,000');
    rerender(<SaleComps ogcFid={682644} homeSf={3200} pricePerHome={500000} onUsePrice={() => {}} product="sfd" />);
    await waitFor(() => expect(screen.getByTestId('fs-comps-summary').textContent).toContain('a home of 3,200 sq ft is $580,000'));
    expect(sentTo('fn_new_home_comps').map(c => c.p_opt!.sizes)).toEqual([[2400], [3200]]);
  });

  it('says so when the product has too few sales and the list goes back to every product', async () => {
    rpc.mockResolvedValue({ data: { ...OFF, radius_mi: 1, search_step: 'base', price_fallback: '6 recorded sales of new attached homes within 4 mi in 12 months; 10 are needed' }, error: null });
    render(<SaleComps ogcFid={307790} homeSf={1700} pricePerHome={297500} onUsePrice={() => {}} product="th" />);
    const note = await screen.findByTestId('fs-comps-product-fallback');
    expect(note.textContent).toBe('Too few sales of this product: 6 recorded sales of new attached homes within 4 mi in 12 months; 10 are needed. The price falls back to new-home sales of every product, and those are the sales listed.');
    // the price is the median times the area, as it is for every-product sales
    expect(screen.getByTestId('fs-comps-summary').textContent).toContain('at 1,700 SF a home that is $364,000');
  });
});

describe('the engine\'s size rule on a set of sales', () => {
  const rule = { bandPct: 0.25, elasticity: 0.75 };
  it('takes the sales within the band, each adjusted to the size, and the median', () => {
    // 2,400 sq ft: the band is 1,800 to 3,000, so three of the four sales
    const each = DETACHED.slice(0, 3).map(s => s.sale_price * (2400 / s.finished_sf) ** 0.75).sort((a, b) => a - b);
    expect(priceAtSize(DETACHED, 2400, rule, 3)).toBeCloseTo(each[1]!, 6);
  });
  it('takes the nearest in size when too few are in the band, so a plan larger than every sale still has a price', () => {
    // 4,683 sq ft: no sale within 25%; the three nearest in size are 3,400, 3,000 and 2,400
    const each = [DETACHED[3]!, DETACHED[2]!, DETACHED[1]!].map(s => s.sale_price * (4683 / s.finished_sf) ** 0.75).sort((a, b) => a - b);
    expect(priceAtSize(DETACHED, 4683, rule, 3)).toBeCloseTo(each[1]!, 6);
  });
  it('a larger home sells for more in total and less a sq ft', () => {
    const small = priceAtSize(DETACHED, 2300, rule, 3)!, large = priceAtSize(DETACHED, 3300, rule, 3)!;
    expect(large).toBeGreaterThan(small);
    expect(large / 3300).toBeLessThan(small / 2300);
  });
  it('has no price without sales or a size', () => {
    expect(priceAtSize([], 2400, rule, 3)).toBeNull();
    expect(priceAtSize(DETACHED, 0, rule, 3)).toBeNull();
  });
});
