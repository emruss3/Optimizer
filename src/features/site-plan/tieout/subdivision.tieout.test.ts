/**
 * Tie-out, subdivision: 2400 W Heiman St (fid 550510), one plan read by every view (NUM-12; rows in ./rows, views in
 * ./replay).
 *
 * Adding a row: a numbers fix that makes a quantity agree adds a `tie` for it here, or turns its `knownGap` (or its
 * `it.todo`) into one, and records it in docs/SITE_AUDIT_LEDGER.md. A count of homes is never tied by lowering it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { imperviousArea, replaySubdivision550510, STAND_IN_ALLOWANCE_HOME_SF } from './replay';
import { ALLOWANCE_DESIGN, type HomeMixRow } from '../api/planFinancials';
import { knownGap, tie } from './rows';

const UTILITIES = [
  ['water main, ft', 'waterMainLf', 'water_main_lf'], ['water services, ft', 'waterServiceLf', 'water_service_lf'], ['hydrants', 'hydrants', 'hydrants'],
  ['sewer main, ft', 'sewerMainLf', 'sewer_main_lf'], ['sewer laterals, ft', 'sewerLateralLf', 'sewer_lateral_lf'], ['manholes', 'manholes', 'manholes'],
  ['electric conduit, ft', 'conduitLf', 'conduit_lf'], ['storm pipe, ft', 'stormPipeLf', 'storm_pipe_lf'], ['storm inlets', 'inlets', 'inlets'], ['light poles', 'lights', 'light_poles'],
] as const;

describe('tie-out: subdivision, 2400 W Heiman St (550510)', () => {
  let plan: Awaited<ReturnType<typeof replaySubdivision550510>>;
  beforeAll(async () => { plan = await replaySubdivision550510(); }, 180_000);
  const cents = (v: number) => Math.round(v * 100) / 100;

  tie('homes', () => ({
    'plan summary (lots)': plan.summary.lots,
    'lots drawn': plan.elements.filter(e => e.id.startsWith('sfv1-lot-')).length,
    'drawing (houses)': plan.site.scene.buildings.filter(b => b.use === 'house').length,
    'house schedule (chosen and on the allowance)': (plan.inventory?.assignedHomes ?? 0) + (plan.inventory?.unassignedHomes ?? 0),
    'Utilities view (sewer laterals)': plan.site.utilities.sewer.laterals.length,
    'Utilities view (water services)': plan.site.utilities.water.services.length,
    'pricing sheet': plan.sheet.units,
    'pricing request': plan.request?.n_homes,
    'pricing answer': plan.priced.units,
    'workbook input': plan.workbook.homes,
  }), { atLeast: 43 });

  // an empty lot is still a home: it is priced at the allowance size, and counted once as empty by the 3D and by pricing
  tie('lots with no house chosen', () => ({
    '3D notice (pad outline only)': (plan.site.data.homeModelIssues ?? []).filter(i => i.kind === 'unassigned').length,
    'house schedule (priced on the allowance)': plan.inventory?.unassignedHomes,
  }));

  tie('heated floor area, sq ft', () => ({
    'house schedule (chosen homes, and the allowance for the rest)': cents((plan.inventory?.assignedHeatedSf ?? 0) + (plan.inventory?.unassignedHomes ?? 0) * STAND_IN_ALLOWANCE_HOME_SF),
    'pricing answer (vertical construction)': cents(plan.priced.budget?.find(b => /^Vertical construction/i.test(b.line))?.qty ?? 0),
    'workbook input (home size x homes)': cents(plan.workbook.home_sf * plan.workbook.homes),
  }));

  tie('street length, ft', () => ({ 'plan summary': plan.summary.streetFt, 'pricing sheet': plan.sheet.streetFt, 'pricing request': plan.figures.sent.street_ft }));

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

  knownGap('site acreage', {
    owner: 'NUM-10(a)',
    closesWhen: 'one site record with the deeded, mapped and planning acreage; each view names the one it shows, and density says its basis',
    today: { 'Grading tab (the property line)': 13.15, 'plan summary (net of held land, shown as gross density 3.91 du/ac)': 10.99, 'pricing request (site_acres)': 10.99 },
  }, () => ({
    'Grading tab (the property line)': plan.figures.acres.parcelOnGradingTab,
    'plan summary (net of held land, shown as gross density 3.91 du/ac)': plan.summary.siteAcres,
    'pricing request (site_acres)': plan.request?.site_acres,
  }));

  it('LIVE-3: the final pricing call includes every design and the allowance exactly once', () => {
    const inventory = plan.inventory!;
    const mix = plan.rpcPlan.home_mix as HomeMixRow[];
    expect(inventory.unassignedHomes).toBe(5);
    expect(mix).toHaveLength(inventory.byDesign.length + 1);
    expect(mix).toEqual(expect.arrayContaining([
      ...inventory.byDesign.map(row => ({ design: row.design, homes: row.homes, heated_sf: row.heatedSf })),
      { design: ALLOWANCE_DESIGN, homes: inventory.unassignedHomes, heated_sf: STAND_IN_ALLOWANCE_HOME_SF },
    ]));
    expect(mix.reduce((sum, row) => sum + row.homes, 0)).toBe(plan.summary.lots);
    expect(cents(mix.reduce((sum, row) => sum + row.homes * row.heated_sf, 0)))
      .toBe(cents(plan.workbook.home_sf * plan.workbook.homes));
  });

  it.todo('NEW-1: one count of empty lots on every look, in the Homes panel and in Financials, while homes are being chosen and after');
  tie('NUM-10(c): impervious area, sq ft', () => imperviousArea(plan), { atLeast: 1 });
  it.todo('NUM-8: an accepted edit changes the revision, the takeoff and the pricing request together');
});
