import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { buildForSaleWorkbook } from './forSaleExcel';
import { forSaleCase, forSaleSpecs } from './ForSaleFinancials';
import { runForSale, type ForSaleValues } from './forSaleModel';
import { PURE_LINK } from './excelExport';
import { HEIMAN_FIN, HEIMAN_SRC } from './__fixtures__/heimanForSale';

const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 148, 'sf');
const base = Object.fromEntries(specs.map(s => [s.key, s.value])) as unknown as ForSaleValues;
const build = (o: Partial<ForSaleValues> = {}) => { const values = { ...base, ...o }; return buildForSaleWorkbook({ specs, values, result: runForSale(values), address: '2700 W HEIMAN ST', zoning: 'R6', planLine: '148 lots' }); };
const soffice = ['/usr/bin/soffice', '/usr/bin/libreoffice'].find(existsSync);
async function recalc(wb: ExcelJS.Workbook) {
  const dir = mkdtempSync(join(tmpdir(), 'fs-xl-'));
  writeFileSync(join(dir, 'in.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));
  execFileSync(soffice!, ['--headless', '--calc', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), join(dir, 'in.xlsx')], { timeout: 240000, stdio: 'pipe' });
  const out = new ExcelJS.Workbook(); await out.xlsx.load(readFileSync(join(dir, 'out', 'in.xlsx'))); return out;
}
const tieRows = (out: ExcelJS.Workbook) => {
  const rows: Array<[string, unknown]> = [];
  out.getWorksheet('12 Tie-Out')!.eachRow((row, n) => { if (n >= 4) rows.push([String(row.getCell(1).value ?? ''), (row.getCell(5).value as { result?: unknown })?.result]); });
  return rows;
};

describe('the for-sale Excel export', () => {
  it('rules out an NPV tie-out only when no numeric IRR exists', async () => {
    const wb = await build({ price_per_home: 100 });
    const s = wb.getWorksheet('12 Tie-Out')!;
    const npv = s.getRows(1, 35)!.find(row => row.getCell('A').text.startsWith('IRR on 04'))!;
    expect(npv.getCell('E').formula).toContain('IF(ret_irr="n/a","N/A",IF(ABS(calc_irr_check)<1');
  });
  it('has the firm\'s tab format with every input named and sourced on 07 Assumptions', async () => {
    const wb = await build();
    expect(wb.getWorksheet('IRR Calculation')?.state).toBe('hidden');
    expect(wb.worksheets.filter(w => w.state === 'visible').map(w => w.name)).toEqual(['01 Deal Summary', '02 Input Sources', '03 Proforma', '04 Returns', '05 Budget & Basis', '07 Assumptions', '11 Pricing', '12 Tie-Out']);
    const names = (wb.definedNames as unknown as { model: Array<{ name: string }> }).model.map(n => n.name);
    for (const s of specs) expect(names, s.key).toContain(`in_${s.key}`);
    const issues: string[] = [];
    for (const ws of wb.worksheets.filter(w => w.state === 'visible')) {
      const v = ws.views[0] as { showGridLines?: boolean; zoomScale?: number; state?: string };
      if (v?.showGridLines !== false || v?.state !== 'frozen' || v?.zoomScale !== (ws.name === '03 Proforma' ? 100 : 115)) issues.push(`${ws.name}: view`);
      ws.eachRow(row => row.eachCell(c => {
        if (c.value != null && c.font?.name !== 'Aptos Narrow') issues.push(`${ws.name}!${c.address} font`);
        const val = c.value as unknown, col = c.font?.color?.argb;
        const fx = val && typeof val === 'object' && 'formula' in (val as object) ? String((val as { formula: string }).formula) : null;
        if (fx && PURE_LINK.test(fx.trim()) && col !== 'FF008000') issues.push(`${ws.name}!${c.address} link not green`);
        if (!fx && typeof val === 'number' && Number(c.row) > 3 && col !== 'FF0000FF') issues.push(`${ws.name}!${c.address} input not blue`);
      }));
    }
    expect(issues.slice(0, 10)).toEqual([]);
  });

  it.runIf(!!soffice)('recalculated by a spreadsheet, the formulas reproduce the app: 0 tie-out failures, no error values', async () => {
    const out = await recalc(await build());
    const rows = tieRows(out);
    expect(rows.filter(r => r[1] === 'CHECK'), JSON.stringify(rows, null, 1)).toEqual([]);
    expect(rows.filter(r => r[1] === 'TIE').length).toBe(21);
    const errs: string[] = [];
    for (const ws of out.worksheets) ws.eachRow(row => row.eachCell(c => { const res = (c.value as { result?: unknown } | null)?.result as { error?: string } | undefined; if (res && typeof res === 'object' && 'error' in res) errs.push(`${ws.name}!${c.address}`); }));
    expect(errs.slice(0, 10)).toEqual([]);
  }, 300000);

  it.runIf(!!soffice)('still ties with cost and price growth and a sales pace slower than starts', async () => {
    const out = await recalc(await build({ price_growth: 0.03, cost_growth: 0.04, sales_per_month: 3, starts_per_month: 4.5 }));
    const rows = tieRows(out);
    expect(rows.filter(r => r[1] === 'CHECK'), JSON.stringify(rows, null, 1)).toEqual([]);
  }, 300000);
});

it.runIf(!!soffice)('updates the supported bid when absorption is edited in the Delk workbook', async () => {
  const delkSpecs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 6, 'sf');
  const { values } = forSaleCase(delkSpecs, { home_sf: 2110, price_per_home: 605570, sitework: 234584, city_fees: 46793, soft_pct: 0.09766 });
  const wb = await buildForSaleWorkbook({ address: 'Delk', zoning: null, planLine: null, specs: delkSpecs, values, result: runForSale(values) });
  const assumptions = wb.getWorksheet('07 Assumptions')!;
  const row = assumptions.getColumn(1).values.findIndex(key => key === 'sales_per_month');
  assumptions.getCell(row, 3).value = 1;
  const recalculated = await recalc(wb);
  expect((recalculated.getWorksheet('11 Pricing')!.getCell('B7').value as { result: number }).result).toBe(31328);
}, 300000);

