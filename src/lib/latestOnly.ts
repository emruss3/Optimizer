/**
 * Only the newest request may act (map page brief 12-01, item 1): click parcel A, then B; if A's lookup returns after
 * B's, A must not replace B. Each `next()` returns a check that stays true only until the next request starts.
 */
export function latestOnly() {
  let seq = 0;
  return {
    next(): () => boolean {
      const mine = ++seq;
      return () => mine === seq;
    },
  };
}
