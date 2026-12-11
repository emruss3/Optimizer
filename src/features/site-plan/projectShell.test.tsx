import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { initialProjectTab, nextProjectTab, parseProjectTab, serializeProjectTab } from './projectTabs';
import { baselineGap, impactRows, LAND_NOT_MODELED, pricingKey, readBaseline, sameSheet, writeBaseline, type ImpactBaseline } from './api/financialImpact';
import { complianceFindings } from './api/complianceSummary';
import { planChecks } from './api/planChecks';
import type { FinancialsResult } from './api/planFinancials';
import FinancialImpact from './ui/FinancialImpact';
import { CompliancePage, DocumentsPage, FinancialsPage, OverviewPage, type LandState, ProjectContextRow, ProjectHeader, ProjectTabsBar, assumptionsLabel, type PackagePart } from './ui/ProjectPages';
import type { ParkingCounts } from './ui/parkingCounts';
import { ChunkLoadError } from '../../lib/staleBuild';

const fin = (cost: number, noi: number): FinancialsResult => ({
  available: true, model: 'Garden apartments', uses: { total_uses: cost }, revenue: { stabilized_noi: noi },
  yield_and_coverage: { stabilized_yield_on_cost: noi / cost },
});

describe('project tabs in the address', () => {
  it('opens on Overview with no tab, and on the tab a link names', () => {
    expect(initialProjectTab('')).toBe('overview');
    expect(initialProjectTab('?projectTab=planner')).toBe('planner');
    expect(parseProjectTab('?projectTab=Financials')).toBe('financials');
    expect(parseProjectTab('?projectTab=nonsense')).toBeNull();
  });
  it('lands an old dock name on the tab that now holds it', () => {
    expect(parseProjectTab('?projectTab=checks')).toBe('compliance');
    expect(parseProjectTab('?projectTab=proforma')).toBe('financials');
    expect(parseProjectTab('?projectTab=site-planner')).toBe('planner');
  });
  it('keeps the rest of the address when it writes the tab', () => {
    expect(serializeProjectTab('documents', '?buildablePlans=1&plansMode=review')).toBe('?buildablePlans=1&plansMode=review&projectTab=documents');
  });
  it('moves along the strip with the arrow keys, wrapping at the ends', () => {
    expect(nextProjectTab('overview', 'ArrowRight')).toBe('planner');
    expect(nextProjectTab('overview', 'ArrowLeft')).toBe('documents');
    expect(nextProjectTab('renders', 'Home')).toBe('overview');
    expect(nextProjectTab('renders', 'End')).toBe('documents');
    expect(nextProjectTab('renders', 'a')).toBeNull();
  });
});

describe('financial impact against the saved version', () => {
  it('shows the change in dollars and yield in percentage points, toned by direction', () => {
    const rows = impactRows(fin(65_500_000, 4_300_000), fin(66_000_000, 4_300_000));
    const by = Object.fromEntries(rows.map(r => [r.key, r]));
    expect(by.cost!.current).toBe('$65.5M');
    expect(by.cost!.delta).toBe('−$500K');
    expect(by.cost!.tone).toBe('better');
    expect(by.noi!.delta).toBe('±$0');
    expect(by.noi!.tone).toBe('same');
    expect(by.yoc!.delta).toMatch(/^\+0\.0 pp$|^\+0\.1 pp$/);
    expect(by.yoc!.tone).toBe('better');
  });
  it('never invents a land price, and shows no delta without a baseline', () => {
    const rows = impactRows(fin(10_000_000, 600_000), null);
    expect(rows.find(r => r.key === 'land')).toMatchObject({ current: 'Not modeled', delta: null, note: LAND_NOT_MODELED });
    expect(rows.filter(r => r.key !== 'land').every(r => r.delta === null)).toBe(true);
  });
  it('says a metric the model did not report is missing, not zero', () => {
    const rows = impactRows({ available: true, uses: { total_uses: 1_000_000 } }, fin(900_000, 50_000));
    expect(rows.find(r => r.key === 'noi')).toMatchObject({ current: '—', delta: null });
  });
  it('compares only results priced under the same options', () => {
    const sheet = { kind: 'mf' as const, units: 120, gsf: 130_000 };
    expect(pricingKey(1, sheet, { hold_years: 5 })).not.toBe(pricingKey(1, sheet, { hold_years: 7 }));
    expect(sameSheet(sheet, { ...sheet })).toBe(true);
    expect(sameSheet(sheet, { ...sheet, units: 121 })).toBe(false);
  });
  it('explains a missing or non-comparable baseline instead of a false zero', () => {
    expect(baselineGap(null, { kind: 'mf', units: 1 })).toMatch(/Save version/);
    const b: ImpactBaseline = { parcel: '1', name: 'Plan A', savedAt: '', revision: 'r1', sheet: { kind: 'th', units: 20 } };
    expect(baselineGap(b, { kind: 'mf', units: 100 })).toMatch(/different product/);
    expect(baselineGap(b, { kind: 'th', units: 22 })).toBeNull();
  });
  it('keeps the baseline per parcel in this browser', () => {
    const b: ImpactBaseline = { parcel: '42', name: 'Plan A', savedAt: '2026-12-01', revision: 'r1', sheet: { kind: 'mf', units: 100, gsf: 1 } };
    writeBaseline(b);
    expect(readBaseline('42')).toEqual(b);
    expect(readBaseline('43')).toBeNull();
  });
});

