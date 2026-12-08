/** The Grading tab's measurements (owner, 12-07: a cut/fill module "so that we know what's happening and that it's
 *  actually working correctly"). */
import { describe, expect, it } from 'vitest';
import { gradingReport } from './gradingReport';
import type { Terrain } from './terrain';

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
});
