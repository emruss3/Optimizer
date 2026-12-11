/**
 * The plan's homes from an engine metrics record: `units`, the count the plan draws and the header states, else the
 * legacy name `units_est` that older generators (mf_max_gsf_v1, the v2 plan) report it under. Never `units_est` over
 * `units`: on the seed-family generators `units_est` is the program estimate before the layout (1011 21st Ave N,
 * 2026-12-11: `units` 127, `units_est` 72), and a saved scheme read that way showed "72 u" beside a header of 127 and
 * was priced on 72 homes.
 */
export function planHomesOf(metrics: Record<string, unknown> | null | undefined): number | null {
  if (!metrics) return null;
  for (const v of [metrics.units, metrics.units_est]) {
    const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (Number.isFinite(x)) return x;
  }
  return null;
}
