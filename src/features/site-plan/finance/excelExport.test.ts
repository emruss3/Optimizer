import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { buildWorkbook, SHEET_ORDER, ACC } from './excelExport';
import { buildBasis, caseValues, CASES } from './inputs';
import { runModel, residualLand, type ModelValues } from './devModel';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { workbookBudgetDetail } from './exportWorkbook';
import type { BudgetTemplate } from './BudgetDetail';
import type { FinancialsResult } from '../api/planFinancials';
import { PRICED_553602 } from '../tieout/__fixtures__/pricedAnswer553602';

const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
const cases = (o: Partial<ModelValues> = {}) => Object.fromEntries(CASES.map(c => [c, { ...caseValues(basis, c), ...o }])) as Record<(typeof CASES)[number], ModelValues>;
const build = (o: Partial<ModelValues> = {}) => buildWorkbook({ basis, cases: cases(o), current: 'Base case', address: '45 Vantage Way', zoning: 'MUG', planLine: 'Scheme B', fin: VANTAGE_FIN });
const formula = (c: ExcelJS.Cell) => (c.value as { formula?: string } | null)?.formula;
/** the 03 Proforma column holding month m (row 6 carries the month numbers) */
const monthCol = (ws: ExcelJS.Worksheet, m: number) => { let col = ''; ws.getRow(6).eachCell(c => { if (!col && c.value === m && Number(c.col) > 8) col = c.address.replace(/\d+$/, ''); }); return col; };

