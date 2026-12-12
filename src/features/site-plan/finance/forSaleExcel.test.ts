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
const soffice = [process.env.TEST_SOFFICE, process.env.PP_SOFFICE_PATH, '/usr/bin/soffice', '/usr/bin/libreoffice'].find((path): path is string => !!path && existsSync(path));
async function recalc(wb: ExcelJS.Workbook) {
  const dir = mkdtempSync(join(tmpdir(), 'fs-xl-'));
  writeFileSync(join(dir, 'in.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));
  execFileSync(soffice!, [`-env:UserInstallation=file://${join(dir, 'profile')}`, '--headless', '--norestore', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), join(dir, 'in.xlsx')], { timeout: 240000, stdio: 'pipe', env: { ...process.env, MAX_CONCURRENCY: '1', SAL_USE_VCLPLUGIN: 'svp' } });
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
    expect(wb.worksheets.filter(w => w.state === 'visible').map(w => w.name)).toEqual(['01 Deal Summary', '02 Input Sources', '03 Proforma', '04 Returns', '05 Budget & Basis', '07 Assumptions', '10 Sensitivity', '11 Pricing', '12 Tie-Out']);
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
    expect(rows.filter(r => r[1] === 'TIE').length).toBe(28);
    const months = out.getWorksheet('03 Proforma')!;
    expect(months.getCell(25, 4 + 56).result).toBe(0);
    expect(months.getCell(34, 4 + 57).result).toBe(0);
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

it('names one basis for the site work on every sheet: the plan\'s takeoff, or an allowance, never both (site audit 12-10, NUM-6)', async () => {
  const notes = async (fin: typeof HEIMAN_FIN) => {
    const townhomeSpecs = forSaleSpecs(fin, HEIMAN_SRC, 32, 'th');
    const values = Object.fromEntries(townhomeSpecs.map(sp => [sp.key, sp.value])) as unknown as ForSaleValues;
    const wb = await buildForSaleWorkbook({ specs: townhomeSpecs, values, result: runForSale(values), address: '2622 W HEIMAN ST', zoning: null, planLine: '32 townhomes' });
    const found: string[] = [];
    for (const [name, key] of [['05 Budget & Basis', 'Site work'], ['07 Assumptions', 'sitework']] as const) {
      wb.getWorksheet(name)!.eachRow(row => { if (row.getCell(1).value === key) found.push(String(row.getCell(5).value)); });
    }
    wb.getWorksheet('02 Inputs')?.eachRow(row => row.eachCell(c => { if (typeof c.value === 'string' && /takeoff/i.test(c.value)) found.push(c.value); }));
    return found;
  };
  // the engine priced the plan's own quantities: no sheet may call it an allowance, or "the engine's takeoff"
  const itemized = await notes({ ...HEIMAN_FIN, flags: (HEIMAN_FIN.flags ?? []).filter(flag => !/sitework_priced_per_lot/.test(flag)) } as typeof HEIMAN_FIN);
  expect(itemized.length).toBeGreaterThanOrEqual(2);
  for (const note of itemized) { expect(note).toMatch(/From the plan's takeoff/); expect(note).not.toMatch(/allowance|per lot|Engine site takeoff/i); }
  // the engine fell back to its per-lot figure: every sheet says allowance
  const allowance = await notes(HEIMAN_FIN);
  expect(allowance.length).toBeGreaterThanOrEqual(2);
  for (const note of allowance) { expect(note).toMatch(/Allowance per lot, not from the plan's takeoff/); expect(note).not.toMatch(/From the plan's takeoff|Engine site takeoff/); }
});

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

it('publishes drawing evidence separately from underwriting and the stress snapshot', async () => {
  const values = { ...base, home_sf: 2100 };
  const result = runForSale(values);
  const wb = await buildForSaleWorkbook({ specs, values, result, address: '2700 W HEIMAN ST', zoning: 'R6', planLine: 'Pricing 12345678',
    housePricing: { assignedHomes: 1, unassignedHomes: 147, assignedHeatedSf: 1800, homeSf: 2196, allowanceHomeSf: 2200,
      byDesign: [{ designId: 'qa', design: 'Fixture design', version: null, homes: 1, beds: 3, heatedSf: 1800 }] },
  });
  const mix = wb.getWorksheet('06 Home Mix')!;
  expect(mix.getCell('D4').value).toBe(1800);
  expect(mix.getCell('C5').value).toBe(147);
  expect(mix.getCell('D8').formula).toBe('in_home_sf');
  expect(wb.getWorksheet('10 Sensitivity')!.getCell('B4').value).toBe(result.totals.profit);
  expect(wb.getWorksheet('01 Deal Summary')!.getCell('B3').value).toBe('R6 · Pricing 12345678');
});

// 12-12 audit case. These terms are synthetic, separate from the Heiman plan.
const shortTerm: ForSaleValues = {
  ...forSaleCase(specs, { land: 879900 }).values,
  facility: { basis: 'signed', reference: 'synthetic', cap: 30000000, advance: .7, interestReserve: 0, maturityMonth: 12, extensionMonths: 0, extensionFee: 0 },
};

it('stops new borrowing after month 12 and covers the month 13 shortfall with equity', () => {
  const r = runForSale(shortTerm), last = r.months[12]!, next = r.months[13]!;
  expect(r.timeline.lastClosing).toBe(56);
  expect(r.facility?.debtBeyondTerm).toBe(true);
  expect(last.draw).toBeCloseTo(last.spend * .7, 2);
  expect(r.months.slice(13).reduce((sum, m) => sum + m.draw, 0)).toBe(0);
  expect(next.spend).toBeGreaterThan(0);
  expect(next.interest).toBeCloseTo(last.balance * r.rate / 12, 2);
  expect(next.contribution).toBeCloseTo(next.spend + next.interest, 2);
  expect(r.months.reduce((sum, m) => sum + m.draw - m.repay, 0)).toBeCloseTo(0, 2);
  expect(r.returns.profit).toBeCloseTo(r.totals.profit, 2);
});

it('uses editable maturity and extension inputs in the monthly draw formula', async () => {
  const wb = await build(shortTerm);
  const terms = wb.getWorksheet('08 Facility')!;
  expect(terms.getCell('B7').dataValidation).toMatchObject({ type: 'whole', operator: 'greaterThanOrEqual', formulae: [1] });
  expect(terms.getCell('B8').dataValidation).toMatchObject({ type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] });
  expect(terms.getCell('B11').formula).toContain('in_maturity+in_extend');
  expect(wb.getWorksheet('03 Proforma')!.getCell('Q22').formula).toContain('Q$4<=calc_due_month');
});

it.runIf(!!soffice)('flags a pasted fractional maturity instead of showing a paid-off loan', async () => {
  const wb = await build(shortTerm);
  wb.getWorksheet('08 Facility')!.getCell('B7').value = 12.4;
  const out = await recalc(wb);
  expect(out.getWorksheet('08 Facility')!.getCell('B12').result).toEqual({ error: '#N/A' });
  expect(out.getWorksheet('03 Proforma')!.getCell('Q22').result).toEqual({ error: '#N/A' });
  expect(tieRows(out)).toContainEqual(['No draws after facility maturity', 'CHECK']);
}, 180000);

it.runIf(!!soffice)('recalculates monthly funding through payoff for the expiring facility', async () => {
  const result = runForSale(shortTerm);
  const out = await recalc(await build(shortTerm));
  expect(tieRows(out).filter(row => row[1] === 'CHECK')).toEqual([]);
  expect(tieRows(out)).toContainEqual(['No draws after facility maturity', 'TIE']);
  const proforma = out.getWorksheet('03 Proforma')!;
  expect(out.getWorksheet('08 Facility')!.getCell('B12').result).toBeCloseTo(result.months[12]!.balance, 2);
  for (const m of result.months) {
    expect(proforma.getCell(22, 4 + m.m).result).toBeCloseTo(m.draw, 2);
    expect(proforma.getCell(23, 4 + m.m).result).toBeCloseTo(m.interest, 2);
    expect(proforma.getCell(24, 4 + m.m).result).toBeCloseTo(m.repay, 2);
    expect(proforma.getCell(25, 4 + m.m).result).toBeCloseTo(m.balance, 2);
    expect(proforma.getCell(31, 4 + m.m).result).toBeCloseTo(m.contribution, 2);
    expect(proforma.getCell(34, 4 + m.m).result).toBeCloseTo(m.cf, 2);
  }
}, 180000);

it.runIf(!!soffice)('recalculates phased inventory and capped facility from editable inputs', async () => {
  const values: ForSaleValues = { ...base, homes: 6, land: 100000, site_months: 1, sitework: 75000, city_fees: 15000,
    phases: [
      { label: 'Small', homes: 2, heatedSf: 1400, price: 440000, verticalPsf: 165, startMonth: 2, buildMonths: 4, closingLag: 1, startsPerMonth: 2, closesPerMonth: 1, releasePerHome: 120000 },
      { label: 'Large', homes: 4, heatedSf: 1850, price: 580000, verticalPsf: 170, startMonth: 3, buildMonths: 5, closingLag: 2, startsPerMonth: 1.5, closesPerMonth: 1 },
    ],
    facility: { basis: 'modeled', reference: '', cap: 500000, advance: .65, interestReserve: 30000, maturityMonth: 6, extensionMonths: 6, extensionFee: 5000 },
  };
  const s = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, values.homes, 'sf');
  const result = runForSale(values);
  const wb = await buildForSaleWorkbook({ specs: s, values, result, address: 'Phased QA', zoning: 'R6', planLine: '6 drawn lots' });
  const raw = await recalc(wb);
  const issues = tieRows(raw).filter(row => row[1] === 'CHECK');
  expect(issues, JSON.stringify(issues)).toEqual([]);
  const proforma = raw.getWorksheet('03 Proforma')!;
  expect(proforma.getCell(61, 4).result).toBeCloseTo(result.months[0]!.reserveBalance, 2);
  for (const row of result.months) {
    expect(proforma.getCell(25, 4 + row.m).result).toBeCloseTo(row.balance, 2);
    expect(proforma.getCell(34, 4 + row.m).result).toBeCloseTo(row.cf, 2);
  }
  wb.getWorksheet('09 Phase Inputs')!.getCell('E4').value = 475000;
  wb.getWorksheet('08 Facility')!.getCell('B4').value = 450000;
  wb.getWorksheet('08 Facility')!.getCell('B7').value = 5;
  wb.getWorksheet('08 Facility')!.getCell('B8').value = 1;
  const edited = await recalc(wb);
  const next = runForSale({ ...values, phases: values.phases!.map((p, i) => i === 0 ? { ...p, price: 475000 } : p),
    facility: { ...values.facility!, cap: 450000, maturityMonth: 5, extensionMonths: 1 } });
  expect(edited.getWorksheet('03 Proforma')!.getCell('C15').result).toBeCloseTo(next.totals.revenue, 2);
  expect(edited.getWorksheet('03 Proforma')!.getCell(22, 4 + 7).result).toBe(0);
  expect(tieRows(edited)).toContainEqual(['No draws after facility maturity', 'TIE']);
  next.months.forEach(m => {
    expect(edited.getWorksheet('03 Proforma')!.getCell(25, 4 + m.m).result).toBeCloseTo(m.balance, 2);
    expect(edited.getWorksheet('03 Proforma')!.getCell(34, 4 + m.m).result).toBeCloseTo(m.cf, 2);
  });
}, 180000);
