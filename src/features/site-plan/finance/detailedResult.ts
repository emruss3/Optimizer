/**
 * One financial answer for a design (audit db04c14, 2026-12-01: "Overview and Financials give the developer different
 * answers for the same design"). The headline figures every surface shows come from the detailed model the Financials
 * tab runs, on the same database inputs and the same case edits: the monthly rental model for apartments, the rolling
 * build-and-sell model for lots and townhomes. The engine's annual screen is only a preliminary estimate, shown as such
 * until the detailed model is ready.
 */
import { buildBasis, rentalInputIssue, type CaseName, type FinanceBasis } from './inputs';
import { selectedRentalScenario } from './publishScenario';
import { residualLand } from './devModel';
import { missingSaleBasis, forSaleLand, runForSale, type ForSaleValues, type ForSaleResult } from './forSaleModel';
import { usd, mm, pc, type Overrides } from './FinancialsV5';
import type { FinancialsResult } from '../api/planFinancials';
import type { ProformaSources } from './sources';

export type { Overrides };

export interface DetailedHeadline {
  kind: 'rental' | 'for_sale';
  caseName: string;
  missingLandInput?: string | undefined;
  landTarget?: string;
  total: number;
  noi: number | null;
  yoc: number | null;
  irr: number;
  profit: number;
  marginOnCost: number | null;
  peakEquity: number;
  netSales: number | null;
  residualLand: number | null;
  downsideLand: number | null;
  /** the land cost these returns were run on (not the supported price): every surface labels its returns with it */
  land: number;
}

export function rentalBasis(fin: FinancialsResult, src: ProformaSources, sheet: { units?: number | null; gsf?: number | null; stories?: number | null; stalls?: number | null; fittedMix?: Record<string,number> | undefined }, acres: number | null, plateNote?: string | null | undefined, limitLine?: string | null | undefined): FinanceBasis {
  return buildBasis({ fin, src, drawnUnits: sheet.units ?? null, gsf: sheet.gsf ?? null, stories: sheet.stories ?? null, stalls: sheet.stalls ?? null, siteAcres: acres, fittedMix: sheet.fittedMix, plateNote, limitLine });
}

export function rentalHeadline(planBasis: FinanceBasis, current: CaseName, overrides: Overrides): DetailedHeadline {
  return selectedRentalHeadline(selectedRentalScenario(planBasis, current, overrides), current);
}

export function selectedRentalHeadline({ basis, cases, model: r, areaIssue }: ReturnType<typeof selectedRentalScenario>, current: CaseName): DetailedHeadline {
  const issue = areaIssue ?? rentalInputIssue(cases);
  if (issue) throw new Error(issue);
  const v = cases[current];
  const land = residualLand(basis.program, v);
  const down = residualLand(basis.program, cases.Downside);
  return {
    kind: 'rental', landTarget: `${v.target_value_to_cost.toFixed(2)}× value / cost target`, caseName: current, total: r.budget.total, noi: r.stabilized.noi, yoc: r.returns.yieldOnCost, irr: r.returns.irr,
    profit: r.returns.profit, marginOnCost: null, peakEquity: r.returns.peakEquity, netSales: null,
    residualLand: land.supported ? land.land : null, downsideLand: down.supported ? down.land : null, land: v.land,
  };
}

export function forSaleHeadline(values: ForSaleValues, limit = forSaleLand(values), r: ForSaleResult = runForSale(values)): DetailedHeadline {
  return {
    kind: 'for_sale', missingLandInput: missingSaleBasis(values), landTarget: `${pc(values.target_margin_on_cost)} profit on cost`, caseName: 'Rolling build and sell', total: r.totals.totalCost, noi: null, yoc: null, irr: r.returns.irr,
    profit: r.totals.profit, marginOnCost: r.totals.marginOnCost, peakEquity: r.capital.peakEquity, netSales: r.totals.netSales,
    residualLand: limit, downsideLand: null, land: values.land,
  };
}

/** The rows Overview and the Financial impact panel show, formatted exactly as the Financials tab formats them */
const limitText = (price: number | null) => price == null ? 'No supported bid' : usd(price);
export function headlineRows(h: DetailedHeadline): Array<{ key: string; label: string; current: string }> {
  return h.kind === 'rental'
    ? [
        { key: 'cost', label: 'Total development cost', current: mm(h.total) },
        { key: 'noi', label: 'Stabilized NOI', current: mm(h.noi ?? NaN) },
        { key: 'yoc', label: 'Yield on cost', current: pc(h.yoc ?? NaN, 2) },
        { key: 'irr', label: 'Levered IRR', current: Number.isFinite(h.irr) ? pc(h.irr) : 'No modeled IRR' },
        { key: 'land', label: 'Supported land price', current: h.missingLandInput ?? limitText(h.residualLand) },
        { key: 'downside', label: 'Downside land value', current: limitText(h.downsideLand) },
      ]
    : [
        { key: 'cost', label: 'Cost before selling', current: mm(h.total) },
        { key: 'land', label: 'Supported land price', current: h.missingLandInput ?? limitText(h.residualLand) },
        { key: 'sales', label: 'Net sales', current: mm(h.netSales ?? NaN) },
        { key: 'profit', label: 'Profit', current: `${mm(h.profit)}${h.marginOnCost != null ? ` · ${pc(h.marginOnCost)} on cost` : ''}` },
        { key: 'equity', label: 'Peak equity', current: mm(h.peakEquity) },
        { key: 'irr', label: 'Levered IRR', current: Number.isFinite(h.irr) ? pc(h.irr) : 'No modeled IRR' },
      ];
}
