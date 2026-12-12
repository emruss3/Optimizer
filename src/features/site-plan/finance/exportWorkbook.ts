/**
 * The Excel workbook of a priced plan, written and downloaded. One path for every place that offers it (the
 * Financials tab's Export Excel, the Documents tab), so both hand over the same file for the same case and edits.
 * The writer (exceljs and the sheet builders) is fetched here, on the first export.
 */
import type { FinancialsResult, HousePricingBasis } from '../api/planFinancials';
import { rentalInputIssue, type CaseName, type FinanceBasis } from './inputs';
import { selectedRentalScenario } from './publishScenario';
import { landBasisLabel, returnsLandClause, type LandTerms } from './supportedLand';
import { fetchBudgetTemplate, allocate, lineId, type BudgetTemplate } from './BudgetDetail';
import { sitePricedSeparately, verticalLines } from './costLedger';
import { activeBudgetLines, budgetAmounts } from './budgetEdits';
import type { Overrides } from './FinancialsV5';
import type { ForSaleResult, ForSaleValues } from './forSaleModel';
import type { ForSaleSpecLike } from './forSaleExcel';
import type { ClosedHouseSale } from './HouseSaleEvidence';
import { activeSaleEvidence, type AppliedSaleEvidence } from './SaleComps';
import { salePublicationBlock } from './forSalePresentation';

const fileStem = (address: string) => address.replace(/[^\w ]+/g, '').trim();
const revisionSuffix = (line: string | null) => {
  const revision = line?.match(/\brevision ([a-f0-9]{8})\b/i)?.[1];
  const pricing = line?.match(/\bPricing ([a-f0-9]{8})\b/)?.[1];
  return revision && pricing ? ` - rev-${revision}-case-${pricing}` : '';
};

export interface RentalWorkbookAsk {
  fin: FinancialsResult;
  /** the plan's basis before the program edits; the edits in `overrides` are applied here, as the tab applies them */
  planBasis: FinanceBasis;
  overrides: Overrides;
  current: CaseName;
  address: string;
  zoning: string | null;
  planLine: string | null;
  selected?: ReturnType<typeof selectedRentalScenario> | undefined;
}

/** The Development Budget's line items as the workbook lists them: the same split the Budget detail card shows. */
export function workbookBudgetDetail(t: BudgetTemplate, hardTotal: number, softTotal: number, edits: Record<string, number>, sitePriced: boolean) {
  const hard = verticalLines(t.hard, sitePriced);
  const hIds = hard.map(l => lineId('hard', l)), sIds = t.soft.map(l => lineId('soft', l));
  const hA = allocate(hardTotal, hard, hIds, edits), sA = allocate(softTotal, t.soft, sIds, edits);
  return {
    source: `${t.source.project}, ${t.source.document}`,
    hard: hard.map((l, k) => ({ group: l.group ?? '', line: l.line, amount: hA[k]!, pinned: edits[hIds[k]!] != null, source: edits[hIds[k]!] != null ? 'Edited in the app' : `${t.source.project} schedule of values` })),
    soft: t.soft.map((l, k) => ({ line: l.line, amount: sA[k]!, pinned: edits[sIds[k]!] != null, source: edits[sIds[k]!] != null ? 'Edited in the app' : `${l.chosen ? 'Chosen: ' : ''}${l.source ?? ''}` })),
  };
}

/** The multifamily rental proforma: the workbook for the selected case, with every case's values on it. */
export async function exportRentalWorkbook(a: RentalWorkbookAsk): Promise<void> {
  const { buildWorkbook, downloadWorkbook } = await import('./excelExport');
  const { overrides, current } = a;
  const { basis, cases, model, areaIssue, budgetSplitAtExport } = a.selected ?? selectedRentalScenario(a.planBasis, current, overrides);
  if (areaIssue) throw new Error(areaIssue);
  const issue = rentalInputIssue(cases);
  if (issue) throw new RangeError(issue);
  const landEdited = overrides[current]?.land !== undefined || (overrides.purchasePrice ?? overrides['Base case']?.land) !== undefined;
  // the Development Budget's line items; the workbook is written without them when the template does not load
  const budgetDetail = await fetchBudgetTemplate()
    .then(t => workbookBudgetDetail(t, model.budget.hard, model.budget.soft, budgetAmounts(activeBudgetLines(overrides, current, basis.costLedger), model), sitePricedSeparately(basis.costLedger)))
    .catch(() => undefined);
  const wb = await buildWorkbook({
    budgetDetail, budgetSplitAtExport, basis, landBasis: `${landEdited || overrides.askingPrice != null || cases[current].land > 0 ? landBasisLabel(landEdited, overrides.askingPrice) : 'No supported bid'}${returnsLandClause(cases[current].land)}`, askingPrice: overrides.askingPrice,
    cases,
    current, address: a.address, zoning: a.zoning, planLine: a.planLine, fin: a.fin,
  });
  await downloadWorkbook(wb, `${fileStem(a.address)} Proforma - ${current}${revisionSuffix(a.planLine)}.xlsx`);
}

export interface ForSaleWorkbookAsk {
  specs: ForSaleSpecLike[];
  edits: LandTerms & Partial<ForSaleValues> & { closedSales?: ClosedHouseSale[]; appliedSaleEvidence?: AppliedSaleEvidence };
  housePricing?: HousePricingBasis | undefined;
  zoning?: string | null;
  values: ForSaleValues;
  result: ForSaleResult;
  address: string;
  planLine: string | null;
}

/** The for-sale proforma (houses, townhomes): the rolling build-and-sell cadence as live formulas. */
export async function exportForSaleWorkbook(a: ForSaleWorkbookAsk): Promise<void> {
  const reason = salePublicationBlock(a.values, a.result);
  if (reason) throw new Error(reason);
  const [{ buildForSaleWorkbook }, { downloadWorkbook }] = await Promise.all([import('./forSaleExcel'), import('./excelExport')]);
  const evidence = a.values.phases?.length ? undefined
    : activeSaleEvidence(a.edits.appliedSaleEvidence, a.values.price_per_home, a.values.home_sf);
  const wb = await buildForSaleWorkbook({
    specs: a.specs.map(s => a.edits[s.key] !== undefined && !s.locked
      ? { ...s, chosen: false, source: s.key === 'price_per_home' && evidence ? 'Selected recorded sales' : 'Edited in the app',
        ref: s.key === 'price_per_home' && evidence ? '14 Pricing Evidence' : `Original basis: ${s.source}` } : s),
    appliedSaleEvidence: evidence,
    housePricing: a.housePricing, closedSales: a.edits.closedSales ?? [], landBasis: `${a.edits.land == null && a.edits.askingPrice == null && a.result.totals.land === 0
      ? 'No supported bid' : landBasisLabel(a.edits.land !== undefined, a.edits.askingPrice)}${returnsLandClause(a.result.totals.land)}`, askingPrice: a.edits.askingPrice,
    values: a.values, result: a.result, address: a.address, zoning: a.zoning ?? null, planLine: a.planLine,
  });
  await downloadWorkbook(wb, `${fileStem(a.address)} For-Sale Proforma${revisionSuffix(a.planLine)}.xlsx`);
}
