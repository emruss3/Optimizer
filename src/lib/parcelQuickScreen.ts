/**
 * The parcel drawer's quick underwriting screen, as one calculation (map-to-underwriting brief, 2026-12-01).
 *
 * Before: the summary priced land + hard cost at an assumed 2.0 FAR + soft % + contingency %, while the detailed editor
 * priced its own line items; the two totals differed on the same screen ($231.1M against $317.9M on 45 Vantage Way),
 * opening the editor replaced the summary's total with the editor's, and the rent field fed nothing.
 *
 * Now: the line items are the one cost basis. Total development cost = land (acres × the land price per acre) + the line
 * items. The summary, the editor's total, the PDF and a saved scenario all read this one result. The program is a
 * modelling assumption (2.0 FAR, 25 units an acre), labelled as one: it is not a checked entitlement.
 */
import { computeBreakdown } from './computeCosts';
import { computeUnderwriting, type UnderwritingOutputs } from './finance';
import type { CostBreakdown, LineItem, Program } from './costSchema';

/** The assumed program of the quick screen; the plan-backed proforma replaces it once a plan is drawn. */
export const QUICK_SCREEN_FAR = 2.0;
export const QUICK_SCREEN_UNITS_PER_ACRE = 25;
const SF_PER_ACRE = 43560;

export interface QuickScreenAssumptions {
  land_cost_per_acre: number;
  loan_to_cost: number;            // %
  interest_rate: number;           // %
  sale_price_per_unit: number;
  rent_per_unit_per_month: number;
  vacancy_rate: number;            // %
  operating_expense_ratio: number; // %
  cap_rate: number;                // %
  development_months: number;
}

export type AreaSource = 'record' | 'acres' | null;
export interface ParcelArea { acres: number | null; sqft: number | null; source: AreaSource }

/** The parcel's area: the record's square feet, else its acres converted (and said so), else unknown (never 0). */
export function parcelArea(p: { sqft?: number | null; deeded_acres?: number | null; deededacreage?: number | null; gisacre?: number | null }): ParcelArea {
  const pos = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const acres = pos(p.deeded_acres) ?? pos(p.deededacreage) ?? pos(p.gisacre);
  const sqft = pos(p.sqft);
  if (sqft != null) return { acres: acres ?? sqft / SF_PER_ACRE, sqft, source: 'record' };
  if (acres != null) return { acres, sqft: acres * SF_PER_ACRE, source: 'acres' };
  return { acres: null, sqft: null, source: null };
}

/** The assumed program on that area; zero buildable area when the area is unknown (the screen says it cannot price). */
export function assumedProgram(area: ParcelArea): Program {
  const lot = area.sqft ?? 0;
  return { lotSqft: lot, buildableSf: lot * QUICK_SCREEN_FAR, units: Math.floor((area.acres ?? 0) * QUICK_SCREEN_UNITS_PER_ACRE) };
}

export interface QuickScreenResult {
  breakdown: CostBreakdown;
  land: number;
  /** the line items' total, everything but land */
  costsExLand: number;
  /** land + line items: the one total development cost every surface shows */
  tdc: number;
  revenue: number;
  /** stabilized NOI for a rental; null for a for-sale screen */
  noi: number | null;
  outputs: UnderwritingOutputs;
  /** false when the area is unknown: nothing is priced */
  priced: boolean;
}

export function quickScreen(i: { area: ParcelArea; program: Program; lineItems: LineItem[]; costs: QuickScreenAssumptions; strategy: 'for-sale' | 'rental' }): QuickScreenResult {
  const breakdown = computeBreakdown(i.lineItems, i.program);
  const s = breakdown.subtotals;
  const land = (i.area.acres ?? 0) * i.costs.land_cost_per_acre;
  const costsExLand = breakdown.tdc;
  const tdc = land + costsExLand;
  const units = i.program.units ?? 0;
  let revenue = 0, noi: number | null = null;
  if (i.strategy === 'for-sale') revenue = units * i.costs.sale_price_per_unit;
  else {
    const egi = units * i.costs.rent_per_unit_per_month * 12 * (1 - i.costs.vacancy_rate / 100);
    noi = egi * (1 - i.costs.operating_expense_ratio / 100);
    revenue = i.costs.cap_rate > 0 ? noi / (i.costs.cap_rate / 100) : 0;
  }
  const outputs = computeUnderwriting({
    land_cost: land,
    hard_cost: s.HARD + s.SITE + s.FEES,
    soft_cost: s.SOFT + s.FIN,
    contingency: s.CONT,
    loan_amount: tdc * (i.costs.loan_to_cost / 100),
    revenue,
    development_months: i.costs.development_months,
  });
  return { breakdown, land, costsExLand, tdc, revenue, noi, outputs, priced: i.area.source != null };
}

/** The line items with the hard construction rate set to the given $/SF (the summary's Hard Cost field edits this line). */
export function withHardRate(items: LineItem[], perSf: number): LineItem[] {
  return items.map(it => (it.id === 'hard_construction' ? { ...it, value: perSf } : it));
}
export function hardRate(items: LineItem[]): number | null {
  const it = items.find(x => x.id === 'hard_construction');
  return it ? it.value : null;
}

/** A number typed into a field: empty or not a number is missing (null), 0 is zero. */
export function readNumber(text: string): number | null {
  if (text.trim() === '') return null;
  const v = Number(text);
  return Number.isFinite(v) ? v : null;
}
