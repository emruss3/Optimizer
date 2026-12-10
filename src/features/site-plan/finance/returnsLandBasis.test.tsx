/**
 * Site audit 12-10, NUM-2: on 1023 21st Ave N the headline yield and IRR assumed $0 land while the engine's panel on
 * the same page carried $27.25M, and only the Financials tab said which. One helper names the land basis a set of
 * returns uses, and every surface that shows returns carries its words.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import type ExcelJS from 'exceljs';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
const downloads: ExcelJS.Workbook[] = [];
vi.mock('./excelExport', async actual => ({
  ...(await actual<typeof import('./excelExport')>()),
  downloadWorkbook: async (wb: ExcelJS.Workbook) => { downloads.push(wb); },
}));
import { returnsLandBasis, returnsLandClause } from './supportedLand';
import { FinancialsV5 } from './FinancialsV5';
import { rentalBasis, rentalHeadline, forSaleHeadline, type DetailedHeadline } from './detailedResult';
import { LandAcquisition } from './LandAcquisition';
import { exportRentalWorkbook, exportForSaleWorkbook } from './exportWorkbook';
import { forSaleCase, forSaleSpecs } from './ForSaleFinancials';
import { runForSale } from './forSaleModel';
import KpiStrip from '../ui/KpiStrip';
import FinancialImpact from '../ui/FinancialImpact';
import { FinancialsPanel } from '../ui/FinancialsPanel';
import { FinancialsPage, OverviewPage } from '../ui/ProjectPages';
import type { FinancialsResult } from '../api/planFinancials';
import type { SiteMetrics } from '../../../engine/types';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { HEIMAN_FIN, HEIMAN_SRC } from './__fixtures__/heimanForSale';

afterEach(() => { cleanup(); downloads.length = 0; });

const ZERO = 'at $0 land', PAID = 'with $27.25M land';
const sheet = { units: 272, gsf: 300000, stories: 4, stalls: 400 };
const basis = rentalBasis(VANTAGE_FIN, VANTAGE_SOURCES, sheet, null);
/** the detailed model's headline at a locked purchase price */
const headline = (land: number): DetailedHeadline => rentalHeadline(basis, 'Base case', { purchasePrice: land });
/** the engine's run with a land cost of its own */
const engine = (land: number): FinancialsResult => ({ ...VANTAGE_FIN, uses: { ...VANTAGE_FIN.uses, land } });
const noop = () => {};

describe('the land basis of a set of returns', () => {
  it('says $0 land, or the land amount', () => {
    expect(returnsLandBasis(0)).toBe(ZERO);
    expect(returnsLandBasis(27_250_000)).toBe(PAID);
    expect(returnsLandBasis(2_038_072)).toBe('with $2.04M land');
    expect(returnsLandBasis(960_000)).toBe('with $960,000 land');
    expect(returnsLandBasis(null)).toBeNull();
    expect(returnsLandBasis(undefined)).toBeNull();
    expect(returnsLandBasis(NaN)).toBeNull();
  });

  it('a workbook or deck line carries the same words, and never the word "null" for an unknown land figure', () => {
    expect(returnsLandClause(0)).toBe(`; returns ${ZERO}`);
    expect(returnsLandClause(27_250_000)).toBe(`; returns ${PAID}`);
    expect(returnsLandClause(undefined)).toBe('');
    expect(returnsLandClause(NaN)).toBe('');
  });

  it('the detailed headline carries the land its returns ran on: zero when no bid is supported', () => {
    const unsupported = rentalHeadline(basis, 'Base case', { 'Base case': { hard_cost_psf: 900 } });
    expect(unsupported.residualLand).toBeNull();
    expect(unsupported.land).toBe(0);
    expect(headline(27_250_000).land).toBe(27_250_000);
    const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 148, 'sf');
    expect(forSaleHeadline(forSaleCase(specs, { land: 2_000_000 }).values).land).toBe(2_000_000);
  });
});

