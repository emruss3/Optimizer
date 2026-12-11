/** The Grading tab's measurements (owner, 12-07: a cut/fill module "so that we know what's happening and that it's
 *  actually working correctly"). */
import { describe, expect, it } from 'vitest';
import { disturbedForPricing, gradingReport, measureWalkReading, walkReadingFromFinished, walkReadingLine } from './gradingReport';
import { DRIVE_LIMIT_PCT, driveOverLimit } from './driveLimit';
import { STREET_STANDARDS } from './streetDesign';
import type { Terrain } from './terrain';
import { buildMassingData } from '../ui/massingData';
import { gradeMassingSite } from './terrain';
import fs from 'node:fs';
import path from 'node:path';

const FT = 0.3048;
const plane = (h: (x: number, y: number) => number): Terrain => ({
  heightAt: h, outside: () => 0, zeroFt: 500, elevationFt: (x, y) => 500 + h(x, y) / FT, source: 'test', samples: 1, rangeFt: [490, 520],
});
// the survey rises 10% to the north; the finished ground holds a level pad at 2 m and a drive ramping up to it
const existing = plane((_x, y) => y * 0.1);
const finishedH = (x: number, y: number) => (y >= 20 && y <= 32 && x >= 0 && x <= 10) ? 2 : (x >= 3 && x <= 7 && y >= 0 && y < 20) ? (y / 20) * 2 : y * 0.1;
const house = { id: 'h1', building: true, polygon: [[[0, 20], [10, 20], [10, 32], [0, 32], [0, 20]]] };
const drive = { id: 'd1', kind: 'driveway', polygon: [[[3, 0], [7, 0], [7, 20], [3, 20], [3, 0]]] };

