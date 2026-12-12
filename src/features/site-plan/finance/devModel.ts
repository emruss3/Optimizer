/**
 * The Financials tab's development model (finance v5, 2026-12-01): ground-up multifamily rental, monthly.
 *
 * Every figure is a row × month formula over the inputs, written so the Excel export can repeat it cell for cell
 * (`excelExport.ts` emits the same formulas; its 12 Tie-Out tab compares the workbook to this model). Rates are
 * fractions (0.05 = 5%). Month 0 is closing; construction runs months 1..C; homes deliver at C + 1 and lease up
 * evenly over L months; the sale closes at month X = C + 12 × hold on the following 12 months' NOI.
 */

import { rentalLimitIssue } from './inputLimits';
import { solveLand } from './supportedLand';

export const UNIT_TYPES = ['studio', '1br', '2br', '3br'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];
export const UNIT_LABEL: Record<UnitType, string> = { studio: 'Studio', '1br': '1 bed', '2br': '2 bed', '3br': '3 bed' };

export interface Program {
  units: Record<UnitType, number>;
  netSf: Record<UnitType, number>;
  gsf: number;
  stories: number | null;
  stalls: number | null;
  siteAcres: number | null;
}

const rentableArea = (p: Program) => UNIT_TYPES.reduce((total, t) => total + p.units[t] * p.netSf[t], 0);

/** The mix and floor area are shared by all cases. Keep invalid entries editable, but withhold returns. */
export function programAreaIssue(p: Program): string | null {
  if (!Number.isFinite(p.gsf) || p.gsf <= 0) return 'Enter a positive gross building area in Development Budget.';
  for (const t of UNIT_TYPES) {
    if (!Number.isSafeInteger(p.units[t]) || p.units[t] < 0) return `Enter a whole, nonnegative home count for ${UNIT_LABEL[t]}.`;
    if (!Number.isFinite(p.netSf[t]) || p.netSf[t] < 0 || (p.units[t] > 0 && p.netSf[t] === 0))
      return `Check the average net area for ${UNIT_LABEL[t]}. Each unit type with homes needs a positive area.`;
  }
  const net = rentableArea(p);
  if (!(net > 0)) return 'Enter at least one home with a positive net area in Revenue & Lease-up.';
  if (net > p.gsf) return `Net area of ${net.toLocaleString('en-US')} sq ft exceeds the gross building area of ${p.gsf.toLocaleString('en-US')} sq ft.`;
  return null;
}

/** Every input of the model, by key. Rates are fractions; money is dollars; rents are monthly. */
export interface ModelValues {
  rent_studio: number; rent_1br: number; rent_2br: number; rent_3br: number;
  land: number; closing_pct: number; acq_fee_pct: number; city_fees: number;
  hard_cost_psf: number; sitework: number; hard_contingency_pct: number; soft_pct: number; dev_fee_pct: number;
  construction_months: number; absorption_units_per_month: number;
  vacancy: number; credit_loss_pct: number; bad_debt_pct: number; concession_months: number;
  other_income_per_occupied_unit: number; rent_growth: number; expense_growth: number;
  utilities_per_unit: number; repairs_per_unit: number; contract_services_per_unit: number; marketing_per_unit: number;
  ga_per_unit: number; insurance_per_unit: number; replacement_reserve_per_unit: number; payroll_per_unit: number;
  mgmt_fee_pct: number; tax_appraisal_share_of_cost: number; assessment_ratio: number; tax_rate_per_100: number;
  loan_ltc: number; sofr: number; loan_spread: number; loan_fee_pct: number;
  exit_cap: number; sale_cost_pct: number; hold_years: number;
  gp_coinvest_pct: number; pref_rate: number; tier2_hurdle_irr: number; tier2_lp_share: number; tier3_lp_share: number; am_fee_pct: number;
  target_value_to_cost: number;
}
export type ModelKey = keyof ModelValues;

/** Each advance funds a fraction of that month's costs. Zero and full funding are both modeled. */
export function loanToCostIssue(share: number): string | null {
  return Number.isFinite(share) && share >= 0 && share <= 1 ? null : 'Enter a loan-to-cost percentage from 0% to 100%';
}

