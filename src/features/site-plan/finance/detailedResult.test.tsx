import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { FinancialsV5 } from './FinancialsV5';
import { ForSaleFinancials, forSaleSpecs } from './ForSaleFinancials';
import { OverviewPage } from '../ui/ProjectPages';
import { rentalBasis, rentalHeadline, forSaleHeadline } from './detailedResult';
import type { ForSaleValues } from './forSaleModel';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { HEIMAN_FIN, HEIMAN_SRC } from './__fixtures__/heimanForSale';

const overview = (detailed: ReturnType<typeof rentalHeadline>) => render(<OverviewPage address="x" planSvg={null} headline={null} planState={{ state: 'none' }} findings={[]} impact={{ status: 'none' }} assumptions="5-year hold"
  renders={{ massing: false, finalRender: false, still: { status: 'idle' } }} onGo={() => {}} onPrice={() => {}} detailed={detailed} />);
const ov = (k: string) => screen.getByTestId(`overview-fin-${k}`).lastElementChild!.textContent;
const kpi = (id: string, label: string) => within(screen.getByTestId(id)).getByText(label).nextElementSibling!.textContent;

describe('one financial answer for a design (audit db04c14)', () => {
  it('Overview and the rental Financials tab agree on cost, NOI, yield and IRR, including after a case edit', () => {
    const sheet = { units: 272, gsf: 300000, stories: 4, stalls: 400 };
    const basis = rentalBasis(VANTAGE_FIN, VANTAGE_SOURCES, sheet, null);
    for (const overrides of [{}, { 'Base case': { hard_cost_psf: 200, exit_cap: 0.05 } }]) {
      render(<FinancialsV5 fin={VANTAGE_FIN} ogcFid={659493} address="45 VANTAGE WAY" drawnUnits={272} gsf={300000} stories={4} stalls={400}
        sources={{ status: 'done', data: VANTAGE_SOURCES }} current="Base case" onCurrent={() => {}} overrides={overrides} onOverrides={() => {}} />);
      const fin = { cost: kpi('fin5-kpis', 'Total development cost'), noi: kpi('fin5-kpis', 'Stabilized NOI'), yoc: kpi('fin5-kpis', 'Yield on cost'), irr: kpi('fin5-kpis', 'Levered IRR') };
      cleanup();
      overview(rentalHeadline(basis, 'Base case', overrides));
      expect({ cost: ov('cost'), noi: ov('noi'), yoc: ov('yoc'), irr: ov('irr') }).toEqual(fin);
      expect(screen.getByTestId('overview-fin-source').textContent).toContain('the same figures as Financials');
      cleanup();
    }
  });

  it('Overview and the for-sale Financials tab agree on cost, profit, peak equity and IRR', () => {
    const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 148, 'sf');
    const h = forSaleHeadline(Object.fromEntries(specs.map(s => [s.key, s.value])) as unknown as ForSaleValues);
    render(<ForSaleFinancials fin={HEIMAN_FIN} ogcFid={554126} address="2700 W HEIMAN ST" homes={148} kind="sf" sources={{ status: 'done', data: HEIMAN_SRC }} />);
    const fin = { equity: kpi('fs-kpis', 'Peak equity'), irr: kpi('fs-kpis', 'Levered IRR'), profit: kpi('fs-kpis', 'Profit') };
    cleanup();
    overview(h);
    expect(ov('equity')).toBe(fin.equity);
    expect(ov('irr')).toBe(fin.irr);
    expect(ov('profit')!.startsWith(fin.profit!)).toBe(true);
  });

  it('until the detailed model is ready, the annual screen is labelled a preliminary estimate', () => {
    render(<OverviewPage address="x" planSvg={null} headline={null} planState={{ state: 'none' }} findings={[]} impact={{ status: 'done', result: VANTAGE_FIN }} assumptions="5-year hold"
      renders={{ massing: false, finalRender: false, still: { status: 'idle' } }} onGo={() => {}} onPrice={() => {}} detailedPending />);
    expect(screen.getByTestId('overview-fin-source').textContent).toBe('Preliminary estimate · the detailed model is running');
  });
});

describe('a program edited on Financials reaches the headline Overview shows (owner, 12-02)', () => {
  it('more one-beds and more floor area change the cost and NOI the headline states', () => {
    const basis = rentalBasis(VANTAGE_FIN, VANTAGE_SOURCES, { units: 272, gsf: 300000, stories: 4, stalls: 400 }, 4.2);
    const plan = rentalHeadline(basis, 'Base case', {});
    const edited = rentalHeadline(basis, 'Base case', { program: { units: { '1br': basis.program.units['1br'] + 30 }, gsf: 330000 } });
    expect(edited.total).toBeGreaterThan(plan.total);
    expect(edited.noi!).toBeGreaterThan(plan.noi!);
    expect(rentalHeadline(basis, 'Base case', { program: {} }).total).toBe(plan.total);
  });
});
