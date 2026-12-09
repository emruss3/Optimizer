import { it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { buildWorkbook } from './excelExport';
import { buildBasis, caseValues, CASES } from './inputs';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';

const soffice = [process.env.TEST_SOFFICE, process.env.PP_SOFFICE_PATH, '/usr/bin/soffice', '/usr/bin/libreoffice'].find((p): p is string => !!p && existsSync(p));
// the owner's reference format (docs/progress/2026-12-04-excel-format-inventory.md): blue typed inputs, black formulas,
// green links to another tab (01 Deal Summary shows its links black); and no error value anywhere once a spreadsheet recalculates
it.runIf(!!soffice)('every tab follows the colour rules and recalculates without an error value', async () => {
  const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
  const cases = Object.fromEntries(CASES.map(c => [c, { ...caseValues(basis, c), land: 5e6, exit_cap: 0.045 }])) as never;
  const wb = await buildWorkbook({ basis, cases, current: 'Base case', address: '45 Vantage Way', zoning: 'MUG', planLine: null, fin: VANTAGE_FIN });
  const issues: string[] = [];
  for (const ws of wb.worksheets) {
    let linkNotGreen = 0, inputNotBlue = 0, formulaColored = 0;
    const ex: string[] = [];
    ws.eachRow(row => row.eachCell(c => {
      const val = c.value as unknown;
      const f = val && typeof val === 'object' && 'formula' in (val as object) ? String((val as { formula: string }).formula) : null;
      const col = c.font?.color?.argb;
      if (f) {
        const m = /^'([^']+)'!\$?[A-Z]+\$?\d+$/.exec(f.trim());
        const pureLink = !!m && m[1] !== ws.name;
        if (pureLink && ws.name !== '01 Deal Summary' && col !== 'FF008000') { linkNotGreen++; if (ex.length < 3) ex.push(`${c.address}=${f}`); }
        if (!pureLink && col && col !== 'FF000000' && col !== 'FF008000' && col !== 'FF808080') formulaColored++;
      } else if (typeof val === 'number' && Number(c.row) > 6 && col !== 'FF0000FF' && col !== 'FF808080') inputNotBlue++;
    }));
    if (linkNotGreen) issues.push(`${ws.name}: ${linkNotGreen} pure links not green (${ex.join(', ')})`);
    if (formulaColored) issues.push(`${ws.name}: ${formulaColored} calculations coloured as inputs`);
    if (inputNotBlue) issues.push(`${ws.name}: ${inputNotBlue} typed numbers not blue`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'xa-'));
  writeFileSync(join(dir, 'in.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));
  execFileSync(soffice!, [`-env:UserInstallation=file://${join(dir, 'profile')}`, '--headless', '--norestore', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), join(dir, 'in.xlsx')], { stdio: 'pipe', timeout: 180000 });
  const out = new ExcelJS.Workbook(); await out.xlsx.load(readFileSync(join(dir, 'out', 'in.xlsx')));
  for (const ws of out.worksheets) {
    let errs = 0; const ex: string[] = [];
    ws.eachRow(row => row.eachCell(c => {
      const r = (c.value as { result?: unknown } | null)?.result as { error?: string } | undefined;
      if (r && typeof r === 'object' && 'error' in r) { errs++; if (ex.length < 4) ex.push(`${c.address}:${r.error}`); }
    }));
    if (errs) issues.push(`${ws.name}: ${errs} error values after recalc (${ex.join(', ')})`);
  }
  expect(issues).toEqual([]);
}, 300000);