describe('the grading report', () => {
  it('measures cut and fill, the driveway profile and the pads, and sets the engine beside them', () => {
    const r = gradingReport({
      existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [{ building: 'h1', pad_elevation_ft: 506.6, lowest_ground_ft: 506.6, highest_ground_ft: 510.5, deepest_cut_ft: 3.9, deepest_fill_ft: 0 }], profiles: [], walls: [] },
      polygons: [house, drive], enginePadFt: { h1: 506.6 },
      engine: { cutCy: 40, fillCy: 0, netCy: -40, maxCutFt: 4, maxFillFt: 0, wallCount: 0, gradedAc: 0.1 },
      rates: { excavationCy: 30, wallFaceSf: 80 },
    });
    expect(r.earthwork.cutCy).toBeGreaterThan(0);
    expect(r.drives).toHaveLength(1);
    expect(r.drives[0]!.maxGradePct).toBeCloseTo(10, 0);
    expect(r.checks.find(c => c.id === 'drive.grade')!.pass).toBe(true);
    // the engine's pad levels are a reconciliation between two models, not a design check
    expect(r.checks.find(c => c.id === 'pad.engine')).toBeUndefined();
    expect(r.reconciliation.find(x => x.label === 'Pads at the engine elevation')!.agrees).toBe(true);
    expect(r.costs.earthwork).toBe(Math.max(r.earthwork.cutCy, r.earthwork.fillCy) * 30);
    // with a borrow rate, priced as the pro forma prices it: the cut as excavation, the net import as borrow
    const priced = gradingReport({
      existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] },
      polygons: [house, drive], rates: { excavationCy: 30, wallFaceSf: 80, borrowCy: 15 },
    });
    const imported = Math.max(0, priced.earthwork.fillCy - priced.earthwork.cutCy);
    expect(priced.costs.earthwork).toBe(Math.round(priced.earthwork.cutCy * 30 + imported * 15));
    // a site with surplus cut pays per dump-truck load to export it
    const cutHeavy = gradingReport({
      existing: plane((_x, y) => y * 0.1 + 3), grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] },
      polygons: [house, drive], rates: { excavationCy: 30, wallFaceSf: 80, borrowCy: 15, haulLoad: 500, haulCyPerLoad: 10 },
    });
    const surplus = cutHeavy.earthwork.cutCy - cutHeavy.earthwork.fillCy;
    expect(surplus).toBeGreaterThan(0);
    expect(cutHeavy.costs.earthwork).toBe(Math.round(cutHeavy.earthwork.cutCy * 30 + Math.ceil(surplus / 10) * 500));
    expect(r.map.depthM.some(v => v < -0.5)).toBe(true);
  });

  it('reports the ground graded off the property, and passes when it stays on it', () => {
    const base = {
      existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] },
      polygons: [house, drive],
    };
    // a property line around all the work: nothing graded off it
    const roomy = gradingReport({ ...base, site: [[-30, -30], [40, -30], [40, 60], [-30, 60], [-30, -30]] });
    expect(roomy.site!.acres).toBeCloseTo((70 * 90) / 4046.86, 1);
    expect(roomy.site!.offsiteAcres).toBe(0);
    expect(roomy.checks.find(c => c.id === 'site.limit')!.pass).toBe(true);
    // a property line through the house pad: the pad's cut past it is off-site grading
    const tight = gradingReport({ ...base, site: [[-30, -30], [40, -30], [40, 24], [-30, 24], [-30, -30]] });
    expect(tight.site!.offsiteAcres).toBeGreaterThan(0);
  });

  it('finds steps and steep cross-slopes in a sidewalk, and a driveway over 12%', () => {
    // a 1.5 m walk with a 20 cm step at x = 10 and a 10% cross-fall; a drive rising 3 m in 10 m
    const stepped = plane((x, y) => (x > 10 ? 0.2 : 0) + (y < 0 ? 0 : 0) + (y > 40 ? (y - 40) * 0.1 : 0) + (x > 30 && x < 34 && y < 10 ? (y / 10) * 3 : 0) + (Math.abs(y - 50) < 1 ? (y - 50) * 0.1 : 0));
    const r = gradingReport({
      existing: plane(() => 0), grade: { terrain: stepped, pads: new Map(), padList: [], profiles: [], walls: [] },
      polygons: [{ id: 'h2', building: true, polygon: [[[28, 10], [36, 10], [36, 18], [28, 18], [28, 10]]] }, { id: 'd2', kind: 'driveway', polygon: [[[30, 0], [34, 0], [34, 10], [30, 10], [30, 0]]] }],
      walks: [{ id: 'w', path: [[0, 50], [20, 50]], widthM: 1.5 }],
    });
    expect(r.walks[0]!.steps).toBeGreaterThan(0);
    expect(r.walks[0]!.maxCrossPct).toBeGreaterThan(5);
    expect(r.checks.find(c => c.id === 'walk.steps')!.pass).toBe(false);
    expect(r.checks.find(c => c.id === 'drive.grade')!.pass).toBe(false);
  });

  // site audit 12-10, GP-6: a plan with no retaining wall has no wall line in the budget, and the Earthwork cost tile
  // then read "n/a" because the rates needed both
  it('prices the earthwork with no wall rate, and leaves the wall cost unpriced', () => {
    const r = gradingReport({
      existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] },
      polygons: [house, drive], rates: { excavationCy: 30 },
    });
    expect(r.costs.earthwork).toBe(Math.max(r.earthwork.cutCy, r.earthwork.fillCy) * 30);
    expect(r.costs.earthwork).toBeGreaterThan(0);
    expect(r.costs.walls).toBeNull();
    // with no rates at all, neither is priced
    const bare = gradingReport({ existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] }, polygons: [house, drive] });
    expect(bare.costs).toEqual({ earthwork: null, walls: null });
  });

  // site audit 12-10, GP-3: 1023 21st Ave N read 4.65 ac disturbed on a 2.88 ac site
  it('splits the disturbed ground into the property and what is past the line, and never reports more than the site on it', () => {
    const base = {
      existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] },
      polygons: [house, drive],
    };
    const whole = gradingReport(base);
    const tight = gradingReport({ ...base, site: [[-30, -30], [40, -30], [40, 24], [-30, 24], [-30, -30]] });
    // the property line changes where the work is counted, not the work
    expect(tight.earthwork.cutCy).toBe(whole.earthwork.cutCy);
    expect(tight.earthwork.fillCy).toBe(whole.earthwork.fillCy);
    expect(tight.earthwork.disturbedAcres).toBe(whole.earthwork.disturbedAcres);
    const d = tight.earthwork.disturbedSf!;
    expect(d.property).toBeGreaterThan(0);
    expect(d.offProperty).toBeGreaterThan(0);
    expect((d.property + d.rightOfWay + d.offProperty) / 43560).toBeCloseTo(whole.earthwork.disturbedAcres, 2);
    expect(tight.site!.onsiteAcres).toBeLessThanOrEqual(tight.site!.acres);
    expect(tight.site!.offsiteAcres).toBeCloseTo(d.offProperty / 43560, 2);
    // priced on the property and the street right-of-way; sodded on the property only
    expect(disturbedForPricing(tight.earthwork)).toEqual({ permitSf: d.property + d.rightOfWay, plantedSf: d.property });
    // with no property line the whole disturbed area stands, as before
    expect(disturbedForPricing(whole.earthwork)).toEqual({ permitSf: Math.round(whole.earthwork.disturbedAcres * 43560), plantedSf: Math.round(whole.earthwork.disturbedAcres * 43560) });
  });

  // site audit 12-10, GP-5 (report half): 451 Ponder Pl, floors cut up to 6 ft into the hill and "RETAINING WALLS 0"
  it('fails a floor cut 4 ft into a slope with no wall listed, and names it; a wall there or a 3:1 bank passes', () => {
    // ground rising 10% to the north; the floor is 4 ft below the ground at its uphill wall (y = 32), and the cut
    // bank stands straight up 0.5 m behind that wall
    const cutFt = 4, floor = 3.2 - cutFt * FT;
    const cliff = (x: number, y: number) => (x >= -0.5 && x <= 10.5 && y >= 19.5 && y <= 32.5) ? floor : y * 0.1;
    const grade = (h: (x: number, y: number) => number, walls: Array<{ path: Array<[number, number]>; bottomM: number; topM: number; height_ft: number; length_ft: number; face_sf: number }> = []) =>
      ({ terrain: plane(h), pads: new Map([['h1', floor]]), padList: [{ building: 'h1', pad_elevation_ft: 500 + floor / FT, lowest_ground_ft: 500 + 2 / FT, highest_ground_ft: 500 + 3.2 / FT, deepest_cut_ft: cutFt, deepest_fill_ft: 0 }], profiles: [], walls });
    const r = gradingReport({ existing, grade: grade(cliff), polygons: [house] });
    const check = r.checks.find(c => c.id === 'pad.bank')!;
    expect(check.pass).toBe(false);
    expect(r.padBanks).toHaveLength(1);
    expect(r.padBanks[0]!.id).toBe('h1');
    expect(r.padBanks[0]!.bankFt).toBeGreaterThan(3.5);
    expect(r.padBanks[0]!.bankFt).toBeLessThan(5);
    expect(check.value).toMatch(/^1 of 1 with no wall, to \d/);
    expect(check.detail).toContain(`${r.pads[0]!.label} ${r.padBanks[0]!.bankFt} ft`);
    // the same bank held by a listed retaining wall is not a failure
    const wall = { path: [[-0.5, 19.5], [-0.5, 32.5], [10.5, 32.5], [10.5, 19.5]] as Array<[number, number]>, bottomM: floor, topM: 3.25, height_ft: 4.2, length_ft: 121, face_sf: 508 };
    const walled = gradingReport({ existing, grade: grade(cliff, [wall]), polygons: [house] });
    expect(walled.padBanks).toHaveLength(0);
    expect(walled.checks.find(c => c.id === 'pad.bank')!.pass).toBe(true);
    // nor is the same cut laid back at the tie-in slope
    const run = STREET_STANDARDS.tieInRun;
    const sloped = (x: number, y: number) => {
      if (x >= 0 && x <= 10 && y >= 20 && y <= 32) return floor;
      const d = Math.hypot(Math.max(0 - x, 0, x - 10), Math.max(20 - y, 0, y - 32));
      return Math.min(y * 0.1, floor + d / run);
    };
    const laidBack = gradingReport({ existing, grade: grade(sloped), polygons: [house] });
    expect(laidBack.padBanks).toHaveLength(0);
    expect(laidBack.checks.find(c => c.id === 'pad.bank')!.pass).toBe(true);
    // a floor set on the hillside with the ground above it left alone is not a bank
    const onGrade = gradingReport({ existing, grade: { ...grade((x, y) => (x >= 0 && x <= 10 && y >= 20 && y <= 32) ? 2 : y * 0.1), pads: new Map([['h1', 2]]) }, polygons: [house] });
    expect(onGrade.padBanks).toHaveLength(0);
    // no building on the plan: not evaluated, not passed
    expect(gradingReport({ existing, grade: { terrain: plane((_x, y) => y * 0.1), pads: new Map(), padList: [], profiles: [], walls: [] }, polygons: [drive] }).checks.find(c => c.id === 'pad.bank')!.notEvaluated).toBe(true);
  });

  // site audit 12-10, GRD-10: the screen said 12%, the Grading tab passed 12.5%
  it('holds driveways to the one limit in the street standards', () => {
    expect(DRIVE_LIMIT_PCT).toBe(STREET_STANDARDS.driveMaxGrade * 100);
    expect(DRIVE_LIMIT_PCT).toBe(12);
    expect(driveOverLimit(12)).toBe(false);
    expect(driveOverLimit(12.1)).toBe(true);
    // a drive rising 12.4% passed under the old half-point allowance; it is over the limit
    const ramp = (pct: number) => plane((x, y) => (x >= 3 && x <= 7 && y >= 0 && y < 20) ? y * pct / 100 : 0);
    const at = (pct: number) => gradingReport({ existing: plane(() => 0), grade: { terrain: ramp(pct), pads: new Map(), padList: [], profiles: [], walls: [] }, polygons: [house, drive] })
      .checks.find(c => c.id === 'drive.grade')!;
    expect(at(12.4).pass).toBe(false);
    expect(at(12.4).limit).toBe('12% max');
    expect(at(11.5).pass).toBe(true);
  });

  // site audit 12-10, GP-7 / 3D-7: the Grading tab wrote steps:0 for every exact finished walk while the
  // 3D panel printed "no modeled steps" as fixed text
  it('measures steps on a finished walk, and the Grade evidence reading matches the Grading tab', () => {
    // a 1.5 m walk with a 20 cm step at x = 10
    const stepped = plane((x) => (x > 10 ? 0.2 : 0));
    const stations = Array.from({ length: 21 }, (_, i) => {
      const x = i, y = 50, z = x > 10 ? 0.2 : 0;
      return { at: [x, y] as [number, number], z };
    });
    const heightAt = (x: number, y: number) => {
      if (Math.abs(y - 50) > 0.8) return null;
      return x > 10 ? 0.2 : 0;
    };
    const finished = {
      id: 'frontage-1', kind: 'frontage' as const, widthM: 1.5, stations, sections: [] as Array<[[number, number, number], [number, number, number]]>,
      triangles: [], bounds: [0, 20, 49, 51] as const, maxRunningPct: 0, maxCrossPct: 0, maxAdjustmentM: 0,
      heightAt, near: () => null,
    };
    const panel = walkReadingFromFinished(finished);
    expect(panel.steps).toBeGreaterThan(0);
    const r = gradingReport({
      existing: plane(() => 0),
      grade: { terrain: stepped, pads: new Map(), padList: [], profiles: [], walls: [], finishedWalks: [finished] },
      polygons: [house],
    });
    const tab = r.walks.find(w => w.id === 'frontage-1')!;
    expect(tab.steps).toBe(panel.steps);
    expect(tab.maxRunningPct).toBe(panel.maxRunningPct);
    expect(tab.maxCrossPct).toBe(panel.maxCrossPct);
    // the shared helper and the report agree on a ribbon walk too
    const ribbon = measureWalkReading('w', [[0, 50], [20, 50]], 1.5, (x, y) => stepped.heightAt(x, y))!;
    expect(ribbon.steps).toBeGreaterThan(0);
  });

  it('says not measured for a finished walk too short or too narrow to sample', () => {
    const stub = {
      id: 'stub', widthM: 0.4, stations: [{ at: [0, 0] as [number, number], z: 0 }],
      heightAt: () => 0 as number | null,
    };
    const reading = walkReadingFromFinished(stub);
    expect(reading.notMeasured).toBe(true);
    expect(walkReadingLine(reading)).toBe('not measured');
  });

  it('marks alley grade not evaluated when the plan has an alley and no street profile', () => {
    const alley = { id: 'a1', kind: 'alley', polygon: [[[0, 0], [4, 0], [4, 30], [0, 30], [0, 0]]] };
    const r = gradingReport({
      existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] },
      polygons: [house, alley],
    });
    expect(r.checks.find(c => c.id === 'street.grade')!.notEvaluated).toBe(true);
    expect(r.checks.find(c => c.id === 'alley.grade')!.notEvaluated).toBe(true);
    expect(r.checks.find(c => c.id === 'alley.grade')!.value).toMatch(/No alley profile/);
  });
});

