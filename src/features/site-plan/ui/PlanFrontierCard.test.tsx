import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// the engine's answer for parcel 679911 (RM15, 4.1 ac), plan_optimize_v2, 2026-11-30
const sample = {
  available: true, objective: 'yield_on_cost', version: 'plan_optimize_v2', alternatives_tried: 7, alternatives_priced: 6, same_plan: false,
  most_homes: { alt: 'mf_seed', available: true, units: 60, yield_on_cost: 0.0614, product: 'mf_garden' },
  best_return: { alt: 'mf_garden', available: true, units: 40, units_drawn: 48, yield_on_cost: 0.0852, product: 'mf_garden' },
  frontier: [{ alt: 'mf_seed', available: true, units: 60, yield_on_cost: 0.0614 }, { alt: 'mf_garden', available: true, units: 40, yield_on_cost: 0.0852 }],
  trade_offs: [{ from: 'mf_seed', to: 'mf_garden', homes_given_up: 20, yield_on_cost_gained: 0.0238 }],
  alternatives: [
    { alt: 'mf_garden', available: true, product: 'mf_garden', units: 40, units_drawn: 48, yield_on_cost: 0.0852, total_cost: 8070633, profit: 6820571, margin_on_cost: 0.8451 },
    { alt: 'mf_seed', available: true, product: 'mf_garden', units: 60, yield_on_cost: 0.0614, total_cost: 17940400, profit: 5962333, margin_on_cost: 0.3323 },
    { alt: 'mf_wrap', available: false, reason: 'wrap_block_too_small' },
    { alt: 'townhomes', available: true, product: 'th', units: 45, total_cost: 25523046, profit: -14273108, margin_on_cost: -0.5592, basis_flags: ['too_few_new_home_sales_nearby: 3 found. Price is from resale comps', 'pricing_confidence_low'] },
  ],
  for_sale_note: 'homes for sale are not on the yield on cost frontier: they earn no stabilized income. They are listed under for_sale by margin on cost and profit',
};

vi.mock('../api/planFinancials', async (orig) => ({ ...(await orig<typeof import('../api/planFinancials')>()), fetchPlanFrontier: vi.fn(async () => sample) }));
import { PlanFrontierCard } from './PlanFrontierCard';

describe('Compare plan types (joint optimization, 2026-11-30)', () => {
  it('shows the frontier between most homes and best yield on cost, what is given up, and homes for sale beside it', async () => {
    render(<PlanFrontierCard ogcFid={679911} holdYears={5} />);
    fireEvent.click(screen.getByTestId('plan-frontier-run'));
    await waitFor(() => expect(screen.getByTestId('plan-frontier-headline')).toBeTruthy());
    const head = screen.getByTestId('plan-frontier-headline').textContent!;
    expect(head).toMatch(/Most homes: Apartments \(seed engine\), 60 at 6\.14%/);
    expect(head).toMatch(/Best yield on cost: Garden apartments, 40 homes at 8\.52%/);
    expect(head).toMatch(/20 homes given up for 2\.38% more yield on cost/);
    const table = screen.getByTestId('plan-frontier-table');
    expect(table.querySelector('[data-alt="mf_garden"]')!.getAttribute('data-frontier')).toBe('true');
    expect(table.querySelector('[data-alt="townhomes"]')!.textContent).toMatch(/for sale/);
    expect(table.querySelector('[data-alt="townhomes"]')!.textContent).toMatch(/thin basis: too few new home sales nearby; pricing confidence low/);
    expect(table.querySelector('[data-alt="mf_wrap"]')!.textContent).toMatch(/not drawn: wrap block too small/);
    expect(table.querySelector('[data-alt="mf_garden"]')!.textContent).toMatch(/48 drawn/);
  });
});
