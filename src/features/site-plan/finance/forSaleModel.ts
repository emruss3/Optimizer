/**
 * For-sale development on a rolling cadence (owner, 2026-12-01: "Usually you build and sell on a rolling cadence for
 * houses, such that your debt and equity peak out at one point in the project and then you recycle funds with sales into
 * the next home build").
 *
 * Monthly, from close (month 0):
 *  - land and closing at month 0; sitework, Metro fees and their soft costs spread over the site months;
 *  - homes start at the starts pace once the site is ready, each spending its vertical cost (home SF x $/SF + GC fee,
 *    plus soft costs) evenly over the build months;
 *  - a finished home closes after the sale lag, no faster than the sales pace;
 *  - one revolving construction loan funds a share of spend through its term and is repaid home by home at closing
 *    (the release: loan-to-cost of that home's cost and its share of land and sitework), interest paid monthly;
 *  - sale proceeds recycle: each month's closings pay that month's construction before any equity is called, and cash
 *    is held back whenever a later month would otherwise need new equity. So all equity goes in before any comes out,
 *    and equity peaks once.
 * Rates are fractions; money is dollars.
 */
import { CASH_NOISE, fundingIssue, irrAnnual, loanToCostIssue, waterfall, type ModelValues, type Position } from './devModel';
import { partnerShareIssue } from './inputLimits';

import { solveLand } from './supportedLand';

export interface SalePhase {
  label: string;
  homes: number;
  startMonth: number;
  heatedSf: number;
  price: number;
  verticalPsf: number;
  buildMonths: number;
  closingLag: number;
  startsPerMonth: number;
  closesPerMonth: number;
  releasePerHome?: number;
}

export interface SaleFacility {
  reference: string;
  basis: 'modeled' | 'quoted' | 'signed';
  cap: number;
  advance: number;
  interestReserve: number;
  maturityMonth: number;
  extensionMonths: number;
  extensionFee: number;
}

export interface ForSaleValues {
  phases?: SalePhase[] | undefined;
  facility?: SaleFacility | undefined;
  target_margin_on_cost: number;
  homes: number;
  home_sf: number;
  price_per_home: number;
  land: number;
  closing_pct: number;
  sitework: number;
  city_fees: number;
  vertical_psf: number;
  gc_fee_per_home: number;
  gc_fee_rate: number;
  gc_sitework_share: number;
  soft_pct: number;
  site_months: number;
  build_months: number;
  starts_per_month: number;
  sales_per_month: number;
  sale_lag_months: number;
  selling_cost_pct: number;
  price_growth: number;
  cost_growth: number;
  loan_ltc: number;
  sofr: number;
  loan_spread: number;
  loan_fee_pct: number;
  gp_coinvest_pct: number;
  pref_rate: number;
  tier2_hurdle_irr: number;
  tier2_lp_share: number;
  tier3_lp_share: number;
}
export type ForSaleKey = Exclude<keyof ForSaleValues, 'phases' | 'facility'>;

export interface ForSaleMonth {
  m: number;
  starts: number; underConstruction: number; finishedUnsold: number; closings: number; closedToDate: number;
  landAndSite: number; vertical: number; spend: number;
  revenue: number; sellingCosts: number; netSales: number;
  draw: number; repay: number; interest: number; loanFee: number; balance: number;
  /** cash before equity: net sales - spend + draw - repay - interest - fee */
  net: number;
  reserveChange: number; reserveBalance: number; facilityExtensionFee: number;
  contribution: number; distribution: number; held: number;
  /** equity in the deal: contributions less distributions to date (never below zero for the chart) */
  equityOut: number;
  cf: number; amFee: number;
}

export interface ForSaleResult {
  months: ForSaleMonth[];
  timeline: { siteReady: number; firstStart: number; lastStart: number; firstClosing: number; lastClosing: number; duration: number };
  totals: {
    revenue: number; sellingCosts: number; netSales: number;
    land: number; closing: number; sitework: number; cityFees: number; siteSoft: number; vertical: number; verticalSoft: number;
    interest: number; loanFee: number; totalCost: number; profit: number; marginOnCost: number; marginOnRevenue: number;
    costPerHome: number; pricePerHome: number;
  };
  capital: { peakDebt: number; peakDebtMonth: number; peakEquity: number; peakEquityMonth: number; equityIn: number; equityOut: number; peakExposure: number };
  returns: { irr: number; multiple: number; profit: number };
  waterfall: { lp: Position; gpCo: Position; gp: Position; promote: number; tier1: number; tier2: number; tier3: number };
  rate: number;
  phaseSchedule?: Array<{ phase: SalePhase; firstStart: number; firstClosing: number; lastClosing: number }>;
  facility?: { terms: SaleFacility; dueMonth: number; debtBeyondTerm: boolean };
}

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);