describe('the Excel export, in the reference pro forma format', () => {
  it('writes the conditional revision to the first worksheet without changing the model',async()=>{
    const wb=await buildWorkbook({basis,cases:cases(),current:'Base case',address:'2600 W Heiman St',zoning:'RM40',
      planLine:'Conditional pricing · revision 507eacbc · Current plan',fin:VANTAGE_FIN});
    const serialized=await wb.xlsx.writeBuffer();
    const reopened=new ExcelJS.Workbook();
    await reopened.xlsx.load(serialized);
    const line=formula(reopened.getWorksheet('01 Deal Summary')!.getCell('B2'));
    expect(line).toContain('Conditional pricing');
    expect(line).toContain('507eacbc');
  });
  it('does not subtract or discount an undefined levered IRR', async () => {
    const wb = await build({ hard_cost_psf: 750, land: 200_000_000, rent_studio: 0, rent_1br: 0, rent_2br: 0, rent_3br: 0 });
    const rows = wb.getWorksheet('12 Checks')!.getRows(8, 55)!;
    const npv = rows.find(row => row.getCell('C').text.startsWith('Project IRR (04)'))!;
    const tie = rows.find(row => row.getCell('C').text === 'Levered IRR, before promote')!;
    expect(formula(npv.getCell('G'))).toMatch(/="n\/a","N\/A",IF\(ABS\(.*NPV/);
    expect(tie.getCell('E').value).toBe('n/a');
    expect(formula(tie.getCell('F'))).toMatch(/"n\/a",.*-E/);
  });
  it('has the reference\'s 19 tabs in its order, with no defined names', async () => {
    const wb = await build();
    expect(wb.getWorksheet('IRR Calculation')?.state).toBe('hidden');
    expect(wb.worksheets.filter(w => w.state === 'visible').map(w => w.name)).toEqual([
      '01 Deal Summary', '02 Audit Findings', '03 Proforma', '04 Returns', '05 Capex & Basis', '06 Tax Sensitivity', '07 Assumptions', '07A Opex Build',
      '08 Rent Roll Audit', '08B Resident Schedule', '09 Rent Comps', '10 T12 Normalization', '11 Pricing', '12 Checks', '13 Month 1 Cash Actuals',
      '13B Month 2 Cash Actuals', '15 Cash Ledger', '16 Historical Performance', '14 Market & Sale Comps',
    ]);
    expect(SHEET_ORDER).toEqual(wb.worksheets.filter(w => w.state === 'visible').map(w => w.name));
    // EXCEL_SAMPLE=path writes this export (the fixture's base case, as the app would download it) for review
    if (process.env.EXCEL_SAMPLE) writeFileSync(process.env.EXCEL_SAMPLE, Buffer.from(await wb.xlsx.writeBuffer()));
    expect(((wb.definedNames as unknown as { model: unknown[] }).model ?? []).length).toBe(0);
  });

  it('puts the reference\'s section blocks and labels at its cells', async () => {
    const wb = await build();
    const v = (sh: string, ref: string) => wb.getWorksheet(sh)!.getCell(ref).value;
    expect(v('01 Deal Summary', 'B1')).toBe('45 VANTAGE WAY  —  DASHBOARD');
    expect(v('01 Deal Summary', 'B5')).toBe('USES');
    expect(v('01 Deal Summary', 'B12')).toBe('Total Uses');
    expect(v('01 Deal Summary', 'B14')).toBe('SOURCES');
    expect(v('01 Deal Summary', 'H5')).toBe('ANNUAL CASH FLOW');
    expect(v('01 Deal Summary', 'H30')).toBe('NET OPERATING INCOME');
    expect(v('01 Deal Summary', 'B43')).toMatch(/^LP RETURNS AND GP ECONOMICS/);
    expect(v('03 Proforma', 'B2')).toMatch(/^PROFORMA/);
    for (const [ref, t] of [['B9', 'A.  LEASE-UP'], ['B16', 'B.  REVENUE'], ['B31', 'C.  OPERATING EXPENSES'], ['B47', 'D.  CAPITAL, DEBT AND FEES'], ['B70', 'E.  EXIT AND EQUITY CASH FLOW'], ['B95', 'G.  FEES TO THE GP'], ['B101', 'H.  RETURNS']]) expect(v('03 Proforma', ref!)).toBe(t);
    expect(v('03 Proforma', 'B17')).toBe('Gross potential rent');
    expect(v('03 Proforma', 'B29')).toBe('EFFECTIVE GROSS INCOME');
    expect(v('03 Proforma', 'B44')).toBe('NET OPERATING INCOME');
    expect(v('03 Proforma', 'G5')).toBe('T0');
    expect(v('03 Proforma', 'H5')).toBe('Y1');
    expect(v('04 Returns', 'B6')).toBe('SOURCES & USES');
    expect(v('04 Returns', 'B13')).toBe('TOTAL USES');
    expect(v('04 Returns', 'B16')).toMatch(/^REQUIRED EQUITY/);
    expect(v('05 Capex & Basis', 'B2')).toBe('CAPITAL BUDGET AND TOTAL PROJECT BASIS');
    expect(v('07 Assumptions', 'B5')).toBe('A.  DEAL');
    expect(v('07 Assumptions', 'G5')).toBe('Basis / source');
    expect(v('07A Opex Build', 'B5')).toBe('A.  DRIVERS');
    expect(v('08 Rent Roll Audit', 'B6')).toBe('1.  UNIT MIX  —  PROJECT');
    expect(v('11 Pricing', 'B15')).toBe('MAXIMUM SUPPORTABLE LAND PRICE');
    expect(v('12 Checks', 'C7')).toBe('Check');
  });

  it('links the tabs with direct cell references the way the reference does', async () => {
    const wb = await build();
    const s01 = wb.getWorksheet('01 Deal Summary')!, s03 = wb.getWorksheet('03 Proforma')!, s07 = wb.getWorksheet('07 Assumptions')!;
    expect(formula(s01.getCell('C6'))).toBe("'04 Returns'!$C$7");
    expect(formula(s01.getCell('C12'))).toBe('SUM(C6:C11)');
    expect(formula(s01.getCell('K30'))).toBe("'03 Proforma'!H$44");
    // NOI = EGI + operating expenses (expenses negative), monthly and annual; month 1 sits right after month 0
    const m1 = monthCol(s03, 1);
    expect(formula(s03.getCell(`${m1}44`))).toBe(`${m1}29+${m1}43`);
    expect(formula(s03.getCell('H44'))).toMatch(/^SUMIFS\(\$[A-Z]+44:\$[A-Z]+44,\$[A-Z]+\$7:\$[A-Z]+\$7,1,\$[A-Z]+\$8:\$[A-Z]+\$8,1\)$/);
    // operating costs are typed on 07A and linked into 07 (green), the proforma reads 07
    const payrollRow = s07.getColumn(2).values.findIndex(x => typeof x === 'string' && x.startsWith('Payroll — admin'));
    expect(formula(s07.getCell(`C${payrollRow}`))).toBe("'07A Opex Build'!$L$25/'07A Opex Build'!$C$6");
    expect(s07.getCell(`C${payrollRow}`).font?.color?.argb).toBe('FF008000');
    expect(formula(s03.getCell(`${m1}32`))).toContain(`'07 Assumptions'!$C$${payrollRow}`);
    // rents are typed on 08 (blue), as the reference types its unit mix there
    const s08 = wb.getWorksheet('08 Rent Roll Audit')!;
    expect(s08.getCell('F9').value).toBe(cases()['Base case'].rent_1br);
    expect(s08.getCell('F9').font?.color?.argb).toBe('FF0000FF');
  });

  it('formats like the reference: Aptos Narrow, black title bar, accounting with negatives in parentheses, panes and widths', async () => {
    const wb = await build();
    expect(ACC).toBe('_(* #,##0_);_(* (#,##0);_(* -??_);_(@_)');
    const s03 = wb.getWorksheet('03 Proforma')!;
    const m1 = monthCol(s03, 1);
    expect(s03.getCell(`${m1}32`).numFmt).toBe(ACC);
    expect(formula(s03.getCell(`${m1}32`))!.startsWith('-')).toBe(true);
    const freeze: Record<string, [number, number] | null> = { '03 Proforma': [2, 7], '05 Capex & Basis': [2, 6], '07 Assumptions': [2, 4], '07A Opex Build': [2, 4], '08B Resident Schedule': [2, 37], '12 Checks': [2, 7], '13B Month 2 Cash Actuals': [2, 7], '15 Cash Ledger': [3, 5] };
    for (const ws of wb.worksheets.filter(w => w.state === 'visible')) {
      const view = ws.views[0] as { state?: string; xSplit?: number; ySplit?: number; zoomScale?: number; showGridLines?: boolean };
      const want = freeze[ws.name] ?? null;
      expect(view.state, ws.name).toBe(want ? 'frozen' : 'normal');
      if (want) expect([view.xSplit, view.ySplit], ws.name).toEqual(want);
      expect(view.zoomScale, ws.name).toBe(ws.name === '03 Proforma' || ws.name === '16 Historical Performance' ? 100 : 115);
      expect(view.showGridLines, ws.name).toBe(true);
      expect(ws.getColumn(1).width, ws.name).toBe(2.5);
      const titleRow = ws.name === '01 Deal Summary' ? 1 : 2;
      const t = ws.getCell(`B${titleRow}`);
      expect((t.fill as { fgColor?: { argb?: string } })?.fgColor?.argb, ws.name).toBe('FF000000');
      expect(t.font?.bold && t.font?.color?.argb === 'FFFFFFFF' && t.font?.size === 11, ws.name).toBe(true);
      ws.eachRow(r => r.eachCell(c => { if (c.value != null) expect(c.font?.name, `${ws.name}!${c.address}`).toBe('Aptos Narrow'); }));
    }
    expect(wb.getWorksheet('07 Assumptions')!.getColumn(2).width).toBe(70);
    expect(wb.getWorksheet('01 Deal Summary')!.getColumn(2).width).toBe(38);
  });

  it('writes the budget line items on 05 as shares of the model\'s hard and soft cost, so the detail ties to 07', async () => {
    const wb = await buildWorkbook({ basis, cases: cases(), current: 'Base case', address: '45 Vantage Way', zoning: 'MUG', planLine: 'Scheme B', fin: VANTAGE_FIN,
      budgetDetail: { source: 'Template', hard: [{ group: 'Site work', line: 'Earthwork', amount: 300, source: 'SOV' }, { group: 'Building', line: 'Plumbing', amount: 700, source: 'SOV' }],
        soft: [{ line: 'Architecture and engineering', amount: 1, source: 'owner budget' }] } });
    const s = wb.getWorksheet('05 Capex & Basis')!;
    const rowOf = (t: string) => s.getColumn(2).values.findIndex(x => typeof x === 'string' && x.trim() === t);
    expect(s.getCell(`G${rowOf('Plumbing')}`).value).toBeCloseTo(0.7, 6);
    expect(formula(s.getCell(`D${rowOf('Plumbing')}`))).toMatch(/^\$D\$\d+\*G\d+$/);
    expect(formula(s.getCell(`E${rowOf('Architecture and engineering')}`))).toMatch(/\*G\d+$/);
  });

  // site audit 12-10, NUM-7: the workbook listed site work inside the vertical split (05 rows 11-18) and again under
  // Separate site construction (rows 39-58)
  const verticalFin: FinancialsResult = { ...VANTAGE_FIN, uses: { ...VANTAGE_FIN.uses, sitework: 792_853 }, budget: [
    { line: 'Building hard cost (vertical; sitework priced separately)', qty: 300000, qty_unit: 'GSF', rate: 152.69, amount: 45_807_000 },
    { line: 'Asphalt paving', amount: 500_000 }, { line: 'Earthwork excavation (cut, placed as fill on site)', amount: 292_853 },
    ...VANTAGE_FIN.budget!.slice(1)] };
  const TPL: BudgetTemplate = { source: { project: 'Reference podium', units: 134, gsf: 115803, document: 'Final draw' }, hard_total: 1000, soft_total: 100,
    hard: [{ group: 'Site work', line: 'Earthwork', amount: 60, share: 0.06 }, { group: 'Site work', line: 'Site Utilities', amount: 40, share: 0.04 },
      { group: 'Building', line: 'Framing & Lumber', amount: 600, share: 0.6 }, { group: 'Building', line: 'Plumbing', amount: 200, share: 0.2 },
      { group: 'GC fee and markups', line: "Contractor's fee", amount: 100, share: 0.1 }],
    soft: [{ line: 'Architecture and engineering', amount: 100, share: 1, source: 'owner budget' }] };
  const col = (s: ExcelJS.Worksheet, c: number) => (s.getColumn(c).values as unknown[]).map(x => (typeof x === 'string' ? x.trim() : x));
  it('with site work priced from the plan, spreads the vertical cost over building and contractor lines only', async () => {
    const vb = buildBasis({ fin: verticalFin, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
    expect(vb.costLedger.basis).toBe('vertical + separate sitework');
    const vals = caseValues(vb, 'Base case'), hard = runModel(vb.program, vals).budget.hard;
    const detail = workbookBudgetDetail(TPL, hard, 1000, {}, true);
    expect(detail.hard.map(h => h.group)).not.toContain('Site work');
    // not a dollar moves: the building trades and the contractor lines carry the whole vertical cost
    expect(detail.hard.reduce((t, h) => t + h.amount, 0)).toBeCloseTo(hard, 4);
    expect(workbookBudgetDetail(TPL, hard, 1000, {}, false).hard.map(h => h.line)).toContain('Earthwork');
    const vcases = Object.fromEntries(CASES.map(c => [c, caseValues(vb, c)])) as Record<(typeof CASES)[number], ModelValues>;
    const ask = { basis: vb, cases: vcases, current: 'Base case' as const, address: '45 Vantage Way', zoning: 'MUG', planLine: 'Scheme B', fin: verticalFin };
    // the workbook drops them too when a caller hands it the whole schedule of values
    const wb = await buildWorkbook({ ...ask, budgetDetail: workbookBudgetDetail(TPL, hard, 1000, {}, false) });
    const s = wb.getWorksheet('05 Capex & Basis')!;
    const labels = col(s, 2), siteRow = labels.indexOf('Separate site construction'), checkRow = labels.findIndex(x => typeof x === 'string' && x.startsWith('Check: line items less the hard cost'));
    expect(siteRow).toBeGreaterThan(checkRow);
    const split = labels.slice(0, siteRow);
    for (const gone of ['Site work', 'Earthwork', 'Site Utilities']) expect(split, gone).not.toContain(gone);
    for (const kept of ['Building', 'Framing & Lumber', 'Plumbing', 'GC fee and markups', "Contractor's fee"]) expect(split, kept).toContain(kept);
    const shares = ['Framing & Lumber', 'Plumbing', "Contractor's fee"].map(l => s.getCell(`G${labels.indexOf(l)}`).value as number);
    expect(shares.reduce((t, x) => t + x, 0)).toBeCloseTo(1, 9);
    expect(shares[1]).toBeCloseTo(0.2 / 0.9, 9);
    // the plan's own site work is still listed once, under Separate site construction
    expect(labels.indexOf('Asphalt paving')).toBeGreaterThan(siteRow);
    expect(s.getCell(`E${siteRow}`).value).toBe(792_853);
  });

  const soffice = [process.env.TEST_SOFFICE, process.env.PP_SOFFICE_PATH, '/usr/bin/soffice', '/usr/bin/libreoffice'].find((p): p is string => !!p && existsSync(p));
  const assumption = (wb: ExcelJS.Workbook, label: string) => {
    const sheet = wb.getWorksheet('07 Assumptions')!;
    const row = sheet.getColumn(2).values.findIndex(v => typeof v === 'string' && v.startsWith(label));
    expect(row, label).toBeGreaterThan(0);
    return sheet.getCell(row, 3);
  };
  it('validates rental assumptions and uses their guarded values in calculations', async () => {
    const wb = await build();
    const p = wb.getWorksheet('03 Proforma')!;
    const c = monthCol(p, 1);
    const checks = wb.getWorksheet('12 Checks')!;
    const status = checks.getCell(checks.getColumn(3).values.findIndex(v => v === 'Rental assumptions are in range'), 7);
    for (const [name, condition, consumer] of [
      ['Exit cap — Base', '>0', wb.getWorksheet('11 Pricing')!.getCell('C8')],
      ['Absorption — net', '>0', assumption(wb, 'Months of active lease-up')],
      ['GP co-invest,', '>=0,<=1', p.getCell(`${c}168`)],
      ['Tier 2 — LP share', '>0,<=1', p.getCell(`${c}88`)],
      ['Tier 3 — LP share', '>=0,<=1', p.getCell(`${c}91`)],
      ['Tax rate per $100', '>=0', assumption(wb, 'SELECTED REAL ESTATE TAX BILL')],
      ['Assessment ratio', '>=0', assumption(wb, 'SELECTED REAL ESTATE TAX BILL')],
      ['Assessor appraisal of the completed project', '>=0', assumption(wb, 'Assessor appraisal — direct cost')],
    ] as const) {
      const input = assumption(wb, name);
      const rules = (ref: string) => `AND(ISNUMBER(${ref}),${condition.split(',').map(bound => ref + bound).join(',')})`;
      expect(input.dataValidation).toMatchObject({ type: 'custom', formulae: [rules(input.address)], errorStyle: 'stop', allowBlank: false });
      const ref = `'07 Assumptions'!$C$${input.row}`;
      const guarded = `IF(${rules(ref)},${ref},NA())`;
      expect(consumer.formula).toContain(guarded);
      expect(status.formula).toContain(guarded);
    }
    expect(wb.getWorksheet('05 Capex & Basis')!.getCell('D8').dataValidation.operator).toBe('greaterThanOrEqual');
  });
  it.runIf(!!soffice)('flags pasted invalid rental assumptions on the dashboard and in the calculations', async () => {
    const wb = await build();
    assumption(wb, 'Exit cap — Base').value = 0;
    assumption(wb, 'Absorption — net').value = 0;
    assumption(wb, 'Tax rate per $100').value = -1;
    assumption(wb, 'GP co-invest,').value = 1.25;
    wb.getWorksheet('05 Capex & Basis')!.getCell('D8').value = -175;
    const dir = mkdtempSync(join(tmpdir(), 'fin5-ranges-'));
    const src = join(dir, 'in.xlsx');
    await wb.xlsx.writeFile(src);
    execFileSync(soffice!, [`-env:UserInstallation=file://${join(dir, 'profile')}`, '--headless', '--norestore', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), src], { timeout: 180000, stdio: 'pipe' });
    const out = new ExcelJS.Workbook();
    await out.xlsx.readFile(join(dir, 'out', 'in.xlsx'));
    expect(out.getWorksheet('01 Deal Summary')!.getCell('B3').result).toMatch(/CHECK INPUTS/);
    expect(out.getWorksheet('12 Checks')!.getCell('G5').result).toBe('FAILS — REVIEW');
    for (const cell of [
      out.getWorksheet('11 Pricing')!.getCell('C8'), assumption(out, 'Months of active lease-up'),
      assumption(out, 'SELECTED REAL ESTATE TAX BILL'), out.getWorksheet('05 Capex & Basis')!.getCell('E8'),
    ]) expect(cell.result).toEqual({ error: '#N/A' });
  }, 240000);
  it.runIf(!!soffice)('recalculated, the vertical split without site work still totals the vertical cost and 12 Checks has no FAIL', async () => {
    const vb = buildBasis({ fin: verticalFin, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
    const o: Partial<ModelValues> = { land: 5_000_000, exit_cap: 0.045 };
    const vcases = Object.fromEntries(CASES.map(c => [c, { ...caseValues(vb, c), ...o }])) as Record<(typeof CASES)[number], ModelValues>;
    const r = runModel(vb.program, vcases['Base case']);
    const wb = await buildWorkbook({ basis: vb, cases: vcases, current: 'Base case', address: '45 Vantage Way', zoning: 'MUG', planLine: 'Scheme B', fin: verticalFin,
      budgetDetail: workbookBudgetDetail(TPL, r.budget.hard, r.budget.soft, {}, true) });
    const dir = mkdtempSync(join(tmpdir(), 'fin5-'));
    writeFileSync(join(dir, 'in.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));
    execFileSync(soffice!, [`-env:UserInstallation=file://${join(dir, 'profile')}`, '--headless', '--norestore', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), join(dir, 'in.xlsx')], { timeout: 180000, stdio: 'pipe' });
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(readFileSync(join(dir, 'out', 'in.xlsx')));
    const res = (c: ExcelJS.Cell) => { const val = c.value as { result?: unknown } | string | number | null; return val && typeof val === 'object' ? val.result : val; };
    const t = out.getWorksheet('12 Checks')!;
    const fails: string[] = [];
    t.eachRow((row, n) => { if (n >= 8 && res(row.getCell(7)) === 'FAIL') fails.push(String(row.getCell(3).value)); });
    expect(fails).toEqual([]);
    expect(res(t.getCell('G5'))).toBe('NO FAILS');
    const s = out.getWorksheet('05 Capex & Basis')!, labels = col(s, 2);
    const E = (label: string) => Number(res(s.getCell(`E${labels.findIndex(x => typeof x === 'string' && x.startsWith(label))}`)) ?? 0); // a formula that recalculates to zero is written without a result
    const lines = ['Framing & Lumber', 'Plumbing', "Contractor's fee"].reduce((sum, l) => sum + E(l), 0);
    expect(Math.abs(lines - r.budget.hard)).toBeLessThan(0.01);
    expect(Math.abs(E('Check: line items less the hard cost'))).toBeLessThan(0.01);
    expect(E('Separate site construction')).toBe(792_853);
    expect(Math.abs(E('Building and site construction subtotal') - (r.budget.hard + 792_853))).toBeLessThan(0.01);
    expect(labels).not.toContain('Earthwork');
  }, 240000);

  it.runIf(!!soffice)('recalculated by a spreadsheet, the formulas reproduce the app (12 Checks has no FAIL)', async () => {
    const o: Partial<ModelValues> = { land: 5_000_000, exit_cap: 0.045, sitework: 792_853 }; // a deal with nonzero sitework and promote, so every tier is exercised
    const wb = await build(o);
    const dir = mkdtempSync(join(tmpdir(), 'fin5-'));
    const src = join(dir, 'in.xlsx');
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    writeFileSync(src, buf);
    execFileSync(soffice!, [`-env:UserInstallation=file://${join(dir, 'profile')}`, '--headless', '--norestore', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), src], { timeout: 180000, stdio: 'pipe' });
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(readFileSync(join(dir, 'out', 'in.xlsx')));
    const t = out.getWorksheet('12 Checks')!;
    const rows: Array<[string, unknown, unknown, unknown]> = [];
    const res = (c: ExcelJS.Cell) => { const val = c.value as { result?: unknown } | string | number | null; return val && typeof val === 'object' ? val.result : val; };
    t.eachRow((row, n) => { if (n >= 8) rows.push([String(row.getCell(3).value ?? ''), res(row.getCell(4)), res(row.getCell(5)), res(row.getCell(7))]); });
    expect(rows.filter(r => r[3] === 'FAIL'), JSON.stringify(rows, null, 1)).toEqual([]);
    expect(rows.filter(r => r[3] === 'PASS').length).toBeGreaterThanOrEqual(28);
    expect(res(t.getCell('G5'))).toBe('NO FAILS');
    const v = { ...caseValues(basis, 'Base case'), ...o };
    const r = runModel(basis.program, v);
    expect(r.waterfall.promote).toBeGreaterThan(0);
    expect(residualLand(basis.program, v).supported).toBe(true);
    // a cost shows in parentheses: the value is negative and the format is the reference's accounting format
    const p = out.getWorksheet('03 Proforma')!;
    const tot = p.getRow(5).values as unknown[];
    const totCol = tot.findIndex(x => typeof x === 'string' && /-yr total$/.test(x));
    expect(res(p.getRow(43).getCell(totCol)) as number).toBeLessThan(0);
  }, 240000);
});

// LIVE-4 / NUM-4: the garage the engine prices (release proforma_garage_delux_2026-12-11) reaches the model and sheet 05
describe('the Excel export, with the garage priced level by level (1023 21st Ave N, recorded 2026-12-11)', () => {
  it('carries the garage in the building line and lists each garage line under it', async () => {
    const gb = buildBasis({ fin: PRICED_553602, src: VANTAGE_SOURCES, drawnUnits: 310, gsf: 306033, stories: 6, stalls: 353 });
    // the model's building (GSF x rate) is the engine's building uses: vertical line plus the garage lines
    expect(Math.round(gb.program.gsf * gb.inputs.hard_cost_psf.value)).toBe(PRICED_553602.uses!.building);
    expect(gb.inputs.hard_cost_psf.source.text).toContain('Building hard cost, garage priced by level below (vertical; sitework priced separately), $60,232,356 (306,033 GSF at $196.82)');
    expect(gb.inputs.hard_cost_psf.source.text).toContain("DELUX's garage ($45.11 / GSF) is taken out of the podium rate ($241.93 / GSF) and priced level by level instead");
    expect(gb.inputs.hard_cost_psf.source.text).toContain('plus structured parking priced by level, $15,118,718');
    expect(gb.inputs.hard_cost_psf.source.text).not.toMatch(/-\$|taken out \(each/);
    expect(gb.costLedger.issues.join(' ')).not.toMatch(/negative|Confirm accounting category/);
    const gcases = Object.fromEntries(CASES.map(c => [c, caseValues(gb, c)])) as Record<(typeof CASES)[number], ModelValues>;
    const wb = await buildWorkbook({ basis: gb, cases: gcases, current: 'Base case', address: '1023 21st Ave N', zoning: 'MUN', planLine: 'Podium', fin: PRICED_553602 });
    const s = wb.getWorksheet('05 Capex & Basis')!;
    const labels = (s.getColumn(2).values as unknown[]).map(x => (typeof x === 'string' ? x.trim() : x));
    const at = (label: string) => labels.findIndex(x => typeof x === 'string' && x.startsWith(label));
    const total = (label: string) => { const v = s.getCell(`E${at(label)}`).value as { formula?: string } | number; return typeof v === 'number' ? v : Number(v.formula); };
    expect(total('Structured parking, level P1')).toBe(7_152_837);
    expect(total('Structured parking, level B1')).toBe(7_965_881);
    // the engine's garage credit is folded into the building line: no negative row, and the memo rows add to the building
    expect(at('Garage inside the building rate')).toBe(-1);
    const residential = at('Building hard cost, garage priced by level below'), garage = at('Structured parking, all levels (memo)');
    expect(s.getCell(`D${residential}`).dataValidation.operator).toBe('greaterThanOrEqual');
    expect(s.getCell(`E${residential}`).formula).toBe(`C${residential}*IF(AND(ISNUMBER(D${residential}),D${residential}>=0),D${residential},NA())`);
    const vertical = gb.program.gsf * Number(s.getCell(`D${residential}`).value);
    expect(vertical).toBeCloseTo(60_232_356, 2);
    expect(s.getCell(`E${garage}`).formula).toBe(`SUM(E${at('Structured parking, level P1')}:E${at('Structured parking, level B1')})`);
    const decks = total('Structured parking, level P1') + total('Structured parking, level B1');
    expect(decks).toBe(15_118_718);
    expect(s.getCell('E8').formula).toBe(`E${residential}+E${garage}`);
    expect(vertical + decks).toBeCloseTo(PRICED_553602.uses!.building!, 2);
    // the basement dig is site work: listed once, under Separate site construction
    expect(at('Earthwork excavation (basement')).toBeGreaterThan(at('Separate site construction'));
    expect(at('Structured parking, level P1')).toBeLessThan(at('Separate site construction'));
  });
});
