import type { EngineBudgetLine } from '../api/planFinancials';

/**
 * A budget never shows a negative cost (owner, 2026-12-11: "Why would we ever have negative costs?").
 *
 * The pro forma (fn_plan_proforma, release proforma_garage_delux_2026-12-11) prices a podium building at the DELUX rate,
 * which already carries DELUX's own garage, then prices each garage level the plan draws on its own line. So the garage
 * is not counted twice it returns a third line, "Garage inside the building rate, taken out", at GSF x -$45.11. That
 * line is a credit against the building line, not a cost. Every page and export that lists budget lines reads them
 * through `foldBudgetCredits`, which folds each credit into the line it credits: one building line at the rate with the
 * garage taken out (about $197 / GSF on 1023 21st Ave N), and the garage levels as positive lines. Every total is the
 * same to the cent; only the negative line is gone.
 *
 * A negative line that credits nothing this can find is kept as given and named in `issues`, so a page can list it as
 * budget evidence to verify rather than hide it.
 */
export interface ShownBudgetLine extends EngineBudgetLine {
  /** the engine's line before credits were folded into it */
  gross?: EngineBudgetLine;
  /** the engine's credit lines folded into this one */
  credits?: EngineBudgetLine[];
  /** what was folded, in words, for a note under the line */
  note?: string;
}

export interface BudgetFold {
  /** the lines to show: credits folded in, the engine's order kept, nothing negative unless it is unmatched */
  lines: ShownBudgetLine[];
  /** each credit and the line it was folded into */
  folded: Array<{ credit: EngineBudgetLine; into: EngineBudgetLine }>;
  /** negative lines with no line they credit: shown as given */
  unmatched: EngineBudgetLine[];
  /** one sentence per unmatched negative line, for the page's budget evidence */
  issues: string[];
}

const negative = (row: EngineBudgetLine) => typeof row.amount === 'number' && Number.isFinite(row.amount) && row.amount < 0;
const positive = (row: EngineBudgetLine) => typeof row.amount === 'number' && Number.isFinite(row.amount) && row.amount > 0;
/** the pro forma's building line, vertical or all in */
const isBuildingLine = (row: EngineBudgetLine) =>
  ['vertical', 'all-in'].includes(row.category ?? '')
  || /^(Building hard cost\b|Vertical construction\b|Hard cost\b)/i.test(row.line)
  || /^(hard_cost_psf|vertical_psf)\b/.test(row.input ?? '');
/** the garage DELUX's podium rate carries, taken out because the garage is priced level by level */
export const isGarageTakeOut = (row: EngineBudgetLine) =>
  row.input === 'garage_in_building_rate' || /^Garage inside the building rate/i.test(row.line);

const money = (n: number) => `$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const whole = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
const perUnit = (row: EngineBudgetLine) => {
  const unit = (row.qty_unit ?? '').trim();
  return unit === 'GSF' ? ' / GSF' : unit ? ` / ${unit}` : '';
};
const sameQty = (a: EngineBudgetLine, b: EngineBudgetLine) =>
  a.qty != null && b.qty != null && a.qty > 0 && Math.abs(a.qty - b.qty) < 1e-6 && (a.qty_unit ?? '').trim() === (b.qty_unit ?? '').trim();

/** The line a negative line credits, or undefined: the building line for the garage take-out, else a positive line of
 *  the same quantity and unit that the credit does not take below zero. */
function creditedLine(credit: EngineBudgetLine, rows: ReadonlyArray<EngineBudgetLine>, net: Map<EngineBudgetLine, number>) {
  const room = (row: EngineBudgetLine) => (net.get(row) ?? 0) + (credit.amount as number) >= 0;
  const candidates = rows.filter(row => row !== credit && positive(row) && room(row));
  if (isGarageTakeOut(credit)) return candidates.find(row => isBuildingLine(row) && sameQty(row, credit)) ?? candidates.find(isBuildingLine);
  return candidates.find(row => sameQty(row, credit));
}

function label(into: EngineBudgetLine, credits: EngineBudgetLine[]): string {
  if (credits.every(isGarageTakeOut)) {
    const m = /^Building hard cost\b(.*)$/i.exec(into.line);
    return m ? `Building hard cost, garage priced by level below${m[1]}` : `${into.line}, garage priced by level below`;
  }
  return `${into.line}, net of ${credits.map(c => c.line.charAt(0).toLowerCase() + c.line.slice(1)).join(' and ')}`;
}

function note(into: EngineBudgetLine, credits: EngineBudgetLine[]): string {
  const garage = credits.filter(isGarageTakeOut);
  const rest = credits.filter(c => !isGarageTakeOut(c));
  const parts: string[] = [];
  if (garage.length) {
    const rate = garage.reduce((t, c) => t + (c.rate ?? (c.qty ? (c.amount as number) / c.qty : 0)), 0);
    const gross = into.rate ?? (into.qty ? (into.amount as number) / into.qty : null);
    parts.push(`DELUX's garage (${money(rate)}${perUnit(garage[0]!)}) is taken out of the podium rate${gross != null ? ` (${money(gross)}${perUnit(into)})` : ''} and priced level by level instead, so the garage is counted once.`);
  }
  for (const c of rest) parts.push(`${c.line} (${whole(c.amount as number)}) is a credit against this line and is netted into it.`);
  return parts.join(' ');
}

export function foldBudgetCredits(budget: ReadonlyArray<EngineBudgetLine> | null | undefined): BudgetFold {
  const rows = [...(budget ?? [])];
  const net = new Map<EngineBudgetLine, number>(rows.filter(positive).map(row => [row, row.amount as number]));
  const into = new Map<EngineBudgetLine, EngineBudgetLine[]>();
  const folded: BudgetFold['folded'] = [];
  const unmatched: EngineBudgetLine[] = [];
  for (const row of rows.filter(negative)) {
    const target = creditedLine(row, rows, net);
    if (!target) { unmatched.push(row); continue; }
    net.set(target, (net.get(target) ?? 0) + (row.amount as number));
    into.set(target, [...(into.get(target) ?? []), row]);
    folded.push({ credit: row, into: target });
  }
  const credited = new Set(folded.map(f => f.credit));
  const lines = rows.flatMap<ShownBudgetLine>(row => {
    if (credited.has(row)) return [];
    const credits = into.get(row);
    if (!credits) return [row];
    // the amount is the engine's lines added, so totals hold to the cent; the rate is what that amount is over the quantity
    const amount = credits.reduce((t, c) => t + (c.amount as number), row.amount as number);
    const rate = row.qty && row.qty > 0 ? amount / row.qty : row.rate;
    return [{ ...row, line: label(row, credits), amount, ...(rate != null ? { rate } : {}), gross: row, credits, note: note(row, credits) }];
  });
  const issues = unmatched.map(row =>
    `A negative budget line credits no line it could be netted into and is shown as given: ${row.line} (-${whole(row.amount as number)}).`);
  return { lines, folded, unmatched, issues };
}
