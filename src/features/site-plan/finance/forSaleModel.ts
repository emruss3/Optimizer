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
 *  - one revolving construction loan funds loan-to-cost of every month's spend and is repaid home by home at closing
 *    (the release: loan-to-cost of that home's cost and its share of land and sitework), interest paid monthly;
 *  - sale proceeds recycle: each month's closings pay that month's construction before any equity is called, and cash
 *    is held back whenever a later month would otherwise need new equity. So all equity goes in before any comes out,
 *    and equity peaks once.
 * Rates are fractions; money is dollars.
 */
import { irrAnnual, waterfall, type ModelValues, type Position } from './devModel';

import { solveLand } from './supportedLand';

export interface ForSaleValues {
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
export type ForSaleKey = keyof ForSaleValues;

export interface ForSaleMonth {
  m: number;
  starts: number; underConstruction: number; finishedUnsold: number; closings: number; closedToDate: number;
  landAndSite: number; vertical: number; spend: number;
  revenue: number; sellingCosts: number; netSales: number;
  draw: number; repay: number; interest: number; loanFee: number; balance: number;
  /** cash before equity: net sales - spend + draw - repay - interest - fee */
  net: number;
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

export function runForSale(v: ForSaleValues): ForSaleResult {
  const sch = schedule(v);
  const n = sch.start.length;
  const rate = v.sofr + v.loan_spread;
  const T = n ? Math.max(...sch.close) : sch.H;
  const months: ForSaleMonth[] = Array.from({ length: T + 1 }, (_, m) => ({
    m, starts: 0, underConstruction: 0, finishedUnsold: 0, closings: 0, closedToDate: 0, landAndSite: 0, vertical: 0, spend: 0,
    revenue: 0, sellingCosts: 0, netSales: 0, draw: 0, repay: 0, interest: 0, loanFee: 0, balance: 0, net: 0,
    contribution: 0, distribution: 0, held: 0, equityOut: 0, cf: 0, amFee: 0,
  }));
  // land, closing, sitework, fees and their soft costs: the horizontal basis, shared equally by every home
  const closing = v.land * v.closing_pct;
  const siteSoft = (v.sitework + v.city_fees) * v.soft_pct;
  const horizontal = v.land + closing + v.sitework + v.city_fees + siteSoft;
  months[0]!.landAndSite += v.land + closing;
  const H = sch.H;
  for (let m = 1; m <= Math.max(1, H); m++) { if (months[m]) months[m]!.landAndSite += (v.sitework + v.city_fees + siteSoft) / Math.max(1, H); }
  const perLot = n ? horizontal / n : 0;
  // each home: its vertical cost (escalated from close to its start), spread over its build months
  const homeCost: number[] = [];
  let verticalHard = 0, verticalSoft = 0;
  for (let i = 0; i < n; i++) {
    const esc = (1 + v.cost_growth) ** (sch.start[i]! / 12);
    const houseConstruction = v.home_sf * v.vertical_psf * esc;
    const gcFee = n === 1
      ? (houseConstruction + v.sitework * (v.gc_sitework_share ?? 0)) * (v.gc_fee_rate ?? 0.175)
      : v.gc_fee_per_home * esc;
    const hard = houseConstruction + gcFee;
    const total = hard * (1 + v.soft_pct);
    verticalHard += hard; verticalSoft += hard * v.soft_pct; homeCost.push(total);
    for (let k = 0; k < sch.B; k++) { const mm = sch.start[i]! + k; if (months[mm]) months[mm]!.vertical += total / sch.B; }
    months[sch.start[i]!]!.starts += 1;
    const c = sch.close[i]!;
    months[c]!.closings += 1;
    const price = v.price_per_home * (1 + v.price_growth) ** (c / 12);
    months[c]!.revenue += price; months[c]!.sellingCosts += price * v.selling_cost_pct;
  }
  for (const r of months) {
    r.spend = r.landAndSite + r.vertical; r.netSales = r.revenue - r.sellingCosts;
    r.underConstruction = sch.start.filter((s, i) => s <= r.m && sch.finish[i]! >= r.m).length;
    r.finishedUnsold = sch.finish.filter((f, i) => f < r.m && sch.close[i]! > r.m).length;
    r.closedToDate = sch.close.filter(c => c <= r.m).length;
  }
  // the revolving loan: loan-to-cost of each month's spend, released home by home at closing
  const release = homeCost.map(c => v.loan_ltc * (c + perLot));
  let bal = 0;
  for (const r of months) {
    r.draw = r.spend * v.loan_ltc;
    const due = sch.close.reduce((s, c, i) => (c === r.m ? s + release[i]! : s), 0);
    r.interest = (bal + r.draw / 2) * rate / 12;
    bal += r.draw;
    r.repay = Math.min(bal, due);
    bal -= r.repay;
    r.balance = bal;
  }
  const peakDebt = Math.max(0, ...months.map(r => r.balance)); // month-end balance, as the chart draws it
  const fee = peakDebt * v.loan_fee_pct;
  months[0]!.loanFee = fee;
  for (const r of months) r.net = r.netSales - r.spend + r.draw - r.repay - r.interest - r.loanFee;
  // recycling: equity is called only when cash runs out; cash is held back while any later month would need equity
  const nets = months.map(r => r.net);
  let cash = 0;
  for (let t = 0; t < months.length; t++) {
    const r = months[t]!;
    cash += nets[t]!;
    if (cash < 0) { r.contribution = -cash; cash = 0; }
    // the worst cumulative shortfall ahead: what must stay in hand so no later month calls equity
    let run = 0, worst = 0;
    for (let s = t + 1; s < months.length; s++) { run += nets[s]!; worst = Math.min(worst, run); }
    const reserve = -worst;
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
  const totalCost = horizontal + verticalHard + verticalSoft + interest + fee;
  const profit = revenue - sellingCosts - totalCost;
  const wf = waterfall(months as never, { gp_coinvest_pct: v.gp_coinvest_pct, pref_rate: v.pref_rate, tier2_hurdle_irr: v.tier2_hurdle_irr, tier2_lp_share: v.tier2_lp_share, tier3_lp_share: v.tier3_lp_share } as ModelValues);
  return {
    months,
    timeline: { siteReady: H, firstStart: n ? Math.min(...sch.start) : 0, lastStart: n ? Math.max(...sch.start) : 0, firstClosing: n ? Math.min(...sch.close) : 0, lastClosing: T, duration: T },
    totals: {
      revenue, sellingCosts, netSales: revenue - sellingCosts, land: v.land, closing, sitework: v.sitework, cityFees: v.city_fees, siteSoft,
      vertical: verticalHard, verticalSoft, interest, loanFee: fee, totalCost, profit,
      marginOnCost: totalCost > 0 ? profit / totalCost : NaN, marginOnRevenue: revenue > 0 ? profit / revenue : NaN,
      costPerHome: n ? totalCost / n : 0, pricePerHome: n ? revenue / n : 0,
    },
    capital: { peakDebt, peakDebtMonth, peakEquity, peakEquityMonth, equityIn, equityOut: equityBack, peakExposure },
    returns: { irr: irrAnnual(months.map(r => r.cf)), multiple: equityIn > 0 ? equityBack / equityIn : NaN, profit: equityBack - equityIn },
    waterfall: { lp: wf.lp, gpCo: wf.gpCo, gp: wf.gp, promote: wf.promote, tier1: wf.tier1, tier2: wf.tier2, tier3: wf.tier3 },
    rate,
  };
}

/** Annual roll-up: year 0 is closing (month 0), year n is months 12(n-1)+1 .. 12n */
export function missingSaleBasis(v: ForSaleValues): string | undefined {
  if (!(v.homes > 0)) return 'Add homes to estimate land';
  if (!(v.price_per_home > 0)) return 'Enter a sale price to estimate land';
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
    return { year: y, starts: s('starts'), closings: s('closings'), landAndSite: s('landAndSite'), vertical: s('vertical'), netSales: s('netSales'), draw: s('draw'), repay: s('repay'), interest: s('interest') + s('loanFee'), contribution: s('contribution'), distribution: s('distribution'), cf: s('cf') };
  });
}