/** The month each home starts and closes, at the paces given (whole homes; a fractional pace accumulates) */
export function schedule(v: Pick<ForSaleValues, 'homes' | 'site_months' | 'build_months' | 'starts_per_month' | 'sales_per_month' | 'sale_lag_months'>) {
  const n = Math.max(0, Math.round(v.homes));
  const H = Math.max(0, Math.round(v.site_months)), B = Math.max(1, Math.round(v.build_months)), lag = Math.max(0, Math.round(v.sale_lag_months));
  const sp = Math.max(0.01, v.starts_per_month), cp = Math.max(0.01, v.sales_per_month);
  const start: number[] = [], finish: number[] = [], close: number[] = [];
  // the i-th home (0-based) starts in the first month whose cumulative pace reaches i+1
  for (let i = 0; i < n; i++) { const s = H + 1 + Math.floor(i / sp + 1e-9); start.push(s); finish.push(s + B - 1); }
  // closings, in finish order: the k-th home closes no earlier than its finish plus the lag, and no earlier than the
  // first closing plus k / sales pace (the market absorbs homes at the sales pace; unsold homes wait as inventory)
  const first = n ? finish[0]! + lag : 0;
  for (let i = 0; i < n; i++) close.push(Math.max(finish[i]! + lag, first + Math.floor(i / cp + 1e-9), i ? close[i - 1]! : 0));
  return { start, finish, close, H, B };
}

const integer = (n: number, min: number) => Number.isInteger(n) && n >= min;
const amount = (n: number, min = 0) => Number.isFinite(n) && n >= min;

export function saleFundingIssue(v: ForSaleValues) {
  const issue = fundingIssue(v) ?? partnerShareIssue(v);
  const f = v.facility;
  if (issue || !f) return issue;
  const invalid = (message: string) => ({ key: 'facility' as const, message });
  if (loanToCostIssue(f.advance)) return invalid('Enter a facility advance from 0% to 100%');
  if (!amount(f.cap, 1)) return invalid('Enter a borrowing cap of $1 or more');
  if (!integer(f.maturityMonth, 1)) return invalid('Enter a whole maturity month of 1 or more');
  if (!integer(f.extensionMonths, 0)) return invalid('Enter a whole number of extension months, at least 0');
  if (!amount(f.interestReserve) || !amount(f.extensionFee)) return invalid('Enter a nonnegative interest reserve and extension fee');
  if (f.extensionMonths === 0 && f.extensionFee > 0) return invalid('An extension fee requires at least one extension month');
  if (!['modeled', 'quoted', 'signed'].includes(f.basis)) return invalid('Select the facility basis');
  if (f.basis !== 'modeled' && (typeof f.reference !== 'string' || !f.reference.trim()))
    return invalid('Quoted or signed terms require a document reference');
  return null;
}

export function saleProgramIssue(v: ForSaleValues): string | null {
  const issue = saleFundingIssue(v);
  if (issue) return issue.message;
  if (v.phases?.length) {
    if (v.phases.reduce((count, p) => count + p.homes, 0) !== v.homes) return 'Phase homes must match the selected plan count';
    for (const p of v.phases) {
      if (typeof p.label !== 'string' || !p.label.trim() || !integer(p.homes, 1) || !integer(p.startMonth, 1)
        || !integer(p.buildMonths, 1) || !integer(p.closingLag, 0) || !amount(p.price, 1)
        || !amount(p.heatedSf, 1) || !amount(p.verticalPsf, 1) || !amount(p.closesPerMonth, .01)
        || !amount(p.startsPerMonth, .01) || (p.releasePerHome != null && !amount(p.releasePerHome))) return 'Complete each phase with valid prices, costs, dates and paces';
      const finish = p.startMonth + p.buildMonths - 1 + p.closingLag
        + Math.floor((p.homes - 1) / Math.min(p.startsPerMonth, p.closesPerMonth) + 1e-9);
      if (finish + Math.max(0, Math.round(v.site_months) + 1 - p.startMonth) > 900) return 'The selected phase schedule exceeds the 900-month model horizon';
    }
  }
  return null;
}

