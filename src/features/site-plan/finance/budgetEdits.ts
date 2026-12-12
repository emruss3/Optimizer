import type { Overrides } from './FinancialsV5';
import type { ModelKey, ModelResult, ModelValues } from './devModel';
import type { CaseName } from './inputs';
import { SITE_WORK_GROUP, sitePricedSeparately } from './costLedger';

type BudgetKind = 'hard' | 'soft';
type BudgetLine = { amount: number; share?: number };
type Lines = Record<string, BudgetLine>;
export type BudgetEdits = {
  /** Older saves held one split and already included its edits in the saved rates. */
  budgetLines?: Record<string, number>;
  budgetLinesByCase?: Partial<Record<CaseName, Lines>>;
};

/** A legacy split belongs to the saved case. Keep the old model totals until the user edits them. */
export function scopeBudgetLines(o: Overrides, current: CaseName): Overrides {
  if (!o.budgetLines) return o;
  const { budgetLines, ...rest } = o;
  const lines = Object.fromEntries(Object.entries(budgetLines).map(([id, amount]) => [id, { amount }]));
  return { ...rest, budgetLinesByCase: { [current]: lines, ...rest.budgetLinesByCase } };
}

export function activeBudgetLines(o: BudgetEdits, c: CaseName, ledger: { basis: string }): Lines {
  const lines = scopeBudgetLines(o, 'Base case').budgetLinesByCase?.[c] ?? {};
  if (!sitePricedSeparately(ledger)) return lines;
  return Object.fromEntries(Object.entries(lines).filter(([id]) => !id.startsWith(`hard:${SITE_WORK_GROUP}:`)));
}

function updateLines(o: Overrides, c: CaseName, update: (lines: Lines) => void): Overrides {
  const next = { ...scopeBudgetLines(o, 'Base case') };
  const cases = { ...next.budgetLinesByCase };
  const lines = { ...cases[c] };
  update(lines);
  if (Object.keys(lines).length) cases[c] = lines;
  else delete cases[c];
  if (Object.keys(cases).length) next.budgetLinesByCase = cases;
  else delete next.budgetLinesByCase;
  return next;
}

export interface BudgetLineChange {
  id: string;
  amount: number | null;
  share: number;
  previous: number;
  editedAmounts: Record<string, number>;
  total: number;
}

export function editBudgetLine(o: Overrides, c: CaseName, change: BudgetLineChange): Overrides {
  const { id, amount, share, previous, total } = change;
  return updateLines(o, c, lines => {
    if (amount == null) {
      delete lines[id];
      return;
    }
    // A legacy split can differ from the template. Preserve its displayed proportions even
    // when a saved split had to be scaled to fit the available total.
    const visible = Object.entries(change.editedAmounts);
    let remaining = total, free = 1;
    for (const [key] of visible) {
      const line = lines[key];
      if (line?.share == null) continue;
      remaining -= line.amount;
      free -= line.share;
    }
    const original = (dollars: number) => remaining > 0 ? free * dollars / remaining : 0;
    for (const [key, dollars] of visible) {
      if (lines[key]?.share == null) lines[key] = { amount: dollars, share: original(dollars) };
    }
    lines[id] = { amount, share: lines[id]?.share ?? (visible.length && remaining > 0 ? original(previous) : share) };
  });
}

const budgetKind = (key: ModelKey) => key === 'soft_pct' ? 'soft' : key === 'hard_cost_psf' ? 'hard' : null;

export function hasLineEdits(lines: Lines, key: ModelKey) {
  const kind = budgetKind(key);
  return !!kind && Object.keys(lines).some(id => id.startsWith(kind + ':'));
}

/** A direct change or reset of the overall rate replaces this case's corresponding line edits. */
export function editCaseInput(o: Overrides, c: CaseName, key: ModelKey, value?: number): Overrides {
  const kind = budgetKind(key);
  const next = kind ? updateLines(o, c, lines => {
    for (const id of Object.keys(lines)) if (id.startsWith(kind + ':')) delete lines[id];
  }) : { ...o };
  const inputs = { ...o[c] };
  if (value === undefined) delete inputs[key];
  else inputs[key] = value;
  if (Object.keys(inputs).length) next[c] = inputs;
  else delete next[c];
  return next;
}

/** Fixed dollars and remaining share, also used by the worksheet when its gross area changes. */
export function budgetSplit(lines: Lines, kind: BudgetKind) {
  let free = 1, fixed = 0;
  for (const [id, line] of Object.entries(lines)) {
    // Old saves did not retain shares. Their dollar amounts only allocate the already-saved total.
    if (!id.startsWith(kind + ':') || line.share == null) continue;
    free -= line.share;
    fixed += line.amount;
  }
  return { free: free > 1e-12 ? free : 0, fixed };
}

/** Apply dollar edits to the original shares each time. Never feed a derived rate back into the next edit. */
export function budgetRates(v: ModelValues, gsf: number, lines: Lines): ModelValues {
  if (!Object.keys(lines).length) return v;
  function rate(kind: BudgetKind, base: number, denominator: number) {
    if (denominator <= 0) return base;
    const { free, fixed } = budgetSplit(lines, kind);
    return base * free + fixed / denominator;
  }
  const hard_cost_psf = rate('hard', v.hard_cost_psf, gsf);
  const soft_pct = rate('soft', v.soft_pct, gsf * hard_cost_psf + v.sitework);
  return { ...v, hard_cost_psf, soft_pct };
}

/** Dollars for both the screen and the workbook. At a zero basis a rate cannot fund fixed lines. */
export function budgetAmounts(lines: Lines, model: ModelResult): Record<string, number> {
  const amounts: Record<string, number> = {};
  for (const [id, { amount }] of Object.entries(lines)) {
    const basis = id.startsWith('hard:') ? model.program.gsf : model.budget.hard + model.budget.sitework;
    if (basis > 0) amounts[id] = amount;
  }
  return amounts;
}
