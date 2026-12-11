/**
 * Financial impact beside the plan (proforma workspace reorganization, 2026-12-01): the plan on the sheet against
 * the last saved version of it, both priced by the same engine model (fn_plan_financials_app) under the same
 * options. Nothing here prices anything: it compares two results the engine returned.
 *
 * Rules (handoff): a delta needs a real saved baseline priced under the same assumptions; percentage metrics move
 * in percentage points; a metric the model does not report is "Not modeled", never a placeholder figure.
 */
import { pct, usd, type FinancialsOptions, type FinancialsResult } from './planFinancials';

/** The plan as the proforma reads it (SiteWorkspace financialsSheet). */
export type FinancialsSheet = { kind: 'mf' | 'sf' | 'th'; units?: number | null } & Record<string, unknown>;

/** A saved plan, kept as the proforma reads it, so it can be priced again under today's options. */
export interface ImpactBaseline {
  parcel: string;
  name: string;
  savedAt: string;
  revision: string | null;
  sheet: FinancialsSheet;
}

export type ImpactTone = 'better' | 'worse' | 'same' | null;
export interface ImpactRow {
  key: 'cost' | 'noi' | 'yoc' | 'land';
  label: string;
  current: string;
  delta: string | null;
  tone: ImpactTone;
  /** says why a row has no figure */
  note?: string;
}

const EPS: Record<ImpactRow['key'], number> = { cost: 500, noi: 50, yoc: 0.00005, land: 1 };

function signed(v: number, fmt: (x: number) => string): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v))}`;
}

/** One row: the current figure, and the change against the saved one when both exist. */
function row(key: ImpactRow['key'], label: string, now: number | null | undefined, then: number | null | undefined, higherIsBetter: boolean, money: boolean): ImpactRow {
  const has = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
  // a rate reads to two decimals, as the KPI strip and the pro forma print it: one figure, not 4.09% beside 4.1%
  // (1011 21st Ave N, 12-11)
  const current = has(now) ? (money ? usd(now, true) : pct(now, 2)) : '—';
  if (!has(now)) return { key, label, current, delta: null, tone: null, note: 'The model did not report it for this plan.' };
  if (!has(then)) return { key, label, current, delta: null, tone: null };
  const d = now - then;
  if (Math.abs(d) < EPS[key]) return { key, label, current, delta: money ? '±$0' : '±0.00 pp', tone: 'same' };
  const delta = money ? signed(d, x => usd(x, true)) : signed(d * 100, x => `${x.toFixed(2)} pp`);
  return { key, label, current, delta, tone: (d > 0) === higherIsBetter ? 'better' : 'worse' };
}

export const LAND_NOT_MODELED = 'The proforma carries land as a cost; it does not solve for the land price a plan supports.';

export function impactRows(current: FinancialsResult, baseline: FinancialsResult | null): ImpactRow[] {
  return [
    row('cost', 'Development cost', current.uses?.total_uses, baseline?.uses?.total_uses, false, true),
    row('noi', 'Stabilized NOI', current.revenue?.stabilized_noi, baseline?.revenue?.stabilized_noi, true, true),
    row('yoc', 'Yield on cost', current.yield_and_coverage?.stabilized_yield_on_cost, baseline?.yield_and_coverage?.stabilized_yield_on_cost, true, false),
    { key: 'land', label: 'Supported land price', current: 'Not modeled', delta: null, tone: null, note: LAND_NOT_MODELED },
  ];
}

/**
 * What the annual screen's NOI stands on, in words (1011 21st Ave N, live build 32daa61: the planner's preliminary box
 * read NOI $2.2M with $17.40M land, the Financials page $2.31M at $0 land, with nothing to say why). The screen's real
 * estate taxes are assessed on a share of its whole cost, land included, so a model run on another land cost pays
 * another tax bill and states another NOI. Null when the screen reports no tax line.
 */
export function noiBasisNote(r: FinancialsResult | null | undefined): string | null {
  const noi = r?.revenue?.stabilized_noi ?? r?.operations?.noi;
  const tax = r?.operations?.expenses?.find(e => /real estate tax/i.test(e.line));
  if (noi == null || !Number.isFinite(noi) || !tax?.amount || !Number.isFinite(tax.amount)) return null;
  const m2 = (v: number) => `$${(v / 1e6).toFixed(2)}M`;
  const land = r?.uses?.land, total = r?.uses?.total_uses;
  const cost = total != null && Number.isFinite(total)
    ? `, a share of the ${m2(total)} cost${land != null && Number.isFinite(land) ? (land > 0 ? ` with the ${m2(land)} land` : ' at $0 land') : ''}` : '';
  const on = tax.appraised_value != null && Number.isFinite(tax.appraised_value) ? `, assessed on ${m2(tax.appraised_value)}${cost}` : cost;
  return `Stabilized NOI ${usd(noi)} is after ${usd(tax.amount)} a year of real estate taxes${on}. `
    + 'Taxes follow the cost: the pro forma run on another land cost pays another tax bill and states another NOI.';
}

/** The pricing identity: parcel, plan as priced, and options. Two results compare only on the same options. */
export function pricingKey(fid: number | null | undefined, sheet: FinancialsSheet | null | undefined, opt: FinancialsOptions): string {
  return `${fid ?? '-'}|${JSON.stringify(sheet ?? null)}|${JSON.stringify(opt)}`;
}

export function sameSheet(a: FinancialsSheet | null | undefined, b: FinancialsSheet | null | undefined): boolean {
  return !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
}

/** Why there is no delta column, in one line, or null when there is one. */
export function baselineGap(baseline: ImpactBaseline | null, current: FinancialsSheet | null): string | null {
  if (!baseline) return 'No saved version of this plan yet: Save version to compare against it.';
  if (current && baseline.sheet.kind !== current.kind) return `The saved version (${baseline.name}) is a different product, so its figures are not compared.`;
  return null;
}

const KEY = 'pp:impact-baseline:';
/** The saved baseline for a parcel, kept in this browser so a reload keeps the comparison. */
export function readBaseline(parcel: string): ImpactBaseline | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY + parcel) : null;
    if (!raw) return null;
    const b = JSON.parse(raw) as ImpactBaseline;
    return b && b.parcel === parcel && b.sheet && typeof b.sheet.kind === 'string' ? b : null;
  } catch {
    return null;
  }
}
export function writeBaseline(b: ImpactBaseline): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY + b.parcel, JSON.stringify(b));
  } catch {
    /* storage refused: the comparison lasts for this session only */
  }
}
