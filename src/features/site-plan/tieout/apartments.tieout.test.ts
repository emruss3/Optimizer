/**
 * Tie-out, apartments: 1023 21st Ave N (fid 553602), one plan read by every view (NUM-12; rows in ./rows, views in
 * ./replay).
 *
 * Adding a row: a numbers fix that makes a quantity agree adds a `tie` for it here, or turns its `knownGap` (or its
 * `it.todo`) into one, and records it in docs/SITE_AUDIT_LEDGER.md. A count of homes is never tied by lowering it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { replayApartments553602 } from './replay';
import { reconcileApartments } from '../api/apartmentReconciliation';
import { floorScheduleCheck, homeCountReading } from '../render3d/floorSchedule';
import { knownGap, tie } from './rows';
import { parkingDrawnTotal } from '../ui/parkingCounts';
import { requiredByCode } from '../api/parkingRequired';
import { garagePricing } from '../api/parkingRecord';
import { rentalCostLedger } from '../finance/costLedger';
import { PRICED_553602 } from './__fixtures__/pricedAnswer553602';
import limits553602 from '../api/fixtures/mf-limits-553602.json';
import { mfBindingClause, mfCountLimitLine, mfCountLimitNote, parseMfCountLimits } from '../api/countLimits';
import { stallsAgainstMarketTarget } from '../ui/parkingCounts';

const UTILITIES = [
  ['water main, ft', 'waterMainLf', 'water_main_lf'], ['water services, ft', 'waterServiceLf', 'water_service_lf'], ['hydrants', 'hydrants', 'hydrants'],
  ['sewer main, ft', 'sewerMainLf', 'sewer_main_lf'], ['sewer laterals, ft', 'sewerLateralLf', 'sewer_lateral_lf'], ['manholes', 'manholes', 'manholes'],
  ['electric conduit, ft', 'conduitLf', 'conduit_lf'], ['storm pipe, ft', 'stormPipeLf', 'storm_pipe_lf'], ['storm inlets', 'inlets', 'inlets'], ['light poles', 'lights', 'light_poles'],
] as const;

describe('tie-out: apartments, 1023 21st Ave N (553602)', () => {
  let plan: ReturnType<typeof replayApartments553602>;
  beforeAll(() => { plan = replayApartments553602(); }, 180_000);
  const total = (mix: Record<string, number>) => Object.values(mix).reduce((a, b) => a + b, 0);

  // 310 is what this recorded plan draws. The engine has planned 349 on this parcel since MAX-2 was switched on, so the
  // floor rises to 349 when the fixture is recorded again (NUM-1).
  tie('homes', () => ({
    'plan summary': plan.metrics.totalUnits,
    'engine plan answer': plan.answer.units,
    'unit schedule': total(plan.drawnMix),
    drawing: plan.drawing.units,
    'pricing sheet': plan.sheet.units,
    'pricing request': plan.figures.sent.units,
    'pricing request (dwellings for the site allowances)': plan.figures.sent.site_units,
    'home count reading': homeCountReading(floorScheduleCheck(plan.site.scene)!, plan.metrics.totalUnits ?? 0).homes,
  }), { atLeast: 310 });

  tie('unit mix', () => ({ 'engine plan answer': plan.answer.unit_mix, 'unit schedule': plan.drawnMix, drawing: plan.drawing.mix }));

  tie('gross floor area, sq ft', () => ({
    'plan summary': plan.metrics.totalBuiltSF,
    'engine plan answer': plan.answer.gsf,
    'pricing sheet': plan.sheet.gsf,
    'pricing request': plan.figures.sent.gsf,
    'workbook input': plan.workbook.gsf,
  }));

  tie('stories', () => ({
    'engine plan answer': plan.answer.stories,
    drawing: plan.drawing.floors,
    'pricing sheet': plan.sheet.stories,
    'pricing request': plan.figures.sent.stories,
    'workbook input': plan.workbook.stories,
  }));

  // NUM-9: one parking record. Every place the apartment page states a parking count says the same drawn count, the
  // garage's stalls laid out level by level (P1 157, B1 196 on this plan), which is also the engine's modeled 353: the
  // layout moves the 6 stalls B1 cannot hold to P1, which has room (fix the lower number upward).
  const firstNumber = (text: string | null | undefined) => { const m = /([\d,]+)/.exec(text ?? ''); return m ? Number(m[1]!.replace(/,/g, '')) : null; };
  const afterSlash = (text: string | null | undefined) => firstNumber(text?.split(' / ')[1]);
  const homes = () => plan.metrics.totalUnits ?? 0;
  tie('parking stalls drawn', () => ({
    'plan summary (stalls provided)': plan.metrics.stallsProvided ?? null,
    'plan summary (surface + garage levels)': parkingDrawnTotal(plan.parking),
    'plan summary (garage level by level)': (plan.metrics.garageLevelStalls ?? []).reduce((t, l) => t + l.drawn, 0),
    'engine plan answer (modeled)': plan.answer.stalls ?? null,
    header: plan.parkingViews.header?.stalls ?? null,
    'KPI strip': firstNumber(plan.parkingViews.kpi.value),
    'Results tab (Stalls)': firstNumber(plan.parkingViews.results.stalls),
    'Results tab (ratio x homes)': Math.round(Number(plan.parkingViews.results.ratio) * homes()),
    'Schedule (Stalls line)': firstNumber(plan.parkingViews.schedule.stalls),
    'Schedule (Ratio x homes)': Math.round(Number(plan.parkingViews.schedule.ratio) * homes()),
    'Concept fit (Parking stalls)': firstNumber(plan.parkingViews.fact?.value),
    'Checks (Code Compliance)': firstNumber(plan.parkingViews.checks?.finding),
    'sheet A-01 (Parking row)': firstNumber(plan.parkingViews.exhibit?.value),
    'Compare schemes (Parking stalls)': plan.parkingViews.compare.stalls,
    'drawing sheet (PARKING STALLS figure)': firstNumber(plan.parkingViews.sheet.figure),
    'drawing (parking features drawn)': plan.parkingViews.sheet.schedule.featureStalls,
    'render job quantities (stalls)': plan.parkingViews.sheet.renderJob,
    'Schemes rail (figure saved with the scheme)': plan.parkingViews.rail,
    'garage element (facility record placed)': plan.parkingViews.facilityRecord.length ? plan.parkingViews.facilityRecord.reduce((t, r) => t + (r.placed ?? 0), 0) : null,
    'garage plans (stalls laid out)': plan.parkingViews.garage.garages.reduce((t, g) => t + g.facility.stalls.length, 0),
    'garage plans (scheme evidence, garage drawn)': plan.parkingViews.garage.garages.reduce((t, g) => t + (g.facility.counts.placed ?? 0), 0),
    'pricing sheet': plan.sheet.stalls,
    'pricing request (garage stalls above + below grade)': (plan.figures.sent.garage_stalls_above ?? 0) + (plan.figures.sent.garage_stalls_below ?? 0),
    'workbook input (a count, not a cost line)': plan.workbook.stalls,
  }), { atLeast: 353 });

  // the ramp between B1 and P1 meets an aisle on both levels, so every stall drawn has a traced route from the curb
  tie('parking stalls a car reaches from the street', () => ({
    'plan summary': plan.metrics.stallsReachable ?? null,
    'garage plans': plan.parkingViews.garage.garages.reduce((t, g) => t + (g.facility.counts.reachable ?? 0), 0),
    'garage element (facility record reachable)': plan.parkingViews.facilityRecord.length ? plan.parkingViews.facilityRecord.reduce((t, r) => t + (r.reachable ?? 0), 0) : null,
    'stalls drawn': plan.metrics.stallsProvided ?? null,
  }), { atLeast: 353 });

  tie('parking stalls by garage level', () => ({
    'plan summary': plan.metrics.garageLevelStalls?.map(l => [l.label, l.drawn]) ?? null,
    'garage plans': plan.parkingViews.garage.garages.flatMap(g => [...g.facility.levels].sort((a, b) => b.index - a.index)
      .map(l => [l.index < 0 ? `B${-l.index}` : `P${l.index}`, g.facility.stalls.filter(st => st.levelId === l.id).length])),
    'pricing request (garage_stalls_above, garage_stalls_below)': [['P1', plan.figures.sent.garage_stalls_above ?? null], ['B1', plan.figures.sent.garage_stalls_below ?? null]],
  }));

  tie('garage floor area by level, sq ft', () => ({
    'plan summary': plan.metrics.garageLevelStalls?.map(l => [l.label, l.sqFt ?? null]) ?? null,
    'pricing request (garage_sf_above, garage_sf_below)': [['P1', plan.figures.sent.garage_sf_above ?? null], ['B1', plan.figures.sent.garage_sf_below ?? null]],
  }));

  // the Urban Zoning Overlay requires no parking here: 0, with its basis, is the requirement in every view
  tie('parking required by code', () => ({
    'plan summary': requiredByCode(plan.metrics),
    'parking record': plan.parking.required,
    'KPI strip': firstNumber(/([\d,]+) required by code/.exec(plan.parkingViews.kpi.value)?.[1]),
    'Results tab (Stalls)': afterSlash(plan.parkingViews.results.stalls),
    'Schedule (Pkg req total)': plan.parkingViews.schedule.pkgReqTotal,
    'Schedule (Stalls line)': afterSlash(plan.parkingViews.schedule.stalls),
    'Concept fit (Parking stalls, required)': firstNumber(plan.parkingViews.fact?.max),
    'garage plans (scheme evidence)': plan.parkingViews.garage.supply.codeRequired,
    'Checks (Code Compliance)': firstNumber(/, ([\d,]+) required/.exec(plan.parkingViews.checks?.finding ?? '')?.[1]),
    'sheet A-01 (Parking row)': firstNumber(/([\d,]+) required/.exec(plan.parkingViews.exhibit?.value ?? '')?.[1]),
  }));

  it('NUM-9: the code basis is named, nothing says "not evaluated", and the market target is not a requirement', () => {
    const basis = 'Urban Zoning Overlay: no minimum (Metro 2022)';
    const v = plan.parkingViews;
    expect(plan.metrics.parkingRequiredBasis).toBe(basis);
    expect(v.kpi.title).toContain(`0 required by code (${basis})`);
    expect(v.checks?.finding).toContain(`0 required by code (${basis})`);
    expect(v.exhibit?.value).toContain(`0 required by code (${basis})`);
    expect(v.fact?.detail).toContain(`none required: ${basis}`);
    expect(v.schedule.receipt).toBe(`Parking 0 required by code (${basis}) · market target 389, not required`);
    // a multifamily plan is parked (owner, 2026-12-11): the KPI strip and the checks state the 389 as the market target the
    // plan parks toward, beside the code's 0, never as required; no other view states it
    expect(v.kpi.value).toBe('353 drawn · 389 market target · 0 required by code');
    expect(v.kpi.title).toMatch(/^353 stalls drawn against a 389-stall market target, 36 short of it; 0 required by code/);
    expect(v.kpi.alert).toBe(true);
    expect(v.checks?.finding).toContain(`0 required by code (${basis}); 389-stall market target, 36 short`);
    expect(`${v.kpi.value} | ${v.kpi.title} | ${v.checks?.finding}`).not.toMatch(/389 required|389 req\./);
    const said = [v.header?.headline, v.schedule.stalls, v.results.stalls, v.fact?.value, v.fact?.detail,
      v.exhibit?.value, plan.metrics.parkingStatusReason ?? ''].join(' | ');
    expect(said).not.toMatch(/not evaluated/i);
    expect(`${v.kpi.value} | ${v.kpi.title} | ${v.checks?.finding}`).not.toMatch(/not evaluated/i);
    // 389 is the market target, said in the receipt and named as not required
    expect(said).not.toMatch(/389/);
    expect(plan.metrics.parkingMarketTarget).toBe(389);
    expect(v.kpi.parkingShort).toBe(false);
    // the garage plans' scheme evidence: no surface stalls drawn is 0, not "Not evaluated"
    expect(v.garage.supply.drawnSurface).toBe(0);
    expect(v.compare.drawn).toBe(true);
    // the header states the per-home ratio the other views state, to two places
    expect(v.header?.headline).toContain('353 stalls (1.14 per home)');
    // the drawing sheet prints no "counts disagree" note, and its schedule is consistent
    expect(v.sheet.mismatchNote).toBe(false);
    expect(v.sheet.schedule.consistent).toBe(true);
    // the KPI strip's adequacy figure: this engine answer gives no share of need, so it states nothing; when one does,
    // it states the drawn count and the code's requirement, and a max-target need only as a target
    expect(v.adequacy).toBeNull();
    // one facility record on the garage element
    expect(v.facilityRecord).toHaveLength(1);
  });

  // the owner's parking ruling (2026-12-11, "For multifamily, the reality is that you need parking"): the engine's limit
  // line on this parcel since MAX-2 (349 homes, building area; the engine set parking aside in sizing them) and every
  // parking view say nothing frees homes from parking: no "parking does not limit", no homes kept by the code's zero
  it('MAX-7: no view says parking does not limit the homes, or that the code\'s zero keeps homes', () => {
    const l = parseMfCountLimits(limits553602.limits)!;
    // the header's line, with the plan's stalls against the market target as the KPI strip reads them (SiteWorkspace)
    const stalls = stallsAgainstMarketTarget(plan.metrics);
    const line = mfCountLimitLine(l, 349, null, stalls);
    // round 2: the plan is short of the parking it provides for, and the line says so beside the KPI strip's red tile:
    // 36 stalls short of the 389-stall target, and the 310 homes parking every home at the market ratio would hold
    expect(stalls.drawn).toBe(353);
    expect(stalls.target).toBe(389);
    expect(line).toMatch(/^349 homes, limited by building area\. The plan is short of parking for its 349 homes: it draws 353 stalls against a 389-stall market target(?: \(set for the \d+ homes the engine first laid out\))?, 36 short, and parking every home at the market ratio would hold it to 310 homes, 39 fewer \(the engine's count\)\.$/);
    expect(plan.parkingViews.kpi.alert).toBe(true);
    // the engine's own note and the Financials clause say the 310 too, where no stall figures reach them
    expect(mfCountLimitNote(l)).toBe('Limited by building area. The plan is short of parking for its 349 homes: parking every home at the market ratio '
      + 'would hold it to 310 homes, 39 fewer (the engine\'s count).');
    expect(mfBindingClause(l)).toBe('building area (parking every home at the market ratio would hold it to 310 homes)');
    const v = plan.parkingViews;
    for (const t of [line, mfCountLimitNote(l), mfBindingClause(l), v.kpi.value, v.kpi.title, v.checks?.finding, v.header?.headline, v.exhibit?.value, v.fact?.detail]) {
      expect(t ?? '').not.toMatch(/does not limit|not a limit here|not a code limit|search setting|does not require here|market parking target would allow|stalls do not limit|requires no parking|requires none|preference|frees? (?:the )?homes|homes? (?:are |is )?free/i);
    }
  });

  it('NUM-9: the parking record has one status: the plate is drawn supply, every stall reached, nothing left open', () => {
    expect(plan.metrics.parkingStatus).toBe('verified');
    expect(plan.metrics.parkingStatusReason).toBeUndefined();
    expect(plan.parkingViews.garage.supply.unknown).toEqual([]);
    for (const g of plan.parkingViews.garage.garages) expect(g.facility.counts.unknown).toEqual([]);
  });

  it('NUM-9: the pricing request sends the garage levels by the names the pro forma reads, and no stalls that would cap homes', () => {
    const sent = plan.figures.sent;
    expect(sent.stalls).toBeUndefined();
    expect(sent.stalls_drawn).toBeUndefined();
    expect([sent.garage_levels_above, sent.garage_levels_below]).toEqual([1, 1]);
    expect(sent.garage_level_height_ft).toBe(10);
    expect(sent.units).toBe(plan.metrics.totalUnits);
  });

  // the garage's quantities reach the pricing request and the pro forma prices every level (release
  // proforma_garage_delux_2026-12-11, rates from DELUX WeHo): the stalls drawn are the stalls on priced garage lines
  // (was a known gap: 353 drawn, 0 priced, until LIVE-4 switched the lines on with a rate)
  tie('garage stalls priced', () => ({
    'stalls drawn in the garage': plan.metrics.stallsStructured ?? null,
    'garage stalls on a priced budget line': (PRICED_553602.budget ?? [])
      .filter(l => (l.amount ?? 0) > 0)
      .reduce((t, l) => t + Number(/^Structured parking, level .*\((\d+) stalls\)/.exec(l.line)?.[1] ?? 0), 0),
  }));

  // the garage lines are building cost: the app's model (GSF x the building rate, which carries them) equals the
  // engine's building uses, so the Financials tab and the workbook price the garage the engine priced
  tie('building cost with the garage, $', () => {
    const ledger = rentalCostLedger(PRICED_553602);
    return {
      'engine building uses': PRICED_553602.uses?.building ?? null,
      'app model building (GSF x rate)': Math.round(plan.workbook.gsf * (ledger.hardRate ?? 0)),
      'engine building line + garage lines': (ledger.hardLine?.amount ?? 0) + ledger.garage,
    };
  });

  // the Financials tab says nothing about an unpriced garage: the engine priced every level and raised no flag
  it('NUM-9: the Financials tab has no garage-unpriced note once every level is priced', () => {
    const levels = plan.sheet.kind === 'mf' && 'garageLevels' in plan.sheet ? plan.sheet.garageLevels ?? null : null;
    const pricing = garagePricing(levels, PRICED_553602.budget, PRICED_553602.flags);
    expect(pricing?.levels.map(l => [l.label, l.drawn, l.priced])).toEqual([['P1', 157, 'line'], ['B1', 196, 'line']]);
    expect(pricing?.note).toBeNull();
  });

  tie('paving, sq ft', () => plan.figures.surface('pave_sf'));
  tie('curb, ft', () => plan.figures.surface('curb_lf'));
  tie('sidewalk, sq ft', () => plan.figures.surface('sidewalk_sf'));

  tie('earthwork cut, cu yd', () => plan.figures.earthwork.cutCy);
  tie('earthwork fill, cu yd', () => plan.figures.earthwork.fillCy);
  tie('earth moved, cu yd', () => plan.figures.earthwork.movedCy);
  tie('retaining wall face, sq ft', () => plan.figures.walls.faceSf);
  tie('retaining wall length, ft', () => plan.figures.walls.lengthFt);
  tie('disturbed area, sq ft', () => plan.figures.disturbedSf);

  for (const [label, view, key] of UTILITIES) tie(`utilities: ${label}`, () => plan.figures.utility(view, key));

  // found by this test, 12-11: the drawing's gross area (scene grossSqFt, which the Inspector's "Gross area", the sheet's
  // GROSS SF figure and the floor-plan area check read) is the footprint times all six levels, so the podium garage
  // level is counted as a floor of homes
  knownGap('gross floor area on the drawing', {
    owner: 'NUM-13',
    closesWhen: 'the drawing states the gross floor area the plan reports (five residential floors over the podium), with the garage level named apart',
    today: { 'plan summary': 306033, 'drawing (footprint x 6 levels)': 367242 },
  }, () => ({ 'plan summary': plan.metrics.totalBuiltSF, 'drawing (footprint x 6 levels)': Math.round(plan.drawing.grossSqFt) }));

  it('NUM-12 keeps the recorded 310-home plan, 299 drawings and 349 priced homes distinct', () => {
    const result = reconcileApartments({
      homes: plan.sheet.units, planMix: plan.drawnMix, floors: floorScheduleCheck(plan.site.scene),
      fit: plan.fit, price: PRICED_553602,
    });
    expect(result.status).toBe('unsupported');
    expect(result.note).toContain('299 homes against 310 in the plan, 11 fewer');
    expect(result.note).toContain('Pricing uses 349 homes against 310 in the plan');
    expect(total(plan.workbook.units)).toBe(349);
  });

  knownGap('homes drawn against homes financed', {
    owner: 'NUM-1',
    closesWhen: 'the fixture is recorded again from a plan that draws the 349 the engine plans since MAX-2, and the pricing answer is recorded with it',
    today: { 'plan summary': 310, 'workbook input (homes financed)': 349 },
    closesUpward: true,
  }, () => ({ 'plan summary': plan.metrics.totalUnits, 'workbook input (homes financed)': total(plan.workbook.units) }));

  knownGap('unit mix drawn against unit mix financed', {
    owner: 'NUM-1',
    closesWhen: 'the pricing request carries the drawn mix (metrics.unit_mix_drawn) for a plan that draws the maximum, and the workbook finances that mix',
    today: {
      'unit schedule': { studio: 65, '1br': 180, '2br': 62, '3br': 3 },
      'pricing request (unit_mix_drawn)': null,
      'workbook input (mix financed)': { studio: 70, '1br': 210, '2br': 66, '3br': 3 },
    },
  }, () => ({
    'unit schedule': plan.drawnMix,
    'pricing request (unit_mix_drawn)': plan.figures.sent.unit_mix_drawn ?? null,
    'workbook input (mix financed)': plan.workbook.units,
  }));

  tie('homes in the plan-basis line', () => ({
    'plan summary': plan.metrics.totalUnits,
    'plan-basis line': firstNumber(/([\d,]+) homes\b/.exec(plan.basisLine)?.[1]),
  }), { atLeast: 310 });

  knownGap('homes the floor plates fit', {
    owner: 'MAX-3 (MF-1, MF-2)',
    closesWhen: 'the floor plates on the sheet hold every home the building is planned for; the fit never caps the homes priced',
    // MF-6 density: travel mids cost 0 homes a typical floor (drawn stays 299).
    today: { 'plan summary': 310, 'floor plans (homes placed on the plates)': 299 },
    closesUpward: true,
  }, () => ({ 'plan summary': plan.metrics.totalUnits, 'floor plans (homes placed on the plates)': plan.fit?.units ?? null }));

  it('GP-3 / NUM-10(b): disturbed area priced is on the property, not past it', () => {
    const siteAc = plan.figures.acres.parcelOnGradingTab!;
    const pricedAc = Math.round(((plan.figures.sent.disturbed_sf ?? 0) / 43560) * 100) / 100;
    expect(pricedAc).toBeLessThanOrEqual(siteAc);
    // 1023 21st Ave N: was ~4.63 ac priced on a 2.88 ac site; the permit now uses the on-property part (~2.82 ac)
    expect(pricedAc).toBeCloseTo(2.82, 1);
    expect(plan.figures.acres.gradedOffTheProperty).toBeGreaterThan(1.5);
  });

  // a limit: this plan's only parking is the garage under the building, which needs no lot drainage or lot lighting
  knownGap('surface-lot drainage and lighting for a garage', {
    owner: 'LIVE-4 (GP-2)',
    closesWhen: 'planUtilities leaves the polygons inside a structure out of the parking it drains and lights',
    closed: now => Object.values(now).every(v => v === 0),
  }, () => ({ 'Utilities view (storm inlets)': plan.site.utilities.quantities.inlets, 'Utilities view (light poles)': plan.site.utilities.quantities.lights }));

  it.todo('NUM-10(a): one site acreage by name (deeded 2.90, header 2.89, Grading 2.88, workbook 2.8859); the header and workbook acreage are not built from a fixture yet');
  it('NUM-10(c): impervious area reaches the pricing request', () => {
    const sent = plan.figures.sent;
    const takeoff = plan.figures.takeoff!;
    expect(sent.impervious_sf).toBe((takeoff.footprint_sf ?? 0) + takeoff.pave_sf + takeoff.sidewalk_sf);
    expect(sent.impervious_sf).toBeGreaterThan(0);
    expect(sent.impervious_sf).toBeLessThanOrEqual(125500);
  });
  it.todo('GP-2: the basement volume (the B1 garage level) shows on the Grading tab and in its earthwork');
  it.todo('NUM-8: an accepted edit changes the revision, the stall count and the pricing request together');
  // GP-7 / 3D-7: covered by gradingReport.test.ts (mf553602 finished-walk list agrees on the tab and the panel).
  // NUM-11 step 2 (pass the workspace grade into the 3D) still waits on ground-mesh step 7.
  it.todo('NUM-11 step 2: the Grading tab and the 3D read one grading object');

});