describe('every surface that shows returns names their land basis', () => {
  it('KPI strip', () => {
    const metrics = { totalBuiltSF: 100000, siteCoveragePct: 25, achievedFAR: 1, parkingRatio: 1.5, openSpacePct: 40, totalUnits: 80, stallsProvided: 120, stallsRequired: 120, violations: [], zoningCompliant: true } as unknown as SiteMetrics;
    for (const [land, label] of [[0, ZERO], [27_250_000, PAID]] as const) {
      render(<KpiStrip metrics={metrics} investment={null} proforma={{ yieldOnCost: 0.0606, model: 'detailed monthly model', landBasis: returnsLandBasis(land) }} />);
      expect(screen.getByTestId('kpi-proforma-yoc').textContent).toContain(`Yield on cost · proforma · ${label}`);
      cleanup();
    }
  });

  it('Financial impact, on the detailed model and on the engine\'s preliminary estimate', () => {
    const props = { baseline: { status: 'none' as const, why: 'x' }, baselineMeta: null, drawnUnits: 272, revision: 'r1', openChecks: 0, collapsed: false, onToggle: noop, onPrice: noop, onOpenProforma: noop, onViewChecks: noop };
    for (const [land, label] of [[0, ZERO], [27_250_000, PAID]] as const) {
      render(<FinancialImpact {...props} state={{ status: 'done', result: engine(5) }} detailed={headline(land)} />);
      expect(screen.getByTestId('financial-impact-land-basis').textContent).toBe(`Returns ${label}`);
      cleanup();
      render(<FinancialImpact {...props} state={{ status: 'done', result: engine(land) }} />);
      expect(screen.getByTestId('financial-impact-land-basis').textContent).toBe(`Returns ${label}`);
      cleanup();
    }
  });

  it('Overview, on the detailed model and on the engine\'s preliminary estimate', () => {
    const page = (detailed: DetailedHeadline | null, result: FinancialsResult) => render(<OverviewPage address="x" planSvg={null} headline={null} planState={{ state: 'none' }} findings={[]}
      impact={{ status: 'done', result }} assumptions="5-year hold" renders={{ massing: false, finalRender: false, still: { status: 'idle' } }} onGo={noop} onPrice={noop} detailed={detailed} />);
    for (const [land, label] of [[0, ZERO], [27_250_000, PAID]] as const) {
      page(headline(land), engine(5));
      expect(screen.getByTestId('overview-fin-land-basis').textContent).toBe(`Returns ${label}`);
      cleanup();
      page(null, engine(land));
      expect(screen.getByTestId('overview-fin-land-basis').textContent).toBe(`Returns ${label}`);
      cleanup();
    }
  });

  it('the Financials tab\'s land block', () => {
    for (const [land, label] of [[0, ZERO], [27_250_000, PAID]] as const) {
      render(<LandAcquisition limit={land || null} target="1.20× value / cost target" price={land} locked={false} homes={272} onAsk={noop} onLock={noop} onReset={noop} />);
      expect(screen.getByTestId('land-returns-basis').textContent).toBe(`Returns shown ${label}.`);
      cleanup();
    }
  });

  it('the Financials tab\'s headline row, on a sub-tab that does not show the land block', () => {
    // a target no plan reaches leaves no supported bid, so the case runs on $0 land and still has an IRR to label
    for (const [overrides, label] of [[{ 'Base case': { target_value_to_cost: 9 } }, ZERO], [{ purchasePrice: 27_250_000 }, PAID]] as const) {
      render(<FinancialsV5 fin={VANTAGE_FIN} ogcFid={659493} address="x" drawnUnits={272} gsf={300000} stories={4} stalls={400}
        sources={{ status: 'done', data: VANTAGE_SOURCES }} current="Base case" onCurrent={noop} overrides={overrides} onOverrides={noop} tab="Development Budget" onTab={noop} />);
      expect(screen.queryByTestId('land-returns-basis')).toBeNull();
      const note = (kpi: string) => within(screen.getByTestId('fin5-kpis')).getByText(kpi).parentElement!.lastElementChild!.textContent;
      expect(note('Yield on cost')).toBe(`Stabilized NOI / total cost · ${label}`);
      expect(note('Levered IRR')).toContain(`before promote · ${label}`);
      cleanup();
    }
  });

  it('the dock\'s engine panel and the engine\'s Financials page', () => {
    for (const [land, label] of [[0, ZERO], [27_250_000, PAID]] as const) {
      render(<FinancialsPanel state={{ status: 'done', data: engine(land) }} drawnUnits={272} options={{ hold_years: 5 }} onOptions={noop} onRun={noop} />);
      expect(screen.getByTestId('financials-land-basis').textContent).toBe(`Returns ${label}`);
      cleanup();
      render(<FinancialsPage state={{ status: 'done', data: engine(land) }} options={{ hold_years: 5 }} onOptions={noop} onRun={noop} drawnUnits={272} drawnMix={null} planLine={null} openCheck={null} panel={null} frontier={null} onViewCheck={noop} />);
      expect(screen.getByTestId('financials-page-land-basis').textContent).toBe(`Returns ${label}`);
      cleanup();
    }
  });

  it('the Excel workbooks\' summary sheets', async () => {
    const text = (wb: ExcelJS.Workbook) => JSON.stringify(wb.worksheets.map(ws => ws.getSheetValues()));
    await exportRentalWorkbook({ fin: VANTAGE_FIN, planBasis: basis, overrides: { 'Base case': { hard_cost_psf: 900 } }, current: 'Base case', address: 'x', zoning: null, planLine: null });
    expect(text(downloads[0]!)).toContain(`Land basis at export: No supported bid; returns ${ZERO}`);
    const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 148, 'sf');
    const edits = { land: 2_000_000 };
    const { values } = forSaleCase(specs, edits);
    await exportForSaleWorkbook({ specs, edits, values, result: runForSale(values), address: 'x', planLine: null });
    expect(text(downloads[1]!)).toContain('Locked purchase price; returns with $2.00M land');
  }, 60_000);
});
