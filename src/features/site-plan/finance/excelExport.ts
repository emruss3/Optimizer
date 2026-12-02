/**
 * The Financials tab as a workbook in the firm's 17-tab proforma format, adapted for a development (finance v5,
 * 2026-12-01). Every input sits once on 07 Assumptions as a blue typed cell with a defined name and its database
 * source beside it; every other figure is a live formula over those names, laid out row by month on 03 Proforma
 * exactly as `devModel.ts` computes it. 12 Tie-Out compares the workbook's own results to the app's figures and
 * counts failures. Rent-roll and T12 tabs (08, 10, 15, 16) belong to acquisitions and are left out.
 *
 * Style: Aptos Narrow 10, black title bar, grey header bands, no gridlines, blue = typed input, black = formula,
 * green = cross-tab link, yellow fill = levers, accounting format with dashes for zero, grey 9pt notes.
 */
import type ExcelJS from 'exceljs';
import type { FinancialsResult } from '../api/planFinancials';
import type { CaseName, FinanceBasis, InputSpec } from './inputs';
import { runModel, UNIT_TYPES, UNIT_LABEL, FIXED_OPEX_KEYS, residualLand, type ModelKey, type ModelValues } from './devModel';

export const FONT = 'Aptos Narrow';
const BLUE = 'FF0000FF', GREEN = 'FF008000', GREY = 'FF808080', BAND = 'FFD9D9D9', LEVER = 'FFFFF2CC';
export const ACCT = '_($* #,##0_);_($* (#,##0);_($* "-"??_);_(@_)';
export const NUM = '#,##0;(#,##0);"-"';
export const PCT = '0.00%';
export const MULT = '0.00"x"';
/** months modelled on 03 Proforma: holds and construction periods up to 228 months, plus 12 for forward NOI */
export const MONTHS = 240;
/** annual columns on 03 Proforma (years 0 to 10, hold months only), between the total and the months */
const ANNUAL_YEARS = 11;
const FIRST_ANNUAL_COL = 4; // D
const FIRST_MONTH_COL = FIRST_ANNUAL_COL + ANNUAL_YEARS; // O

export function colName(i: number): string { let s = ''; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
const MC = (m: number) => colName(FIRST_MONTH_COL + m);
const AC = (y: number) => colName(FIRST_ANNUAL_COL + y);
const LAST = MC(MONTHS);

export interface WorkbookInput {
  landBasis?: string;
  askingPrice?: number | undefined;
  basis: FinanceBasis;
  cases: Record<CaseName, ModelValues>;
  current: CaseName;
  address: string;
  zoning: string | null;
  planLine: string | null;
  fin: FinancialsResult;
  /** the Development Budget's line items for the current case (hard and soft), when the template loaded */
  budgetDetail?: { source: string; hard: Array<{ group: string; line: string; amount: number; source: string }>; soft: Array<{ line: string; amount: number; source: string }> } | undefined;
}

type WS = ExcelJS.Worksheet;
export function sheet(wb: ExcelJS.Workbook, name: string, title: string, widths: number[], zoom = 115): WS {
  const ws = wb.addWorksheet(name, { views: [{ showGridLines: false, zoomScale: zoom, state: 'frozen', ySplit: 3, xSplit: 0 }] });
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const r = ws.getRow(1);
  r.getCell(1).value = title;
  for (let c = 1; c <= Math.max(widths.length, 8); c++) {
    const cell = r.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };
    cell.font = { name: FONT, size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  }
  ws.properties.defaultRowHeight = 14;
  return ws;
}
export function band(ws: WS, row: number, labels: string[], from = 1) {
  labels.forEach((l, i) => {
    const c = ws.getRow(row).getCell(from + i);
    c.value = l; c.font = { name: FONT, size: 10, bold: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };
  });
}
export function text(ws: WS, ref: string, v: string, opt: { bold?: boolean; note?: boolean } = {}) {
  const c = ws.getCell(ref); c.value = v;
  c.font = { name: FONT, size: opt.note ? 9 : 10, bold: !!opt.bold, ...(opt.note ? { color: { argb: GREY } } : {}) };
}
export type Kind = 'input' | 'formula' | 'link';
/** a formula that only points at another tab's cell or at a defined name (all names live on another tab) is a link */
export const PURE_LINK = /^(('[^']+'|[A-Za-z0-9_]+)!\$?[A-Z]+\$?\d+|[a-z]+_[a-z0-9_]+)$/;
export function put(ws: WS, ref: string, v: number | string | { formula: string }, fmt: string = ACCT, kind: Kind = 'formula', lever = false) {
  const c = ws.getCell(ref);
  c.value = typeof v === 'object' ? { formula: v.formula } : v;
  c.numFmt = fmt;
  const k: Kind = kind === 'formula' && typeof v === 'object' && PURE_LINK.test(v.formula.trim()) ? 'link' : kind;
  c.font = { name: FONT, size: 10, color: { argb: k === 'input' ? BLUE : k === 'link' ? GREEN : 'FF000000' } };
  if (lever) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LEVER } };
}
export const f = (formula: string) => ({ formula });

const unitFmt = (s: InputSpec) => (s.unit === 'pct' ? PCT : s.unit === 'multiple' ? MULT : s.unit === 'months' || s.unit === 'years' || s.unit === 'units_month' || s.unit === 'per100' ? '0.000' : ACCT);
const wbFmt = (u: string) => (u === 'ratio' ? MULT : unitFmt({ unit: u } as InputSpec));
const unitText: Record<string, string> = { ratio: '×', usd: '$', usd_month: '$ / month', usd_unit_yr: '$ / unit / year', pct: '%', psf: '$ / GSF', months: 'months', years: 'years', units_month: 'units / month', multiple: '×', per100: '$ per $100 assessed' };
const LEVERS: ModelKey[] = ['land', 'hard_cost_psf', 'exit_cap', 'rent_1br', 'rent_2br', 'loan_ltc', 'vacancy'];

/** 03 Proforma row numbers */
const R = {
  m: 4, open: 5, occ: 6, occLag: 7, rentG: 8, expG: 9, gpr: 10, collected: 11, vac: 12, conc: 13, credit: 14, bad: 15, other: 16, egi: 17,
  fixed: 18, payroll: 19, mgmt: 20, tax: 21, noi: 22, am: 23, spend: 24, loanFee: 25, carry: 26, hold: 27, draw: 28, interest: 29, balance: 30,
  gross: 31, selling: 32, payoff: 33, cf: 34, cum: 35, year: 36, cfBear: 63, cfBull: 64,
  contrib: 38, distr: 39, prefAcc: 40, pref1: 41, hurdle1: 42, cap1: 43, prefPaid: 44, capPaid: 45, tier1: 46, after1: 47, tier2: 48, tier3: 49,
  pool: 50, promote: 51, capEnd: 52, prefEnd: 53, hurdleEnd: 54, lpIn: 55, gpIn: 56, lpOut: 57, gpCoOut: 58, lpNet: 59, gpCoNet: 60, gpNet: 61,
} as const;
const P = (row: number) => `'03 Proforma'!$${MC(0)}$${row}:$${LAST}$${row}`;

