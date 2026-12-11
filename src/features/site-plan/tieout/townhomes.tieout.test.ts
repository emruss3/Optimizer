/**
 * Tie-out, townhomes: 2622 W Heiman St (fid 667574), one plan read by every view (NUM-12; rows in ./rows, views in
 * ./replay).
 *
 * Adding a row: a numbers fix that makes a quantity agree adds a `tie` for it here, or turns its `knownGap` (or its
 * `it.todo`) into one, and records it in docs/SITE_AUDIT_LEDGER.md. A count of homes is never tied by lowering it.
 */
import { beforeAll, describe, it } from 'vitest';
import { replayTownhomes667574 } from './replay';
import { knownGap, tie } from './rows';

describe('tie-out: townhomes, 2622 W Heiman St (667574)', () => {
  let plan: Awaited<ReturnType<typeof replayTownhomes667574>>;
  beforeAll(async () => { plan = await replayTownhomes667574(); }, 180_000);
  const townhomes = () => plan.site.scene.buildings.filter(b => b.use === 'townhome');

  tie('homes', () => ({
    'plan summary': plan.summary.homes,
    'homes drawn': plan.elements.filter(e => e.id.startsWith('thv3-home-')).length,
    'drawing (townhomes)': townhomes().length,
    'pricing sheet': plan.sheet.units,
    'pricing request': plan.figures.sent.units,
    'pricing answer': plan.priced.units,
    'workbook input': plan.workbook.homes,
  }), { atLeast: 32 });

  tie('home width, ft', () => ({ 'plan summary': plan.summary.unitWFt, 'pricing request': plan.figures.sent.unit_w_ft }));

  tie('earthwork cut, cu yd', () => plan.figures.earthwork.cutCy);
  tie('earthwork fill, cu yd', () => plan.figures.earthwork.fillCy);
  tie('earth moved, cu yd', () => plan.figures.earthwork.movedCy);
  tie('retaining wall face, sq ft', () => plan.figures.walls.faceSf);
  tie('retaining wall length, ft', () => plan.figures.walls.lengthFt);

  knownGap('homes served by utilities', {
    owner: 'LIVE-5 (with NUM-6)',
    closesWhen: 'mains run along the alley and every home has a sewer lateral and a water service',
    today: { 'plan summary': 32, 'Utilities view (sewer laterals)': 0, 'Utilities view (water services)': 0 },
    closesUpward: true,
  }, () => ({
    'plan summary': plan.summary.homes,
    'Utilities view (sewer laterals)': plan.site.utilities.sewer.laterals.length,
    'Utilities view (water services)': plan.site.utilities.water.services.length,
  }));

  // a limit: the alley and the guest stalls are drawn, and nothing of them is taken off or sent, so the site work is
  // priced as a per-lot allowance
  knownGap('paving drawn against paving priced', {
    owner: 'NUM-6 (GP-4, TH-2)',
    closesWhen: 'siteTakeoff() runs on an alley plan and the pricing request carries its paving, curb, walks and utilities (site_takeoff: plan)',
    closed: now => Number(now['pricing request (pave_sf)']) > 0,
  }, () => ({
    'drawing (alley and guest stalls, sq ft)': plan.figures.drawnPavedSf,
    takeoff: plan.figures.takeoff?.pave_sf ?? null,
    'pricing request (pave_sf)': plan.figures.sent.pave_sf ?? null,
  }));

  knownGap('storm drainage and lighting laid out against what is priced', {
    owner: 'NUM-6 (GP-4, TH-2)',
    closesWhen: 'the takeoff carries the Utilities view\'s storm pipe, inlets and light poles to the pricing request',
  }, () => ({
    'Utilities view (storm pipe ft, inlets, light poles)': [plan.site.utilities.quantities.stormPipeLf, plan.site.utilities.quantities.inlets, plan.site.utilities.quantities.lights],
    'pricing request': [plan.figures.sent.storm_pipe_lf ?? null, plan.figures.sent.inlets ?? null, plan.figures.sent.light_poles ?? null],
  }));

  // the grading permit is priced on the whole site because no disturbed area is sent
  knownGap('disturbed area, sq ft', {
    owner: 'NUM-6 (GP-4, TH-2)',
    closesWhen: 'the pricing request carries the Grading tab\'s disturbed area with the townhome takeoff',
  }, () => plan.figures.disturbedSf);

  knownGap('built area, sq ft', {
    owner: 'LIVE-5',
    closesWhen: 'the drawing and Results show homes times one home size, the size the pro forma prices',
    today: { 'plan summary (32 homes of 20 ft x 40 ft on 3 floors)': 76800, 'drawing (gross floor area of the homes)': 0, 'pricing request (home size x homes)': null },
    closesUpward: true,
  }, () => ({
    'plan summary (32 homes of 20 ft x 40 ft on 3 floors)': plan.summary.homes * (plan.summary.unitWFt ?? 0) * (plan.summary.unitDFt ?? 0) * Math.max(...townhomes().map(b => b.floors.value)),
    'drawing (gross floor area of the homes)': townhomes().reduce((t, b) => t + (b.grossSqFt?.value ?? 0), 0),
    'pricing request (home size x homes)': typeof plan.request?.home_sf === 'number' ? plan.request.home_sf * plan.summary.homes : null,
  }));

  knownGap('site acreage', {
    owner: 'NUM-10(a)',
    closesWhen: 'one site record with the deeded, mapped and planning acreage; each view names the one it shows',
    today: { 'Grading tab (the property line)': 3.25, 'plan summary': 3.24, 'pricing request (site_acres)': 3.24 },
  }, () => ({
    'Grading tab (the property line)': plan.figures.acres.parcelOnGradingTab,
    'plan summary': plan.summary.siteAcres,
    'pricing request (site_acres)': plan.request?.site_acres,
  }));

  it.todo('LIVE-5: each home\'s garage stalls and the guest stalls count as provided parking in Results, Compliance and the pricing request');
  it.todo('NUM-6: curb, sidewalk and utilities tie across the takeoff, the pricing request and the workbook once an alley plan has a takeoff');
  it.todo('NUM-10(d) (GP-6): the Grading tab prices the earthwork at the pro forma\'s rate on a plan with no walls');
});
