import type { FinancialsResult } from '../api/planFinancials';
import type { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import type { FloorScheduleCheck } from '../render3d/floorSchedule';
import { byYear, programAreaIssue, runModel, UNIT_TYPES, type ModelResult, type Position } from './devModel';
import { salePublicationBlock } from './forSalePresentation';
import { forSaleByYear, type ForSaleResult, type ForSaleValues } from './forSaleModel';
import { CASES, caseValues, editedBasis, rentalInputIssue, type CaseName, type FinanceBasis } from './inputs';
import { activeBudgetLines, budgetSplit } from './budgetEdits';
import type { Overrides } from './FinancialsV5';

type ReceiptJSON = null | boolean | number | string | ReceiptJSON[] | { [key: string]: ReceiptJSON };

/** A frozen publication identity. Missing measurements remain null or absent. */
export function createPublicationReceipt(identity: {
  parcelId: string;
  optionId: string | null;
  revision: string;
  product: string;
  modelVersion: string;
  engineVersion?: string | null | undefined;
  scenario: string;
  takeoff: object;
  /** Identifies the apartment drawings included in the publication, independently of priced inputs. */
  floorEvidenceId?: string;
}, assumptions: unknown) {
  function freeze(value: ReceiptJSON): ReceiptJSON {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  const takeoff = freeze(JSON.parse(JSON.stringify(identity.takeoff)) as ReceiptJSON);
  const assumptionsHash = publishingReceipt('assumptions', identity.modelVersion, identity.scenario, assumptions);
  const runId = publishingReceipt(identity.revision, identity.modelVersion, identity.scenario, [
    identity.parcelId, identity.optionId, identity.product, identity.engineVersion ?? null, takeoff, assumptionsHash,
    ...(identity.floorEvidenceId ? [identity.floorEvidenceId] : []),
  ]);
  return Object.freeze({ ...identity, takeoff, assumptionsHash, runId, basis: 'selected detailed' as const });
}

export function selectedRentalScenario(plan: FinanceBasis, current: CaseName, overrides: Overrides) {
  const basis = editedBasis(plan, overrides.program);
  const cases = Object.fromEntries(CASES.map(c => [c, caseValues(basis, c, overrides)])) as Record<CaseName, ReturnType<typeof caseValues>>;
  const lines = activeBudgetLines(overrides, current, basis.costLedger);
  const budgetSplitAtExport = {
    hard: budgetSplit(lines, 'hard'), soft: budgetSplit(lines, 'soft'),
    allInRate: overrides[current]?.hard_cost_psf,
  };
  return { basis, cases, model: runModel(basis.program, cases[current]), areaIssue: programAreaIssue(basis.program), budgetSplitAtExport };
}

const lp = (p: Position) => ({ equity: p.invested, profit: p.profit, irr_annual: p.irr, equity_multiple: p.multiple });
const waterfall = (model: { waterfall: { lp: Position; gp: Position; promote: number } }) => ({
  lp: lp(model.waterfall.lp), gp_promote: model.waterfall.promote, total_to_gp: model.waterfall.gp.distributed,
});

/** Capitalization for budget uses only. Actual cash contributions may also fund later operating shortfalls. */
function budgetSources(total: number, loan: number, rate: number) {
  if (!Number.isFinite(loan) || !Number.isFinite(total) || loan < 0 || loan > total || total <= 0) return undefined;
  return { equity: total - loan, senior_debt_peak: loan, debt_share_of_cost: loan / total, all_in_rate: rate };
}

function projectIdentity(fin: FinancialsResult) {
  // Do not spread engine annual-screen underwriting into the selected detailed result.
  return { available: true as const, ...(fin.product ? { product: fin.product } : {}),
    ...(fin.version ? { version: fin.version } : {}), ...(fin.flags ? { flags: fin.flags.filter(f => !/land_is|land price/i.test(f)) } : {}) };
}

export function publishRental(fin: FinancialsResult, current: CaseName, selected: ReturnType<typeof selectedRentalScenario>): FinancialsResult {
  if (selected.areaIssue) throw new Error(selected.areaIssue);
  const { model: r, basis, cases } = selected;
  const issue = rentalInputIssue(cases);
  if (issue) throw new RangeError(issue);
  const v = cases[current], b = r.budget, units = r.program.totalUnits;
  const asScenario = (c: CaseName, m: ModelResult) => ({
    case: c, exit_cap: cases[c].exit_cap, sale_value: m.exit.gross, ...(units ? { value_per_unit: m.exit.gross / units } : {}),
    profit: m.returns.profit, irr_annual: m.returns.irr, equity_multiple: m.returns.multiple,
  });
  const unitRent = { studio: v.rent_studio, '1br': v.rent_1br, '2br': v.rent_2br, '3br': v.rent_3br };
  const sources = budgetSources(b.total, b.loanCommitment, r.rate);
  const comps = fin.unit_program?.n_comps;
  return {
    ...projectIdentity(fin), model: 'detailed monthly rental', units, months: r.timeline.exit, active_case: current,
    flags: [...(projectIdentity(fin).flags ?? []), ...basis.costLedger.issues.map(issue => `caveat: budget · ${issue}`)],
    uses: { land: b.land, building: b.hard + b.contingency, sitework: b.sitework, soft_costs: b.soft + b.closing + b.acqFee + b.carry,
      city_fees: b.cityFees, developer_fee: b.devFee, financing_fee: b.loanFee, interest_reserve: b.interestToStabilization,
      total_uses: b.total, ...(units ? { per_unit: b.total / units } : {}) },
    ...(sources ? { sources } : {}),
    capital: { peakEquity: r.returns.peakEquity, investedEquity: r.returns.equity, peakDebt: b.loanCommitment },
    revenue: { stabilized_noi: r.stabilized.noi, exit_noi: r.exit.forwardNoi, sale_value: r.exit.gross,
      hold_years: v.hold_years, lease_up_months: r.timeline.leaseUp },
    returns: { profit: r.returns.profit, irr_annual: r.returns.irr, equity_multiple: r.returns.multiple },
    scenarios: CASES.map(c => asScenario(c, c === current ? r : runModel(basis.program, cases[c]))),
    yield_and_coverage: { stabilized_yield_on_cost: r.returns.yieldOnCost, value_to_cost: r.returns.valueToCost,
      target_value_to_cost: v.target_value_to_cost, development_spread: r.returns.yieldOnCost - v.exit_cap,
      debt_yield: r.returns.debtYield, dscr_interest_only: r.returns.dscr },
    waterfall: { ...waterfall(r), developer_fee_in_budget: b.devFee },
    unit_program: { units, ...(units ? { avg_net_sf: r.program.netSfTotal / units } : {}), ...(comps == null ? {} : { n_comps: comps }),
      by_type: UNIT_TYPES.filter(t => r.program.units[t] > 0).map(t => ({ unit_type: t, units: r.program.units[t],
        share: r.program.units[t] / units, net_sf: r.program.netSf[t], rent_month: unitRent[t] })) },
    operations: { gross_potential_rent: r.stabilized.gpr, egi: r.stabilized.egi, total_expenses: r.stabilized.opex,
      noi: r.stabilized.noi, expenses: r.stabilized.byLine.map(l => ({ line: l.label.replace(/_/g, ' '), amount: l.amount })) },
    budget: [
      { line: basis.inputs.hard_cost_psf.label, qty: r.program.gsf, qty_unit: 'GSF', rate: v.hard_cost_psf, amount: b.hard },
      { line: 'Separate site construction', amount: b.sitework },
      { line: 'Construction contingency', amount: b.contingency }, { line: 'Soft costs', amount: b.soft },
      { line: 'Developer fee', amount: b.devFee }, { line: 'Permits and taps', amount: b.cityFees },
      { line: 'Closing and acquisition fee', amount: b.closing + b.acqFee }, { line: 'Financing fee', amount: b.loanFee },
      { line: 'Land', amount: b.land }, { line: 'Land tax carry', amount: b.carry }, { line: 'Interest through stabilization', amount: b.interestToStabilization },
    ],
    by_year: byYear(r).map(y => ({ year: y.year, costs: y.spend, revenue: y.noi + y.net, equity_cash_flow: y.cf, noi: y.noi })),
  };
}

export function publishForSale(fin: FinancialsResult, v: ForSaleValues, r: ForSaleResult): FinancialsResult {
  const issue = salePublicationBlock(v, r);
  if (issue) throw new RangeError(issue);
  const t = r.totals, c = r.capital;
  return {
    ...projectIdentity(fin), model: 'detailed rolling for-sale', units: v.homes, months: r.timeline.duration,
    active_case: 'Rolling build and sell', ...(fin.house_pricing ? { house_pricing: fin.house_pricing } : {}),
    uses: { land: t.land, building: t.vertical, city_fees: t.cityFees,
      soft_costs: t.sitework + t.siteSoft + t.verticalSoft + t.closing,
      financing_fee: t.loanFee, interest_reserve: t.interest, total_uses: t.totalCost, per_unit: t.costPerHome },
    // A revolving facility's peak balance and total equity contributions are not simultaneous sources.
    capital: { peakDebt: c.peakDebt, peakEquity: c.peakEquity, investedEquity: c.equityIn },
    revenue: { gdv: t.revenue, net_sales: t.netSales, selling_costs: t.sellingCosts },
    returns: { profit: t.profit, margin_on_cost: t.marginOnCost, irr_annual: r.returns.irr, equity_multiple: r.returns.multiple },
    waterfall: waterfall(r),
    by_year: forSaleByYear(r).map(y => ({ year: y.year, costs: y.landAndSite + y.vertical + y.interest,
      revenue: y.netSales, equity_cash_flow: y.cf, closings: y.closings, debt_draw: y.draw, debt_repay: y.repay })),
  };
}

function canonicalJSON(input: unknown) {
  return JSON.stringify(input, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value);
}

type FloorFit = NonNullable<ReturnType<typeof apartmentFitTakeoff>>;
type ScheduleEvidence = Omit<FloorScheduleCheck, 'floors'> & { floors?: FloorScheduleCheck['floors'] | undefined };
type FitEvidence = Omit<FloorFit, 'ledger'> & { ledger?: FloorFit['ledger'] | undefined };

/** A floor can change at the same plan revision. Sort copies, retaining every repeated or missing record. */
export function apartmentFloorEvidenceId(method: string, schedule: ScheduleEvidence | null, fit: FitEvidence | null) {
  const rows = (items: readonly object[]) => items.map(canonicalJSON).sort();
  const byBuilding = (items: readonly { buildingIds: string[] }[]) =>
    rows(items.map(row => ({ ...row, buildingIds: [...row.buildingIds].sort() })));
  return publishingReceipt('apartment-floors', method, 'v1', {
    schedule: schedule && {
      scheduled: schedule.scheduled, drawn: schedule.drawn, types: rows(schedule.types),
      buildings: byBuilding(schedule.buildings), floors: schedule.floors ? byBuilding(schedule.floors) : null,
    },
    fit: fit && {
      units: fit.units, mix: fit.mix, unavailableBuildings: [...fit.unavailableBuildings].sort(), ledger: fit.ledger ? rows(fit.ledger) : null,
    },
  });
}

/** Short deterministic identifier for the actual model inputs, not a server run or a sign-off. */
export function publishingReceipt(planKey: string, modelVersion: string, scenario: string, inputs: unknown) {
  const raw = canonicalJSON([planKey, modelVersion, scenario, inputs]);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