type FundingInputs = Pick<ModelValues, 'loan_ltc' | 'land' | 'sitework'>;

/** Check the effective purchase price and site budget. Residual estimates and individual credits are separate. */
export function fundingIssue(v: FundingInputs): { key: keyof FundingInputs; message: string } | null {
  const loan = loanToCostIssue(v.loan_ltc);
  if (loan) return { key: 'loan_ltc', message: loan };
  if (!Number.isFinite(v.land) || v.land < 0) return { key: 'land', message: 'Enter a land purchase price of $0 or more' };
  if (!Number.isFinite(v.sitework) || v.sitework < 0) return { key: 'sitework', message: 'Enter a sitework budget of $0 or more' };
  return null;
}

export function rentalCaseIssue(v: ModelValues) {
  return fundingIssue(v) ?? rentalLimitIssue(v);
}

export const FIXED_OPEX_KEYS: ModelKey[] = ['utilities_per_unit', 'repairs_per_unit', 'contract_services_per_unit', 'marketing_per_unit', 'ga_per_unit', 'insurance_per_unit', 'replacement_reserve_per_unit'];

export interface MonthRow {
  m: number;
  spend: number; loanFee: number; carry: number; draw: number; balance: number; interest: number;
  occupancy: number; gpr: number; vacancyLoss: number; concessions: number; creditLoss: number; badDebt: number; other: number; egi: number;
  fixedOpex: number; payroll: number; mgmt: number; tax: number; noi: number; amFee: number;
  gross: number; selling: number; payoff: number; cf: number;
}

export interface Budget {
  land: number; closing: number; acqFee: number; cityFees: number;
  hard: number; sitework: number; contingency: number; soft: number; devFee: number;
  direct: number; loanCommitment: number; loanFee: number; carry: number; interestToStabilization: number; total: number;
}

export interface WaterfallRow {
  m: number; cf: number; contribution: number; distributable: number;
  prefPaid: number; capPaid: number; tier1: number; tier2: number; tier3: number; pool: number; promote: number;
  lpIn: number; gpIn: number; lpOut: number; gpCoOut: number; lpNet: number; gpNet: number;
}
export interface Position { invested: number; distributed: number; profit: number; irr: number; multiple: number }

export interface ModelResult {
  program: Program & { totalUnits: number; netSfTotal: number; avgRent: number; gprMonthly: number };
  timeline: { construction: number; leaseUp: number; delivery: number; stabilization: number; exit: number };
  budget: Budget;
  rate: number;
  months: MonthRow[];
  stabilized: { gpr: number; egi: number; opex: number; noi: number; byLine: Array<{ key: string; label: string; amount: number }> };
  exit: { forwardNoi: number; gross: number; selling: number; payoff: number; net: number };
  returns: { equity: number; distributions: number; profit: number; irr: number; multiple: number; peakEquity: number; yieldOnCost: number; valueToCost: number; dscr: number; debtYield: number };
  waterfall: { rows: WaterfallRow[]; lp: Position; gpCo: Position; gp: Position; promote: number; tier1: number; tier2: number; tier3: number; amFees: number;
    /** balances left after the sale: unreturned capital, unpaid pref, and investor cash still short of the tier 2 hurdle */
    unpaid: { capital: number; pref: number; hurdle: number } };
  checks: Array<{ label: string; ok: boolean; detail: string }>;
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Tolerance in dollars for binary floating-point noise, not a cash-flow rounding rule. */
export const CASH_NOISE = 1e-6;

/** Monthly IRR by bisection, annualized; NaN without a material bracketed sign change. */
export function irrAnnual(flows: number[]): number {
  if (!flows.some(x => x > CASH_NOISE) || !flows.some(x => x < -CASH_NOISE)) return NaN;
  let last = flows.length - 1;
  while (Math.abs(flows[last]!) <= CASH_NOISE) last--;
  // Scale negative-rate NPV by a positive common factor before evaluating.
  // Trailing zeros are irrelevant to the root and must not cause underflow.
  const npv = (r: number) => flows.reduce((acc, x, i) =>
    Math.abs(x) <= CASH_NOISE ? acc : acc + x * (1 + r) ** (r < 0 ? last - i : -i), 0);
  let lo = -0.99, hi = 1;
  const lowSign = Math.sign(npv(lo));
  if (!Number.isFinite(lowSign) || lowSign === Math.sign(npv(hi))) return NaN;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    if (Math.sign(npv(mid)) === lowSign) lo = mid;
    else hi = mid;
  }
  return (1 + (lo + hi) / 2) ** 12 - 1;
}
export const monthlyRate = (annual: number) => (1 + annual) ** (1 / 12) - 1;

