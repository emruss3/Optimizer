import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { usePlanScenario } from './usePlanScenario';

const { rows } = vi.hoisted(() => ({ rows: new Map<string, unknown>() }));
vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: {} } }) },
    from: () => {
      let plan = '', product = '';
      const query = {
        select: () => query, order: () => query,
        eq: (k: string, v: string) => { if (k === 'plan_key') plan = v; return query; },
        is: (k: string) => { if (k === 'plan_key') plan = 'legacy'; else product = 'mf'; return query; },
        not: () => { product = 'sale'; return query; },
        limit: async () => ({ data: [rows.get(plan + product)].filter(Boolean) }),
      };
      return query;
    },
  },
}));

it('loads each revision once and preserves the edited bid when returning to a design', async () => {
  rows.set('Amf', { overrides: { purchasePrice: 12000000 } });
  rows.set('Bmf', { overrides: { purchasePrice: 7000000 } });
  const view = renderHook(({ revision }) => usePlanScenario(1, revision, true), { initialProps: { revision: 'A' } });
  await waitFor(() => expect(view.result.current.rental.purchasePrice).toBe(12000000));
  act(() => view.result.current.setRental({ purchasePrice: 15000000 }));
  view.rerender({ revision: 'B' });
  await waitFor(() => expect(view.result.current.rental.purchasePrice).toBe(7000000));
  view.rerender({ revision: 'A' });
  expect(view.result.current.rental.purchasePrice).toBe(15000000);
});

it('requires explicit selection before applying a legacy parcel scenario', async () => {
  rows.set('legacysale', { overrides: { forSale: { land: 150000 } } });
  const { result } = renderHook(() => usePlanScenario(1, 'C', false));
  await waitFor(() => expect(result.current.restoreLegacy).toBeTypeOf('function'));
  expect(result.current.sale.land).toBeUndefined();
  act(() => result.current.restoreLegacy!());
  expect(result.current.sale.land).toBe(150000);
});

it('associates legacy budget lines with the saved case only and retains the saved aggregate rate', async () => {
  rows.set('splitmf', { current_case: 'Downside', overrides: { Downside: { soft_pct: 0.15 }, budgetLines: { 'soft:Title': 875000 } } });
  const { result } = renderHook(() => usePlanScenario(1, 'split', true));
  await waitFor(() => expect(result.current.current).toBe('Downside'));
  expect(result.current.rental).toEqual({
    Downside: { soft_pct: 0.15 }, budgetLinesByCase: { Downside: { 'soft:Title': { amount: 875000 } } },
  });
});
