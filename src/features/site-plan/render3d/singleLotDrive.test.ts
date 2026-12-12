import { describe, expect, it } from 'vitest';
import { financialsPlan } from '../api/planFinancials';
import fixture from '../api/__fixtures__/brightwood-594571.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { placeStarterHomesWithReport } from '../housing/starterHomes';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { driveLengthNote } from '../ui/driveLength';
import { drivewayCentreline } from './driveAccess';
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
    expect(length).toBe(131.2); // 40 m of pavement including the two ends
    expect(plan.singleDriveFt).toBe(length);
    expect(plan.water.services[0]?.lengthFt).toBe(length);
    expect(plan.electric.services[0]?.lengthFt).toBe(length);
    expect(plan.sewer.laterals[0]?.lengthFt).toBe(length);
    const site = siteTakeoff(data, grade, plan)!;
    expect(financialsPlan({ kind: 'sf', units: 1, siteTakeoff: { ...site } })).toMatchObject({
      n_homes: 1, site_takeoff: 'plan', metrics: { water_service_lf: Math.round(length), sewer_lateral_lf: Math.round(length) },
    });
  });

  it('measures the driveway all the way from the garage to the street at 3004 Brightwood', () => {
    // Captured lot and home placement. The engine stub was replaced by a wider driveway.
    // Even the nearest house corner is over 27 ft from the frontage. The thinned line alone was 9.8 ft.
    const base = sfV1ToElements(fixture as unknown as SfV1Response).elements;
    const parcel = base.find(e => e.id === 'sfv1-lot-1')!.geometry;
    const placed = placeStarterHomesWithReport(base, parcel, { stories: 3 });
    const data = { ...buildMassingData(placed.elements, { parcelRing: parcel.coordinates[0] as number[][] }), terrain };
    // The 53 ft frontage is the edge the engine driveway touches.
    const front = data.parcelRing!.map(p => [p[0]!, p[1]!] as [number, number]);
    const end = front.findIndex((p, i) => i > 0 && Math.abs(Math.hypot(p[0] - front[i - 1]![0], p[1] - front[i - 1]![1]) / 0.3048 - 53) < 1);
    expect(end).toBeGreaterThan(0);
    const plan = planUtilities(data, grade, undefined, [[front[end - 1]!, front[end]!]])!;
    const length = gradingReport({ existing: terrain, grade, polygons: data.polygons }).drives[0]!.lengthFt;
    expect(length).toBeCloseTo(33, 0);
    expect(plan.singleDriveFt).toBe(length);
    expect(plan.water.services[0]?.lengthFt).toBe(length);
    expect(plan.electric.services[0]?.lengthFt).toBe(length);
    expect(plan.sewer.laterals[0]?.lengthFt).toBe(length);
    expect(driveLengthNote(plan.singleDriveFt, fixture.notes)).toContain('The original 21 ft estimate was not used for pricing.');
    const site = siteTakeoff(data, grade, plan)!;
    expect(financialsPlan({ kind: 'sf', units: 1, siteTakeoff: { ...site } })).toMatchObject({
      n_homes: 1, site_takeoff: 'plan', metrics: { water_service_lf: 33, sewer_lateral_lf: 33 },
    });
  });

  it('keeps the bends of a curved drive and reaches both ends of the pavement', () => {
    const arc = (r: number) => Array.from({ length: 37 }, (_, i) => [r * Math.cos(i * Math.PI / 72), r * Math.sin(i * Math.PI / 72)]);
    const bend = { ...driveway, polygon: [[...arc(22), ...arc(18).reverse(), [22, 0]]] };
    const home = { ...house, polygon: [[[-6, 16], [0, 16], [0, 24], [-6, 24], [-6, 16]]] };
    const data = { ...lot(true, 0), polygons: [home, bend], roads: [{ path: [[12, 0], [30, 0]] }] } as MassingData;
    const plan = planUtilities(data, grade)!;
    const length = gradingReport({ existing: terrain, grade, polygons: [home, bend] }).drives[0]!.lengthFt;
    // Quarter-circle with a 20 m centre radius, approximately 103 ft.
    expect(Math.abs(length - 10 * Math.PI / 0.3048)).toBeLessThan(1);
    expect(plan.singleDriveFt).toBe(length);
    const path = plan.sewer.laterals[0]!.path;
    expect(path[0]![0]).toBeCloseTo(0);
    expect(path[path.length - 1]![1]).toBeCloseTo(0);
  });

  it('does not extend a shared drive through a junction', () => {
    const fork: [number, number][] = [[0, 0], [4, 0], [4, 25], [14, 25], [14, 29], [4, 29], [4, 50], [0, 50], [0, 0]];
    expect(drivewayCentreline(fork, true)).toEqual(drivewayCentreline(fork));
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

  it('keeps the original drive profile on a subdivision with one placed home', () => {
    const data = lot(true, -5);
    const lots = [...data.lots, ...data.lots];
    const plan = planUtilities({ ...data, lots }, grade)!;
    expect(plan.singleDriveFt).toBeUndefined();
    const report = gradingReport({ existing: terrain, grade, polygons: [house, driveway], lotCount: lots.length });
    expect(report.drives[0]!.lengthFt).toBe(116.5);
  });

  it('leaves a multi-lot plan with a single placed home on its existing service rules', () => {
    const data = lot(false, -5);
    const plan = planUtilities({ ...data, lots: [...data.lots, ...data.lots] }, grade)!;
    expect(plan.singleDriveFt).toBeUndefined();
    expect(plan.water.services).toHaveLength(1);
  });
});
