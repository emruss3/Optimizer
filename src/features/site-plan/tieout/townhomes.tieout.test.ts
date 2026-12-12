/**
 * Tie-out, townhomes: 2622 W Heiman St (fid 667574), one plan read by every view (NUM-12; rows in ./rows, views in
 * ./replay).
 *
 * Adding a row: a numbers fix that makes a quantity agree adds a `tie` for it here, or turns its `knownGap` (or its
 * `it.todo`) into one, and records it in docs/SITE_AUDIT_LEDGER.md. A count of homes is never tied by lowering it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { gradingRates } from '../api/gradingRates';
import { earthworkCost, gradingReport } from '../render3d/gradingReport';
import { imperviousArea, replayTownhomes667574 } from './replay';
import { knownGap, tie } from './rows';

const UTILITIES = [
  ['water main, ft', 'waterMainLf', 'water_main_lf'], ['water services, ft', 'waterServiceLf', 'water_service_lf'], ['hydrants', 'hydrants', 'hydrants'],
  ['sewer main, ft', 'sewerMainLf', 'sewer_main_lf'], ['sewer laterals, ft', 'sewerLateralLf', 'sewer_lateral_lf'], ['manholes', 'manholes', 'manholes'],
  ['electric conduit, ft', 'conduitLf', 'conduit_lf'], ['storm pipe, ft', 'stormPipeLf', 'storm_pipe_lf'], ['storm inlets', 'inlets', 'inlets'], ['light poles', 'lights', 'light_poles'],
] as const;

describe('earthwork budget lines', () => {
  tie('2622 W Heiman St, 44 townhomes on revision 3dd032d3', () => {
    const budget = [
      { line: 'Earthwork excavation (cut, placed as fill on site)', qty: 1190, rate: 32.25, amount: 38378 },
      { line: 'Import fill (borrow)', qty: 98, rate: 14.70, amount: 1441 },
    ];
    return {
      'Grading tab': earthworkCost({ cutCy: 1190, fillCy: 1288 }, gradingRates(budget)),
      'pricing lines': budget.reduce((sum, item) => sum + item.amount, 0),
    };
  });

  it('rounds small fractions down on each line even if their sum would round up', () => {
    expect(earthworkCost({ cutCy: 3, fillCy: 4 }, { excavationCy: 10.10, borrowCy: 14.40 })).toBe(30 + 14);
  });

  it('charges whole export loads and rounds the haul line independently of excavation', () => {
    const rates = { excavationCy: 32.25, haulLoad: 500.35, haulCyPerLoad: 10 };
    expect(earthworkCost({ cutCy: 11, fillCy: 0 }, rates)).toBe(355 + 1001);
  });

  it('keeps the moved-volume fallback with only an excavation rate and leaves missing prices blank', () => {
    const quantities = { cutCy: 3, fillCy: 5 };
    expect(earthworkCost(quantities, { excavationCy: 10.10 })).toBe(51);
    expect(earthworkCost(quantities, undefined)).toBeNull();
  });
});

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

  tie('homes served by utilities', () => ({
    'plan summary': plan.summary.homes,
    'Utilities view (sewer laterals)': plan.site.utilities.sewer.laterals.length,
    'Utilities view (water services)': plan.site.utilities.water.services.length,
  }), { atLeast: 32 });

  tie('paving, sq ft', () => plan.figures.surface('pave_sf'));
  tie('curb, ft', () => plan.figures.surface('curb_lf'));
  tie('sidewalk, sq ft', () => plan.figures.surface('sidewalk_sf'));
  tie('disturbed area, sq ft', () => plan.figures.disturbedSf);

  for (const [label, view, key] of UTILITIES) tie(`utilities: ${label}`, () => plan.figures.utility(view, key));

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
  tie('NUM-10(c): impervious area, sq ft', () => imperviousArea(plan), { atLeast: 1 });

  it('NUM-10(d) / GP-6: the Grading tab prices cut and haul-off even without a retaining wall line', () => {
    const { data, grade } = plan.site;
    const { earthwork_cut_cy: cut, earthwork_fill_cy: fill } = plan.figures.sent;
    if (cut == null || fill == null) throw new Error('667574: missing earthwork in the pricing request');
    expect(cut).toBeGreaterThan(fill);
    expect(plan.site.grading.wallGroups).toHaveLength(0);
    // Use the audit rates with this replay's quantities. The stand-in pricing engine has no site budget.
    const surplus = cut - fill;
    const loads = Math.ceil(surplus / 10);
    const budget = [
      { line: 'Earthwork (cut)', qty: cut, rate: 11, amount: cut * 11 },
      { line: `Export surplus (haul off, ${loads * 10} CY)`, qty: loads, rate: 500, amount: loads * 500 },
    ];
    const report = gradingReport({
      existing: data.terrain!, grade, polygons: data.polygons, walks: data.walks,
      ...(data.parcelRing ? { site: data.parcelRing } : {}), rates: gradingRates(budget)!,
    });
    expect(report.costs.walls).toBeNull();
    expect(report.costs.earthwork).toBe(budget.reduce((sum, line) => sum + line.amount, 0));
  });
});
