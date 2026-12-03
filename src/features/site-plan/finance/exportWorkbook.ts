/**
 * The Excel workbook of a priced plan, written and downloaded. One path for every place that offers it (the
 * Financials tab's Export Excel, the Documents tab), so both hand over the same file for the same case and edits.
 * The writer (exceljs and the sheet builders) is fetched here, on the first export.
 */
import type { FinancialsResult } from '../api/planFinancials';
import { caseValues, editedBasis, CASES, type CaseName, type FinanceBasis } from './inputs';
import { runModel, type ModelValues } from './devModel';
import { landBasisLabel, type LandTerms } from './supportedLand';
import { fetchBudgetTemplate, allocate, lineId } from './BudgetDetail';
import type { Overrides } from './FinancialsV5';
import type { ForSaleResult, ForSaleValues } from './forSaleModel';
import type { ForSaleSpecLike } from './forSaleExcel';
import type { ClosedHouseSale } from './HouseSaleEvidence';

const fileStem = (address: string) => address.replace(/[^\w ]+/g, '').trim();

export interface RentalWorkbookAsk {
  fin: FinancialsResult;
  /** the plan's basis before the program edits; the edits in `overrides` are applied here, as the tab applies them */
  planBasis: FinanceBasis;
  overrides: Overrides;
  current: CaseName;
  address: string;
  zoning: string | null;
  planLine: string | null;
}

/** The multifamily rental proforma: the workbook for the selected case, with every case's values on it. */
export async function exportRentalWorkbook(a: RentalWorkbookAsk): Promise<void> {
  const { buildWorkbook, downloadWorkbook } = await import('./excelExport');
  const { overrides, current } = a;
  const basis = editedBasis(a.planBasis, overrides.program);
  const model = runModel(basis.program, caseValues(basis, current, overrides));
  const landEdited = overrides[current]?.land !== undefined || (overrides.purchasePrice ?? overrides['Base case']?.land) !== undefined;
  // the Development Budget's line items; the workbook is written without them when the template does not load
  const budgetDetail = await fetchBudgetTemplate().then(t => {
    const edits = overrides.budgetLines ?? {};
    const hIds = t.hard.map(l => lineId('hard', l)), sIds = t.soft.map(l => lineId('soft', l));
    const hA = allocate(model.budget.hard, t.hard, hIds, edits), sA = allocate(model.budget.soft, t.soft, sIds, edits);
    return {
      source: `${t.source.project}, ${t.source.document}`,
      hard: t.hard.map((l, k) => ({ group: l.group ?? '', line: l.line, amount: hA[k]!, source: edits[hIds[k]!] != null ? 'Edited in the app' : `${t.source.project} schedule of values` })),
      soft: t.soft.map((l, k) => ({ line: l.line, amount: sA[k]!, source: edits[sIds[k]!] != null ? 'Edited in the app' : `${l.chosen ? 'Chosen: ' : ''}${l.source ?? ''}` })),
    };
  }).catch(() => undefined);
  const wb = await buildWorkbook({
    budgetDetail, basis, landBasis: landBasisLabel(landEdited, overrides.askingPrice), askingPrice: overrides.askingPrice,
    cases: Object.fromEntries(CASES.map(c => [c, caseValues(basis, c, overrides)])) as Record<CaseName, ModelValues>,
    current, address: a.address, zoning: a.zoning, planLine: a.planLine, fin: a.fin,
  });
  await downloadWorkbook(wb, `${fileStem(a.address)} Proforma - ${current}.xlsx`);
}

export interface ForSaleWorkbookAsk {
  specs: ForSaleSpecLike[];
  edits: LandTerms & { land?: number; closedSales?: ClosedHouseSale[] };
  values: ForSaleValues;
  result: ForSaleResult;
  address: string;
  planLine: string | null;
}

/** The for-sale proforma (houses, townhomes): the rolling build-and-sell cadence as live formulas. */
export async function exportForSaleWorkbook(a: ForSaleWorkbookAsk): Promise<void> {
  const [{ buildForSaleWorkbook }, { downloadWorkbook }] = await Promise.all([import('./forSaleExcel'), import('./excelExport')]);
  const wb = await buildForSaleWorkbook({
    specs: a.specs, closedSales: a.edits.closedSales ?? [], landBasis: landBasisLabel(a.edits.land !== undefined, a.edits.askingPrice), askingPrice: a.edits.askingPrice,
    values: a.values, result: a.result, address: a.address, zoning: null, planLine: a.planLine,
  });
  await downloadWorkbook(wb, `${fileStem(a.address)} For-Sale Proforma.xlsx`);
}
