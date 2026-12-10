// The first apartment layout on the sheet is not the engine's answer yet: the engine draws it in a few seconds and then
// compares it with the design model's and podium layouts through the long-running engine path (fn_mf_ai_design, up to
// 140 s, behind the engine gate). Live audit 12-10, 5525 Mt View Rd: the first layout (44 stalls drawn, none reachable
// from the street) was priced at $9.50M and exported to Excel while that comparison was still queued; it ended 55 s later
// and the sheet said nothing. Until the comparison ends the layout is a placeholder: labelled, not priced, not exported.
import type { MfAiPick } from './generateMfPlan';
import { planFailureCause } from './generateMfPlan';

export type FirstLayoutState =
  /** the comparison is running, or waiting for an engine slot */
  | 'pending'
  /** the comparison did not finish; the layout stays a placeholder until it is retried or the person keeps the layout */
  | 'failed'
  /** the comparison ended and the first layout stayed */
  | 'kept'
  /** the comparison ended and a better layout took the sheet */
  | 'replaced'
  /** the comparison did not finish and the person chose to use the first layout */
  | 'accepted';

export interface FirstLayout {
  /** the plan run the comparison belongs to (SiteWorkspace mfRunSeqRef) */
  run: number;
  state: FirstLayoutState;
  /** what happened, in words for the person at the sheet */
  note: string | null;
}

/** True while the layout on the sheet is a placeholder: nothing prices it and nothing exports it. */
export const isPlaceholderLayout = (f: FirstLayout | null | undefined): boolean => f?.state === 'pending' || f?.state === 'failed';

export const FIRST_LAYOUT_LABEL = 'First layout, not the final plan.';
export const FIRST_LAYOUT_EXPORT_BLOCK = 'This is the first layout, not the final plan. Export opens when the engine finishes comparing it.';

export type CompareOutcome =
  | { kind: 'kept'; note: string }
  | { kind: 'replace'; action: string }
  | { kind: 'failed'; cause: string };

const homesWord = (n: number) => `${n} ${n === 1 ? 'home' : 'homes'}`;

/** What the comparison's answer means for the sheet. */
export function compareOutcome(r: { data: { ai_pick?: MfAiPick } | null; error: { code?: string | null; message?: string } | null }): CompareOutcome {
  if (r.error) return { kind: 'failed', cause: planFailureCause(r.error) };
  const pick = r.data?.ai_pick;
  if (!pick) return { kind: 'failed', cause: 'The engine returned no result for the comparison.' };
  const won = pick.picked;
  if (won !== 'model' && won !== 'podium' && won !== 'engine_alternative') {
    const n = pick.n_model_designs;
    return { kind: 'kept', note: `The engine compared this layout with ${n != null && n > 0 ? `${n} other ${n === 1 ? 'layout' : 'layouts'}` : 'its other layouts'} and kept it. The plan is unchanged.` };
  }
  const homes = pick.winner?.units != null && pick.engine?.units != null && pick.winner.units !== pick.engine.units
    ? `${homesWord(pick.winner.units)} instead of ${pick.engine.units}` : 'fewer design flags, same homes';
  return {
    kind: 'replace',
    action: won === 'podium' ? `A podium layout (parking in a garage): ${homes}`
      : won === 'model' ? `The design model's layout: ${homes}`
      : `Another engine layout: ${homes}`,
  };
}
