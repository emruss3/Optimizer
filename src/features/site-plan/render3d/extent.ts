/** Smallest and largest of a list, by loop: spreading a long list into Math.min / Math.max overflows the call stack
 *  (a large site's grading map is hundreds of thousands of values; 0 Martingale Dr's flood hold has thousands of
 *  vertices). Non-finite values are skipped; an empty list gives [Infinity, -Infinity]. */
export function extent(values: ArrayLike<number> | Iterable<number>): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values as Iterable<number>) { if (!Number.isFinite(v)) continue; if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}
