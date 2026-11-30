/**
 * What the multifamily generator actually drew, named separately from the
 * plan-pattern layer's recommendation (535 Main audit, 2026-11-30):
 * fn_plan_pattern can say "Texas wrap · generator follows this" while the
 * sheet is podium_v1. Reuse the drawn/suggested split PlanPatternPanel
 * already has for by-right SF plans.
 */
import { patternLabel } from './planPattern';

export type MfDrawnChip = {
  label: string;
  source: string;
  chip: string;
};

/** Pattern keys the garage products correspond to. */
export const MF_GARAGE_PATTERN = {
  podium: 'podium_tower',
  wrap: 'wrap_garage_courtyard',
} as const;

export type MfGarageProduct = 'podium' | 'wrap' | 'surface' | 'unknown';

/** Classify the drawn garage product from generator + parking strategy. */
export function mfGarageProductOf(
  generatorVersion: string | null | undefined,
  parkingStrategy: string | null | undefined,
): MfGarageProduct {
  const g = (generatorVersion ?? '').toLowerCase();
  const s = (parkingStrategy ?? '').toLowerCase();
  if (g.includes('podium') || s.includes('podium')) return 'podium';
  if (g.includes('wrap') || s.includes('wrap')) return 'wrap';
  if (s.includes('surface') || s.includes('rear_field') || s.includes('side_rows') || s.includes('end_rows')) {
    return 'surface';
  }
  return 'unknown';
}

/** Deal-language label for a drawn MF product. */
export function mfDrawnProductLabel(
  product: MfGarageProduct,
  opts: { units?: number | null; stories?: number | null; residentialLevels?: number | null; podiumLevels?: number | null } = {},
): string {
  const units = opts.units != null && opts.units > 0 ? Math.round(opts.units) : null;
  const homes = units != null ? `${units} apartment${units === 1 ? '' : 's'}` : null;
  if (product === 'podium') {
    const res = opts.residentialLevels != null && opts.residentialLevels > 0 ? Math.round(opts.residentialLevels) : null;
    const pod = opts.podiumLevels != null && opts.podiumLevels > 0 ? Math.round(opts.podiumLevels) : 1;
    const over = res != null ? `${res}-over-${pod} podium` : (opts.stories != null && opts.stories > 0
      ? `${Math.round(opts.stories)}-story podium`
      : 'Podium garage');
    return homes ? `${over} · ${homes}` : over;
  }
  if (product === 'wrap') {
    const wrap = patternLabel(MF_GARAGE_PATTERN.wrap);
    return homes ? `${wrap} · ${homes}` : wrap;
  }
  if (product === 'surface') {
    return homes ? `Surface parking · ${homes}` : 'Surface parking';
  }
  return homes ? `Multifamily plan · ${homes}` : 'Multifamily plan';
}

/**
 * When the pattern layer and the drawn plan disagree (or we know what was
 * drawn), return the PlanPatternPanel `drawn` prop. Null when there is no MF
 * plan on the sheet to name.
 */
export function mfPlanDrawn(opts: {
  generatorVersion?: string | null;
  parkingStrategy?: string | null;
  patternKey?: string | null;
  units?: number | null;
  stories?: number | null;
  residentialLevels?: number | null;
  podiumLevels?: number | null;
}): MfDrawnChip | null {
  const product = mfGarageProductOf(opts.generatorVersion, opts.parkingStrategy);
  if (product === 'unknown' && !opts.generatorVersion) return null;

  const label = mfDrawnProductLabel(product, opts);
  const source = opts.generatorVersion
    ? `the multifamily generator (${opts.generatorVersion})`
    : 'the multifamily generator';

  const suggested = (opts.patternKey ?? '').toLowerCase();
  const drawnMatchesSuggested =
    (product === 'wrap' && suggested.includes('wrap'))
    || (product === 'podium' && suggested.includes('podium'))
    || (product === 'surface' && (suggested.includes('bar_on_frontage') || suggested.includes('court_scheme')));

  if (opts.patternKey && !drawnMatchesSuggested && product !== 'unknown') {
    return {
      label,
      source,
      chip: 'drawn · differs from pattern',
    };
  }
  if (product === 'podium' || product === 'wrap') {
    return {
      label,
      source,
      chip: 'drawn by generator',
    };
  }
  // Surface / unknown: still name what is on the sheet so the pattern layer
  // cannot claim "generator follows this" over a mismatched product.
  if (opts.generatorVersion) {
    return { label, source, chip: 'drawn by generator' };
  }
  return null;
}

/**
 * Whether a garage-product override can be requested on the verified server
 * path. Today the dispatcher chooses podium/wrap internally; the UI must not
 * look like a working control until an RPC accepts the choice.
 */
export function mfGarageProductOverride(opts: {
  /** True when a compiled multifamily context is bound. */
  hasContext: boolean;
  /** True when the live server path accepts p_garage_product (or equivalent). */
  serverAcceptsOverride?: boolean;
}): { allowed: boolean; reason: string | null } {
  if (!opts.hasContext) {
    return { allowed: false, reason: 'No compiled multifamily context — garage product cannot be chosen yet.' };
  }
  if (!opts.serverAcceptsOverride) {
    return {
      allowed: false,
      reason: 'Server path does not yet accept a garage-product override; drawn product follows the generator.',
    };
  }
  return { allowed: true, reason: null };
}
