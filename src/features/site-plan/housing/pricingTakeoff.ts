import type { Element } from '../../../engine/types';
import { residentialHomes } from './placement';

export interface PricedHouseGroup {
  designId: string;
  version: string | null;
  design: string;
  beds: number | null;
  heatedSf: number;
  homes: number;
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

/** Read committed drawing elements, not previews or the engine's size-only suggestions. */
export function housePricingTakeoff(elements: Element[], units: number): HousePricingTakeoff | null {
  const groups = new Map<string, PricedHouseGroup>();
  const seen = new Set<string>();
  let assignedHomes = 0;
  let assignedHeatedSf = 0;
  for (const home of residentialHomes(elements)) {
    const p = home.properties;
    if (p.housingPlacementStatus !== 'placed' || p.housingAssignmentSource === 'starter' ||
        p.housingAssignmentSource === 'recorded' || p.housingPlacementKind === 'recorded' ||
        p.housingNeedsRecheck === true) continue;
    const designId = typeof p.housingDesignId === 'string' ? p.housingDesignId : null;
    const heatedSf = positive(p.housingHeatedSf);
    if (!designId || !heatedSf) continue;
    const lotId = typeof p.lotId === 'string' ? p.lotId : home.id;
    if (seen.has(lotId)) return null; // ambiguous assignments are not priced as a reconciled takeoff
    seen.add(lotId);
    const version = typeof p.housingAssetVersion === 'string' ? p.housingAssetVersion : null;
    const design = typeof p.housePlan === 'string' && p.housePlan ? p.housePlan : home.name ?? designId;
    const beds = positive(p.housingBeds ?? p.houseBeds);
    const key = JSON.stringify([designId, version, beds, heatedSf]);
    const group = groups.get(key) ?? { designId, version, design, beds, heatedSf, homes: 0 };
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