type ScheduledHome = { start: number; finish: number; close: number; sf: number; price: number; psf: number; release?: number | undefined };

export function runForSale(v: ForSaleValues): ForSaleResult {
  const issue = saleProgramIssue(v);
  const f = issue ? undefined : v.facility;
  const phases = !issue && v.phases?.length ? v.phases : null;
  const rate = v.sofr + v.loan_spread;
  const H = Math.max(0, Math.round(v.site_months));
  const phaseSchedule: NonNullable<ForSaleResult['phaseSchedule']> = [];
  const scheduled: ScheduledHome[] = [];
  if (phases) {
    for (const phase of phases) {
      const sch = schedule({ homes: phase.homes, site_months: Math.max(H, phase.startMonth - 1),
        build_months: phase.buildMonths, sale_lag_months: phase.closingLag,
        starts_per_month: phase.startsPerMonth, sales_per_month: phase.closesPerMonth });
      phaseSchedule.push({ phase, firstStart: sch.start[0]!, firstClosing: sch.close[0]!, lastClosing: sch.close[sch.close.length - 1]! });
      sch.start.forEach((start, i) => scheduled.push({ start, finish: sch.finish[i]!, close: sch.close[i]!,
        sf: phase.heatedSf, price: phase.price, psf: phase.verticalPsf, release: phase.releasePerHome }));
    }
  } else {
    const sch = schedule(v);
    sch.start.forEach((start, i) => scheduled.push({ start, finish: sch.finish[i]!, close: sch.close[i]!,
      sf: v.home_sf, price: v.price_per_home, psf: v.vertical_psf }));
  }
  const n = scheduled.length;
  const T = scheduled.reduce((last, item) => Math.max(last, item.close), H);
  const months: ForSaleMonth[] = Array.from({ length: T + 1 }, (_, m) => ({
    m, starts: 0, underConstruction: 0, finishedUnsold: 0, closings: 0, closedToDate: 0, landAndSite: 0, vertical: 0, spend: 0,
    revenue: 0, sellingCosts: 0, netSales: 0, draw: 0, repay: 0, interest: 0, loanFee: 0, balance: 0, net: 0, reserveChange: 0, reserveBalance: 0, facilityExtensionFee: 0,
    contribution: 0, distribution: 0, held: 0, equityOut: 0, cf: 0, amFee: 0,
  }));
  // land, closing, sitework, fees and their soft costs: the horizontal basis, shared equally by every home
  const closing = v.land * v.closing_pct;
  const siteSoft = (v.sitework + v.city_fees) * v.soft_pct;
  const horizontal = v.land + closing + v.sitework + v.city_fees + siteSoft;
  months[0]!.landAndSite += v.land + closing;
  for (let m = 1; m <= Math.max(1, H); m++) { if (months[m]) months[m]!.landAndSite += (v.sitework + v.city_fees + siteSoft) / Math.max(1, H); }
  const perLot = n ? horizontal / n : 0;
  // each home: its vertical cost (escalated from close to its start), spread over its build months
  const homeCost: number[] = [];
  let verticalHard = 0, verticalSoft = 0;
  for (let i = 0; i < n; i++) {
    const h = scheduled[i]!;
    const build = h.finish - h.start + 1;
    const esc = (1 + v.cost_growth) ** (h.start / 12);
    const houseConstruction = h.sf * h.psf * esc;
    const gcFee = n === 1
      ? (houseConstruction + v.sitework * (v.gc_sitework_share ?? 0)) * (v.gc_fee_rate ?? 0.175)
      : v.gc_fee_per_home * esc;
    const hard = houseConstruction + gcFee;
    const total = hard * (1 + v.soft_pct);
    verticalHard += hard; verticalSoft += hard * v.soft_pct; homeCost.push(total);
    for (let k = 0; k < build; k++) months[h.start + k]!.vertical += total / build;
    months[h.start]!.starts += 1;
    const c = h.close;
    months[c]!.closings += 1;
    const price = h.price * (1 + v.price_growth) ** (c / 12);
    months[c]!.revenue += price; months[c]!.sellingCosts += price * v.selling_cost_pct;
  }
  const starts = new Array<number>(T + 2).fill(0), unsold = new Array<number>(T + 2).fill(0);
  const loanRelease = new Array<number>(T + 1).fill(0);
  const advance = f?.advance ?? v.loan_ltc;
  const dueMonth = f ? f.maturityMonth + f.extensionMonths : T;
  scheduled.forEach((h, i) => {
    starts[h.start]!++; starts[h.finish + 1]!--;
    if (h.close > h.finish + 1) { unsold[h.finish + 1]!++; unsold[h.close]!--; }
    loanRelease[h.close]! += h.release ?? advance * (homeCost[i]! + perLot);
  });
  let bal = 0, reserveBal = 0, active = 0, inventory = 0, closed = 0;
  for (const r of months) {
    r.spend = r.landAndSite + r.vertical; r.netSales = r.revenue - r.sellingCosts;
    active += starts[r.m]!; inventory += unsold[r.m]!; closed += r.closings;
    r.underConstruction = active; r.finishedUnsold = inventory; r.closedToDate = closed;
    // Draw before closings through the last committed month. Existing debt still accrues interest until payoff.
    if (r.m <= dueMonth) r.draw = f ? Math.max(0, Math.min(r.spend * advance, f.cap - bal)) : r.spend * advance;
    r.interest = (bal + r.draw / 2) * rate / 12;
    if (f && r.m === f.maturityMonth + 1 && f.extensionMonths > 0 && bal > 0) r.facilityExtensionFee = f.extensionFee;
    bal += r.draw;
    r.repay = n && r.m === T ? bal : Math.min(bal, loanRelease[r.m]!);
    bal -= r.repay;
    if (Math.abs(bal) < CASH_NOISE) bal = 0;
    r.balance = bal;
    const prior = reserveBal;
    const funded = r.m === 0 ? (f?.interestReserve ?? 0) : prior;
    reserveBal = r.m === T ? 0 : Math.max(0, funded - r.interest);
    r.reserveBalance = reserveBal;
    r.reserveChange = reserveBal - prior;
  }
  const peakDebt = months.reduce((peak, m) => Math.max(peak, m.balance), 0);
  const fee = v.loan_fee_pct * (f?.cap ?? peakDebt);
  months[0]!.loanFee = fee;
  for (const r of months) r.net = r.netSales - r.spend + r.draw - r.repay - r.interest - r.loanFee - r.reserveChange - r.facilityExtensionFee;
  // recycling: equity is called only when cash runs out; cash is held back while any later month would need equity
  const nets = months.map(r => r.net);
  const prefix = [0];
  for (const net of nets) prefix.push(prefix[prefix.length - 1]! + net);
  const minimum = prefix.slice();
  for (let j = minimum.length - 2; j >= 0; j--) minimum[j] = Math.min(minimum[j]!, minimum[j + 1]!);
  let cash = 0;
  for (let t = 0; t < months.length; t++) {
    const r = months[t]!;
    cash += nets[t]!;
    if (cash < 0) { r.contribution = -cash; cash = 0; }
    // the worst cumulative shortfall ahead: what must stay in hand so no later month calls equity
    let reserve = prefix[t + 1]! - minimum[t + 1]!;
    if (!phases && !f) {
      let running = 0;
      reserve = 0;
      for (let j = t + 1; j < nets.length; j++) { running += nets[j]!; reserve = Math.max(reserve, -running); }
    }
    if (cash > reserve) { r.distribution = cash - reserve; cash = reserve; }
    r.held = cash;
    r.cf = r.distribution - r.contribution;
  }
  let out = 0;
  for (const r of months) { out += r.contribution - r.distribution; r.equityOut = Math.max(0, out); }
  const equityIn = sum(months.map(r => r.contribution)), equityBack = sum(months.map(r => r.distribution));
  const peakEquity = Math.max(0, ...months.map(r => r.equityOut));
  const peakEquityMonth = months.find(r => r.equityOut === peakEquity)?.m ?? 0;
  const peakDebtMonth = months.find(r => r.balance === peakDebt)?.m ?? 0;
  const peakExposure = Math.max(0, ...months.map(r => r.equityOut + r.balance));
  const interest = sum(months.map(r => r.interest));
  const revenue = sum(months.map(r => r.revenue)), sellingCosts = sum(months.map(r => r.sellingCosts));
  const loanFee = fee + sum(months.map(r => r.facilityExtensionFee));
  const totalCost = horizontal + verticalHard + verticalSoft + interest + loanFee;
  const profit = revenue - sellingCosts - totalCost;
  const wf = waterfall(months as never, { gp_coinvest_pct: v.gp_coinvest_pct, pref_rate: v.pref_rate, tier2_hurdle_irr: v.tier2_hurdle_irr, tier2_lp_share: v.tier2_lp_share, tier3_lp_share: v.tier3_lp_share } as ModelValues);
  return {
    months,
    timeline: { siteReady: H, firstStart: n ? scheduled.reduce((m, h) => Math.min(m, h.start), T) : 0,
      lastStart: scheduled.reduce((m, h) => Math.max(m, h.start), 0),
      firstClosing: n ? scheduled.reduce((m, h) => Math.min(m, h.close), T) : 0, lastClosing: T, duration: T },
    totals: {
      revenue, sellingCosts, netSales: revenue - sellingCosts, land: v.land, closing, sitework: v.sitework, cityFees: v.city_fees, siteSoft,
      vertical: verticalHard, verticalSoft, interest, loanFee, totalCost, profit,
      marginOnCost: totalCost > 0 ? profit / totalCost : NaN, marginOnRevenue: revenue > 0 ? profit / revenue : NaN,
      costPerHome: n ? totalCost / n : 0, pricePerHome: n ? revenue / n : 0,
    },
    capital: { peakDebt, peakDebtMonth, peakEquity, peakEquityMonth, equityIn, equityOut: equityBack, peakExposure },
    returns: { irr: irrAnnual(months.map(r => r.cf)), multiple: equityIn > 0 ? equityBack / equityIn : NaN, profit: equityBack - equityIn },
    waterfall: { lp: wf.lp, gpCo: wf.gpCo, gp: wf.gp, promote: wf.promote, tier1: wf.tier1, tier2: wf.tier2, tier3: wf.tier3 },
    rate,
    ...(phases ? { phaseSchedule } : {}),
    ...(f ? { facility: { terms: f, dueMonth, debtBeyondTerm: months.some(m => m.m >= dueMonth && m.balance > 0) } } : {}),
  };
}

