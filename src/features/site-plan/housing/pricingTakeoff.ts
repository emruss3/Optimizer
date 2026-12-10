import type { Element } from '../../../engine/types';
import { findAuthoredHome, placedHome, resolvePlacedPortfolioMeasurement } from '../scene/homeRenderIdentity';
import { residentialHomes } from './placement';
import { findHome } from './originalDesigns';
import { measuredHeatedSf } from './measuredArea';

export interface PricedHouseGroup {
  designId: string;
  version: string | null;
  design: string;
  beds: number | null;
  heatedSf: number;
  homes: number;
  basis?: 'revision-linked-schematic';
}

export interface HousePricingTakeoff {
  /** Committed homes with a stated conditioned area. Not a claim of architectural verification. */
  assignedHomes: number;
  assignedHeatedSf: number;
  /** Lots/homes without a committed, known area, priced separately with an engine allowance. */
  unassignedHomes: number;
  byDesign: PricedHouseGroup[];
}

function positive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/** Read the homes drawn on the plan: what the 2D, the 3D and the grading show is what is priced (owner, 12-08:
 *  "Everything should work together and tie out"). The homes the app placed itself count with the ones chosen by
 *  hand; previews, recorded existing homes and homes waiting on a recheck do not. An authored exterior without a
 *  recorded area (a home placed before its model was measured) takes the model's measurement. */
export function housePricingTakeoff(elements: Element[], units: number): HousePricingTakeoff | null {
  const groups = new Map<string, PricedHouseGroup>();
  const seen = new Set<string>();
  let assignedHomes = 0;
  let assignedHeatedSf = 0;
  for (const home of residentialHomes(elements)) {
    const p = home.properties;
    if (p.housingPlacementStatus !== 'placed' ||
        p.housingAssignmentSource === 'recorded' || p.housingPlacementKind === 'recorded' ||
        p.housingNeedsRecheck === true) continue;
    const designId = typeof p.housingDesignId === 'string' ? p.housingDesignId : null;
    const version = typeof p.housingAssetVersion === 'string' ? p.housingAssetVersion : null;
    const catalog = designId ? findHome(designId) : undefined;
    const measured = catalog?.exteriorAsset ? resolvePlacedPortfolioMeasurement(p) : null;
    const archived = catalog?.exteriorAsset && version ? findAuthoredHome(designId,version) : undefined;
    const heatedSf = catalog?.exteriorAsset
      ? measured?.conditionedSf ?? (archived ? measuredHeatedSf(archived) : null)
      : positive(p.housingHeatedSf);
    if (!designId || !heatedSf) continue;
    const lotId = typeof p.lotId === 'string' ? p.lotId : home.id;
    if (seen.has(lotId)) return null; // ambiguous assignments are not priced as a reconciled takeoff
    seen.add(lotId);
    // named as the plan, the schedule and the 3D name it: by the release on the lot (placedHome)
    const design = placedHome(p)?.name ?? (typeof p.housePlan === 'string' && p.housePlan ? p.housePlan : home.name ?? designId);
    const beds = measured?.beds ?? positive(p.housingBeds ?? p.houseBeds);
    const key = JSON.stringify([designId, version, beds, heatedSf]);
    const group = groups.get(key) ?? { designId, version, design, beds, heatedSf, homes: 0, ...(measured ? { basis: 'revision-linked-schematic' as const } : {}) };
    group.homes += 1;
    groups.set(key, group);
    assignedHomes += 1;
    assignedHeatedSf += heatedSf;
  }
  if (!Number.isInteger(units) || assignedHomes === 0 || assignedHomes > units) return null;
  return {
    assignedHomes, assignedHeatedSf, unassignedHomes: units - assignedHomes,
    byDesign: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, group]) => group),
  };
}
