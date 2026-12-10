/** Maximum whole-dollar offer with nonnegative surplus at the selected hurdle.
 * Null means the target cannot be met or the model lacks usable inputs. */
export function solveLand(surplus: (land: number) => number): number | null {
  const free = surplus(0);
  if (!Number.isFinite(free) || free < 0) return null;
  if (free === 0) return 0;
  let low = 0, high = Math.max(1, Math.ceil(free));
  let remaining = surplus(high);
  while (Number.isFinite(remaining) && remaining >= 0 && Number.isSafeInteger(high * 2)) {
    low = high;
    high *= 2;
    remaining = surplus(high);
  }
  if (!Number.isFinite(remaining) || remaining >= 0) return null;
  // Costs are nearly linear in land. Probe the interpolated dollar first and
  // verify the next dollar against the model before falling back to bisection.
  const estimate = Math.floor(high * (free / (free - remaining)));
  if (estimate >= low && estimate < high && surplus(estimate) >= 0 && surplus(estimate + 1) < 0) return estimate;
  while (high - low > 1) {
    const mid = low + Math.floor((high - low) / 2);
    const balance = surplus(mid);
    if (!Number.isFinite(balance)) return null;
    if (balance >= 0) low = mid;
    else high = mid;
  }
  return low;
}

export type LandTerms = { purchasePrice?: number | undefined; askingPrice?: number | undefined };
export const landBasisLabel = (manual: boolean, ask?: number) =>
  manual ? 'Locked purchase price' : ask != null ? 'Seller asking price' : 'Design-supported estimate';

/**
 * Which land basis a set of returns uses, in the same few words on every surface that shows them (site audit
 * 12-10, NUM-2: the headline yield and IRR assumed $0 land while the engine's panel on the same page carried
 * $27.25M, and only the Financials tab said so). Null when the model did not report a land figure.
 */
export function returnsLandBasis(land: number | null | undefined): string | null {
  if (land == null || !Number.isFinite(land)) return null;
  const whole = Math.round(land);
  if (whole <= 0) return 'at $0 land';
  return `with ${whole >= 1e6 ? `$${(whole / 1e6).toFixed(2)}M` : `$${whole.toLocaleString('en-US')}`} land`;
}
/** The same words as the tail of a line, "; returns at $0 land", and nothing when the land figure is unknown, so a workbook or deck line never prints "null" */
export const returnsLandClause = (land: number | null | undefined): string => { const basis = returnsLandBasis(land); return basis ? `; returns ${basis}` : ''; };
