/**
 * Tie-out, apartments: 1023 21st Ave N (fid 553602), one plan read by every view (NUM-12; rows in ./rows, views in
 * ./replay).
 *
 * Adding a row: a numbers fix that makes a quantity agree adds a `tie` for it here, or turns its `knownGap` (or its
 * `it.todo`) into one, and records it in docs/SITE_AUDIT_LEDGER.md. A count of homes is never tied by lowering it.
 */
import { beforeAll, describe, it } from 'vitest';
import { replayApartments553602 } from './replay';
import { floorScheduleCheck, homeCountReading } from '../render3d/floorSchedule';
import { knownGap, tie } from './rows';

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

  tie('stalls priced', () => ({ 'pricing sheet': plan.sheet.stalls, 'pricing request': plan.figures.sent.stalls ?? null, 'workbook input': plan.workbook.stalls }));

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

  knownGap('homes in the plan-basis line', {
    owner: 'NUM-1',
    closesWhen: 'the plan-basis line states the homes the plan holds, not the count before the mix was sized',
    today: { 'plan summary': 310, 'plan-basis line ("280 units @ ~960 GSF")': 280 },
    closesUpward: true,
  }, () => ({ 'plan summary': plan.metrics.totalUnits, 'plan-basis line ("280 units @ ~960 GSF")': Number(/([\d,]+) units @/.exec(plan.basisLine)?.[1]?.replace(/,/g, '') ?? NaN) }));

  knownGap('homes the floor plates fit', {
    owner: 'MAX-3 (MF-1, MF-2)',
    closesWhen: 'the floor plates on the sheet hold every home the building is planned for; the fit never caps the homes priced',
    today: { 'plan summary': 310, 'floor plans (homes placed on the plates)': 299 },
    closesUpward: true,
  }, () => ({ 'plan summary': plan.metrics.totalUnits, 'floor plans (homes placed on the plates)': plan.fit?.units ?? null }));

  knownGap('parking stalls', {
    owner: 'NUM-9 (after LIVE-4)',
    closesWhen: 'one parking record per revision: the garage stalls count as provided, and the pricing request and the workbook carry that count',
    today: { 'plan summary (modeled, not drawn as supply)': 353, 'engine plan answer': 353, 'pricing request': null, 'workbook input': null },
    closesUpward: true,
  }, () => ({
    'plan summary (modeled, not drawn as supply)': plan.parking.modeled,
    'engine plan answer': plan.answer.stalls,
    'pricing request': plan.figures.sent.stalls ?? null,
    'workbook input': plan.workbook.stalls,
  }));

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
  it.todo('LIVE-4 (GP-2): the garage levels, areas and stalls reach the pricing request, and the basement volume shows on the Grading tab');
  it.todo('NUM-8: an accepted edit changes the revision, the stall count and the pricing request together');
  it.todo('NUM-11 / GP-7 (3D-7): the Grading tab and the 3D read one grading; walk steps and cross-slope agree');
});