const parking = (p: Partial<ParkingCounts>): ParkingCounts => ({
  drawn: null, reported: null, reachable: null, fitted: null, structured: null, required: null, requiredEvaluated: true, modeled: null, schematicClaim: null, ...p,
});

describe('code compliance summary', () => {
  const base = { contextState: 'applied' as const, checks: planChecks({}), violations: [], actionableFlags: 0, rejected: 0, openItems: [], parking: null, routeUnresolved: false, hasTopo: false, planDrawn: true };
  it('never shows an unchecked item as met', () => {
    const f = complianceFindings({ ...base, contextState: 'unavailable' });
    expect(f.find(x => x.key === 'context')!.status).toBe('not-verified');
    expect(f.find(x => x.key === 'parking')!.status).toBe('not-verified');
    expect(f.find(x => x.key === 'terrain')!.status).toBe('not-verified');
  });
  it('reads parking from the reachable count against the requirement', () => {
    const short = complianceFindings({ ...base, parking: parking({ drawn: 238, reachable: 176, required: 226 }) });
    expect(short.find(x => x.key === 'parking')).toMatchObject({ status: 'unresolved', finding: '176 reachable of 226 required' });
    const ok = complianceFindings({ ...base, parking: parking({ drawn: 300, reachable: 280, required: 226 }) });
    expect(ok.find(x => x.key === 'parking')!.status).toBe('met');
    const untraced = complianceFindings({ ...base, parking: parking({ structured: 252, required: 240 }), openItems: ['routes to the 252 stalls not checked'] });
    expect(untraced.find(x => x.key === 'parking')!.status).toBe('review');
  });
  it('holds failing checks, a broken drive and an exceeded bound against the plan', () => {
    const violations = [{ code: 'farExceeded', message: 'FAR 2.4 over the 2.0 cap', severity: 'error' }, { code: 'SETBACK', message: 'close to the side setback', severity: 'warning' }];
    const f = complianceFindings({ ...base, checks: planChecks({ violations }), violations, routeUnresolved: true, openItems: ['12,000 GSF over the 200,000 GSF ordinance cap'] });
    // the failing check by name, as the KPI bar and the Checks tab list it
    expect(f.find(x => x.key === 'checks')).toMatchObject({ status: 'unresolved', finding: '1 failing check: Far exceeded: FAR 2.4 over the 2.0 cap, 1 warning' });
    expect(f.find(x => x.key === 'parking')!.status).toBe('unresolved');
    expect(f.find(x => x.key === 'capacity')!.status).toBe('review');
  });
  it('claims no floor-area result where there is no bound to hold it to', () => {
    expect(complianceFindings({ ...base }).some(x => x.key === 'capacity')).toBe(false);
    expect(complianceFindings({ ...base, hasUpperBound: true }).find(x => x.key === 'capacity')!.status).toBe('met');
  });
  it('lists only context and terrain when nothing is drawn', () => {
    expect(complianceFindings({ ...base, planDrawn: false }).map(x => x.key)).toEqual(['context', 'terrain']);
  });
});

