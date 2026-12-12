import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import type ExcelJS from 'exceljs';
import type { FinancialsResult } from '../api/planFinancials';

// the reference schedule of values as the database returns it: site work, building trades, contractor lines
const TPL = vi.hoisted(() => ({
  source: { project: 'Reference podium', units: 134, gsf: 115803, document: 'Final draw' }, hard_total: 1000, soft_total: 100,
  hard: [{ group: 'Site work', line: 'Earthwork', amount: 60, share: 0.06 }, { group: 'Site work', line: 'Site Utilities', amount: 40, share: 0.04 },
    { group: 'Building', line: 'Framing & Lumber', amount: 600, share: 0.6 }, { group: 'Building', line: 'Plumbing', amount: 200, share: 0.2 },
    { group: 'GC fee and markups', line: "Contractor's fee", amount: 100, share: 0.1 }],
  soft: [{ line: 'Architecture and engineering', amount: 100, share: 1, source: 'owner budget' }],
}));
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: async (fn: string) => (fn === 'fn_mf_budget_template' ? { data: TPL, error: null } : { data: null, error: { message: `${fn} is not part of this test` } }) } }));
const downloads: ExcelJS.Workbook[] = [];
vi.mock('./excelExport', async actual => ({
  ...(await actual<typeof import('./excelExport')>()),
  downloadWorkbook: async (wb: ExcelJS.Workbook) => { downloads.push(wb); },
}));
import { FinancialsV5, type Overrides } from './FinancialsV5';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';

afterEach(() => { cleanup(); downloads.length = 0; });

const HARD = 45_807_000;
const verticalFin: FinancialsResult = { ...VANTAGE_FIN, uses: { ...VANTAGE_FIN.uses, sitework: 792_853 }, budget: [
  { line: 'Building hard cost (vertical; sitework priced separately)', qty: 300000, qty_unit: 'GSF', rate: HARD / 300000, amount: HARD },
  { line: 'Asphalt paving', amount: 500_000 }, { line: 'Earthwork excavation (cut, placed as fill on site)', amount: 292_853 },
  ...VANTAGE_FIN.budget!.slice(1)] };
const tab = (fin: FinancialsResult, overrides: Overrides = {}) => render(<FinancialsV5 fin={fin} ogcFid={659493} address="45 VANTAGE WAY" zoning="MUG" planLine="272 homes" drawnUnits={272} gsf={300000} stories={4} stalls={400}
  sources={{ status: 'done', data: VANTAGE_SOURCES }} current="Base case" onCurrent={() => {}} overrides={overrides} onOverrides={() => {}} />);
const usd = (testid: string) => Number(/\$([\d,]+)/.exec(screen.getByTestId(testid).textContent ?? '')![1]!.replace(/,/g, ''));

// site audit 12-10, NUM-7: "Site work, 8 lines, $8,351,598" inside the vertical split and the plan's own site work again
// under Separate site construction. These run the Financials tab itself, so the card and the workbook it exports are
// both held to the plan's cost basis, not only the pieces they are built from.
describe('site work is listed once on the Development Budget and in the workbook it exports', () => {
  it('an all-in building allowance keeps the reference site work lines', async () => {
    tab(VANTAGE_FIN);
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    await screen.findByTestId('fin5-budget-detail');
    expect(screen.getByTestId('fin5-bd-site')).toBeTruthy();
    expect(screen.getByTestId('fin5-budget-detail').textContent).not.toContain('site work lines are left out');
  });

  it('also ignores a case-specific site line from an older all-in plan when the site is priced separately', async () => {
    tab(verticalFin, { budgetLinesByCase: { 'Base case': { 'hard:Site work:Earthwork': { amount: 900000, share: 0.06 } } } });
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    await screen.findByTestId('fin5-budget-detail');
    expect(screen.queryByTestId('fin5-bd-site')).toBeNull();
    expect(screen.queryByTestId('fin5-reset-hard_cost_psf')).toBeNull();
    expect(Math.abs(usd('fin5-bd-building') + usd('fin5-bd-gc') - HARD)).toBeLessThanOrEqual(1);
  });

  it('a vertical rate with site work on its own line drops them; edits hold and no dollar moves', async () => {
    // one edit on a building trade, and one made to a site work line before those lines were dropped
    const overrides: Overrides = { budgetLines: { 'hard:Building:Plumbing': 9_000_000, 'hard:Site work:Earthwork': 900_000 } };
    tab(verticalFin, overrides);
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    await screen.findByTestId('fin5-budget-detail');
    expect(screen.queryByTestId('fin5-bd-site')).toBeNull();
    expect(screen.getByTestId('fin5-budget-detail').textContent).toContain('site work lines are left out');
    expect(Math.abs(usd('fin5-bd-building') + usd('fin5-bd-gc') - HARD)).toBeLessThanOrEqual(1);
    // the plan's own site work is still there, once
    expect(screen.getByTestId('fin5-sitework').textContent).toContain('Asphalt paving');

    fireEvent.click(screen.getByTestId('fin5-export'));
    await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 20_000 });
    const s = downloads[0]!.getWorksheet('05 Capex & Basis')!;
    const labels = (s.getColumn(2).values as unknown[]).map(x => (typeof x === 'string' ? x.trim() : x));
    const siteRow = labels.indexOf('Separate site construction');
    for (const gone of ['Site work', 'Earthwork', 'Site Utilities']) expect(labels.slice(0, siteRow), gone).not.toContain(gone);
    // and the sheet says so, since its shares are no longer those of the whole reference schedule
    expect(labels.slice(0, siteRow).some(x => typeof x === 'string' && x.includes('its site work lines left out'))).toBe(true);
    const share = (l: string) => {
      const formula = s.getCell(`G${labels.indexOf(l)}`).formula;
      const fixed = l === 'Plumbing';
      expect(formula).toContain(fixed ? 'MIN(1,9000000/(E8))' : 'MAX(0,1-9000000/(E8))');
      const fraction = Number(formula.match(/\*([\d.]+),0\)$/)?.[1]);
      return (fixed ? 9_000_000 / HARD : 1 - 9_000_000 / HARD) * fraction;
    };
    // the edited trade keeps its dollars; the other two share the rest 0.6 : 0.1
    expect(share('Plumbing') * HARD).toBeCloseTo(9_000_000, 4);
    expect(share('Framing & Lumber') * HARD).toBeCloseTo((HARD - 9_000_000) * 6 / 7, 4);
    expect(share('Plumbing') + share('Framing & Lumber') + share("Contractor's fee")).toBeCloseTo(1, 9);
    expect(s.getCell(`E${siteRow}`).value).toBe(792_853);
    expect(labels.indexOf('Asphalt paving')).toBeGreaterThan(siteRow);
  }, 60_000);
});
