/**
 * A townhome plan's site work is taken off the drawn site (site audit 12-10, NUM-6 / GP-4 / TH-2; owner, 12-10: the
 * grading plan "should drive the sitework cost in the financials").
 *
 * The plan is the audit's own capture of 2622 W Heiman St (parcel 667574, Neighborhood > Townhomes, 32 townhomes on one
 * alley with two guest pockets): the elements and options the live site drew, replayed through the app's own model and
 * grading. On `main` its takeoff was null, so the pro forma priced the site at $39,097 a lot with no line taken off.
 */
import fs from 'fs';
import path from 'path';
import polygonClipping from 'polygon-clipping';
import { describe, expect, it } from 'vitest';
import { buildMassingData } from '../ui/massingData';
import { financialsPlan } from '../api/planFinancials';
import { gradeMassingSite } from './terrain';
import { planUtilities, siteTakeoff, utilityHomes } from './siteTakeoff';

type P = [number, number];
const FT = 0.3048, SF = FT * FT;
const capture = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/audit/2026-12-10/grade-harness/plans/th667574.json'), 'utf8')) as
  { elements: Array<{ id: string }>; opts: { pedestrianFrontage: number[][] } & Record<string, unknown> };
const build = (elements = capture.elements) => {
  const data = buildMassingData(elements as never, capture.opts as never);
  const grade = gradeMassingSite(data)!;
  const frontage = [capture.opts.pedestrianFrontage.map(p => { const q = data.toLocal(p as never); return [q[0]!, q[1]!] as P; })];
  const utilities = planUtilities(data, grade, undefined, frontage);
  return { data, grade, frontage, utilities, takeoff: siteTakeoff(data, grade, utilities) };
};
const shapeOf = (q: { polygon: number[][][] }) => q.polygon.map(r => r.map(v => [v[0]!, v[1]!] as P));
const areaSf = (shapes: P[][][]) => (shapes.length ? polygonClipping.union(shapes[0]!, ...shapes.slice(1)) : [])
  .reduce((t, poly) => t + poly.reduce((u, r, i) => u + (i ? -1 : 1) * Math.abs(r.reduce((s, p, j) => { const q = r[(j + 1) % r.length]!; return s + p[0]! * q[1]! - q[0]! * p[1]!; }, 0) / 2), 0), 0) / SF;