function houseWorkbook(lag: number) {
  const houseSpecs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 1, 'sf');
  const { values } = forSaleCase(houseSpecs, { land: 75000, askingPrice: 85000, home_sf: 2110,
    vertical_psf: 175.93, price_per_home: 605570, sitework: 25000, city_fees: 8000,
    site_months: 1, build_months: 7, sale_lag_months: lag, gc_sitework_share: 0.5,
    price_growth: 0.035, cost_growth: 0.02 });
  const result = runForSale(values);
  return { values, result, workbook: buildForSaleWorkbook({ specs: houseSpecs, values, result,
    address: 'House fixture', askingPrice: 85000, zoning: null, planLine: 'One house' }) };
}

it('prints the single-house decision and exports live price, closing and construction stresses', async () => {
  const sheet = (await houseWorkbook(1).workbook).getWorksheet('01 Deal Summary')!;
  expect(sheet.pageSetup.printArea).toMatch(/^A1:B\d+$/);
  for (const label of ['Profit with resale down 5%', 'Profit with closing 3 months later', 'Profit with direct build cost up 10%']) {
    const row = sheet.getColumn(1).values.findIndex(value => value === label);
    expect(sheet.getCell(row, 2).formula).toContain('in_price_per_home');
  }
});

it.runIf(!!soffice).each([0, 1])('ties each single-house stress to monthly cash flows with sale lag %i', async lag => {
  const { values, result, workbook } = houseWorkbook(lag);
  const sheet = (await recalc(await workbook)).getWorksheet('01 Deal Summary')!;
  const checks = [
    ['Profit with resale down 5%', runForSale({ ...values, price_per_home: values.price_per_home * 0.95 }).totals.profit],
    ['Profit with closing 3 months later', runForSale({ ...values, sale_lag_months: lag + 3 }).totals.profit],
    ['Profit with direct build cost up 10%', runForSale({ ...values, vertical_psf: values.vertical_psf * 1.10 }).totals.profit],
    ['Break-even gross resale at closing', result.totals.totalCost / (1 - values.selling_cost_pct)],
  ] as const;
  for (const [label, expected] of checks) {
    const row = sheet.getColumn(1).values.findIndex(value => value === label);
    expect(sheet.getCell(row, 2).result, label).toBeCloseTo(expected, 2);
  }
}, 300000);
