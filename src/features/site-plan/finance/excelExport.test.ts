import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { buildWorkbook } from './excelExport';
import { buildBasis, caseValues, CASES } from './inputs';
import { runModel, residualLand, type ModelValues } from './devModel';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';

const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
const cases = (o: Partial<ModelValues> = {}) => Object.fromEntries(CASES.map(c => [c, { ...caseValues(basis, c), ...o }])) as Record<(typeof CASES)[number], ModelValues>;
const build = (o: Partial<ModelValues> = {}) => buildWorkbook({ basis, cases: cases(o), current: 'Base case', address: '45 Vantage Way', zoning: 'MUG', planLine: 'Scheme B', fin: VANTAGE_FIN });

describe('the Excel export', () => {
  it('has the 17-tab format adapted for a development, with every input named on 07 Assumptions', async () => {
    const wb = await build();
    expect(wb.worksheets.map(w => w.name)).toEqual(['01 Deal Summary', '02 Input Sources', '03 Proforma', '04 Returns', '05 Budget & Basis', '06 Tax Sensitivity', '07 Assumptions', '07A Opex Build', '09 Rent Comps', '11 Pricing', '12 Tie-Out', '13 Debt Sizing', '14 Market Comps']);
    const names = (wb.definedNames as unknown as { model: Array<{ name: string }> }).model.map(n => n.name);
    for (const k of Object.keys(basis.inputs)) expect(names, k).toContain(`in_${k}`);
    // the input cells are blue and typed; the proforma is formulas
    const a = wb.getWorksheet('07 Assumptions')!;
    const landRow = a.getColumn(1).values.findIndex(x => x === 'land');
    expect(a.getCell(`C${landRow}`).value).toBe(19747033);
    expect(a.getCell(`C${landRow}`).font?.color?.argb).toBe('FF0000FF');
    expect(a.getCell(`G${landRow}`).value).toContain('assessed value');
    const p = wb.getWorksheet('03 Proforma')!;
    expect((p.getCell('P22').value as { formula: string }).formula).toBe('P17-P18-P19-P20-P21');
  });

  it('writes the budget line items on 05 as shares of calc_hard and calc_soft, so the detail ties to the model', async () => {
    const wb = await buildWorkbook({ basis, cases: cases(), current: 'Base case', address: '45 Vantage Way', zoning: 'MUG', planLine: 'Scheme B', fin: VANTAGE_FIN,
      budgetDetail: { source: 'DELUX WeHo', hard: [{ group: 'Site work', line: 'Earthwork', amount: 300, source: 'SOV' }, { group: 'Building', line: 'Plumbing', amount: 700, source: 'SOV' }],
        soft: [{ line: 'Architecture and engineering', amount: 1, source: 'owner budget' }] } });
    const s = wb.getWorksheet('05 Budget & Basis')!;
    const cells: Array<{ v: unknown; addr: string }> = [];
    s.eachRow(r => r.eachCell(c => cells.push({ v: c.value, addr: c.address })));
    const at = (txt: string) => cells.find(c => typeof c.v === 'string' && (c.v as string).trim() === txt)!.addr;
    const row = (txt: string) => Number(at(txt).replace(/^[A-Z]+/, ''));
    expect(cells.some(c => typeof c.v === 'string' && (c.v as string).startsWith('Hard cost detail'))).toBe(true);
    expect(s.getCell(`D${row('Plumbing')}`).value).toBeCloseTo(0.7, 6);
    expect((s.getCell(`B${row('Plumbing')}`).value as { formula: string }).formula).toBe(`calc_hard*D${row('Plumbing')}`);
    expect((s.getCell(`B${row('Architecture and engineering')}`).value as { formula: string }).formula).toBe(`calc_soft*D${row('Architecture and engineering')}`);
  });

  const soffice = ['/usr/bin/soffice', '/usr/bin/libreoffice'].find(existsSync);
  it.runIf(!!soffice)('recalculated by a spreadsheet, the formulas reproduce the app (12 Tie-Out has no failures)', async () => {
    const o: Partial<ModelValues> = { land: 5_000_000, exit_cap: 0.045 }; // a deal with promote, so every tier is exercised
    const wb = await build(o);
    const dir = mkdtempSync(join(tmpdir(), 'fin5-'));
    const src = join(dir, 'in.xlsx');
    writeFileSync(src, Buffer.from(await wb.xlsx.writeBuffer()));
    execFileSync(soffice!, ['--headless', '--calc', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), src], { timeout: 180000, stdio: 'pipe' });
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(readFileSync(join(dir, 'out', 'in.xlsx')));
    const t = out.getWorksheet('12 Tie-Out')!;
    const rows: Array<[string, unknown, unknown, unknown]> = [];
    t.eachRow((row, i) => { if (i >= 4) rows.push([String(row.getCell(1).value ?? ''), (row.getCell(2).value as number), (row.getCell(3).value as { result?: unknown })?.result, (row.getCell(5).value as { result?: unknown })?.result]); });
    const failures = rows.find(r => r[0].startsWith('Failures'));
    expect(rows.filter(r => r[3] === 'CHECK'), JSON.stringify(rows, null, 1)).toEqual([]);
    // a spreadsheet stores a zero count without a cached value; no row reads CHECK (above), so the count is 0
    expect(failures?.[3] ?? 0).toBe(0);
    expect(rows.filter(r => r[3] === 'TIE').length).toBe(20);
    const v = { ...caseValues(basis, 'Base case'), ...o };
    const r = runModel(basis.program, v);
    expect(r.waterfall.promote).toBeGreaterThan(0);
    expect(residualLand(basis.program, v).supported).toBe(true);
  }, 240000);
});
