import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpcMock = vi.fn();
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpcMock(...a) } }));

import { engineRpc, whileEngineBusy, engineQueue, resetEngineGate, isEngineBusy, ENGINE_BUSY_CODE } from './engineGate';
import { fetchSfV1DeepSearch } from './sfV1Plan';

const BUSY = { engine_gate: 'busy', retry_after_s: 4, slots: 1 };

describe('the engine gate (owner, 12-10: "isn\'t ths an issue if we can\'t have 10 people using the site at once?")', () => {
  beforeEach(() => { rpcMock.mockReset(); resetEngineGate(); });

  it('calls the gated entry with the engine function and its arguments, and returns the engine\'s own answer', async () => {
    rpcMock.mockResolvedValueOnce({ data: { status: 'done', lots: 10 }, error: null, status: 200 });
    const r = await engineRpc('fn_sf_v1_plan_app', { p_ogc_fid: 7, p_opt: {} });
    expect(rpcMock).toHaveBeenCalledWith('fn_engine_call', { p_fn: 'fn_sf_v1_plan_app', p_args: { p_ogc_fid: 7, p_opt: {} } });
    expect(r).toEqual({ data: { status: 'done', lots: 10 }, error: null });
  });

  it('stops counting as queued once the engine has taken the request, while the run itself is still going (live audit 12-10)', async () => {
    let finish!: (v: { data: unknown; error: null }) => void;
    const run = new Promise<{ data: unknown; error: null }>(r => { finish = r; });
    let asks = 0;
    const p = whileEngineBusy(() => (++asks === 1 ? Promise.resolve({ data: BUSY, error: null }) : run), { sleep: async () => undefined, startedAfterMs: 400 });
    await vi.waitFor(() => expect(asks).toBe(2));
    expect(engineQueue.waiting()).toBe(1);   // the second ask is out; a "busy" answer would be back at once
    await new Promise(r => setTimeout(r, 500));
    expect(engineQueue.waiting()).toBe(0);   // it was not: the engine is running this plan
    finish({ data: { status: 'done' }, error: null });
    expect((await p).data).toEqual({ status: 'done' });
    expect(engineQueue.waiting()).toBe(0);
  });

  it('waits while the engine is busy, shows as queued meanwhile, then returns the plan', async () => {
    rpcMock
      .mockResolvedValueOnce({ data: BUSY, error: null, status: 200 })
      .mockResolvedValueOnce({ data: BUSY, error: null, status: 200 })
      .mockResolvedValueOnce({ data: { status: 'done' }, error: null, status: 200 });
    const waits: number[] = []; const queuedDuring: number[] = [];
    const seen: number[] = []; const off = engineQueue.subscribe(() => seen.push(engineQueue.waiting()));
    const r = await engineRpc('fn_generate_th_site_plan_v3_app', { p_ogc_fid: 7, p_budget_ms: 12000 },
      { sleep: async ms => { waits.push(ms); queuedDuring.push(engineQueue.waiting()); }, random: () => 0.5 });
    off();
    expect(r.data).toEqual({ status: 'done' });
    expect(rpcMock).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([4000, 4000]);       // the wait the database gave
    expect(queuedDuring).toEqual([1, 1]);      // queued while it waits
    expect(engineQueue.waiting()).toBe(0);     // and not after
    expect(seen).toEqual([1, 0]);
  });

  it('drops only the retired SF search retry and releases its queue entry', async () => {
    vi.useFakeTimers();
    try {
      const answer = { search_id: 'current', done: false, tries_done: 15, tries_total: 15 };
      rpcMock.mockResolvedValueOnce({ data: BUSY }).mockResolvedValueOnce({ data: BUSY }).mockResolvedValue({ data: answer });
      let live = true;
      const old = fetchSfV1DeepSearch(7, {}, 'old', () => live);
      const current = fetchSfV1DeepSearch(9, {}, 'current', () => true);
      await vi.advanceTimersByTimeAsync(0);
      expect(engineQueue.waiting()).toBe(2);
      live = false;
      await vi.advanceTimersByTimeAsync(5_001);
      expect(rpcMock.mock.calls.map(([, args]) => args.p_args.p_search_id)).toEqual(['old', 'current', 'current']);
      expect(await old).toEqual({ data: null, timedOut: false });
      expect(await current).toEqual({ data: answer, timedOut: false });
      expect(engineQueue.waiting()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves an in-flight answer but never queues an obsolete busy reply', async () => {
    const answer = { search_id: 'old', done: true };
    rpcMock.mockResolvedValueOnce({ data: answer }).mockResolvedValueOnce({ data: BUSY }).mockResolvedValue({ data: answer });
    const sleep = vi.fn(async () => {});
    const options = { sleep, retryWhile: () => false };
    const args = { p_ogc_fid: 7, p_opt: {}, p_search_id: 'old' };
    expect(await engineRpc('fn_sf_v1_deep_search', args, options)).toEqual({ data: answer, error: null });
    expect(await engineRpc('fn_sf_v1_deep_search', args, options)).toEqual({ data: null, error: null });
    expect(sleep).not.toHaveBeenCalled();
    expect(engineQueue.waiting()).toBe(0);
  });

  it('gives up with a plain message after the longest wait, and computes nothing more', async () => {
    rpcMock.mockResolvedValue({ data: BUSY, error: null, status: 200 });
    let t = 0;
    const r = await engineRpc('fn_sf_v1_candidates_app', { p_ogc_fid: 7, p_opt: {} }, { sleep: async ms => { t += ms; }, now: () => t, random: () => 0.5, maxMs: 10_000 });
    expect(r.data).toBeNull();
    expect(r.error?.code).toBe(ENGINE_BUSY_CODE);
    expect(r.error?.message).toMatch(/busy/);
    expect(rpcMock).toHaveBeenCalledTimes(4);  // 0 s, 4 s, 8 s, 12 s
    expect(engineQueue.waiting()).toBe(0);
  });

  it('a database without the gate is called directly, from then on without asking for the gate again', async () => {
    rpcMock
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_engine_call' }, status: 404 })
      .mockResolvedValueOnce({ data: { status: 'done' }, error: null, status: 200 })
      .mockResolvedValueOnce({ data: { status: 'done', lots: 3 }, error: null, status: 200 });
    const a = await engineRpc('fn_sf_v1_plan_app', { p_ogc_fid: 7, p_opt: {} });
    const b = await engineRpc('fn_sf_v1_plan_app', { p_ogc_fid: 8, p_opt: {} });
    expect(a.data).toEqual({ status: 'done' });
    expect(b.data).toEqual({ status: 'done', lots: 3 });
    expect(rpcMock.mock.calls.map(c => c[0])).toEqual(['fn_engine_call', 'fn_sf_v1_plan_app', 'fn_sf_v1_plan_app']);
    expect(rpcMock.mock.calls[2]![1]).toEqual({ p_ogc_fid: 8, p_opt: {} });
  });

  it.each([
    [500, '57014', 'canceling statement due to statement timeout in fn_engine_call'],
    [503, 'PGRST003', 'Timed out acquiring a connection for fn_engine_call'],
    [403, '42501', 'permission denied for function fn_engine_call'],
    [404, '', 'Not Found'],
    [404, 'PGRST202', 'Could not find the function public.fn_engine_call_v2'],
    [404, 'PGRST202', 'Could not find the function public.fn_profile called by fn_engine_call'],
    [500, 'PGRST202', 'Could not find the function public.fn_engine_call'],
  ])('preserves %i %s (%s) without retrying directly or disabling the queue', async (status, code, message) => {
    const error = { code, message };
    rpcMock.mockResolvedValueOnce({ data: null, error, status }).mockResolvedValue({ data: { lots: 8 }, error: null });
    expect(await engineRpc('fn_sf_v1_plan_app', { p_ogc_fid: 7 })).toEqual({ data: null, error });
    expect((await engineRpc('fn_sf_v1_plan_app', { p_ogc_fid: 8 })).data).toEqual({ lots: 8 });
    expect(rpcMock.mock.calls.map(c => c[0])).toEqual(['fn_engine_call', 'fn_engine_call']);
  });

  it('does not double a burst of 12 overloaded requests', async () => {
    const error = { code: '53300', message: 'too many connections in fn_engine_call' };
    rpcMock.mockResolvedValue({ data: null, error, status: 503 });
    const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => engineRpc('fn_sf_v1_plan_app', { p_ogc_fid: i })));
    expect(replies.every(r => r.error === error)).toBe(true);
    expect(rpcMock.mock.calls.map(c => c[0])).toEqual(Array(12).fill('fn_engine_call'));
    expect(engineQueue.waiting()).toBe(0);
  });

  it('still recognizes the PostgREST missing wrapper signature', async () => {
    const error = { code: 'PGRST202', message: 'Could not find the function public.fn_engine_call(p_args, p_fn) in the schema cache' };
    rpcMock.mockResolvedValueOnce({ data: null, error, status: 404 }).mockResolvedValueOnce({ data: { lots: 3 }, error: null });
    expect((await engineRpc('fn_sf_v1_plan_app', { p_ogc_fid: 7 })).data).toEqual({ lots: 3 });
    expect(rpcMock.mock.calls.map(c => c[0])).toEqual(['fn_engine_call', 'fn_sf_v1_plan_app']);
  });

  it('an engine error or a statement timeout comes back unchanged, so the long path can still take over', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 });
    const r = await engineRpc('fn_generate_mf_site_plan_v2_app', { p_ogc_fid: 7 });
    expect(r.error?.code).toBe('57014');
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it('a plan is never mistaken for a busy answer', () => {
    expect(isEngineBusy({ status: 'done', lots: 4 })).toBe(false);
    expect(isEngineBusy(null)).toBe(false);
    expect(isEngineBusy(BUSY)).toBe(true);
  });

  it('whileEngineBusy waits between 75% and 125% of the time given, 1 to 30 s', async () => {
    const waits: number[] = [];
    let n = 0;
    await whileEngineBusy(async () => (n++ < 3 ? { data: { engine_gate: 'busy', retry_after_s: [4, 0, 900][n - 1] } as never, error: null } : { data: 1 as never, error: null }),
      { sleep: async ms => { waits.push(ms); }, random: () => 0 });
    expect(waits).toEqual([3000, 750, 22500]);
  });
});
