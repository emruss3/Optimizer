/**
 * One in-flight promise per key (CAP-4 step 3). A second caller for the same
 * function and arguments, while the first is still open, gets the first
 * promise. When it finishes, the key is dropped, so a later ask runs again.
 */
const calls = new Map<string, Promise<unknown>>();

export function shareCall<T>(key: string, run: () => Promise<T>): Promise<T> {
  const hit = calls.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  const promise = run().finally(() => {
    if (calls.get(key) === promise) calls.delete(key);
  });
  calls.set(key, promise);
  return promise;
}

/** Test hook. */
export function __resetShareCall(): void {
  calls.clear();
}