export function totalUnits(p: Program): number { return sum(UNIT_TYPES.map(t => p.units[t] ?? 0)); }
export function leaseUpMonths(p: Program, v: Pick<ModelValues, 'absorption_units_per_month'>): number {
  return Math.max(1, Math.ceil(totalUnits(p) / Math.max(0.1, v.absorption_units_per_month)));
}

export function budgetOf(p: Program, v: ModelValues) {
  const hard = p.gsf * v.hard_cost_psf;
  const construction = hard + v.sitework;
  const contingency = construction * v.hard_contingency_pct;
  const soft = construction * v.soft_pct;
  const devFee = construction * v.dev_fee_pct;
  const closing = v.land * v.closing_pct;
  const acqFee = v.land * v.acq_fee_pct;
  const direct = v.land + closing + acqFee + v.city_fees + construction + contingency + soft + devFee;
  const loanCommitment = direct * v.loan_ltc;
  return { hard, contingency, soft, devFee, closing, acqFee, direct, loanCommitment, loanFee: loanCommitment * v.loan_fee_pct };
}

export function runModel(p: Program, v: ModelValues): ModelResult {
  const units = totalUnits(p);
  const C = Math.max(1, Math.round(v.construction_months));
  const L = leaseUpMonths(p, v);
  const D = C + 1;                       // first month with homes
  const S = C + L;                       // stabilized
  const X = C + Math.max(1, Math.round(v.hold_years)) * 12; // sale
  const b = budgetOf(p, v);
  const rate = v.sofr + v.loan_spread;
  const gprBase = sum(UNIT_TYPES.map(t => (p.units[t] ?? 0) * v[`rent_${t}` as ModelKey]));
  const avgRent = units > 0 ? gprBase / units : 0;
  const fixedPerUnit = sum(FIXED_OPEX_KEYS.map(k => v[k]));
  const appraised = b.direct * v.tax_appraisal_share_of_cost;
  const taxAnnual = appraised * v.assessment_ratio * v.tax_rate_per_100 / 100;
  const landTaxMonthly = v.land * v.assessment_ratio * v.tax_rate_per_100 / 100 / 12;
  const constructionMonthly = (b.hard + v.sitework + b.contingency + b.soft + b.devFee) / C;
  const upfront = v.land + b.closing + b.acqFee + v.city_fees;

  // leased share after month m (continuous in m, so a fractional concession period works)
  const occFrac = (m: number) => (m < D ? 0 : Math.min((m - C) / L, 1)) * (1 - v.vacancy);
  const rows: MonthRow[] = [];
  let balance = 0;
  for (let m = 0; m <= X + 12; m++) {
    const spend = m === 0 ? upfront : m <= C ? constructionMonthly : 0;
    const loanFee = m === 0 ? b.loanFee : 0;
    const carry = m >= 1 && m <= C ? landTaxMonthly : 0;
    const open = m >= D;
    const rentG = open ? (1 + v.rent_growth) ** ((m - D) / 12) : 0;
    const expG = open ? (1 + v.expense_growth) ** ((m - D) / 12) : 0;
    const occupancy = occFrac(m);
    const gpr = gprBase * rentG;
    const collected = gpr * occupancy;
    // free rent on new leases runs over each lease's first months: the homes leased in the last `concession_months`
    // months pay no rent yet (same total as months × rent per lease, booked when it is not collected)
    const concessions = units * Math.max(0, occupancy - occFrac(m - v.concession_months)) * avgRent * rentG;
    const creditLoss = collected * v.credit_loss_pct;
    const badDebt = collected * v.bad_debt_pct;
    const other = units * occupancy * v.other_income_per_occupied_unit / 12 * rentG;
    const egi = collected - concessions - creditLoss - badDebt + other;
    const fixedOpex = open ? units * fixedPerUnit / 12 * expG : 0;
    const payroll = open ? units * v.payroll_per_unit / 12 * expG : 0;
    const mgmt = egi * v.mgmt_fee_pct;
    const tax = open ? taxAnnual / 12 * expG : 0;
    const noi = egi - fixedOpex - payroll - mgmt - tax;
    const amFee = Math.max(0, egi) * v.am_fee_pct;
    // the loan funds its share of direct spend as it is spent; interest on the average balance, paid monthly
    const draw = m <= X ? spend * v.loan_ltc : 0;
    const interest = m <= X ? (balance + draw / 2) * rate / 12 : 0;
    balance += draw;
    const row: MonthRow = { m, spend, loanFee, carry, draw, balance, interest, occupancy, gpr, vacancyLoss: gpr - collected, concessions, creditLoss, badDebt, other, egi,
      fixedOpex, payroll, mgmt, tax, noi, amFee, gross: 0, selling: 0, payoff: 0, cf: 0 };
    rows.push(row);
  }
  const forwardNoi = sum(rows.filter(r => r.m > X && r.m <= X + 12).map(r => r.noi));
  const gross = v.exit_cap > 0 ? forwardNoi / v.exit_cap : 0;
  const selling = gross * v.sale_cost_pct;
  const payoff = rows[X]!.balance;
  const months = rows.slice(0, X + 1);
  for (const r of months) {
    if (r.m === X) { r.gross = gross; r.selling = selling; r.payoff = payoff; }
    r.cf = -(r.spend + r.loanFee + r.carry) + r.draw - r.interest + r.noi - r.amFee + (r.gross - r.selling - r.payoff);
  }
  const cf = months.map(r => r.cf);
  const equity = sum(cf.filter(x => x < 0).map(x => -x));
  const distributions = sum(cf.filter(x => x > 0));
  let cumulative = 0, peakEquity = 0;
  for (const c of cf) { cumulative += c; peakEquity = Math.max(peakEquity, -cumulative); }
  const carry = sum(months.map(r => r.carry));
  const interestToStabilization = sum(months.filter(r => r.m <= S).map(r => r.interest));
  const total = b.direct + b.loanFee + carry + interestToStabilization;

  // stabilized year, untrended: full lease-up at stabilized occupancy, today's rents and costs
  const sGpr = gprBase * 12;
  const sCollected = sGpr * (1 - v.vacancy);
  const sEgi = sCollected * (1 - v.credit_loss_pct - v.bad_debt_pct) + units * (1 - v.vacancy) * v.other_income_per_occupied_unit;
  const lines = [
    ...FIXED_OPEX_KEYS.map(k => ({ key: k, label: k, amount: units * v[k] })),
    { key: 'payroll_per_unit', label: 'payroll_per_unit', amount: units * v.payroll_per_unit },
    { key: 'mgmt_fee_pct', label: 'mgmt_fee_pct', amount: sEgi * v.mgmt_fee_pct },
    { key: 'real_estate_tax', label: 'real_estate_tax', amount: taxAnnual },
  ];
  const sOpex = sum(lines.map(l => l.amount));
  const sNoi = sEgi - sOpex;

  const wf = waterfall(months, v);
  const areaIssue = programAreaIssue(p);
  const invalid = fundingIssue(v);
  const loanIssue = invalid?.key === 'loan_ltc' ? invalid.message : null;
  const costIssue = invalid?.key !== 'loan_ltc' ? invalid?.message : null;
  const limit = rentalLimitIssue(v);
  const checks = [
    ...(limit ? [{ label: 'Rental assumptions are in range', ok: false, detail: limit.message }] : []),
    { label: 'Rentable area fits the building', ok: !areaIssue, detail: areaIssue ?? 'Net area is positive and within gross area.' },
    { label: 'Direct cost equals the sum of its lines', ok: !costIssue && Math.abs(b.direct - (v.land + b.closing + b.acqFee + v.city_fees + b.hard + v.sitework + b.contingency + b.soft + b.devFee)) < 1, detail: costIssue ?? 'land, closing, acquisition fee, city fees, building, separate site construction, contingency, soft costs and developer fee' },
    { label: 'Every month of spend is funded', ok: months.every(r => r.spend + r.loanFee + r.carry <= r.draw + Math.max(0, -r.cf) + Math.max(0, r.noi) + 1e-6 || r.m === X), detail: 'loan draw plus equity covers each month' },
    { label: 'Loan drawn equals its share of direct cost', ok: !loanIssue && Math.abs(payoff - b.direct * v.loan_ltc) < 1, detail: loanIssue ?? `${Math.round(payoff)} vs ${Math.round(b.direct * v.loan_ltc)}` },
    { label: 'Waterfall tiers add up to the cash distributed', ok: Math.abs(wf.tier1 + wf.tier2 + wf.tier3 - distributions) < 1, detail: 'tier 1 + tier 2 + tier 3 = distributions' },
    { label: 'LP + GP cash equals project equity cash', ok: Math.abs(wf.lp.distributed + wf.gpCo.distributed + wf.promote - distributions) < 1, detail: 'no cash is lost between the project and the partners' },
  ];

  return {
    program: { ...p, totalUnits: units, netSfTotal: rentableArea(p), avgRent, gprMonthly: gprBase },
    timeline: { construction: C, leaseUp: L, delivery: D, stabilization: S, exit: X },
    budget: { land: v.land, closing: b.closing, acqFee: b.acqFee, cityFees: v.city_fees, hard: b.hard, sitework: v.sitework, contingency: b.contingency, soft: b.soft, devFee: b.devFee,
      direct: b.direct, loanCommitment: b.loanCommitment, loanFee: b.loanFee, carry, interestToStabilization, total },
    rate,
    months: rows,
    stabilized: { gpr: sGpr, egi: sEgi, opex: sOpex, noi: sNoi, byLine: lines },
    exit: { forwardNoi, gross, selling, payoff, net: gross - selling - payoff },
    returns: {
      equity, distributions, profit: distributions - equity, irr: irrAnnual(cf), multiple: equity > 0 ? distributions / equity : NaN, peakEquity,
      yieldOnCost: total > 0 ? sNoi / total : NaN, valueToCost: total > 0 ? (sNoi / v.exit_cap) / total : NaN,
      dscr: payoff * rate > 0 ? sNoi / (payoff * rate) : NaN, debtYield: payoff > 0 ? sNoi / payoff : NaN,
    },
    waterfall: wf,
    checks,
  };
}

