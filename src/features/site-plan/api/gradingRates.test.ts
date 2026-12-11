/** Site audit 12-10, GP-6 and NUM-10d: the Grading tab's Earthwork cost on a plan with no retaining wall. */
import { describe, expect, it } from 'vitest';
import { gradingRates } from './gradingRates';
import { gradingReport } from '../render3d/gradingReport';
import type { Terrain } from '../render3d/terrain';

const FT = 0.3048;
const plane = (h: (x: number, y: number) => number): Terrain => ({
  heightAt: h, outside: () => 0, zeroFt: 500, elevationFt: (x, y) => 500 + h(x, y) / FT, source: 'test', samples: 1, rangeFt: [490, 520],
});

describe('the rates the Grading tab prices at', () => {
  it('reads the earthwork rate when the budget has no retaining-wall line', () => {
    // 2622 W Heiman St as the audit read it: earthwork and haul-off priced, no wall on the plan
    const rates = gradingRates([
      { line: 'Earthwork (cut, 3,360 CY)', qty: 3360, rate: 11, amount: 36959 },
      { line: 'Export surplus (haul off, 80 CY)', qty: 8, rate: 500, amount: 4000 },
      { line: 'Paving', qty: 20000, rate: 6 },
    ]);
    expect(rates).toEqual({ excavationCy: 11, haulLoad: 500, haulCyPerLoad: 10 });
    expect(rates && 'wallFaceSf' in rates).toBe(false);
  });

  it('carries the wall and borrow rates when their lines are there', () => {
    expect(gradingRates([
      { line: 'Earthwork (cut)', rate: 10 }, { line: 'Retaining walls', rate: 80 }, { line: 'Import fill (borrow)', rate: 15 },
    ])).toEqual({ excavationCy: 10, wallFaceSf: 80, borrowCy: 15 });
  });

  it('gives no rates without an earthwork line, or without a budget', () => {
    expect(gradingRates([{ line: 'Retaining walls', rate: 80 }])).toBeUndefined();
    expect(gradingRates([])).toBeUndefined();
    expect(gradingRates(null)).toBeUndefined();
  });

  it('prices the Grading tab\'s earthwork from a budget with no wall line', () => {
    const existing = plane((_x, y) => y * 0.1);
    const finished = plane((x, y) => (y >= 20 && y <= 32 && x >= 0 && x <= 10) ? 2 : y * 0.1);
    const r = gradingReport({
      existing, grade: { terrain: finished, pads: new Map([['h1', 2]]), padList: [], profiles: [], walls: [] },
      polygons: [{ id: 'h1', building: true, polygon: [[[0, 20], [10, 20], [10, 32], [0, 32], [0, 20]]] }],
      rates: gradingRates([{ line: 'Earthwork (cut)', rate: 10 }])!,
    });
    expect(r.earthwork.cutCy).toBeGreaterThan(0);
    expect(r.costs.earthwork).toBe(Math.max(r.earthwork.cutCy, r.earthwork.fillCy) * 10);
    expect(r.costs.walls).toBeNull();
  });
});
