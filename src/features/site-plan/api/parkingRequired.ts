import type { SiteMetrics } from '../../../engine/types';

/** The stalls the code requires: a positive count, or 0 when the plan names the basis for none; null when unknown. */
export function requiredByCode(m: Pick<SiteMetrics, 'stallsRequired' | 'parkingRequiredBasis' | 'parkingStatus'> | null | undefined): number | null {
  if (!m || m.parkingStatus === 'not_evaluated') return null;
  const r = m.stallsRequired;
  if (typeof r !== 'number' || !Number.isFinite(r)) return null;
  if (r > 0) return Math.round(r);
  return r === 0 && m.parkingRequiredBasis ? 0 : null;
}