export async function buildWorkbook(i: WorkbookInput): Promise<ExcelJS.Workbook> {
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook();
  wb.creator = 'Parcel Intelligence';
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  const v = i.cases[i.current];
  const { basis } = i;
  const r = runModel(basis.program, v);
  const name = (n: string, ref: string) => wb.definedNames.add(ref, n);

  const s01 = sheet(wb, '01 Deal Summary', `${i.address} · Deal Summary · ${i.current}`, [44, ...Array<number>(ANNUAL_YEARS + 1).fill(15)]);
  const s02 = sheet(wb, '02 Input Sources', 'Input Sources · where every input comes from', [30, 16, 14, 14, 42, 50, 14, 40]);
  const s03 = sheet(wb, '03 Proforma', 'Proforma · annual and monthly', [40, 4, 16, ...Array<number>(ANNUAL_YEARS).fill(14)], 100);
  s03.views = [{ showGridLines: false, zoomScale: 100, state: 'frozen', xSplit: 3, ySplit: 4 }];
  const s04 = sheet(wb, '04 Returns', 'Returns', [40, 18, 18, 18, 18, 18, 18]);
  const s05 = sheet(wb, '05 Budget & Basis', 'Development Budget & Basis', [44, 18, 16, 18, 50]);
  const s06 = sheet(wb, '06 Tax Sensitivity', 'Real Estate Tax Sensitivity', [36, 16, 16, 16, 16]);
  const s07 = sheet(wb, '07 Assumptions', 'Assumptions · blue = typed input, every one sourced', [30, 34, 16, 18, 14, 44, 60, 12, 50]);
  const s07a = sheet(wb, '07A Opex Build', 'Operating Expense Build · stabilized year, untrended · quantity × unit cost', [40, 16, 16, 18, 14, 60]);
  const s09 = sheet(wb, '09 Rent Comps', 'Rent Comps', [28, 10, 10, 10, 10, 12, 12, 12, 12, 40]);
  const s11 = sheet(wb, '11 Pricing', 'Pricing · residual land value at the target value-to-cost', [56, 18, 18, 18, 18, 18, 60]);
  const s12 = sheet(wb, '12 Tie-Out', 'Tie-Out · workbook formulas against the app', [40, 20, 20, 16, 10, 40]);
  const s13 = sheet(wb, '13 Debt Sizing', 'Debt Sizing · construction loan and permanent take-out', [44, 18, 18, 18, 18, 20, 18, 50]);
  const s14 = sheet(wb, '14 Market Comps', 'Market Statistics & Metro Rents', [34, 16, 16, 14, 60]);

  /* ---------- 07 Assumptions ---------- */
  band(s07, 3, ['Key', 'Assumption', 'Value', 'Unit', 'Source', 'Reference', 'Basis', 'As of', 'Caveat']);
  let row = 4;
  const groups = ['Revenue', 'Budget', 'Operating', 'Financing', 'Exit', 'Waterfall'] as const;
  for (const g of groups) {
    text(s07, `A${row}`, g, { bold: true }); row++;
    for (const spec of Object.values(basis.inputs).filter(x => x.group === g)) {
      text(s07, `A${row}`, spec.key); text(s07, `B${row}`, spec.label);
      put(s07, `C${row}`, v[spec.key], unitFmt(spec), 'input', LEVERS.includes(spec.key));
      text(s07, `D${row}`, unitText[spec.unit] ?? '');
      text(s07, `E${row}`, `${spec.source.kind}${spec.source.proxy ? ' · chosen' : ''}${v[spec.key] !== spec.value ? ' · edited' : ''}`);
      text(s07, `F${row}`, spec.source.ref, { note: true });
      text(s07, `G${row}`, spec.source.text, { note: true });
      text(s07, `H${row}`, spec.source.asOf ?? '', { note: true });
      text(s07, `I${row}`, spec.source.caveat ?? '', { note: true });
      name(`in_${spec.key}`, `'07 Assumptions'!$C$${row}`);
      row++;
    }
    for (const w of (basis.workbook ?? []).filter(x => x.group === g)) {
      text(s07, `A${row}`, w.key); text(s07, `B${row}`, w.label);
      put(s07, `C${row}`, w.value, wbFmt(w.unit), 'input');
      text(s07, `D${row}`, unitText[w.unit] ?? '');
      text(s07, `E${row}`, `${w.source.kind}${w.source.proxy ? ' · chosen' : ''} · workbook only`);
      text(s07, `F${row}`, w.source.ref, { note: true }); text(s07, `G${row}`, w.source.text, { note: true });
      text(s07, `H${row}`, w.source.asOf ?? '', { note: true }); text(s07, `I${row}`, w.source.caveat ?? '', { note: true });
      name(`in_${w.key}`, `'07 Assumptions'!$C$${row}`);
      row++;
    }
    row++;
  }
  text(s07, `A${row}`, 'Program (from the plan)', { bold: true }); row++;
  band(s07, row, ['Unit type', 'Label', 'Units', 'Net SF']); row++;
  for (const t of UNIT_TYPES) {
    text(s07, `A${row}`, t); text(s07, `B${row}`, UNIT_LABEL[t]);
    put(s07, `C${row}`, basis.program.units[t], NUM, 'input'); put(s07, `D${row}`, basis.program.netSf[t], NUM, 'input');
    name(`in_units_${t}`, `'07 Assumptions'!$C$${row}`); name(`in_sf_${t}`, `'07 Assumptions'!$D$${row}`); row++;
  }
  text(s07, `A${row}`, 'gsf'); text(s07, `B${row}`, 'Gross building area (GSF)'); put(s07, `C${row}`, basis.program.gsf, NUM, 'input'); text(s07, `G${row}`, 'The plan on the sheet', { note: true });
  name('in_gsf', `'07 Assumptions'!$C$${row}`); row += 2;

  text(s07, `A${row}`, 'Calculated (do not type here)', { bold: true }); row++;
  const calcs: Array<[string, string, string, string]> = [
    ['calc_units', 'Total units', UNIT_TYPES.map(t => `in_units_${t}`).join('+'), NUM],
    ['calc_gpr', 'Gross potential rent, monthly', UNIT_TYPES.map(t => `in_units_${t}*in_rent_${t}`).join('+'), ACCT],
    ['calc_avg_rent', 'Average rent', 'IF(calc_units>0,calc_gpr/calc_units,0)', ACCT],
    ['calc_C', 'Construction months (whole)', 'MAX(1,ROUND(in_construction_months,0))', NUM],
    ['calc_L', 'Lease-up months', 'MAX(1,ROUNDUP(calc_units/MAX(0.1,in_absorption_units_per_month),0))', NUM],
    ['calc_D', 'First month with homes', 'calc_C+1', NUM],
    ['calc_S', 'Stabilization month', 'calc_C+calc_L', NUM],
    ['calc_X', 'Sale month', 'calc_C+MAX(1,ROUND(in_hold_years,0))*12', NUM],
    ['calc_hard', 'Hard cost', 'in_gsf*in_hard_cost_psf', ACCT],
    ['calc_cont', 'Hard cost contingency', 'calc_hard*in_hard_contingency_pct', ACCT],
    ['calc_soft', 'Soft costs and design', 'calc_hard*in_soft_pct', ACCT],
    ['calc_devfee', 'Developer fee', 'calc_hard*in_dev_fee_pct', ACCT],
    ['calc_closing', 'Closing costs', 'in_land*in_closing_pct', ACCT],
    ['calc_acqfee', 'Acquisition fee', 'in_land*in_acq_fee_pct', ACCT],
    ['calc_direct', 'Direct development cost', 'in_land+calc_closing+calc_acqfee+in_city_fees+calc_hard+calc_cont+calc_soft+calc_devfee', ACCT],
    ['calc_commit', 'Loan commitment', 'calc_direct*in_loan_ltc', ACCT],
    ['calc_loan_fee', 'Loan origination fee', 'calc_commit*in_loan_fee_pct', ACCT],
    ['calc_rate', 'Loan rate, all-in', 'in_sofr+in_loan_spread', PCT],
    ['calc_fixed_per_unit', 'Fixed opex per unit per year', FIXED_OPEX_KEYS.map(k => `in_${k}`).join('+'), ACCT],
    ['calc_appraised', 'Assessor appraisal', 'calc_direct*in_tax_appraisal_share_of_cost', ACCT],
    ['calc_tax_annual', 'Real estate tax, annual', 'calc_appraised*in_assessment_ratio*in_tax_rate_per_100/100', ACCT],
    ['calc_land_tax_monthly', 'Land tax during construction, monthly', 'in_land*in_assessment_ratio*in_tax_rate_per_100/100/12', ACCT],
    ['calc_vertical_monthly', 'Construction spend, monthly', '(calc_hard+calc_cont+calc_soft+calc_devfee)/calc_C', ACCT],
    ['calc_upfront', 'Spend at closing', 'in_land+calc_closing+calc_acqfee+in_city_fees', ACCT],
    ['calc_pref_m', 'Preferred return, monthly', '(1+in_pref_rate)^(1/12)-1', '0.0000%'],
    ['calc_hurdle_m', 'Tier 2 hurdle, monthly', '(1+in_tier2_hurdle_irr)^(1/12)-1', '0.0000%'],
    ['calc_cap_bear', 'Exit cap, bear case', 'in_exit_cap+in_exit_cap_bear_spread', PCT],
    ['calc_cap_bull', 'Exit cap, bull case', 'in_exit_cap+in_exit_cap_bull_spread', PCT],
    ['calc_perm_constant', 'Permanent loan constant, annual', 'PMT(in_perm_rate/12,in_perm_amort_years*12,-1)*12', '0.0000%'],
  ];
  for (const [n, label, formula, fmt] of calcs) {
    text(s07, `A${row}`, n); text(s07, `B${row}`, label); put(s07, `C${row}`, f(formula), fmt); name(n, `'07 Assumptions'!$C$${row}`); row++;
  }

  /* ---------- 03 Proforma ---------- */
  const labels: Array<[number, string, string?]> = [
    [R.m, 'Month'], [R.open, 'Homes open (1/0)'], [R.occ, 'Leased share'], [R.occLag, 'Leased share, concession months ago'], [R.rentG, 'Rent growth factor'], [R.expG, 'Expense growth factor'],
    [R.gpr, 'Gross potential rent'], [R.collected, 'Rent from leased homes'], [R.vac, 'Vacancy and lease-up loss'], [R.conc, 'Concessions'], [R.credit, 'Credit loss'], [R.bad, 'Bad debt'], [R.other, 'Other income'], [R.egi, 'Effective gross income'],
    [R.fixed, 'Fixed operating expenses'], [R.payroll, 'Payroll'], [R.mgmt, 'Management fee'], [R.tax, 'Real estate taxes'], [R.noi, 'Net operating income'], [R.am, 'Asset-management fee'],
    [R.spend, 'Development spend'], [R.loanFee, 'Loan origination fee'], [R.carry, 'Land tax carry'], [R.hold, 'In hold (1/0)'], [R.draw, 'Loan draw'], [R.interest, 'Interest'], [R.balance, 'Loan balance'],
    [R.gross, 'Gross sale'], [R.selling, 'Selling costs'], [R.payoff, 'Loan payoff'], [R.cf, 'Equity cash flow'], [R.cum, 'Cumulative equity cash flow'], [R.year, 'Year'],
    [R.contrib, 'Waterfall · contribution'], [R.distr, 'Distributable'], [R.prefAcc, 'Pref accrued'], [R.pref1, 'Pref balance before payment'], [R.hurdle1, 'Hurdle balance before payment'], [R.cap1, 'Capital before return'],
    [R.prefPaid, 'Pref paid'], [R.capPaid, 'Capital returned'], [R.tier1, 'Tier 1'], [R.after1, 'After tier 1'], [R.tier2, 'Tier 2'], [R.tier3, 'Tier 3'], [R.pool, 'To investor pool'], [R.promote, 'GP promote'],
    [R.capEnd, 'Unreturned capital'], [R.prefEnd, 'Unpaid pref'], [R.hurdleEnd, 'Hurdle balance'], [R.lpIn, 'LP contributes'], [R.gpIn, 'GP co-invest contributes'], [R.lpOut, 'LP receives'], [R.gpCoOut, 'GP co-invest receives'],
    [R.lpNet, 'LP net cash flow'], [R.gpCoNet, 'GP co-invest net cash flow'], [R.gpNet, 'GP net cash flow incl. promote'],
    [R.cfBear, 'Equity cash flow · bear exit cap'], [R.cfBull, 'Equity cash flow · bull exit cap'],
  ];
  band(s03, 3, ['Line', '', 'Total, hold']);
  band(s03, 3, ['Year · hold months only →'], FIRST_ANNUAL_COL);
  band(s03, 3, ['Month →'], FIRST_MONTH_COL);
  for (const [rw, l] of labels) { text(s03, `A${rw}`, l, { bold: rw === R.egi || rw === R.noi || rw === R.cf }); }
  const sumRows = [R.gpr, R.collected, R.vac, R.conc, R.credit, R.bad, R.other, R.egi, R.fixed, R.payroll, R.mgmt, R.tax, R.am, R.spend, R.loanFee, R.carry, R.draw, R.interest, R.gross, R.selling, R.payoff, R.cf,
    R.contrib, R.distr, R.prefPaid, R.capPaid, R.tier1, R.tier2, R.tier3, R.pool, R.promote, R.lpIn, R.gpIn, R.lpOut, R.gpCoOut, R.lpNet, R.gpCoNet, R.gpNet, R.cfBear, R.cfBull];
  for (const rw of sumRows) put(s03, `C${rw}`, f(`SUMIFS(${MC(0)}${rw}:${LAST}${rw},${MC(0)}$${R.hold}:${LAST}$${R.hold},1)`));
  for (let y = 0; y < ANNUAL_YEARS; y++) {
    const L = AC(y);
    put(s03, `${L}${R.m}`, y, '0', 'input');
    for (const rw of sumRows) put(s03, `${L}${rw}`, f(`SUMIFS(${MC(0)}${rw}:${LAST}${rw},${MC(0)}$${R.year}:${LAST}$${R.year},${L}$${R.m},${MC(0)}$${R.hold}:${LAST}$${R.hold},1)`));
  }
  for (let m = 0; m <= MONTHS; m++) {
    const c = MC(m), p = m === 0 ? null : MC(m - 1);
    const prev = (rw: number) => (p ? `${p}${rw}` : '0');
    const M = `${c}$${R.m}`;
    put(s03, `${c}${R.m}`, m, '0', 'input');
    put(s03, `${c}${R.open}`, f(`IF(${M}>=calc_D,1,0)`), '0');
    put(s03, `${c}${R.occ}`, f(`IF(${M}<calc_D,0,MIN((${M}-calc_C)/calc_L,1))*(1-in_vacancy)`), PCT);
    put(s03, `${c}${R.occLag}`, f(`IF(${M}-in_concession_months<calc_D,0,MIN((${M}-in_concession_months-calc_C)/calc_L,1))*(1-in_vacancy)`), PCT);
    put(s03, `${c}${R.rentG}`, f(`IF(${c}${R.open}=1,(1+in_rent_growth)^((${M}-calc_D)/12),0)`), '0.0000');
    put(s03, `${c}${R.expG}`, f(`IF(${c}${R.open}=1,(1+in_expense_growth)^((${M}-calc_D)/12),0)`), '0.0000');
    put(s03, `${c}${R.gpr}`, f(`calc_gpr*${c}${R.rentG}`));
    put(s03, `${c}${R.collected}`, f(`${c}${R.gpr}*${c}${R.occ}`));
    put(s03, `${c}${R.vac}`, f(`${c}${R.gpr}-${c}${R.collected}`));
    put(s03, `${c}${R.conc}`, f(`calc_units*MAX(0,${c}${R.occ}-${c}${R.occLag})*calc_avg_rent*${c}${R.rentG}`));
    put(s03, `${c}${R.credit}`, f(`${c}${R.collected}*in_credit_loss_pct`));
    put(s03, `${c}${R.bad}`, f(`${c}${R.collected}*in_bad_debt_pct`));
    put(s03, `${c}${R.other}`, f(`calc_units*${c}${R.occ}*in_other_income_per_occupied_unit/12*${c}${R.rentG}`));
    put(s03, `${c}${R.egi}`, f(`${c}${R.collected}-${c}${R.conc}-${c}${R.credit}-${c}${R.bad}+${c}${R.other}`));
    put(s03, `${c}${R.fixed}`, f(`IF(${c}${R.open}=1,calc_units*calc_fixed_per_unit/12*${c}${R.expG},0)`));
    put(s03, `${c}${R.payroll}`, f(`IF(${c}${R.open}=1,calc_units*in_payroll_per_unit/12*${c}${R.expG},0)`));
    put(s03, `${c}${R.mgmt}`, f(`${c}${R.egi}*in_mgmt_fee_pct`));
    put(s03, `${c}${R.tax}`, f(`IF(${c}${R.open}=1,calc_tax_annual/12*${c}${R.expG},0)`));
    put(s03, `${c}${R.noi}`, f(`${c}${R.egi}-${c}${R.fixed}-${c}${R.payroll}-${c}${R.mgmt}-${c}${R.tax}`));
    put(s03, `${c}${R.am}`, f(`MAX(0,${c}${R.egi})*in_am_fee_pct`));
    put(s03, `${c}${R.spend}`, f(`IF(${M}=0,calc_upfront,IF(${M}<=calc_C,calc_vertical_monthly,0))`));
    put(s03, `${c}${R.loanFee}`, f(`IF(${M}=0,calc_loan_fee,0)`));
    put(s03, `${c}${R.carry}`, f(`IF(AND(${M}>=1,${M}<=calc_C),calc_land_tax_monthly,0)`));
    put(s03, `${c}${R.hold}`, f(`IF(${M}<=calc_X,1,0)`), '0');
    put(s03, `${c}${R.draw}`, f(`${c}${R.spend}*in_loan_ltc*${c}${R.hold}`));
    put(s03, `${c}${R.interest}`, f(`(${prev(R.balance)}+${c}${R.draw}/2)*calc_rate/12*${c}${R.hold}`));
    put(s03, `${c}${R.balance}`, f(`${prev(R.balance)}+${c}${R.draw}`));
    put(s03, `${c}${R.gross}`, f(`IF(${M}=calc_X,calc_fwd_noi/in_exit_cap,0)`));
    put(s03, `${c}${R.selling}`, f(`${c}${R.gross}*in_sale_cost_pct`));
    put(s03, `${c}${R.payoff}`, f(`IF(${M}=calc_X,${c}${R.balance},0)`));
    put(s03, `${c}${R.cf}`, f(`(-(${c}${R.spend}+${c}${R.loanFee}+${c}${R.carry})+${c}${R.draw}-${c}${R.interest}+${c}${R.noi}-${c}${R.am}+(${c}${R.gross}-${c}${R.selling}-${c}${R.payoff}))*${c}${R.hold}`));
    put(s03, `${c}${R.cum}`, f(`${prev(R.cum)}+${c}${R.cf}`));
    put(s03, `${c}${R.year}`, f(`IF(${M}=0,0,ROUNDUP(${M}/12,0))`), '0');
    // waterfall, monthly
    put(s03, `${c}${R.contrib}`, f(`MAX(0,-${c}${R.cf})`));
    put(s03, `${c}${R.distr}`, f(`MAX(0,${c}${R.cf})`));
    put(s03, `${c}${R.prefAcc}`, f(`IF(${M}>0,(${prev(R.capEnd)}+${prev(R.prefEnd)})*calc_pref_m,0)`));
    put(s03, `${c}${R.pref1}`, f(`${prev(R.prefEnd)}+${c}${R.prefAcc}`));
    put(s03, `${c}${R.hurdle1}`, f(`IF(${M}>0,${prev(R.hurdleEnd)}*(1+calc_hurdle_m),${prev(R.hurdleEnd)})+${c}${R.contrib}`));
    put(s03, `${c}${R.cap1}`, f(`${prev(R.capEnd)}+${c}${R.contrib}`));
    put(s03, `${c}${R.prefPaid}`, f(`MIN(${c}${R.pref1},${c}${R.distr})`));
    put(s03, `${c}${R.capPaid}`, f(`MIN(${c}${R.cap1},${c}${R.distr}-${c}${R.prefPaid})`));
    put(s03, `${c}${R.tier1}`, f(`${c}${R.prefPaid}+${c}${R.capPaid}`));
    put(s03, `${c}${R.after1}`, f(`${c}${R.distr}-${c}${R.tier1}`));
    put(s03, `${c}${R.tier2}`, f(`MIN(${c}${R.after1},MAX(0,${c}${R.hurdle1}-${c}${R.tier1})/MAX(0.01,in_tier2_lp_share))`));
    put(s03, `${c}${R.tier3}`, f(`${c}${R.after1}-${c}${R.tier2}`));
    put(s03, `${c}${R.pool}`, f(`${c}${R.tier1}+${c}${R.tier2}*MAX(0.01,in_tier2_lp_share)+${c}${R.tier3}*in_tier3_lp_share`));
    put(s03, `${c}${R.promote}`, f(`${c}${R.tier2}*(1-MAX(0.01,in_tier2_lp_share))+${c}${R.tier3}*(1-in_tier3_lp_share)`));
    put(s03, `${c}${R.capEnd}`, f(`${c}${R.cap1}-${c}${R.capPaid}`));
    put(s03, `${c}${R.prefEnd}`, f(`${c}${R.pref1}-${c}${R.prefPaid}`));
    put(s03, `${c}${R.hurdleEnd}`, f(`${c}${R.hurdle1}-${c}${R.pool}`));
    put(s03, `${c}${R.lpIn}`, f(`${c}${R.contrib}*(1-in_gp_coinvest_pct)`));
    put(s03, `${c}${R.gpIn}`, f(`${c}${R.contrib}*in_gp_coinvest_pct`));
    put(s03, `${c}${R.lpOut}`, f(`${c}${R.pool}*(1-in_gp_coinvest_pct)`));
    put(s03, `${c}${R.gpCoOut}`, f(`${c}${R.pool}*in_gp_coinvest_pct`));
    put(s03, `${c}${R.lpNet}`, f(`${c}${R.lpOut}-${c}${R.lpIn}`));
    put(s03, `${c}${R.gpCoNet}`, f(`${c}${R.gpCoOut}-${c}${R.gpIn}`));
    put(s03, `${c}${R.gpNet}`, f(`${c}${R.gpCoNet}+${c}${R.promote}`));
    // the bear and bull exits change only the sale month
    put(s03, `${c}${R.cfBear}`, f(`${c}${R.cf}+IF(${M}=calc_X,calc_fwd_noi*(1/calc_cap_bear-1/in_exit_cap)*(1-in_sale_cost_pct),0)`));
    put(s03, `${c}${R.cfBull}`, f(`${c}${R.cf}+IF(${M}=calc_X,calc_fwd_noi*(1/calc_cap_bull-1/in_exit_cap)*(1-in_sale_cost_pct),0)`));
  }

  /* ---------- 07A Opex Build ---------- */
  band(s07a, 3, ['Line', 'Quantity', 'Unit cost', 'Annual', '$ / unit', 'Basis']);
  // every line is quantity × unit cost; the quantity and the unit cost are links to 07 or to lines above
  const opex: Array<[string, string, string, string, string, string]> = [
    ['Gross potential rent', 'calc_units', 'calc_avg_rent*12', NUM, ACCT, 'Units × average rent × 12 (unit mix and rents on 07)'],
    ['Rent from leased homes', 'D4', '1-in_vacancy', ACCT, PCT, 'Gross potential rent × stabilized occupancy'],
    ['Credit loss and bad debt', 'D5', '-(in_credit_loss_pct+in_bad_debt_pct)', ACCT, PCT, 'Share of rent from leased homes'],
    ['Other income', 'calc_units*(1-in_vacancy)', 'in_other_income_per_occupied_unit', NUM, ACCT, basis.inputs.other_income_per_occupied_unit.source.text],
    ...FIXED_OPEX_KEYS.map(k => [basis.inputs[k].label, 'calc_units', `in_${k}`, NUM, ACCT, basis.inputs[k].source.text] as [string, string, string, string, string, string]),
    ['Payroll', 'calc_units', 'in_payroll_per_unit', NUM, ACCT, basis.inputs.payroll_per_unit.source.text],
    ['Management fee', 'D8', 'in_mgmt_fee_pct', ACCT, PCT, 'Share of effective gross income'],
    ['Real estate taxes', 'calc_appraised*in_assessment_ratio', 'in_tax_rate_per_100/100', ACCT, '0.0000%', 'Assessed value (appraisal × assessment ratio) × district rate per $1 (07)'],
  ];
  const EGI_ROW = 8;
  let orow = 4;
  opex.forEach(([l, qty, unit, qf, uf, note], k) => {
    if (k === 4) { // after the revenue lines: effective gross income, then the expenses
      text(s07a, `A${orow}`, 'Effective gross income', { bold: true }); put(s07a, `D${orow}`, f('SUM(D5:D7)')); put(s07a, `E${orow}`, f(`D${orow}/calc_units`)); orow++;
    }
    text(s07a, `A${orow}`, l); put(s07a, `B${orow}`, f(qty), qf); put(s07a, `C${orow}`, f(unit), uf);
    put(s07a, `D${orow}`, f(`B${orow}*C${orow}`)); put(s07a, `E${orow}`, f(`D${orow}/calc_units`)); text(s07a, `F${orow}`, note, { note: true });
    orow++;
  });
  const opexEnd = orow - 1;
  text(s07a, `A${orow}`, 'Operating expenses', { bold: true }); put(s07a, `D${orow}`, f(`SUM(D${EGI_ROW + 1}:D${opexEnd})`)); put(s07a, `E${orow}`, f(`D${orow}/calc_units`)); orow++;
  text(s07a, `A${orow}`, 'Net operating income', { bold: true }); put(s07a, `D${orow}`, f(`D${EGI_ROW}-D${orow - 1}`)); put(s07a, `E${orow}`, f(`D${orow}/calc_units`));
  name('calc_stab_noi', `'07A Opex Build'!$D$${orow}`);
  name('calc_stab_egi', `'07A Opex Build'!$D$${EGI_ROW}`);
  const opexTotalRow = orow - 1;
  orow += 2;
  text(s07a, `A${orow}`, 'Drivers', { bold: true }); orow++;
  const drivers: Array<[string, string, string]> = [
    ['Units', 'calc_units', NUM], ['Gross building area (GSF)', 'in_gsf', NUM], ['Stabilized occupancy', '1-in_vacancy', PCT], ['Average rent', 'calc_avg_rent', ACCT],
    ['Operating expense ratio', `D${opexTotalRow}/D${EGI_ROW}`, PCT], ['Operating expenses per GSF', `D${opexTotalRow}/in_gsf`, '#,##0.00'],
  ];
  for (const [l, fx, fmt] of drivers) { text(s07a, `A${orow}`, l); put(s07a, `D${orow}`, f(fx), fmt); orow++; }
  text(s07a, `A${orow + 1}`, 'A development has no T12 to map, so lines come from the operating library on 07. Tax appeal scenarios are on 06.', { note: true });

  /* ---------- 04 Returns ---------- */
  band(s04, 3, ['Measure', 'Value', '', 'Basis']);
  const ret: Array<[string, string, string, string, string?]> = [
    ['calc_fwd_noi', 'Forward NOI at sale (next 12 months)', `SUMIFS(${P(R.noi)},${P(R.m)},">"&calc_X,${P(R.m)},"<="&calc_X+12)`, ACCT],
    ['ret_gross', 'Gross sale value', 'calc_fwd_noi/in_exit_cap', ACCT],
    ['ret_carry', 'Land tax carry', `SUM(${P(R.carry)})`, ACCT],
    ['ret_int_stab', 'Interest to stabilization', `SUMIFS(${P(R.interest)},${P(R.m)},"<="&calc_S)`, ACCT],
    ['ret_total', 'Total development cost', 'calc_direct+calc_loan_fee+ret_carry+ret_int_stab', ACCT],
    ['ret_equity', 'Equity contributed', `-SUMIF(${P(R.cf)},"<0")`, ACCT],
    ['ret_distr', 'Distributions', `SUMIF(${P(R.cf)},">0")`, ACCT],
    ['ret_profit', 'Profit', 'ret_distr-ret_equity', ACCT],
    ['ret_irr', 'Levered IRR, before promote', `(1+IRR(${P(R.cf)},0.005))^12-1`, PCT],
    ['ret_multiple', 'Equity multiple', 'IF(ret_equity>0,ret_distr/ret_equity,0)', MULT],
    ['ret_peak', 'Peak equity', `MAX(0,-MIN(${P(R.cum)}))`, ACCT],
    ['ret_yoc', 'Yield on cost (stabilized NOI / total cost)', 'calc_stab_noi/ret_total', PCT],
    ['ret_vtc', 'Value to cost', '(calc_stab_noi/in_exit_cap)/ret_total', MULT],
    ['ret_lp_in', 'LP equity', `SUM(${P(R.lpIn)})`, ACCT],
    ['ret_lp_out', 'LP distributions', `SUM(${P(R.lpOut)})`, ACCT],
    ['ret_lp_irr', 'LP IRR, after promote', `(1+IRR(${P(R.lpNet)},0.005))^12-1`, PCT],
    ['ret_lp_mult', 'LP equity multiple', 'IF(ret_lp_in>0,ret_lp_out/ret_lp_in,0)', MULT],
    ['ret_promote', 'GP promote', `SUM(${P(R.promote)})`, ACCT],
    ['ret_tier1', 'Tier 1 · capital and pref', `SUM(${P(R.tier1)})`, ACCT],
    ['ret_tier2', 'Tier 2 · to the hurdle', `SUM(${P(R.tier2)})`, ACCT],
    ['ret_tier3', 'Tier 3 · residual split', `SUM(${P(R.tier3)})`, ACCT],
    ['ret_am', 'Asset-management fees over the hold', `SUMIFS(${P(R.am)},${P(R.hold)},1)`, ACCT],
  ];
  ret.forEach(([n, l, fx, fmt], k) => { const rw = 4 + k; text(s04, `A${rw}`, l, { bold: n === 'ret_irr' || n === 'ret_total' }); put(s04, `B${rw}`, f(fx), fmt); name(n, `'04 Returns'!$B$${rw}`); });
  let ar = 4 + ret.length + 1;
  text(s04, `A${ar}`, 'Annual cash flow', { bold: true }); ar++;
  band(s04, ar, ['Year', 'Development uses', 'Loan draws', 'Interest', 'NOI', 'Net sale', 'Equity cash flow']); ar++;
  const yrsP = (rw: number, y: number) => `SUMIFS(${P(rw)},${P(R.year)},${y},${P(R.hold)},1)`;
  const annual0 = ar;
  for (let y = 0; y <= 20; y++) {
    put(s04, `A${ar}`, y, '0', 'input');
    put(s04, `B${ar}`, f(`-(${yrsP(R.spend, y)}+${yrsP(R.loanFee, y)}+${yrsP(R.carry, y)})`)); put(s04, `C${ar}`, f(yrsP(R.draw, y))); put(s04, `D${ar}`, f(`-${yrsP(R.interest, y)}`));
    put(s04, `E${ar}`, f(yrsP(R.noi, y))); put(s04, `F${ar}`, f(`${yrsP(R.gross, y)}-${yrsP(R.selling, y)}-${yrsP(R.payoff, y)}`)); put(s04, `G${ar}`, f(yrsP(R.cf, y)));
    ar++;
  }
  const annual1 = ar - 1;
  ar++;
  text(s04, `A${ar}`, 'Exit scenarios · live, on the 03 cash flow (bear and bull change only the sale)', { bold: true }); ar++;
  band(s04, ar, ['Case', 'Exit cap', 'Gross sale', 'Profit', 'Levered IRR', 'Equity multiple', 'Value to cost']); ar++;
  const scen: Array<[string, string, number, string]> = [['Bear', 'calc_cap_bear', R.cfBear, 'bear'], ['Base', 'in_exit_cap', R.cf, 'base'], ['Bull', 'calc_cap_bull', R.cfBull, 'bull']];
  for (const [label, cap, rw, key] of scen) {
    text(s04, `A${ar}`, label, { bold: key === 'base' });
    put(s04, `B${ar}`, f(cap), PCT); put(s04, `C${ar}`, f(`calc_fwd_noi/B${ar}`));
    put(s04, `D${ar}`, f(`SUM(${P(rw)})`)); put(s04, `E${ar}`, f(`(1+IRR(${P(rw)},0.005))^12-1`), PCT);
    put(s04, `F${ar}`, f(`IF(SUMIF(${P(rw)},"<0")<0,SUMIF(${P(rw)},">0")/-SUMIF(${P(rw)},"<0"),0)`), MULT);
    put(s04, `G${ar}`, f(`(calc_stab_noi/B${ar})/ret_total`), MULT);
    name(`ret_irr_${key}`, `'04 Returns'!$E$${ar}`); name(`ret_profit_${key}`, `'04 Returns'!$D$${ar}`); name(`ret_mult_${key}`, `'04 Returns'!$F$${ar}`);
    ar++;
  }
  text(s04, `A${ar}`, 'Spreads come from cost.assumption (fin_mf.exit_cap_bear_spread / bull_spread) on 07.', { note: true }); ar += 2;
  text(s04, `A${ar}`, 'IRR cross-check: NPV of the 03 equity cash flow at the IRR (should be 0)');
  put(s04, `B${ar}`, f(`'03 Proforma'!${MC(0)}${R.cf}+NPV((1+ret_irr)^(1/12)-1,'03 Proforma'!${MC(1)}${R.cf}:${LAST}${R.cf})`));
  name('calc_irr_check', `'04 Returns'!$B$${ar}`); ar++;
  text(s04, `A${ar}`, 'Annual equity cash flow above, summed');
  put(s04, `B${ar}`, f(`SUM(G${annual0}:G${annual1})`));
  name('calc_cf_annual_sum', `'04 Returns'!$B$${ar}`);

  /* ---------- 05 Budget & Basis ---------- */
  band(s05, 3, ['Use', 'Amount', '$ / unit', '% of total', 'Basis']);
  const uses: Array<[string, string, string]> = [
    ['Land', 'in_land', basis.inputs.land.source.text], ['Closing costs', 'calc_closing', basis.inputs.closing_pct.source.text], ['Acquisition fee', 'calc_acqfee', basis.inputs.acq_fee_pct.source.text],
    ['Permits, capacity and taps', 'in_city_fees', basis.inputs.city_fees.source.text], ['Hard cost', 'calc_hard', basis.inputs.hard_cost_psf.source.text], ['Hard cost contingency', 'calc_cont', basis.inputs.hard_contingency_pct.source.text],
    ['Soft costs and design', 'calc_soft', basis.inputs.soft_pct.source.text], ['Developer fee', 'calc_devfee', basis.inputs.dev_fee_pct.source.text], ['Loan origination fee', 'calc_loan_fee', 'Loan commitment × fee'],
    ['Land tax carry', 'ret_carry', 'Land × assessment ratio × rate, during construction'], ['Interest to stabilization', 'ret_int_stab', 'From 03 Proforma'],
  ];
  uses.forEach(([l, fx, note], k) => { const rw = 4 + k; text(s05, `A${rw}`, l); put(s05, `B${rw}`, f(fx), ACCT, 'link'); put(s05, `C${rw}`, f(`B${rw}/calc_units`)); put(s05, `D${rw}`, f(`B${rw}/ret_total`), PCT); text(s05, `E${rw}`, note, { note: true }); });
  const ut = 4 + uses.length;
  text(s05, `A${ut}`, 'Total development cost', { bold: true }); put(s05, `B${ut}`, f(`SUM(B4:B${ut - 1})`)); put(s05, `C${ut}`, f(`B${ut}/calc_units`)); put(s05, `D${ut}`, f(`B${ut}/ret_total`), PCT);
  let br = ut + 2;
  text(s05, `A${br}`, 'Sources', { bold: true }); br++;
  text(s05, `A${br}`, 'Construction loan (peak balance)'); put(s05, `B${br}`, f(`MAX(${P(R.balance)})`)); br++;
  text(s05, `A${br}`, 'Equity contributed'); put(s05, `B${br}`, f('ret_equity'), ACCT, 'link'); br += 2;
  text(s05, `A${br}`, 'Metro fees (fn_dev_fees, priced on the plan)', { bold: true }); br++;
  band(s05, br, ['Fee', 'Amount', 'Quantity', 'Rate', 'Unit']); br++;
  for (const fl of basis.feeLines) { text(s05, `A${br}`, fl.line); put(s05, `B${br}`, fl.amount, ACCT, 'input'); put(s05, `C${br}`, fl.qty ?? 0, NUM, 'input'); put(s05, `D${br}`, fl.rate ?? 0, '#,##0.00', 'input'); text(s05, `E${br}`, fl.qty_unit ?? '', { note: true }); br++; }
  text(s05, `A${br}`, 'Fee lines total (07 in_city_fees holds the value the model uses)', { note: true }); put(s05, `B${br}`, f(`SUM(B${br - basis.feeLines.length}:B${br - 1})`));
  // line items (owner, 12-02: dig into soft and hard costs): each line is its share of the model's hard or soft total, so
  // the detail always ties to calc_hard / calc_soft; edit a share in blue to move a line, the total stays the model's
  const bd = i.budgetDetail;
  if (bd && (bd.hard.length || bd.soft.length)) {
    const section = (title: string, total: string, rows: Array<{ group?: string; line: string; amount: number; source: string }>) => {
      br += 2;
      text(s05, `A${br}`, title, { bold: true }); br++;
      band(s05, br, ['Line', 'Amount', '$ / GSF', 'Share', 'Basis']); br++;
      const sum = rows.reduce((t, r) => t + r.amount, 0) || 1;
      const first = br;
      let group = '';
      for (const r of rows) {
        if (r.group && r.group !== group) { group = r.group; text(s05, `A${br}`, group, { bold: true }); br++; }
        text(s05, `A${br}`, `${r.group ? '  ' : ''}${r.line}`);
        put(s05, `D${br}`, r.amount / sum, PCT, 'input');
        put(s05, `B${br}`, f(`${total}*D${br}`));
        put(s05, `C${br}`, f(`IF(in_gsf>0,B${br}/in_gsf,0)`), '#,##0.00');
        text(s05, `E${br}`, r.source, { note: true });
        br++;
      }
      text(s05, `A${br}`, 'Total (ties to the model)', { bold: true }); put(s05, `B${br}`, f(`SUMIF(D${first}:D${br - 1},">0",B${first}:B${br - 1})`)); put(s05, `D${br}`, f(`SUM(D${first}:D${br - 1})`), PCT);
    };
    section(`Hard cost detail (calc_hard) · template: ${bd.source}`, 'calc_hard', bd.hard);
    section('Soft cost detail (calc_soft)', 'calc_soft', bd.soft);
  }

  /* ---------- 06 Tax Sensitivity ---------- */
  band(s06, 3, ['Assessor appraisal, share of direct cost', 'Annual tax', 'Stabilized NOI', 'Yield on cost', 'Value at exit cap']);
  [0.6, 0.75, 0.9, 1].forEach((sh, k) => {
    const rw = 4 + k;
    put(s06, `A${rw}`, sh, PCT, 'input');
    put(s06, `B${rw}`, f(`calc_direct*A${rw}*in_assessment_ratio*in_tax_rate_per_100/100`));
    put(s06, `C${rw}`, f(`calc_stab_noi+calc_tax_annual-B${rw}`));
    put(s06, `D${rw}`, f(`C${rw}/ret_total`), PCT);
    put(s06, `E${rw}`, f(`C${rw}/in_exit_cap`));
  });
  text(s06, 'A9', 'The base case uses the share on 07 Assumptions. A sale does not reset the assessment in Tennessee; the lever is a County Board of Equalization appeal.', { note: true });

  /* ---------- 09 Rent Comps ---------- */
  band(s09, 3, ['Property', 'Distance (mi)', 'Built', 'Units', 'Occupancy', 'Studio', '1 bed', '2 bed', '3 bed', 'Source']);
  basis.comps.forEach((c, k) => {
    const rw = 4 + k, rent = (t: string) => Number((c.unit_rows ?? []).find(u => u.unit_type === t)?.rent_month ?? 0);
    text(s09, `A${rw}`, c.property); put(s09, `B${rw}`, c.dist_mi ?? 99, '0.00', 'input'); put(s09, `C${rw}`, c.year_built ?? 0, '0', 'input'); put(s09, `D${rw}`, c.units ?? 0, NUM, 'input');
    put(s09, `E${rw}`, c.occupancy ?? 0, PCT, 'input');
    ['studio', '1br', '2br', '3br'].forEach((t, j) => put(s09, `${colName(6 + j)}${rw}`, rent(t), ACCT, 'input'));
    text(s09, `J${rw}`, `${c.source ?? ''}${c.as_of ? ` · ${c.as_of}` : ''}`, { note: true });
  });
  const cEnd = 3 + basis.comps.length;
  let cr = cEnd + 2;
  text(s09, `A${cr}`, 'Radius (miles)'); put(s09, `B${cr}`, basis.compRadius, '0.0', 'input'); const radRef = `$B$${cr}`; cr++;
  text(s09, `A${cr}`, 'Median rent within the radius', { bold: true });
  ['studio', '1br', '2br', '3br'].forEach((_, j) => {
    const L = colName(6 + j);
    put(s09, `${L}${cr}`, f(`IFERROR(AGGREGATE(17,6,${L}4:${L}${cEnd}/((B4:B${cEnd}<=${radRef})*(${L}4:${L}${cEnd}>0)),2),0)`));
  });
  cr++;
  text(s09, `A${cr}`, 'Rent in the model (07)', { bold: true });
  UNIT_TYPES.forEach((t, j) => put(s09, `${colName(6 + j)}${cr}`, f(`in_rent_${t}`), ACCT, 'link'));
  text(s09, `A${cr + 2}`, 'No concession data is loaded, so asking rent stands for effective rent. Comps from cost.rent_comp.', { note: true });

  /* ---------- 11 Pricing ---------- */
  band(s11, 3, ['Step', 'Value', 'Formula basis']);
  const pr: Array<[string, string, string, string]> = [
    ['Target value-to-cost', 'in_target_value_to_cost', MULT, '07 Assumptions'],
    ['Total cost per $ of land (b)', '(1+in_closing_pct+in_acq_fee_pct)*(1+in_loan_ltc*in_loan_fee_pct+in_loan_ltc*calc_rate/12*(calc_S+0.5))+in_assessment_ratio*in_tax_rate_per_100/100/12*calc_C', '0.0000', 'Land, closing, fee, loan fee, interest to stabilization and carry move with price'],
    ['Annual tax per $ of land (d)', '(1+in_closing_pct+in_acq_fee_pct)*in_tax_appraisal_share_of_cost*in_assessment_ratio*in_tax_rate_per_100/100', '0.000000', 'The appraisal is a share of direct cost, which includes land'],
    ['Total cost without land (a)', 'ret_total-B5*in_land', ACCT, ''],
    ['NOI without land tax (c)', 'calc_stab_noi+B6*in_land', ACCT, ''],
    ['Residual land value', 'MAX(0,(B8/in_exit_cap-B4*B7)/(B6/in_exit_cap+B4*B5))', ACCT, 'Solves (c − d·L) / cap = target × (a + b·L)'],
    ['Value-to-cost at the land in 07', 'ret_vtc', MULT, ''],
  ];
  pr.forEach(([l, fx, fmt, note], k) => { const rw = 4 + k; text(s11, `A${rw}`, l, { bold: k === 5 }); put(s11, `B${rw}`, f(fx), fmt); text(s11, `C${rw}`, note, { note: true }); });
  name('ret_residual_land', `'11 Pricing'!$B$9`);
  // sensitivity: the same closed form at other exit caps and targets (a, b, c, d do not move with either)
  let pg = 13;
  text(s11, `A${pg}`, 'Residual land value · exit cap × value-to-cost target', { bold: true }); pg++;
  const capSteps = [-0.005, -0.0025, 0, 0.0025, 0.005], vtcSteps = [-0.1, -0.05, 0, 0.05, 0.1];
  text(s11, `A${pg}`, 'Exit cap ↓ / target →', { bold: true });
  vtcSteps.forEach((st, j) => put(s11, `${colName(2 + j)}${pg}`, st, '+0.00"x";-0.00"x";"0.00x"', 'input'));
  text(s11, `G${pg}`, 'Step from the 07 target (typed)', { note: true });
  const hdr = pg; pg++;
  capSteps.forEach(st => {
    put(s11, `A${pg}`, st, '+0.00%;-0.00%;0.00%', 'input');
    vtcSteps.forEach((_, j) => {
      const c = colName(2 + j), cap = `(in_exit_cap+$A${pg})`, T = `(in_target_value_to_cost+${c}$${hdr})`;
      put(s11, `${c}${pg}`, f(`MAX(0,($B$8/${cap}-${T}*$B$7)/($B$6/${cap}+${T}*$B$5))`));
      if (st === 0 && j === 2) s11.getCell(`${c}${pg}`).font = { name: FONT, size: 10, bold: true };
    });
    pg++;
  });
  text(s11, `A${pg}`, 'Rows: step from the 07 exit cap (typed). The centre cell equals the residual land value above.', { note: true }); pg += 2;
  text(s11, `A${pg}`, 'Snapshot', { bold: true }); pg++;
  band(s11, pg, ['Measure', 'NOI', 'Value at exit cap', 'Check to 03']); pg++;
  const yr1 = `SUMIFS(${P(R.noi)},${P(R.m)},">="&calc_D,${P(R.m)},"<"&calc_D+12)`;
  text(s11, `A${pg}`, 'First year of operations (03, lease-up)'); put(s11, `B${pg}`, f(yr1)); put(s11, `C${pg}`, f(`B${pg}/in_exit_cap`)); pg++;
  text(s11, `A${pg}`, 'Stabilized year, untrended (07A)'); put(s11, `B${pg}`, f('calc_stab_noi')); put(s11, `C${pg}`, f(`B${pg}/in_exit_cap`)); pg++;
  text(s11, `A${pg}`, 'Forward 12 months at sale (03)'); put(s11, `B${pg}`, f('calc_fwd_noi')); put(s11, `C${pg}`, f(`B${pg}/in_exit_cap`));
  put(s11, `D${pg}`, f(`IF(ABS(C${pg}-ret_gross)<1,"TIE","CHECK")`), '@'); name('calc_snapshot_check', `'11 Pricing'!$D$${pg}`);

  /* ---------- 13 Debt Sizing ---------- */
  band(s13, 3, ['Measure', 'Value', 'Basis']);
  const ds: Array<[string, string, string, string, string?]> = [
    ['Construction loan commitment', 'calc_commit', ACCT, 'Loan-to-cost × direct cost'], ['Peak balance', `MAX(${P(R.balance)})`, ACCT, ''], ['Construction rate, all-in', 'calc_rate', PCT, 'SOFR + spread'],
    ['Interest coverage, interest-only', 'calc_stab_noi/(calc_commit*calc_rate)', MULT, 'Stabilized NOI / construction interest'],
    ['Debt yield', 'calc_stab_noi/calc_commit', PCT, 'Stabilized NOI / loan'],
    ['Stabilized value at the exit cap', 'calc_stab_noi/in_exit_cap', ACCT, ''],
    ['Loan to stabilized value', 'calc_commit/(calc_stab_noi/in_exit_cap)', PCT, ''],
    ['Loan to value at sale', 'calc_commit/ret_gross', PCT, ''],
    ['Permanent loan rate', 'in_perm_rate', PCT, '07 · cost.assumption fin_mf.perm_rate'],
    ['Permanent loan constant', 'calc_perm_constant', '0.00%', 'Annual payment per $1, amortizing over in_perm_amort_years'],
    ['Max permanent loan at the DSCR test', 'calc_stab_noi/in_min_dscr/calc_perm_constant', ACCT, 'Stabilized NOI / minimum DSCR / loan constant', 'calc_max_loan_dscr'],
    ['Max loan at the debt-yield test', 'calc_stab_noi/in_min_debt_yield', ACCT, 'Stabilized NOI / minimum debt yield', 'calc_max_loan_dy'],
    ['Takeout proceeds (lower of the two tests)', 'MIN(calc_max_loan_dscr,calc_max_loan_dy)', ACCT, '', 'calc_takeout'],
    ['DSCR on the construction loan, amortizing', 'calc_stab_noi/(calc_commit*calc_perm_constant)', MULT, 'If the construction balance were termed out at the permanent rate'],
    ['Takeout covers the construction loan', 'IF(calc_takeout>=calc_commit,"YES","NO · short by "&TEXT(calc_commit-calc_takeout,"$#,##0"))', '@', ''],
  ];
  ds.forEach(([l, fx, fmt, note, nm], k) => { const rw = 4 + k; text(s13, `A${rw}`, l, { bold: !!nm && nm === 'calc_takeout' }); put(s13, `B${rw}`, f(fx), fmt); text(s13, `C${rw}`, note, { note: true }); if (nm) name(nm, `'13 Debt Sizing'!$B$${rw}`); });
  let dr = 4 + ds.length + 1;
  text(s13, `A${dr}`, 'Rate sensitivity · permanent loan', { bold: true }); dr++;
  band(s13, dr, ['Rate step (typed)', 'Rate', 'Loan constant', 'Max loan at DSCR', 'DSCR on construction loan']); dr++;
  [-0.01, -0.005, 0, 0.005, 0.01].forEach(st => {
    put(s13, `A${dr}`, st, '+0.00%;-0.00%;0.00%', 'input');
    put(s13, `B${dr}`, f(`in_perm_rate+A${dr}`), PCT);
    put(s13, `C${dr}`, f(`PMT(B${dr}/12,in_perm_amort_years*12,-1)*12`), '0.00%');
    put(s13, `D${dr}`, f(`calc_stab_noi/in_min_dscr/C${dr}`));
    put(s13, `E${dr}`, f(`calc_stab_noi/(calc_commit*C${dr})`), MULT);
    dr++;
  });
  text(s13, `A${dr + 1}`, 'Lender tests (minimum DSCR, minimum debt yield) and the permanent loan terms are inputs on 07 from cost.assumption (fin_mf).', { note: true });

  /* ---------- 14 Market Comps ---------- */
  band(s14, 3, ['Statistic', 'Value', 'Unit', 'As of', 'Source']);
  let mr = 4;
  for (const m of basis.sources.market) { text(s14, `A${mr}`, m.stat.replace(/_/g, ' ')); put(s14, `B${mr}`, m.value, m.unit?.includes('$') ? ACCT : '0.000', 'input'); text(s14, `C${mr}`, m.unit ?? ''); text(s14, `D${mr}`, m.as_of ?? ''); text(s14, `E${mr}`, m.source ?? '', { note: true }); mr++; }
  mr++; band(s14, mr, ['Metro rent', 'Rent / month', 'Net SF', 'As of', 'Source']); mr++;
  for (const m of basis.sources.market_rent) { text(s14, `A${mr}`, `${m.area} · ${m.unit_type}`); put(s14, `B${mr}`, m.rent_month, ACCT, 'input'); put(s14, `C${mr}`, m.net_sf ?? 0, NUM, 'input'); text(s14, `D${mr}`, m.as_of ?? ''); text(s14, `E${mr}`, m.source ?? '', { note: true }); mr++; }

  /* ---------- 12 Tie-Out ---------- */
  band(s12, 3, ['Check', 'App', 'Workbook', 'Difference', 'Result', 'Tolerance']);
  const res = residualLand(basis.program, v);
  const ties: Array<[string, number, string, number, string]> = [
    ['Total development cost', r.budget.total, 'ret_total', 1, ACCT], ['Stabilized NOI', r.stabilized.noi, 'calc_stab_noi', 1, ACCT], ['Gross sale value', r.exit.gross, 'ret_gross', 1, ACCT],
    ['Equity contributed', r.returns.equity, 'ret_equity', 1, ACCT], ['Profit', r.returns.profit, 'ret_profit', 1, ACCT], ['Peak equity', r.returns.peakEquity, 'ret_peak', 1, ACCT],
    ['Levered IRR', r.returns.irr, 'ret_irr', 0.0001, PCT], ['LP IRR', r.waterfall.lp.irr, 'ret_lp_irr', 0.0001, PCT], ['GP promote', r.waterfall.promote, 'ret_promote', 1, ACCT],
    ['Residual land value', res.supported ? res.land : 0, 'ret_residual_land', 100, ACCT],
  ];
  ties.forEach(([l, app, ref, tol, fmt], k) => {
    const rw = 4 + k;
    text(s12, `A${rw}`, l); put(s12, `B${rw}`, Number.isFinite(app) ? app : 0, fmt, 'input'); put(s12, `C${rw}`, f(ref), fmt, 'link');
    put(s12, `D${rw}`, f(`C${rw}-B${rw}`), fmt); put(s12, `E${rw}`, f(`IF(ABS(D${rw})<=F${rw},"TIE","CHECK")`), '@'); put(s12, `F${rw}`, tol, fmt, 'input');
  });
  const tEnd = 3 + ties.length;
  const internal: Array<[string, string]> = [
    ['Tiers add up to distributions', `ABS(ret_tier1+ret_tier2+ret_tier3-ret_distr)<1`],
    ['LP + GP co-invest + promote = distributions', `ABS(ret_lp_out+SUM(${P(R.gpCoOut)})+ret_promote-ret_distr)<1`],
    ['Loan repaid equals loan drawn', `ABS(SUM(${P(R.payoff)})-calc_commit)<1`],
    ['Budget lines add up to total cost', `ABS('05 Budget & Basis'!B${ut}-ret_total)<1`],
    ['IRR on 04 discounts the 03 cash flow to zero', 'ABS(calc_irr_check)<1'],
    ['Annual cash flow on 04 sums to the 03 total', `ABS(calc_cf_annual_sum-SUM(${P(R.cf)}))<1`],
    ['Bear ≤ base ≤ bull IRR', 'AND(ret_irr_bear<=ret_irr_base+0.000001,ret_irr_base<=ret_irr_bull+0.000001)'],
    ['Base exit scenario equals the returns above', 'ABS(ret_irr_base-ret_irr)<0.000001'],
    ['Snapshot sale value equals 03 (11 Pricing)', 'calc_snapshot_check="TIE"'],
    ['03 annual columns sum to the hold total', `ABS(SUM('03 Proforma'!${AC(0)}${R.cf}:${AC(ANNUAL_YEARS - 1)}${R.cf})-'03 Proforma'!C${R.cf})<1`],
  ];
  internal.forEach(([l, fx], k) => { const rw = tEnd + 2 + k; text(s12, `A${rw}`, l); put(s12, `E${rw}`, f(`IF(${fx},"TIE","CHECK")`), '@'); });
  const fr = tEnd + 2 + internal.length + 1;
  text(s12, `A${fr}`, 'Failures (must be 0)', { bold: true }); put(s12, `E${fr}`, f(`COUNTIF(E4:E${fr - 1},"CHECK")`), '0');
  text(s12, `A${fr + 2}`, `App figures are the ${i.current} as computed in the app on ${new Date().toLocaleDateString()}. Change an input on 07 and the workbook recomputes; the app column stays as exported.`, { note: true });

  /* ---------- 02 Input Sources ---------- */
  band(s02, 3, ['Input', 'Value', 'Unit', 'Kind', 'Basis', 'Reference', 'As of', 'Caveat']);
  Object.values(basis.inputs).forEach((spec, k) => {
    const rw = 4 + k;
    text(s02, `A${rw}`, spec.label); put(s02, `B${rw}`, f(`in_${spec.key}`), unitFmt(spec), 'link'); text(s02, `C${rw}`, unitText[spec.unit] ?? '');
    text(s02, `D${rw}`, `${spec.source.kind}${spec.source.proxy ? ' · chosen' : ''}`); text(s02, `E${rw}`, spec.source.text, { note: true }); text(s02, `F${rw}`, spec.source.ref, { note: true });
    text(s02, `G${rw}`, spec.source.asOf ?? '', { note: true }); text(s02, `H${rw}`, spec.source.caveat ?? '', { note: true });
  });

  /* ---------- 01 Deal Summary ---------- */
  text(s01, 'A3', i.address, { bold: true }); text(s01, 'B3', [i.zoning, i.planLine].filter(Boolean).join(' · '));
  let sr = 5;
  const block = (title: string, rows: Array<[string, string, string]>) => {
    band(s01, sr, [title, 'Value']); sr++;
    for (const [l, ref, fmt] of rows) { text(s01, `A${sr}`, l); put(s01, `B${sr}`, f(ref), fmt); sr++; }
    sr++;
  };
  block('Uses', [['Land, closing and acquisition fee', 'in_land+calc_closing+calc_acqfee', ACCT], ['Permits, capacity and taps', 'in_city_fees', ACCT],
    ['Hard cost and contingency', 'calc_hard+calc_cont', ACCT], ['Soft costs and developer fee', 'calc_soft+calc_devfee', ACCT],
    ['Financing, carry and interest to stabilization', 'calc_loan_fee+ret_carry+ret_int_stab', ACCT], ['Total development cost', 'ret_total', ACCT]]);
  block('Sources', [['Construction loan commitment', 'calc_commit', ACCT], ['Equity contributed', 'ret_equity', ACCT], ['Peak equity', 'ret_peak', ACCT], ['Loan to cost', 'in_loan_ltc', PCT]]);
  band(s01, sr, ['Returns · live', 'Bear', 'Base', 'Bull']); sr++;
  const bbb: Array<[string, string, string]> = [['Exit cap', 'cap', PCT], ['Profit', 'profit', ACCT], ['Levered IRR, before promote', 'irr', PCT], ['Equity multiple', 'mult', MULT]];
  for (const [l, k, fmt] of bbb) {
    text(s01, `A${sr}`, l);
    (['bear', 'base', 'bull'] as const).forEach((c, j) => put(s01, `${colName(2 + j)}${sr}`, f(k === 'cap' ? (c === 'bear' ? 'calc_cap_bear' : c === 'bull' ? 'calc_cap_bull' : 'in_exit_cap') : `ret_${k}_${c}`), fmt));
    sr++;
  }
  sr++;
  block('Value and pricing', [['Stabilized NOI (untrended)', 'calc_stab_noi', ACCT], ['Yield on cost', 'ret_yoc', PCT], ['Value to cost', 'ret_vtc', MULT], ['Gross sale value', 'ret_gross', ACCT],
    ['Land in this case', 'in_land', ACCT], ['Residual land value at the target', 'ret_residual_land', ACCT], ['Headroom (residual less land)', 'ret_residual_land-in_land', ACCT], ['Takeout loan at the lender tests', 'calc_takeout', ACCT]]);
  block('GP / LP split', [['LP equity', 'ret_lp_in', ACCT], ['LP distributions', 'ret_lp_out', ACCT], ['LP IRR, after promote', 'ret_lp_irr', PCT], ['LP equity multiple', 'ret_lp_mult', MULT],
    ['GP co-invest share of equity', 'in_gp_coinvest_pct', PCT], ['GP promote', 'ret_promote', ACCT], ['Asset-management fees', 'ret_am', ACCT]]);
  block('Where the property is', [['Homes', 'calc_units', NUM], ['Gross building area (GSF)', 'in_gsf', NUM], ['Average rent', 'calc_avg_rent', ACCT],
    ['Cost per home', 'ret_total/calc_units', ACCT], ['Cost per GSF', 'ret_total/in_gsf', ACCT], ['First homes · month', 'calc_D', NUM], ['Stabilized · month', 'calc_S', NUM], ['Sale · month', 'calc_X', NUM]]);
  band(s01, sr, ['Annual cash flow (03, hold months)', ...Array.from({ length: ANNUAL_YEARS }, (_, y) => (y ? `Year ${y}` : 'At close')), 'Total']); sr++;
  const panel: Array<[string, number[], number]> = [['Development uses', [R.spend, R.loanFee, R.carry], -1], ['Loan draws', [R.draw], 1], ['Interest', [R.interest], -1], ['Net operating income', [R.noi], 1],
    ['Asset-management fee', [R.am], -1], ['Net sale', [R.gross], 1], ['Selling costs and payoff', [R.selling, R.payoff], -1], ['Equity cash flow', [R.cf], 1]];
  for (const [l, rows, sign] of panel) {
    text(s01, `A${sr}`, l, { bold: l === 'Equity cash flow' });
    for (let y = 0; y <= ANNUAL_YEARS; y++) {
      const col = y < ANNUAL_YEARS ? AC(y) : 'C';
      put(s01, `${colName(2 + y)}${sr}`, f(`${sign < 0 ? '-' : ''}(${rows.map(rw => `'03 Proforma'!${col}${rw}`).join('+')})`));
    }
    sr++;
  }
  sr++;
  band(s01, sr, ['Cases · app values at export', ...Object.keys(i.cases)]); sr++;
  const caseRes = Object.entries(i.cases).map(([, vals]) => runModel(basis.program, vals));
  const caseVals = Object.values(i.cases);
  const caseRows: Array<[string, (x: ReturnType<typeof runModel>, vals: ModelValues) => number, string]> = [
    ['Exit cap', (_x, vals) => vals.exit_cap, PCT], ['Total development cost', x => x.budget.total, ACCT], ['Stabilized NOI', x => x.stabilized.noi, ACCT], ['Sale value', x => x.exit.gross, ACCT],
    ['Profit', x => x.returns.profit, ACCT], ['Levered IRR', x => x.returns.irr, PCT], ['LP IRR', x => x.waterfall.lp.irr, PCT],
  ];
  caseRows.forEach(([l, g, fmt], k) => {
    text(s01, `A${sr + k}`, l);
    caseRes.forEach((cr2, j) => { const val = g(cr2, caseVals[j]!); put(s01, `${colName(2 + j)}${sr + k}`, Number.isFinite(val) ? val : 0, fmt, 'input'); });
  });
  sr += caseRows.length + 1;
  text(s01, `A${sr}`, 'Bear and bull move only the exit cap (registry spreads); the app cases above carry any other edits made per case.', { note: true });
  text(s01, `A${sr + 1}`, 'Tabs 08, 10, 15 and 16 (rent roll and T12) apply to acquisitions and are left out of a development workbook.', { note: true });
  text(s01, `A${sr + 2}`, 'Blue = typed input (07 Assumptions), black = formula, green = link to another tab, yellow = levers.', { note: true });

  text(s01, `A${sr + 4}`, 'Acquisition basis at export'); text(s01, `B${sr + 4}`, i.landBasis ?? 'Underwritten purchase price');
  text(s01, `A${sr + 5}`, 'Seller asking price'); put(s01, `B${sr + 5}`, i.askingPrice ?? 'Unknown', ACCT, 'input');
  text(s01, `A${sr + 6}`, 'Supported land price at export'); put(s01, `B${sr + 6}`, res.supported ? res.land : 'No supported bid', ACCT, 'input');
  return wb;
}

export async function downloadWorkbook(wb: ExcelJS.Workbook, fileName: string): Promise<void> {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