describe('the Financial impact card', () => {
  const noop = () => {};
  const props = { baselineMeta: null, drawnUnits: 120, revision: 'r2', openChecks: 0, collapsed: false, onToggle: noop, onPrice: noop, onOpenProforma: noop, onViewChecks: noop };
  it('hides figures while the plan is repriced', () => {
    render(<FinancialImpact {...props} state={{ status: 'loading' }} baseline={{ status: 'none', why: 'x' }} />);
    expect(screen.getByTestId('financial-impact-recalculating')).toBeTruthy();
    expect(screen.queryByTestId('financial-impact-cost')).toBeNull();
  });
  it('shows the delta against the saved version and keeps open checks in sight', () => {
    const onViewChecks = vi.fn();
    render(<FinancialImpact {...props} openChecks={2} onViewChecks={onViewChecks}
      baselineMeta={{ parcel: '1', name: 'Plan A', savedAt: '', revision: 'r1', sheet: { kind: 'mf', units: 100 } }}
      state={{ status: 'done', result: fin(65_500_000, 4_300_000) }} baseline={{ status: 'done', result: fin(66_000_000, 4_200_000) }} />);
    expect(screen.getByTestId('financial-impact-cost').textContent).toContain('−$500K');
    expect(screen.getByTestId('financial-impact-noi').textContent).toContain('+$100K');
    expect(screen.getByTestId('financial-impact-land').textContent).toContain('Not modeled');
    fireEvent.click(screen.getByText('View'));
    expect(onViewChecks).toHaveBeenCalled();
  });
  it('tells a moved drawing from an unchanged plan when the priced inputs match', () => {
    render(<FinancialImpact {...props} revision="r2"
      baselineMeta={{ parcel: '1', name: 'Plan A', savedAt: '', revision: 'r1', sheet: { kind: 'mf', units: 120 } }}
      state={{ status: 'done', result: fin(1, 1) }} baseline={{ status: 'same' }} />);
    expect(screen.getByTestId('financial-impact-baseline-note').textContent).toMatch(/drawing changed \(revision r2\)/);
  });
  it('sends a signed-out viewer to the Financials sign-in', () => {
    const onOpenProforma = vi.fn();
    render(<FinancialImpact {...props} onOpenProforma={onOpenProforma} state={{ status: 'unavailable', reason: 'The proforma goes with your account: sign in to see it.' }} baseline={{ status: 'none', why: 'x' }} />);
    fireEvent.click(screen.getByText('Sign in from Financials'));
    expect(onOpenProforma).toHaveBeenCalled();
  });
});

