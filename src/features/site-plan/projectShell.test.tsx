import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { initialProjectTab, nextProjectTab, parseProjectTab, serializeProjectTab } from './projectTabs';
import { baselineGap, impactRows, LAND_NOT_MODELED, pricingKey, readBaseline, sameSheet, writeBaseline, type ImpactBaseline } from './api/financialImpact';
import { complianceFindings } from './api/complianceSummary';
import type { FinancialsResult } from './api/planFinancials';
import FinancialImpact from './ui/FinancialImpact';
import { DocumentsPage, ProjectTabsBar } from './ui/ProjectPages';
import type { ParkingCounts } from './ui/parkingCounts';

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
  const base = { contextState: 'applied' as const, violations: [], actionableFlags: 0, rejected: 0, openItems: [], parking: null, routeUnresolved: false, hasTopo: false, planDrawn: true };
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
    const f = complianceFindings({ ...base, violations: [{ severity: 'error' }, { severity: 'warning' }], routeUnresolved: true, openItems: ['12,000 GSF over the 200,000 GSF ordinance cap'] });
    expect(f.find(x => x.key === 'checks')).toMatchObject({ status: 'unresolved', finding: '1 failing check, 1 warning' });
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
    render(<ProjectTabsBar tab="overview" onTab={onTab} openChecks={3} revisionLabel="revision abc · draft" schemeName="Plan" />);
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(screen.getByTestId('project-tab-compliance').textContent).toContain('3');
    fireEvent.keyDown(screen.getByTestId('project-tab-overview'), { key: 'ArrowRight' });
    expect(onTab).toHaveBeenCalledWith('planner');
  });
  it('runs each existing export, and blocks them all with the planner\'s own reason', () => {
    const run = vi.fn();
    const { rerender } = render(<DocumentsPage address="1 Main" schemeName="Plan" revision="abc" blocked={null} choices={[{ key: 'site-plan', run }, { key: 'report', run }]} />);
    fireEvent.click(screen.getByTestId('documents-open-sheets'));
    expect(run).toHaveBeenCalledTimes(1);
    rerender(<DocumentsPage address="1 Main" schemeName="Plan" revision="abc" blocked="Generate a plan first" choices={[{ key: 'site-plan', run }]} />);
    expect((screen.getByTestId('documents-open-sheets') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('documents-blocked').textContent).toBe('Generate a plan first');
    expect(screen.getByTestId('documents-om').textContent).toMatch(/not generated in the app yet/);
  });
});
