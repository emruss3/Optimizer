import { createWorkbookIrr } from './workbookIrr';
import { CASH_NOISE } from './devModel';
import { SHARE_LIMITS, checkedLimit, validateLimit } from './inputLimits';
/**
 * The for-sale Financials as a workbook in the firm's tab format (owner, 2026-12-01). Every input sits once on 07
 * Assumptions as a blue typed cell with a defined name and its source; 03 Proforma lays the rolling cadence out by
 * month as live formulas, exactly as `forSaleModel.ts` computes it:
 *  - cumulative starts at the starts pace once the site is ready; finishes after the build; closings no faster than the
 *    sales pace and no sooner than finish + lag;
 *  - each home's vertical cost (escalated from close to its start) spread over its build months;
 *  - one revolving loan: advances on spend through its term, released home by home at closing (loan-to-cost of that
 *    home's cost and its share of land and site work), interest paid monthly, origination fee on the cap or peak balance;
 *  - recycling: equity is called only when cash runs out, and cash is held back while any later month would need new
 *    equity, so all equity goes in before any comes out;
 *  - the monthly GP / LP waterfall.
 * 12 Tie-Out compares the workbook with the app and counts failures.
 */
import type ExcelJS from 'exceljs';
import type { HousePricingBasis } from '../api/planFinancials';
import { saleDesignRows, salePublicationBlock, saleStressCases } from './forSalePresentation';
import { sheet, band, text, put, f, colName, checkedCost, checkedLoanShare, validateCost, validateLoanShare, ACCT, NUM, PCT, MULT, FONT } from './excelExport';
import { missingSaleBasis, forSaleLand, siteworkBasis, type ForSaleResult, type ForSaleValues, type ForSaleKey } from './forSaleModel';

export interface ForSaleSpecLike { key: ForSaleKey; label: string; group: string; unit: string; value: number; source: string; ref: string; chosen?: boolean; locked?: boolean }
import type { AppliedSaleEvidence } from './SaleComps';
import type { ClosedHouseSale } from './HouseSaleEvidence';
export interface ForSaleWorkbookInput {
  closedSales?: ClosedHouseSale[];
  appliedSaleEvidence?: AppliedSaleEvidence | undefined;
  housePricing?: HousePricingBasis | undefined;
  landBasis?: string;
  askingPrice?: number | undefined;
  specs: ForSaleSpecLike[];
  values: ForSaleValues;
  result: ForSaleResult;
  address: string;
  zoning: string | null;
  planLine: string | null;
}

const FIRST = 4; // column D is month 0
/** 03 Proforma row numbers */
const R = {
  m: 4, cs: 5, starts: 6, cps: 7, csc: 8, cf_: 9, cc: 10, closings: 11, uc: 12, unsold: 13,
  price: 14, revenue: 15, selling: 16, netSales: 17, site: 18, vertical: 19, spend: 20,
  relCum: 21, draw: 22, interest: 23, repay: 24, balance: 25, fee: 26,
  net: 27, cumNet: 28, reserve: 29, before: 30, contrib: 31, distr: 32, held: 33, cf: 34, eqOut: 35, year: 36,
  // waterfall
  prefAcc: 38, pref1: 39, hurdle1: 40, cap1: 41, prefPaid: 42, capPaid: 43, tier1: 44, after1: 45, tier2: 46, tier3: 47,
  pool: 48, promote: 49, capEnd: 50, prefEnd: 51, hurdleEnd: 52, lpIn: 53, gpIn: 54, lpOut: 55, gpCoOut: 56, lpNet: 57, gpCoNet: 58, gpNet: 59, exposure: 60, intReserve: 61, reserveMove: 62, extension: 63,
} as const;

const fmtFor = (u: string) => (u === 'pct' ? PCT : u === 'months' || u === 'per_month' ? '0.00' : u === 'homes' || u === 'sf' ? NUM : ACCT);
const unitText: Record<string, string> = { usd: '$', pct: '%', months: 'months', per_month: 'homes / month', psf: '$ / home SF', sf: 'SF', homes: 'homes' };

