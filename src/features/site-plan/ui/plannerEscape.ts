/**
 * What Escape does in the planner, and when leaving it asks first (audit 12-10: Escape closed the whole planner and
 * returned to the map with a draft plan on the sheet, and reopening "does not restore the exact drawing you last
 * had open").
 */

/** A panel or dialog the workspace opens over the plan, top one first. */
export interface EscapeLayer {
  open: boolean;
  close: () => void;
}

/** A small panel that closes itself on Escape (the AI editor, a menu): the workspace leaves the key to it. */
export const SELF_CLOSING_ON_ESCAPE = '[data-escape-self], [role="menu"]';

/**
 * Escape closes the top open panel or dialog only. With nothing open it is a request to leave, which asks first
 * when the plan on the sheet is a draft. Returns what was done, for the caller and the tests.
 */
export function plannerEscape(a: {
  /** a small panel that closes itself on this same key is open */
  selfClosingOpen: boolean;
  /** the workspace's own panels and dialogs, top one first */
  layers: EscapeLayer[];
  leave: () => void;
}): 'left-to-panel' | 'closed-panel' | 'asked-to-leave' {
  if (a.selfClosingOpen) return 'left-to-panel';
  const top = a.layers.find(l => l.open);
  if (top) { top.close(); return 'closed-panel'; }
  a.leave();
  return 'asked-to-leave';
}

/** Leaving asks first when a plan is on the sheet and it is not a saved version: the header reads "Draft". */
export function leavingAsksFirst(saved: boolean | null): boolean {
  return saved === false;
}
