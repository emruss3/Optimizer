/**
 * Tie-out, apartments with surface parking: 1011 21st Ave N (fid 487850), one plan's parking read by every view
 * (NUM-9 for surface plans; rows in ./rows, views in ./replay).
 *
 * On live build 1d79fa5 the page stated this plan's parking ten ways: the header "95 drawn, 67 reachable from the
 * street, 30 in the preliminary bay-fit estimate, 20 meet the modeled surface screen", the KPI strip "20 / 108 modeled",
 * Results "95 / 108", the Schedule a ratio of 0.53, the plan basis "110/108 stalls", Code Compliance "88 eligible short
 * of required", and "108 required" everywhere, under a header that said the code requires none here. The record is one:
 * required by code 0 (the Urban Zoning Overlay) with its basis, the 108 named as the market target it is, the 95 stalls
 * drawn in every view, and each drawn stall either passing the stall and aisle screen or named with why it does not.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { replaySurfaceParking487850 } from './replay';
import { tie } from './rows';
import { parkingDrawnTotal } from '../ui/parkingCounts';
import { requiredByCode } from '../api/parkingRequired';

describe('tie-out: apartments with surface parking, 1011 21st Ave N (487850)', () => {
  let plan: ReturnType<typeof replaySurfaceParking487850>;
  beforeAll(() => { plan = replaySurfaceParking487850(); }, 120_000);
  const firstNumber = (text: string | null | undefined) => { const m = /([\d,]+)/.exec(text ?? ''); return m ? Number(m[1]!.replace(/,/g, '')) : null; };
  const afterSlash = (text: string | null | undefined) => firstNumber(text?.split(' / ')[1]);
  const homes = () => plan.metrics.totalUnits ?? 0;

  // The homes are the building area's: parking is not required here and does not cap them.
  tie('homes', () => ({
    'plan summary': plan.metrics.totalUnits,
    'engine plan answer': plan.answer.units as number,
    'header (what limits the count)': firstNumber(plan.views.headerLimit),
  }), { atLeast: 127 });
  it('parking does not limit homes: the code requires none, and the market target is information', () => {
    expect(plan.limits?.parking?.limitsHomes).toBe(false);
    expect(plan.views.headerLimit).toMatch(/limited by building area\. Parking does not limit homes here: the code requires none \(Urban Zoning Overlay\)\./);
  });

  // 95 is what the plan draws (seven bays: 12, 5, 25, 10, 28, 10, 5). A floor, so no view can agree on fewer.
  tie('parking stalls drawn', () => ({
    'plan summary (stalls provided)': plan.metrics.stallsProvided ?? null,
    'plan summary (surface bays)': parkingDrawnTotal(plan.parking),
    'engine plan answer (modeled)': plan.answer.stalls as number,
    'stalls the bays fit at 9 × 18 ft': plan.reading.takeoff?.fitted ?? null,
    'reachable from the street': plan.metrics.stallsReachable ?? null,
    header: firstNumber(plan.views.header?.headline.split('stalls: ')[1] ?? plan.views.header?.headline.split(' · ')[2]),
    'header (stalls it describes)': plan.views.header?.stalls ?? null,
    'KPI strip': firstNumber(plan.views.kpi.value),
    'Results tab (Stalls)': firstNumber(plan.views.results.stalls),
    'Results tab (ratio x homes)': Math.round(Number(plan.views.results.ratio) * homes()),
    'Schedule (Stalls line)': firstNumber(plan.views.schedule.stalls),
    'Schedule (Ratio x homes)': Math.round(Number(plan.views.schedule.ratio) * homes()),
    'Concept fit (Parking stalls)': firstNumber(plan.views.fact?.value),
    'Checks (Code Compliance)': firstNumber(plan.views.checks?.finding),
    'sheet A-01 (Parking row)': firstNumber(plan.views.exhibit?.value),
    'Compare schemes': plan.views.compare.stalls,
    'Schemes rail': plan.views.rail,
    'drawing sheet (PARKING STALLS figure)': firstNumber(plan.views.sheet.figure),
    'render job': plan.views.sheet.renderJob,
    'plan basis': firstNumber(/(\d[\d,]*) stalls drawn/.exec(plan.views.basis)?.[1]),
  }), { atLeast: 95 });

  tie('parking required by code', () => ({
    'plan summary': requiredByCode(plan.metrics),
    'KPI strip': afterSlash(plan.views.kpi.value) ?? firstNumber(/(\d+) req\./.exec(plan.views.kpi.value)?.[1]),
    'Results tab': afterSlash(plan.views.results.stalls),
    'Schedule (Pkg req total)': plan.views.schedule.pkgReqTotal,
    'Schedule (Stalls line)': afterSlash(plan.views.schedule.stalls),
    'Concept fit': firstNumber(plan.views.fact?.max),
    'Checks (Code Compliance)': firstNumber(/(\d+) required by code/.exec(plan.views.checks?.finding ?? '')?.[1]),
    'sheet A-01': firstNumber(/(\d+) required by code/.exec(plan.views.exhibit?.value ?? '')?.[1]),
    'Schedule receipt': firstNumber(/Parking (\d+) required by code/.exec(plan.views.schedule.receipt)?.[1]),
  }));

  it('names the basis of the 0 and keeps 108 as the market target it is, never as required', () => {
    expect(plan.metrics.parkingRequiredBasis).toBe('Urban Zoning Overlay: no minimum (Metro Code 17.20.040.G)');
    expect(plan.metrics.parkingMarketTarget).toBe(108);
    expect(plan.views.schedule.receipt).toContain('market target 108, not required');
    const texts = [plan.views.header?.headline, plan.views.kpi.value, plan.views.kpi.title, plan.views.results.stalls, plan.views.schedule.stalls,
      plan.views.checks?.finding, plan.views.exhibit?.value, plan.views.basis, ...plan.views.feasibility];
    for (const t of texts) expect(t ?? '').not.toMatch(/108 req|108 required|of 108\b|\/ 108\b/);
    for (const where of [plan.views.checks?.finding, plan.views.exhibit?.value, plan.views.fact?.detail]) expect(where).toContain('Urban Zoning Overlay');
  });

  it('every drawn stall a car reaches from the street: no break in the drive, no stall cut off', () => {
    expect(plan.reading.access.served).toBe(plan.reading.access.bays);
    expect(plan.reading.usable).toBeNull();
    expect(plan.views.access.routeBreak).toBeNull();
    expect(plan.views.access.headline ?? '').not.toMatch(/without a route|not reach/i);
    expect(plan.views.basis).not.toMatch(/engine summary — the drawn drive/);
  });

  // Each drawn stall passes the stall and aisle screen or is named with why: the stalls named and the stalls that pass
  // add up to the stalls drawn, in the record and on every view that states the screen.
  it('the surface screen accounts for every drawn stall', () => {
    const drawn = plan.metrics.stallsDrawn!;
    const passing = plan.metrics.stallsEligibleSurface!;
    const named = (plan.metrics.stallsScreenFailures ?? []).reduce((t, f) => t + f.stalls, 0);
    expect(passing).toBeGreaterThanOrEqual(93);
    expect(passing + named).toBe(drawn);
    expect(plan.reading.evidence!.receipts).toHaveLength(drawn);
    if (named) {
      expect(plan.metrics.parkingStatus).toBe('needs_verification');
      for (const f of plan.metrics.stallsScreenFailures!) {
        for (const where of [plan.views.header?.headline, plan.views.checks?.finding, plan.metrics.parkingStatusReason]) expect(where).toContain(f.bays[0]);
      }
    }
    // the screen's count is never stated as the drawn count or the KPI's figure
    expect(firstNumber(plan.views.kpi.value)).toBe(drawn);
    expect(plan.views.kpi.value).not.toMatch(/modeled/);
  });

  it('the plan basis names the engine search figure beside the stalls drawn', () => {
    expect(plan.views.basis).toContain("95 stalls drawn (the engine's search reached 110 against a 108-stall market target; none required by code)");
    expect(plan.views.basis).not.toMatch(/\b110\/108 stalls\b/);
  });

  it('no feasibility reason calls parking short where the code requires none', () => {
    expect(plan.views.feasibility.join(' ')).not.toMatch(/stalls meeting the modeled access and fit screen against/);
  });
});
