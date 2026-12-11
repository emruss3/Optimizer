/**
 * Rows of a tie-out test (NUM-12). One row is one quantity of one plan, read from every view that states it.
 *
 * - `tie`: every view states the same figure. The row fails when one view moves alone.
 * - `knownGap`: the views disagree today and a ledger item owns the fix. The row names the item, and fails when a pinned
 *   figure moves or when the views come to agree, so the item's own change has to turn the row into a `tie`.
 * - `it.todo('<ledger id>: ...')` in the test file: a gap no fixture can measure yet.
 *
 * Owner rule (CLAUDE.md, "max out units"): when two numbers for one plan disagree, the lower one is fixed upward. A gap
 * is never closed by bringing the higher figure down, and a homes tie carries a floor (`atLeast`) so it cannot be kept
 * by lowering every view together.
 */
import { isDeepStrictEqual } from 'node:util';
import { it } from 'vitest';

/** One figure per view, keyed by the view's name as a person would say it ("plan summary", "pricing request"). */
export type Figures = Record<string, unknown>;

const show = (figures: Figures) => Object.entries(figures).map(([view, v]) => `  ${view}: ${JSON.stringify(v) ?? 'undefined'}`).join('\n');
const agree = (figures: Figures) => {
  const values = Object.values(figures);
  return values.every(v => isDeepStrictEqual(v, values[0]));
};
const numbers = (figures: Figures) => Object.values(figures).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

export interface TieOptions {
  /** A count of homes that must not fall: the count the fixture's plan holds today. Raise it when the plan holds more. */
  atLeast?: number;
}

/** Throws unless every view states the same figure (and, with a floor, at least the floor). */
export function checkTie(quantity: string, now: Figures, { atLeast }: TieOptions = {}): void {
  if (Object.keys(now).length < 2) throw new Error(`"${quantity}" names one view; a tie needs at least two.`);
  if (!agree(now)) {
    throw new Error(`"${quantity}" differs between views of one plan:\n${show(now)}\n`
      + 'One view moved alone. Fix the view that is wrong; when a count of homes disagrees, the lower one is fixed upward.');
  }
  const low = numbers(now).find(v => atLeast != null && v < atLeast);
  if (low != null) {
    throw new Error(`"${quantity}" ties at ${low}, below the ${atLeast} this plan holds. Views that agree on fewer homes are not a fix `
      + '(CLAUDE.md, "max out units"): say what limits the count and how many homes it costs, or restore the count.');
  }
}

/** Every view states the same figure for this quantity. */
export function tie(quantity: string, read: () => Figures, options: TieOptions = {}): void {
  it(`ties: ${quantity}`, () => checkTie(quantity, read(), options));
}

export interface KnownGap {
  /** the ledger item that closes the gap, and the items that close with it ("NUM-6 (GP-4, TH-2)") */
  owner: string;
  /** what the owning change does, so the row can be turned into a tie */
  closesWhen: string;
  /** The figures as they stand today, when they are counts read off the plan. Left out for measured quantities that the
   *  grading may move: the row then only holds that the views still disagree. */
  today?: Figures;
  /** The gap closes at the highest figure or above it (homes, stalls): agreeing on less is a failure of its own. */
  closesUpward?: boolean;
  /** For a gap that is a limit, not an equality (a disturbed area larger than the site): true once the limit holds. */
  closed?: (now: Figures) => boolean;
}

/** Throws when a known gap has moved or closed: the owning change turns the row into a tie. */
export function checkKnownGap(quantity: string, gap: KnownGap, now: Figures): void {
  if (gap.today && agree(gap.today)) throw new Error(`"${quantity}" pins figures that agree. A known gap pins a disagreement; use tie().`);
  if (gap.closed ? gap.closed(now) : agree(now)) {
    const high = Math.max(...numbers(gap.today ?? {}));
    const value = numbers(now)[0];
    if (gap.closesUpward && !gap.closed && value != null && Number.isFinite(high) && value < high) {
      throw new Error(`"${quantity}" now agrees at ${value}, below the ${high} one view held:\n${show(now)}\n`
        + `${gap.owner} closes this gap upward. The lower count was accepted; fix the view that was low instead.`);
    }
    throw new Error(`"${quantity}" no longer shows the recorded gap:\n${show(now)}\n`
      + `If this is ${gap.owner}, turn this row into tie() (or a plain expectation for a limit) and record it in docs/SITE_AUDIT_LEDGER.md. (${gap.closesWhen})`);
  }
  if (gap.today && !isDeepStrictEqual(now, gap.today)) {
    throw new Error(`"${quantity}" moved without tying out.\nRecorded:\n${show(gap.today)}\nNow:\n${show(now)}\n`
      + `If this is part of ${gap.owner}, record the new figures here; otherwise one view moved alone. (${gap.closesWhen})`);
  }
}

/** The views disagree today; the named ledger item owns the fix. */
export function knownGap(quantity: string, gap: KnownGap, read: () => Figures): void {
  it(`known gap, ${gap.owner}: ${quantity}`, () => checkKnownGap(quantity, gap, read()));
}
