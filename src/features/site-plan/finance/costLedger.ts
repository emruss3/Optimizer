import type { EngineBudgetLine, FinancialsResult } from '../api/planFinancials';
import { foldBudgetCredits, type ShownBudgetLine } from './budgetCredits';

type Category = 'vertical' | 'all-in' | 'garage' | 'sitework' | 'permit' | 'soft' | 'financing' | 'developer' | 'land' | 'unclassified';
export const RENTAL_LEDGER_VERSION = 'rental-cost-ledger-v3';

export interface CostLine extends ShownBudgetLine {
  category: Category;
  amount: number;
  code: string;
  phase: 'closing' | 'construction' | 'separate model';
}

const exactPermits = new Set([
  'water capacity fee', 'sewer capacity fee', 'water tap', 'sewer connection', 'building permit',
  'zoning examination', 'plan review', 'water and sewer availability study', 'grading permit',
  'codes technology fee', 'metro water technology fee', 'stormwater capacity fee', 'stormwater review',
  'stormwater management permit', 'stormwater capacity charge', 'stormwater capacity',
  'water technology fee', 'stormwater review fee', 'sewer tap', 'sewer connection permit',
]);
const siteLabels = /^(?:sitework\b|asphalt paving\b|stone base\b|curb and gutter\b|sidewalk\b|water main\b|water services\b|fire hydrants\b|sewer main\b|sewer laterals\b|sewer manholes\b|storm pipe\b|storm inlets\b|bioretention\b|electric conduit\b|street light\b|retaining wall\b|sod\b|silt fence\b|fencing\b|pool\b|earthwork\b|import fill\b|export surplus\b)/i;
// The public pricing RPC can return only the display label. Match the known
// capital allowance exactly so operating landscaping isn't swept into capex.
const isSiteLandscaping = (row: EngineBudgetLine) =>
  row.cost_code === 'site:landscape_unit' || row.cost_code === 'landscape_unit' ||
  row.input === 'landscape_unit' || row.line.trim().toLowerCase() === 'landscaping and irrigation (allowance)';
const isWall = (row: EngineBudgetLine) => /(?:^|:)retaining_wall_sf$/.test(row.input ?? '') || /^retaining wall\b/i.test(row.line);
/**
 * The pro forma's structured-parking lines (fn_plan_proforma, release proforma_garage_delux_2026-12-11): one line per
 * garage level. They are building cost. The engine also returns the garage the podium rate already carries, taken out
 * as a negative line; `foldBudgetCredits` nets that into the building line, so it is a garage line here only when no
 * building line could take it.
 */
const GARAGE_INPUTS = new Set(['garage_above_psf', 'garage_below_psf', 'garage_in_building_rate']);
const isGarage = (row: EngineBudgetLine) => GARAGE_INPUTS.has(row.input ?? '') || /^(Structured parking, level |Garage inside the building rate)/.test(row.line);
const legacyGradeExtra = (line: CostLine) => isWall(line) || /^(earthwork\b|import fill\b|export surplus\b)/i.test(line.line);

function category(row: EngineBudgetLine): Category {
  // A section/category from the engine takes precedence over old display labels.
  switch (row.category) {
    case 'vertical': case 'all-in': case 'sitework': case 'permit': case 'soft':
    case 'financing': case 'developer': case 'land': return row.category;
  }
  const { line, input = '' } = row;
  if (isGarage(row)) return 'garage';
  if (/^Building hard cost\b|^Vertical construction\b/i.test(line) || input === 'vertical_psf') return 'vertical';
  if (/^Hard cost\b/i.test(line) || input === 'hard_cost_psf') return 'all-in';
  if (/^site:/.test(input) || isSiteLandscaping(row) || isWall(row) || siteLabels.test(line)) return 'sitework';
  if (/^(fees?:|mws_|codes_|ndot_|metro_fee_)/.test(input) || exactPermits.has(line.trim().toLowerCase())) return 'permit';
  if (/^Soft costs\b/i.test(line) || input === 'soft_pct') return 'soft';
  if (/^Developer fee\b/i.test(line) || input === 'dev_fee_pct') return 'developer';
  if (/^Financing\b/i.test(line) || input === 'financing_pct') return 'financing';
  if (/^Land\b/i.test(line)) return 'land';
  return 'unclassified';
}

const sum = (rows: CostLine[]) => rows.reduce((n, row) => n + row.amount, 0);
const priced = (v: number | undefined): v is number => v != null && Number.isFinite(v) && v >= 0;

