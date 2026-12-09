/**
 * One more try for a planner call that ran out of time.
 *
 * On 2026-11-24 the database (a 280 MB cache for 5 GB of data, 82% cache hits)
 * answered a parcel nobody had opened recently in 9 to 23 s, past the API's
 * statement timeout, while the same call a moment later answered in about a
 * second because the first attempt had warmed the cache. A statement timeout
 * (57014), or a gateway that could not reach the database (PGRST002, 503,
 * 504), is therefore worth one more attempt after a short pause. A refusal
 * or a bad argument is not: it is returned at once.
 */
export interface RpcError { code?: string; message?: string; status?: number }
export interface RpcResult<T> { data: T | null; error: RpcError | null }

export function isRetryableRpcError(error: RpcError | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '57014' || error.code === 'PGRST002') return true;
  if (error.status === 503 || error.status === 504) return true;
  return /statement timeout|schema cache/i.test(error.message ?? '');
}

export async function withRpcRetry<T>(
  call: () => PromiseLike<RpcResult<T>>,
  opts: { label?: string; waitMs?: number; sleep?: (ms: number) => Promise<void>; signal?: AbortSignal } = {},
): Promise<RpcResult<T>> {
  opts.signal?.throwIfAborted();
  const first = await call();
  opts.signal?.throwIfAborted();
  if (!isRetryableRpcError(first.error)) return first;
  if (opts.label) console.info(`[${opts.label}] ${first.error?.message ?? 'timed out'}; trying once more`);
  const ms = opts.waitMs ?? 1500;
  if (opts.sleep) await opts.sleep(ms);
  else await retryPause(ms, opts.signal);
  opts.signal?.throwIfAborted();
  const second = await call();
  opts.signal?.throwIfAborted();
  return second;
}

function retryPause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Bound an entire read, including any retry, and cancel its HTTP work when the caller moves on. */
export async function withRpcDeadline<T>(
  run: (signal: AbortSignal) => PromiseLike<T>,
  timeoutMs: number,
  timeoutMessage: string,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', cancel, { once: true });
  const deadline = setTimeout(() => controller.abort(new Error(timeoutMessage)), timeoutMs);
  let onAbort: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    onAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([cancelled, run(controller.signal)]);
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', cancel);
    controller.signal.removeEventListener('abort', onAbort);
  }
}
