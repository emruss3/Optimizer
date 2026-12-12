import type { Element, SiteMetrics } from '../../../engine/types';
import { parkingSupplyTruth } from './parkingFacility';
import { garageLevelStalls } from './parkingRecord';

export const isPlanParking = (e: Element) =>
  e.id.startsWith('mfgen-') && (e.type === 'parking' || e.type === 'parking-bay');

/** Keep the building program and the parking targets. Recount only supply, from the remaining drawing.
 * In particular a missing podium plate may never inherit its engine stall count or its basement costs. */
export function removePlanParking(elements: Element[], metrics: SiteMetrics, ids: string[]) {
  const next = elements.filter(e => !isPlanParking(e) || !ids.includes(e.id));
  if (next.length === elements.length) return null;
  const parking = next.filter(e => isPlanParking(e) && !e.properties.apron);
  const garage = parking.some(e => e.properties.structured === true);
  const surface = parking.some(e => e.properties.structured !== true);
  // Passing the old metrics would fall back to the deleted element's supply on an empty sheet.
  const truth = parkingSupplyTruth(parking, null);
  const levels = garage && parking.some(e => e.properties.operable === true)
    ? garageLevelStalls(next) : null;
  const structured = levels?.reduce((sum, l) => sum + l.drawn, 0) ?? truth.structuredAuthoritative;
  const drawn = surface ? truth.drawnSurface : 0;
  const provided = drawn == null || (garage && structured == null) ? null : drawn + (structured ?? 0);
  const revised = { ...metrics };
  for (const key of [
    'stallsProvided', 'stallsDrawn', 'stallsStructured', 'stallsReported', 'stallsModeled', 'stallsSchematic',
    'stallsReachable', 'stallsFitted', 'stallsEligibleSurface', 'stallsScreenFailures', 'garageLevelStalls',
    'parkingCountNote', 'parkingPctOfPlacedNeed', 'parkingPctOfMaxNeed', 'engineParking', 'parkingLimited',
  ] as const) delete revised[key];
  // The supply changed, but the market target may still refer to an earlier home count.
  if (metrics.parkingMarketTarget != null && metrics.engineParking?.ratioHomes != null) {
    revised.engineParking = { ratioHomes: metrics.engineParking.ratioHomes, ratio: null, unitProgramStalls: null };
  }
  if (!garage) delete revised.parkingStrategy;
  if (drawn != null) revised.stallsDrawn = drawn;
  if (structured != null) revised.stallsStructured = structured;
  if (levels?.length) revised.garageLevelStalls = levels;
  if (provided != null) revised.stallsProvided = provided;
  revised.parkingRatio = provided != null && metrics.totalUnits ? provided / metrics.totalUnits : 0;
  revised.parkingEdited = true;
  revised.parkingStatus = 'needs_verification';
  revised.parkingStatusReason = parking.length
    ? 'Parking was edited. Check the remaining stalls and their access.'
    : 'No parking remains on this plan. The homes still need parking.';
  return { elements: next, metrics: revised };
}