/** Where the site-work figure comes from, in the words every sheet uses: the plan's takeoff, or an allowance. One
 *  line cannot be both (site audit 12-10, NUM-6: `05 Budget & Basis` said "Engine site takeoff" while `07 Assumptions`
 *  said "Priced per lot, not from a takeoff" for the same $1,639,133). */
export const SITEWORK_TAKEOFF = 'From the plan\'s takeoff, priced from the cost library';
export const SITEWORK_ALLOWANCE = 'Allowance per lot, not from the plan\'s takeoff';
export const siteworkBasis = (specs: Array<{ key: string; source: string }>): string =>
  specs.find(sp => sp.key === 'sitework')?.source ?? 'Site work as entered';

/** Annual roll-up: year 0 is closing (month 0), year n is months 12(n-1)+1 .. 12n */
export function missingSaleBasis(v: ForSaleValues): string | undefined {
  const issue = saleProgramIssue(v);
  if (issue) return issue;
  if (!(v.homes > 0)) return 'Add homes to estimate land';
  if (!v.phases?.length && !(v.price_per_home > 0)) return 'Enter a sale price to estimate land';
  if (!(v.target_margin_on_cost >= 0)) return 'Enter a nonnegative profit target';
  return undefined;
}

export function forSaleLand(v: ForSaleValues): number | null {
  if (missingSaleBasis(v)) return null;
  return solveLand(land => {
    const { profit, totalCost } = runForSale({ ...v, land }).totals;
    return profit - v.target_margin_on_cost * totalCost;
  });
}

export function forSaleByYear(r: ForSaleResult) {
  const years = Math.ceil(r.timeline.duration / 12);
  return Array.from({ length: years + 1 }, (_, y) => {
    const rows = r.months.filter(x => (y === 0 ? x.m === 0 : x.m > 12 * (y - 1) && x.m <= 12 * y));
    const s = (k: keyof ForSaleMonth) => sum(rows.map(x => x[k] as number));
    return { year: y, starts: s('starts'), closings: s('closings'), landAndSite: s('landAndSite'), vertical: s('vertical'), netSales: s('netSales'), draw: s('draw'), repay: s('repay'), interest: s('interest') + s('loanFee') + s('facilityExtensionFee'), reserveChange: s('reserveChange'), contribution: s('contribution'), distribution: s('distribution'), cf: s('cf') };
  });
}
