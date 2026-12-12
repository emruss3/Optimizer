/**
 * The line under the home count (owner, 2026-12-10: "When something does limit the count, say what it is and how many
 * homes it costs"): on the project header on every tab, at the top of the by-right panel, and beside the financed count.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import recorded from '../api/fixtures/mf-limits-553602.json';
import { heldLandLimit, mfCountLimitLine, parseMfCountLimits } from '../api/countLimits';
import { sfV1FillScenarioOn, sfV1HeldLand, sfV1ToElements, type SfV1Response, type SfV1Summary } from '../api/sfV1Plan';
import type { Financials } from '../api/planFinancials';
import { FinancialsPanel } from './FinancialsPanel';
import { ProjectContextRow, type OverviewFact } from './ProjectPages';
import { SfV1Panel } from './SfV1Panel';

// 0 Martingale Dr (fid 680719, R10, 70.73 acres): by right the generator holds the flood hazard area out, 97.7% of the
// parcel, and draws 1 lot against a district maximum of 307 (docs/audit/2026-12-10/live_sf.md 1.3 and finding 13a)
const X = 1727000; const Y = 670000;
const rect = (x: number, y: number, w: number, h: number) => `((${x} ${y},${x + w} ${y},${x + w} ${y + h},${x} ${y + h},${x} ${y}))`;
const MARTINGALE: SfV1Response = { status: 'done', basis: 'by_right', flood_hold: 'sfha', address: '0 MARTINGALE DR', zoning: 'R10',
  site_acres: 1.63, held_acres: 69.1, lots: 1, min_lot_sf: 10000, lots_wkt: `MULTIPOLYGON(${rect(X, Y, 200, 300)})` };

function lotsFact(s: SfV1Summary, max: number, canOverride = true): OverviewFact {
  return { label: 'Lots', value: String(s.lots), max: String(max), pct: (s.lots / max) * 100, detail: '70.73 acres ÷ 10,000 sf minimum lot in R10, before streets and open space',
    limit: heldLandLimit({ lots: s.lots, max, parcelAcres: 70.73, basis: s.basis, fillScenario: sfV1FillScenarioOn(s), held: sfV1HeldLand(s), canOverride }) };
}
const header = (facts: OverviewFact[], onLimitAction?: (a: 'fill-scenario' | 'by-right') => void, limitBusy = false) => (
  <ProjectContextRow address="0 MARTINGALE DR" zoning="R10" acres={70.73} optionLabel="Current plan" options={[]} activeOptionId={null} revision={null}
    facts={facts} onLimitAction={onLimitAction} limitBusy={limitBusy} />
);

describe('the project header says why the count is what it is', () => {
  it('0 Martingale Dr: 1 lot against "307 max" carries the reason and the fill scenario, in the open (MAX-5)', () => {
    const run = vi.fn();
    const { summary } = sfV1ToElements(MARTINGALE);
    render(header([lotsFact(summary, 307)], run));
    // the count and its maximum are unchanged
    expect(screen.getByTestId('project-fact-lots').textContent).toBe('Lots1/ 307 max');
    const line = screen.getByTestId('project-count-limit');
    expect(line.getAttribute('data-binding')).toBe('flood');
    expect(line.textContent).toContain('1 lot by right: 69.1 of 70.7 acres are in the flood hazard area. That land accounts for about 300 of the 307 max.');
    const button = screen.getByTestId('project-count-limit-action');
    expect(button.textContent).toBe('Try the fill scenario (an override, not by right)');
    fireEvent.click(button);
    expect(run).toHaveBeenCalledWith('fill-scenario');
  });

  it('with the fill scenario on the sheet the header calls it an override and offers by right again', () => {
    const run = vi.fn();
    const { summary } = sfV1ToElements({ ...MARTINGALE, flood_hold: 'floodway', held_acres: 12.4, site_acres: 58.3, lots: 147 }, { overrideRequested: true });
    render(header([lotsFact(summary, 307)], run, true));
    expect(screen.getByTestId('project-count-limit').textContent).toContain('147 lots under the fill scenario, an override, not by right');
    const button = screen.getByTestId('project-count-limit-action') as HTMLButtonElement;
    expect(button.textContent).toBe('Back to by right');
    // a plan run is out: the action waits
    expect(button.disabled).toBe(true);
  });

  it('no line where nothing is held out, and no button where no override can run', () => {
    const { summary } = sfV1ToElements({ ...MARTINGALE, held_acres: 0 });
    const { rerender } = render(header([lotsFact(summary, 307)], () => undefined));
    expect(screen.queryByTestId('project-count-limit')).toBeNull();
    rerender(header([lotsFact(sfV1ToElements(MARTINGALE).summary, 307, false)], () => undefined));
    expect(screen.getByTestId('project-count-limit')).toBeTruthy();
    expect(screen.queryByTestId('project-count-limit-action')).toBeNull();
  });

  // a multifamily plan is parked (owner, 2026-12-11): no line says parking does not limit the homes
  it('1023 21st Ave N: 349 homes, limited by building area, and nothing said to free homes from parking (MAX-2)', () => {
    const limits = parseMfCountLimits(recorded.limits)!;
    render(header([{ label: 'Units', value: '349', max: null, pct: null, detail: 'no density cap in MUG', limit: { text: mfCountLimitLine(limits, 349), binding: limits.binding } }]));
    const line = screen.getByTestId('project-count-limit');
    expect(line.getAttribute('data-binding')).toBe('building area');
    expect(line.textContent).toBe('349 homes, limited by building area. The plan is short of parking for its 349 homes: parking every home at the market ratio would hold it to 310 homes, 39 fewer (the engine\'s count).');
    expect(screen.queryByTestId('project-count-limit-action')).toBeNull();
  });
});

describe('the by-right panel leads with the same line', () => {
  it('shows the reason at the top and runs the fill scenario through the panel\'s own override handler', () => {
    const onOverride = vi.fn();
    const { summary } = sfV1ToElements(MARTINGALE);
    const { rerender } = render(<SfV1Panel summary={summary} override={{ lot_w_ft: 80 }} onOverride={onOverride} countLimit={lotsFact(summary, 307).limit ?? null} />);
    expect(screen.getByTestId('sfv1-count-limit').textContent).toContain('1 lot by right: 69.1 of 70.7 acres are in the flood hazard area.');
    fireEvent.click(screen.getByTestId('sfv1-count-limit-action'));
    expect(onOverride).toHaveBeenLastCalledWith({ lot_w_ft: 80, flood: 'floodway' });
    // the way back drops only the fill scenario
    const fill = sfV1ToElements({ ...MARTINGALE, flood_hold: 'floodway', held_acres: 12.4, lots: 147 }, { overrideRequested: true }).summary;
    rerender(<SfV1Panel summary={fill} override={{ lot_w_ft: 80, flood: 'floodway' }} onOverride={onOverride} countLimit={lotsFact(fill, 307).limit ?? null} />);
    fireEvent.click(screen.getByTestId('sfv1-count-limit-action'));
    expect(onOverride).toHaveBeenLastCalledWith({ lot_w_ft: 80 });
    // on multifamily land no override re-runs from this panel: the line stays, without a button
    rerender(<SfV1Panel summary={summary} override={{}} countLimit={lotsFact(summary, 307).limit ?? null} />);
    expect(screen.getByTestId('sfv1-count-limit')).toBeTruthy();
    expect(screen.queryByTestId('sfv1-count-limit-action')).toBeNull();
  });
});

describe('Financials names the limit beside the financed count', () => {
  const fin = (unit_program: Record<string, unknown>): Financials => ({ available: true, version: 'fin_v3', units: 349, unit_program } as Financials);
  it('says what limits the financed count, and the homes a binding rule costs', () => {
    const { rerender } = render(<FinancialsPanel state={{ status: 'done', data: fin({ units: 349, binding: 'building area', limits: recorded.limits }) }} drawnUnits={349} options={{}} onOptions={() => {}} onRun={() => {}} />);
    const limit = screen.getByTestId('financials-count-limit');
    expect(limit.getAttribute('data-binding')).toBe('building area');
    expect(limit.textContent).toBe(' · Limited by building area. The plan is short of parking for its 349 homes: parking every home at the market ratio would hold it to 310 homes, 39 fewer (the engine\'s count).');
    // the page's own limit line, where it has one, is what the Financials say
    rerender(<FinancialsPanel state={{ status: 'done', data: fin({ units: 349, binding: 'building area', limits: recorded.limits }) }} drawnUnits={349} options={{}} onOptions={() => {}} onRun={() => {}}
      limitLine="127 homes, limited by surface parking: the plan parks its homes on a surface lot." />);
    expect(screen.getByTestId('financials-count-limit').textContent).toBe(' · 127 homes, limited by surface parking: the plan parks its homes on a surface lot.');
    rerender(<FinancialsPanel state={{ status: 'done', data: fin({ units: 300, binding: 'legal unit cap', limits: { homes: 300, binding: 'legal unit cap', binding_limit_costs_homes: 49 } }) }} drawnUnits={349} options={{}} onOptions={() => {}} onRun={() => {}} />);
    expect(screen.getByTestId('financials-units').textContent).toContain('bound by the legal unit cap, which costs 49 homes');
    // an answer from before the engine reported limits reads as it did
    rerender(<FinancialsPanel state={{ status: 'done', data: fin({ units: 310, binding: 'parking' }) }} drawnUnits={349} options={{}} onOptions={() => {}} onRun={() => {}} />);
    expect(screen.getByTestId('financials-units').textContent).toContain('bound by parking');
    expect(screen.queryByTestId('financials-count-limit')).toBeNull();
  });
});