export async function buildForSaleWorkbook(i: ForSaleWorkbookInput): Promise<ExcelJS.Workbook> {
  const issue = salePublicationBlock(i.values, i.result);
  if (issue) throw new RangeError(issue);
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook();
  wb.creator = 'Parcel Intelligence';
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  const name = (n: string, ref: string) => wb.definedNames.add(ref, n);
  const r = i.result;
  // months modelled: the app's last closing plus room for edits that slow the program (the tie-out flags any overflow)
  const MONTHS = Math.min(600, Math.max(60, Math.ceil((r.timeline.duration + 36) / 12) * 12));
  const MC = (m: number) => colName(FIRST + m);
  const LAST = MC(MONTHS);
  const P = (row: number) => `'03 Proforma'!$${MC(0)}$${row}:$${LAST}$${row}`;

  const s01 = sheet(wb, '01 Deal Summary', `${i.address} · For-Sale Deal Summary`, [46, 18, 18, 18, 18, 18, 18, 18, 18]);
  const s02 = sheet(wb, '02 Input Sources', 'Input Sources · where every input comes from', [34, 16, 16, 70, 40]);
  const s03 = sheet(wb, '03 Proforma', 'Proforma · monthly, rolling build and sell', [40, 4, 16], 100);
  s03.views = [{ showGridLines: false, zoomScale: 100, state: 'frozen', xSplit: 3, ySplit: 4 }];
  const s04 = sheet(wb, '04 Returns', 'Returns and capital', [48, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18]);
  const s05 = sheet(wb, '05 Budget & Basis', 'Development Budget & Basis', [46, 18, 16, 16, 50]);
  const design = saleDesignRows(i.housePricing);
  const mix = design.length ? sheet(wb, '06 Home Mix', 'Home mix · selected drawing at export', [38, 12, 12, 20, 20, 34]) : null;
  const s07 = sheet(wb, '07 Assumptions', 'Assumptions · blue = typed input, every one sourced', [30, 36, 16, 18, 70, 44]);
  const stress = i.values.homes > 1 ? sheet(wb, '10 Sensitivity', 'Downside sensitivity · app snapshot at export', [40, 18, 18, 18, 18, 18]) : null;
  const pricing = sheet(wb, '11 Pricing', 'Supported land price at the target profit on cost', [46, 24, 54]);
  const s12 = sheet(wb, '12 Tie-Out', 'Tie-Out · workbook formulas against the app', [46, 20, 20, 16, 10, 16]);
  const workbookIrr = createWorkbookIrr(wb);

  /* ---------- 07 Assumptions ---------- */
  band(s07, 3, ['Key', 'Assumption', 'Value', 'Unit', 'Source', 'Reference']);
  let row = 4;
  for (const g of ['Program and price', 'Cost', 'Cadence', 'Loan', 'Waterfall']) {
    text(s07, `A${row}`, g, { bold: true }); row++;
    for (const sp of i.specs.filter(x => x.group === g)) {
      text(s07, `A${row}`, sp.key); text(s07, `B${row}`, sp.label);
      put(s07, `C${row}`, i.values[sp.key], fmtFor(sp.unit), 'input', ['price_per_home', 'starts_per_month', 'sales_per_month', 'vertical_psf', 'land'].includes(sp.key));
      if (sp.key === 'land' || sp.key === 'sitework') validateCost(s07.getCell(`C${row}`));
      if (sp.key === 'loan_ltc') validateLoanShare(s07.getCell(`C${row}`));
      if (sp.key === 'gp_coinvest_pct' || sp.key === 'tier2_lp_share' || sp.key === 'tier3_lp_share') {
        validateLimit(s07.getCell(`C${row}`), SHARE_LIMITS[sp.key]);
      }
      text(s07, `D${row}`, unitText[sp.unit] ?? '');
      text(s07, `E${row}`, `${sp.chosen ? 'Chosen · ' : ''}${sp.source}`, { note: true }); text(s07, `F${row}`, sp.ref, { note: true });
      name(`in_${sp.key}`, `'07 Assumptions'!$C$${row}`);
      row++;
    }
    row++;
  }
  text(s07, `A${row}`, 'Calculated (do not type here)', { bold: true }); row++;
  const calcs: Array<[string, string, string, string]> = [
    ['calc_N', 'Homes', 'MAX(0,ROUND(in_homes,0))', NUM],
    ['calc_H', 'Site months (whole)', 'MAX(0,ROUND(in_site_months,0))', NUM],
    ['calc_B', 'Build months (whole)', 'MAX(1,ROUND(in_build_months,0))', NUM],
    ['calc_lag', 'Finish to closing (whole months)', 'MAX(0,ROUND(in_sale_lag_months,0))', NUM],
    ['calc_sp', 'Starts pace', 'MAX(0.01,in_starts_per_month)', '0.00'],
    ['calc_cp', 'Sales pace', 'MAX(0.01,in_sales_per_month)', '0.00'],
    ['calc_first', 'First closing month', 'calc_H+calc_B+calc_lag', NUM],
    ['calc_closing', 'Closing costs', `${checkedCost('in_land')}*in_closing_pct`, ACCT],
    ['calc_site_soft', 'Soft costs on site work and fees', `(${checkedCost('in_sitework')}+in_city_fees)*in_soft_pct`, ACCT],
    ['calc_horizontal', 'Land, closing, site work, fees and their soft costs', 'in_land+calc_closing+in_sitework+in_city_fees+calc_site_soft', ACCT],
    ['calc_per_lot', 'Horizontal basis per lot', 'IF(calc_N>0,calc_horizontal/calc_N,0)', ACCT],
    ['calc_hard_base', 'Vertical hard cost per home, today', i.values.homes === 1 ? 'in_home_sf*in_vertical_psf*(1+in_gc_fee_rate)' : 'in_home_sf*in_vertical_psf+in_gc_fee_per_home', ACCT],
    ['calc_rate', 'Loan rate, all-in', 'in_sofr+in_loan_spread', PCT],
    ['calc_pref_m', 'Preferred return, monthly', '(1+in_pref_rate)^(1/12)-1', '0.0000%'],
    ['calc_hurdle_m', 'Tier 2 hurdle, monthly', '(1+in_tier2_hurdle_irr)^(1/12)-1', '0.0000%'],
    // Validate pasted entries before applying the same Tier 2 floor as the monthly waterfall.
    ['calc_gp_coinvest_pct', 'GP co-invest share', checkedLimit('in_gp_coinvest_pct', SHARE_LIMITS.gp_coinvest_pct), PCT],
    ['calc_tier2_lp_share', 'Tier 2 share applied (1% minimum)', `MAX(0.01,${checkedLimit('in_tier2_lp_share', SHARE_LIMITS.tier2_lp_share)})`, PCT],
    ['calc_tier3_lp_share', 'Tier 3 share applied', checkedLimit('in_tier3_lp_share', SHARE_LIMITS.tier3_lp_share), PCT],
  ];
  for (const [n, label, fx, fmt] of calcs) { text(s07, `A${row}`, n); text(s07, `B${row}`, label); put(s07, `C${row}`, f(fx), fmt); name(n, `'07 Assumptions'!$C$${row}`); row++; }

  const facility = i.values.facility;
  const phased = !!i.values.phases?.length;
  const advanced = phased || !!facility;
  const ltc = checkedLoanShare('in_loan_ltc');
  // Both inputs remain editable in a facility workbook. Only the facility rate funds its draws.
  const advance = facility ? `IF(ISNUMBER(${ltc}),${checkedLoanShare('in_advance')},NA())` : ltc;
  if (facility) {
    const tab = sheet(wb, '08 Facility', 'Construction facility · source as supplied', [40, 24, 45]);
    band(tab, 3, ['Term', 'Value', 'Document basis']);
    const terms = [['Borrowing cap', 'debt_cap', facility.cap, ACCT], ['Advance', 'advance', facility.advance, PCT],
      ['Equity-funded interest reserve', 'interest_reserve', facility.interestReserve, ACCT],
      ['Maturity month', 'maturity', facility.maturityMonth, NUM], ['Extension months', 'extend', facility.extensionMonths, NUM],
      ['Extension fee', 'extension_fee', facility.extensionFee, ACCT]] as const;
    terms.forEach(([label, key, value, fmt], idx) => {
      const r = idx + 4;
      text(tab, `A${r}`, label); put(tab, `B${r}`, value, fmt, 'input');
      if (key === 'advance') validateLoanShare(tab.getCell(`B${r}`));
      if (key === 'interest_reserve' || key === 'extension_fee') validateCost(tab.getCell(`B${r}`));
      if (key === 'debt_cap') tab.getCell(`B${r}`).dataValidation = {
        type: 'decimal', operator: 'greaterThanOrEqual', formulae: [1], allowBlank: false,
        showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Invalid borrowing cap', error: 'Enter a borrowing cap of $1 or more.',
      };
      name(`in_${key}`, `'08 Facility'!$B$${r}`);
    });
    text(tab, 'C4', `${facility.basis} · ${facility.reference || 'Underwriting assumption'}`);
    for (const [cell, min] of [['B7', 1], ['B8', 0]] as const) {
      tab.getCell(cell).dataValidation = {
        type: 'whole', operator: 'greaterThanOrEqual', formulae: [min], allowBlank: false,
        showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Invalid term', error: `Enter a whole number of months, at least ${min}.`,
      };
    }
    // Pasting can bypass cell validation. Invalid terms must not turn a capped facility into a zero-debt model.
    const validTerm = 'AND(ISNUMBER(in_maturity),in_maturity>=1,INT(in_maturity)=in_maturity,ISNUMBER(in_extend),in_extend>=0,INT(in_extend)=in_extend,'
      + 'ISNUMBER(in_debt_cap),in_debt_cap>=1,ISNUMBER(in_interest_reserve),in_interest_reserve>=0,'
      + 'ISNUMBER(in_extension_fee),in_extension_fee>=0,OR(in_extend>0,in_extension_fee=0))';
    text(tab, 'A11', 'Last month for loan draws');
    put(tab, 'B11', f(`IF(IFERROR(${validTerm},FALSE),in_maturity+in_extend,NA())`), NUM);
    name('calc_due_month', "'08 Facility'!$B$11");
    text(tab, 'A12', 'Debt at facility maturity');
    put(tab, 'B12', f(`IF(ISNUMBER(calc_due_month),SUMIF(${P(R.m)},calc_due_month,${P(R.balance)}),NA())`));
    text(tab, 'A13', 'A positive amount at maturity requires new terms. The model assumes debt continues to payoff.');
    text(tab, 'A14', 'Draws stop at the end of the term, including any extension entered above.');
    text(tab, 'A15', 'Sales and cash on hand cover later costs. Equity funds any shortfall.');
  }
  const batch = i.values.phases ?? [];
  if (phased) {
    const phaseTab = sheet(wb, '09 Phase Inputs', 'Home types and phases · edit terms, counts come from the drawing allocation', [34, 13, 15, 16, 18, 18, 14, 14, 15, 16, 18]);
    band(phaseTab, 3, ['Phase', 'Homes', 'Start', 'Heated SF', 'Sale price', 'Vertical $ / SF', 'Build months', 'Closing lag', 'Starts / mo.', 'Closes / mo.', 'Release / home']);
    const home = sheet(wb, '09a Home Schedule', 'Formula-driven starts, completions, proceeds and releases', [26, 13, 13, 13, 19, 19, 19, 19]);
    band(home, 3, ['Phase', 'Start', 'Finish', 'Close', 'Vertical w/ soft', 'Spend per month', 'Gross sale', 'Loan release']);
    let h = 4;
    batch.forEach((g, idx) => {
      const row = idx + 4;
      text(phaseTab, `A${row}`, g.label);
      const data = [g.homes, g.startMonth, g.heatedSf, g.price, g.verticalPsf, g.buildMonths, g.closingLag, g.startsPerMonth, g.closesPerMonth, g.releasePerHome];
      data.forEach((v, j) => {
        if (v != null) put(phaseTab, `${colName(j + 2)}${row}`, v, [3,4,9].includes(j) ? ACCT : '0.00', 'input');
      });
      const x = (c: string) => `'09 Phase Inputs'!$${c}$${row}`;
      const first = `MAX(calc_H+1,ROUND(${x('C')},0))`;
      const duration = `MAX(1,ROUND(${x('G')},0))`;
      for (let k = 0; k < g.homes; k++, h++) {
        text(home, `A${h}`, g.label);
        put(home, `B${h}`, f(`${first}+INT(${k}/MAX(0.01,${x('I')})+0.000000001)`), NUM);
        put(home, `C${h}`, f(`B${h}+${duration}-1`), NUM);
        put(home, `D${h}`, f(`MAX(C${h},${first}+${duration}-1+INT(${k}/MAX(0.01,${x('J')})+0.000000001))+MAX(0,ROUND(${x('H')},0))`), NUM);
        put(home, `E${h}`, f(`(${x('D')}*${x('F')}+in_gc_fee_per_home)*(1+in_cost_growth)^(B${h}/12)*(1+in_soft_pct)`));
        put(home, `F${h}`, f(`E${h}/${duration}`));
        put(home, `G${h}`, f(`${x('E')}*(1+in_price_growth)^(D${h}/12)`));
        put(home, `H${h}`, f(`IF(ISNUMBER(${x('K')}),${x('K')},${advance}*(E${h}+calc_per_lot))`));
      }
    });
  }
  const homeCol = (c: string) => `'09a Home Schedule'!$${c}$4:$${c}$${3 + i.values.homes}`;
  const firstClose = phased ? `MIN(${homeCol('D')})` : 'calc_first';

  /* ---------- 03 Proforma ---------- */
  const labels: Array<[number, string]> = [
    [R.m, 'Month'], [R.cs, 'Homes started to date'], [R.starts, 'Starts'], [R.cps, 'Cost per home started this month (with soft)'], [R.csc, 'Cost of homes started to date'],
    [R.cf_, 'Homes finished to date'], [R.cc, 'Homes closed to date'], [R.closings, 'Closings'], [R.uc, 'Under construction'], [R.unsold, 'Finished, not yet closed'],
    [R.price, 'Price per home closing this month'], [R.revenue, 'Sales revenue'], [R.selling, 'Commissions and closing costs'], [R.netSales, 'Net sales'],
    [R.site, 'Land, site work and fees'], [R.vertical, 'Home construction'], [R.spend, 'Development spend'],
    [R.relCum, 'Loan released to date (closed homes)'], [R.draw, 'Loan draw'], [R.interest, 'Interest'], [R.repay, 'Loan repaid at closings'], [R.balance, 'Loan balance'], [R.fee, 'Loan fee'],
    [R.net, 'Cash before equity'], [R.cumNet, 'Cash before equity, to date'], [R.reserve, 'Held back for later months'], [R.before, 'Cash in hand before equity'],
    [R.contrib, 'Equity contributed'], [R.distr, 'Equity distributed'], [R.held, 'Cash held'], [R.cf, 'Equity cash flow'], [R.eqOut, 'Equity in the deal'], [R.year, 'Year'],
    [R.prefAcc, 'Waterfall · pref accrued'], [R.pref1, 'Pref balance before payment'], [R.hurdle1, 'Hurdle balance before payment'], [R.cap1, 'Capital before return'],
    [R.prefPaid, 'Pref paid'], [R.capPaid, 'Capital returned'], [R.tier1, 'Tier 1'], [R.after1, 'After tier 1'], [R.tier2, 'Tier 2'], [R.tier3, 'Tier 3'], [R.pool, 'To investor pool'], [R.promote, 'GP promote'],
    [R.capEnd, 'Unreturned capital'], [R.prefEnd, 'Unpaid pref'], [R.hurdleEnd, 'Hurdle balance'], [R.lpIn, 'LP contributes'], [R.gpIn, 'GP co-invest contributes'], [R.lpOut, 'LP receives'], [R.gpCoOut, 'GP co-invest receives'],
    [R.lpNet, 'LP net cash flow'], [R.gpCoNet, 'GP co-invest net cash flow'], [R.gpNet, 'GP net cash flow incl. promote'], [R.exposure, 'Debt plus outstanding equity'],
  ];
  band(s03, 3, ['Line', '', 'Total']); band(s03, 3, ['Month →'], FIRST);
  for (const [rw, l] of labels) text(s03, `A${rw}`, l, { bold: rw === R.netSales || rw === R.cf || rw === R.balance });
  if (facility) {
    text(s03, `A${R.intReserve}`, 'Restricted interest reserve balance');
    text(s03, `A${R.reserveMove}`, 'Change in restricted interest reserve');
    text(s03, `A${R.extension}`, 'Extension fee');
  }
  const sums = [R.starts, R.closings, R.revenue, R.selling, R.netSales, R.site, R.vertical, R.spend, R.draw, R.interest, R.repay, R.fee, R.net, R.contrib, R.distr, R.cf,
    R.prefPaid, R.capPaid, R.tier1, R.tier2, R.tier3, R.pool, R.promote, R.lpIn, R.gpIn, R.lpOut, R.gpCoOut, R.lpNet, R.gpCoNet, R.gpNet];
  for (const rw of sums) put(s03, `C${rw}`, f(`SUM(${MC(0)}${rw}:${LAST}${rw})`), rw === R.starts || rw === R.closings ? NUM : ACCT);
  const csRow = `$${MC(0)}$${R.cs}:$${LAST}$${R.cs}`, cscRow = `$${MC(0)}$${R.csc}:$${LAST}$${R.csc}`, cpsRow = `$${MC(0)}$${R.cps}:$${LAST}$${R.cps}`;
  const startedBy = (mExpr: string) => `IF((${mExpr})<=calc_H,0,MIN(calc_N,CEILING(((${mExpr})-calc_H)*calc_sp-0.000000001,1)))`;
  for (let m = 0; m <= MONTHS; m++) {
    const c = MC(m), p = m ? MC(m - 1) : null, M = `${c}$${R.m}`;
    const prev = (rw: number) => (p ? `${p}${rw}` : '0');
    put(s03, `${c}${R.m}`, m, '0', 'input');
    put(s03, `${c}${R.cs}`, f(startedBy(M)), NUM);
    put(s03, `${c}${R.starts}`, f(`${c}${R.cs}-${prev(R.cs)}`), NUM);
    put(s03, `${c}${R.cps}`, f(`(calc_hard_base*(1+in_cost_growth)^(${M}/12)${i.values.homes === 1 ? '+in_sitework*in_gc_sitework_share*in_gc_fee_rate' : ''})*(1+in_soft_pct)`));
    put(s03, `${c}${R.csc}`, f(`${prev(R.csc)}+${c}${R.starts}*${c}${R.cps}`));
    put(s03, `${c}${R.cf_}`, f(startedBy(`${M}-calc_B+1`)), NUM);
    put(s03, `${c}${R.cc}`, f(`IF(${M}<calc_first,0,MIN(${startedBy(`${M}-calc_lag-calc_B+1`)},CEILING((${M}-calc_first+1)*calc_cp-0.000000001,1),calc_N))`), NUM);
    put(s03, `${c}${R.closings}`, f(`${c}${R.cc}-${prev(R.cc)}`), NUM);
    put(s03, `${c}${R.uc}`, f(`${c}${R.cs}-${prev(R.cf_)}`), NUM);
    put(s03, `${c}${R.unsold}`, f(`MAX(0,${prev(R.cf_)}-${c}${R.cc})`), NUM);
    put(s03, `${c}${R.price}`, f(`in_price_per_home*(1+in_price_growth)^(${M}/12)`));
    put(s03, `${c}${R.revenue}`, f(`${c}${R.closings}*${c}${R.price}`));
    put(s03, `${c}${R.selling}`, f(`${c}${R.revenue}*in_selling_cost_pct`));
    put(s03, `${c}${R.netSales}`, f(`${c}${R.revenue}-${c}${R.selling}`));
    put(s03, `${c}${R.site}`, f(`IF(${M}=0,in_land+calc_closing,IF(AND(${M}>=1,${M}<=MAX(1,calc_H)),(in_sitework+in_city_fees+calc_site_soft)/MAX(1,calc_H),0))`));
    put(s03, `${c}${R.vertical}`, f(`SUMPRODUCT(OFFSET(${c}${R.starts},0,-MIN(calc_B-1,${M}),1,MIN(calc_B,${M}+1)),OFFSET(${c}${R.cps},0,-MIN(calc_B-1,${M}),1,MIN(calc_B,${M}+1)))/calc_B`));
    put(s03, `${c}${R.spend}`, f(`${c}${R.site}+${c}${R.vertical}`));
    // the first n homes closed are the first n started: their cost is read off the started-to-date rows
    const n = `${c}${R.cc}`, idx = `MATCH(${n}-0.5,${csRow},1)`;
    put(s03, `${c}${R.relCum}`, f(`IF(${n}<=0,0,${ltc}*(INDEX(${cscRow},${idx})+(${n}-INDEX(${csRow},${idx}))*INDEX(${cpsRow},${idx}+1)+${n}*calc_per_lot))`));
    if (phased) {
      put(s03, `${c}${R.cs}`, f(`COUNTIF(${homeCol('B')},"<="&${M})`), NUM);
      put(s03, `${c}${R.cf_}`, f(`COUNTIF(${homeCol('C')},"<="&${M})`), NUM);
      put(s03, `${c}${R.cc}`, f(`COUNTIF(${homeCol('D')},"<="&${M})`), NUM);
      put(s03, `${c}${R.csc}`, f(`SUMIF(${homeCol('B')},"<="&${M},${homeCol('E')})`));
      put(s03, `${c}${R.cps}`, f(`IFERROR((${c}${R.csc}-${prev(R.csc)})/${c}${R.starts},0)`));
      put(s03, `${c}${R.vertical}`, f(`SUMIFS(${homeCol('F')},${homeCol('B')},"<="&${M},${homeCol('C')},">="&${M})`));
      put(s03, `${c}${R.unsold}`, f(`COUNTIFS(${homeCol('C')},"<"&${M},${homeCol('D')},">"&${M})`), NUM);
      put(s03, `${c}${R.revenue}`, f(`SUMIF(${homeCol('D')},${M},${homeCol('G')})`));
      put(s03, `${c}${R.price}`, f(`IFERROR(${c}${R.revenue}/${c}${R.closings},0)`));
      put(s03, `${c}${R.relCum}`, f(`SUMIF(${homeCol('D')},"<="&${M},${homeCol('H')})`));
    } else if (facility) {
      // Same pro-rata release rule at the documented advance, not blended LTC.
      put(s03, `${c}${R.relCum}`, f(`IF(${n}<=0,0,${advance}*(INDEX(${cscRow},${idx})+(${n}-INDEX(${csRow},${idx}))*INDEX(${cpsRow},${idx}+1)+${n}*calc_per_lot))`));
    }
    put(s03, `${c}${R.draw}`, f(facility
      ? `IF(${M}<=calc_due_month,MAX(0,MIN(${c}${R.spend}*${advance},in_debt_cap-${prev(R.balance)})),0)` : `${c}${R.spend}*${advance}`));
    put(s03, `${c}${R.interest}`, f(`(${prev(R.balance)}+${c}${R.draw}/2)*calc_rate/12`));
    put(s03, `${c}${R.repay}`, f(`IF(AND(${c}${R.closings}>0,${c}${R.cc}=calc_N),${prev(R.balance)}+${c}${R.draw},MIN(${prev(R.balance)}+${c}${R.draw},${c}${R.relCum}-${prev(R.relCum)}))`));
    const remainingDebt = `${prev(R.balance)}+${c}${R.draw}-${c}${R.repay}`;
    put(s03, `${c}${R.balance}`, f(`IF(ABS(${remainingDebt})<${CASH_NOISE},0,${remainingDebt})`));
    put(s03, `${c}${R.fee}`, f(m === 0 ? (facility ? 'in_loan_fee_pct*in_debt_cap' : `in_loan_fee_pct*MAX(${MC(0)}${R.balance}:${LAST}${R.balance})`) : '0'));
    if (facility) {
      put(s03, `${c}${R.intReserve}`, f(`IF(${c}${R.cc}=calc_N,0,MAX(0,${m ? prev(R.intReserve) : 'in_interest_reserve'}-${c}${R.interest}))`));
      put(s03, `${c}${R.reserveMove}`, f(`${c}${R.intReserve}-${prev(R.intReserve)}`));
      put(s03, `${c}${R.extension}`, f(`IF(AND(${M}=in_maturity+1,in_extend>0,${prev(R.balance)}>0),in_extension_fee,0)`));
    }
    put(s03, `${c}${R.net}`, f(`${c}${R.netSales}-${c}${R.spend}+${c}${R.draw}-${c}${R.repay}-${c}${R.interest}-${c}${R.fee}${facility ? `-${c}${R.reserveMove}-${c}${R.extension}` : ''}`));
    put(s03, `${c}${R.cumNet}`, f(`${prev(R.cumNet)}+${c}${R.net}`));
    put(s03, `${c}${R.reserve}`, f(m === MONTHS ? '0' : `MAX(0,${c}${R.cumNet}-MIN(${MC(m + 1)}${R.cumNet}:${LAST}${R.cumNet}))`));
    put(s03, `${c}${R.before}`, f(`${prev(R.held)}+${c}${R.net}`));
    put(s03, `${c}${R.contrib}`, f(`MAX(0,-${c}${R.before})`));
    put(s03, `${c}${R.distr}`, f(`MAX(0,MAX(0,${c}${R.before})-${c}${R.reserve})`));
    put(s03, `${c}${R.held}`, f(`MAX(0,${c}${R.before})-${c}${R.distr}`));
    put(s03, `${c}${R.cf}`, f(`${c}${R.distr}-${c}${R.contrib}`));
    put(s03, `${c}${R.eqOut}`, f(`${prev(R.eqOut)}+${c}${R.contrib}-${c}${R.distr}`));
    put(s03, `${c}${R.exposure}`, f(`${c}${R.balance}+MAX(0,${c}${R.eqOut})`));
    put(s03, `${c}${R.year}`, f(`IF(${M}=0,0,ROUNDUP(${M}/12,0))`), '0');
    // waterfall, monthly: pref and capital, then the IRR hurdle, then the residual split
    put(s03, `${c}${R.prefAcc}`, f(`IF(${M}>0,(${prev(R.capEnd)}+${prev(R.prefEnd)})*calc_pref_m,0)`));
    put(s03, `${c}${R.pref1}`, f(`${prev(R.prefEnd)}+${c}${R.prefAcc}`));
    put(s03, `${c}${R.hurdle1}`, f(`IF(${M}>0,${prev(R.hurdleEnd)}*(1+calc_hurdle_m),${prev(R.hurdleEnd)})+${c}${R.contrib}`));
    put(s03, `${c}${R.cap1}`, f(`${prev(R.capEnd)}+${c}${R.contrib}`));
    put(s03, `${c}${R.prefPaid}`, f(`MIN(${c}${R.pref1},${c}${R.distr})`));
    put(s03, `${c}${R.capPaid}`, f(`MIN(${c}${R.cap1},${c}${R.distr}-${c}${R.prefPaid})`));
    put(s03, `${c}${R.tier1}`, f(`${c}${R.prefPaid}+${c}${R.capPaid}`));
    put(s03, `${c}${R.after1}`, f(`${c}${R.distr}-${c}${R.tier1}`));
    put(s03, `${c}${R.tier2}`, f(`MIN(${c}${R.after1},MAX(0,${c}${R.hurdle1}-${c}${R.tier1})/calc_tier2_lp_share)`));
    put(s03, `${c}${R.tier3}`, f(`${c}${R.after1}-${c}${R.tier2}`));
    put(s03, `${c}${R.pool}`, f(`${c}${R.tier1}+${c}${R.tier2}*calc_tier2_lp_share+${c}${R.tier3}*calc_tier3_lp_share`));
    put(s03, `${c}${R.promote}`, f(`${c}${R.tier2}*(1-calc_tier2_lp_share)+${c}${R.tier3}*(1-calc_tier3_lp_share)`));
    put(s03, `${c}${R.capEnd}`, f(`${c}${R.cap1}-${c}${R.capPaid}`));
    put(s03, `${c}${R.prefEnd}`, f(`${c}${R.pref1}-${c}${R.prefPaid}`));
    put(s03, `${c}${R.hurdleEnd}`, f(`${c}${R.hurdle1}-${c}${R.pool}`));
    put(s03, `${c}${R.lpIn}`, f(`${c}${R.contrib}*(1-calc_gp_coinvest_pct)`));
    put(s03, `${c}${R.gpIn}`, f(`${c}${R.contrib}*calc_gp_coinvest_pct`));
    put(s03, `${c}${R.lpOut}`, f(`${c}${R.pool}*(1-calc_gp_coinvest_pct)`));
    put(s03, `${c}${R.gpCoOut}`, f(`${c}${R.pool}*calc_gp_coinvest_pct`));
    put(s03, `${c}${R.lpNet}`, f(`${c}${R.lpOut}-${c}${R.lpIn}`));
    put(s03, `${c}${R.gpCoNet}`, f(`${c}${R.gpCoOut}-${c}${R.gpIn}`));
    put(s03, `${c}${R.gpNet}`, f(`${c}${R.gpCoNet}+${c}${R.promote}`));
  }

  /* ---------- 04 Returns ---------- */
  band(s04, 3, ['Measure', 'Value']);
  const ret: Array<[string, string, string, string]> = [
    ['ret_revenue', 'Sales revenue', `SUM(${P(R.revenue)})`, ACCT],
    ['ret_selling', 'Commissions and closing costs', `SUM(${P(R.selling)})`, ACCT],
    ['ret_net_sales', 'Net sales', 'ret_revenue-ret_selling', ACCT],
    ['ret_vertical', 'Home construction (with soft costs)', `SUM(${P(R.vertical)})`, ACCT],
    ['ret_interest', 'Interest', `SUM(${P(R.interest)})`, ACCT],
    ['ret_fee', 'Facility fees', `SUM(${P(R.fee)})${facility ? `+SUM(${P(R.extension)})` : ''}`, ACCT],
    ['ret_total_cost', 'Total cost before selling costs', 'calc_horizontal+ret_vertical+ret_interest+ret_fee', ACCT],
    ['ret_profit', 'Profit', 'ret_net_sales-ret_total_cost', ACCT],
    ['ret_margin_cost', 'Margin on cost', 'IF(ret_total_cost>0,ret_profit/ret_total_cost,0)', PCT],
    ['ret_margin_rev', 'Margin on revenue', 'IF(ret_revenue>0,ret_profit/ret_revenue,0)', PCT],
    ['ret_peak_debt', 'Peak debt (month-end balance)', `MAX(${P(R.balance)})`, ACCT],
    ['ret_peak_debt_month', 'Peak debt · month', `INDEX(${P(R.m)},MATCH(ret_peak_debt,${P(R.balance)},0))`, '0'],
    ['ret_peak_exposure', 'Peak concurrent debt plus equity', `MAX(${P(R.exposure)})`, ACCT],
    ['ret_equity_in', 'Equity contributed', `SUM(${P(R.contrib)})`, ACCT],
    ['ret_equity_out', 'Equity distributed', `SUM(${P(R.distr)})`, ACCT],
    ['ret_peak_equity', 'Peak equity', `MAX(${P(R.eqOut)})`, ACCT],
    ['ret_peak_equity_month', 'Peak equity · month', `INDEX(${P(R.m)},MATCH(ret_peak_equity,${P(R.eqOut)},0))`, '0'],
    ['ret_irr', 'Levered IRR, before promote', workbookIrr('Levered IRR', P(R.cf)), PCT],
    ['ret_multiple', 'Equity multiple', 'IF(ret_equity_in>0,ret_equity_out/ret_equity_in,0)', MULT],
    ['ret_last_closing', 'Last closing · month', `INDEX(${P(R.m)},MATCH(calc_N,${P(R.cc)},0))`, '0'],
    ['ret_lp_in', 'LP equity', `SUM(${P(R.lpIn)})`, ACCT],
    ['ret_lp_out', 'LP distributions', `SUM(${P(R.lpOut)})`, ACCT],
    ['ret_lp_irr', 'LP IRR, after promote', workbookIrr('LP IRR', P(R.lpNet)), PCT],
    ['ret_lp_mult', 'LP equity multiple', 'IF(ret_lp_in>0,ret_lp_out/ret_lp_in,0)', MULT],
    ['ret_promote', 'GP promote', `SUM(${P(R.promote)})`, ACCT],
    ['ret_tier1', 'Tier 1 · capital and pref', `SUM(${P(R.tier1)})`, ACCT],
    ['ret_tier2', 'Tier 2 · to the hurdle', `SUM(${P(R.tier2)})`, ACCT],
    ['ret_tier3', 'Tier 3 · residual split', `SUM(${P(R.tier3)})`, ACCT],
  ];
  ret.forEach(([n, l, fx, fmt], k) => { const rw = 4 + k; text(s04, `A${rw}`, l, { bold: n === 'ret_profit' || n === 'ret_irr' }); put(s04, `B${rw}`, f(fx), fmt); name(n, `'04 Returns'!$B$${rw}`); });
  let ar = 4 + ret.length + 1;
  text(s04, `A${ar}`, 'Annual cash flow', { bold: true }); ar++;
  band(s04, ar, ['Year', 'Starts', 'Closings', 'Land & site', 'Homes', 'Net sales', 'Loan draws', 'Loan repaid', 'Interest & fee', 'Equity in', 'Equity out', 'Equity CF', ...(facility ? ['Reserve movement'] : [])]); ar++;
  const yr = (rw: number, y: number) => `SUMIFS(${P(rw)},${P(R.year)},$A${y})`;
  const years = Math.ceil(MONTHS / 12);
  const a0 = ar;
  for (let y = 0; y <= years; y++) {
    put(s04, `A${ar}`, y, '0', 'input');
    const cells: Array<[string, string, string]> = [['B', yr(R.starts, ar), NUM], ['C', yr(R.closings, ar), NUM], ['D', `-${yr(R.site, ar)}`, ACCT], ['E', `-${yr(R.vertical, ar)}`, ACCT],
      ['F', yr(R.netSales, ar), ACCT], ['G', yr(R.draw, ar), ACCT], ['H', `-${yr(R.repay, ar)}`, ACCT], ['I', `-(${yr(R.interest, ar)}+${yr(R.fee, ar)}${facility ? `+${yr(R.extension, ar)}` : ''})`, ACCT],
      ['J', yr(R.contrib, ar), ACCT], ['K', yr(R.distr, ar), ACCT], ['L', yr(R.cf, ar), ACCT], ...(facility ? [['M', `-${yr(R.reserveMove, ar)}`, ACCT] as [string, string, string]] : [])];
    for (const [col, fx, fmt] of cells) put(s04, `${col}${ar}`, f(fx), fmt);
    ar++;
  }
  name('calc_cf_annual_sum', `'04 Returns'!$L$${ar}`);
  text(s04, `A${ar}`, 'Total', { bold: true });
  ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', ...(facility ? ['M'] : [])].forEach(col => put(s04, `${col}${ar}`, f(`SUM(${col}${a0}:${col}${ar - 1})`), col === 'B' || col === 'C' ? NUM : ACCT));
  ar += 2;
  text(s04, `A${ar}`, 'IRR cross-check: NPV of the 03 equity cash flow at the IRR (should be 0)');
  put(s04, `B${ar}`, f(`IF(ret_irr="n/a","n/a",'03 Proforma'!${MC(0)}${R.cf}+NPV((1+ret_irr)^(1/12)-1,'03 Proforma'!${MC(1)}${R.cf}:${LAST}${R.cf}))`));
  name('calc_irr_check', `'04 Returns'!$B$${ar}`);

  /* ---------- 05 Budget & Basis ---------- */
  band(s05, 3, ['Use', 'Amount', '$ / home', '% of total', 'Basis']);
  const uses: Array<[string, string, string]> = [
    ['Land', 'in_land', 'Underwritten purchase basis (07)'], ['Closing costs', 'calc_closing', 'Land × recordation (07)'], ['Site work', 'in_sitework', `${siteworkBasis(i.specs)} (07)`],
    ['Permits, capacity and taps', 'in_city_fees', 'Metro fee schedule (07)'], ['Soft costs on site work and fees', 'calc_site_soft', 'Soft % (07)'],
    ['Home construction with soft costs', 'ret_vertical', 'Home SF × $/SF + GC fee, escalated to each start (03)'], ['Interest', 'ret_interest', 'Revolving loan (03)'],
    ['Loan fee', 'ret_fee', facility ? 'Fee on the cap plus any extension fee (03)' : 'Fee on the peak balance (03)'],
  ];
  uses.forEach(([l, fx, note], k) => { const rw = 4 + k; text(s05, `A${rw}`, l); put(s05, `B${rw}`, f(fx)); put(s05, `C${rw}`, f(`B${rw}/MAX(1,calc_N)`)); put(s05, `D${rw}`, f(`B${rw}/ret_total_cost`), PCT); text(s05, `E${rw}`, note, { note: true }); });
  const ut = 4 + uses.length;
  text(s05, `A${ut}`, 'Total cost before selling costs', { bold: true }); put(s05, `B${ut}`, f(`SUM(B4:B${ut - 1})`)); put(s05, `C${ut}`, f(`B${ut}/MAX(1,calc_N)`)); put(s05, `D${ut}`, f(`B${ut}/ret_total_cost`), PCT);
  text(s05, `A${ut + 2}`, 'Commissions and closing costs come out of sales proceeds (04).', { note: true });

  // A dollar of land adds acquisition spend and interest. Its outstanding debt
  // declines with closings. The fee is on the highest balance, so the supported
  // bid must satisfy the cost limit in every possible peak-debt month.
  const lastRow = 10 + MONTHS;
  if (advanced) {
    text(pricing, 'A4', 'App-solved bid at export. Reprice in the app after edits to phase-specific releases or facility terms.');
    text(pricing, 'A7', 'Supported land · app snapshot');
    put(pricing, 'B7', forSaleLand(i.values) ?? 'No supported bid', ACCT, 'input');
    name('ret_supported_land', "'11 Pricing'!$B$7");
  } else {
  text(pricing, 'A4', 'Total cost allowed by target'); put(pricing, 'B4', f('IFERROR(ret_net_sales/(1+in_target_margin_on_cost),0)'));
  text(pricing, 'A5', 'Cost per dollar of land before loan fee');
  put(pricing, 'B5', f(`1+in_closing_pct+SUM(D10:D${lastRow})`), '0.000000');
  text(pricing, 'A6', 'Cost excluding land and loan fee');
  put(pricing, 'B6', f('ret_total_cost-ret_fee-in_land*B5'));
  text(pricing, 'A7', 'Supported land price');
  put(pricing, 'B7', f(`IF(calc_N<=0,"Add homes to estimate land",IF(in_price_per_home<=0,"Enter a sale price to estimate land",IF(in_target_margin_on_cost<0,"Enter a nonnegative profit target",IF('03 Proforma'!${LAST}${R.cc}<calc_N,"Schedule exceeds workbook horizon",IF(MIN(E10:E${lastRow})<0,"No supported bid",INT(MIN(E10:E${lastRow})))))))`));
  name('ret_supported_land', "'11 Pricing'!$B$7");
  band(pricing, 9, ['Month', 'Loan balance per $ of land', 'Loan balance without land', 'Interest per $ of land', 'Bid limit at this month’s fee']);
  for (let month = 0; month <= MONTHS; month++) {
    const row = 10 + month, col = MC(month);
    put(pricing, `A${row}`, f(`'03 Proforma'!${col}${R.m}`), NUM);
    put(pricing, `B${row}`, f(`${ltc}*(1+in_closing_pct)*(1-'03 Proforma'!${col}${R.cc}/MAX(1,calc_N))`), '0.000000');
    put(pricing, `C${row}`, f(`'03 Proforma'!${col}${R.balance}-B${row}*in_land`));
    const opening = month ? `B${row - 1}` : `${ltc}*(1+in_closing_pct)/2`;
    put(pricing, `D${row}`, f(`${opening}*calc_rate/12`), '0.000000');
    put(pricing, `E${row}`, f(`($B$4-$B$6-in_loan_fee_pct*C${row})/($B$5+in_loan_fee_pct*B${row})`));
  }

  }

  /* ---------- 12 Tie-Out ---------- */
  band(s12, 3, ['Check', 'App', 'Workbook', 'Difference', 'Result', 'Tolerance']);
  const ties: Array<[string, number, string, number, string]> = [
    ['Sales revenue', r.totals.revenue, 'ret_revenue', 1, ACCT], ['Total cost before selling costs', r.totals.totalCost, 'ret_total_cost', 1, ACCT], ['Profit', r.totals.profit, 'ret_profit', 1, ACCT],
    ['Peak debt', r.capital.peakDebt, 'ret_peak_debt', 1, ACCT], ['Peak equity', r.capital.peakEquity, 'ret_peak_equity', 1, ACCT], ['Equity contributed', r.capital.equityIn, 'ret_equity_in', 1, ACCT],
    ['Levered IRR', r.returns.irr, 'ret_irr', 0.0001, PCT], ['LP IRR', r.waterfall.lp.irr, 'ret_lp_irr', 0.0001, PCT], ['GP promote', r.waterfall.promote, 'ret_promote', 1, ACCT],
    ['Last closing month', r.timeline.lastClosing, 'ret_last_closing', 0, '0'],
    ['Selling costs', r.totals.sellingCosts, 'ret_selling', 1, ACCT],
    ['Net sales', r.totals.netSales, 'ret_net_sales', 1, ACCT],
    ['Profit on cost', r.totals.marginOnCost, 'ret_margin_cost', 0.0001, PCT],
    ['Peak concurrent exposure', r.capital.peakExposure, 'ret_peak_exposure', 1, ACCT],
    ['Equity distributions', r.capital.equityOut, 'ret_equity_out', 1, ACCT],
    ['LP distributions', r.waterfall.lp.distributed, 'ret_lp_out', 1, ACCT],
    ['Homes closed', r.months.reduce((sum, m) => sum + m.closings, 0), `SUM(${P(R.closings)})`, 0, NUM],
  ];
  ties.forEach(([l, app, ref, tol, fmt], k) => {
    const rw = 4 + k;
    text(s12, `A${rw}`, l); put(s12, `B${rw}`, Number.isFinite(app) ? app : 'n/a', fmt, 'input'); put(s12, `C${rw}`, f(ref), fmt, 'link');
    put(s12, `D${rw}`, f(`IF(AND(B${rw}="n/a",C${rw}="n/a"),"n/a",C${rw}-B${rw})`), fmt); put(s12, `E${rw}`, f(`IFERROR(IF(AND(B${rw}="n/a",C${rw}="n/a"),"N/A",IF(ABS(D${rw})<=F${rw},"TIE","CHECK")),"CHECK")`), '@'); put(s12, `F${rw}`, tol, fmt, 'input');
  });
  const tEnd = 4 + ties.length;
  const appBid = forSaleLand(i.values) ?? missingSaleBasis(i.values) ?? 'No supported bid';
  text(s12, `A${tEnd}`, 'Supported land price');
  put(s12, `B${tEnd}`, appBid, ACCT, 'input'); put(s12, `C${tEnd}`, f('ret_supported_land'));
  put(s12, `E${tEnd}`, f(`IF(B${tEnd}=C${tEnd},"TIE","CHECK")`), '@');
  const internal: Array<[string, string, string?]> = [
    ['Every home closes within the modelled months', `INDEX(${P(R.cc)},1,COLUMNS(${P(R.cc)}))=calc_N`],
    ['The loan is repaid', `ABS(INDEX(${P(R.balance)},1,COLUMNS(${P(R.balance)})))<1`],
    ['Loan drawn equals loan repaid', `ABS(SUM(${P(R.draw)})-SUM(${P(R.repay)}))<1`],
    ['All equity goes in before any comes out (one peak)', `IFERROR(AGGREGATE(14,6,${P(R.m)}/(${P(R.contrib)}>0.5),1),-1)<IFERROR(AGGREGATE(15,6,${P(R.m)}/(${P(R.distr)}>0.5),1),99999)`],
    ['No cash left held at the end', `ABS(INDEX(${P(R.held)},1,COLUMNS(${P(R.held)})))<1`],
    ['Equity profit equals project profit', 'ABS(ret_equity_out-ret_equity_in-ret_profit)<1'],
    ['Tiers add up to distributions', 'ABS(ret_tier1+ret_tier2+ret_tier3-ret_equity_out)<1'],
    ['IRR on 04 discounts the 03 cash flow to zero', 'ABS(calc_irr_check)<1', 'ret_irr="n/a"'],
    ['Annual cash flow on 04 sums to the 03 total', `ABS(calc_cf_annual_sum-SUM(${P(R.cf)}))<1`],
    ['Budget lines add up to total cost', `ABS('05 Budget & Basis'!B${ut}-ret_total_cost)<1`],
  ];
  if (facility) internal.push(['No draws after facility maturity', `AND(ISNUMBER(calc_due_month),SUMIF(${P(R.m)},">"&calc_due_month,${P(R.draw)})=0)`]);
  internal.forEach(([l, fx, na = 'FALSE'], k) => { const rw = tEnd + 2 + k; text(s12, `A${rw}`, l); put(s12, `E${rw}`, f(`IFERROR(IF(${na},"N/A",IF(${fx},"TIE","CHECK")),"CHECK")`), '@'); });
  const fr = tEnd + 2 + internal.length + 1;
  text(s12, `A${fr}`, 'Failures (must be 0)', { bold: true }); put(s12, `E${fr}`, f(`COUNTIF(E4:E${fr - 1},"CHECK")`), '0');
  text(s12, `A${fr + 2}`, `App figures as computed in the app on ${new Date().toLocaleDateString()}. Change an input on 07 and the workbook recomputes; the app column stays as exported.`, { note: true });

  /* ---------- 02 Input Sources ---------- */
  band(s02, 3, ['Input', 'Value', 'Unit', 'Source', 'Reference']);
  i.specs.forEach((sp, k) => {
    const rw = 4 + k;
    text(s02, `A${rw}`, sp.label); put(s02, `B${rw}`, f(`in_${sp.key}`), fmtFor(sp.unit), 'link'); text(s02, `C${rw}`, unitText[sp.unit] ?? '');
    text(s02, `D${rw}`, `${sp.chosen ? 'Chosen · ' : ''}${sp.source}`, { note: true }); text(s02, `E${rw}`, sp.ref, { note: true });
  });

  /* ---------- 01 Deal Summary ---------- */
  text(s01, 'A3', i.address, { bold: true }); text(s01, 'B3', [i.zoning, i.planLine].filter(Boolean).join(' · '));
  let sr = 5;
  const block = (title: string, rows: Array<[string, string, string]>) => {
    band(s01, sr, [title, 'Value']); sr++;
    for (const [l, ref, fmt] of rows) { text(s01, `A${sr}`, l); put(s01, `B${sr}`, f(ref), fmt); sr++; }
    sr++;
  };
  if (i.values.homes === 1 && !advanced) {
    const breakEven = 'ret_total_cost/(1-in_selling_cost_pct)';
    const target = `(${breakEven})*(1+in_target_margin_on_cost)`;
    // For one closing the entire drawn balance remains outstanding in each extra month.
    const drawn = `(calc_horizontal+ret_vertical)*${ltc}`;
    const delayedCost = `ret_total_cost+(${drawn})*3*calc_rate/12+(${drawn}-ret_peak_debt)*in_loan_fee_pct`;
    // Incremental vertical spend is drawn evenly during construction. If sold on completion,
    // the final draw is repaid before month-end and does not increase the peak loan fee.
    const buildIncrease = '0.10*calc_hard_base*(1+in_cost_growth)^((calc_H+1)/12)*(1+in_soft_pct)';
    const carryAndFee = `1+${ltc}*((calc_B/2+calc_lag)*calc_rate/12+(1-IF(calc_lag=0,1/calc_B,0))*in_loan_fee_pct)`;
    block('House bid & sale', [
      ['Underwritten lot price', 'in_land', ACCT],
      ['Supported lot price', 'ret_supported_land', ACCT],
      ['Profit at underwritten price', 'IF(in_price_per_home>0,ret_profit,"Enter resale")', ACCT],
      ['Break-even gross resale at closing', `IF(in_selling_cost_pct<1,${breakEven},"Unavailable")`, ACCT],
      ['Gross resale for target profit on cost', `IF(AND(in_selling_cost_pct<1,in_target_margin_on_cost>=0),${target},"Unavailable")`, ACCT],
      ['Target resale per heated SF', `IF(AND(in_home_sf>0,in_selling_cost_pct<1,in_target_margin_on_cost>=0),${target}/in_home_sf,"Unavailable")`, ACCT],
      ['Profit with resale down 5%', 'IF(in_price_per_home>0,0.95*ret_net_sales-ret_total_cost,"Enter resale")', ACCT],
      ['Profit with closing 3 months later', `IF(in_price_per_home>0,ret_net_sales*(1+in_price_growth)^(3/12)-(${delayedCost}),"Enter resale")`, ACCT],
      ['Profit with direct build cost up 10%', `IF(in_price_per_home>0,ret_profit-(${buildIncrease})*(${carryAndFee}),"Enter resale")`, ACCT],
      ['Peak equity', 'ret_peak_equity', ACCT], ['Peak debt', 'ret_peak_debt', ACCT],
      ['Target profit on cost', 'in_target_margin_on_cost', PCT],
      ['Start build · month', 'calc_H+1', NUM], ['Finish build · month', 'calc_H+calc_B', NUM],
      ['Close sale · month', 'calc_first', NUM],
    ]);
    const comps = sheet(wb, '13 Closed Sales', 'Closed-sale evidence entered for this design', [38, 18, 18, 18, 18, 16, 52, 20]);
    band(comps, 3, ['Address', 'Closing date', 'Closed price', 'Finished SF', '$ / finished SF', 'Included (1/0)', 'Record source', 'Included $ / SF']);
    const sales = i.closedSales ?? [];
    sales.forEach((sale, index) => {
      const row = index + 4;
      text(comps, `A${row}`, sale.address); text(comps, `B${row}`, sale.date);
      put(comps, `C${row}`, sale.price, ACCT, 'input'); put(comps, `D${row}`, sale.finishedSf, NUM, 'input');
      put(comps, `E${row}`, f(`IF(AND(C${row}>0,D${row}>0),C${row}/D${row},"")`), ACCT);
      put(comps, `F${row}`, sale.included ? 1 : 0, NUM, 'input'); text(comps, `G${row}`, sale.source);
      put(comps, `H${row}`, f(`IF(AND(F${row}=1,ISNUMBER(E${row})),E${row},"")`), ACCT);
    });
    const rates = `'13 Closed Sales'!H4:H${Math.max(4, sales.length + 3)}`;
    block('Entered closing evidence', [
      ['Included sales', `COUNT(${rates})`, NUM],
      ['Lowest observed $ / finished SF', `IF(COUNT(${rates}),MIN(${rates}),"No included sales")`, ACCT],
      ['Highest observed $ / finished SF', `IF(COUNT(${rates}),MAX(${rates}),"No included sales")`, ACCT],
      ['Required resale vs. observed range', `IF(COUNT(${rates})=0,"No included sales",IF(OR(in_home_sf<=0,in_selling_cost_pct>=1,in_target_margin_on_cost<0),"Unavailable",IF(${target}/in_home_sf>MAX(${rates}),"Above range",IF(${target}/in_home_sf<MIN(${rates}),"Below range","Within range"))))`, 'General'],
    ]);
    text(s01, `A${sr}`, 'Seller asking price at export'); put(s01, `B${sr}`, i.askingPrice ?? 'Unknown', ACCT);
    text(s01, `A${sr + 1}`, 'Purchase basis at export'); text(s01, `B${sr + 1}`, i.landBasis ?? 'Underwritten purchase price');
    s01.getColumn(2).width = 42;
    s01.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1,
      fitToHeight: 1, printArea: `A1:B${sr + 1}` };
    sr += 3;
  } else block('Program and cadence', [['Homes', 'calc_N', NUM], ['Base sale price per home', phased ? `SUMPRODUCT('09 Phase Inputs'!B4:B${batch.length + 3},'09 Phase Inputs'!E4:E${batch.length + 3})/calc_N` : 'in_price_per_home', ACCT], ['Modeled heated SF per home', phased ? `SUMPRODUCT('09 Phase Inputs'!B4:B${batch.length + 3},'09 Phase Inputs'!D4:D${batch.length + 3})/calc_N` : 'in_home_sf', NUM], ['Starts per month', 'in_starts_per_month', '0.00'], ['Sales per month', 'in_sales_per_month', '0.00'],
    ['Site work before the first start · months', 'calc_H', NUM], ['Build time per home · months', 'calc_B', NUM], ['First closing · month', firstClose, NUM], ['Last closing · month', 'ret_last_closing', NUM]]);
  block('Sales and cost', [['Sales revenue', 'ret_revenue', ACCT], ['Selling costs', 'ret_selling', ACCT], ['Net sales', 'ret_net_sales', ACCT], ['Total cost before selling costs', 'ret_total_cost', ACCT], ['Profit', 'ret_profit', ACCT],
    ['Margin on cost', 'ret_margin_cost', PCT], ['Margin on revenue', 'ret_margin_rev', PCT]]);
  block('Capital · peaks and cumulative flows', [['Peak equity', 'ret_peak_equity', ACCT], ['Peak equity · month', 'ret_peak_equity_month', NUM], ['Peak debt', 'ret_peak_debt', ACCT], ['Peak debt · month', 'ret_peak_debt_month', NUM],
    ['Peak concurrent debt plus equity', 'ret_peak_exposure', ACCT], ['Equity contributed', 'ret_equity_in', ACCT], ['Equity distributed', 'ret_equity_out', ACCT]]);
  block('Returns', [['Levered IRR, before promote', 'ret_irr', PCT], ['Equity multiple', 'ret_multiple', MULT], ['LP IRR, after promote', 'ret_lp_irr', PCT], ['LP equity multiple', 'ret_lp_mult', MULT], ['GP promote', 'ret_promote', ACCT]]);
  text(s01, `A${sr}`, 'Sales repay the loan home by home; what is left pays the next starts before any equity is called, and cash is held back while a later month would need new equity.', { note: true });
  text(s01, `A${sr + 1}`, 'Blue = typed input (07 Assumptions), black = formula, green = link to another tab, yellow = levers.', { note: true });
  s01.getCell('A1').font = { name: FONT, size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  text(s01, `A${sr + 3}`, 'Acquisition basis at export'); text(s01, `B${sr + 3}`, i.landBasis ?? 'Underwritten purchase price');
  if (i.values.homes > 1) {
    s01.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, printArea: `A1:B${sr + 5}` };
  }
  text(s01, `A${sr + 4}`, 'Seller asking price'); put(s01, `B${sr + 4}`, i.askingPrice ?? 'Unknown', ACCT, 'input');
  text(s01, `A${sr + 5}`, 'Supported land price'); put(s01, `B${sr + 5}`, f('ret_supported_land'));
  if (stress) {
    band(stress, 3, ['Case', 'Profit', 'Profit on cost', 'Peak debt', 'Peak equity', 'Final closing month']);
    saleStressCases(i.values, r).forEach(([label, x], k) => {
      const row = 4 + k;
      text(stress, `A${row}`, label);
      put(stress, `B${row}`, x.totals.profit, ACCT, 'input'); put(stress, `C${row}`, x.totals.marginOnCost, PCT, 'input');
      put(stress, `D${row}`, x.capital.peakDebt, ACCT, 'input'); put(stress, `E${row}`, x.capital.peakEquity, ACCT, 'input');
      put(stress, `F${row}`, x.timeline.lastClosing, NUM, 'input');
    });
    text(stress, 'A9', 'The stress outcomes are a fixed record of the app export. Edits on 07 update the live proforma, not this table.', { note: true });
    text(stress, 'A10', 'Land price held in every stress'); put(stress, 'B10', i.values.land, ACCT, 'input');
  }
  if (mix) {
    band(mix, 3, ['Design on plan', 'Beds', 'Homes', 'Heated SF / home', 'Total heated SF', 'Area basis']);
    design.forEach((g, k) => {
      const row = 4 + k;
      text(mix, `A${row}`, g.label); put(mix, `B${row}`, g.beds ?? '—', NUM, 'input');
      put(mix, `C${row}`, g.homes, NUM, 'input'); put(mix, `D${row}`, g.heatedSf ?? '—', NUM, 'input');
      put(mix, `E${row}`, f(`IF(ISNUMBER(D${row}),C${row}*D${row},"")`), NUM);
      text(mix, `F${row}`, g.source);
    });
    const end = 4 + design.length;
    text(mix, `A${end}`, 'Drawing inventory total', { bold: true });
    put(mix, `C${end}`, f(`SUM(C4:C${end - 1})`), NUM);
    put(mix, `E${end}`, f(`SUM(E4:E${end - 1})`), NUM);
    text(mix, `A${end + 2}`, 'Modeled heated SF per home');
    put(mix, `D${end + 2}`, f('in_home_sf'), NUM);
    text(mix, `A${end + 3}`, 'Drawing values are published evidence. Edit underwriting assumptions on 07; these drawing values do not reprice the case.', { note: true });
  }
  if (i.appliedSaleEvidence) {
    const sales = sheet(wb, '14 Pricing Evidence', 'Selected recorded home sales · evidence at export', [35, 17, 17, 17, 16, 16, 17, 24]);
    const e = i.appliedSaleEvidence;
    text(sales, 'A2', e.source);
    band(sales, 3, ['Address', 'Closed', 'Price', 'Heated SF', '$ / SF', 'Distance (mi)', 'Year built', 'Type']);
    e.sales.forEach((c, idx) => {
      const r = idx + 4;
      text(sales, `A${r}`, c.address); text(sales, `B${r}`, c.sale_date);
      [c.sale_price, c.finished_sf, c.price_psf, c.dist_mi, c.year_built].forEach((v, j) => {
        if (v != null) put(sales, `${colName(j + 3)}${r}`, v, '0.00', 'input');
      });
      text(sales, `H${r}`, c.structure_type ?? 'Not recorded');
    });
  }
  return wb;
}
