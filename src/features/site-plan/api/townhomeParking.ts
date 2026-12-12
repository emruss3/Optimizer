import type { Element, SiteMetrics } from '../../../engine/types';
import { findAuthoredHome } from '../scene/homeRenderIdentity';
import { requiredByCode } from './parkingRequired';
import { thBuiltSf, type ThV3Summary } from './thV3Plan';

const count = (n: unknown): number | null =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;

/** An assigned design replaces the engine pad. A schematic door, an apron or an alley proves no stall count. */
function privateStalls(p: Element['properties']): number | null {
  if (p.housingNeedsRecheck || p.housingStandIn || p.housingAssignmentSource === 'recorded' || p.housingPlacementKind === 'recorded') return null;
  if (!p.housingDesignId) return count(p.garageStalls);
  if (p.housingPlacementStatus !== 'placed' || typeof p.housingAssetVersion !== 'string') return null;
  const design = findAuthoredHome(p.housingDesignId, p.housingAssetVersion);
  if (!design?.attached || design.parking === 'pad' || p.housingAttachedGarage === false || p.houseGarage === false) return null;
  return count(design.cars);
}

export interface TownhomeParking {
  homes: number;
  garagesKnown: number;
  garageStalls: number;
  guestStalls: number | null;
  provided: number | null;
  ratio: number | null;
  required: number | null;
  complete: boolean;
  homeCountConflict: boolean;
  guestConflict: boolean;
}

/** LIVE-5. Use the committed drawing, including on reload and undo. Guest pockets split the guest count
 * across polygons. They and any saved site total are not extra stalls. A guest target is not code. */
export function townhomeParking(elements: Element[], summary: ThV3Summary | null, metrics: SiteMetrics | null): TownhomeParking | null {
  const rows = elements.filter(e => e.type === 'building' && e.id.startsWith('thv3-home-'));
  if (!rows.length) return null;
  const scheduled = count(summary?.homes) ?? count(metrics?.totalUnits);
  const homes = Math.max(scheduled ?? 0, rows.length);
  // As in the pricing takeoff, two claims on the same lot cannot establish two garages.
  const lot = (row: Element) => typeof row.properties.lotId === 'string' ? row.properties.lotId : row.id;
  const occurrences = (ids: string[]) => {
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  };
  const ids = occurrences(rows.map(r => r.id)), lots = occurrences(rows.map(lot));
  const homeCountConflict = (scheduled != null && scheduled !== rows.length) || ids.size !== rows.length || lots.size !== rows.length;
  let garagesKnown = 0, garageStalls = 0;
  for (const row of rows) {
    if (ids.get(row.id) !== 1 || lots.get(lot(row)) !== 1) continue;
    const stalls = privateStalls(row.properties);
    if (stalls == null) continue;
    garagesKnown++;
    garageStalls += stalls;
  }
  // A reported guest count can stand alone. When both records exist their totals must agree.
  const reported = count(summary?.guestStalls);
  const pockets = elements.filter(e => e.type === 'parking' && e.id.startsWith('thv3-guest-'));
  const shares = pockets.map(({ properties: p }) => {
    if (p.stalls != null && p.parkingSpaces != null && p.stalls !== p.parkingSpaces) return null;
    return count(p.stalls ?? p.parkingSpaces);
  });
  const drawn = shares.length && shares.every((s): s is number => s != null) ? shares.reduce((sum, n) => sum + n, 0) : null;
  const guestConflict = new Set(pockets.map(e => e.id)).size !== pockets.length
    || (drawn != null && reported != null && drawn !== reported)
    || (drawn == null && pockets.some(e => e.properties.stalls != null || e.properties.parkingSpaces != null))
    || (!pockets.length && metrics?.parkingEdited === true && !!reported);
  const guestStalls = guestConflict ? null : drawn ?? reported;
  const complete = !homeCountConflict && garagesKnown === homes && guestStalls != null;
  const known = garageStalls + (guestStalls ?? 0);
  const provided = known > 0 || complete ? known : null;
  return { homes, garagesKnown, garageStalls, guestStalls, complete, provided, homeCountConflict, guestConflict,
    ratio: !homeCountConflict && provided != null ? provided / homes : null, required: requiredByCode(metrics) };
}

/** Counted parking can be a lower bound. Never put a partial total into the drawing's complete stall schedule. */
export function townhomeMetrics(summary: ThV3Summary, parking: TownhomeParking | null, saved?: SiteMetrics | null): SiteMetrics {
  const base = saved ?? {
    siteCoveragePct: 0, achievedFAR: 0, openSpacePct: summary.usableOpenPct ?? 0,
    unitMixSummary: `${summary.homes} townhomes${summary.unitWFt != null && summary.unitDFt != null ? ` · ${summary.unitWFt}×${summary.unitDFt} ft` : ''}`,
    zoningCompliant: summary.requiredFails.length === 0,
    violations: [], warnings: [...summary.requiredFails.map(f => `fails ${f}`), ...summary.notes],
    optimizationStatus: summary.generatorVersion,
  };
  const result: SiteMetrics = {
    ...base, totalUnits: summary.homes,
    totalBuiltSF: saved && saved.totalBuiltSF > 0 ? saved.totalBuiltSF : thBuiltSf(summary),
    parkingRatio: parking?.ratio ?? 0,
  };
  delete result.stallsProvided;
  delete result.stallsDrawn;
  if (parking?.complete && parking.provided != null && parking.guestStalls != null) {
    result.stallsProvided = parking.provided;
    // Only the guest pockets appear as parking polygons on the sheet.
    result.stallsDrawn = parking.guestStalls;
  }
  return result;
}
