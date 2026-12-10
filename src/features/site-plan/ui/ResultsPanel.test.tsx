import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ResultsPanel from './ResultsPanel';
import type { SiteMetrics } from '../../../engine/types';
import { headlineRows, type DetailedHeadline } from '../finance/detailedResult';
import { mm, pc } from '../finance/FinancialsV5';

const metrics = (over: Partial<SiteMetrics> = {}): SiteMetrics => ({
  totalBuiltSF: 54244, siteCoveragePct: 0, achievedFAR: 0, openSpacePct: 0, parkingRatio: 1.7,
  violations: [], warnings: [], zoningCompliant: true, ...over,
} as SiteMetrics);

describe('ResultsPanel', () => {
  it('shows a figure the plan did not report as not reported, never as zero', () => {
    render(<ResultsPanel metrics={metrics()} detailed={null} isGenerating={false} violations={[]} />);
    expect(screen.getByTestId('results-far').textContent).toBe('not reported');
    expect(screen.getByTestId('results-coverage').textContent).toBe('not reported');
  });

  it('shows a reported figure as it is', () => {
    render(<ResultsPanel metrics={metrics({ achievedFAR: 1.06, siteCoveragePct: 31.2 })} detailed={null} isGenerating={false} violations={[]} />);
    expect(screen.getByTestId('results-far').textContent).toBe('1.06');
    expect(screen.getByTestId('results-coverage').textContent).toBe('31.2%');
  });

  it('says the figures are the previous plan while the next one loads', () => {
    render(<ResultsPanel metrics={metrics()} detailed={null} isGenerating violations={[]} />);
    expect(screen.getByTestId('results-updating').textContent).toMatch(/previous plan/);
  });

  // site audit 2026-12-10, NUM-3: Results showed $76.7M and 6.17% beside the Financials tab's $105.3M and 6.06%
  const detailed: DetailedHeadline = {
    kind: 'rental', caseName: 'Base', total: 105_290_000, noi: 6_380_000, yoc: 0.0606, irr: 0.122, profit: 9_000_000,
    marginOnCost: null, peakEquity: 36_000_000, netSales: null, residualLand: 4_200_000, downsideLand: null,
  };

  it('shows the Financials headline figures for a plan the detailed model has answered', () => {
    render(<ResultsPanel metrics={metrics()} detailed={detailed} isGenerating={false} violations={[]} />);
    expect(screen.getByTestId('results-fin-cost').textContent).toContain(mm(detailed.total));
    expect(screen.getByTestId('results-fin-noi').textContent).toContain(mm(detailed.noi!));
    expect(screen.getByTestId('results-fin-yoc').textContent).toContain(pc(detailed.yoc!, 2));
    for (const r of headlineRows(detailed)) expect(screen.getByTestId(`results-fin-${r.key}`).textContent).toBe(r.label + r.current);
    expect(screen.queryByTestId('results-no-proforma')).toBeNull();
  });

  it('shows no cost or yield without a detailed answer, and points to Financials', () => {
    let opened = 0;
    const { container } = render(<ResultsPanel metrics={metrics()} detailed={null} isGenerating={false} violations={[]} onOpenFinancials={() => { opened += 1; }} />);
    expect(screen.queryByTestId('results-proforma')).toBeNull();
    expect(container.textContent).not.toMatch(/\$|Yield on cost|Total dev/i);
    expect(screen.getByTestId('results-no-proforma').textContent).toMatch(/Financials/);
    screen.getByTestId('results-open-financials').click();
    expect(opened).toBe(1);
  });
});