/**
 * The equity waterfall, monthly: tier 1 pays the accrued preferred return then returns capital; tier 2 pays the
 * investor pool its tier-2 share until the pool reaches the IRR hurdle; tier 3 splits the rest. The investor pool is
 * LP and GP co-invest, pro rata. No catch-up, no clawback.
 */
export function waterfall(months: MonthRow[], v: ModelValues): ModelResult['waterfall'] {
  const gs = v.gp_coinvest_pct, ls = 1 - gs, t2 = Math.max(0.01, v.tier2_lp_share), t3 = v.tier3_lp_share;
  const prefRate = monthlyRate(v.pref_rate), hurdleRate = monthlyRate(v.tier2_hurdle_irr);
  let capital = 0, pref = 0, hurdle = 0;
  const rows: WaterfallRow[] = months.map(x => {
    const cf = x.cf, contribution = Math.max(0, -cf), distributable = Math.max(0, cf);
    if (x.m > 0) { pref += (capital + pref) * prefRate; hurdle *= 1 + hurdleRate; }
    capital += contribution; hurdle += contribution;
    const prefPaid = Math.min(pref, distributable); pref -= prefPaid;
    const capPaid = Math.min(capital, distributable - prefPaid); capital -= capPaid;
    const tier1 = prefPaid + capPaid, after1 = distributable - tier1;
    const tier2 = Math.min(after1, Math.max(0, hurdle - tier1) / t2), tier3 = after1 - tier2;
    const pool = tier1 + tier2 * t2 + tier3 * t3, promote = tier2 * (1 - t2) + tier3 * (1 - t3);
    hurdle -= pool;
    const lpIn = contribution * ls, gpIn = contribution * gs, lpOut = pool * ls, gpCoOut = pool * gs;
    return { m: x.m, cf, contribution, distributable, prefPaid, capPaid, tier1, tier2, tier3, pool, promote, lpIn, gpIn, lpOut, gpCoOut, lpNet: lpOut - lpIn, gpNet: gpCoOut - gpIn + promote };
  });
  const tot = (k: keyof WaterfallRow) => sum(rows.map(r => r[k] as number));
  const pos = (inK: keyof WaterfallRow, outK: keyof WaterfallRow, netK: keyof WaterfallRow, extra = 0): Position => {
    const invested = tot(inK), distributed = tot(outK) + extra;
    return { invested, distributed, profit: distributed - invested, irr: irrAnnual(rows.map(r => r[netK] as number)), multiple: invested > 0 ? distributed / invested : NaN };
  };
  const promote = tot('promote');
  return {
    rows,
    lp: pos('lpIn', 'lpOut', 'lpNet'),
    gpCo: { ...pos('gpIn', 'gpCoOut', 'gpNet'), irr: irrAnnual(rows.map(r => r.gpCoOut - r.gpIn)), distributed: tot('gpCoOut'), profit: tot('gpCoOut') - tot('gpIn') },
    gp: pos('gpIn', 'gpCoOut', 'gpNet', promote),
    promote, tier1: tot('tier1'), tier2: tot('tier2'), tier3: tot('tier3'),
    amFees: sum(months.map(r => r.amFee)),
    unpaid: { capital, pref, hurdle: Math.max(0, hurdle) },
  };
}

