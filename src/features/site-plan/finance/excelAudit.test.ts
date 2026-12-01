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

const soffice = ['/usr/bin/soffice', '/usr/bin/libreoffice'].find(existsSync);
// the firm's format (multifamily-underwriting skill): Aptos Narrow 10, black title bar, no gridlines, frozen panes, zoom 115 (03 at 100),
// blue typed inputs, black formulas, green cross-tab links; and no error value anywhere once a spreadsheet recalculates
it.runIf(!!soffice)('every tab follows the format and recalculates without an error value', async () => {
  const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
  const cases = Object.fromEntries(CASES.map(c => [c, { ...caseValues(basis, c), land: 5e6, exit_cap: 0.045 }])) as never;
  const wb = await buildWorkbook({ basis, cases, current: 'Base case', address: '45 Vantage Way', zoning: 'MUG', planLine: null, fin: VANTAGE_FIN });
  const issues: string[] = [];
  for (const ws of wb.worksheets) {
    const v = ws.views[0] as { showGridLines?: boolean; zoomScale?: number; state?: string };
    if (v?.showGridLines !== false) issues.push(`${ws.name}: gridlines on`);
    const wantZoom = ws.name === '03 Proforma' ? 100 : 115;
    if (v?.zoomScale !== wantZoom) issues.push(`${ws.name}: zoom ${v?.zoomScale}`);
    if (v?.state !== 'frozen') issues.push(`${ws.name}: no freeze panes`);
    const t = ws.getCell('A1');
    if ((t.fill as { fgColor?: { argb?: string } })?.fgColor?.argb !== 'FF000000' || t.font?.bold !== true || t.font?.color?.argb !== 'FFFFFFFF') issues.push(`${ws.name}: title bar`);
    let wrongFont = 0, linkNotGreen = 0, inputNotBlue = 0, formulaColored = 0, ex: string[] = [];
    ws.eachRow(row => row.eachCell(c => {
      if (c.font?.name && c.font.name !== 'Aptos Narrow') wrongFont++;
      if (!c.font?.name && c.value != null) wrongFont++;
      const val = c.value as unknown;
      const f = val && typeof val === 'object' && 'formula' in (val as object) ? String((val as { formula: string }).formula) : null;
      const col = c.font?.color?.argb;
      if (f) {
        const pureLink = /^(('[^']+'|[A-Za-z0-9_ ]+)!\$?[A-Z]+\$?\d+|[a-z]+_[a-z0-9_]+)$/.test(f.trim());
        if (pureLink && col !== 'FF008000') { linkNotGreen++; if (ex.length < 3) ex.push(`${c.address}=${f}`); }
        if (!pureLink && col && col !== 'FF000000') formulaColored++;
      } else if (typeof val === 'number' && Number(c.row) > 3 && col !== 'FF0000FF' && col !== 'FF008000') inputNotBlue++;
    }));
    if (wrongFont) issues.push(`${ws.name}: ${wrongFont} cells not Aptos Narrow`);
    if (linkNotGreen) issues.push(`${ws.name}: ${linkNotGreen} pure links not green (${ex.join(', ')})`);
    if (formulaColored) issues.push(`${ws.name}: ${formulaColored} calculations not black`);
    if (inputNotBlue) issues.push(`${ws.name}: ${inputNotBlue} typed numbers not blue`);
  }
  // function: recalc and scan for error values
  const dir = mkdtempSync(join(tmpdir(), 'xa-'));
  writeFileSync(join(dir, 'in.xlsx'), Buffer.from(await wb.xlsx.writeBuffer()));
  execFileSync(soffice!, ['--headless', '--calc', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), join(dir, 'in.xlsx')], { stdio: 'pipe', timeout: 180000 });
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
