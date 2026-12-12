import { expect, it } from 'vitest';
import type { Element, SiteMetrics } from '../../../engine/types';
import { stallsAgainstMarketTarget } from '../ui/parkingCounts';
import { editedParkingLimit } from './countLimits';
import { removePlanParking } from './manualParkingEdit';

const metrics = {
  totalUnits: 10, parkingMarketTarget: 12, stallsRequired: 8, stallsProvided: 15,
  parkingRatio: 1.5, stallsReachable: 14, stallsFitted: 13, stallsEligibleSurface: 12, stallsReported: 15,
} as SiteMetrics;
const bay = (id: string, stalls?: number): Element => ({
  id: 'mfgen-' + id, type: 'parking', name: id, properties: { stalls },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] },
  metadata: { source: 'ai-generated', createdAt: '', updatedAt: '' },
});

it('counts remaining bays and invalidates the old screen without changing the program or targets', () => {
  const parking = [bay('a', 9), bay('b', 6)];
  const revised = removePlanParking(parking, metrics, ['mfgen-a'])!;
  expect(revised.elements).toEqual([parking[1]]);
  expect(revised.metrics).toMatchObject({
    totalUnits: 10, parkingMarketTarget: 12, stallsRequired: 8, parkingStatus: 'needs_verification',
    stallsDrawn: 6, stallsProvided: 6, parkingRatio: 0.6,
  });
  for (const k of ['stallsReachable', 'stallsFitted', 'stallsReported', 'stallsEligibleSurface']) {
    expect(revised.metrics).not.toHaveProperty(k);
  }
  expect(metrics.stallsProvided).toBe(15);
  expect(removePlanParking(parking, metrics, ['unknown'])).toBeNull();
});

it('keeps the original market target basis while discarding stale supply and ratios', () => {
  const original: SiteMetrics = {
    ...metrics, stallsRequired: 0, parkingRequiredBasis: 'No minimum',
    engineParking: { unitProgramStalls: 15, ratio: 1.875, ratioHomes: 8 },
  };
  const edited = removePlanParking([bay('a', 9), bay('b', 6)], original, ['mfgen-a'])!;
  expect(stallsAgainstMarketTarget(edited.metrics)).toEqual({ drawn: 6, target: 12, targetHomes: 8 });
  expect(edited.metrics.engineParking).toEqual({ ratioHomes: 8, ratio: null, unitProgramStalls: null });
  expect(edited.metrics.parkingRatio).toBe(0.6);
  expect(edited.metrics.parkingEdited).toBe(true);
  expect(editedParkingLimit(10, stallsAgainstMarketTarget(edited.metrics)).text)
    .toContain('6 stalls against a 12-stall market target (set for the 8 homes the engine first laid out), 6 short');
});

it('distinguishes uncounted parking from deleting all parking', () => {
  const edited = removePlanParking([bay('a', 9), bay('b')], metrics, ['mfgen-a'])!;
  expect(edited.metrics.stallsProvided).toBeUndefined();
  expect(editedParkingLimit(10, stallsAgainstMarketTarget(edited.metrics)).text).toContain('Check the remaining stalls');
  const empty = removePlanParking(edited.elements, edited.metrics, ['mfgen-b'])!;
  expect(empty.metrics.stallsProvided).toBe(0);
  expect(editedParkingLimit(10, stallsAgainstMarketTarget(empty.metrics)).text).toContain('No parking remains');
});

it('does not treat a remaining driveway apron as parking supply', () => {
  const apron = { ...bay('apron'), properties: { apron: true } };
  const revised = removePlanParking([bay('a', 9), apron], metrics, ['mfgen-a'])!;
  expect(revised.elements).toEqual([apron]);
  expect(revised.metrics.stallsProvided).toBe(0);
  expect(revised.metrics.parkingStatusReason).toContain('No parking remains');
});