describe('2622 W Heiman St, 32 townhomes: site work from the drawn site', () => {
  const { data, grade, utilities, takeoff } = build();
  const alley = data.polygons.filter(q => q.id === 'thv3-alley-1').map(shapeOf);
  const guests = data.polygons.filter(q => /^thv3-guest-/.test(String(q.id))).map(shapeOf);

  it('serves one home per townhome', () => {
    expect(capture.elements.filter(e => /^thv3-home-/.test(e.id))).toHaveLength(32);
    expect(utilityHomes(data, grade, id => id)).toHaveLength(32);
    expect(utilities!.sewer.laterals).toHaveLength(32);
    expect(utilities!.water.services).toHaveLength(32);
    expect(utilities!.electric.services).toHaveLength(32);
    expect(utilities!.checks.find(c => c.id === 'sewer.gravity')!.value).toBe('32 of 32');
    // every townhome backs onto the alley: no service is longer than the alley is wide
    for (const l of utilities!.sewer.laterals) expect(l.lengthFt).toBeLessThan(30);
  });

  it('lays the mains down the alley and out to W Heiman St', () => {
    expect(grade.profiles ?? []).toHaveLength(0);
    // 23,295 sq ft of alley about 24.5 ft wide: some 950 ft of centreline, less half a width at each of its four ends,
    // plus the run out to the street
    const centreFt = areaSf(alley) / 24.5;
    expect(utilities!.quantities.sewerMainLf).toBeGreaterThan(centreFt - 4 * 12.5);
    expect(utilities!.quantities.sewerMainLf).toBeLessThan(centreFt + 100);
    expect(utilities!.quantities.waterMainLf).toBe(utilities!.quantities.sewerMainLf);
    expect(utilities!.quantities.conduitLf).toBe(utilities!.quantities.sewerMainLf);
    expect(utilities!.quantities.manholes).toBeGreaterThanOrEqual(4);
    expect(utilities!.quantities.hydrants).toBe(Math.ceil(utilities!.quantities.waterMainLf / 500));
    expect(utilities!.checks.find(c => c.id === 'water.hydrants')!.pass).toBe(true);
    expect(utilities!.checks.find(c => c.id === 'mains.connection')!.value).toMatch(/^\d+ ft of sewer, water and electric from the plan's mains to the public street$/);
    expect(utilities!.existingMains).toHaveLength(1);
    // every main lies in the alley, but for the run out to the street
    const inAlley = (p: P) => polygonClipping.intersection(alley[0]!, [[[p[0] - 0.05, p[1] - 0.05], [p[0] + 0.05, p[1] - 0.05], [p[0] + 0.05, p[1] + 0.05], [p[0] - 0.05, p[1] + 0.05]]]).length > 0;
    const outside = utilities!.sewer.mains.filter(l => !l.every(inAlley));
    expect(outside).toHaveLength(1);
  });

  it('takes off the alley, the guest pockets, the garage aprons, the curb and the walks', () => {
    expect(takeoff).not.toBeNull();
    const t = takeoff!;
    expect(t.water_main_lf).toBeGreaterThan(0);
    expect(t.sewer_main_lf).toBeGreaterThan(0);
    expect(t.sewer_lateral_lf).toBeGreaterThan(32 * 10);
    expect(t.water_service_lf).toBeGreaterThan(32 * 10);
    // the paving is the alley and both guest pockets, and the 32 garage aprons where they are not already alley
    const drawn = areaSf([...alley, ...guests]);
    expect(Math.round(areaSf(alley))).toBe(23295);
    expect(Math.round(areaSf(guests))).toBe(972);
    expect(t.pave_sf).toBeGreaterThan(drawn);
    const aprons = (data.slabs ?? []).filter(s => s.approach?.kind === 'apron').map(shapeOf);
    expect(aprons).toHaveLength(32);
    expect(t.pave_sf).toBe(Math.round(areaSf([...alley, ...guests, ...aprons])));
    expect(t.curb_lf).toBeGreaterThan(1000);
    // the three frontage walks the grading plan finished, and the walks to the front doors
    expect(t.sidewalk_sf).toBeGreaterThan(1489);
    expect(t.footprint_sf).toBeGreaterThan(32 * 700);
  });

  it('sends the pro forma the same site keys a subdivision sends, with the itemize switch', () => {
    const plan = financialsPlan({ kind: 'th', units: 32, siteTakeoff: takeoff! })!;
    expect(plan.product).toBe('th');
    expect(plan.site_takeoff).toBe('plan');
    expect(plan.metrics).toMatchObject({ units: 32, pave_sf: takeoff!.pave_sf, curb_lf: takeoff!.curb_lf, sidewalk_sf: takeoff!.sidewalk_sf,
      water_main_lf: takeoff!.water_main_lf, water_service_lf: takeoff!.water_service_lf, hydrants: takeoff!.hydrants,
      sewer_main_lf: takeoff!.sewer_main_lf, sewer_lateral_lf: takeoff!.sewer_lateral_lf, manholes: takeoff!.manholes, conduit_lf: takeoff!.conduit_lf,
      storm_pipe_lf: takeoff!.storm_pipe_lf, inlets: takeoff!.inlets, light_poles: takeoff!.light_poles });
  });

  it('keeps the allowance for a plan that draws nothing to take off', () => {
    // the same townhomes with no alley, no guest pocket and no street on record: nothing to run a main in or tie into
    const bare = capture.elements.filter(e => !/^thv3-(alley|guest|street)-/.test(e.id));
    const data = buildMassingData(bare as never, { ...capture.opts, pedestrianFrontage: undefined } as never);
    const grade = gradeMassingSite(data)!;
    const none = siteTakeoff({ ...data, roads: [] }, grade, planUtilities({ ...data, roads: [] }, grade));
    expect(none).toBeNull();
    expect(financialsPlan({ kind: 'th', units: 32 })!.site_takeoff).toBeUndefined();
  });
});
