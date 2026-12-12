// The gated entry to the heavy plan engines (capacity strategy, docs/operations/capacity-strategy-2026-12-10.md).
// 2026-12-10: ten sessions generating plans at once filled the database; sign-in returned 504 and the map lost tiles
// (owner: "isn't ths an issue if we can't have 10 people using the site at once?"). The database now lets a set number of
// heavy plan runs go at once (fn_engine_call, training.ai_config engine_gate). With every slot taken it answers at once
// with {engine_gate:'busy', retry_after_s} and computes nothing; the call here waits that long and asks again, and the
// working bar says the plan is queued. Only a confirmed missing wrapper on an older database allows a direct call.
import { supabase } from '../../../lib/supabase';

export interface EngineBusy { engine_gate: 'busy'; retry_after_s?: number }
export const isEngineBusy = (d: unknown): d is EngineBusy =>
  !!d && typeof d === 'object' && (d as { engine_gate?: unknown }).engine_gate === 'busy';

/** A queued plan gives up after this long, with ENGINE_BUSY_CODE as the error's code. */
export const ENGINE_QUEUE_MAX_MS = 180_000;
export const ENGINE_BUSY_CODE = 'ENGINE_BUSY';
export const ENGINE_BUSY_MESSAGE = 'The plan engine is busy with other plans and this one did not start within 3 minutes. Try again shortly.';

export interface EngineError { code?: string | null; message: string; status?: number }
export interface EngineResult<T> { data: T | null; error: EngineError | null }

// how many of this page's engine calls are waiting for a slot; the working bar reads it
let waiting = 0;
const listeners = new Set<() => void>();
const setWaiting = (n: number) => { if (n !== waiting) { waiting = n; listeners.forEach(l => l()); } };
export const engineQueue = {
  subscribe(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; },
  waiting: (): number => waiting,
};

export interface BusyWaitOptions {
  maxMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
  startedAfterMs?: number;
  /** For unshared work only. A retired caller discards the empty result without retrying. */
  retryWhile?: () => boolean;
}
/** A "busy" answer comes back at once (the gate computes nothing; 1.2 s through the long-running path on the live site,
 *  audit 12-10). An ask still open after this long has its engine slot and is running: it no longer counts as queued.
 *  Live audit 12-10: the bar must say what the engine is doing. */
export const ENGINE_STARTED_AFTER_MS = 3000;
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Runs `call`; while the engine answers "busy", waits the time it was given (±25%, so queued pages do not ask together)
 *  and asks again. Past `maxMs` the result is an ENGINE_BUSY error. Anything else comes back unchanged. */
export async function whileEngineBusy<T>(call: () => PromiseLike<EngineResult<T>>, opts: BusyWaitOptions = {}): Promise<EngineResult<T>> {
  const now = opts.now ?? Date.now, sleep = opts.sleep ?? pause, random = opts.random ?? Math.random;
  const t0 = now();
  let queued = false;
  const release = () => { if (queued) { queued = false; setWaiting(Math.max(0, waiting - 1)); } };
  try {
    for (;;) {
      // after a wait, the next ask either comes straight back "busy" or has started: then the queue is behind it
      const started = queued ? setTimeout(release, opts.startedAfterMs ?? ENGINE_STARTED_AFTER_MS) : null;
      const r = await call();
      if (started != null) clearTimeout(started);
      if (r.error || !isEngineBusy(r.data)) return r;
      if (opts.retryWhile?.() === false) return { data: null, error: null };
      if (now() - t0 >= (opts.maxMs ?? ENGINE_QUEUE_MAX_MS)) return { data: null, error: { code: ENGINE_BUSY_CODE, message: ENGINE_BUSY_MESSAGE } };
      if (!queued) { queued = true; setWaiting(waiting + 1); }
      const s = Number((r.data as EngineBusy).retry_after_s);
      await sleep(Math.round(1000 * Math.min(Math.max(Number.isFinite(s) ? s : 4, 1), 30) * (0.75 + 0.5 * random())));
      if (opts.retryWhile?.() === false) return { data: null, error: null };
    }
  } finally {
    release();
  }
}

// set once this page has seen a database without the gate; later calls go straight to the engine function
let gateMissing = false;
/** For tests. */
export function resetEngineGate(): void { gateMissing = false; setWaiting(0); }

const noGate = (r: { error: unknown; status?: number }): boolean => {
  const e = r.error as { code?: unknown; message?: unknown } | null;
  // The wrapper can name itself in timeouts and SQL errors. A proxy or the
  // wrapped function can also return 404. None warrants repeating the work
  // directly, much less sending every later plan on this page past the queue.
  return (r.status === 404 || r.status === undefined) && e?.code === 'PGRST202' &&
    /^Could not find the function public\.fn_engine_call(?:\(|$)/i.test(String(e.message ?? ''));
};

/** One of the gated plan engines (fn_generate_mf_site_plan_v2_app, fn_mf_level_site_app, fn_generate_th_site_plan_v3_app,
 *  fn_generate_th_site_plan_v3_app_opt, fn_sf_v1_plan_app, fn_sf_v1_candidates_app, fn_sf_v1_deep_search), with the
 *  arguments it takes when called directly. The answer is the function's own. */
export async function engineRpc<T>(fn: string, args: Record<string, unknown>, opts: BusyWaitOptions = {}): Promise<EngineResult<T>> {
  if (!supabase) return { data: null, error: { message: 'the plan service is not configured' } };
  const client = supabase;
  const direct = async (): Promise<EngineResult<T>> => {
    const r = await client.rpc(fn, args);
    return { data: (r.data ?? null) as T | null, error: (r.error ?? null) as EngineError | null };
  };
  return whileEngineBusy<T>(async () => {
    if (gateMissing) return direct();
    const r = await client.rpc('fn_engine_call', { p_fn: fn, p_args: args });
    if (noGate(r as { error: unknown; status?: number })) { gateMissing = true; return direct(); }
    return { data: (r.data ?? null) as T | null, error: (r.error ?? null) as EngineError | null };
  }, opts);
}
