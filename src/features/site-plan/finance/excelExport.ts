import { createWorkbookIrr } from './workbookIrr';
/**
 * The Financials tab as a workbook in the owner's reference pro forma format (2026-12-04; inventory in
 * docs/progress/2026-12-04-excel-format-inventory.md): the same 19 tabs in the same order, the same section letters,
 * header bands, labels, number formats, fonts, column widths and freeze panes, and direct cell links between tabs
 * (no defined names). The figures are the app's: every input is typed once (07 Assumptions, the unit mix and rents on
 * 08, operating costs on 07A) and every other figure is a live formula, laid out by month on 03 Proforma exactly as
 * `devModel.ts` computes it. 12 Checks compares the workbook's results with the app's figures.
 *
 * The reference is an acquisition; the app models a ground-up development. Lines the app has no data for (rent roll,
 * trailing statements, cash actuals, receivership items) keep their row and label, with the value left blank and a
 * grey note. Three tab names that carried the reference deal's own periods are generic here: 10 T12 Normalization,
 * 13 Month 1 Cash Actuals, 13B Month 2 Cash Actuals.
 *
 * Style: Aptos Narrow 10; black title bar with white bold 11; grey 9 notes; grey bands with thin top and bottom rules;
 * accounting format without $ and with negatives in parentheses; blue = typed input, black = formula, green = link to
 * another tab (01 Deal Summary shows its links black, as the reference does).
 */
import type ExcelJS from 'exceljs';
import { checkedLimit, rentalLimit, validateLimit } from './inputLimits';
import type { FinancialsResult } from '../api/planFinancials';
import { CASES, rentalInputIssue, type CaseName, type FinanceBasis, type InputSpec } from './inputs';
import { sitePricedSeparately, verticalLines } from './costLedger';
import type { selectedRentalScenario } from './publishScenario';
import { programAreaIssue, runModel, residualLand, UNIT_TYPES, UNIT_LABEL, type ModelKey, type ModelValues } from './devModel';

/* ------------------------------------------------------------------------------------------------------------------
 * Shared helpers. The for-sale workbook (forSaleExcel.ts) builds on these; they are kept as they were.
 * ---------------------------------------------------------------------------------------------------------------- */
export const FONT = 'Aptos Narrow';
const BLUE = 'FF0000FF', GREEN = 'FF008000', GREY = 'FF808080', BAND = 'FFD9D9D9', LEVER = 'FFFFF2CC';
export const ACCT = '_($* #,##0_);_($* (#,##0);_($* "-"??_);_(@_)';
export const NUM = '#,##0;(#,##0);"-"';
export const PCT = '0.00%';
export const MULT = '0.00"x"';

export function colName(i: number): string { let s = ''; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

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

export function validateLoanShare(cell: ExcelJS.Cell) {
  cell.dataValidation = {
    type: 'decimal', operator: 'between', formulae: [0, 1], allowBlank: false,
    showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Invalid loan percentage',
    error: 'Enter a percentage from 0% to 100%.',
  };
}

export function validateCost(cell: ExcelJS.Cell) {
  cell.dataValidation = {
    type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], allowBlank: false,
    showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Invalid cost',
    error: 'Enter a cost of $0 or more.',
  };
}

// Pasting into a worksheet can bypass Excel's data validation. Propagate an error through debt and returns.
export const checkedCost = (ref: string) => `IF(AND(ISNUMBER(${ref}),${ref}>=0),${ref},NA())`;
export const checkedLoanShare = (ref: string) => `IF(AND(ISNUMBER(${ref}),${ref}>=0,${ref}<=1),${ref},NA())`;

/* ------------------------------------------------------------------------------------------------------------------
 * The reference format
 * ---------------------------------------------------------------------------------------------------------------- */
/** accounting without a currency sign: negatives in parentheses, a dash for zero */
export const ACC = '_(* #,##0_);_(* (#,##0);_(* -??_);_(@_)';
export const ACC2 = '_(* #,##0.00_);_(* (#,##0.00);_(* -??_);_(@_)';
export const P1 = '0.0%';
export const P2 = '0.00%';
export const X2 = '0.00x';
const N0 = '0', N1 = '#,##0.0', N3 = '0.000', MY = 'mmm-yy';
const WHITE = 'FFFFFFFF', BLACK = 'FF000000';

/** the tabs, in the reference's order (14 sits last) */
export const SHEETS = {
  s01: '01 Deal Summary', s02: '02 Audit Findings', s03: '03 Proforma', s04: '04 Returns', s05: '05 Capex & Basis', s06: '06 Tax Sensitivity',
  s07: '07 Assumptions', s07a: '07A Opex Build', s08: '08 Rent Roll Audit', s08b: '08B Resident Schedule', s09: '09 Rent Comps',
  s10: '10 T12 Normalization', s11: '11 Pricing', s12: '12 Checks', s13: '13 Month 1 Cash Actuals', s13b: '13B Month 2 Cash Actuals',
  s15: '15 Cash Ledger', s16: '16 Historical Performance', s14: '14 Market & Sale Comps',
} as const;
export const SHEET_ORDER: string[] = Object.values(SHEETS);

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
  budgetSplitAtExport?: ReturnType<typeof selectedRentalScenario>['budgetSplitAtExport'];
  budgetDetail?: { source: string; hard: Array<{ group: string; line: string; amount: number; source: string; pinned?: boolean }>; soft: Array<{ line: string; amount: number; source: string; pinned?: boolean }> } | undefined;
}

type Val = number | string | { formula: string } | null | undefined;
interface St {
  fmt?: string | undefined;
  /** in = typed input (blue), fx = formula (black), ln = link to another tab (green); default: numbers blue, pure links green */
  k?: 'in' | 'fx' | 'ln' | undefined;
  b?: boolean | undefined; i?: boolean | undefined; sz?: number | undefined; grey?: boolean | undefined; white?: boolean | undefined;
  ind?: number | undefined; al?: 'left' | 'center' | 'right' | undefined; va?: 'top' | 'middle' | 'bottom' | undefined; wrap?: boolean | undefined;
  top?: boolean | undefined; dbl?: boolean | undefined; rule?: boolean | undefined; fill?: string | undefined;
}
const CROSS_LINK = /^'([^']+)'!\$?[A-Z]+\$?\d+$/;
const crossLink = (ws: WS, formula: string) => { const m = CROSS_LINK.exec(formula); return !!m && m[1] !== ws.name; };
const thin = { style: 'thin' as const }, dbl = { style: 'double' as const };

function cell(ws: WS, ref: string, v: Val, st: St = {}) {
  const c = ws.getCell(ref);
  if (v !== undefined) c.value = v === null ? null : typeof v === 'object' ? { formula: v.formula } : v;
  const isF = !!v && typeof v === 'object';
  let color: string | undefined;
  if (st.white) color = WHITE;
  else if (st.grey) color = GREY;
  else if (st.k === 'in' || (st.k === undefined && typeof v === 'number')) color = BLUE;
  else if (st.k === 'ln' || (st.k === undefined && isF && crossLink(ws, (v as { formula: string }).formula) && ws.name !== SHEETS.s01)) color = GREEN;
  c.font = { name: FONT, size: st.sz ?? (st.grey && !st.b ? 9 : 10), bold: !!st.b, italic: !!st.i, ...(color ? { color: { argb: color } } : {}) };
  if (st.fmt) c.numFmt = st.fmt;
  if (st.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.fill } };
  if (st.top || st.dbl || st.rule) c.border = { ...(st.top || st.dbl ? { top: thin } : {}), ...(st.dbl ? { bottom: dbl } : st.rule ? { bottom: thin } : {}) };
  if (st.ind || st.al || st.va || st.wrap) c.alignment = { ...(st.al ? { horizontal: st.al } : st.ind ? { horizontal: 'left' as const } : {}), ...(st.ind ? { indent: st.ind } : {}), ...(st.va ? { vertical: st.va } : {}), ...(st.wrap ? { wrapText: true } : {}) };
}
const fx = (formula: string) => ({ formula });
const abs = (col: string | number, row: number) => `$${typeof col === 'number' ? colName(col) : col}$${row}`;
const at = (sh: string, a: string) => `'${sh}'!${a}`;

function mk(wb: ExcelJS.Workbook, name: string, widths: number[], zoom = 115, freeze?: [number, number]): WS {
  const view = freeze
    ? { state: 'frozen' as const, xSplit: freeze[0], ySplit: freeze[1], topLeftCell: `${colName(freeze[0] + 1)}${freeze[1] + 1}`, zoomScale: zoom, zoomScaleNormal: zoom, showGridLines: true }
    : { state: 'normal' as const, zoomScale: zoom, zoomScaleNormal: zoom, showGridLines: true };
  const ws = wb.addWorksheet(name, { views: [view] });
  ws.properties.defaultRowHeight = 15;
  // exceljs drops a width of exactly 9 as its default; 9.01 keeps the reference's narrow columns
  widths.forEach((w, i) => { if (w > 0) ws.getColumn(i + 1).width = w === 9 ? 9.01 : w; });
  return ws;
}
/** the black title bar across B..last */
function title(ws: WS, row: number, t: string, last: number) {
  for (let c = 2; c <= last; c++) cell(ws, `${colName(c)}${row}`, c === 2 ? t : undefined, { b: true, white: true, sz: 11, fill: BLACK });
}
function note(ws: WS, ref: string, t: string, st: St = {}) { cell(ws, ref, t, { grey: true, ...st }); }
/** a grey header band over B..last (or from..last): labels by column number, figures centred */
function bandRow(ws: WS, row: number, labels: Record<number, string>, last: number, from = 2, st: St = {}) {
  for (let c = from; c <= last; c++) {
    const l = labels[c];
    cell(ws, `${colName(c)}${row}`, l ?? undefined, { fill: BAND, top: true, rule: true, al: c === from ? 'left' : 'center', ...st });
  }
}
/** "A.  NAME" with a thin rule under it */
function secRule(ws: WS, row: number, t: string) { cell(ws, `B${row}`, t, { b: true, rule: true }); }
/** "A.  NAME" on the grey band, with column heads */
function secBand(ws: WS, row: number, t: string, heads: Record<number, string>, last: number) {
  bandRow(ws, row, { 2: t, ...heads }, last);
  ws.getCell(`B${row}`).font = { name: FONT, size: 10, bold: true };
}
function lbl(ws: WS, row: number, t: string, st: St = {}) { cell(ws, `B${row}`, t, { ind: st.b || st.top || st.dbl ? st.ind : st.ind ?? 1, ...st }); }

/* ------------------------------------------------------------------------------------------------------------------
 * 03 Proforma rows (fixed, as the reference numbers them where the line has the same meaning)
 * ---------------------------------------------------------------------------------------------------------------- */
const R = {
  month: 6, year: 7, hold: 8,
  secA: 9, prog: 10, occ: 11, occUnits: 12, evict: 13, paying: 14, occLag: 15,
  secB: 16, gpr: 17, vac: 18, ltl: 19, bad: 20, conc: 21, nri: 22, oth1: 23, oth2: 24, oth3: 25, oth4: 26, othBad: 27, storage: 28, egi: 29,
  secC: 31, payroll: 32, ga: 33, mkt: 34, util: 35, rm: 36, contract: 37, security: 38, ins: 39, reserves: 40, tax: 41, mgmt: 42, opex: 43, noi: 44, margin: 45,
  secD: 47, drawShare: 48, hard: 49, interiors: 50, exterior: 51, haz: 52, demo: 53, carry: 54, evictProg: 55, cont: 56, soft: 57, devfee: 58, check: 59, capTotal: 60,
  cumFund: 61, balance: 62, interest: 63, am: 64, cfads: 65, reserve: 66, draw: 67, dscr: 68,
  secE: 70, gross: 71, selling: 72, payoff: 73, unusedRes: 74, cf: 75, cfPre: 76,
  secF: 78, wfCf: 79, contrib: 80, distr: 81, tier1: 82, tier1Bal: 83, tier2: 84, hurdleBal: 85, tier3: 86, tierCheck: 87, pool: 88, lpOut: 89, gpCoOut: 90, promote: 91, lpNet: 92, gpCoNet: 93,
  secG: 95, feeAcq: 96, feeDev: 97, feeAm: 98, feeTotal: 99,
  secH: 101, retHdr: 102, retTotal: 103, retLp: 104, retGp: 105, retPromote: 106, retFees: 107, retGpProfit: 108, retGpTotal: 109, retPromotePct: 110,
  secI: 113, uOcc: 114, uPaying: 115, uVacant: 116, uTotal: 138,
  secJ: 156, prefAcc: 157, pref1: 158, hurdle1: 159, cap1: 160, prefPaid: 161, capPaid: 162, after1: 163, capEnd: 164, prefEnd: 165, hurdleEnd: 166,
  lpIn: 167, gpIn: 168, cum: 169, cfBear: 170, cfBull: 171,
} as const;

/* 04 Returns cells (fixed) */
const C4 = { land: 7, acq: 8, liens: 9, closing: 10, capex: 11, carryInt: 12, uses: 13, loan: 14, finFee: 15, equity: 16, perUnit: 17, closingUses: 18, fwdNoi: 27, bear: 30, base: 31, bull: 32 } as const;

/* 08 Rent Roll Audit unit-mix rows (fixed) */
const R8 = { first: 8, total: 12 } as const;

/* 07A Opex Build rows (fixed) */
const R7A = {
  units: 6, occ: 7, occUnits: 8, vacant: 9, gsf: 15, rsf: 16, stalls: 20,
  payroll: 24, payrollT: 25, ga: 28, gaT: 29, mkt: 32, mktT: 33, util: 36, utilT: 37, rm: 40, rmT: 41, contract: 44, contractT: 45, security: 48, securityT: 49,
  ins: 52, insT: 53, reserves: 56, reservesT: 57,
  sum: 59, sPayroll: 60, sGa: 61, sMkt: 62, sUtil: 63, sRm: 64, sContract: 65, sSecurity: 66, sIns: 67, sReserves: 68, sControllable: 69, sMgmt: 70, sTax: 71, sTotal: 72,
} as const;

/* 11 Pricing rows (fixed) */
const R11 = { noi: 7, cap: 8, value: 9, valueUnit: 10, target: 11, maxBasis: 12, fixed: 13, perDollar: 14, price: 15, priceUnit: 16, priceSf: 17, taxPerDollar: 18, land: 19, headroom: 20,
  gpr: 39, vac: 40, ltl: 41, bad: 42, oth: 43, egi: 44, payroll: 47, ga: 48, mkt: 49, util: 50, rm: 51, contract: 52, security: 53, ins: 54, reserves: 55, tax: 56, mgmt: 57, opex: 58, ratio: 59, noiS: 61 } as const;

