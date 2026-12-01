/**
 * Single source of truth for The Lanes parcel / Phase 1 unit IDs (Eric #282).
 *
 * Derived from qa/sites/the-lanes/site.json — the same record theLanesSite.test
 * locks. A re-plat that changes fids here updates My Plans, isLanesParcel, and
 * the reference block seed together. Do not re-hardcode 661807 / 550729 / unit
 * fids elsewhere.
 */
import site from '../../../../qa/sites/the-lanes/site.json';
import { WEST_HEIMAN_IDS, WEST_HEIMAN_TYPE_IDS } from './westHeimanDesigns';

type SiteUnit = {
  index: number;
  address: string;
  type: string;
  phase: number;
  ogcFid?: number;
  parcelNumber?: string;
};

const siteRecord = site as {
  masterParcel: { ogcFid: number; parcelNumber: string; address: string };
  commonElement: { ogcFid: number; parcelNumber: string; address: string };
  units: SiteUnit[];
};

/** Master + common element IDs from the canonical site record. */
export const LANES_IDS = {
  masterFid: siteRecord.masterParcel.ogcFid,
  masterParcel: siteRecord.masterParcel.parcelNumber,
  masterAddress: siteRecord.masterParcel.address.replace(/,.*$/, ''),
  commonFid: siteRecord.commonElement.ogcFid,
  commonParcel: siteRecord.commonElement.parcelNumber,
  commonAddress: siteRecord.commonElement.address,
  /** Phase 1 HPR unit parcel number pattern (kept for string-only lookups). */
  unitParcel: /^081140E0(0[1-9]|1[0-9]|20)00CO$/,
} as const;

export interface LanesPhase1Unit {
  /** Recorded unit index (037–056) — the stable lot key on the reference block. */
  unitIndex: number;
  ogcFid: number;
  parcelNumber: string;
  address: string;
  /** Architect type letter from A1.01. */
  recordedType: string;
}

/** Phase 1 units with recorded ogcFid — built from site.json, never a second table. */
export const LANES_PHASE1_UNITS: readonly LanesPhase1Unit[] = siteRecord.units
  .filter((u): u is SiteUnit & { ogcFid: number; parcelNumber: string } =>
    typeof u.ogcFid === 'number' && typeof u.parcelNumber === 'string' && u.phase === 1,
  )
  .sort((a, b) => a.index - b.index)
  .map((u) => ({
    unitIndex: u.index,
    ogcFid: u.ogcFid,
    parcelNumber: u.parcelNumber,
    address: u.address,
    recordedType: u.type,
  }));

const UNIT_FIDS = new Set(LANES_PHASE1_UNITS.map((u) => u.ogcFid));
const UNIT_PARCELS = new Set(LANES_PHASE1_UNITS.map((u) => u.parcelNumber.replace(/[\s-]/g, '').toUpperCase()));

/** Minimum master + common + Phase 1 unit fids the My Plans link must cover. */
export const LANES_PROJECT_PARCEL_MIN = 22;

/** Exact runtime copy when site.json drifts below the locked Phase 1 table. */
export const MY_PLANS_UNAVAILABLE_INCOMPLETE =
  'My Plans unavailable — parcel table incomplete' as const;

/** ogc_fid strings for every Lanes parcel the project plan link should cover. */
export function lanesProjectParcelIds(): string[] {
  // Never throw here — SiteWorkspace imports projectPlans at module load for every
  // parcel. Incomplete tables degrade at runtime (see projectPlans); vitest asserts.
  return [
    String(LANES_IDS.masterFid),
    String(LANES_IDS.commonFid),
    ...LANES_PHASE1_UNITS.map((u) => String(u.ogcFid)),
  ];
}

/** True when the single-source table has ≥22 unique fids (master+common+20 units). */
export function lanesProjectParcelsComplete(
  ids: readonly string[] = lanesProjectParcelIds(),
): boolean {
  return ids.length >= LANES_PROJECT_PARCEL_MIN && new Set(ids).size === ids.length;
}

/** Stable lot key for a Phase 1 unit (never array index). */
export function lanesLotId(unitIndex: number): string {
  return `lanes-lot-${unitIndex}`;
}

export function lanesHouseId(unitIndex: number): string {
  return `lanes-house-${unitIndex}`;
}

