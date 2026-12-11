// The apartment engine redraws a plan's buildings larger until their floors hold the homes it planned
// (fn_mf_frontage_plan_fitted, release mf_rework_to_fit). When the call has no time left it does not start the redraw
// and says so in the plan: rework_to_fit: {"skipped": "no time left in this call for a redraw"}. Multifamily audit
// 12-10 (MF-3, MAX-6): the stored plan for 468 Ponder Pl carried that line; the page showed 101 homes with 95 fitted
// and no sign a rework was due. The sheet says it now. The home count is never lowered to what the floors hold.
//
// The full fix needs the engine (owner or engine session): it returns {pending: true, target_homes: N} in place of
// `skipped`, with a function that does the rework from a plan on the long-running path. needsRework reads that answer;
// the call itself is not built, so until it is a pending rework is reported on the sheet as not run. The working bar
// has its line for the call ("Reworking the site to fit N homes…", ui/EngineWorkingBar `rework`).

/** `rework_to_fit` as the engine sends it (version rework_to_fit_v2). */
export interface MfReworkToFit {
  version?: string;
  /** the engine did not start the redraw: its reason, in its own words */
  skipped?: string | boolean | null;
  /** the redraw is due in another request (not sent by the engine yet) */
  pending?: boolean | null;
  /** the homes a pending redraw is to fit */
  target_homes?: number | null;
  /** a redraw that ran: the homes planned, what the floors held before and after, and whether the count was held */
  homes_planned?: number | null;
  floor_fit_first_draw?: number | null;
  floor_fit?: number | null;
  held?: boolean | null;
  site_at_limit?: boolean | null;
  note?: string | null;
}

const reworkOf = (plan: unknown): MfReworkToFit | null => {
  const r = (plan as { rework_to_fit?: unknown } | null | undefined)?.rework_to_fit;
  return r && typeof r === 'object' ? (r as MfReworkToFit) : null;
};

/** True when the engine asks for its rework-to-fit in another request, as `needsLeveling` is for the leveling pass. */
export function needsRework(plan: unknown): boolean {
  return reworkOf(plan)?.pending === true;
}

/** The code the warning travels under in the plan's violations (the Checks tab, Code Compliance, a saved plan). */
export const REWORK_TO_FIT_CODE = 'rework-to-fit';

export interface ReworkToFitWarning {
  code: typeof REWORK_TO_FIT_CODE;
  /** skipped: the engine did not start the redraw. pending: it asked for one the app does not run yet. */
  state: 'skipped' | 'pending';
  headline: string;
  detail: string;
  /** headline and detail as one sentence run, for a list of warnings */
  message: string;
}

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
const homesWord = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'home' : 'homes'}`;

/**
 * What the sheet says when the rework-to-fit a plan was due did not run; null when the plan carries no such answer
 * (no rework was due, or it ran). `homes` is the plan's home count as the sheet shows it: it is stated, never changed.
 */
export function reworkToFitWarning(plan: unknown, homes?: number | null): ReworkToFitWarning | null {
  const r = reworkOf(plan);
  if (!r) return null;
  const n = count(homes);
  const stays = n != null ? `The count stays at ${homesWord(n)}.` : 'The home count is not lowered.';
  const warning = (state: ReworkToFitWarning['state'], headline: string, detail: string): ReworkToFitWarning =>
    ({ code: REWORK_TO_FIT_CODE, state, headline, detail, message: `${headline} ${detail}` });
  if (r.pending === true) {
    const target = count(r.target_homes) ?? n;
    return warning('pending', 'Rework to fit has not run.',
      `The engine asked for a redraw of the buildings to fit ${target != null ? homesWord(target) : 'the planned homes'} in a further request, which this version of the app does not make. Until it runs, the floors may hold fewer homes. ${stays}`);
  }
  if (r.skipped == null || r.skipped === false || r.skipped === '') return null;
  const reason = typeof r.skipped === 'string' ? r.skipped.trim().replace(/[.\s]+$/, '') : '';
  return warning('skipped', 'Rework to fit did not run.',
    `${reason ? `The engine reported "${reason}"` : 'The engine skipped it and gave no reason'}, so the buildings were not redrawn to hold ${n == null ? 'every planned home' : n === 1 ? 'the 1 home' : `all ${homesWord(n)}`} and their floors may hold fewer. ${stays}`);
}