describe('GP-7 / 3D-7 on the 1023 21st Ave N capture', () => {
  it('lists the same finished-walk step counts on the Grading tab and the Grade evidence panel', () => {
    const file = path.resolve('docs/audit/2026-12-10/grade-harness/plans/mf553602.json');
    if (!fs.existsSync(file)) return;
    const cap = JSON.parse(fs.readFileSync(file, 'utf8')) as { elements: unknown[]; opts?: Record<string, unknown> };
    const data = buildMassingData(cap.elements as never, cap.opts as never);
    const grade = gradeMassingSite(data);
    expect(grade).toBeTruthy();
    if (!grade?.finishedWalks?.length) return;
    const report = gradingReport({
      existing: data.terrain!,
      grade,
      polygons: data.polygons,
      walks: data.walks,
    });
    const panelWalks = grade.finishedWalks.filter(w => w.kind !== 'entry').map(walkReadingFromFinished);
    for (const panel of panelWalks) {
      const tab = report.walks.find(w => w.id === panel.id);
      expect(tab, `Grading tab missing walk ${panel.id}`).toBeTruthy();
      expect(tab!.steps).toBe(panel.steps);
      expect(tab!.maxRunningPct).toBe(panel.maxRunningPct);
      expect(tab!.maxCrossPct).toBe(panel.maxCrossPct);
    }
  });
});
