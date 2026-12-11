import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INPUT_EDIT_MS, PLAN_SETTLE_MS, usePlanPricing } from './usePlanPricing';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../../lib/publicPlannerDb', () => ({ publicPlannerDb: { rpc } }));

type Props = Parameters<typeof usePlanPricing>[0];
const options = { hold_years: 5, refinance: true, use_market_stats: true };
// 2400 W Heiman (site audit 12-10, tie-out 9): the 10-home layout the engine drew first, the 43-lot plan that replaced it
const first: Props = { ogcFid: 550510, revision: 'rev-10-homes', sheet: { kind: 'sf', units: 10, siteAcres: 13.18, streetFt: 400 },
  options, designState: 'ready', wanted: true, planFinal: false, takeoffReady: false };
const lots43 = { kind: 'sf' as const, units: 43, siteAcres: 13.18, streetFt: 2122 };
const final: Props = { ...first, revision: 'rev-43-lots', sheet: lots43 };
const measured: Props = { ...final, sheet: { ...lots43, retainingWallSf: 1252, siteTakeoff: { pave_sf: 86194 } }, planFinal: true, takeoffReady: true };

const sent = (name: string) => rpc.mock.calls.filter(([fn]) => fn === name).map(([, args]) => args as { p_plan: { n_homes: number; metrics: Record<string, number> }; p_opt: Record<string, unknown> });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('a plan is priced once, when it is final and its takeoff is in', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rpc.mockReset().mockImplementation((name: string) => ({
      abortSignal: async () => ({ data: name === 'fn_plan_financials_app' ? { available: true, units: 43 } : { available: true }, error: null, status: 200 }),
    }));
  });
  afterEach(() => vi.useRealTimers());

  it('sends one pricing call for a plan followed by its takeoff, and shows pricing until then', async () => {
    const view = renderHook((p: Props) => usePlanPricing(p), { initialProps: { ...final, planFinal: true } });
    await wait(PLAN_SETTLE_MS * 4);
    // the plan is on the sheet and the engine is done, but its takeoff is still being measured
    expect(rpc).not.toHaveBeenCalled();
    expect(view.result.current.financialsCurrent.status).toBe('loading');
    view.rerender(measured);
    await wait(PLAN_SETTLE_MS - 1);
    expect(rpc).not.toHaveBeenCalled();
    await wait(1);
    expect(sent('fn_plan_financials_app')).toHaveLength(1);
    expect(sent('fn_plan_financials_app')[0]!.p_plan.metrics).toMatchObject({ retaining_wall_sf: 1252, pave_sf: 86194 });
    await wait(PLAN_SETTLE_MS * 4);
    expect(view.result.current.financialsCurrent).toMatchObject({ status: 'done', data: { available: true } });
    expect(sent('fn_plan_financials_app')).toHaveLength(1);
    expect(sent('fn_plan_land_value_app')).toHaveLength(1);
  });

  it('sends nothing for a plan that is replaced before it settles', async () => {
    // the first layout is on the sheet while the engine is still comparing layouts
    const view = renderHook((p: Props) => usePlanPricing(p), { initialProps: first });
    await wait(PLAN_SETTLE_MS * 4);
    // its takeoff lands while the engine is placing the better layout
    view.rerender({ ...first, sheet: { ...first.sheet!, retainingWallSf: 46.6 }, takeoffReady: true });
    await wait(PLAN_SETTLE_MS * 4);
    expect(view.result.current.financialsCurrent.status).toBe('loading');
    // the 43-lot plan replaces it; the engine finishes, then the homes and the takeoff arrive
    view.rerender(final);
    await wait(PLAN_SETTLE_MS * 4);
    view.rerender({ ...final, planFinal: true });
    await wait(PLAN_SETTLE_MS * 4);
    expect(rpc).not.toHaveBeenCalled();
    view.rerender(measured);
    await wait(PLAN_SETTLE_MS * 4);
    expect(sent('fn_plan_financials_app').map(c => c.p_plan.n_homes)).toEqual([43]);
    expect(sent('fn_plan_land_value_app').map(c => c.p_plan.n_homes)).toEqual([43]);
  });

  it('does not send a plan that is final for a moment and then moves again', async () => {
    const view = renderHook((p: Props) => usePlanPricing(p), { initialProps: { ...first, planFinal: true, takeoffReady: true } });
    await wait(PLAN_SETTLE_MS - 1);
    view.rerender(measured);
    await wait(PLAN_SETTLE_MS * 4);
    expect(sent('fn_plan_financials_app').map(c => c.p_plan.n_homes)).toEqual([43]);
  });

  it('prices once more, promptly, when the user edits a pricing input', async () => {
    const view = renderHook((p: Props) => usePlanPricing(p), { initialProps: measured });
    await wait(PLAN_SETTLE_MS * 4);
    expect(sent('fn_plan_financials_app')).toHaveLength(1);
    view.rerender({ ...measured, options: { ...options, hold_years: 7 } });
    expect(view.result.current.financialsCurrent.status).toBe('loading');
    await wait(INPUT_EDIT_MS);
    expect(sent('fn_plan_financials_app').map(c => c.p_opt.hold_years)).toEqual([5, 7]);
    await wait(PLAN_SETTLE_MS * 4);
    expect(sent('fn_plan_financials_app')).toHaveLength(2);
    expect(sent('fn_plan_land_value_app').map(c => c.p_opt.hold_years)).toEqual([5, 7]);
    // the sheet rebuilt with the same quantities is the same plan: nothing more is sent
    view.rerender({ ...measured, sheet: { ...measured.sheet! }, options: { ...options, hold_years: 7 } });
    await wait(PLAN_SETTLE_MS * 4);
    expect(rpc).toHaveBeenCalledTimes(4);
  });

  it('prices an input edit on a plan already priced without waiting for the engine, which has started work again', async () => {
    const view = renderHook((p: Props) => usePlanPricing(p), { initialProps: measured });
    await wait(PLAN_SETTLE_MS * 4);
    expect(sent('fn_plan_financials_app')).toHaveLength(1);
    // the user asks for the comparison again: the engine works on, the plan and its figures stay on the sheet
    view.rerender({ ...measured, planFinal: false });
    await wait(PLAN_SETTLE_MS * 4);
    expect(view.result.current.financialsCurrent.status).toBe('done');
    expect(sent('fn_plan_financials_app')).toHaveLength(1);
    view.rerender({ ...measured, planFinal: false, options: { ...options, hold_years: 7 } });
    await wait(INPUT_EDIT_MS);
    expect(sent('fn_plan_financials_app').map(c => c.p_opt.hold_years)).toEqual([5, 7]);
    await wait(PLAN_SETTLE_MS * 4);
    expect(view.result.current.financialsCurrent).toMatchObject({ status: 'done', data: { available: true } });
  });

  it('does not take a plan whose pricing a redraw cut short for an input edit: it waits for the engine like any plan', async () => {
    // the first pricing never answers; the engine draws again, and the same plan comes back while it compares layouts
    rpc.mockImplementation(() => ({ abortSignal: () => new Promise(() => undefined) }));
    const view = renderHook((p: Props) => usePlanPricing(p), { initialProps: measured });
    await wait(PLAN_SETTLE_MS);
    expect(sent('fn_plan_financials_app')).toHaveLength(1);
    view.rerender({ ...measured, designState: 'drawing', planFinal: false });
    await wait(PLAN_SETTLE_MS);
    view.rerender({ ...measured, planFinal: false });
    await wait(PLAN_SETTLE_MS * 4);
    expect(view.result.current.financialsCurrent.status).toBe('loading');
    expect(sent('fn_plan_financials_app')).toHaveLength(1);
    view.rerender(measured);
    await wait(PLAN_SETTLE_MS);
    expect(sent('fn_plan_financials_app')).toHaveLength(2);
  });
});
