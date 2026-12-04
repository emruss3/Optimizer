import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import type ExcelJS from 'exceljs';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
const downloads: Array<{ wb: ExcelJS.Workbook; fileName: string }> = [];
vi.mock('./excelExport', async actual => ({
  ...(await actual<typeof import('./excelExport')>()),
  downloadWorkbook: async (wb: ExcelJS.Workbook, fileName: string) => { downloads.push({ wb, fileName }); },
}));
import { FinancialsV5, type Overrides } from './FinancialsV5';
import { ForSaleFinancials, forSaleCase, forSaleSpecs, type ForSaleEdits } from './ForSaleFinancials';
import { exportRentalWorkbook, exportForSaleWorkbook } from './exportWorkbook';
import { rentalBasis } from './detailedResult';
import { runForSale } from './forSaleModel';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { HEIMAN_FIN, HEIMAN_SRC } from './__fixtures__/heimanForSale';

afterEach(() => { cleanup(); downloads.length = 0; });

/** every cell of every tab: values and formulas */
const contents = (wb: ExcelJS.Workbook) => JSON.stringify(wb.worksheets.map(ws => [ws.name, ws.getSheetValues()]));

describe('the Excel workbook from Documents is the one the Financials tab exports', () => {
  it('rental: the same tabs, formulas and file name, for the selected case and its edits', async () => {
    const sheet = { units: 272, gsf: 300000, stories: 4, stalls: 400 };
    const overrides: Overrides = { Downside: { hard_cost_psf: 215, exit_cap: 0.0575 }, purchasePrice: 9_000_000, askingPrice: 9_500_000 };
    render(<FinancialsV5 fin={VANTAGE_FIN} ogcFid={659493} address="45 VANTAGE WAY" zoning="MUG" planLine="272 homes" drawnUnits={272} gsf={300000} stories={4} stalls={400}
      sources={{ status: 'done', data: VANTAGE_SOURCES }} current="Downside" onCurrent={() => {}} overrides={overrides} onOverrides={() => {}} />);
    fireEvent.click(screen.getByTestId('fin5-export'));
    await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 20_000 });
    await exportRentalWorkbook({ fin: VANTAGE_FIN, planBasis: rentalBasis(VANTAGE_FIN, VANTAGE_SOURCES, sheet, null), overrides, current: 'Downside', address: '45 VANTAGE WAY', zoning: 'MUG', planLine: '272 homes' });
    expect(downloads).toHaveLength(2);
    const [tab, documents] = downloads;
    expect(documents!.fileName).toBe('45 VANTAGE WAY Proforma - Downside.xlsx');
    expect(documents!.fileName).toBe(tab!.fileName);
    expect(tab!.wb.worksheets.length).toBeGreaterThan(10);
    expect(contents(documents!.wb)).toBe(contents(tab!.wb));
  }, 60_000);

  it('for-sale: the same workbook and file name, with the edits made on the tab', async () => {
    const edits: ForSaleEdits = { vertical_psf: 190, askingPrice: 4_000_000 };
    render(<ForSaleFinancials fin={HEIMAN_FIN} ogcFid={554126} address="2700 W HEIMAN ST" homes={148} kind="sf" planLine="148 lots" sources={{ status: 'done', data: HEIMAN_SRC }} overrides={edits} onOverrides={() => {}} />);
    fireEvent.click(screen.getByTestId('fs-export'));
    await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 20_000 });
    const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 148, 'sf');
    const { values } = forSaleCase(specs, edits);
    await exportForSaleWorkbook({ specs, edits, values, result: runForSale(values), address: '2700 W HEIMAN ST', planLine: '148 lots' });
    const [tab, documents] = downloads;
    expect(documents!.fileName).toBe('2700 W HEIMAN ST For-Sale Proforma.xlsx');
    expect(documents!.fileName).toBe(tab!.fileName);
    expect(contents(documents!.wb)).toBe(contents(tab!.wb));
  }, 60_000);
});