export function rentalCostLedger(fin: FinancialsResult) {
  // no budget shows a negative cost: a credit is folded into the line it credits (the garage DELUX's rate carries,
  // into the building line); a negative line that credits nothing is kept as given and listed for review below
  const fold = foldBudgetCredits(fin.budget);
  const unmatched = new Set(fold.unmatched);
  const lines: CostLine[] = fold.lines.flatMap(row => {
    const bucket = category(row);
    const ok = unmatched.has(row) ? typeof row.amount === 'number' && Number.isFinite(row.amount) : priced(row.amount);
    if (!ok || row.amount === 0) return [];
    return [{ ...row, category: bucket, amount: row.amount as number,
      code: row.cost_code ?? row.input ?? row.line,
      phase: bucket === 'permit' || bucket === 'land' ? 'closing' as const
        : bucket === 'sitework' || bucket === 'all-in' || bucket === 'vertical' || bucket === 'garage' ? 'construction' as const : 'separate model' as const }];
  });
  const verticals = lines.filter(row => row.category === 'vertical');
  const allIn = lines.filter(row => row.category === 'all-in');
  const hardLine = verticals[0] ?? allIn[0];
  const basis = verticals.length ? 'vertical + separate sitework' as const : allIn.length ? 'legacy all-in + explicit grading extras' as const : 'allowance only' as const;
  const issues: string[] = [];
  if (!hardLine) issues.push('No priced building line is identified. The building rate is an allowance.');
  if (verticals.length > 1 || (!verticals.length && allIn.length > 1)) issues.push('More than one building pricing line was supplied; verify the base building rate.');
  const rawSite = lines.filter(row => row.category === 'sitework' && (verticals.length || legacyGradeExtra(row)));
  const seen = new Set<string>();
  const siteLines = rawSite.filter(row => {
    // The existing engine emits one parcel-level retaining face total twice via
    // separate code paths. Do not dedupe distinct feature-scoped rows.
    const wall = isWall(row);
    const key = row.feature_id ? JSON.stringify([wall ? 'retaining_wall_sf' : row.code, row.feature_id, row.qty, row.rate, row.amount])
      : wall ? JSON.stringify(['parcel-retaining-face', row.qty, row.qty_unit, row.rate, row.amount]) : null;
    if (key == null) return true;
    if (!seen.has(key)) { seen.add(key); return true; }
    issues.push(`Repeated construction charge held for review: ${row.line}.`);
    return false;
  });
  const unclassified = lines.filter(row => row.category === 'unclassified');
  if (unclassified.length) issues.push(`Confirm accounting category for: ${[...new Set(unclassified.map(row => row.line))].join(', ')}.`);
  if (!verticals.length && lines.some(row => row.category === 'sitework' && !legacyGradeExtra(row))) {
    issues.push('Site takeoff detail is not added to an all-in building allowance; confirm overlapping scope.');
  }
  if (verticals.length && !rawSite.length && !priced(fin.uses?.sitework)) issues.push('A separate site construction basis has not been priced.');
  const feeLines = lines.filter(row => row.category === 'permit');
  const measuredFees = sum(feeLines);
  const control = fin.uses?.city_fees;
  const cityFees = priced(control) ? control : measuredFees;
  if (!priced(control) && !feeLines.length) issues.push('No permit total or priced permit lines were supplied.');
  else if (priced(control) && Math.abs(measuredFees - control) > Math.max(1, feeLines.length * 0.5 + 0.5)) {
    issues.push('Itemized permits do not reconcile to the engine permit subtotal. Review fee detail before external use.');
  }
  const siteControl = fin.uses?.sitework;
  const sitework = verticals.length && !rawSite.length && priced(siteControl) ? siteControl : sum(siteLines);
  if (verticals.length && rawSite.length && priced(siteControl) && Math.abs(sitework - siteControl) > Math.max(1, siteLines.length * 0.5 + 0.5)) {
    issues.push('Itemized construction does not reconcile to the engine site subtotal. Review scope and repeated charges.');
  }
  issues.push(...fold.issues);
  if ((fin.budget ?? []).some(row => typeof row.amount === 'number' && !Number.isFinite(row.amount))) {
    issues.push('The cost feed supplied a nonnumeric budget amount.');
  }
  // the garage levels are building cost: the model's building line (GSF x rate) carries them, so it equals the engine's
  // building uses; each garage line is listed as detail under it. `buildingRate` is the building line's own rate (the
  // garage taken out once it is folded in), `grossBuildingRate` the engine's podium rate before that
  const garageLines = lines.filter(row => row.category === 'garage');
  const garage = sum(garageLines);
  const buildingRate = hardLine?.qty && hardLine.qty > 0 ? hardLine.amount / hardLine.qty
    : priced(hardLine?.rate) && hardLine.rate > 0 ? hardLine.rate : undefined;
  const hardRate = buildingRate != null && garageLines.length && hardLine?.qty && hardLine.qty > 0
    ? (hardLine.amount + garage) / hardLine.qty : buildingRate;
  if (garageLines.length && !(hardLine?.qty && hardLine.qty > 0)) issues.push('Structured parking lines were priced but no building area carries them; verify the garage cost.');
  const grossBuildingRate = hardLine?.gross?.rate ?? hardLine?.rate;
  return { version: RENTAL_LEDGER_VERSION, basis, hardLine, hardRate, buildingRate, grossBuildingRate, fold, lines, siteLines, feeLines, garageLines, garage, sitework, cityFees, issues };
}

/**
 * The reference project's schedule of values has its own site work lines (earthwork, paving, site utilities,
 * stormwater, landscaping). When this plan's site work is priced from the plan, the building rate is vertical only
 * ("vertical; sitework priced separately"), so spreading it over those lines lists site work twice: once as a share
 * of the building cost and again under Separate site construction (site audit 12-10, NUM-7). The vertical cost is
 * then spread over the building trades and general-contractor lines only; the totals do not move.
 */
export const SITE_WORK_GROUP = 'Site work';
export const sitePricedSeparately = (ledger: { basis: string }) => ledger.basis === 'vertical + separate sitework';
export function verticalLines<T extends { group?: string }>(hard: T[], sitePriced: boolean): T[] {
  const trades = sitePriced ? hard.filter(l => l.group !== SITE_WORK_GROUP) : hard;
  // a template with nothing but site work still has to carry the cost somewhere
  return trades.length ? trades : hard;
}