export function lanesUnitByFid(ogcFid: string | number | null | undefined): LanesPhase1Unit | null {
  if (ogcFid == null) return null;
  const n = Number(ogcFid);
  return LANES_PHASE1_UNITS.find((u) => u.ogcFid === n) ?? null;
}

export function lanesUnitByIndex(unitIndex: number): LanesPhase1Unit | null {
  return LANES_PHASE1_UNITS.find((u) => u.unitIndex === unitIndex) ?? null;
}

/** Whether a parcel is part of The Lanes as recorded (fid set + parcel numbers from site.json). */
export function isLanesParcel(p: {
  ogc_fid?: number | string | null;
  parcelnumb?: string | null;
  parcelnumb_no_formatting?: string | null;
}): boolean {
  const fid = Number(p.ogc_fid);
  if (fid === LANES_IDS.masterFid || fid === LANES_IDS.commonFid || UNIT_FIDS.has(fid)) return true;
  const num = String(p.parcelnumb_no_formatting ?? p.parcelnumb ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!num) return false;
  return (
    num === LANES_IDS.masterParcel ||
    num === LANES_IDS.commonParcel ||
    UNIT_PARCELS.has(num) ||
    LANES_IDS.unitParcel.test(num)
  );
}

/**
 * Exact G2 content gaps — named dependencies, not silent stand-ins as compliance.
 * Update when sheets/SP land; until then UI must surface these strings.
 */
export const LANES_G2_MISSING: readonly { id: string; item: string; blocks: string }[] = [
  {
    id: 'sp-ordinance',
    item: 'SP 2022SP-062-001 (BL2023-1712) ordinance text in the engine',
    blocks: 'Verified fit / project-reviewed maturity; G2 launch records',
  },
  {
    id: 'sheets-bef-dimensioned',
    item: 'Dimensioned architectural sheets for West Heiman B2 / E2 / F2 (beyond Revision 14 schematic zones)',
    blocks: 'DIMENSIONED_PROJECT_PLANS; permit-ready badges',
  },
  {
    id: 'sheets-acdgh',
    item: 'Dimensioned architectural sheets for unit types A, C, D, G, H (beyond 06/17/2025 presentation schematics)',
    blocks: 'DIMENSIONED_PROJECT_PLANS; non-schematic room positions; permit-ready badges',
  },
  {
    id: 'sheet-rights',
    item: 'Licensed reproduction rights for architect sheets in product imagery',
    blocks: 'G2 complete launch pack; non-illustrative elevations from CAD',
  },
] as const;

/**
 * Catalogue / presentation design id for a recorded type letter; null → stand-in.
 * B/E/F: West Heiman Revision 14 studies. A/C/D/G/H: 06/17/2025 presentation schematics
 * (program + street face; room positions after nearest B/E/F plan).
 */
export const LANES_CATALOGUE_BY_TYPE: Readonly<Record<string, string | null>> = {
  A: WEST_HEIMAN_TYPE_IDS.A,
  B: WEST_HEIMAN_IDS[0],
  C: WEST_HEIMAN_TYPE_IDS.C,
  D: WEST_HEIMAN_TYPE_IDS.D,
  E: WEST_HEIMAN_IDS[1],
  F: WEST_HEIMAN_IDS[2],
  G: WEST_HEIMAN_TYPE_IDS.G,
  H: WEST_HEIMAN_TYPE_IDS.H,
};

/** Project collection follows the same source mapping as recorded placements. */
export const LANES_PROJECT_DESIGN_IDS: readonly string[] = Object.values(LANES_CATALOGUE_BY_TYPE)
  .filter((id): id is string => id !== null);

/** Types whose room positions remain schematic (presentation set, not Revision 14 sheets). */
export const LANES_SCHEMATIC_TYPES = new Set(['A', 'C', 'D', 'G', 'H']);

export function lanesDesignForType(recordedType: string): { designId: string; standIn: boolean } {
  const id = LANES_CATALOGUE_BY_TYPE[recordedType];
  if (id) return { designId: id, standIn: false };
  return { designId: 'tn-west-heiman-b2-study-v1', standIn: true };
}

export function lanesIsSchematicPlan(recordedType: string): boolean {
  return LANES_SCHEMATIC_TYPES.has(recordedType);
}