export async function buildWorkbook(i: WorkbookInput): Promise<ExcelJS.Workbook> {
  const areaIssue = programAreaIssue(i.basis.program);
  if (areaIssue) throw new Error(areaIssue);
  const issue = rentalInputIssue(i.cases);
  if (issue) throw new RangeError(issue);
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook();
  wb.creator = 'Parcel Intelligence';
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  const { basis } = i;
  const v = i.cases[i.current];
  const r = runModel(basis.program, v);
  const runs = CASES.map(c => ({ c, v: i.cases[c], r: runModel(basis.program, i.cases[c]) }));
  const res = residualLand(basis.program, v);
  const maxX = Math.max(...runs.map(x => x.r.timeline.exit));
  /** hold years shown as annual columns, and the months on the grid (12 more for the forward NOI at sale) */
  const N = Math.max(1, Math.ceil(maxX / 12));
  const MG = 12 * N + 12;
  const units = r.program.totalUnits;

  const ws: Record<keyof typeof SHEETS, WS> = {
    s01: mk(wb, SHEETS.s01, [2.5, 38, 15, 14, 11, 11, 3, 36, 14, 14, ...Array<number>(N).fill(14), 15]),
    s02: mk(wb, SHEETS.s02, [2.5, 5, 42, 15, 15, 86]),
    s03: mk(wb, SHEETS.s03, [2.5, 52, 13, 12, 12, 12, 13, ...Array<number>(N).fill(13), 13, 2, ...Array<number>(MG + 1).fill(11)], 100, [2, 7]),
    s04: mk(wb, SHEETS.s04, [2.5, 44, 14, 14, 14, 14, 14, 14, ...Array<number>(Math.max(0, N - 5)).fill(14), 52]),
    s05: mk(wb, SHEETS.s05, [2.5, 64, 9, 9, 13, 9, 9, 9, 16, 11, 72], 115, [2, 6]),
    s06: mk(wb, SHEETS.s06, [2.5, 46, 16, 16, 16, 10, 56]),
    s07: mk(wb, SHEETS.s07, [2.5, 70, 14, 14, 14, 2, 90], 115, [2, 4]),
    s07a: mk(wb, SHEETS.s07a, [2.5, 54, 11.5, 11.5, 12, 9, 12, 9, 26, 11, 10, 12.5, 9, 8, 14, 95], 115, [2, 4]),
    s08: mk(wb, SHEETS.s08, [2.5, 42, 13, 13, 13, 13, 13, 13, 13, 46]),
    s08b: mk(wb, SHEETS.s08b, [2.5, 11, 10, 10, 7, 11, 9, 9, 9, 11, 11, 11, 11, 10, 10, 10, 10, 9, 9, 24], 115, [2, 37]),
    s09: mk(wb, SHEETS.s09, [2.5, 26, 22, 8, 11, 8, 8, 9, 10, 8, 8, 8, 8, 10, 10, 7, 7, 7, 7, 8, 54]),
    s10: mk(wb, SHEETS.s10, [2.5, 40, 13, 13, 13, 13, 13, 13, 60, 0, 12, 12, 12, 12, 12, 12]),
    s11: mk(wb, SHEETS.s11, [2.5, 46, 16, 16, 16, 10, 52, 0, 13, 13, 13, 13]),
    s12: mk(wb, SHEETS.s12, [2.5, 6, 64, 15, 15, 13, 9, 70], 115, [2, 7]),
    s13: mk(wb, SHEETS.s13, [2.5, 46, 13, 13, 13, 3, 13, 13, 13, 58]),
    s13b: mk(wb, SHEETS.s13b, [2.5, 46, 13, 13, 13, 3, 13, 13, 13, 58], 115, [2, 7]),
    s15: mk(wb, SHEETS.s15, [2.5, 12, 34, 12, 12, 12, 13, 13, 2, 12, 12, 12, 13, 13, 2, 70], 115, [3, 5]),
    s16: mk(wb, SHEETS.s16, [2.5, 46, 14, 14, 14, 13, 13, 13, 70], 100),
    s14: mk(wb, SHEETS.s14, [2.5, 44, 12, 10, 11, 12, 11, 11, 11, 11, 58]),
  };
  const workbookIrr = createWorkbookIrr(wb);

  /* ---------------------------------------------------------------- 03 Proforma columns */
  const G = 7;                                  // T0
  const YC = (y: number) => colName(G + y);     // Y1..YN (y = 0 is T0)
  const TOT = colName(G + N + 1);               // hold total
  const M0 = G + N + 3;                         // month 0 (closing); a 2-wide spacer before it
  const MC = (m: number) => colName(M0 + m);
  const LASTM = MC(MG);
  const p3 = (a: string) => at(SHEETS.s03, a);
  const MR = (row: number) => `$${MC(0)}$${row}:$${LASTM}$${row}`;
  const MRp = (row: number) => p3(MR(row));
  const ANN = (row: number, y: number) => p3(`${YC(y)}$${row}`);          // an annual cell on 03, column-relative
  const ANNabs = (row: number, y: number) => p3(abs(YC(y), row));
  const TOTabs = (row: number) => p3(abs(TOT, row));

  /* ---------------------------------------------------------------- 07 Assumptions: layout first (addresses), written last */
  const A: Record<string, string> = {};          // key -> '07 Assumptions'!$C$n
  const IN = (k: string) => {
    const a = A[k];
    if (!a) throw new Error(`07 Assumptions has no ${k}`);
    const limit = rentalLimit(k);
    if (limit) return checkedLimit(a, limit);
    return k === 'loan_ltc' ? checkedLoanShare(a) : k === 'land' ? checkedCost(a) : a;
  };
  const spec = (k: ModelKey): InputSpec => basis.inputs[k];
  const srcText = (s: InputSpec['source']) => [s.text, s.ref, s.asOf ? `as of ${s.asOf}` : '', s.caveat ? `CAVEAT: ${s.caveat}` : '', s.proxy ? 'chosen figure, not measured' : ''].filter(Boolean).join('  ·  ');
  const kindText = (s: InputSpec['source'], key?: ModelKey) => `${s.kind}${s.proxy ? ' · chosen' : ''}${key && v[key] !== basis.inputs[key]?.value ? ' · edited' : ''}`;
  const unitText: Record<string, string> = { ratio: '×', usd: '$', usd_month: '$ / month', usd_unit_yr: '$ / unit / yr', pct: '%', psf: '$ / GSF', months: 'months', years: 'years', units_month: 'units / month', multiple: '×', per100: '$ per $100' };
  const fmtOf = (u: string) => (u === 'pct' ? P2 : u === 'multiple' || u === 'ratio' ? X2 : u === 'months' || u === 'years' || u === 'units_month' ? '0.0' : u === 'per100' ? '0.0000' : u === 'psf' ? ACC2 : ACC);
  const wbSpec = (k: string) => (basis.workbook ?? []).find(w => w.key === k);

  type E7 =
    | { t: 'sec'; text: string }
    | { t: 'gap' }
    | { t: 'row'; key?: string | undefined; label: string; v: () => Val; fmt?: string | undefined; k?: 'in' | 'fx' | 'ln' | undefined; unit?: string | undefined; src?: string | undefined; note?: string | undefined; b?: boolean | undefined; ind?: number | undefined };
  const L7: E7[] = [];
  const sec7 = (text: string) => { L7.push({ t: 'gap' }, { t: 'sec', text }); };
  const inRow = (key: ModelKey, label: string, ind = 1) => {
    const s = spec(key);
    L7.push({ t: 'row', key, label, v: () => v[key], fmt: fmtOf(s.unit), k: 'in', unit: unitText[s.unit] ?? '', src: kindText(s.source, key), note: srcText(s.source), ind });
  };
  const wbRow = (key: string, label: string) => {
    const w = wbSpec(key);
    L7.push({ t: 'row', key, label, v: () => w?.value ?? null, fmt: fmtOf(w?.unit ?? 'pct'), k: 'in', unit: unitText[w?.unit ?? 'pct'] ?? '', src: w ? `${w.source.kind}${w.source.proxy ? ' · chosen' : ''} · workbook only` : '', note: w ? srcText(w.source as InputSpec['source']) : 'Not in the app' });
  };
  const fxRow = (key: string | undefined, label: string, formula: () => string, fmt: string, o: { note?: string | undefined; b?: boolean | undefined; k?: 'fx' | 'ln' | undefined; unit?: string | undefined; ind?: number | undefined } = {}) => {
    L7.push({ t: 'row', key, label, v: () => fx(formula()), fmt, k: o.k ?? 'fx', unit: o.unit ?? '', note: o.note, b: o.b, ind: o.ind });
  };
  const naRow = (label: string, note: string, ind = 1) => { L7.push({ t: 'row', label, v: () => undefined, note, ind }); };
  const NEW = 'Not applicable: ground-up development, no residents or rent roll at closing';
  const p05 = (a: string) => at(SHEETS.s05, a);
  const B5: Record<string, string> = {};        // 05 Capex & Basis cells, filled when 05 is written
  const IN5 = (k: string) => { const a = B5[k]; if (!a) throw new Error(`05 has no ${k}`); return a; };
  const p08 = (a: string) => at(SHEETS.s08, a), p07a = (a: string) => at(SHEETS.s07a, a), p04 = (a: string) => at(SHEETS.s04, a), p11 = (a: string) => at(SHEETS.s11, a);
  const parcel = basis.sources.parcel ?? null;

  // A. DEAL
  L7.push({ t: 'sec', text: 'A.  DEAL' });
  inRow('land', 'Purchase price — land (the case\'s land price)');
  inRow('acq_fee_pct', 'Acquisition fee, % of price');
  inRow('closing_pct', 'Closing costs and diligence, % of price');
  naRow('Construction budget — hard cost per GSF, contingency, soft cost and development fee rates, permits', 'Typed on 05 Capex & Basis (blue), where the reference types its capital budget');
  naRow('Price is all-in of the tax liens and back taxes  (1 = seller clears them from proceeds, 0 = buyer pays)', 'Not in the app: a land purchase carries no recorded liens in its sources');
  L7.push({ t: 'row', key: 'closing_date', label: 'Closing date (month 1 of the projection)', v: () => null, fmt: MY, k: 'in', unit: 'date', note: 'Not in the app. Type a date to label the 03 Proforma months; left blank they read M0, M1, M2 …' });
  inRow('exit_cap', 'Exit cap — Base (the selected case)');
  fxRow('cap_bear', 'Exit cap — Bear (fixed land)', () => `${IN('exit_cap')}+${IN('bear_spread')}`, P2, { note: 'Base plus the bear spread (section K)', unit: '%' });
  fxRow('cap_bull', 'Exit cap — Bull (fixed land)', () => `${IN('exit_cap')}+${IN('bull_spread')}`, P2, { note: 'Base plus the bull spread (section K)', unit: '%' });
  inRow('sale_cost_pct', 'Sale costs, % of gross price');
  inRow('target_value_to_cost', 'Target value-to-cost multiple');
  naRow('Real estate tax case', 'One basis in the app: the assessor\'s appraisal as a share of direct cost (section H)');
  inRow('hold_years', 'Hold after construction, years');
  // B. DEBT
  sec7('B.  DEBT');
  inRow('loan_ltc', 'Loan, % of direct cost');
  inRow('sofr', 'SOFR — overnight fixing');
  inRow('loan_spread', 'Spread over SOFR');
  fxRow('rate', 'All-in interest rate', () => `${IN('sofr')}+${IN('loan_spread')}`, P2, { note: 'Rate = SOFR + spread, interest only on the average drawn balance', unit: '%' });
  inRow('loan_fee_pct', 'Financing fee, % of loan');
  naRow('Interest and operating reserve — deliberate cushion over the calculated requirement', 'No reserve in the app: interest and lease-up shortfalls are paid by equity as they occur');
  wbRow('perm_rate', 'Permanent loan rate (takeout test)');
  wbRow('perm_amort_years', 'Permanent loan amortization, years');
  wbRow('min_dscr', 'Lender test — minimum DSCR');
  wbRow('min_debt_yield', 'Lender test — minimum debt yield');
  fxRow('perm_constant', 'Permanent loan constant, annual', () => `PMT(${IN('perm_rate')}/12,${IN('perm_amort_years')}*12,-1)*12`, P2, { unit: '%' });
  // C. LEASE-UP
  sec7('C.  LEASE-UP');
  inRow('construction_months', 'Months after closing before occupancy begins to rise — construction period');
  fxRow('leaseup', 'Months of active lease-up after construction (units ÷ absorption, rounded up)', () => `MAX(1,ROUNDUP(${IN('units')}/MAX(0.1,${IN('absorption_units_per_month')}),0))`, N0, { unit: 'months' });
  inRow('absorption_units_per_month', 'Absorption — net new leases per month (model minimum 0.1)');
  fxRow('cw', 'Construction months, whole', () => `MAX(1,ROUND(${IN('construction_months')},0))`, N0, { unit: 'months', ind: 2 });
  fxRow('first', 'First month with homes', () => `${IN('cw')}+1`, N0, { unit: 'month', ind: 2 });
  fxRow('stab', 'Stabilization month', () => `${IN('cw')}+${IN('leaseup')}`, N0, { unit: 'month', ind: 2 });
  fxRow('sale', 'Sale month', () => `${IN('cw')}+MAX(1,ROUND(${IN('hold_years')},0))*12`, N0, { unit: 'month', ind: 2, note: 'The sale prices the following 12 months of NOI (04 row 27)' });
  inRow('credit_loss_pct', 'Collection (credit) loss, % of rent from leased homes');
  inRow('vacancy', 'Stabilized physical vacancy');
  inRow('bad_debt_pct', 'Bad debt — stabilized, % of rent from leased homes');
  inRow('concession_months', 'Lease-up concession — months free per new lease');
  naRow('Lease term, months', 'Not in the app: concessions are booked as months of free rent per lease');
  naRow('Share of the move-out-notice cohort that stays', NEW);
  naRow('Staying residents current or within a month', NEW);
  naRow('Staying residents absent from the aging with no balance', NEW);
  naRow('Staying residents delinquent', NEW);
  naRow('Share of delinquent residents kept on a fresh-start lease', NEW);
  naRow('Delinquent residents evicted after closing', NEW);
  naRow('PAYING RESIDENTS AT CLOSING', NEW, 0);
  naRow('Months to complete the evictions after closing', NEW);
  naRow('Bad debt on fresh-start residents — first 12 months', NEW);
  naRow('Bad debt on paying residents through lease-up', 'Not in the app: one bad-debt rate applies from the first lease');
  // D. REVENUE
  sec7('D.  REVENUE');
  naRow('Market rent factor vs. rent roll ask', 'Rents are typed by unit type on 08 Rent Roll Audit (the model\'s market rents; comps on 09)');
  inRow('rent_growth', 'Market rent growth — annual, from the first month with homes');
  naRow('Market rent growth — Year 3 onward', 'One growth rate in the app (row above)');
  inRow('other_income_per_occupied_unit', 'Other income per occupied unit per year');
  naRow('Water/sewer fee billed per occupied unit per year', 'Included in other income (row above); no utility billing schedule in the app', 2);
  naRow('Collection rate on water/sewer fees', 'Not in the app', 2);
  naRow('Trash and pest recovery per occupied unit per year', 'Included in other income', 2);
  naRow('Fees — pet rent, application and admin, late, month-to-month premiums', 'Included in other income', 2);
  naRow('Laundry — route operator share per occupied unit per year', 'Included in other income', 2);
  fxRow('other_growth', 'Other income growth', () => IN('rent_growth'), P2, { note: 'The app grows other income with rents', unit: '%' });
  naRow('Storage units — count, rent and occupancy', 'Not in the app');
  // E. OPERATING EXPENSES
  sec7('E.  OPERATING EXPENSES  ($ per unit per year unless stated)');
  const opexLink = (key: string, label: string, row: number, n: string) => fxRow(key, label, () => `${p07a(abs('L', row))}/${p07a(abs('C', R7A.units))}`, ACC, { k: 'ln', unit: '$ / unit / yr', note: `Built on 07A Opex Build (${n} section): units × $ per unit` });
  opexLink('payroll_per_unit', 'Payroll — admin and maintenance (07A Opex Build)', R7A.payrollT, 'PAYROLL');
  naRow('Payroll at closing, % of stabilized', 'Not in the app: full payroll from the first month with homes', 2);
  opexLink('ga_per_unit', 'General and administrative', R7A.gaT, 'G&A');
  opexLink('marketing_per_unit', 'Marketing and leasing — stabilized', R7A.mktT, 'MARKETING');
  opexLink('utilities_per_unit', 'Utilities — gross owner expense per unit, stabilized', R7A.utilT, 'UTILITIES');
  opexLink('repairs_per_unit', 'Repairs, maintenance, supplies and turns', R7A.rmT, 'R&M');
  opexLink('contract_services_per_unit', 'Contract services', R7A.contractT, 'CONTRACT');
  opexLink('security_per_unit', 'Security', R7A.securityT, 'SECURITY');
  opexLink('insurance_per_unit', 'Insurance', R7A.insT, 'INSURANCE');
  opexLink('replacement_reserve_per_unit', 'Replacement reserves', R7A.reservesT, 'RESERVES');
  inRow('mgmt_fee_pct', 'Management fee, % of EGI — through lease-up');
  fxRow('mgmt_stab', 'Management fee, % of EGI — stabilized', () => IN('mgmt_fee_pct'), P2, { note: 'One rate in the app', unit: '%' });
  inRow('expense_growth', 'Expense growth');
  fxRow('tax_growth', 'Real estate tax growth', () => IN('expense_growth'), P2, { note: 'The app grows taxes with expenses', unit: '%' });
  naRow('As-Is marketing multiplier vs. stabilized', 'Not in the app');
  // F. FEES AND WATERFALL
  sec7('F.  FEES AND WATERFALL');
  inRow('am_fee_pct', 'Asset-management fee, % of effective gross income');
  inRow('gp_coinvest_pct', 'GP co-invest, % of total equity');
  inRow('pref_rate', 'Preferred return, compounded');
  inRow('tier2_lp_share', 'Tier 2 — LP share until the equity IRR reaches the hurdle (model minimum 1%)');
  inRow('tier2_hurdle_irr', 'Tier 2 hurdle (equity IRR)');
  inRow('tier3_lp_share', 'Tier 3 — LP share above the hurdle');
  fxRow('pref_m', 'Preferred return, monthly equivalent', () => `(1+${IN('pref_rate')})^(1/12)-1`, '0.0000%', { unit: '%', ind: 2, note: 'The waterfall runs monthly (03 section J), as the app computes it' });
  fxRow('hurdle_m', 'Tier 2 hurdle, monthly equivalent', () => `(1+${IN('tier2_hurdle_irr')})^(1/12)-1`, '0.0000%', { unit: '%', ind: 2 });
  // G. PROPERTY DATA
  sec7('G.  PROPERTY DATA  (the plan on the sheet)');
  L7.push({ t: 'row', key: 'acres', label: 'Acreage', v: () => basis.program.siteAcres ?? parcel?.gisacre ?? null, fmt: '0.00', k: 'in', unit: 'acres', note: basis.program.siteAcres ? 'The site: the parcel as mapped' : parcel?.gisacre ? 'Parcel record (GIS acres)' : 'Not in the app' });
  naRow('Buildings', 'Not in the app');
  L7.push({ t: 'row', key: 'stories', label: 'Stories', v: () => basis.program.stories ?? null, fmt: N0, k: 'in', unit: 'stories', note: basis.program.stories ? 'The plan' : 'Not in the app' });
  naRow('Year built', 'New construction');
  fxRow('units_plan', 'Units per the plan', () => p08(abs('C', R8.total)), ACC, { k: 'ln', unit: 'units', note: 'Unit mix on 08 Rent Roll Audit' });
  naRow('  less units demolished', 'Not applicable');
  fxRow('units', 'APARTMENT UNITS — underwritten', () => IN('units_plan'), ACC, { b: true, unit: 'units', note: basis.programNote });
  fxRow('rsf_plan', 'Rentable SF per the plan', () => `SUMPRODUCT(${p08(`$C$${R8.first}:$C$${R8.total - 1}`)},${p08(`$E$${R8.first}:$E$${R8.total - 1}`)})`, ACC, { unit: 'SF', note: 'Units × average net SF by type (08)' });
  naRow('  less demolished — rentable SF', 'Not applicable');
  fxRow('rsf', 'RENTABLE SF — underwritten', () => IN('rsf_plan'), ACC, { b: true, unit: 'SF' });
  L7.push({ t: 'row', key: 'gsf', label: 'Gross building area (GSF)', v: () => basis.program.gsf, fmt: ACC, k: 'in', unit: 'GSF', note: 'The plan on the sheet' });
  L7.push({ t: 'row', key: 'stalls', label: 'Parking stalls', v: () => basis.program.stalls ?? null, fmt: ACC, k: 'in', unit: 'stalls', note: basis.program.stalls ? 'The plan, as drawn. A count: a garage is priced only by its Structured parking lines in the budget' : 'Not in the app' });
  fxRow('gpr_mo', 'GROSS POTENTIAL RENT — underwritten, per month', () => `SUMPRODUCT(${p08(`$C$${R8.first}:$C$${R8.total - 1}`)},${p08(`$F$${R8.first}:$F$${R8.total - 1}`)})`, ACC, { b: true, unit: '$ / month', note: 'Units × market rent by type (08)' });
  fxRow('avg_rent', 'Average market rent per unit, per month', () => `IF(${IN('units')}>0,${IN('gpr_mo')}/${IN('units')},0)`, ACC, { unit: '$ / month' });
  naRow('Occupied units at closing', NEW);
  naRow('In-place rent at closing, per month', NEW);
  naRow('  under notice or in eviction — units, rent and balances', NEW);
  naRow('Aged receivable', NEW);
  naRow('Security deposits held', NEW);
  // H. REAL ESTATE TAXES AND LIENS
  sec7('H.  REAL ESTATE TAXES AND LIENS');
  naRow('Current-year tax as billed', 'Not in the app: no tax bill is loaded; the bill is estimated below');
  naRow('Total due — taxes, interest and fees', 'Not in the app');
  naRow('  of which prior-year back taxes', 'Not in the app');
  L7.push({ t: 'row', key: 'parval', label: 'County appraised market value — the parcel today', v: () => parcel?.parval ?? null, fmt: ACC, k: 'in', unit: '$', note: parcel?.parval ? `Parcel record${parcel.landval ? ` (land ${Math.round(parcel.landval).toLocaleString('en-US')})` : ''}` : 'Not in the app' });
  inRow('tax_rate_per_100', 'Tax rate per $100 of assessed value');
  inRow('assessment_ratio', 'Assessment ratio');
  inRow('tax_appraisal_share_of_cost', 'Assessor appraisal of the completed project, share of direct cost');
  fxRow('appraised', 'Assessor appraisal — direct cost × share (05)', () => `${IN5('direct')}*${IN('tax_appraisal_share_of_cost')}`, ACC, { unit: '$' });
  fxRow('tax_annual', 'SELECTED REAL ESTATE TAX BILL — appraisal × ratio × rate, before growth', () => `${IN('appraised')}*${IN('assessment_ratio')}*${IN('tax_rate_per_100')}/100`, ACC, { b: true, unit: '$ / yr', note: 'Applies from the first month with homes (03 row 41), growing with expenses' });
  fxRow('land_tax_mo', 'Land tax during construction, per month — land × ratio × rate', () => `${IN('land')}*${IN('assessment_ratio')}*${IN('tax_rate_per_100')}/100/12`, ACC, { unit: '$ / month', note: 'Carried months 1 to the end of construction (03 row 54)' });
  naRow('Other taxes — continue under every case', 'Not in the app');
  // K. CASES
  sec7('K.  DOWNSIDE CASE SELECTOR  —  the app\'s cases (values at export; the workbook runs the selected case)');
  L7.push({ t: 'row', key: 'case', label: 'Selected case', v: () => i.current, k: 'in', note: 'The case on the Financials tab at export. Its inputs are the values above' });
  wbRow('bear_spread', 'Bear case exit cap spread (base inputs)');
  wbRow('bull_spread', 'Bull case exit cap spread (base inputs)');
  // L. UTILITIES and N. DEMOLITION PLAN
  sec7('L.  UTILITIES — RESIDENT BILLING, LEAK-REPAIR SCHEDULE, UTILITY INFLATION');
  naRow('Resident water/sewer billing, leak repairs and utility-specific inflation', 'Not in the app: utilities are one per-unit line (section E), growing with expenses');
  sec7('N.  DEMOLITION PLAN');
  naRow('Selective demolition and the units it removes', 'Not applicable: ground-up development');

  // the spread rows read the registry under its own keys
  const fixSpread = (key: string, wbKey: string) => {
    const e = L7.find(x => x.t === 'row' && x.key === key) as Extract<E7, { t: 'row' }> | undefined;
    const w = wbSpec(wbKey);
    if (e && w) { e.v = () => w.value; e.src = `${w.source.kind}${w.source.proxy ? ' · chosen' : ''} · workbook only`; e.note = srcText(w.source as InputSpec['source']); e.fmt = P2; e.unit = '%'; }
  };
  fixSpread('bear_spread', 'exit_cap_bear_spread');
  fixSpread('bull_spread', 'exit_cap_bull_spread');

  // assign rows on 07
  let r7 = 5;
  const rowOf7 = new Map<E7, number>();
  for (const e of L7) {
    rowOf7.set(e, r7);
    if (e.t === 'row' && e.key) A[e.key] = at(SHEETS.s07, abs('C', r7));
    r7++;
  }

  const validateArea = (c: ExcelJS.Cell, formula: string) => {
    c.dataValidation = {
      type: 'custom', allowBlank: false, formulae: [formula], showErrorMessage: true, errorStyle: 'stop',
      errorTitle: 'Check the unit mix and area',
      error: 'Use whole home counts and positive areas. Total rentable area must fit within gross building area.',
    };
  };
  /* ---------------------------------------------------------------- 08 Rent Roll Audit (unit mix typed here) */
  {
    const s = ws.s08;
    title(s, 2, 'RENT ROLL AUDIT  —  SELECTED SCENARIO', 10);
    note(s, 'B3', 'Underwritten counts, areas and rents for this scenario. See 07 Assumptions for plan differences. No tenant history is available for a proposed development.', { i: true });
    // Validation formulas reference cells on this sheet. Also check pasted values, which can bypass validation.
    const counts = `$C$${R8.first}:$C$${R8.total - 1}`, sizes = `$E$${R8.first}:$E$${R8.total - 1}`;
    const net = `SUMPRODUCT(${counts},${sizes})`;
    const fits = `AND(${net}>0,${net}<=$C$5)`;
    lbl(s, 5, 'Gross building area (sq ft)');
    cell(s, 'C5', fx(IN('gsf')), { fmt: ACC, k: 'ln' });
    const validRows = UNIT_TYPES.map((_, i) => {
      const n = R8.first + i;
      return `AND(ISNUMBER(C${n}),C${n}>=0,INT(C${n})=C${n},ISNUMBER(E${n}),E${n}>=0,OR(C${n}=0,E${n}>0))`;
    });
    cell(s, 'E5', fx(`IF(AND(ISNUMBER(C5),${fits},${validRows.join(',')}),"OK","CHECK AREA")`), { b: true });
    note(s, 'F5', 'Net area must fit within the gross area on 07 Assumptions.');
    cell(s, 'B6', '1.  UNIT MIX  —  PROJECT', { b: true });
    bandRow(s, 7, { 2: 'Unit type', 3: 'Units', 4: '% mix', 5: 'Avg SF', 6: 'Market rent', 7: '$/SF', 8: 'Occupied', 9: 'In-place rent', 10: 'Note' }, 10);
    s.getCell('J7').alignment = { horizontal: 'left' };
    UNIT_TYPES.forEach((t, k) => {
      const row = R8.first + k;
      lbl(s, row, UNIT_LABEL[t], { ind: 0 });
      cell(s, `C${row}`, basis.program.units[t] ?? 0, { fmt: ACC, k: 'in' });
      cell(s, `D${row}`, fx(`IFERROR(C${row}/C$${R8.total},0)`), { fmt: P1 });
      cell(s, `E${row}`, basis.program.netSf[t] ?? 0, { fmt: ACC, k: 'in' });
      for (const col of ['C', 'E']) validateArea(s.getCell(`${col}${row}`), `AND(${validRows[k]},${fits})`);
      cell(s, `F${row}`, v[`rent_${t}` as ModelKey], { fmt: ACC2, k: 'in' });
      cell(s, `G${row}`, fx(`IFERROR(F${row}/E${row},0)`), { fmt: ACC2 });
      note(s, `J${row}`, srcText(spec(`rent_${t}` as ModelKey).source));
    });
    const t = R8.total, fr = R8.first, lr = R8.total - 1;
    lbl(s, t, 'Total / weighted average', { b: true, top: true });
    cell(s, `C${t}`, fx(`SUM(C${fr}:C${lr})`), { fmt: ACC, b: true, top: true });
    cell(s, `D${t}`, fx(`SUM(D${fr}:D${lr})`), { fmt: P1, b: true, top: true });
    cell(s, `E${t}`, fx(`IFERROR(SUMPRODUCT(C${fr}:C${lr},E${fr}:E${lr})/C${t},0)`), { fmt: ACC, b: true, top: true });
    cell(s, `F${t}`, fx(`IFERROR(SUMPRODUCT(C${fr}:C${lr},F${fr}:F${lr})/C${t},0)`), { fmt: ACC2, b: true, top: true });
    cell(s, `G${t}`, fx(`IFERROR(F${t}/E${t},0)`), { fmt: ACC2, b: true, top: true });
    for (const c of ['H', 'I']) cell(s, `${c}${t}`, null, { top: true });
    note(s, `J${t}`, 'Occupied and in-place rent: none — new construction. Units and SF tie to 07 section G', { b: true });
    let row = 14;
    const block = (head: string, lines: string[], noteText: string) => {
      cell(s, `B${row}`, head, { b: true }); row++;
      bandRow(s, row, { 3: 'PROJECT', 7: 'Source' }, 7); row++;
      lines.forEach((l, k) => { lbl(s, row, l, { ind: l === l.toUpperCase() ? 0 : 1, b: l === l.toUpperCase() }); if (k === 0) note(s, `G${row}`, noteText); row++; });
      row++;
    };
    block('2.  OCCUPANCY', ['Total units', 'Occupied units', 'Physical occupancy — unit basis', 'Physical occupancy — square-foot basis', 'Offering-stated occupancy', 'Units under notice or in eviction', 'Residents absent from the aging owing nothing', 'OCCUPANCY NET OF NOTICES', 'Monthly rent on the notice cohort', 'Balances carried by the notice cohort'], NEW);
    block('3.  DELINQUENCY AND LEASE STATUS', ['Occupied units owing more than 3 months\' rent', 'Occupied units owing more than 6 months\' rent', 'Occupied units owing more than 12 months\' rent', 'Aged receivable — all records', '  over 30 days', '  over 90 days as a share of AR', 'Occupied leases already expired (holdover)', 'Occupied leases with an unexpired term', 'Move-ins in the trailing 12 months', '31-60 day AR bucket'], NEW);
    block('4.  NON-REVENUE AND ZERO-BILLED UNITS', ['Occupied units billing $0 actual rent', 'Occupied units billing under half of market', 'Units held by placeholder resident records', 'Vacant units carrying no market rent', 'Annual market rent not being billed', 'Receivable carried by the zero-rent units', 'TOTAL NON-REVENUE UNITS PER THE ROLL SUMMARY', 'Security deposits held'], NEW);
    block('5.  ROLL-FORWARD — rent rolls and AR agings', ['Occupied units at the earlier roll', 'Occupied units at the latest roll', '  change between the rolls', 'Physical occupancy at the latest roll', 'Base rent billed at the earlier roll, per month', 'Base rent billed at the latest roll, per month', 'Average base rent, paying occupied units', 'Under notice — units', 'In eviction — units'], NEW);
  }

  /* ---------------------------------------------------------------- 05 Capex & Basis */
  {
    const s = ws.s05;
    title(s, 2, 'CAPITAL BUDGET AND TOTAL PROJECT BASIS', 11);
    note(s, 'B3', 'Blue cells are editable building and site costs, markups and permit inputs. Building and soft-cost template shares are illustrative. Separate site takeoff lines are memo detail and are carried through the site budget once. Units, GSF, land and financing come from 07 Assumptions.', { i: true });
    s.mergeCells('C5:E5'); s.mergeCells('F5:H5'); s.mergeCells('I5:J5');
    cell(s, 'C5', 'BUILD-UP', { b: true, al: 'center' }); cell(s, 'F5', 'SHARE', { b: true, al: 'center' }); cell(s, 'I5', 'PROJECT', { b: true, al: 'center' });
    const heads = { 2: 'Item', 3: 'Qty', 4: 'Unit cost', 5: 'Total', 6: '$ / GSF', 7: '% of line', 8: '% of basis', 9: 'Total', 10: '$ / unit', 11: 'Basis / note' };
    for (const [c, t] of Object.entries(heads)) cell(s, `${colName(Number(c))}6`, t, { al: Number(c) === 2 || Number(c) === 11 ? 'left' : 'center' });
    const gsf = IN('gsf'), un = IN('units');
    let row = 7;
    const local = (k: string) => IN5(k).replace(`'${SHEETS.s05}'!`, '');
    const lineRow = (label: string, o: { qty?: Val; unit?: Val; total: string; share?: number | null | undefined; shareFmt?: string; noteText?: string | undefined; ind?: number; key?: string; b?: boolean; top?: boolean; dbl?: boolean; inTotal?: boolean }) => {
      const st: St = { b: o.b, top: o.top, dbl: o.dbl };
      lbl(s, row, label, { ind: o.b ? 0 : o.ind ?? 1, b: o.b, top: o.top, dbl: o.dbl });
      if (o.qty !== undefined) cell(s, `C${row}`, o.qty, { fmt: ACC, ...st }); else if (o.top || o.dbl) cell(s, `C${row}`, null, st);
      if (o.unit !== undefined) cell(s, `D${row}`, o.unit, { fmt: ACC2, ...st }); else if (o.top || o.dbl) cell(s, `D${row}`, null, st);
      if (o.inTotal) cell(s, `E${row}`, Number(o.total), { fmt: ACC, k: 'in', ...st }); else cell(s, `E${row}`, fx(o.total), { fmt: ACC, ...st });
      cell(s, `F${row}`, fx(`IF(${gsf}>0,E${row}/${gsf},0)`), { fmt: ACC2, ...st });
      if (o.share != null) cell(s, `G${row}`, o.share, { fmt: o.shareFmt ?? P1, k: 'in', ...st }); else if (o.top || o.dbl) cell(s, `G${row}`, null, st);
      cell(s, `H${row}`, fx(`IFERROR(E${row}/${'$I$BASIS'},0)`), { fmt: P1, ...st });
      cell(s, `I${row}`, fx(`E${row}`), { fmt: ACC, ...st });
      cell(s, `J${row}`, fx(`IF(${un}>0,I${row}/${un},0)`), { fmt: ACC, ...st });
      if (o.noteText) note(s, `K${row}`, o.noteText);
      if (o.key) B5[o.key] = p05(abs('I', row));
      return row++;
    };
    const naLine = (label: string, noteText: string) => { lbl(s, row, label); note(s, `K${row}`, noteText); row++; };
    const green = (ref: string) => { s.getCell(ref).font = { name: FONT, size: 10, color: { argb: GREEN } }; };
    // A. hard cost: GSF × the typed rate, then the template's line items as shares of it
    cell(s, `B${row}`, 'A.  HARD COSTS — BUILDING AND SITE', { b: true }); row++;
    const hardRow = row;
    lineRow(`${spec('hard_cost_psf').label} (GSF × rate)`, { qty: fx(gsf), unit: v.hard_cost_psf, total: `C${hardRow}*${checkedCost(`D${hardRow}`)}`, key: 'hardA', noteText: srcText(spec('hard_cost_psf').source) });
    // Stop cost and return formulas from using impossible floor areas, even after a paste.
    s.getCell(`C${hardRow}`).value = fx(`IF(${p08('$E$5')}="OK",${gsf},NA())`);
    green(`C${hardRow}`);
    s.getCell(`D${hardRow}`).font = { name: FONT, size: 10, color: { argb: BLUE } };
    A.hard_cost_psf = p05(abs('D', hardRow));
    const bd = i.budgetDetail;
    const split = i.budgetSplitAtExport;
    const { hardLine: building, garage, garageLines, buildingRate } = basis.costLedger;
    const pricedDecks = !!building?.qty && building.qty > 0 && buildingRate != null && garage > 0;
    // Dollar edits pin only the edited trades. All other trades continue to share the remaining dollars.
    const allocation = (items: Array<{ amount: number; source: string; pinned?: boolean }>, total: string) => {
      const fixed = items.reduce((v, l) => v + (l.pinned ? l.amount : 0), 0);
      const sum = items.reduce((v, l) => v + l.amount, 0);
      return (n: number, item: typeof items[number]) => {
        if (fixed <= 0 || sum <= fixed) return;
        const pinned = item.pinned;
        const amount = pinned ? `MIN(1,${fixed}/(${total}))` : `MAX(0,1-${fixed}/(${total}))`;
        cell(s, `G${n}`, fx(`IFERROR(${amount}*${item.amount / (pinned ? fixed : sum - fixed)},0)`), { fmt: P1 });
      };
    };
    const hardEdited = split && (split.allInRate != null || split.hard.free !== 1 || split.hard.fixed > 0);
    // An explicit all-in rate takes priority. Otherwise the unchanged share scales with the
    // residential building plus the fixed quote, and edited lines retain their dollars.
    if (split && (split.hard.free !== 1 || split.hard.fixed > 0)) {
      const source = split.allInRate ?? (pricedDecks ? buildingRate! : basis.inputs.hard_cost_psf.value);
      const fixed = split.hard.fixed + (pricedDecks && split.allInRate == null ? garage * split.hard.free : 0);
      cell(s, `D${hardRow}`, fx(`${source}*${split.hard.free}+${fixed}/C${hardRow}`), { fmt: ACC2 });
    }
    // site work priced from the plan sits on its own line below, so it takes no share of the building cost here
    const sitePriced = sitePricedSeparately(basis.costLedger);
    const hardLines = bd ? verticalLines(bd.hard, sitePriced) : [];
    if (bd && hardLines.length) {
      // say so on the sheet: the shares here are of the building trades and contractor lines, not of the whole reference schedule
      lbl(s, row, `of which, by the template schedule of values (${bd.source})${sitePriced ? ', its site work lines left out' : ''} — shares of the line above`, { i: true }); row++;
      const sum = hardLines.reduce((t, x) => t + x.amount, 0) || 1;
      const first = row;
      const applyShare = allocation(hardLines, `E${hardRow}`);
      let group = '';
      for (const h of hardLines) {
        if (h.group && h.group !== group) { group = h.group; lbl(s, row, group, { ind: 1, i: true }); row++; }
        const rw = row;
        lineRow(h.line, { qty: fx(gsf), unit: fx(`$D$${hardRow}*G${rw}`), total: `C${rw}*D${rw}`, share: h.amount / sum, ind: 2, noteText: h.source });
        applyShare(rw, h);
        green(`C${rw}`);
      }
      lbl(s, row, 'Check: line items less the hard cost (zero when the shares sum to 100%)', { ind: 2, grey: true });
      cell(s, `E${row}`, fx(`SUMIF(G${first}:G${row - 1},">0",E${first}:E${row - 1})-E${hardRow}`), { fmt: ACC, grey: true });
      cell(s, `G${row}`, fx(`SUM(G${first}:G${row - 1})`), { fmt: P1, grey: true });
      row++;
    }
    // GSF changes the residential line only. The effective rate on the total line also funds the fixed decks.
    if (garageLines.length) {
      const included = pricedDecks && r.budget.hard >= garage;
      lbl(s, row, included ? 'of which, residential building and fixed garage levels' : 'Quoted garage levels for reference only. Check the building allowance.', { i: true }); row++;
      const verticalRow = row;
      if (building && included) {
        lineRow(building.line, { qty: fx(`C${hardRow}`), unit: (r.budget.hard - garage) / basis.program.gsf, total: `C${row}*${checkedCost(`D${row}`)}`, ind: 2,
          noteText: [building.qty_unit, building.code, building.note, hardEdited
            ? 'The selected budget includes your overrides. Residential cost is the remaining balance after the quoted garage levels.'
            : 'Residential rate per gross sq ft. Garage costs stay fixed when area changes.'].filter(Boolean).join(' · ') });
      }
      const firstLevel = row;
      for (const line of garageLines) {
        lineRow(line.line, { qty: line.qty ?? null, unit: line.rate ?? null, total: String(line.amount), ind: 2,
          noteText: [line.qty_unit === 'SF garage' ? 'sq ft of garage' : line.qty_unit, line.code, 'Quoted level cost'].filter(Boolean).join(' · ') });
      }
      const parkingRow = lineRow('Structured parking, all levels (memo)', { total: `SUM(E${firstLevel}:E${row - 1})`, ind: 2, noteText: 'Each garage level is priced by its own floor area.' });
      if (included && hardEdited) {
        cell(s, `D${verticalRow}`, fx(`MAX(0,E${hardRow}-E${parkingRow})/C${hardRow}`), { fmt: ACC2 });
      } else if (included) {
        validateCost(s.getCell(`D${verticalRow}`));
        cell(s, `D${hardRow}`, fx(`D${verticalRow}+E${parkingRow}/C${hardRow}`), { fmt: ACC2 });
        cell(s, `E${hardRow}`, fx(`E${verticalRow}+E${parkingRow}`), { fmt: ACC });
      }
    }
    if (!s.getCell(`D${hardRow}`).formula) validateCost(s.getCell(`D${hardRow}`));
    const siteRow = row;
    lineRow('Separate site construction', { total: String(v.sitework), inTotal: true, key: 'sitework', noteText: srcText(spec('sitework').source) });
    A.sitework = p05(abs('E', siteRow));
    validateCost(s.getCell(`E${siteRow}`));
    for (const line of basis.costLedger.siteLines) {
      lineRow(line.line, { qty: line.qty ?? null, unit: line.rate ?? null, total: String(line.amount), ind: 2,
        noteText: [line.qty_unit, line.code, 'Memo only · included in separate site construction'].filter(Boolean).join(' · ') });
    }
    for (const issue of basis.costLedger.issues) naLine('Budget evidence to verify', issue);
    lineRow('Building and site construction subtotal', { total: `${local('hardA')}+${checkedCost(local('sitework'))}`, key: 'hardBasis', b: true });
    row++;
    // B. permits and fee lines (detail; paid at closing, carried in section H)
    cell(s, `B${row}`, 'B.  PERMITS, CAPACITY AND TAP FEES (closed separately from construction in section H)', { b: true }); row++;
    const feeFirst = row;
    for (const fl of basis.feeLines) {
      lbl(s, row, fl.line);
      cell(s, `C${row}`, fl.qty ?? null, { fmt: ACC, k: 'in' });
      cell(s, `D${row}`, fl.rate ?? null, { fmt: ACC2, k: 'in' });
      cell(s, `E${row}`, fl.amount, { fmt: ACC, k: 'in' });
      cell(s, `F${row}`, fx(`IF(${gsf}>0,E${row}/${gsf},0)`), { fmt: ACC2 });
      if (fl.qty_unit) note(s, `K${row}`, fl.qty_unit);
      row++;
    }
    if (!basis.feeLines.length) { naLine('Fee lines', 'No fee lines priced on the plan'); }
    lbl(s, row, 'Subtotal — fee lines (memo: section H carries the permits figure the model uses)', { b: true, top: true, ind: 0 });
    cell(s, `E${row}`, fx(basis.feeLines.length ? `SUM(E${feeFirst}:E${row - 1})` : '0'), { fmt: ACC, b: true, top: true });
    note(s, `K${row}`, 'Detail only');
    row += 2;
    // C. hard costs incl. contingency
    cell(s, `B${row}`, 'C.  HARD COSTS', { b: true }); row++;
    lineRow('Building and site construction — A', { total: local('hardBasis'), noteText: 'Section A' });
    const contRow = row;
    lineRow('Contingency on hard costs', { total: `E${contRow - 1}*G${contRow}`, share: v.hard_contingency_pct, key: 'cont', noteText: srcText(spec('hard_contingency_pct').source) });
    A.hard_contingency_pct = p05(abs('G', contRow));
    lineRow('Total hard costs incl. contingency', { total: `E${contRow - 1}+E${contRow}`, b: true, top: true, key: 'hardTotal' });
    row++;
    // D. soft costs
    cell(s, `B${row}`, 'D.  SOFT COSTS  —  hard cost × the soft cost rate; line items are shares of the total', { b: true }); row++;
    bandRow(s, row, { 3: 'Qty', 4: 'Unit cost', 5: 'Total', 7: '% of soft', 9: 'Project', 10: '$ / unit' }, 10); row++;
    const softRateRow = row;
    lbl(s, row, 'Soft cost rate — % of hard cost (before contingency)');
    cell(s, `G${row}`, v.soft_pct, { fmt: P1, k: 'in' }); note(s, `K${row}`, srcText(spec('soft_pct').source));
    if (split && split.soft.fixed > 0) {
      const construction = r.budget.hard + v.sitework;
      const variableRate = construction > 0 ? v.soft_pct - split.soft.fixed / construction : 0;
      cell(s, `G${row}`, fx(`IFERROR(${variableRate}+${split.soft.fixed}/${local('hardBasis')},0)`), { fmt: P1 });
    }
    A.soft_pct = p05(abs('G', row)); row++;
    const softExpr = `${local('hardBasis')}*$G$${softRateRow}`;
    const softFirst = row;
    if (bd && bd.soft.length) {
      const sum = bd.soft.reduce((t, x) => t + x.amount, 0) || 1;
      const applyShare = allocation(bd.soft, softExpr);
      for (const sl of bd.soft) {
        const rw = row;
        lineRow(sl.line, { total: `${softExpr}*G${rw}`, share: sl.amount / sum, noteText: sl.source });
        applyShare(rw, sl);
      }
    } else {
      const rw = row; lineRow('Soft costs and design', { total: `${softExpr}*G${rw}`, share: 1, noteText: 'All soft costs as one line (no template loaded)' });
    }
    const softLast = row - 1;
    lineRow('Total soft costs', { total: `SUMIF(G${softFirst}:G${softLast},">0",E${softFirst}:E${softLast})`, b: true, top: true, key: 'soft' });
    cell(s, `G${row - 1}`, fx(`SUM(G${softFirst}:G${softLast})`), { fmt: P1, b: true, top: true });
    lbl(s, row, '  as a share of hard costs incl. contingency');
    cell(s, `I${row}`, fx(`IFERROR(${local('soft')}/${local('hardTotal')},0)`), { fmt: P1 }); row += 2;
    // E. eviction program
    cell(s, `B${row}`, 'E.  EVICTION, SET-OUT AND RELOCATION PROGRAM', { b: true }); row++;
    naLine('Cases — delinquent residents evicted', 'Not applicable: no residents at closing'); row++;
    // F. development fee
    cell(s, `B${row}`, 'F.  DEVELOPMENT FEE TO THE GP', { b: true }); row++;
    { const rw = row; lineRow('Development fee — % of hard cost (before contingency)', { total: `${local('hardBasis')}*G${rw}`, share: v.dev_fee_pct, key: 'devfee', noteText: srcText(spec('dev_fee_pct').source) });
      A.dev_fee_pct = p05(abs('G', rw)); }
    row++;
    // G. total capital program
    cell(s, `B${row}`, 'G.  TOTAL CAPITAL PROGRAM', { b: true }); row++;
    lineRow('Hard costs incl. contingency + soft costs + development fee', { total: `${local('hardTotal')}+${local('soft')}+${local('devfee')}`, b: true, dbl: true, key: 'capProgram',
      noteText: 'Drawn evenly over the construction months on 03 Proforma (section D)' });
    row++;
    // H. acquisition and carry
    cell(s, `B${row}`, 'H.  ACQUISITION AND CARRY  (inputs on 07 Assumptions sections A, B and H)', { b: true }); row++;
    const hFirst = row;
    lineRow('Purchase price — land', { total: IN('land'), key: 'land', noteText: srcText(spec('land').source) });
    lineRow('Acquisition fee', { total: `${IN('land')}*${IN('acq_fee_pct')}`, key: 'acq' });
    naLine('Delinquent taxes paid at close and recorded liens', 'Not in the app');
    lineRow('Closing costs and diligence', { total: `${IN('land')}*${IN('closing_pct')}`, key: 'closing' });
    { const rw = row; lineRow('Permits, capacity and taps — paid at closing (detail in section B)', { total: String(v.city_fees), inTotal: true, key: 'fees', noteText: srcText(spec('city_fees').source) }); A.city_fees = p05(abs('E', rw)); }
    lineRow('  memo: direct development cost — the loan\'s base (not added below)', { total: `${IN5('capProgram').replace(`'${SHEETS.s05}'!`, '')}+${IN5('land').replace(`'${SHEETS.s05}'!`, '')}+${IN5('acq').replace(`'${SHEETS.s05}'!`, '')}+${IN5('closing').replace(`'${SHEETS.s05}'!`, '')}+${IN5('fees').replace(`'${SHEETS.s05}'!`, '')}`, key: 'direct', ind: 2 });
    const directRow = row - 1;
    lineRow('Financing fee — loan commitment (direct cost × loan-to-cost) × fee', { total: `${IN5('direct').replace(`'${SHEETS.s05}'!`, '')}*${IN('loan_ltc')}*${IN('loan_fee_pct')}`, key: 'finFee' });
    lineRow('Land tax carry during construction (03 row 54)', { total: `-${TOTabs(R.carry)}`, key: 'carry' });
    lineRow('Interest to stabilization (03 row 63, closing to the stabilization month)', { total: `-SUMIFS(${MRp(R.interest)},${MRp(R.month)},"<="&${IN('stab')})`, key: 'intStab' });
    const hLast = row - 1;
    lineRow('Subtotal — acquisition and carry', { total: `SUM(E${hFirst}:E${hLast})-E${directRow}`, b: true, top: true, key: 'acqCarry' });
    row++;
    // I. total project basis
    cell(s, `B${row}`, 'I.  TOTAL PROJECT BASIS', { b: true }); row++;
    const basisRow = row;
    lineRow('Capital program + acquisition and carry', { total: `${IN5('capProgram').replace(`'${SHEETS.s05}'!`, '')}+${IN5('acqCarry').replace(`'${SHEETS.s05}'!`, '')}`, b: true, dbl: true, key: 'basis', noteText: 'Equals the app\'s total development cost (12 Checks)' });
    lbl(s, row, '  per gross square foot'); cell(s, `I${row}`, fx(`IF(${gsf}>0,I${basisRow}/${gsf},0)`), { fmt: ACC2 }); row++;
    lbl(s, row, '  per rentable square foot'); cell(s, `I${row}`, fx(`IF(${IN('rsf')}>0,I${basisRow}/${IN('rsf')},0)`), { fmt: ACC2 }); row++;
    lbl(s, row, 'County appraised value of the parcel today, for reference', { ind: 0 }); cell(s, `I${row}`, fx(IN('parval')), { fmt: ACC, k: 'ln' }); row++;
    // resolve the % of basis placeholder
    s.eachRow(rw => rw.eachCell(c => { const val = c.value as { formula?: string } | null; if (val && typeof val === 'object' && val.formula?.includes('$I$BASIS')) c.value = { formula: val.formula.replace('$I$BASIS', `$I$${basisRow}`) }; }));
  }

  /* ---------------------------------------------------------------- 07 Assumptions: write */
  {
    const s = ws.s07;
    title(s, 2, 'ASSUMPTIONS  —  ALL MODEL INPUTS', 7);
    note(s, 'B3', 'Blue = typed input. Black = formula. Green = link to another tab. Each input is entered once: here, the unit mix and rents on 08 Rent Roll Audit, and the operating costs on 07A Opex Build. Column G gives the source the app read each figure from.', { i: true });
    for (const e of L7) {
      const row = rowOf7.get(e)!;
      if (e.t === 'sec') { secBand(s, row, e.text, { 3: 'VALUE', 4: 'UNIT', 5: 'SOURCE', 7: 'Basis / source' }, 7); s.getCell(`F${row}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } }; continue; }
      if (e.t === 'gap') continue;
      lbl(s, row, e.label, { b: e.b, ind: e.b ? 0 : e.ind ?? 1 });
      const val = e.v();
      if (val !== undefined) cell(s, `C${row}`, val, { fmt: e.fmt, k: e.k, b: e.b });
      if (e.key === 'gsf') {
        const rentable = IN('rsf').split('!')[1]!;
        validateArea(s.getCell(`C${row}`), `AND(ISNUMBER(C${row}),C${row}>0,C${row}>=${rentable})`);
      }
      const limit = rentalLimit(e.key);
      if (limit) validateLimit(s.getCell(`C${row}`), limit);
      if (e.key === 'land') validateCost(s.getCell(`C${row}`));
      if (e.key === 'loan_ltc') validateLoanShare(s.getCell(`C${row}`));
      if (e.unit) note(s, `D${row}`, e.unit);
      if (e.src) note(s, `E${row}`, e.src);
      if (e.note) note(s, `G${row}`, e.note);
    }
  }

  /* ---------------------------------------------------------------- 07A Opex Build */
  {
    const s = ws.s07a;
    title(s, 2, 'OPERATING EXPENSE BUILD  —  LINE BY LINE, STABILIZED, YEAR-1 DOLLARS', 16);
    s.mergeCells('B3:P3');
    note(s, 'B3', 'Every underwritten line is quantity × unit cost. The unit costs (blue, column K) are the app\'s operating library per unit per year; 07 Assumptions links here. No trailing statement or budget exists for a development, so the history columns (C-H, O) are blank.', { i: true });
    bandRow(s, 5, { 2: 'A.  DRIVERS', 3: 'VALUE', 16: 'Basis / source' }, 16);
    s.getCell('B5').font = { name: FONT, size: 10, bold: true };
    const drv = (row: number, label: string, v2: Val, fmt: string, n?: string) => { lbl(s, row, label); if (v2 !== undefined) cell(s, `C${row}`, v2, { fmt }); if (n) note(s, `P${row}`, n); };
    drv(R7A.units, 'Apartment units — underwritten', fx(IN('units')), ACC, '07 Assumptions section G');
    drv(R7A.occ, 'Stabilized physical occupancy', fx(`1-${IN('vacancy')}`), P1, '07 Assumptions vacancy');
    drv(R7A.occUnits, 'Occupied units — stabilized', fx(`C${R7A.units}*C${R7A.occ}`), ACC);
    drv(R7A.vacant, 'Vacant units — stabilized (lease-up vacancy runs monthly on 03)', fx(`C${R7A.units}-C${R7A.occUnits}`), ACC);
    drv(10, 'Annual turnover, % of occupied units', undefined, P1, 'Not in the app');
    drv(11, 'Move-outs / unit turns per year', undefined, ACC, 'Not in the app');
    drv(12, 'Renewals per year', undefined, ACC, 'Not in the app');
    drv(13, 'Residential buildings', undefined, ACC, 'Not in the app');
    drv(14, 'Stories', fx(IN('stories')), N0, '07 Assumptions section G');
    drv(R7A.gsf, 'Gross building area (GSF)', fx(IN('gsf')), ACC, '07 Assumptions section G');
    drv(R7A.rsf, 'Rentable SF — underwritten', fx(IN('rsf')), ACC, '07 Assumptions section G');
    drv(17, 'Pools', undefined, ACC, 'Not in the app');
    drv(18, 'Clubhouses / leasing offices', undefined, ACC, 'Not in the app');
    drv(19, 'Site entrances', undefined, ACC, 'Not in the app');
    drv(R7A.stalls, 'Parking stalls', fx(IN('stalls')), ACC, '07 Assumptions section G');
    drv(21, 'Water/sewer all-in cost per occupied unit per year', undefined, ACC, 'Not in the app: utilities are one per-unit line');
    s.getRow(22).height = 27.75;
    bandRow(s, 22, { 2: 'B.  LINE ITEM', 3: 'CASH\nT12', 4: 'CASH\nper month', 5: 'CASH\nannualized', 6: 'T12 cash\n$ / unit', 7: 'BUDGET\nannual', 8: 'BUDGET\n$ / unit', 9: 'DRIVER', 10: 'QTY', 11: 'UNIT COST', 12: 'STABILIZED\nANNUAL', 13: 'STAB.\n$ / unit', 14: '% OF\nEGI', 15: 'AS-IS RUN-RATE\nannual', 16: 'Basis / source' }, 16, 2, { wrap: true });
    s.getCell('B22').font = { name: FONT, size: 10, bold: true };
    const egi = p11(abs('E', R11.egi));
    const section = (head: number, line: number, tot: number, headText: string, lineText: string, key: ModelKey | null, totText: string) => {
      cell(s, `B${head}`, headText, { b: true });
      lbl(s, line, lineText);
      note(s, `I${line}`, key ? 'Units × $ per unit per year' : '');
      if (key) {
        cell(s, `J${line}`, fx(`$C$${R7A.units}`), { fmt: ACC });
        cell(s, `K${line}`, v[key], { fmt: ACC, k: 'in' });
        cell(s, `L${line}`, fx(`J${line}*K${line}`), { fmt: ACC });
        cell(s, `M${line}`, fx(`IFERROR(L${line}/$C$${R7A.units},0)`), { fmt: ACC });
        cell(s, `N${line}`, fx(`IFERROR(L${line}/${egi},0)`), { fmt: P1 });
        note(s, `P${line}`, srcText(spec(key).source));
      } else note(s, `P${line}`, 'Not a separate line in the app\'s operating library');
      lbl(s, tot, totText, { b: true, top: true, ind: 0 });
      for (const c of ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']) cell(s, `${c}${tot}`, null, { top: true });
      cell(s, `L${tot}`, fx(`SUM(L${line}:L${tot - 1})`), { fmt: ACC, b: true, top: true });
      cell(s, `M${tot}`, fx(`IFERROR(L${tot}/$C$${R7A.units},0)`), { fmt: ACC, b: true, top: true });
      cell(s, `N${tot}`, fx(`IFERROR(L${tot}/${egi},0)`), { fmt: P1, b: true, top: true });
      cell(s, `O${tot}`, null, { top: true });
    };
    section(23, R7A.payroll, R7A.payrollT, 'PAYROLL  —  staffing library: FTE per 100 units × wage, with payroll taxes, fees and bonus', 'Payroll — all positions, taxes and benefits', 'payroll_per_unit', 'TOTAL PAYROLL');
    section(27, R7A.ga, R7A.gaT, 'GENERAL AND ADMINISTRATIVE', 'General and administrative', 'ga_per_unit', 'TOTAL GENERAL AND ADMINISTRATIVE');
    section(31, R7A.mkt, R7A.mktT, 'MARKETING AND LEASING  (stabilized)', 'Marketing and leasing', 'marketing_per_unit', 'TOTAL MARKETING AND LEASING');
    section(35, R7A.util, R7A.utilT, 'UTILITIES  —  gross owner expense', 'Utilities — all components', 'utilities_per_unit', 'TOTAL UTILITIES');
    section(39, R7A.rm, R7A.rmT, 'REPAIRS, MAINTENANCE AND TURNS  (stabilized)', 'Repairs, maintenance, supplies and turns', 'repairs_per_unit', 'TOTAL REPAIRS, MAINTENANCE AND TURNS');
    section(43, R7A.contract, R7A.contractT, 'CONTRACT SERVICES', 'Contract services', 'contract_services_per_unit', 'TOTAL CONTRACT SERVICES');
    section(47, R7A.security, R7A.securityT, 'SECURITY', 'Security', null, 'TOTAL SECURITY');
    section(51, R7A.ins, R7A.insT, 'INSURANCE', 'Insurance', 'insurance_per_unit', 'TOTAL INSURANCE');
    section(55, R7A.reserves, R7A.reservesT, 'REPLACEMENT RESERVES', 'Replacement reserves', 'replacement_reserve_per_unit', 'TOTAL REPLACEMENT RESERVES');
    bandRow(s, R7A.sum, { 2: 'C.  SUMMARY — STABILIZED OPERATING EXPENSES', 12: 'ANNUAL', 13: '$ / UNIT', 14: '% OF EGI' }, 16);
    s.getCell(`B${R7A.sum}`).font = { name: FONT, size: 10, bold: true };
    const sumLine = (row: number, label: string, formula: string, o: St = {}) => {
      lbl(s, row, label, o);
      cell(s, `L${row}`, fx(formula), { fmt: ACC, ...o });
      cell(s, `M${row}`, fx(`IFERROR(L${row}/$C$${R7A.units},0)`), { fmt: ACC, ...o });
      cell(s, `N${row}`, fx(`IFERROR(L${row}/${egi},0)`), { fmt: P1, ...o });
    };
    sumLine(R7A.sPayroll, 'Payroll', `L${R7A.payrollT}`); sumLine(R7A.sGa, 'General and administrative', `L${R7A.gaT}`); sumLine(R7A.sMkt, 'Marketing and leasing', `L${R7A.mktT}`);
    sumLine(R7A.sUtil, 'Utilities', `L${R7A.utilT}`); sumLine(R7A.sRm, 'Repairs, maintenance and turns', `L${R7A.rmT}`); sumLine(R7A.sContract, 'Contract services', `L${R7A.contractT}`);
    sumLine(R7A.sSecurity, 'Security', `L${R7A.securityT}`); sumLine(R7A.sIns, 'Insurance', `L${R7A.insT}`); sumLine(R7A.sReserves, 'Replacement reserves', `L${R7A.reservesT}`);
    sumLine(R7A.sControllable, 'CONTROLLABLE OPERATING EXPENSES', `SUM(L${R7A.sPayroll}:L${R7A.sSecurity})`, { b: true, top: true, ind: 0 });
    sumLine(R7A.sMgmt, 'Management fee — % of stabilized EGI (11 Pricing)', `${egi}*${IN('mgmt_stab')}`);
    sumLine(R7A.sTax, 'Real estate taxes — selected bill (07 section H)', IN('tax_annual'));
    sumLine(R7A.sTotal, 'TOTAL OPERATING EXPENSES — STABILIZED', `SUM(L${R7A.sPayroll}:L${R7A.sReserves})+L${R7A.sMgmt}+L${R7A.sTax}`, { b: true, dbl: true, ind: 0 });
    let row = R7A.sTotal + 2;
    const blankSec = (t: string, n: string) => { bandRow(s, row, { 2: t }, 16); s.getCell(`B${row}`).font = { name: FONT, size: 10, bold: true }; row++; note(s, `B${row}`, n); row += 2; };
    blankSec('D.  SAVINGS LEVERS — NOT UNDERWRITTEN (upside)', 'None recorded in the app.');
    blankSec('E.  WATER / SEWER RUN-RATE RECONCILIATION', 'Not in the app: no utility bills or general ledger for a development.');
    blankSec('F.  UTILITY INVOICE REGISTER', 'Not in the app: no utility invoices.');
    blankSec('G.  VACANT-UNIT ELECTRIC — VALIDATION OF THE ALLOWANCE', 'Not in the app: utilities are one per-unit line.');
    blankSec('H.  STABILIZED UTILITIES — GROSS EXPENSE, BILLED RECOVERIES, NET', 'Not in the app: recoveries are inside other income (07 section D).');
  }

  /* ---------------------------------------------------------------- 03 Proforma */
  {
    const s = ws.s03;
    title(s, 2, 'PROFORMA  —  ANNUAL SUMMARY AND MONTHLY DETAIL (PROJECT)', Math.min(M0 + 15, M0 + MG));
    note(s, 'B3', 'Historical: none — a ground-up development has no operating history (columns C-F blank). Projection: month 0 is closing; construction, lease-up and the hold run from 07 Assumptions; the annual columns sum the hold months. The waterfall runs monthly (section J), exactly as the app computes it. No numbers are typed on this tab except the capital-line start months.', { i: true });
    cell(s, 'C4', 'HISTORICAL', { b: true, al: 'center' }); cell(s, `${YC(0)}4`, 'ANNUAL', { b: true, al: 'center' }); cell(s, `${MC(0)}4`, 'MONTHLY', { b: true });
    const heads: Record<number, string> = { 2: 'Line', 3: 'Trailing cash', 4: 'per month', 5: 'Month 1 cash', 6: 'Month 2 cash', [G]: 'T0' };
    for (let y = 1; y <= N; y++) heads[G + y] = `Y${y}`;
    heads[G + N + 1] = `${N}-yr total`;
    bandRow(s, 5, heads, G + N + 1);
    for (let m = 0; m <= MG; m++) {
      const c = MC(m);
      cell(s, `${c}5`, fx(`IF(ISNUMBER(${IN('closing_date')}),EDATE(${IN('closing_date')},${m}),"M${m}")`), { fill: BAND, top: true, rule: true, al: 'center', fmt: MY });
      cell(s, `${c}6`, m, { grey: true, al: 'center', fmt: N0, k: 'in' });
      s.getCell(`${c}6`).font = { name: FONT, size: 9, color: { argb: GREY } };
      cell(s, `${c}7`, fx(m === 0 ? '0' : `INT((${c}6-1)/12)+1`), { grey: true, al: 'center', fmt: N0 });
      cell(s, `${c}8`, fx(`IF(${c}$6<=${IN('sale')},1,0)`), { grey: true, al: 'center', fmt: N0 });
    }
    lbl(s, R.month, 'Month', { grey: true, ind: 0 }); lbl(s, R.year, 'Year', { grey: true, ind: 0 }); lbl(s, R.hold, 'In hold (1 = at or before the sale month)', { grey: true, ind: 0 });

    type Agg = 'sum' | 'avg' | 'end' | 'none';
    const rowDef = (row: number, label: string, monthly: ((c: string, p: string | null, m: number) => string) | null, o: { agg?: Agg; fmt?: string; b?: boolean; top?: boolean; dbl?: boolean; ind?: number; grey?: boolean; noteText?: string; total?: boolean } = {}) => {
      const fmt = o.fmt ?? ACC, agg = o.agg ?? 'sum';
      const st: St = { b: o.b, top: o.top, dbl: o.dbl };
      lbl(s, row, label, { ind: o.ind ?? (o.b ? 1 : 1), b: o.b, top: o.top, dbl: o.dbl, grey: o.grey });
      if (o.top || o.dbl) for (const c of ['C', 'D', 'E', 'F']) cell(s, `${c}${row}`, null, st);
      if (o.noteText) note(s, `C${row}`, o.noteText);
      if (!monthly) return;
      for (let m = 0; m <= MG; m++) cell(s, `${MC(m)}${row}`, fx(monthly(MC(m), m === 0 ? null : MC(m - 1), m)), { fmt, ...st, ...(o.grey ? { grey: true } : {}) });
      const rng = `$${MC(0)}${row}:$${LASTM}${row}`;
      for (let y = 0; y <= N; y++) {
        const L = YC(y);
        const formula = agg === 'sum' ? `SUMIFS(${rng},$${MC(0)}$7:$${LASTM}$7,${y},$${MC(0)}$8:$${LASTM}$8,1)`
          : agg === 'avg' ? `IFERROR(AVERAGEIFS(${rng},$${MC(0)}$7:$${LASTM}$7,${y},$${MC(0)}$8:$${LASTM}$8,1),0)`
          : agg === 'end' ? `INDEX(${rng},MIN(${y * 12},${IN('sale')})+1)` : '';
        if (formula) cell(s, `${L}${row}`, fx(formula), { fmt, ...st });
      }
      if (agg === 'sum' && o.total !== false) cell(s, `${TOT}${row}`, fx(`SUM(${YC(0)}${row}:${YC(N)}${row})`), { fmt, ...st });
      else if (o.top || o.dbl) cell(s, `${TOT}${row}`, null, st);
    };
    const m6 = (c: string) => `${c}$6`;
    const grow = (c: string, key: string) => `IF(${m6(c)}>=${IN('first')},(1+${IN(key)})^((${m6(c)}-${IN('first')})/12),0)`;
    const hold = (c: string) => `${c}$8`;
    const NA = 'not in the app — new construction';

    // A. LEASE-UP
    secRule(s, R.secA, 'A.  LEASE-UP');
    rowDef(R.prog, 'Lease-up progress — 0 through construction, 100% at stabilization (07 section C)', c => `IF(${m6(c)}<${IN('first')},0,MIN((${m6(c)}-${IN('cw')})/${IN('leaseup')},1))`, { agg: 'end', fmt: P1 });
    rowDef(R.occ, 'Physical occupancy', c => `${c}${R.prog}*(1-${IN('vacancy')})`, { agg: 'avg', fmt: P1 });
    rowDef(R.occUnits, 'Occupied units', c => `${c}${R.occ}*${IN('units')}`, { agg: 'avg' });
    rowDef(R.evict, '  Residents in eviction — occupying, not paying', null, { ind: 2, noteText: NA });
    rowDef(R.paying, '  Paying occupied units', c => `${c}${R.occUnits}`, { agg: 'avg', ind: 2 });
    rowDef(R.occLag, '  Occupancy one concession period earlier (drives concessions)', c => `IF(${m6(c)}-${IN('concession_months')}<${IN('first')},0,MIN((${m6(c)}-${IN('concession_months')}-${IN('cw')})/${IN('leaseup')},1))*(1-${IN('vacancy')})`, { agg: 'avg', fmt: P1, ind: 2, grey: true });
    // B. REVENUE
    secRule(s, R.secB, 'B.  REVENUE');
    rowDef(R.gpr, 'Gross potential rent', c => `IF(${m6(c)}>=${IN('first')},${IN('gpr_mo')}*(1+${IN('rent_growth')})^((${m6(c)}-${IN('first')})/12),0)`);
    rowDef(R.vac, 'Vacancy and lease-up loss', c => `-${c}${R.gpr}*(1-${c}${R.occ})`);
    rowDef(R.ltl, 'Loss to lease — in-place leases below market', null, { noteText: NA });
    rowDef(R.bad, 'Bad debt and collection loss — % of rent from leased homes', c => `-${c}${R.gpr}*${c}${R.occ}*(${IN('credit_loss_pct')}+${IN('bad_debt_pct')})`);
    rowDef(R.conc, 'Concessions — new leases at market rent × months free', c => `-${IN('units')}*MAX(0,${c}${R.occ}-${c}${R.occLag})*${IN('avg_rent')}*${grow(c, 'rent_growth')}`);
    rowDef(R.nri, 'Net rental income', c => `SUM(${c}${R.gpr}:${c}${R.conc})`, { b: true, top: true });
    rowDef(R.oth1, 'Other income — per occupied unit (fees, parking, storage and recoveries)', c => `${IN('units')}*${c}${R.occ}*${IN('other_income_per_occupied_unit')}/12*${grow(c, 'rent_growth')}`);
    rowDef(R.oth2, 'Other income — trash and pest recovery', null, { noteText: 'in row 23: one other-income rate in the app' });
    rowDef(R.oth3, 'Other income — fees (pet, admin, late, month-to-month)', null, { noteText: 'in row 23' });
    rowDef(R.oth4, 'Other income — laundry', null, { noteText: 'in row 23' });
    rowDef(R.othBad, 'Less: bad debt on recoveries and fees', null, { noteText: 'not in the app' });
    rowDef(R.storage, 'Storage income', null, { noteText: 'not in the app' });
    rowDef(R.egi, 'EFFECTIVE GROSS INCOME', c => `SUM(${c}${R.nri}:${c}${R.storage})`, { b: true, top: true });
    // C. OPERATING EXPENSES
    secRule(s, R.secC, 'C.  OPERATING EXPENSES');
    const opex = (row: number, label: string, key: string) => rowDef(row, label, c => `-IF(${m6(c)}>=${IN('first')},${IN('units')}*${IN(key)}/12*${grow(c, 'expense_growth')},0)`);
    opex(R.payroll, 'Payroll (full team from the first month with homes)', 'payroll_per_unit');
    opex(R.ga, 'General and administrative', 'ga_per_unit');
    opex(R.mkt, 'Marketing and leasing', 'marketing_per_unit');
    opex(R.util, 'Utilities — gross owner expense (section I)', 'utilities_per_unit');
    opex(R.rm, 'Repairs, maintenance, supplies and turns', 'repairs_per_unit');
    opex(R.contract, 'Contract services', 'contract_services_per_unit');
    rowDef(R.security, 'Security', null, { noteText: 'not a separate line in the app' });
    opex(R.ins, 'Insurance', 'insurance_per_unit');
    opex(R.reserves, 'Replacement reserves (grow with expenses)', 'replacement_reserve_per_unit');
    rowDef(R.tax, 'Real estate taxes', c => `-IF(${m6(c)}>=${IN('first')},${IN('tax_annual')}/12*${grow(c, 'expense_growth')},0)`);
    rowDef(R.mgmt, 'Management fee', c => `-${c}${R.egi}*${IN('mgmt_fee_pct')}`);
    rowDef(R.opex, 'TOTAL OPERATING EXPENSES', c => `SUM(${c}${R.payroll}:${c}${R.mgmt})`, { b: true, top: true });
    rowDef(R.noi, 'NET OPERATING INCOME', c => `${c}${R.egi}+${c}${R.opex}`, { b: true, top: true });
    rowDef(R.margin, '  NOI margin', c => `IFERROR(${c}${R.noi}/${c}${R.egi},0)`, { agg: 'none', fmt: P1 });
    for (let y = 0; y <= N; y++) cell(s, `${YC(y)}${R.margin}`, fx(`IFERROR(${YC(y)}${R.noi}/${YC(y)}${R.egi},0)`), { fmt: P1 });
    // D. CAPITAL, DEBT AND FEES
    secRule(s, R.secD, 'D.  CAPITAL, DEBT AND FEES');
    cell(s, `C${R.secD}`, 'Start mo', { grey: true, al: 'center', rule: true }); cell(s, `D${R.secD}`, 'End mo', { grey: true, al: 'center', rule: true });
    const capLine = (row: number, label: string, total: string, noteText?: string) => {
      rowDef(row, label, c => `-IF(AND(${m6(c)}>=$C${row},${m6(c)}<=$D${row}),${total}/($D${row}-$C${row}+1),0)`);
      cell(s, `C${row}`, 1, { fmt: N0, k: 'in', al: 'center' });
      cell(s, `D${row}`, fx(IN('cw')), { fmt: N0, k: 'ln', al: 'center' });
      if (noteText) note(s, `E${row}`, noteText);
    };
    rowDef(R.drawShare, '  Capital program — cumulative share drawn', c => `IFERROR(-(SUM($${MC(0)}$${R.hard}:${c}$${R.hard})+SUM($${MC(0)}$${R.exterior}:${c}$${R.exterior})+SUM($${MC(0)}$${R.cont}:${c}$${R.devfee}))/${IN5('capProgram')},0)`, { agg: 'end', fmt: P1 });
    capLine(R.hard, 'Building construction (05 section A)', IN5('hardA'));
    rowDef(R.interiors, 'Interiors and finishes', null, { noteText: 'inside row 49 (05 section A)' });
    capLine(R.exterior, 'Separate site construction (05 section A)', checkedCost(IN5('sitework')));
    rowDef(R.haz, 'Hazardous-material survey and abatement', null, { noteText: 'not in a ground-up budget' });
    rowDef(R.demo, 'Demolition', null, { noteText: 'not in the app\'s budget' });
    rowDef(R.carry, 'Land tax carry during construction (07 section H)', c => `-IF(AND(${m6(c)}>=1,${m6(c)}<=${IN('cw')}),${IN('land_tax_mo')},0)`);
    rowDef(R.evictProg, 'Eviction, set-out and relocation program', null, { noteText: 'not applicable: no residents' });
    capLine(R.cont, 'Contingency (pro rata with hard costs)', IN5('cont'));
    capLine(R.soft, 'Soft costs', IN5('soft'));
    capLine(R.devfee, 'Development fee (pro rata with the construction draw)', IN5('devfee'));
    rowDef(R.check, '  Check: capital program fully drawn by the end of construction (zero)', null, { ind: 2, grey: true });
    cell(s, `${TOT}${R.check}`, fx(`${TOT}${R.hard}+${TOT}${R.exterior}+${TOT}${R.cont}+${TOT}${R.soft}+${TOT}${R.devfee}+${IN5('capProgram')}`), { fmt: ACC, grey: true });
    rowDef(R.capTotal, 'TOTAL CAPITAL PROGRAM DRAW (incl. land tax carry)', c => `SUM(${c}${R.hard}:${c}${R.devfee})`, { b: true, top: true });
    rowDef(R.cumFund, 'Cumulative development spend — closing uses (04) plus the capital program to date', (c, p) => p ? `${p}${R.cumFund}-${c}${R.capTotal}` : `${p04(abs('C', C4.closingUses))}-${c}${R.capTotal}`, { agg: 'end', top: true });
    rowDef(R.balance, 'Senior loan balance, end of month — draws to date', (c, p) => p ? `${p}${R.balance}+${c}${R.draw}` : `${c}${R.draw}`, { agg: 'end' });
    rowDef(R.interest, 'Interest on the average outstanding balance (interest only)', (c, p) => `-(${p ? `${p}${R.balance}` : '0'}+${c}${R.draw}/2)*${IN('rate')}/12*${hold(c)}`);
    rowDef(R.am, 'Asset-management fee to the GP', c => `-MAX(0,${c}${R.egi})*${IN('am_fee_pct')}`);
    rowDef(R.cfads, 'CASH FLOW AFTER DEBT SERVICE AND FEES', c => `${c}${R.noi}+${c}${R.interest}+${c}${R.am}`, { b: true, top: true });
    rowDef(R.reserve, 'Shortfall paid from the interest reserve account', null, { noteText: 'none: the app pays shortfalls with equity' });
    rowDef(R.draw, 'Loan draw — loan-to-cost share of development spend (closing land and fees at T0, construction monthly)', c => `IF(${m6(c)}=0,${IN5('land')}+${IN5('acq')}+${IN5('closing')}+${IN5('fees')},-(${c}${R.hard}+${c}${R.exterior}+${c}${R.cont}+${c}${R.soft}+${c}${R.devfee}))*${IN('loan_ltc')}*${hold(c)}`);
    rowDef(R.dscr, '  DSCR (NOI / interest)', c => `IFERROR(${c}${R.noi}/-${c}${R.interest},0)`, { agg: 'none', fmt: X2 });
    for (let y = 0; y <= N; y++) cell(s, `${YC(y)}${R.dscr}`, fx(`IFERROR(${YC(y)}${R.noi}/-${YC(y)}${R.interest},0)`), { fmt: X2 });
    // E. EXIT AND EQUITY CASH FLOW
    secRule(s, R.secE, 'E.  EXIT AND EQUITY CASH FLOW');
    rowDef(R.gross, 'Gross sale at the base exit cap on forward NOI (the 12 months after the sale, 04 row 27)', c => `IF(${m6(c)}=${IN('sale')},${p04(abs('C', C4.fwdNoi))}/${IN('exit_cap')},0)`);
    rowDef(R.selling, 'Sale costs', c => `-${c}${R.gross}*${IN('sale_cost_pct')}`);
    rowDef(R.payoff, 'Loan payoff — outstanding balance at exit', c => `IF(${m6(c)}=${IN('sale')},-${c}${R.balance},0)`);
    rowDef(R.unusedRes, 'Unused interest reserve applied against the payoff at exit', null, { noteText: 'none' });
    const closingT0 = (c: string) => `IF(${m6(c)}=0,${p04(abs('C', C4.closingUses))},0)`;
    rowDef(R.cf, 'EQUITY CASH FLOW  (development spend less loan draws, interest, NOI after fees, and the net sale)', c => `(${c}${R.capTotal}+${c}${R.draw}+${c}${R.interest}+${c}${R.noi}+${c}${R.am}+${c}${R.gross}+${c}${R.selling}+${c}${R.payoff}-${closingT0(c)})*${hold(c)}`, { b: true, top: true });
    rowDef(R.cfPre, '  Equity cash flow before the reversion', c => `(${c}${R.capTotal}+${c}${R.draw}+${c}${R.interest}+${c}${R.noi}+${c}${R.am}-${closingT0(c)})*${hold(c)}`);
    // F. GP / LP WATERFALL
    secRule(s, R.secF, 'F.  GP / LP WATERFALL  (monthly, as the app computes it; annual columns sum the months; terms on 07 section F)');
    rowDef(R.wfCf, 'Equity cash flow to the waterfall (net of the asset-management fee)', c => `${c}${R.cf}`, { b: true, top: true });
    rowDef(R.contrib, '  Contributions', c => `MAX(0,-${c}${R.wfCf})`);
    rowDef(R.distr, '  Distributions', c => `MAX(0,${c}${R.wfCf})`);
    rowDef(R.tier1, 'Tier 1 — return of capital and preferred return', c => `${c}${R.prefPaid}+${c}${R.capPaid}`);
    rowDef(R.tier1Bal, '    Tier 1 balance, end of period (unreturned capital + unpaid pref)', c => `${c}${R.capEnd}+${c}${R.prefEnd}`, { agg: 'end' });
    rowDef(R.tier2, 'Tier 2 — distributed until the equity IRR reaches the hurdle', c => `MIN(${c}${R.after1},MAX(0,${c}${R.hurdle1}-${c}${R.tier1})/MAX(0.01,${IN('tier2_lp_share')}))`);
    rowDef(R.hurdleBal, '    Tier 2 hurdle balance, end of period', c => `${c}${R.hurdleEnd}`, { agg: 'end' });
    rowDef(R.tier3, 'Tier 3 — residual', c => `${c}${R.after1}-${c}${R.tier2}`);
    rowDef(R.tierCheck, '    Check: tiers equal distributions (zero)', c => `${c}${R.tier1}+${c}${R.tier2}+${c}${R.tier3}-${c}${R.distr}`);
    rowDef(R.pool, 'To equity (GP co-invest + LP), pro rata', c => `${c}${R.tier1}+${c}${R.tier2}*MAX(0.01,${IN('tier2_lp_share')})+${c}${R.tier3}*${IN('tier3_lp_share')}`);
    rowDef(R.lpOut, '  of which LP', c => `${c}${R.pool}*(1-${IN('gp_coinvest_pct')})`);
    rowDef(R.gpCoOut, '  of which GP co-invest', c => `${c}${R.pool}*${IN('gp_coinvest_pct')}`);
    rowDef(R.promote, 'GP promote', c => `${c}${R.tier2}*(1-MAX(0.01,${IN('tier2_lp_share')}))+${c}${R.tier3}*(1-${IN('tier3_lp_share')})`, { b: true });
    rowDef(R.lpNet, 'LP net cash flow', c => `${c}${R.lpOut}-${c}${R.lpIn}`, { b: true });
    rowDef(R.gpCoNet, 'GP co-invest net cash flow', c => `${c}${R.gpCoOut}-${c}${R.gpIn}`);
    // G. FEES TO THE GP (annual)
    secRule(s, R.secG, 'G.  FEES TO THE GP');
    const feeRow = (row: number, label: string, byYear: (y: number) => string, o: St = {}) => {
      lbl(s, row, label, { ind: o.b ? 0 : 1, ...o });
      for (let y = 0; y <= N; y++) cell(s, `${YC(y)}${row}`, fx(byYear(y)), { fmt: ACC, ...o });
      cell(s, `${TOT}${row}`, fx(`SUM(${YC(0)}${row}:${YC(N)}${row})`), { fmt: ACC, ...o });
    };
    feeRow(R.feeAcq, 'Acquisition fee', y => (y === 0 ? IN5('acq') : '0'));
    feeRow(R.feeDev, 'Development fee (with the capital draw)', y => `-${YC(y)}${R.devfee}`);
    feeRow(R.feeAm, 'Asset-management fee', y => `-${YC(y)}${R.am}`);
    feeRow(R.feeTotal, 'TOTAL FEES', y => `${YC(y)}${R.feeAcq}+${YC(y)}${R.feeDev}+${YC(y)}${R.feeAm}`, { b: true, top: true });
    // H. RETURNS
    secRule(s, R.secH, 'H.  RETURNS');
    bandRow(s, R.retHdr, { 3: 'Equity in', 4: 'Profit', 5: 'IRR', 6: 'Multiple' }, 6, 3, { al: 'center' });
    const rg = (row: number) => `${MC(0)}${row}:${LASTM}${row}`;
    const ret = (row: number, label: string, inF: string, profit: string, irr: string, mult: string, b = false) => {
      lbl(s, row, label, { b, ind: b ? 0 : 0 });
      cell(s, `C${row}`, fx(inF), { fmt: ACC, b }); cell(s, `D${row}`, fx(profit), { fmt: ACC, b });
      cell(s, `E${row}`, fx(workbookIrr(label, irr)), { fmt: P1, b }); cell(s, `F${row}`, fx(`IFERROR(${mult}/C${row},"n/a")`), { fmt: X2, b });
    };
    ret(R.retTotal, 'Total equity, net of the asset-management fee', `-SUMIF(${rg(R.cf)},"<0")`, `SUM(${rg(R.cf)})`, MRp(R.cf), `SUMIF(${rg(R.cf)},">0")`);
    ret(R.retLp, 'LP', `SUM(${rg(R.lpIn)})`, `SUM(${rg(R.lpNet)})`, MRp(R.lpNet), `SUM(${rg(R.lpOut)})`, true);
    ret(R.retGp, 'GP co-invest', `SUM(${rg(R.gpIn)})`, `SUM(${rg(R.gpCoNet)})`, MRp(R.gpCoNet), `SUM(${rg(R.gpCoOut)})`);
    const one = (row: number, label: string, formula: string, fmt = ACC, b = false) => { lbl(s, row, label, { b, ind: b ? 0 : 0 }); cell(s, `C${row}`, fx(formula), { fmt, b }); };
    one(R.retPromote, `GP promote, ${N} years`, `${TOT}${R.promote}`);
    one(R.retFees, `Fees to the GP, ${N} years`, `${TOT}${R.feeTotal}`);
    one(R.retGpProfit, 'GP co-invest profit', `D${R.retGp}`);
    one(R.retGpTotal, 'TOTAL TO GP', `C${R.retPromote}+C${R.retFees}+C${R.retGpProfit}`, ACC, true);
    s.getCell(`C${R.retGpTotal}`).border = { top: thin };
    one(R.retPromotePct, '  Promote as % of equity profit', `IFERROR(C${R.retPromote}/D${R.retTotal},"n/a")`, P1);
    // I. UTILITIES
    secRule(s, R.secI, 'I.  UTILITIES — MONTHLY SCHEDULE  (the app carries utilities as one per-unit line: no component, billing or collection schedule)');
    rowDef(R.uOcc, 'Physically occupied units', c => `${c}${R.occUnits}`, { agg: 'avg', fmt: N1 });
    rowDef(R.uPaying, 'Paying occupied units', c => `${c}${R.paying}`, { agg: 'avg', fmt: N1 });
    rowDef(R.uVacant, 'Vacant units', c => `IF(${m6(c)}>=${IN('first')},${IN('units')}-${c}${R.occUnits},0)`, { agg: 'avg', fmt: N1 });
    const blankU: Array<[number, string]> = [
      [117, 'Units delivered or renovated this month'], [118, 'Units turned this month'], [119, 'Leak-repair progress'], [120, 'Index — water and sewer rates'], [121, 'Index — electric'], [122, 'Index — gas'],
      [123, 'Index — trash and haul-off'], [124, 'Index — billing service'], [126, 'Water/sewer — fixed meter and service charges'], [127, 'Water/sewer — residential consumption'],
      [128, 'Water — common-area consumption'], [129, 'Water — construction usage'], [130, 'Water — leakage and unexplained loss'], [131, 'Water and sewer — gross'], [132, 'Electric — common area and clubhouse'],
      [133, 'Electric — vacant units'], [134, 'Electric — construction usage'], [135, 'Gas'], [136, 'Trash, compactor and haul-off'], [137, 'Utility billing service'],
      [140, 'Units on the closing fee'], [141, 'Units on the new-lease schedule'], [142, 'Fee on the new-lease schedule, per month'], [143, 'Water/sewer fees billed'], [144, '  of which billed to residents in eviction'],
      [145, 'Collection rate — paying residents'], [146, 'Water/sewer fees collected'], [147, 'Uncollected water/sewer billings'], [149, 'Trash and pest recoveries billed'], [150, 'Trash and pest recoveries collected'],
      [151, 'TOTAL UTILITY RECOVERIES — BILLED'], [152, 'TOTAL UTILITY RECOVERIES — COLLECTED'], [153, 'NET OWNER UTILITY EXPENSE  (gross less collected recoveries)'], [154, 'Net owner utility expense per occupied unit per month'],
    ];
    for (const [row, l] of blankU) lbl(s, row, l, { ind: l === l.toUpperCase() ? 0 : 1, b: l === l.toUpperCase() });
    note(s, 'C117', 'not in the app — rows 117-154 kept for the layout');
    cell(s, 'B125', 'GROSS OWNER EXPENSE', { b: true }); cell(s, 'B139', 'RESIDENT WATER/SEWER BILLING', { b: true }); cell(s, 'B148', 'TOTALS', { b: true });
    rowDef(R.uTotal, 'TOTAL UTILITIES — GROSS OWNER EXPENSE  (row 35)', c => `-${c}${R.util}`, { b: true, top: true });
    // J. WATERFALL WORKINGS
    secRule(s, R.secJ, 'J.  WATERFALL WORKINGS — monthly balances behind section F, and the bear / bull exits');
    rowDef(R.prefAcc, 'Preferred return accrued on capital and unpaid pref', (_c, p, m) => (m === 0 || !p ? '0' : `(${p}${R.capEnd}+${p}${R.prefEnd})*${IN('pref_m')}`));
    rowDef(R.pref1, 'Pref balance before payment', (c, p) => `${p ? `${p}${R.prefEnd}` : '0'}+${c}${R.prefAcc}`, { agg: 'end' });
    rowDef(R.hurdle1, 'Hurdle balance before payment', (c, p, m) => (m === 0 || !p ? `${c}${R.contrib}` : `${p}${R.hurdleEnd}*(1+${IN('hurdle_m')})+${c}${R.contrib}`), { agg: 'end' });
    rowDef(R.cap1, 'Capital before return', (c, p) => `${p ? `${p}${R.capEnd}` : '0'}+${c}${R.contrib}`, { agg: 'end' });
    rowDef(R.prefPaid, 'Pref paid', c => `MIN(${c}${R.pref1},${c}${R.distr})`);
    rowDef(R.capPaid, 'Capital returned', c => `MIN(${c}${R.cap1},${c}${R.distr}-${c}${R.prefPaid})`);
    rowDef(R.after1, 'Distributable after tier 1', c => `${c}${R.distr}-${c}${R.tier1}`);
    rowDef(R.capEnd, 'Unreturned capital, end of month', c => `${c}${R.cap1}-${c}${R.capPaid}`, { agg: 'end' });
    rowDef(R.prefEnd, 'Unpaid pref, end of month', c => `${c}${R.pref1}-${c}${R.prefPaid}`, { agg: 'end' });
    rowDef(R.hurdleEnd, 'Hurdle balance, end of month', c => `${c}${R.hurdle1}-${c}${R.pool}`, { agg: 'end' });
    rowDef(R.lpIn, 'LP contributes', c => `${c}${R.contrib}*(1-${IN('gp_coinvest_pct')})`);
    rowDef(R.gpIn, 'GP co-invest contributes', c => `${c}${R.contrib}*${IN('gp_coinvest_pct')}`);
    rowDef(R.cum, 'Cumulative equity cash flow', (c, p) => `${p ? `${p}${R.cum}` : '0'}+${c}${R.cf}`, { agg: 'end' });
    rowDef(R.cfBear, 'Equity cash flow — bear exit cap (only the sale changes)', c => `${c}${R.cf}+IF(${m6(c)}=${IN('sale')},${p04(abs('C', C4.fwdNoi))}*(1/${IN('cap_bear')}-1/${IN('exit_cap')})*(1-${IN('sale_cost_pct')}),0)`);
    rowDef(R.cfBull, 'Equity cash flow — bull exit cap (only the sale changes)', c => `${c}${R.cf}+IF(${m6(c)}=${IN('sale')},${p04(abs('C', C4.fwdNoi))}*(1/${IN('cap_bull')}-1/${IN('exit_cap')})*(1-${IN('sale_cost_pct')}),0)`);
  }

  /* ---------------------------------------------------------------- 04 Returns */
  {
    const s = ws.s04;
    const last = Math.max(9, 3 + N + 1);
    title(s, 2, 'SOURCES, USES, DEBT AND RETURNS', last);
    note(s, 'B3', 'Uses are the app\'s total development cost: direct cost, the financing fee, land tax carry and interest to stabilization. Operating shortfalls after stabilization are paid by equity as they occur (03 row 75).');
    note(s, 'B4', 'Interest only at the all-in rate on the average drawn balance. Exit on the forward 12 months of NOI after the sale month.');
    cell(s, 'B5', 'A.  PROJECT  (one site, one transaction)', { b: true });
    cell(s, 'B6', 'SOURCES & USES', { b: true });
    const sourceRow = (row: number, label: string, formula: string | null, o: St = {}, n?: string) => {
      lbl(s, row, label, { ind: o.b ? 0 : 1, ...o });
      if (formula) cell(s, `C${row}`, fx(formula), { fmt: ACC, ...o });
      if (n) note(s, `E${row}`, n);
    };
    sourceRow(C4.land, 'Purchase price — land', IN5('land'));
    sourceRow(C4.acq, 'Acquisition fee', IN5('acq'));
    sourceRow(C4.liens, 'Delinquent taxes and liens', null, {}, 'Not in the app');
    sourceRow(C4.closing, 'Closing costs, diligence and financing fee', `${IN5('closing')}+${IN5('finFee')}`);
    sourceRow(C4.capex, 'Capex — hard cost and contingency, soft costs, development fee, permits and taps', `${IN5('capProgram')}+${IN5('fees')}`);
    sourceRow(C4.carryInt, 'Interest to stabilization and land tax carry — in total cost, paid by equity as incurred', `${IN5('carry')}+${IN5('intStab')}`);
    sourceRow(C4.uses, 'TOTAL USES', `SUM(C${C4.land}:C${C4.carryInt})`, { b: true, top: true });
    sourceRow(C4.loan, 'Senior loan commitment — loan-to-cost on direct cost', `${IN5('direct')}*${IN('loan_ltc')}`);
    sourceRow(C4.finFee, '  financing fee (inside closing costs, row 10)', `C${C4.loan}*${IN('loan_fee_pct')}`);
    sourceRow(C4.equity, 'REQUIRED EQUITY  (total uses less the loan)', `C${C4.uses}-C${C4.loan}`, { b: true });
    sourceRow(C4.perUnit, '  basis per unit', `IF(${IN('units')}>0,C${C4.uses}/${IN('units')},0)`);
    sourceRow(C4.closingUses, '  memo: paid at closing (T0) — land, acquisition fee, closing costs, permits and financing fee', `C${C4.land}+C${C4.acq}+${IN5('closing')}+${IN5('fees')}+C${C4.finFee}`);
    cell(s, 'B19', 'ANNUAL CASH FLOW', { b: true });
    const yh: Record<number, string> = { 2: 'Year' }; for (let y = 1; y <= N; y++) yh[2 + y] = `Y${y}`;
    bandRow(s, 20, yh, 2 + N);
    const yr = (row: number, label: string, fn: (y: number, col: string) => string, fmt = ACC, o: St = {}) => { lbl(s, row, label, { ind: o.b ? 0 : 0, ...o }); for (let y = 1; y <= N; y++) { const col = colName(2 + y); cell(s, `${col}${row}`, fx(fn(y, col)), { fmt, ...o }); } };
    yr(21, 'Net operating income', y => ANN(R.noi, y), ACC, { b: true });
    yr(22, 'Debt service (interest on the outstanding balance)', y => ANN(R.interest, y));
    yr(23, 'Cash flow after debt service', (_y, c) => `${c}21+${c}22`, ACC, { b: true });
    yr(24, 'DSCR', (_y, c) => `IFERROR(${c}21/-${c}22,0)`, X2, { b: true });
    yr(25, 'Debt yield', (_y, c) => `IFERROR(${c}21/$C$${C4.loan},0)`, P1);
    lbl(s, 26, 'PEAK EQUITY FUNDED  (the lowest point of cumulative equity cash flow, 03 section J)', { b: true, ind: 0 });
    cell(s, 'C26', fx(`MAX(0,-MIN(${MRp(R.cum)}))`), { fmt: ACC, b: true });
    lbl(s, C4.fwdNoi, 'Forward NOI at sale — the 12 months after the sale month (03 row 44)', { ind: 0 });
    cell(s, `C${C4.fwdNoi}`, fx(`SUMIFS(${MRp(R.noi)},${MRp(R.month)},">"&${IN('sale')},${MRp(R.month)},"<="&${IN('sale')}+12)`), { fmt: ACC });
    cell(s, 'B28', 'EXIT ON FORWARD NOI', { b: true });
    bandRow(s, 29, { 2: 'Scenario', 3: 'Exit cap', 4: 'Gross sale', 5: 'Sale costs', 6: 'Loan payoff', 7: 'Net reversion', 8: '$/unit' }, 8);
    const scen: Array<[number, string, string]> = [[C4.bear, 'Bear', 'cap_bear'], [C4.base, 'Base', 'exit_cap'], [C4.bull, 'Bull', 'cap_bull']];
    for (const [row, l, key] of scen) {
      lbl(s, row, l, { ind: 0 });
      cell(s, `C${row}`, fx(IN(key)), { fmt: P2, k: 'ln' });
      cell(s, `D${row}`, fx(`$C$${C4.fwdNoi}/C${row}`), { fmt: ACC });
      cell(s, `E${row}`, fx(`-D${row}*${IN('sale_cost_pct')}`), { fmt: ACC });
      cell(s, `F${row}`, fx(`-INDEX(${MRp(R.balance)},${IN('sale')}+1)`), { fmt: ACC });
      cell(s, `G${row}`, fx(`D${row}+E${row}+F${row}`), { fmt: ACC });
      cell(s, `H${row}`, fx(`IF(${IN('units')}>0,D${row}/${IN('units')},0)`), { fmt: ACC });
    }
    cell(s, 'B34', 'EQUITY CASH FLOWS AND RETURNS — FIXED-LAND EXIT-CAP SENSITIVITY', { b: true });
    const eh: Record<number, string> = { 2: 'Scenario', 3: 'T0' }; for (let y = 1; y <= N; y++) eh[3 + y] = `Y${y}`; eh[4 + N] = 'IRR / multiple below';
    bandRow(s, 35, eh, 4 + N);
    const eqRows: Array<[number, string, number]> = [[36, 'Bear', R.cfBear], [37, 'Base', R.cf], [38, 'Bull', R.cfBull]];
    for (const [row, l, src] of eqRows) { lbl(s, row, l, { ind: 0 }); for (let y = 0; y <= N; y++) cell(s, `${colName(3 + y)}${row}`, fx(ANNabs(src, y)), { fmt: ACC, k: 'ln' }); }
    bandRow(s, 40, { 2: 'Scenario', 3: 'Equity', 4: 'Profit', 5: 'IRR', 6: 'Multiple', 7: 'Yield on cost' }, 7);
    const retRows: Array<[number, string, number]> = [[41, 'Bear', R.cfBear], [42, 'Base', R.cf], [43, 'Bull', R.cfBull]];
    for (const [row, l, src] of retRows) {
      const b = l === 'Base';
      lbl(s, row, l, { ind: 0 });
      cell(s, `C${row}`, fx(`-SUMIF(${MRp(src)},"<0")`), { fmt: ACC });
      cell(s, `D${row}`, fx(`SUM(${MRp(src)})`), { fmt: ACC });
      cell(s, `E${row}`, fx(workbookIrr(l, MRp(src))), { fmt: P1, b });
      cell(s, `F${row}`, fx(`IFERROR(SUMIF(${MRp(src)},">0")/C${row},0)`), { fmt: X2, b });
      cell(s, `G${row}`, fx(`IFERROR(${p11(abs('E', R11.noiS))}/$C$${C4.uses},0)`), { fmt: P1 });
    }
    cell(s, 'B46', 'WEB CASE SNAPSHOTS — each case uses its own recorded purchase basis (values at export)', { b: true });
    bandRow(s, 47, { 2: 'Case', 3: 'Equity', 4: 'Project IRR', 5: 'Project multiple', 6: 'LP IRR', 7: 'LP multiple', 8: 'Reserve', 9: 'DSCR (stabilized)', 10: 'Max land @ target', 11: 'Purchase price', 12: 'Development cost', 13: 'Stabilized NOI', 14: 'Gross sale' }, 14);
    runs.forEach((x, k) => {
      const row = 48 + k, b = x.c === i.current, rl = residualLand(basis.program, x.v);
      const num = (val: number) => (Number.isFinite(val) ? val : null);
      lbl(s, row, `${x.c}  (exit cap ${(x.v.exit_cap * 100).toFixed(2)}%)${b ? '  — selected' : ''}`, { ind: 0, b });
      cell(s, `C${row}`, num(x.r.returns.equity), { fmt: ACC, k: 'in', b }); cell(s, `D${row}`, num(x.r.returns.irr), { fmt: P1, k: 'in', b });
      cell(s, `E${row}`, num(x.r.returns.multiple), { fmt: X2, k: 'in', b }); cell(s, `F${row}`, num(x.r.waterfall.lp.irr), { fmt: P1, k: 'in', b });
      cell(s, `G${row}`, num(x.r.waterfall.lp.multiple), { fmt: X2, k: 'in', b }); note(s, `H${row}`, 'none');
      cell(s, `I${row}`, num(x.r.returns.dscr), { fmt: X2, k: 'in', b }); cell(s, `J${row}`, rl.supported ? rl.land : null, { fmt: ACC, k: 'in', b });
      cell(s, `K${row}`, x.v.land, { fmt: ACC, k: 'in', b });
      cell(s, `L${row}`, x.r.budget.total, { fmt: ACC, k: 'in', b });
      cell(s, `M${row}`, x.r.stabilized.noi, { fmt: ACC, k: 'in', b });
      cell(s, `N${row}`, x.r.exit.gross, { fmt: ACC, k: 'in', b });
    });
    note(s, 'B52', 'These frozen web cases can rebid land. The live sensitivity above holds the selected purchase price fixed and flexes the exit cap only. Re-export after changing a web case.');
    const blankTable = (row: number, head: string, cols: string[], n: string) => {
      cell(s, `B${row}`, head, { b: true });
      const h: Record<number, string> = {}; cols.forEach((c2, k) => { h[2 + k] = c2; }); bandRow(s, row + 1, h, 1 + cols.length);
      note(s, `B${row + 2}`, n);
    };
    blankTable(58, 'UTILITY DOWNSIDE CASES', ['Case', 'Equity', 'Project IRR', 'Project multiple', 'LP IRR', 'LP multiple', 'Reserve', 'DSCR', 'Max land @ target', 'Stabilized NOI', 'Year-1 NOI'], 'Not in the app: utilities are one per-unit line with no billing schedule to stress.');
    blankTable(68, 'FOOTPRINT CASES', ['Case', 'Equity', 'Project IRR', 'Project multiple', 'LP IRR', 'LP multiple', 'Reserve', 'DSCR', 'Max land @ target', 'Stabilized NOI', 'Exit $/unit'], 'Not in the app: the footprint is the plan on the sheet; compare schemes in the app.');
    blankTable(79, 'DEMOLITION SIZE GRID', ['Units demolished', 'Units kept', 'Total uses', 'Capex', 'Reserve', 'Stab. NOI', 'Tax bill', 'Payroll', 'Value', 'Max land', 'LP IRR', 'LP multiple', 'Cost / unit', 'Exit $ / unit', 'Lease-up months'], 'Not applicable: ground-up development.');
  }

  /* ---------------------------------------------------------------- 06 Tax Sensitivity */
  {
    const s = ws.s06;
    title(s, 2, 'REAL ESTATE TAX — THE ASSESSMENT OF THE COMPLETED PROJECT', 7);
    note(s, 'B3', 'The model taxes the completed project at the assessor\'s appraisal (a share of direct cost) × assessment ratio × district rate, from the first month with homes; during construction the land alone is taxed. No tax bill or lien record is loaded in the app.', { i: true });
    bandRow(s, 6, { 3: 'PROJECT', 4: '$ / unit', 7: 'Source' }, 7);
    const t = (row: number, label: string, val: Val, o: St = {}, n?: string, perUnit = true) => {
      lbl(s, row, label, { ind: o.b ? 0 : 1, ...o });
      if (val !== undefined) { cell(s, `C${row}`, val, { fmt: ACC, ...o }); if (perUnit) cell(s, `D${row}`, fx(`IF(${IN('units')}>0,C${row}/${IN('units')},0)`), { fmt: ACC2, ...o }); }
      if (n) note(s, `G${row}`, n);
    };
    t(7, 'Parcels', undefined, {}, parcel ? `Parcel record ${parcel.ogc_fid}${parcel.taxdist ? `, tax district ${parcel.taxdist}` : ''}` : 'Not in the app');
    t(8, 'Parcels flagged with an active tax lien', undefined, {}, 'Not in the app');
    t(9, 'County appraised market value — the parcel today', fx(IN('parval')), { k: 'ln' }, '07 section H');
    t(10, 'Assessed value at the assessment ratio', fx(`C9*${IN('assessment_ratio')}`));
    t(11, 'Current-year tax on that value (assessed × district rate; no bill in the app)', fx(`C10*${IN('tax_rate_per_100')}/100`));
    t(12, '  per unit', undefined);
    cell(s, 'C12', fx(`IF(${IN('units')}>0,C11/${IN('units')},0)`), { fmt: ACC2 });
    t(13, 'Tax carried in a trailing statement (annualized)', undefined, {}, 'Not applicable: no operating history');
    t(14, 'UNDERSTATEMENT IN THE TRAILING STATEMENT', undefined, { b: true }, 'Not applicable');
    t(16, 'TOTAL DUE including fees and back taxes', undefined, { b: true }, 'Not in the app');
    t(17, '  of which prior-year back taxes', undefined, {}, 'Not in the app');
    t(18, '  per unit', undefined);
    cell(s, 'B20', 'REASSESSMENT SCENARIOS  —  effect on stabilized NOI and value', { b: true });
    bandRow(s, 21, { 2: 'Basis of assessment', 3: 'Assessed value', 4: 'Annual tax', 5: 'vs. base case', 7: 'Note' }, 7);
    const ar = IN('assessment_ratio'), rate = IN('tax_rate_per_100');
    const sc = (row: number, label: string, appraisal: string, n: string) => {
      lbl(s, row, label, { ind: 0 });
      cell(s, `C${row}`, fx(`(${appraisal})*${ar}`), { fmt: ACC });
      cell(s, `D${row}`, fx(`C${row}*${rate}/100`), { fmt: ACC });
      cell(s, `E${row}`, fx(`D${row}-$D$22`), { fmt: ACC });
      note(s, `G${row}`, n);
    };
    sc(22, 'Appraisal at the 07 share of direct cost (BASE CASE)', IN('appraised'), 'What the model runs on (07 section H)');
    sc(23, 'Assess the land price only', IN('land'), 'The construction-period basis');
    sc(24, 'Reassess to price plus the capital program (100% of direct cost)', IN5('direct'), 'The full cost basis');
    sc(25, 'Reassess to stabilized value', `${p11(abs('C', R11.value))}`, 'Where the county may land after a stabilized sale');
    lbl(s, 27, 'Stabilized NOI at the base case (11 Pricing)', { ind: 0 }); cell(s, 'C27', fx(p11(abs('E', R11.noiS))), { fmt: ACC, k: 'ln' });
    lbl(s, 28, 'Stabilized NOI if reassessed to stabilized value', { ind: 0 }); cell(s, 'C28', fx('C27-E25'), { fmt: ACC });
    lbl(s, 29, 'Value impact at the base exit cap', { b: true, ind: 0 }); cell(s, 'C29', fx(`(C28-C27)/${IN('exit_cap')}`), { fmt: ACC, b: true });
    note(s, 'B31', 'Appeal and abatement levers are not modeled in the app; the base case is the assessor-share basis above.', { b: true });
  }

  /* ---------------------------------------------------------------- 11 Pricing */
  {
    const s = ws.s11;
    title(s, 2, 'MAXIMUM SUPPORTABLE LAND PRICE', 7);
    note(s, 'B3', 'Solved so that stabilized value divided by total project basis equals the target value-to-cost on 07. Land, closing costs, the acquisition fee, the loan fee, interest to stabilization and the land tax carry move with the price; so does the tax on the completed project (its appraisal includes land).', { i: true });
    bandRow(s, 6, { 3: 'PROJECT', 7: 'Note' }, 7);
    const pr = (row: number, label: string, formula: string, fmt = ACC, o: St = {}, n?: string) => { lbl(s, row, label, { ind: o.b ? 0 : 0, ...o }); cell(s, `C${row}`, fx(formula), { fmt, ...o }); if (n) note(s, `G${row}`, n); };
    const ar = IN('assessment_ratio'), rt = IN('tax_rate_per_100');
    pr(R11.noi, 'Stabilized NOI', `E${R11.noiS}`, ACC, { k: 'fx' }, 'Section B, stabilized column (untrended)');
    pr(R11.cap, 'Exit capitalization rate', IN('exit_cap'), P2, { k: 'ln' });
    pr(R11.value, 'Stabilized value', `C${R11.noi}/C${R11.cap}`);
    pr(R11.valueUnit, '  per unit', `IF(${IN('units')}>0,C${R11.value}/${IN('units')},0)`);
    pr(R11.target, 'Target value-to-cost multiple', IN('target_value_to_cost'), X2, { k: 'ln' });
    pr(R11.maxBasis, 'Maximum total funded basis (stabilized value / value-to-cost)', `C${R11.value}/C${R11.target}`, ACC, { b: true });
    pr(R11.perDollar, 'Funded cost per $1 of land — closing, fee, loan fee, interest to stabilization, carry (b)', `(1+${IN('closing_pct')}+${IN('acq_fee_pct')})*(1+${IN('loan_ltc')}*${IN('loan_fee_pct')}+${IN('loan_ltc')}*${IN('rate')}/12*(${IN('stab')}+0.5))+${ar}*${rt}/100/12*${IN('cw')}`, '0.000');
    pr(R11.fixed, 'Funded costs that do not move with price — capital program, permits and their financing (a)', `${p04(abs('C', C4.uses))}-C${R11.perDollar}*${IN('land')}`, ACC, {}, 'Total uses (04) less the land-driven part');
    pr(R11.taxPerDollar, '  Annual tax added per $1 of land (d) — the completed project\'s appraisal includes land', `(1+${IN('closing_pct')}+${IN('acq_fee_pct')})*${IN('tax_appraisal_share_of_cost')}*${ar}*${rt}/100`, '0.000000');
    pr(R11.price, 'MAXIMUM SUPPORTABLE LAND PRICE', `MAX(0,((C${R11.noi}+C${R11.taxPerDollar}*C${R11.land})/C${R11.cap}-C${R11.target}*C${R11.fixed})/(C${R11.taxPerDollar}/C${R11.cap}+C${R11.target}*C${R11.perDollar}))`, ACC, { b: true }, 'Solves (NOI before land tax − d·L) / cap = target × (a + b·L)');
    pr(R11.priceUnit, '  per unit', `IF(${IN('units')}>0,C${R11.price}/${IN('units')},0)`, ACC, { b: true });
    pr(R11.priceSf, '  per rentable square foot', `IF(${IN('rsf')}>0,C${R11.price}/${IN('rsf')},0)`, ACC2, { b: true });
    pr(R11.land, 'Land price currently input on 07 Assumptions', IN('land'), ACC, { k: 'ln' });
    pr(R11.headroom, 'Headroom / (overpayment)', `C${R11.price}-C${R11.land}`, ACC, { b: true });
    cell(s, 'B22', 'SENSITIVITY — MAXIMUM LAND PRICE PER UNIT', { b: true });
    cell(s, 'B23', 'Exit cap  \\  Value-to-cost', { b: true });
    const vtc = [-0.15, -0.1, -0.05, 0, 0.05, 0.1], caps = [-0.005, -0.0025, 0, 0.0025, 0.005, 0.0075];
    vtc.forEach((d, j) => cell(s, `${colName(3 + j)}23`, fx(`${IN('target_value_to_cost')}+${d}`), { fmt: X2, b: true }));
    caps.forEach((d, k) => {
      const row = 24 + k;
      cell(s, `B${row}`, fx(`${IN('exit_cap')}+${d}`), { fmt: P2, b: true, al: 'right' });
      vtc.forEach((_d, j) => {
        const c = colName(3 + j), cap = `$B${row}`, T = `${c}$23`;
        cell(s, `${c}${row}`, fx(`IF(${IN('units')}>0,MAX(0,(($C$${R11.noi}+$C$${R11.taxPerDollar}*$C$${R11.land})/${cap}-${T}*$C$${R11.fixed})/($C$${R11.taxPerDollar}/${cap}+${T}*$C$${R11.perDollar}))/${IN('units')},0)`), { fmt: ACC, b: d === 0 && j === 3 });
      });
    });
    note(s, 'B31', 'The centre cell (base exit cap, 07 target) equals the maximum price per unit above. Zero means the capital program alone exceeds stabilized value at that target.');
    cell(s, 'B34', 'B.  STABILIZED SNAPSHOT  —  As-Is / Year 1 / Stabilized', { b: true });
    note(s, 'B35', 'Year 1 is the first 12 months with homes (lease-up, from 03); Stabilized is a full year at stabilized occupancy, today\'s rents and costs (untrended), which the price solve above and the value-to-cost use. As-Is: none for a development.');
    cell(s, 'C36', 'PROJECT', { b: true });
    bandRow(s, 37, { 2: 'LINE ITEM', 3: 'AS-IS', 4: 'YEAR 1', 5: 'STABILIZED', 6: '$/unit stab.' }, 6);
    cell(s, 'B38', 'REVENUE', { b: true }); cell(s, 'B46', 'OPERATING EXPENSES', { b: true });
    const y1 = (row: number) => `SUMIFS(${MRp(row)},${MRp(R.month)},">="&${IN('first')},${MRp(R.month)},"<"&${IN('first')}+12)`;
    const snap = (row: number, label: string, row03: number | null, stab: string | null, o: St = {}) => {
      lbl(s, row, label, { ind: o.b ? 0 : 1, ...o });
      if (o.top || o.dbl) cell(s, `C${row}`, null, o);
      if (row03) cell(s, `D${row}`, fx(y1(row03)), { fmt: ACC, ...o });
      if (stab) { cell(s, `E${row}`, fx(stab), { fmt: ACC, ...o }); cell(s, `F${row}`, fx(`IF(${IN('units')}>0,E${row}/${IN('units')},0)`), { fmt: ACC2, ...o }); }
    };
    const vac = IN('vacancy');
    snap(R11.gpr, 'Gross potential rent', R.gpr, `${IN('gpr_mo')}*12`);
    snap(R11.vac, 'Vacancy loss', R.vac, `-E${R11.gpr}*${vac}`);
    snap(R11.ltl, 'Loss to lease', null, null); note(s, `G${R11.ltl}`, 'Not in the app');
    snap(R11.bad, 'Bad debt, collection loss and concessions (concessions end with lease-up)', null, `-(E${R11.gpr}+E${R11.vac})*(${IN('credit_loss_pct')}+${IN('bad_debt_pct')})`);
    cell(s, `D${R11.bad}`, fx(`${y1(R.bad)}+${y1(R.conc)}`), { fmt: ACC });
    snap(R11.oth, 'Other income', null, `${IN('units')}*(1-${vac})*${IN('other_income_per_occupied_unit')}`);
    cell(s, `D${R11.oth}`, fx(`${y1(R.oth1)}`), { fmt: ACC });
    snap(R11.egi, 'EFFECTIVE GROSS INCOME', R.egi, `SUM(E${R11.gpr}:E${R11.oth})`, { b: true, top: true });
    const op = (row: number, label: string, r03: number, r7a: number | null, stab?: string) => snap(row, label, r03, stab ?? `-${p07a(abs('L', r7a!))}`);
    op(R11.payroll, 'Payroll', R.payroll, R7A.sPayroll); op(R11.ga, 'General and administrative', R.ga, R7A.sGa); op(R11.mkt, 'Marketing and leasing', R.mkt, R7A.sMkt);
    op(R11.util, 'Utilities', R.util, R7A.sUtil); op(R11.rm, 'Repairs, maintenance, supplies and turns', R.rm, R7A.sRm); op(R11.contract, 'Contract services', R.contract, R7A.sContract);
    op(R11.security, 'Security', R.security, R7A.sSecurity); op(R11.ins, 'Insurance', R.ins, R7A.sIns); op(R11.reserves, 'Replacement reserves', R.reserves, R7A.sReserves);
    op(R11.tax, 'Real estate taxes — the selected bill (07 section H)', R.tax, null, `-${IN('tax_annual')}`);
    op(R11.mgmt, 'Management fee', R.mgmt, null, `-E${R11.egi}*${IN('mgmt_stab')}`);
    snap(R11.opex, 'TOTAL OPERATING EXPENSES', R.opex, `SUM(E${R11.payroll}:E${R11.mgmt})`, { b: true, top: true });
    lbl(s, R11.ratio, 'Expense ratio (% of EGI)');
    for (const c of ['D', 'E']) cell(s, `${c}${R11.ratio}`, fx(`IFERROR(-${c}${R11.opex}/${c}${R11.egi},0)`), { fmt: P1 });
    snap(R11.noiS, 'NET OPERATING INCOME', R.noi, `E${R11.egi}+E${R11.opex}`, { b: true, dbl: true });
    lbl(s, 63, 'Seller\'s reported NOI'); note(s, 'G63', 'Not applicable: no seller statements');
    lbl(s, 64, 'GAP: reported NOI vs. true As-Is', { b: true, ind: 0 }); note(s, 'G64', 'Not applicable');
    lbl(s, 65, 'Cost of a real operating platform (As-Is to Year 1)', { b: true, ind: 0 }); note(s, 'G65', 'Not applicable');
  }

  /* ---------------------------------------------------------------- 09 Rent Comps */
  {
    const s = ws.s09;
    title(s, 2, 'RENT COMPS — the rent comps the app loaded around the parcel', 21);
    note(s, 'B3', `The comp screen supports the rents typed on 08. Included = within the ${basis.compRadius}-mile radius the app uses. No concession data is loaded, so asking rent stands for effective rent.`);
    note(s, 'B4', 'Comp rents are as the source reports them (cost.rent_comp), untrended.');
    cell(s, 'B6', '1.  THE EXPORT', { b: true });
    bandRow(s, 7, { 2: 'Property', 3: 'Address', 4: 'Units', 5: 'Yr Blt/Ren', 6: 'Avg SF', 7: 'mi', 8: 'Rent/SF', 9: 'Rent/Unit', 10: 'Studio', 11: '1 Bed', 12: '2 Bed', 13: '3 Bed', 14: 'Occ %', 15: 'Conc %', 16: '#St', 17: '#1', 18: '#2', 19: '#3', 20: 'Include', 21: 'Screen note' }, 21);
    const types = ['studio', '1br', '2br', '3br'];
    const comps = basis.comps;
    comps.forEach((c, k) => {
      const row = 8 + k;
      const u = (t: string) => (c.unit_rows ?? []).find(x => x.unit_type === t);
      const cnt = (c.unit_rows ?? []).reduce((a, x) => a + (x.units ?? 0), 0);
      const sfW = (c.unit_rows ?? []).reduce((a, x) => a + (x.units ?? 0) * (x.net_sf ?? 0), 0);
      const rentW = (c.unit_rows ?? []).reduce((a, x) => a + (x.units ?? 0) * (x.rent_month ?? 0), 0);
      cell(s, `B${row}`, c.property, { b: false });
      cell(s, `C${row}`, c.address ?? '');
      cell(s, `D${row}`, c.units ?? null, { fmt: ACC, k: 'in' });
      cell(s, `E${row}`, c.year_built ? String(c.year_built) : '', {});
      cell(s, `F${row}`, cnt > 0 && sfW > 0 ? sfW / cnt : null, { fmt: ACC, k: 'in' });
      cell(s, `G${row}`, c.dist_mi ?? null, { fmt: '0.00', k: 'in' });
      cell(s, `H${row}`, fx(`IFERROR(I${row}/F${row},0)`), { fmt: ACC2 });
      cell(s, `I${row}`, cnt > 0 && rentW > 0 ? rentW / cnt : null, { fmt: ACC, k: 'in' });
      types.forEach((t, j) => cell(s, `${colName(10 + j)}${row}`, u(t)?.rent_month ?? null, { fmt: ACC, k: 'in' }));
      cell(s, `N${row}`, c.occupancy ?? null, { fmt: P1, k: 'in' });
      types.forEach((t, j) => cell(s, `${colName(16 + j)}${row}`, u(t)?.units ?? null, { fmt: ACC, k: 'in' }));
      cell(s, `T${row}`, fx(`IF(AND(ISNUMBER(G${row}),G${row}<=$D$${8 + comps.length + 1}),1,0)`), { fmt: N0, al: 'center' });
      note(s, `U${row}`, `${c.source ?? ''}${c.as_of ? ` · ${c.as_of}` : ''}`);
    });
    const cEnd = 7 + comps.length, rr = cEnd + 1, rad = cEnd + 2;
    if (!comps.length) note(s, 'B8', 'No rent comps loaded for this parcel.');
    const rng = (col: string) => `${col}$8:${col}$${Math.max(8, cEnd)}`;
    lbl(s, rr, 'INCLUDED COMPS — unit-weighted', { b: true, ind: 0 });
    cell(s, `D${rr}`, fx(`SUMPRODUCT(${rng('D')},${rng('T')})`), { fmt: ACC, b: true });
    types.forEach((_t, j) => { const rc = colName(10 + j), nc = colName(16 + j); cell(s, `${rc}${rr}`, fx(`IFERROR(SUMPRODUCT(${rng(rc)},${rng(nc)},${rng('T')})/SUMPRODUCT(${rng(nc)},${rng('T')}),0)`), { fmt: ACC, b: true }); });
    cell(s, `N${rr}`, fx(`IFERROR(SUMPRODUCT(${rng('N')},${rng('D')},${rng('T')})/SUMPRODUCT(${rng('D')},${rng('T')}),0)`), { fmt: P1, b: true });
    note(s, `U${rr}`, 'Rents weighted by each comp\'s count of that type; occupancy weighted by units');
    lbl(s, rad, 'Radius (miles)', { ind: 0 }); cell(s, `D${rad}`, basis.compRadius, { fmt: '0.0', k: 'in' });
    let row = rad + 2;
    cell(s, `B${row}`, '2.  WHAT THE COMPS SAY ABOUT THE SUBMARKET', { b: true }); row++;
    lbl(s, row, 'Unit-weighted occupancy, included comps', { b: true, ind: 0 }); cell(s, `E${row}`, fx(`N${rr}`), { fmt: P1 }); row++;
    lbl(s, row, 'Comps within the radius', { b: true, ind: 0 }); cell(s, `E${row}`, fx(`SUM(${rng('T')})`), { fmt: N0 }); row++;
    lbl(s, row, 'Unit-weighted concessions, included comps', { b: true, ind: 0 }); note(s, `G${row}`, 'No concession data loaded'); row += 2;
    cell(s, `B${row}`, '3.  ACHIEVABLE RENT BY UNIT TYPE  —  comp target vs the model', { b: true }); row++;
    bandRow(s, row, { 2: 'Unit type', 3: 'Comp target', 4: 'Comps (n)', 5: 'Project units', 6: 'Model rent', 7: 'vs comp', 10: 'Avg SF', 11: 'Comp $/SF', 12: 'Model $/SF', 21: 'Note' }, 21); row++;
    const recs = basis.recommendations;
    UNIT_TYPES.forEach((t, k) => {
      const rec = recs.find(x => x.unitType === t);
      lbl(s, row, UNIT_LABEL[t], { ind: 0 });
      cell(s, `C${row}`, rec?.rent ?? null, { fmt: ACC, k: 'in' });
      cell(s, `D${row}`, rec?.n ?? 0, { fmt: N0, k: 'in' });
      cell(s, `E${row}`, fx(p08(abs('C', R8.first + k))), { fmt: ACC, k: 'ln' });
      cell(s, `F${row}`, fx(p08(abs('F', R8.first + k))), { fmt: ACC, k: 'ln' });
      cell(s, `G${row}`, fx(`IFERROR(F${row}/C${row}-1,0)`), { fmt: P1 });
      cell(s, `J${row}`, fx(p08(abs('E', R8.first + k))), { fmt: ACC, k: 'ln' });
      cell(s, `K${row}`, fx(`IFERROR(C${row}/J${row},0)`), { fmt: ACC2 });
      cell(s, `L${row}`, fx(`IFERROR(F${row}/J${row},0)`), { fmt: ACC2 });
      if (k === 0) note(s, `U${row}`, 'Comp target = median asking rent within the radius (the app\'s recommendation); model rent from 08');
      row++;
    });
    const firstType = row - UNIT_TYPES.length;
    row++;
    cell(s, `B${row}`, '4.  RENT FACTOR  —  comp GPR against the model', { b: true }); row++;
    bandRow(s, row, { 3: 'Comp GPR / mo', 4: 'Model GPR / mo', 5: 'FACTOR', 21: 'Note' }, 21); row++;
    lbl(s, row, 'Project', { b: true, ind: 0 });
    cell(s, `C${row}`, fx(`SUMPRODUCT(C${firstType}:C${firstType + 3},E${firstType}:E${firstType + 3})`), { fmt: ACC });
    cell(s, `D${row}`, fx(IN('gpr_mo')), { fmt: ACC, k: 'ln' });
    cell(s, `E${row}`, fx(`IFERROR(D${row}/C${row},0)`), { fmt: N3 });
    note(s, `U${row}`, 'Model rents over the comp targets at the project\'s mix (types without a comp count at zero)');
    row += 2;
    note(s, `B${row}`, 'Rents are typed on 08 Rent Roll Audit; nothing here feeds the model.', { b: true });
    const factorRow = row - 2;
    row += 2;
    cell(s, `B${row}`, '5.  SUBJECT RENT BASES vs COMPS  —  per unit per month and $/SF/mo', { b: true }); row++;
    note(s, `B${row}`, 'Every row is the same denominator: all units and all rentable SF (07 Assumptions).'); row++;
    cell(s, `C${row}`, 'PROJECT', { b: true }); row++;
    bandRow(s, row, { 2: 'Rent basis (annual rent ÷ 12)', 3: '$/unit/mo', 4: '$/SF/mo', 5: 'Index' }, 5); row++;
    const basisRow = row;
    const rb = (label: string, monthly: string, n: string, b = false) => {
      lbl(s, row, label, { b, ind: b ? 0 : 1 });
      cell(s, `C${row}`, fx(`IFERROR(${monthly}/${IN('units')},0)`), { fmt: ACC, b });
      cell(s, `D${row}`, fx(`IFERROR(${monthly}/${IN('rsf')},0)`), { fmt: ACC2, b });
      cell(s, `E${row}`, fx(`IFERROR(C${row}/$C$${basisRow},0)`), { fmt: P1, b });
      note(s, `U${row}`, n); row++;
    };
    rb('Comp target at the project mix (section 4)', `C${factorRow}`, 'The denominator for every index below', true);
    rb('Model market rent (08)', IN('gpr_mo'), 'Full market rent on every unit');
    rb('Stabilized net rent — after vacancy, bad debt and collection loss (11 Pricing)', `(${p11(abs('E', R11.gpr))}+${p11(abs('E', R11.vac))}+${p11(abs('E', R11.bad))})/12`, 'Untrended, stabilized occupancy');
    rb('Year-1 net rental income (03, first 12 months with homes)', `(${p11(abs('D', R11.gpr))}+${p11(abs('D', R11.vac))}+${p11(abs('D', R11.bad))})/12`, 'Lease-up year, after concessions');
  }

  /* ---------------------------------------------------------------- 02 Audit Findings */
  {
    const s = ws.s02;
    title(s, 2, 'DATA AUDIT — FINDINGS', 6);
    note(s, 'B3', 'Every input is traced to its source in the app (07 Assumptions, column G). Listed here: inputs that are chosen figures rather than measured, inputs carrying a caveat, the engine\'s flags, and any model check that fails.');
    bandRow(s, 6, { 2: '#', 3: 'Finding', 4: 'Value in the model', 5: 'Source', 6: 'Detail and source' }, 6);
    s.getCell('F6').alignment = { horizontal: 'left' };
    let row = 7, n = 1;
    const add = (finding: string, link: string | null, fmt: string, src: string, detail: string) => {
      cell(s, `B${row}`, n++, { fmt: N0, k: 'in' });
      cell(s, `C${row}`, finding, { b: true });
      if (link) cell(s, `D${row}`, fx(link), { fmt, k: 'ln' });
      note(s, `E${row}`, src);
      cell(s, `F${row}`, detail, { sz: 10 });
      row++;
    };
    for (const sp of Object.values(basis.inputs)) {
      if (!sp.source.proxy && !sp.source.caveat) continue;
      const link = A[sp.key] ?? null;
      add(`${sp.label}${sp.source.proxy ? ' is a chosen figure' : ' carries a caveat'}`, link, fmtOf(sp.unit), sp.source.kind, [sp.source.caveat, sp.source.text, sp.source.ref].filter(Boolean).join('  ·  '));
    }
    for (const fl of basis.flags) add(`Engine flag: ${fl.split(':')[0]}`, null, ACC, 'Engine', fl);
    for (const c of r.checks.filter(x => !x.ok)) add(`Model check fails: ${c.label}`, null, ACC, 'Model', c.detail);
    if (n === 1) { cell(s, `C${row}`, 'No chosen figures, caveats or flags in the app\'s sources', { b: true }); row++; }
    cell(s, `C${row}`, 'QUANTIFIED ANNUAL IMPACT TO REPORTED NOI', { b: true, top: true });
    for (const c of ['B', 'D', 'E', 'F']) cell(s, `${c}${row}`, null, { top: true });
    note(s, `F${row}`, 'Not applicable: a development has no seller statements or reported NOI to correct.');
  }

  /* ---------------------------------------------------------------- 12 Checks */
  let rentalStatus: string;
  {
    const s = ws.s12;
    title(s, 2, 'INDEPENDENT CHECKS — THE WORKBOOK AGAINST THE APP AND ITSELF', 8);
    s.mergeCells('B3:H3'); s.getRow(3).height = 27.75;
    note(s, 'B3', 'Each check compares the workbook\'s live result (Model) with a control: the app\'s own figure typed at export, or an independent recomputation. PASS / FAIL are tolerance tests; N/A marks a check the reference makes that has no counterpart for a development.', { i: true, wrap: true });
    let row = 8, n = 1;
    const rows: number[] = [];
    const sec = (t: string) => { cell(s, `C${row}`, t, { b: true, rule: true }); row++; };
    const chk = (label: string, model: string | null, control: number | string | null, fmt: string, tol: number, noteText = '') => {
      cell(s, `B${row}`, n++, { grey: true, fmt: N0, k: 'fx' }); s.getCell(`B${row}`).font = { name: FONT, size: 9, color: { argb: GREY } };
      cell(s, `C${row}`, label, { ind: 1, wrap: true });
      if (model) cell(s, `D${row}`, fx(model), { fmt });
      if (control !== null && control !== undefined) cell(s, `E${row}`, typeof control === 'string' ? fx(control) : (Number.isFinite(control) ? control : 'n/a'), { fmt, k: typeof control === 'string' ? undefined : 'in' });
      if (model && control !== null) {
        cell(s, `F${row}`, fx(`IF(AND(D${row}="n/a",E${row}="n/a"),"n/a",D${row}-E${row})`), { fmt });
        cell(s, `G${row}`, fx(`IFERROR(IF(AND(D${row}="n/a",E${row}="n/a"),"N/A",IF(ABS(F${row})<=${tol},"PASS","FAIL")),"FAIL")`), { b: true, al: 'center' });
      }
      note(s, `H${row}`, noteText, { wrap: true });
      rows.push(row); row++;
    };
    const test = (label: string, cond: string, noteText = '', notApplicable = 'FALSE') => {
      cell(s, `B${row}`, n++, { k: 'fx' }); s.getCell(`B${row}`).font = { name: FONT, size: 9, color: { argb: GREY } };
      cell(s, `C${row}`, label, { ind: 1, wrap: true });
      cell(s, `G${row}`, fx(`IFERROR(IF(${notApplicable},"N/A",IF(${cond},"PASS","FAIL")),"FAIL")`), { b: true, al: 'center' });
      note(s, `H${row}`, noteText, { wrap: true });
      rows.push(row); row++;
    };
    const na = (label: string, noteText: string) => {
      cell(s, `B${row}`, n++, { k: 'fx' }); s.getCell(`B${row}`).font = { name: FONT, size: 9, color: { argb: GREY } };
      cell(s, `C${row}`, label, { ind: 1, wrap: true }); cell(s, `G${row}`, 'N/A', { b: true, al: 'center' }); note(s, `H${row}`, noteText, { wrap: true });
      rows.push(row); row++;
    };
    bandRow(s, 7, { 2: '#', 3: 'Check', 4: 'Model', 5: 'Control', 6: 'Difference', 7: 'Status', 8: 'Control source / note' }, 8);
    s.getCell('C7').alignment = { horizontal: 'left' }; s.getCell('H7').alignment = { horizontal: 'left' };
    const cf = MRp(R.cf);
    sec('A.  HISTORICAL CASH AND ACCOUNTING BASIS');
    na('Trailing statements: general-ledger lines tie to printed totals', 'No operating history: ground-up development');
    sec('B.  CURRENT RESIDENT COHORTS AND DEPOSITS');
    na('Resident schedule ties to the printed rent roll', 'No residents at closing');
    sec('C.  UNITS AND GROSS POTENTIAL RENT');
    test('Rentable area fits the building', `${p08('$E$5')}="OK"`, 'Review unit counts and net areas on 08 and the gross area on 07.');
    chk('Underwritten units (07) = unit mix (08)', IN('units'), units, ACC, 0.5, 'Control: the app\'s program');
    chk('Stabilized GPR on 11 = 08 rents × units × 12', p11(abs('E', R11.gpr)), r.stabilized.gpr, ACC, 1, 'Control: the app\'s stabilized GPR');
    const limits = Object.keys(A).filter(k => rentalLimit(k)).map(k => `ISNUMBER(${IN(k)})`);
    rentalStatus = at(SHEETS.s12, abs('G', row));
    test('Rental assumptions are in range', `AND(${limits.join(',')},ISNUMBER(${IN5('hardA')}))`,
      'Review building cost on 05 and the exit cap, lease-up, property taxes and partner shares on 07.');
    sec('D.  CAPITAL BUDGET AND MONTHLY DRAWS');
    chk('Capital program on 05 = sum of monthly draws on 03', `-(${TOTabs(R.hard)}+${TOTabs(R.exterior)}+${TOTabs(R.cont)}+${TOTabs(R.soft)}+${TOTabs(R.devfee)})`, IN5('capProgram'), ACC, 1, '03 rows 49, 51 and 56–58 against 05 section G');
    chk('Capex in uses (04) = capital program + permits (05)', p04(abs('C', C4.capex)), `${IN5('capProgram')}+${IN5('fees')}`, ACC, 1);
    chk('Total project basis (05) = total uses (04)', IN5('basis'), p04(abs('C', C4.uses)), ACC, 1);
    chk('Loan repaid at the sale = loan commitment (direct cost × loan-to-cost)', `-${TOTabs(R.payoff)}`, p04(abs('C', C4.loan)), ACC, 1);
    sec('E.  MONTHLY BALANCES AND THE GRID');
    test('Sale month plus the 12 forward months fit inside the monthly grid', `${IN('sale')}+12<=${MG}`, `Grid runs to month ${MG}; extend the export if construction or the hold grows`);
    na('Reserve funded = calculated requirement × (1 + cushion)', 'No interest reserve in the app');
    sec('F.  DASHBOARD CASH FLOWS vs WATERFALL');
    chk('Waterfall tiers sum to distributions', `${TOTabs(R.tier1)}+${TOTabs(R.tier2)}+${TOTabs(R.tier3)}`, TOTabs(R.distr), ACC, 1);
    chk('LP + GP co-invest + promote = distributions', `${TOTabs(R.lpOut)}+${TOTabs(R.gpCoOut)}+${TOTabs(R.promote)}`, TOTabs(R.distr), ACC, 1);
    const projectIrr = p04('$E$42');
    const projectNpv = `${p3(abs(MC(0), R.cf))}+NPV((1+${projectIrr})^(1/12)-1,${p3(`$${MC(1)}$${R.cf}:$${LASTM}$${R.cf}`)})`;
    test('Project IRR (04) discounts the 03 equity cash flow to zero', `ABS(${projectNpv})<=1`,
      'NPV at the monthly equivalent of the IRR. No discount check is applicable when the cash flows have no numeric IRR.',
      `${projectIrr}="n/a"`);
    chk('Annual equity cash flow (03 annual columns) = monthly total', `SUM(${p3(`$${YC(0)}$${R.cf}:$${YC(N)}$${R.cf}`)})`, `SUM(${cf})`, ACC, 1);
    chk('Dashboard LP IRR (01) = waterfall LP IRR (03)', at(SHEETS.s01, '$E$45'), p3(abs('E', R.retLp)), P2, 0.000001);
    sec('G.  TAX AND VALUATION CONSISTENCY');
    chk('Gross sale on 03 = gross sale on 04 (base)', TOTabs(R.gross), p04(abs('D', C4.base)), ACC, 1);
    chk('Stabilized opex: 07A line build = 11 Pricing', p07a(abs('L', R7A.sTotal)), `-${p11(abs('E', R11.opex))}`, ACC, 1);
    const returnCells = [p04('$E$41'), p04('$E$42'), p04('$E$43')];
    const ordered = [[0,1], [1,2], [0,2]].map(([a,b]) => {
      const lo = returnCells[a!]!, hi = returnCells[b!]!;
      return `IF(AND(ISNUMBER(${lo}),ISNUMBER(${hi})),${lo}<=${hi}+0.000001,TRUE)`;
    });
    test('Available exit-scenario IRRs are ordered (04)', `AND(${ordered.join(',')})`,
      'A case with no annualizable return has no numeric IRR. Every available pair is still compared.',
      `COUNT(${returnCells.join(',')})<2`);
    chk('Exit cap: 04 base = 07 = 11 Pricing', p04(abs('C', C4.base)), p11(abs('C', R11.cap)), P2, 0.000001);
    sec('H.  OPERATING PLAN');
    chk('Lease-up months = units ÷ absorption (rounded up)', IN('leaseup'), r.timeline.leaseUp, N0, 0.5, 'Control: the app\'s timeline');
    sec('I.  UTILITIES');
    chk('03 row 35 utilities = section I gross owner expense', `-${TOTabs(R.util)}`, TOTabs(R.uTotal), ACC, 1, 'Identity by construction');
    sec('J.  HISTORICAL PERFORMANCE');
    na('Stabilized NOI per unit against the best documented year', 'No operating history');
    sec('K.  TIE-OUT TO THE APP  (control = the app\'s figure for the selected case at export)');
    const ties: Array<[string, string, number, number, string]> = [
      ['Total development cost', p04(abs('C', C4.uses)), r.budget.total, 1, ACC],
      ['Stabilized NOI (untrended)', p11(abs('E', R11.noiS)), r.stabilized.noi, 1, ACC],
      ['Gross sale value', p04(abs('D', C4.base)), r.exit.gross, 1, ACC],
      ['Equity contributed', p04('$C$42'), r.returns.equity, 1, ACC],
      ['Profit', p04('$D$42'), r.returns.profit, 1, ACC],
      ['Peak equity', p04('$C$26'), r.returns.peakEquity, 1, ACC],
      ['Levered IRR, before promote', p04('$E$42'), r.returns.irr, 0.0001, P2],
      ['LP IRR, after promote', p3(abs('E', R.retLp)), r.waterfall.lp.irr, 0.0001, P2],
      ['GP promote', TOTabs(R.promote), r.waterfall.promote, 1, ACC],
      ['Maximum supportable land price (residual land)', p11(abs('C', R11.price)), res.supported ? res.land : 0, 100, ACC],
    ];
    for (const [l, model, app, tol, fmt] of ties) chk(l, model, app, fmt, tol, 'Typed from the app at export');
    const first = 8, lastR = row - 1;
    cell(s, 'C5', 'RESULT', { b: true });
    cell(s, 'D5', fx(`COUNTIF(G${first}:G${lastR},"PASS")&" pass, "&COUNTIF(G${first}:G${lastR},"FAIL")&" fail, "&COUNTIF(G${first}:G${lastR},"N/A")&" not applicable"`), { b: true });
    cell(s, 'G5', fx(`IF(COUNTIF(G${first}:G${lastR},"FAIL")=0,"NO FAILS","FAILS — REVIEW")`), { b: true });
    note(s, `C${row + 1}`, `App figures are the ${i.current} as computed in the app on ${new Date().toISOString().slice(0, 10)}. Change an input and the Model column recomputes; the Control column stays as exported.`);
    void rows;
  }

  /* ---------------------------------------------------------------- 01 Deal Summary */
  {
    const s = ws.s01;
    const K = 11;                                  // Y1 column on the right panel (K)
    const lastCol = K + N;                         // hold total
    const YK = (y: number) => colName(K + y - 1);
    title(s, 1, `${i.address.toUpperCase()}  —  DASHBOARD`, lastCol);
    cell(s, 'B2', fx(`"Debt: "&TEXT(${IN('loan_ltc')},"0%")&" of direct cost at SOFR + "&TEXT(${IN('loan_spread')}*10000,"0")&" bps ("&TEXT(${IN('rate')},"0.00%")&"), interest only  |  "&TEXT(${IN('units')},"#,##0")&" units, "&TEXT(${IN('gsf')},"#,##0")&" GSF${[i.zoning ? `, zoning ${i.zoning}` : '', i.planLine ? `  |  ${i.planLine.replace(/"/g, '\'')}` : ''].join('')}  |  ${i.current}"`), { i: true, sz: 9 });
    cell(s, 'B3', fx(`IF(${rentalStatus}="PASS","Dashboard reads from 04 Returns, 03 Proforma and 11 Pricing. Nothing on this page is typed.","CHECK INPUTS — review the building cost on 05 and assumptions on 07 before using these returns.")`), { i: true, sz: 9 });
    bandRow(s, 5, { 2: 'USES', 3: 'AMOUNT', 4: '$ / UNIT', 5: '$ / SF', 6: '% TOTAL' }, 6);
    cell(s, 'H5', 'ANNUAL CASH FLOW', { b: true, rule: true });
    const un = IN('units'), rsf = IN('rsf');
    const usesRow = (row: number, label: Val, link: string, o: St = {}) => {
      cell(s, `B${row}`, label, { ind: o.b ? 0 : 1, ...o });
      cell(s, `C${row}`, fx(link), { fmt: ACC, ...o });
      cell(s, `D${row}`, fx(`IFERROR(C${row}/${un},0)`), { fmt: ACC, al: 'center', ...o });
      cell(s, `E${row}`, fx(`IFERROR(C${row}/${rsf},0)`), { fmt: ACC2, al: 'center', ...o });
      cell(s, `F${row}`, fx(`IFERROR(C${row}/C$12,0)`), { fmt: P1, ...o });
    };
    usesRow(6, 'Purchase Price — land', p04(abs('C', C4.land)));
    usesRow(7, fx(`"Acquisition Fee ("&TEXT(${IN('acq_fee_pct')},"0.0%")&")"`), p04(abs('C', C4.acq)));
    usesRow(8, 'Delinquent Taxes & Liens', p04(abs('C', C4.liens)));
    usesRow(9, 'Closing Costs, Diligence & Financing Fee', p04(abs('C', C4.closing)));
    usesRow(10, 'Capex — construction, soft costs, development fee, permits', p04(abs('C', C4.capex)));
    usesRow(11, 'Interest to Stabilization & Land Tax Carry', p04(abs('C', C4.carryInt)));
    usesRow(12, 'Total Uses', 'SUM(C6:C11)', { b: true, dbl: true });
    cell(s, 'B14', 'SOURCES', { b: true, rule: true });
    usesRow(15, fx(`"Senior Debt ("&TEXT(${IN('loan_ltc')},"0%")&" of direct cost, IO)"`), p04(abs('C', C4.loan)));
    usesRow(16, 'Equity (uses less debt)', p04(abs('C', C4.equity)), { b: true, top: true });
    usesRow(17, 'TOTAL SOURCES', 'SUM(C15:C16)', { b: true, dbl: true });
    usesRow(18, 'Peak Equity Actually Funded', p04('$C$26'), { b: true, top: true });
    cell(s, 'F18', fx('IFERROR(C18/C16-1,0)'), { fmt: P1, b: true, top: true });
    note(s, 'B19', 'peak equity is the low point of cumulative equity cash flow: interest and lease-up shortfalls are paid by equity as they occur', { ind: 1 });
    // right panel heads
    const rh: Record<number, string> = { 9: 'Trailing (cash)', 10: 'As-Is' }; for (let y = 1; y <= N; y++) rh[K + y - 1] = `Y${y}`; rh[lastCol] = `${N}-Yr Hold`;
    for (const [c, t] of Object.entries(rh)) cell(s, `${colName(Number(c))}6`, t, { b: true, al: 'center' });
    note(s, 'I7', 'no operating history', { al: 'left' });
    const panel = (row: number, label: string, fn: ((y: number) => string) | null, o: St & { total?: 'sum' | 'tot' | 'none' } = {}) => {
      cell(s, `H${row}`, label, { ind: o.b && !o.top ? 0 : o.b ? 0 : 1, ...o, fmt: undefined });
      if (!fn) return;
      for (let y = 1; y <= N; y++) cell(s, `${YK(y)}${row}`, fx(fn(y)), { fmt: o.fmt ?? ACC, ...o });
      if ((o.total ?? 'sum') === 'sum') cell(s, `${colName(lastCol)}${row}`, fx(`SUM(${YK(1)}${row}:${YK(N)}${row})`), { fmt: o.fmt ?? ACC, ...o });
    };
    const a3 = (row: number) => (y: number) => ANN(row, y);
    panel(8, 'Occupancy % (average)', a3(R.occ), { fmt: P1, total: 'none' });
    panel(9, 'Rent per paying unit (mo.) — after vacancy, bad debt and concessions', y => `IFERROR((${ANN(R.gpr, y)}+${ANN(R.vac, y)}+${ANN(R.bad, y)}+${ANN(R.conc, y)})/12/${ANN(R.paying, y)},0)`, { fmt: ACC2, total: 'none' });
    panel(10, 'Market rent $/unit (mo.)', y => `IFERROR(${ANN(R.gpr, y)}/12/${un}/(COUNTIFS(${MRp(R.year)},${y},${MRp(R.hold)},1,${MRp(R.month)},">="&${IN('first')})/12),0)`, { fmt: ACC2, total: 'none' });
    panel(11, 'Market rent $/SF (mo.)', y => `IFERROR(${YK(y)}10*${un}/${rsf},0)`, { fmt: ACC2, total: 'none' });
    panel(12, 'Revenue', null, { b: true, rule: true });
    panel(13, 'Net rental income', a3(R.nri));
    panel(14, 'Other income', y => `SUM(${p3(`${YC(y)}$${R.oth1}:${YC(y)}$${R.storage}`)})`);
    panel(15, 'Effective Gross Income', a3(R.egi), { b: true, top: true });
    panel(17, 'Operating Expenses — Detail', null, { b: true, rule: true });
    const opRows: Array<[number, string, number]> = [[18, 'Payroll', R.payroll], [19, 'Utilities', R.util], [20, 'Repairs, supplies & turns', R.rm], [21, 'Contract services', R.contract], [22, 'Security', R.security],
      [23, 'Marketing & leasing', R.mkt], [24, 'General & administrative', R.ga], [25, 'Insurance', R.ins], [26, 'Real estate taxes', R.tax], [27, 'Management fee', R.mgmt], [28, 'Replacement reserves', R.reserves]];
    for (const [row, l, src] of opRows) panel(row, `  ${l}`, a3(src));
    panel(29, 'Total Operating Expenses', a3(R.opex), { b: true, top: true });
    panel(30, 'NET OPERATING INCOME', a3(R.noi), { b: true, dbl: true });
    panel(31, 'Capital expenditure (construction draw, incl. carry — timing only)', a3(R.capTotal));
    panel(33, 'Going-in cap (As-Is NOI / Total Uses)', null); note(s, 'J33', 'n/a');
    cell(s, `${YK(1)}34`, fx(`IFERROR(${YK(1)}30/$C$12,0)`), { fmt: P1 }); cell(s, 'H34', 'Going-in cap (Yr-1 NOI / Total Uses)', { ind: 1 });
    cell(s, `${YK(N)}35`, fx(`IFERROR(${YK(N)}30/$C$12,0)`), { fmt: P1 }); cell(s, 'H35', `Stabilized cap (Yr-${N} NOI / Total Uses)`, { ind: 1 });
    panel(37, 'Debt Service', a3(R.interest));
    panel(38, 'Cash flow after debt service and AM fee', a3(R.cfads), { b: true });
    panel(39, 'Operating shortfall funded from an interest reserve (not equity)', null, { b: true }); note(s, 'I39', 'none: shortfalls are paid by equity');
    panel(40, `Sale / Reversion (Base)`, null, { b: true, rule: true });
    panel(41, 'Gross Sale Price', a3(R.gross));
    panel(42, '', a3(R.selling));
    cell(s, 'H42', fx(`"Less: Sale Costs ("&TEXT(${IN('sale_cost_pct')},"0.0%")&")"`), { ind: 1 });
    panel(43, 'Less: Loan Payoff', a3(R.payoff));
    panel(44, 'Net equity reversion', y => `SUM(${YK(y)}41:${YK(y)}43)`, { b: true, top: true });
    panel(45, 'Plus: unused interest reserve returned at payoff', null); note(s, 'I45', 'none');
    panel(46, 'Total equity distributions (= waterfall, 03 row 81)', a3(R.distr), { b: true, top: true });
    panel(48, 'Debt & Coverage', null, { b: true, rule: true });
    panel(49, 'Loan Balance EOY', a3(R.balance), { total: 'none' });
    panel(50, 'DSCR', y => `IFERROR(${YK(y)}30/-${YK(y)}37,0)`, { fmt: X2, b: true, top: true, total: 'none' });
    panel(51, 'Debt Yield', y => `IFERROR(${YK(y)}30/${p04(abs('C', C4.loan))},0)`, { fmt: P1, total: 'none' });
    // left lower blocks
    cell(s, 'B22', 'PROJECT RETURNS — total equity (LP + GP co-invest), after the asset-management fee, before promote', { b: true, rule: true });
    bandRow(s, 23, { 3: 'INVESTMENT', 4: 'PROFIT', 5: 'IRR', 6: 'EQMx' }, 6, 3, { al: 'center' });
    const sc: Array<[number, string, number, string]> = [[24, 'Bear', 41, 'cap_bear'], [25, 'Base', 42, 'exit_cap'], [26, 'Bull', 43, 'cap_bull']];
    for (const [row, l, src, key] of sc) {
      const b = l === 'Base';
      cell(s, `B${row}`, fx(`"${l}  ("&TEXT(${IN(key)},"0.00%")&" exit cap)"`), { ind: 1 });
      cell(s, `C${row}`, fx(p04(abs('C', src))), { fmt: ACC }); cell(s, `D${row}`, fx(p04(abs('D', src))), { fmt: ACC });
      cell(s, `E${row}`, fx(p04(abs('E', src))), { fmt: P1, b }); cell(s, `F${row}`, fx(p04(abs('F', src))), { fmt: X2, b });
    }
    const kv = (row: number, label: string, formula: string, fmt: string) => { cell(s, `B${row}`, label, { ind: 1 }); cell(s, `C${row}`, fx(formula), { fmt }); };
    kv(27, 'Stabilized yield on cost — untrended (today\'s rents and costs, 11 Pricing)', `IFERROR(${p11(abs('E', R11.noiS))}/C12,0)`, P1);
    kv(28, 'Yield on cost — trended (forward NOI at sale, 04 row 27)', `IFERROR(${p04(abs('C', C4.fwdNoi))}/C12,0)`, P1);
    kv(29, 'Development spread — trended yield on cost over the base exit cap', `C28-${IN('exit_cap')}`, P2);
    kv(30, 'Stabilized DSCR (interest only on the full loan)', `IFERROR(${p11(abs('E', R11.noiS))}/(${p04(abs('C', C4.loan))}*${IN('rate')}),0)`, X2);
    kv(31, 'Stabilized debt yield', `IFERROR(${p11(abs('E', R11.noiS))}/${p04(abs('C', C4.loan))},0)`, P1);
    s.mergeCells('B32:F32'); s.getRow(32).height = 27.75;
    cell(s, 'B32', fx('IF(C30<1,"Stabilized DSCR is below 1.0x: the construction loan needs a paydown or more equity before a takeout.","Stabilized NOI covers interest on the full loan "&TEXT(C30,"0.00x")&"; the construction loan is interest only through the hold.")'), { grey: true, i: true, va: 'top', wrap: true, rule: true });
    cell(s, 'B34', 'PRICING  —  land at the target value-to-cost (11 Pricing)', { b: true, rule: true });
    bandRow(s, 35, { 3: 'PROJECT' }, 3, 3, { al: 'center' });
    const pr2 = (row: number, label: string, link: string, fmt: string, o: St = {}) => { cell(s, `B${row}`, label, { ind: o.b ? 0 : 1, ...o }); cell(s, `C${row}`, fx(link), { fmt, ...o }); };
    pr2(36, 'Maximum supportable land price', p11(abs('C', R11.price)), ACC, { b: true, top: true });
    s.getCell('C36').font = { name: FONT, size: 10, bold: true, color: { argb: GREEN } };
    pr2(37, '  per unit', p11(abs('C', R11.priceUnit)), ACC); pr2(38, '  per rentable SF', p11(abs('C', R11.priceSf)), ACC2);
    pr2(39, 'Stabilized NOI', p11(abs('C', R11.noi)), ACC); pr2(40, 'Stabilized value at base cap', p11(abs('C', R11.value)), ACC);
    pr2(41, 'Land in this case (07) — headroom / (overpayment)', p11(abs('C', R11.headroom)), ACC);
    cell(s, 'B43', 'LP RETURNS AND GP ECONOMICS — base case, after promote (03 section F)', { b: true, rule: true });
    bandRow(s, 44, { 3: 'EQUITY IN', 4: 'PROFIT', 5: 'IRR', 6: 'EQMx' }, 6, 3, { al: 'center' });
    const lp = (row: number, label: string, src: number, all = true) => {
      cell(s, `B${row}`, label, { ind: 1 });
      cell(s, `C${row}`, fx(p3(abs('C', src))), { fmt: ACC });
      if (all) { cell(s, `D${row}`, fx(p3(abs('D', src))), { fmt: ACC }); cell(s, `E${row}`, fx(p3(abs('E', src))), { fmt: P1 }); cell(s, `F${row}`, fx(p3(abs('F', src))), { fmt: X2 }); }
    };
    lp(45, 'LP', R.retLp); lp(46, 'GP co-invest', R.retGp); lp(47, 'GP promote', R.retPromote, false); lp(48, 'Fees to the GP — acquisition, development, asset management', R.retFees, false);
    cell(s, 'B49', 'TOTAL TO GP incl. co-invest profit', { b: true, dbl: true, ind: 1 }); cell(s, 'C49', fx(p3(abs('C', R.retGpTotal))), { fmt: ACC, b: true, dbl: true });
    // conditions
    cell(s, 'H53', 'CONDITIONS TO ANY OFFER', { b: true, rule: true });
    const bullets = [
      `• Land basis at export: ${i.landBasis ?? 'the underwritten purchase price'}`,
      `• Seller asking price: ${i.askingPrice != null ? Math.round(i.askingPrice).toLocaleString('en-US') : 'not recorded in the app'}`,
      `• Supported land price at export: ${res.supported ? Math.round(res.land).toLocaleString('en-US') : 'no supported bid at the target value-to-cost'}`,
      ...basis.flags.slice(0, 3).map(fl => `• ${fl}`),
      'NOI, DSCR, debt yield and cap rates are before the asset-management fee. Year 1 begins at closing: construction years carry no NOI.',
    ];
    bullets.forEach((t, k) => {
      const row = 54 + k;
      s.mergeCells(`H${row}:${colName(lastCol)}${row}`); s.getRow(row).height = 25.5;
      cell(s, `H${row}`, t, { grey: true, sz: 10, ind: 1, va: 'top', wrap: true });
    });
  }

  /* ---------------------------------------------------------------- 16 Historical Performance */
  {
    const s = ws.s16;
    title(s, 2, 'HISTORICAL PERFORMANCE — WHAT THE SITE AND MARKET HAVE DONE', 9);
    note(s, 'B3', 'Blue = typed from the cited source (the parcel record and market statistics the app loaded). A development site has no operating history, so sections B-E are blank.', { i: true });
    let row = 5;
    const secB = (t: string, heads: Record<number, string>) => { bandRow(s, row, { 2: t }, 9); s.getCell(`B${row}`).font = { name: FONT, size: 10, bold: true }; row++; for (const [c, h] of Object.entries(heads)) cell(s, `${colName(Number(c))}${row}`, h, { b: true }); row++; };
    secB('A.  OWNERSHIP AND CAPITAL HISTORY', { 2: 'Event', 3: 'Site', 6: '$ / unit', 9: 'Source' });
    const ev = (label: string, val: number | null | undefined, n: string) => { lbl(s, row, label); if (val != null) { cell(s, `C${row}`, val, { fmt: ACC, k: 'in' }); cell(s, `F${row}`, fx(`IF(${IN('units')}>0,C${row}/${IN('units')},0)`), { fmt: ACC }); } note(s, `I${row}`, n); row++; };
    ev(`Last recorded sale${parcel?.saledate ? ` (${parcel.saledate})` : ''}`, parcel?.saleprice ?? null, parcel?.saleprice ? `Parcel record${parcel.validsale ? `, valid sale: ${parcel.validsale}` : ''}` : 'Not in the app');
    ev('County appraisal — land', parcel?.landval ?? null, parcel?.landval ? 'Parcel record' : 'Not in the app');
    ev('County appraisal — total', parcel?.parval ?? null, parcel?.parval ? 'Parcel record' : 'Not in the app');
    ev('Land price in this case (07)', null, '07 Assumptions section A'); cell(s, `C${row - 1}`, fx(IN('land')), { fmt: ACC, k: 'ln' }); cell(s, `F${row - 1}`, fx(`IF(${IN('units')}>0,C${row - 1}/${IN('units')},0)`), { fmt: ACC });
    row++;
    secB('B.  OPERATING HISTORY — OCCUPANCY, IN-PLACE RENT AND NOI', { 2: 'Period', 3: 'Occupancy', 5: 'Rent', 7: 'NCF / NOI', 9: 'Source and basis' }); note(s, `B${row}`, 'No operating history: ground-up development.'); row += 2;
    secB('C.  UNDERWRITING AGAINST HISTORY', { 2: 'Measure', 3: 'History', 4: 'Model', 5: 'Model vs history', 9: 'Read' }); note(s, `B${row}`, 'Not applicable.'); row += 2;
    secB('D.  REAL ESTATE TAX HISTORY  (annual bills)', { 2: 'Tax year', 3: 'Site', 6: 'vs prior year', 9: 'Source' }); note(s, `B${row}`, 'No tax bills in the app.'); row += 2;
    secB('E.  SOURCE CONFLICTS AND RELIABILITY', {}); note(s, `B${row}`, 'Chosen figures and caveats are listed on 02 Audit Findings.'); row += 2;
    secB('F.  MARKET CONTEXT — THE SUBMARKET AGAINST THE MODEL', { 2: 'Source / period', 3: 'Vacancy', 4: 'Rent / unit', 5: 'Rent / SF', 6: 'YoY rent', 9: 'Basis' });
    const st = (k: string) => basis.sources.market.find(m => m.stat === k);
    const occ = st('stabilized_occupancy'), gr = st('rent_growth_yoy');
    lbl(s, row, `Market statistics${occ?.as_of ? ` (${occ.as_of})` : ''}`, { b: true, ind: 0 });
    if (occ) cell(s, `C${row}`, 1 - occ.value, { fmt: P1, k: 'in' });
    if (gr) cell(s, `F${row}`, gr.value, { fmt: P1, k: 'in' });
    note(s, `I${row}`, [occ ? `Vacancy = 1 − stabilized occupancy (${occ.source ?? 'cost.market_stat'})` : '', gr ? `rent growth ${gr.source ?? ''}` : ''].filter(Boolean).join('; ') || 'No market statistics loaded'); row++;
    lbl(s, row, 'Model — stabilized', { b: true, ind: 0 });
    cell(s, `C${row}`, fx(IN('vacancy')), { fmt: P1, k: 'ln' }); cell(s, `D${row}`, fx(IN('avg_rent')), { fmt: ACC, k: 'ln' });
    cell(s, `E${row}`, fx(`IFERROR(${IN('gpr_mo')}/${IN('rsf')},0)`), { fmt: ACC2 }); cell(s, `F${row}`, fx(IN('rent_growth')), { fmt: P1, k: 'ln' });
    note(s, `I${row}`, 'Market rents from 08, untrended; growth from 07'); row += 2;
    secB('G.  COSTAR — SUBJECT PROPERTY HISTORY', {}); note(s, `B${row}`, 'Not applicable: no existing property.'); row += 2;
    secB('H.  SUBMARKET SERIES AGAINST THE MODEL', {}); note(s, `B${row}`, 'See 14 Market & Sale Comps for the market statistics and metro rents the app loaded.');
  }

  /* ---------------------------------------------------------------- 14 Market & Sale Comps */
  {
    const s = ws.s14;
    title(s, 2, 'MARKET AND SALE COMPS — the market data the app loaded', 11);
    note(s, 'B3', 'Source: cost.market_stat and cost.market_rent as loaded by the app. No closed-sale comps are loaded, so sections 1-2 are blank.');
    let row = 6;
    cell(s, `B${row}`, '1.  CLOSED SALES', { b: true }); row++;
    bandRow(s, row, { 2: 'Property', 3: 'Submarket', 4: 'Built', 5: 'Units', 6: 'Vacancy at sale', 7: 'Price', 8: '$/unit', 9: '$/SF', 10: 'Sale date', 11: 'Note' }, 11); row++;
    note(s, `B${row}`, 'No closed sales in the app.'); row += 2;
    cell(s, `B${row}`, '2.  THE BID AGAINST THE SALE COMPS', { b: true }); row++;
    bandRow(s, row, { 3: '$/unit', 4: '$/SF', 5: 'Vacancy', 11: 'Note' }, 11); row++;
    note(s, `B${row}`, 'Not applicable without sale comps.'); row += 2;
    cell(s, `B${row}`, '3.  CAP RATE AND PRICING SUPPORT FOR THE EXIT', { b: true }); row++;
    bandRow(s, row, { 3: 'Cap rate', 4: '$/unit', 11: 'Note' }, 11); row++;
    for (const m of basis.sources.market.filter(x => /cap/i.test(x.stat))) { lbl(s, row, `${m.market} · ${m.stat.replace(/_/g, ' ')}`); cell(s, `C${row}`, m.value, { fmt: P2, k: 'in' }); note(s, `K${row}`, [m.source, m.as_of, m.note].filter(Boolean).join(' · ')); row++; }
    lbl(s, row, 'MODEL EXIT CAP — Base (07 Assumptions)', { b: true, ind: 0 }); cell(s, `C${row}`, fx(IN('exit_cap')), { fmt: P2, k: 'ln' }); row++;
    lbl(s, row, '  Bear / Bull'); cell(s, `C${row}`, fx(IN('cap_bear')), { fmt: P2, k: 'ln' }); cell(s, `D${row}`, fx(IN('cap_bull')), { fmt: P2, k: 'ln' }); row += 2;
    cell(s, `B${row}`, '4.  SUPPLY AND DEMAND', { b: true }); row++;
    bandRow(s, row, { 3: 'Value', 4: 'Unit', 5: 'As of', 11: 'Note' }, 11); row++;
    for (const m of basis.sources.market) {
      lbl(s, row, `${m.market} · ${m.stat.replace(/_/g, ' ')}`);
      cell(s, `C${row}`, m.value, { fmt: m.unit?.includes('$') ? ACC : m.value <= 1.5 ? P2 : ACC2, k: 'in' });
      note(s, `D${row}`, m.unit ?? ''); note(s, `E${row}`, m.as_of ?? ''); note(s, `K${row}`, [m.source, m.note].filter(Boolean).join(' · ')); row++;
    }
    if (!basis.sources.market.length) { note(s, `B${row}`, 'No market statistics loaded.'); row++; }
    row++;
    cell(s, `B${row}`, '5.  THE NEAREST RENT COMPS', { b: true }); row++;
    bandRow(s, row, { 3: 'mi', 4: 'Occupancy', 5: 'Units', 6: 'Built', 11: 'Note' }, 11); row++;
    const near = [...basis.comps].filter(c => c.dist_mi != null).sort((a, b) => (a.dist_mi ?? 0) - (b.dist_mi ?? 0)).slice(0, 3);
    for (const c of near) { lbl(s, row, c.property); cell(s, `C${row}`, c.dist_mi ?? null, { fmt: '0.00', k: 'in' }); cell(s, `D${row}`, c.occupancy ?? null, { fmt: P1, k: 'in' }); cell(s, `E${row}`, c.units ?? null, { fmt: ACC, k: 'in' }); cell(s, `F${row}`, c.year_built ?? null, { fmt: N0, k: 'in' }); note(s, `K${row}`, `${c.source ?? ''}${c.as_of ? ` · ${c.as_of}` : ''}`); row++; }
    if (!near.length) { note(s, `B${row}`, 'No rent comps loaded.'); row++; }
    row++;
    cell(s, `B${row}`, '6.  METRO RENTS vs THE MODEL', { b: true }); row++;
    bandRow(s, row, { 3: 'Rent / month', 4: 'Net SF', 5: 'As of', 11: 'Source' }, 11); row++;
    for (const m of basis.sources.market_rent) { lbl(s, row, `${m.area} · ${m.unit_type}`); cell(s, `C${row}`, m.rent_month, { fmt: ACC, k: 'in' }); cell(s, `D${row}`, m.net_sf ?? null, { fmt: ACC, k: 'in' }); note(s, `E${row}`, m.as_of ?? ''); note(s, `K${row}`, m.source ?? ''); row++; }
    lbl(s, row, 'Rent growth carried on 07 Assumptions', { b: true, ind: 0 }); cell(s, `C${row}`, fx(IN('rent_growth')), { fmt: P1, k: 'ln' }); row += 2;
    cell(s, `B${row}`, '7.  OPERATING EXPENSE BENCHMARK — $/SF/yr', { b: true }); row++;
    bandRow(s, row, { 3: 'Model', 4: 'Benchmark', 11: 'Note' }, 11); row++;
    lbl(s, row, 'TOTAL stabilized operating expenses per rentable SF, incl. taxes and fee (11 Pricing)', { b: true, ind: 0 });
    cell(s, `C${row}`, fx(`IFERROR(-${p11(abs('E', R11.opex))}/${IN('rsf')},0)`), { fmt: ACC2, b: true });
    note(s, `K${row}`, 'No third-party benchmark is loaded in the app'); row += 2;
    cell(s, `B${row}`, '8.  LOCATION — the site against every rent comp in the set (straight-line miles)', { b: true }); row++;
    bandRow(s, row, { 3: 'mi', 4: 'Units', 5: 'Built', 11: 'Address / source' }, 11); row++;
    for (const c of [...basis.comps].sort((a, b) => (a.dist_mi ?? 99) - (b.dist_mi ?? 99))) {
      lbl(s, row, c.property); cell(s, `C${row}`, c.dist_mi ?? null, { fmt: '0.00', k: 'in' }); cell(s, `D${row}`, c.units ?? null, { fmt: ACC, k: 'in' }); cell(s, `E${row}`, c.year_built ?? null, { fmt: N0, k: 'in' });
      note(s, `K${row}`, [c.address, c.source].filter(Boolean).join(' · ')); row++;
    }
    if (!basis.comps.length) { note(s, `B${row}`, 'No rent comps loaded.'); row++; }
    row++;
    cell(s, `B${row}`, '9.  CRIME OVERLAY — comp set by ZIP', { b: true }); row++; note(s, `B${row}`, 'Not in the app.'); row += 2;
    cell(s, `B${row}`, '10.  BLOCK-LEVEL CRIME BANDS vs SCHOOLS vs ASKING RENT', { b: true }); row++; note(s, `B${row}`, 'Not in the app.');
  }

  /* ---------------------------------------------------------------- acquisition-only tabs: layout kept, values blank */
  const NOHIST = 'No operating history: the site is a ground-up development. The layout is kept so the statement can be entered when one exists; every value is blank.';
  const statement = (s: WS, last: number, head: string, cols: Record<number, string>, groups: Record<number, string>, lines: Array<[string, 'line' | 'total' | 'head' | 'gap']>, startRow: number, sumCols: number[]) => {
    for (const [c, t] of Object.entries(groups)) cell(s, `${colName(Number(c))}${startRow - 1}`, t, { b: true });
    for (const [c, t] of Object.entries(cols)) cell(s, `${colName(Number(c))}${startRow}`, t, { b: true, al: Number(c) === 2 ? 'left' : 'center' });
    void head; void last;
    let row = startRow + 1, first = row;
    for (const [l, kind] of lines) {
      if (kind === 'gap') { row++; continue; }
      if (kind === 'head') { cell(s, `B${row}`, l, { b: true }); row++; first = row; continue; }
      if (kind === 'total') {
        lbl(s, row, l, { b: true, top: true, ind: 0 });
        for (const c of sumCols) cell(s, `${colName(c)}${row}`, fx(`SUM(${colName(c)}${first}:${colName(c)}${row - 1})`), { fmt: ACC, b: true, top: true });
        row++; first = row; continue;
      }
      lbl(s, row, l); row++;
    }
    return row;
  };
  const revLines: Array<[string, 'line' | 'total' | 'head' | 'gap']> = [['REVENUE', 'head'], ['Total rent revenue', 'line'], ['Water/sewer recovery', 'line'], ['Trash and pest recovery', 'line'], ['Fees — pet, admin, late, month-to-month', 'line'], ['Electric recovery', 'line'], ['Miscellaneous income', 'line'], ['TOTAL REVENUE', 'total'], ['gap', 'gap'],
    ['OPERATING EXPENSES', 'head'], ['Payroll', 'line'], ['General and administrative', 'line'], ['Marketing and leasing', 'line'], ['Utilities', 'line'], ['Repairs and maintenance', 'line'], ['Unit turns', 'line'], ['Contract services', 'line'], ['Security', 'line'], ['Insurance', 'line'], ['Real estate and other taxes', 'line'], ['Management fee', 'line'], ['TOTAL OPERATING EXPENSES', 'total']];
  {
    const s = ws.s10;
    title(s, 2, 'T12 NORMALIZATION — TRAILING OPERATING STATEMENT, CASH BOOK', 9);
    note(s, 'B3', NOHIST, { i: true });
    let row = statement(s, 9, '', { 2: 'Line item', 3: 'Trailing cash', 4: 'Annualized', 5: '$/unit', 9: 'Note' }, { 3: 'PROJECT' }, revLines, 7, [3, 4]);
    lbl(s, row, 'NET OPERATING INCOME  (cash, before real estate tax)', { b: true, dbl: true, ind: 0 }); row += 3;
    cell(s, `B${row}`, 'WHAT IS MISSING OR MISPRICED  (annual)', { b: true }); row++; note(s, `B${row}`, 'Not applicable.'); row += 2;
    cell(s, `B${row}`, 'T12 NOI  ->  TRUE AS-IS NOI  —  THE BRIDGE', { b: true }); row++; note(s, `B${row}`, 'Not applicable: no trailing NOI.');
  }
  const cashTab = (s: WS, t: string, cols: Record<number, string>, extra: Array<[string, string]>) => {
    title(s, 2, t, 10);
    note(s, 'B3', NOHIST, { i: true });
    note(s, 'B4', 'Month 1 of the projection on 03 Proforma is the closing month; there is no cash book to compare it with until the property operates.');
    let row = statement(s, 10, '', cols, { 3: 'PROJECT' }, [['REVENUE', 'head'], ['Gross potential rent', 'line'], ['Less vacancy', 'line'], ['Less loss to lease', 'line'], ['Less delinquency', 'line'], ['Less concessions', 'line'], ['RENT COLLECTED', 'total'],
      ['Water/sewer recovery', 'line'], ['Trash and pest recovery', 'line'], ['Fees', 'line'], ['TOTAL REVENUE — CASH', 'total'], ['gap', 'gap'],
      ['OPERATING EXPENSES', 'head'], ['Payroll', 'line'], ['General and administrative', 'line'], ['Utilities — water and sewer', 'line'], ['Utilities — electric and gas', 'line'], ['Repairs and maintenance', 'line'], ['Unit turns', 'line'], ['Contract services', 'line'], ['Security', 'line'], ['Insurance', 'line'], ['Real estate taxes', 'line'], ['Management fee', 'line'], ['TOTAL OPERATING EXPENSES — CASH', 'total']], 7, [3, 4, 7, 8]);
    lbl(s, row, 'NET OPERATING INCOME — CASH', { b: true, dbl: true, ind: 0 }); row += 2;
    for (const [h, n] of extra) { cell(s, `B${row}`, h, { b: true }); row++; note(s, `B${row}`, n); row += 2; }
  };
  cashTab(ws.s13, 'MONTH 1 ACTUALS — CASH BOOK vs THE TRAILING AVERAGE', { 2: 'Line', 3: 'Month cash', 4: 'Trailing cash / mo', 5: 'Month vs trailing', 7: '', 10: 'Note' }, [['NORMALIZING THE ONE-OFFS  (to get a run-rate)', 'Not applicable.'], ['WHAT MONTH 1 SAYS', 'Nothing yet: no operations.']]);
  cashTab(ws.s13b, 'MONTH 2 ACTUALS — CASH BOOK, vs MONTH 1, AND YEAR TO DATE', { 2: 'Line', 3: 'Month 2 cash', 4: 'Month 1 cash', 5: 'Month 2 vs 1', 10: 'Note' }, [['TIE TO THE PRINTED STATEMENTS', 'Not applicable.'], ['YEAR TO DATE — CASH BOOK', 'Not applicable.'], ['MONTH 2 vs MONTH 2 OF THE PROFORMA', 'The proforma\'s months are on 03 Proforma.'], ['WHAT MONTH 2 SAYS', 'Nothing yet: no operations.']]);
  {
    const s = ws.s15;
    title(s, 2, 'CASH LEDGER — GENERAL LEDGER BY LINE', 16);
    s.mergeCells('B3:P3');
    note(s, 'B3', NOHIST, { i: true });
    cell(s, 'D4', 'PROJECT', { b: true });
    bandRow(s, 5, { 2: 'Category', 3: 'GL line', 4: 'Accrual T12', 5: 'Month 1 cash', 6: 'Month 2 cash', 7: 'YTD cash', 8: 'Trailing cash', 16: 'Note' }, 16);
    const gl: Array<[string, string]> = [['RENT', 'Base Rent'], ['RENT', 'Market Rent'], ['RENT', 'Loss-Gain to Lease'], ['RENT', 'Less Vacancy'], ['RENT', 'Less Concessions'], ['RENT', 'Less Delinquencies'], ['R_WATER', 'Utility Water'], ['R_TRASHPEST', 'Pest Control'], ['R_TRASHPEST', 'Trash Removal'], ['R_ADMIN', 'Administrative Fee'], ['R_ADMIN', 'Pet Fees'],
      ['PAYROLL', 'Administrative Salaries'], ['PAYROLL', 'Maintenance Salaries'], ['G&A', 'Office and Computer'], ['MARKETING', 'Advertising'], ['UTILITIES', 'Water and Sewer'], ['UTILITIES', 'Electric'], ['R&M', 'Repairs and Maintenance'], ['R&M', 'Unit Turns'], ['CONTRACT', 'Landscaping'], ['INSURANCE', 'Property Insurance'], ['TAXES', 'Real Estate Taxes'], ['MGMT', 'Management Fees']];
    gl.forEach(([cat, line], k) => { note(s, `B${6 + k}`, cat); cell(s, `C${6 + k}`, line); });
  }
  {
    const s = ws.s08b;
    title(s, 2, 'RESIDENT SCHEDULE — RENT ROLL MATCHED TO THE AGING, BY RESIDENT', 20);
    s.mergeCells('B3:T3');
    note(s, 'B3', 'No residents: a ground-up development has no rent roll or aging at closing. The cohort summary and the column heads are kept; there are no resident rows.', { i: true });
    cell(s, 'B7', 'SUMMARY BY COHORT', { b: true });
    bandRow(s, 8, { 2: 'Cohort', 7: 'Project', 10: 'Actual rent /mo', 11: 'Market rent /mo', 12: 'Roll balance', 13: 'AR owed', 14: 'Deposits' }, 14);
    const cohorts = ['Current or within a month', 'Absent from the aging, no balance', 'Delinquent, on the aging', 'Absent, with a balance', 'Under notice or in eviction'];
    cohorts.forEach((c, k) => lbl(s, 9 + k, c));
    lbl(s, 14, 'OCCUPIED UNITS — all cohorts', { b: true, top: true, ind: 0 });
    cell(s, 'B16', 'Delinquent and absent-with-balance residents staying — months of rent owed', { b: true });
    cell(s, 'B21', 'All occupied units — months of rent owed', { b: true });
    cell(s, 'B26', 'SOURCE CONTROLS — printed rent-roll and aging totals', { b: true });
    cell(s, 'B33', 'PAYING COHORT AT CLOSING — RENT BASES', { b: true });
    lbl(s, 36, 'LOSS-TO-LEASE AT CLOSING, per month', { b: true, ind: 0 });
    bandRow(s, 37, { 2: 'Property', 3: 'Unit', 4: 'Type', 5: 'SF', 6: 'Tenant ID', 7: 'Market rent', 8: 'Actual rent', 9: 'Deposits', 10: 'Lease expires', 11: 'Move-out date', 12: 'Status', 13: 'AR total', 14: 'AR owed', 15: 'AR 0-30', 16: 'AR 31-60', 17: 'AR 61-90', 18: 'AR over 30', 19: 'Cohort', 20: 'Note' }, 20);
    note(s, 'B38', 'No resident rows.');
  }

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