describe('the tab strip and Documents', () => {
  it('is a keyboard tablist that counts open checks', () => {
    const onTab = vi.fn();
    render(<ProjectTabsBar tab="overview" onTab={onTab} openChecks={3} />);
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(screen.getByTestId('project-tab-compliance').textContent).toContain('3');
    fireEvent.keyDown(screen.getByTestId('project-tab-overview'), { key: 'ArrowRight' });
    expect(onTab).toHaveBeenCalledWith('planner');
  });
  it('runs each existing export, and blocks them all with the planner\'s own reason', () => {
    const run = vi.fn();
    const parts: PackagePart[] = [
      { key: 'summary', label: 'Executive summary', status: 'missing', detail: 'Not written by the app yet.' },
      { key: 'plans', label: 'Site plan & sections', status: 'included', detail: 'The exhibit set.' },
      { key: 'renders', label: 'Renderings', status: 'pending', detail: 'Massing preview only.' },
    ];
    const docs = (blocked: string | null, choices: Parameters<typeof DocumentsPage>[0]['choices']) => <DocumentsPage address="1 Main" schemeName="Plan" revision="abc" saved={false} parts={parts} planSvg={null} blocked={blocked} choices={choices} />;
    const { rerender } = render(docs(null, [{ key: 'site-plan', run }, { key: 'report', run }]));
    // the package names each part's real state: nothing missing reads as included
    expect(screen.getByTestId('documents-part-summary').getAttribute('data-status')).toBe('missing');
    expect(screen.getByTestId('documents-part-summary').textContent).toContain('Not in the app yet');
    expect(screen.getByTestId('documents-part-renders').textContent).toContain('Pending');
    // Without buildOmDeckInput the OM preview stays disabled; scheme report is a separate control
    expect((screen.getByTestId('documents-preview-draft') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('documents-exhibit-pdf') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('documents-scheme-report'));
    expect(run).toHaveBeenCalledTimes(1);
    run.mockClear();
    fireEvent.click(screen.getByTestId('documents-open-sheets'));
    expect(run).toHaveBeenCalledTimes(1);
    rerender(docs('Generate a plan first', [{ key: 'site-plan', run }]));
    expect((screen.getByTestId('documents-open-sheets') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('documents-blocked').textContent).toBe('Generate a plan first');
    expect(screen.getByTestId('documents-om-audience')).toBeTruthy();
    expect(screen.getByTestId('documents-om-generate').textContent).toMatch(/LP Investor Deck/);
    expect((screen.getByTestId('documents-om-generate') as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers the Excel workbook in Exports: blocked with its reason, downloaded on a click, and says so when the tab is on an old release', async () => {
    const parts: PackagePart[] = [{ key: 'plans', label: 'Site plan & sections', status: 'included', detail: 'Exhibit set.' }];
    const run = vi.fn(async () => {});
    const refresh = vi.fn();
    const docs = (workbook: Parameters<typeof DocumentsPage>[0]['workbook']) => <DocumentsPage address="1 Main" schemeName="Plan" revision="abc" saved={false} parts={parts} planSvg={null} blocked={null} choices={[]} workbook={workbook} />;
    const detail = 'The rental proforma for this revision (Base case) as a workbook, with live formulas and every input sourced.';
    const { rerender } = render(docs({ detail, blocked: 'The plan is being priced. The workbook is ready when that finishes.', run }));
    const button = () => screen.getByTestId('documents-export-workbook') as HTMLButtonElement;
    expect(screen.getByTestId('documents-workbook').textContent).toContain('Financial model (Excel)');
    expect(button().disabled).toBe(true);
    expect(screen.getByTestId('documents-workbook-detail').textContent).toBe('The plan is being priced. The workbook is ready when that finishes.');
    fireEvent.click(button());
    expect(run).not.toHaveBeenCalled();

    rerender(docs({ detail, blocked: null, run }));
    expect(screen.getByTestId('documents-workbook-detail').textContent).toBe(detail);
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByTestId('documents-workbook').getAttribute('data-status')).toBe('done'));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('documents-workbook-detail').textContent).toBe(`Downloaded. ${detail}`);

    // the writer's file is gone (a newer release replaced it): the row says so and offers the refresh
    const stale = vi.fn(async () => { throw new ChunkLoadError('workbook', new Error('404'), true, null); });
    rerender(docs({ detail, blocked: null, run: stale, onNewRelease: refresh }));
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByTestId('documents-workbook-failed')).toBeTruthy());
    expect(screen.getByTestId('documents-workbook-failed').textContent).toContain('The app was updated after this tab was opened');
    expect(button().disabled).toBe(false);
    fireEvent.click(screen.getByTestId('documents-workbook-failed-refresh'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('places the live impression estimate beside the batch count, then removes it when done', () => {
    const docs = (status: 'working' | 'done') => <DocumentsPage
      address="1710 Meharry Blvd" schemeName="Option 20" revision="abc" saved={false} parts={[]}
      planSvg={null} blocked={null} choices={[]} omImpressions={{ use: true, setUse: vi.fn(), make: vi.fn(), state: {
        status, waiting: 2, made: 7, finished: 6, asked: 8, message: null,
        timing: { activeSince: [performance.now(), performance.now() - 5_000], successfulDurations: [60_000, 60_000], queued: 0 },
      } }} />;
    const { rerender } = render(docs('working'));
    const count = screen.getByTestId('documents-om-ai-progress');
    const eta = screen.getByTestId('documents-om-ai-eta');
    expect(count.textContent).toContain('6 of 8 done');
    expect(eta.textContent).toBe('About 1 min left');
    expect(eta.parentElement).toBe(count.parentElement);
    expect(screen.getByTestId('documents-om-ai').textContent).not.toContain('on the picture itself');
    rerender(docs('done'));
    expect(screen.queryByTestId('documents-om-ai-eta')).toBeNull();
  });

  it('downloads an audience OM when Generate is wired and ready', async () => {
    const gen = vi.fn().mockResolvedValue({ gaps: ['Massing / aerial still not attached.'], slides: [], audience: 'lp', audienceLabel: 'LP Investor Deck', fileStem: 'x' });
    const parts: PackagePart[] = [
      { key: 'summary', label: 'Executive summary', status: 'included', detail: 'In the OM.' },
      { key: 'plans', label: 'Site plan & sections', status: 'included', detail: 'Exhibit set.' },
    ];
    render(
      <DocumentsPage
        address="1 Main"
        schemeName="Plan"
        revision="abc"
        saved={false}
        parts={parts}
        planSvg={null}
        blocked={null}
        choices={[{ key: 'report', run: vi.fn() }]}
        omReady
        onGenerateOmDeck={gen}
        buildOmDeckInput={audience => ({
          audience,
          address: '1 Main',
          schemeName: 'Plan',
          revision: 'abc',
          zoning: 'MUG-A',
          acres: 1.2,
          financials: null,
        })}
      />,
    );
    fireEvent.change(screen.getByTestId('documents-om-audience'), { target: { value: 'bank' } });
    expect(screen.getByTestId('documents-om-generate').textContent).toMatch(/Bank Senior Debt/);
    // Preview uses the same Callington model as the PPTX
    expect(screen.getByTestId('documents-om-preview').textContent).toMatch(/matches download/);
    fireEvent.click(screen.getByTestId('documents-preview-draft'));
    expect(screen.getByTestId('documents-om-preview-modal')).toBeTruthy();
    expect(screen.getByTestId('documents-om-preview-modal').textContent).toMatch(/preview matches PPTX/);
    fireEvent.click(screen.getByTestId('documents-om-preview-close'));
    let resolveGen: (v: unknown) => void = () => {};
    gen.mockImplementationOnce(() => new Promise(resolve => { resolveGen = resolve; }));
    fireEvent.click(screen.getByTestId('documents-om-generate'));
    await waitFor(() => expect(screen.getByTestId('documents-om-progress')).toBeTruthy());
    expect(screen.getByTestId('documents-om-progress').textContent).toMatch(/Building the investment deck/);
    resolveGen({ gaps: ['Massing / aerial still not attached.'], slides: [], audience: 'bank', audienceLabel: 'Bank Senior Debt', fileStem: 'x' });
    await waitFor(() => expect(gen).toHaveBeenCalledWith('bank'));
    await waitFor(() => expect(screen.getByTestId('documents-om-gaps').textContent).toMatch(/Massing/));
    expect(screen.queryByTestId('documents-om-progress')).toBeNull();
  });
});

describe('the handoff layout (2026-12-01)', () => {
  it('heads every tab with Back to map, the project, its draft state and Open document package (audit db04c14: the header promises what the app does)', () => {
    const om = vi.fn(); const back = vi.fn();
    render(<ProjectHeader address="535 MAIN ST" saved={false} onBack={back} onGenerateOm={om} />);
    expect(screen.getByTestId('project-saved-state').textContent).toBe('Draft');
    expect(screen.getByTestId('project-back').textContent).toBe('← Back to map');
    expect(screen.getByTestId('project-generate-om').textContent).toBe('Open document package');
    expect(screen.queryByText('Generate OM')).toBeNull();
    fireEvent.click(screen.getByTestId('project-generate-om'));
    expect(om).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('project-back'));
    expect(back).toHaveBeenCalled();
  });
  it('offers the drawn options in a selector, and shows a single option as a label', () => {
    const pick = vi.fn();
    const { rerender } = render(<ProjectContextRow address="1 Main" zoning="MUG-A" acres={3.25} optionLabel="Concept A" options={[{ id: 'a', label: 'Concept A' }, { id: 'b', label: 'Concept B' }]} activeOptionId="a" onOption={pick} revision={{ label: 'Draft revision', id: 'r1', saved: false }} />);
    expect(screen.getByTestId('project-context').textContent).toContain('MUG-A · 3.25 acres');
    fireEvent.change(screen.getByTestId('project-option'), { target: { value: 'b' } });
    expect(pick).toHaveBeenCalledWith('b');
    expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe('revision r1');
    rerender(<ProjectContextRow address="1 Main" zoning={null} acres={null} optionLabel="Current plan (not a saved option)" options={[]} activeOptionId={null} revision={null} />);
    expect(screen.queryByTestId('project-option')).toBeNull();
    expect(screen.getByTestId('project-option-label').textContent).toBe('Current plan (not a saved option)');
  });
  it('lists the checks worst first and shows the evidence for the one picked', () => {
    const findings = [
      { key: 'terrain' as const, label: 'Terrain & grading', finding: 'Contours loaded; no grading plan', status: 'review' as const },
      { key: 'parking' as const, label: 'Parking & access', finding: '176 reachable of 226 required', status: 'unresolved' as const },
    ];
    const inspect = vi.fn();
    render(<CompliancePage findings={findings} planSvg={null} planState={{ state: 'none' }} decisionRows={[]} rules={null} contextLabel="MUG-A" uses={[]} checks={null} onShowOnPlan={() => {}} onOpenProfile={() => {}}
      evidence={{ parking: { rows: [{ label: 'Required', value: '226' }, { label: 'Reachable from street', value: '176' }], note: 'Drawn stalls are not verified stalls.', action: { label: 'Inspect parking on the plan', onClick: inspect } }, terrain: { rows: [{ label: 'Existing contours', value: 'Loaded' }] } }} />);
    expect(screen.getByTestId('compliance-evidence').getAttribute('data-finding')).toBe('parking');
    expect(screen.getByTestId('compliance-evidence').textContent).toContain('Reachable from street176');
    fireEvent.click(screen.getByTestId('compliance-evidence-action'));
    expect(inspect).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('compliance-terrain'));
    expect(screen.getByTestId('compliance-evidence').getAttribute('data-finding')).toBe('terrain');
  });
  it('lays the proforma out by sub-tab from its own figures', () => {
    const onOptions = vi.fn();
    const data: FinancialsResult = { available: true, model: 'mf_v3', flags: ['land_is_assessed_value', 'proxy:fin_mf.sofr'], unit_program: { units: 185, n_comps: 11, by_type: [{ unit_type: '1br', units: 90, share: 0.49, net_sf: 700, rent_month: 1600 }] }, operations: { revenue: [{ line: 'Rent', amount: 3e6 }], expenses: [{ line: 'Payroll', amount: 4e5 }], egi: 3e6, total_expenses: 4e5, noi: 2.6e6, noi_margin: 0.87 }, uses: { total_uses: 66_000_000 }, sources: { equity: 22_000_000 }, revenue: { stabilized_noi: 4_300_000 }, yield_and_coverage: { stabilized_yield_on_cost: 0.065 }, scenarios: [{ case: 'Bear', sale_value: 70e6, profit: 2e6, irr_annual: 0.05 }, { case: 'Base', sale_value: 80e6, profit: 9e6, irr_annual: 0.14 }, { case: 'Bull', sale_value: 88e6, profit: 15e6, irr_annual: 0.2 }], by_year: [{ year: 1, costs: 30e6, revenue: 0, equity_cash_flow: -10e6 }] };
    render(<FinancialsPage state={{ status: 'done', data }} options={{ hold_years: 5 }} onOptions={onOptions} onRun={() => {}} drawnUnits={131} drawnMix={null} planLine="131 apartments · Concept A" openCheck="Parking unresolved" panel={<div data-testid="full-panel" />} frontier={null} onViewCheck={() => {}} />);
    // the header follows the mockup (last sale, supported land price, downside land value); cost and yield lead the table
    const head = screen.getByTestId('financials-headline-figures').textContent ?? '';
    expect(head).toContain('Supported land price');
    const table = screen.getByTestId('financials-scenario-table').textContent ?? '';
    expect(table).toContain('$66');
    expect(table).toContain('6.50%');
    // the engine lists Bear, Base, Bull: the base case leads the table whatever the order
    const heads = Array.from(screen.getByTestId('financials-scenario-table').querySelectorAll('th')).map(th => th.textContent);
    expect(heads).toEqual(['Metric', 'Base case', 'Bear case', 'Bull case']);
    fireEvent.click(screen.getByTestId('financials-tab-cashflow'));
    expect(screen.getByTestId('financials-cashflow').textContent).toContain('1');
    fireEvent.click(screen.getByTestId('financials-tab-summary'));
    expect(screen.getByTestId('financials-page-units').textContent).toContain('Financed 185 units against 131 drawn');
    fireEvent.click(screen.getByTestId('financials-tab-cashflow'));
    expect(screen.getByTestId('financials-page-ops-expenses').textContent).toContain('Payroll');
    fireEvent.click(screen.getByTestId('financials-tab-assumptions'));
    // every section of the proforma is in the page's own design: rents by type with the comp count, and the flags
    expect(screen.getByTestId('financials-page-comps').textContent).toContain('rents from 11 comps');
    expect(screen.getByTestId('financials-page-flags').textContent).toContain('land is assessed value');
    fireEvent.change(screen.getByTestId('financials-page-hold'), { target: { value: '7' } });
    expect(onOptions).toHaveBeenCalledWith(expect.objectContaining({ hold_years: 7 }));
    expect(assumptionsLabel({ hold_years: 7, use_market_stats: false, refinance: false })).toBe('7-year hold · model inputs · no refinance');
  });
  it('keeps the full panel, with its sign-in, in front while there is no proforma', () => {
    render(<FinancialsPage state={{ status: 'idle', data: null }} options={{}} onOptions={() => {}} onRun={() => {}} drawnUnits={null} drawnMix={null} planLine={null} openCheck={null} panel={<div data-testid="full-panel" />} frontier={null} onViewCheck={() => {}} />);
    expect(screen.getByTestId('full-panel')).toBeTruthy();
    expect(screen.getByTestId('financials-headline-figures').textContent).toContain('—');
  });
  it('shows units, FAR, building SF and parking against what is allowed, and says when nothing is set', () => {
    render(<OverviewPage address="535 MAIN ST" planSvg={null} headline="131 apartments · 5 stories · 232,425 gross SF" planState={{ state: 'none' }} findings={[]} impact={{ status: 'none' }} assumptions="5-year hold · market figures"
      renders={{ massing: true, finalRender: false, still: { status: 'idle' } }} onGo={() => {}} onPrice={() => {}}
      facts={[
        { label: 'Units', value: '131', max: null, pct: null, detail: 'no density cap in MUG-A' },
        { label: 'FAR', value: '1.65', max: '3.00', pct: 55, detail: "the district's maximum" },
        { label: 'Building SF', value: '232,425', max: '423,765', pct: 54.8, detail: 'the ceiling when it parks in a structure' },
        { label: 'Parking stalls', value: '238', max: '226', maxLabel: 'required', pct: 105.3, detail: 'in a garage · 1.82 per home' },
      ]} />);
    expect(screen.getByTestId('overview-fact-units').textContent).toContain('no max');
    expect(screen.getByTestId('overview-fact-far').textContent).toContain('/ 3.00 max');
    expect(screen.getByTestId('overview-fact-building-sf').textContent).toContain('/ 423,765 max');
    expect(screen.getByTestId('overview-fact-building-sf').getAttribute('title')).toBe('55% · the ceiling when it parks in a structure');
    expect(screen.getByTestId('overview-fact-parking-stalls').textContent).toContain('/ 226 required');
    // the figures sit above the plan, at the top of the card
    // the units and floor area are not repeated in a line under the plan
    expect(screen.queryByTestId('overview-headline')).toBeNull();
    const card = screen.getByTestId('overview-plan');
    expect(card.querySelector('[data-testid="overview-facts"]')?.compareDocumentPosition(card.querySelector('[data-testid="overview-plan-empty"]')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
  it('shows the last sale, supported land price and downside land value, and $0 with the shortfall when the plan cannot carry land', () => {
    const data: FinancialsResult = { available: true, uses: { total_uses: 152.75e6 }, yield_and_coverage: { stabilized_yield_on_cost: 0.0187 }, scenarios: [{ case: 'Bear', sale_value: 50e6 }, { case: 'Base', sale_value: 61e6 }, { case: 'Bull', sale_value: 67e6 }] };
    const land = (supported: object, downside: object): LandState => ({ status: 'done', data: { available: true, target_value_to_cost: 1.35, basis: 'solved', last_sale: { price: 79e6, date: '2021-07-22' }, supported, downside } });
    const page = (l: LandState) => <FinancialsPage state={{ status: 'done', data }} land={l} options={{}} onOptions={() => {}} onRun={() => {}} drawnUnits={131} drawnMix={null} planLine={null} openCheck={null} panel={null} frontier={null} onViewCheck={() => {}} />;
    const { rerender } = render(page(land({ supported: false, land_price: 0, shortfall: 25.725e6 }, { supported: false, land_price: 0, shortfall: 35.687e6, exit_cap: 0.0675 })));
    expect(screen.getByTestId('financials-headline-sale').textContent).toContain('Last sale (2021)$79.0M');
    expect(screen.getByTestId('financials-headline-supported-land-price').textContent).toContain('$0');
    expect(screen.getByTestId('financials-headline-supported-land-price').textContent).toContain('short $25.7M even with free land');
    rerender(page(land({ supported: true, land_price: 13.35e6 }, { supported: true, land_price: 6.78e6, exit_cap: 0.0675 })));
    expect(screen.getByTestId('financials-headline-supported-land-price').textContent).toContain('$13.3M');
    expect(screen.getByTestId('financials-headline-downside-land-value').textContent).toContain('$6.8M');
    // the scenario table carries the land solve beside its case: base under Base, downside under Bear
    const row = Array.from(screen.getByTestId('financials-scenario-table').querySelectorAll('tr')).find(r => r.textContent?.startsWith('Supported land price'));
    expect(Array.from(row!.querySelectorAll('td')).map(td => td.textContent)).toEqual(['Supported land price', '$13.3M', '$6.8M', '—']);
    rerender(page({ status: 'loading', data: null }));
    expect(screen.getByTestId('financials-headline-supported-land-price').textContent).toContain('…');
  });
  it('with no completed site plan: one action opens the Site Planner, and no dollar or return figure, alternate total or fallback proforma (design-first, 12-01)', () => {
    const draw = vi.fn();
    const props = { onDrawPlan: draw, options: {}, onOptions: () => {}, onRun: () => {}, drawnUnits: null, drawnMix: null, planLine: null, openCheck: null, panel: <div data-testid="old-panel">$59.15M</div>, frontier: <div data-testid="old-frontier" />, onViewCheck: () => {} };
    const { container, rerender } = render(<FinancialsPage state={{ status: 'idle', data: null }} hasPlan={false} designState="none" {...props} />);
    expect(screen.getByTestId('financials-draw-plan').textContent).toContain('No completed site plan to price');
    expect(screen.queryByTestId('financials-headline-figures')).toBeNull();
    expect(screen.queryByTestId('old-panel')).toBeNull();
    expect(screen.queryByTestId('old-frontier')).toBeNull();
    expect(container.textContent ?? '').not.toMatch(/\$\s?\d|IRR|%/);
    fireEvent.click(screen.getByTestId('financials-draw-plan-button'));
    expect(draw).toHaveBeenCalled();
    // while the planner draws: the state, no action and no figures from an earlier plan
    rerender(<FinancialsPage state={{ status: 'idle', data: null }} hasPlan={false} designState="drawing" {...props} />);
    expect(screen.getByTestId('financials-draw-plan').textContent).toContain('The planner is drawing this design');
    expect(screen.queryByTestId('financials-draw-plan-button')).toBeNull();
    expect(container.textContent ?? '').not.toMatch(/\$\s?\d/);
  });

  it('the header carries homes and building SF against their limits beside the acreage (owner, 12-01)', () => {
    render(<ProjectContextRow address="3401 JOHN A MERRITT BLVD" zoning="R6" acres={121.59} optionLabel="Current plan" options={[]} activeOptionId={null} revision={null}
      facts={[{ label: 'Lots', value: '512', max: '882', pct: 58, detail: '121.59 acres ÷ 6,000 sf minimum lot in R6' }, { label: 'Building SF', value: '1,180,000', max: '1,900,000', pct: 62, detail: 'FAR 0.5 on each lot' }]} />);
    expect(screen.getByTestId('project-fact-lots').textContent).toBe('Lots512/ 882 max');
    expect(screen.getByTestId('project-fact-building-sf').textContent).toBe('SF1,180,000/ 1,900,000 max');
    expect(screen.getByTestId('project-fact-lots').getAttribute('title')).toContain('58% of the limit');
  });
});