/** Annual roll-up of the monthly rows: year 0 is closing, year n is months 12(n-1)+1 .. 12n */
export function byYear(r: ModelResult): Array<{ year: number; spend: number; draw: number; interest: number; egi: number; noi: number; net: number; cf: number }> {
  const out = [];
  const years = Math.ceil(r.timeline.exit / 12);
  for (let y = 0; y <= years; y++) {
    const rows = r.months.filter(x => x.m <= r.timeline.exit && (y === 0 ? x.m === 0 : x.m > 12 * (y - 1) && x.m <= 12 * y));
    out.push({ year: y, spend: sum(rows.map(x => x.spend + x.loanFee + x.carry)), draw: sum(rows.map(x => x.draw)), interest: sum(rows.map(x => x.interest)),
      egi: sum(rows.map(x => x.egi)), noi: sum(rows.map(x => x.noi)), net: sum(rows.map(x => x.gross - x.selling - x.payoff)), cf: sum(rows.map(x => x.cf)) });
  }
  return out;
}

/** The land price at which stabilized value over total cost meets the target (secant on the model) */
export function residualLand(p: Program, v: ModelValues): { land: number; supported: boolean; vtcAtZero: number } {
  if (rentalCaseIssue(v)) return { land: 0, supported: false, vtcAtZero: NaN };
  const free = runModel(p, { ...v, land: 0 });
  const vtcAtZero = free.returns.valueToCost;
  const limit = v.target_value_to_cost > 0 && v.exit_cap > 0 && free.program.totalUnits > 0
    ? solveLand(land => {
      const r = land === 0 ? free : runModel(p, { ...v, land });
      return r.stabilized.noi / v.exit_cap - v.target_value_to_cost * r.budget.total;
    }) : null;
  return { land: limit ?? 0, supported: limit !== null, vtcAtZero };
}

/** A two-way grid of a result over two input changes */
export function sensitivity<T = number>(p: Program, v: ModelValues, rowKey: ModelKey, rowSteps: number[], colKey: ModelKey | 'rent_all', colSteps: number[], metric: (r: ModelResult) => T, mode: { row: 'add' | 'mul'; col: 'add' | 'mul' }): T[][] {
  const apply = (vals: ModelValues, k: ModelKey | 'rent_all', s: number, how: 'add' | 'mul'): ModelValues => {
    if (k === 'rent_all') return { ...vals, rent_studio: vals.rent_studio * (1 + s), rent_1br: vals.rent_1br * (1 + s), rent_2br: vals.rent_2br * (1 + s), rent_3br: vals.rent_3br * (1 + s) };
    return { ...vals, [k]: how === 'add' ? vals[k] + s : vals[k] * (1 + s) };
  };
  return rowSteps.map(rs => colSteps.map(cs => metric(runModel(p, apply(apply(v, rowKey, rs, mode.row), colKey, cs, mode.col)))));
}
