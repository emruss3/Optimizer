import { describe, expect, it } from 'vitest';
import { financialsPlan } from '../api/planFinancials';
import type { MassingData } from '../ui/massingData';
import { gradingReport } from './gradingReport';
import { planUtilities, siteTakeoff } from './siteTakeoff';
import type { Grade, Terrain } from './terrain';

// Synthetic single lot. The 0 Martingale trace showed the result on screen, not the parcel's geometry.
const terrain: Terrain = {
  heightAt: () => 0, outside: () => 0, zeroFt: 500, elevationFt: () => 500,
  source: 'test', samples: 1, rangeFt: [500, 500],
};
const house = { id: 'sfv1-pad-1', building: true, detached: true, polygon: [[[0, 40], [10, 40], [10, 52], [0, 52], [0, 40]]] };
const driveway = { id: 'sfv1-drive-1', kind: 'driveway', polygon: [[[3, 0], [7, 0], [7, 40], [3, 40], [3, 0]]] };
const grade = { terrain, pads: new Map([[house.id, 0]]), padList: [], profiles: [], walls: [] } as unknown as Grade;
const lot = (drive: boolean, streetY: number): MassingData => ({
  terrain, polygons: drive ? [house, driveway] : [house], roads: [{ path: [[-5, streetY], [15, streetY]] }],
  lots: [house.polygon[0]], curbs: [], walks: [],
} as unknown as MassingData);

describe('one-lot service takeoff (LIVE-8)', () => {
  it('uses the same length as the grading schedule for each service and the budget', () => {
    const data = lot(true, -5);
    const plan = planUtilities(data, grade)!;
    const length = gradingReport({ existing: terrain, grade, polygons: [house, driveway] }).drives[0]!.lengthFt;
    expect(length).toBeGreaterThan(100);
    expect(plan.singleDriveFt).toBe(length);
    expect(plan.water.services[0]?.lengthFt).toBe(length);
    expect(plan.electric.services[0]?.lengthFt).toBe(length);
    expect(plan.sewer.laterals[0]?.lengthFt).toBe(length);
    const site = siteTakeoff(data, grade, plan)!;
    expect(financialsPlan({ kind: 'sf', units: 1, siteTakeoff: { ...site } })).toMatchObject({
      n_homes: 1, site_takeoff: 'plan', metrics: { water_service_lf: Math.round(length), sewer_lateral_lf: Math.round(length) },
    });
  });

  it.each([false, true])('withholds disconnected services and their cost even with a public street on the map (drive drawn %s)', drive => {
    const data = lot(drive, 40 - 1950.5 * 0.3048);
    const plan = planUtilities(data, grade)!;
    expect(plan.singleDriveFt).toBeNull();
    expect(plan.water.services).toEqual([]);
    expect(plan.electric.services).toEqual([]);
    expect(plan.sewer.laterals).toEqual([]);
    expect(siteTakeoff(data, grade, plan)).toBeNull();
    expect(financialsPlan({ kind: 'sf', units: 1, siteTakeoff: null })).toEqual({ product: 'sfd', n_homes: 1, metrics: {} });
  });

  it('does not bridge an eight-metre gap between the driveway and the house', () => {
    const data = lot(true, 0);
    const detached = { ...driveway, polygon: [[[3, 0], [7, 0], [7, 32], [3, 32], [3, 0]]] };
    const plan = planUtilities({ ...data, polygons: [house, detached] } as MassingData, grade)!;
    expect(plan.singleDriveFt).toBeNull();
    expect(plan.water.services).toEqual([]);
  });

  it('leaves a multi-lot plan with a single placed home on its existing service rules', () => {
    const data = lot(false, -5);
    const plan = planUtilities({ ...data, lots: [...data.lots, ...data.lots] }, grade)!;
    expect(plan.singleDriveFt).toBeUndefined();
    expect(plan.water.services).toHaveLength(1);
  });
});
