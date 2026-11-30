// The Lanes in the product (audit 99ebcc9, item 1: "Connect verified parcel/phase IDs and the governing SP to a real
// product route, with missing variants and non-authoritative sections clearly labeled. If ordinance ingestion or
// owner-only data remains blocked, ship a sourced alternate route and keep the Lanes requirement open.")
//
// The engine blocks generation on the SP parcel until its ordinance is loaded. The sourced alternate route: on the
// master parcel, the common element and the 20 recorded Phase 1 unit parcels, the planner offers the Phase 1
// reference block, built from the recorded unit envelopes (qa/sites/the-lanes) through the product's own placement
// (housing/theLanesBlock), and says what each part rests on. Nothing is generated from the base code, and nothing is
// checked against the SP, because the SP is not loaded.
import type { Element } from '../../../engine/types';
import type { LanesBlock, LanesBlockData } from './theLanesBlock';

/** The project's verified parcel IDs (qa/sites/the-lanes/site.json, Davidson County parcels layer, 2026-11-30). */
export const LANES_IDS = {
  masterFid: 661807, masterParcel: '08100003300', masterAddress: '2518 W Heiman St',
  commonFid: 550729, commonParcel: '081140E90000CO', commonAddress: '301B Edith Cir',
  /** the recorded Phase 1 unit parcels, units 037 to 056 */
  unitParcel: /^081140E0(0[1-9]|1[0-9]|20)00CO$/,
} as const;

/**
 * Phase 1 unit parcels with stable lot IDs (unit index 037–056), not array order.
 * Source: qa/sites/the-lanes/phase1-envelopes.json (queried 2026-11-30).
 * Catalogue types B/E/F bind to West Heiman studies; A/C/D/G/H use 06/17/2025 presentation schematics.
 */
export interface LanesPhase1Unit {
  /** Recorded unit index (037–056) — the stable lot key on the reference block. */
  unitIndex: number;
  ogcFid: number;
  parcelNumber: string;
  address: string;
  /** Architect type letter from A1.01. */
  recordedType: string;
}

export const LANES_PHASE1_UNITS: readonly LanesPhase1Unit[] = [
  { unitIndex: 37, ogcFid: 670578, parcelNumber: '081140E00100CO', address: '301 Edith Circle', recordedType: 'D' },
  { unitIndex: 38, ogcFid: 701062, parcelNumber: '081140E00200CO', address: '303 Edith Circle', recordedType: 'G' },
  { unitIndex: 39, ogcFid: 701270, parcelNumber: '081140E00300CO', address: '305 Edith Circle', recordedType: 'F' },
  { unitIndex: 40, ogcFid: 701224, parcelNumber: '081140E00400CO', address: '307 Edith Circle', recordedType: 'E' },
  { unitIndex: 41, ogcFid: 701235, parcelNumber: '081140E00500CO', address: '309 Edith Circle', recordedType: 'B' },
  { unitIndex: 42, ogcFid: 701191, parcelNumber: '081140E00600CO', address: '311 Edith Circle', recordedType: 'H' },
  { unitIndex: 43, ogcFid: 550308, parcelNumber: '081140E00700CO', address: '313 Edith Circle', recordedType: 'F' },
  { unitIndex: 44, ogcFid: 691932, parcelNumber: '081140E00800CO', address: '315 Edith Circle', recordedType: 'C' },
  { unitIndex: 45, ogcFid: 701272, parcelNumber: '081140E00900CO', address: '317 Edith Circle', recordedType: 'E' },
  { unitIndex: 46, ogcFid: 550846, parcelNumber: '081140E01000CO', address: '319 Edith Circle', recordedType: 'G' },
  { unitIndex: 47, ogcFid: 701293, parcelNumber: '081140E01100CO', address: '321 Edith Circle', recordedType: 'H' },
  { unitIndex: 48, ogcFid: 550494, parcelNumber: '081140E01200CO', address: '323 Edith Circle', recordedType: 'D' },
  { unitIndex: 49, ogcFid: 552204, parcelNumber: '081140E01300CO', address: '414 Hudson Way', recordedType: 'A' },
  { unitIndex: 50, ogcFid: 701181, parcelNumber: '081140E01400CO', address: '412 Hudson Way', recordedType: 'F' },
  { unitIndex: 51, ogcFid: 691629, parcelNumber: '081140E01500CO', address: '410 Hudson Way', recordedType: 'C' },
  { unitIndex: 52, ogcFid: 551659, parcelNumber: '081140E01600CO', address: '408 Hudson Way', recordedType: 'H' },
  { unitIndex: 53, ogcFid: 701168, parcelNumber: '081140E01700CO', address: '406 Hudson Way', recordedType: 'B' },
  { unitIndex: 54, ogcFid: 701229, parcelNumber: '081140E01800CO', address: '404 Hudson Way', recordedType: 'F' },
  { unitIndex: 55, ogcFid: 681768, parcelNumber: '081140E01900CO', address: '402 Hudson Way', recordedType: 'G' },
  { unitIndex: 56, ogcFid: 550822, parcelNumber: '081140E02000CO', address: '400 Hudson Way', recordedType: 'A' },
] as const;

/** ogc_fid strings for every Lanes parcel the project plan link must cover. */
export function lanesProjectParcelIds(): string[] {
  return [
    String(LANES_IDS.masterFid),
    String(LANES_IDS.commonFid),
    ...LANES_PHASE1_UNITS.map((u) => String(u.ogcFid)),
  ];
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


/** What governs the project, and the record the block is drawn from. */
export const LANES_GOVERNING = {
  sp: '2022SP-062-001', ordinance: 'BL2023-1712',
  declaration: 'Horizontal property regime declaration, Davidson County Register of Deeds instrument 20250121-0004613 (recorded 2025-01-21)',
} as const;

/** Whether a parcel is part of The Lanes as recorded. Neighbours numbered nearby on W Heiman St are not. */
export function isLanesParcel(p: { ogc_fid?: number | string | null; parcelnumb?: string | null; parcelnumb_no_formatting?: string | null }): boolean {
  const fid = Number(p.ogc_fid);
  if (fid === LANES_IDS.masterFid || fid === LANES_IDS.commonFid) return true;
  const num = String(p.parcelnumb_no_formatting ?? p.parcelnumb ?? '').replace(/[\s-]/g, '').toUpperCase();
  return num === LANES_IDS.masterParcel || num === LANES_IDS.commonParcel || LANES_IDS.unitParcel.test(num);
}

export interface LanesReference {
  elements: Element[];
  homes: LanesBlock['homes'];
  /** each layer of the block and what it rests on, for the sheet and the card */
  evidence: Array<{ layer: string; basis: 'recorded' | 'catalogue' | 'stand-in' | 'inferred' | 'not loaded'; detail: string }>;
  basis: string;
}

/** The Phase 1 reference block, built through the product's placement from the recorded envelopes. */
export async function lanesReferenceBlock(): Promise<LanesReference> {
  const [{ buildLanesBlock }, data] = await Promise.all([
    import('./theLanesBlock'),
    import('../../../../qa/sites/the-lanes/phase1-envelopes.json').then(m => (m.default ?? m) as unknown as LanesBlockData),
  ]);
  const block = buildLanesBlock(data);
  return { elements: block.elements, homes: block.homes, evidence: lanesEvidence(block.homes), basis: lanesBasis(block.homes) };
}

export function lanesEvidence(homes: LanesBlock['homes']): LanesReference['evidence'] {
  const standIns = homes.filter(h => h.standIn);
  const schematic = homes.filter(h => !h.standIn && h.schematicPlan);
  const full = homes.filter(h => !h.standIn && !h.schematicPlan);
  const typesOf = (hs: typeof homes) => [...new Set(hs.map(h => h.type))].sort().join(', ');
  return [
    { layer: 'Unit envelopes (house pads)', basis: 'recorded', detail: `${homes.length} Phase 1 units (037–056) on their recorded unit parcels` },
    { layer: 'Common element and alley', basis: 'recorded', detail: `parcel ${LANES_IDS.commonParcel}; alley between the rows as recorded` },
    ...(full.length ? [{ layer: `Home designs ${typesOf(full)}`, basis: 'catalogue' as const, detail: `${full.length} homes from the architect's West Heiman unit plans (Revision 14)` }] : []),
    ...(schematic.length ? [{ layer: `Home designs ${typesOf(schematic)}`, basis: 'catalogue' as const, detail: `${schematic.length} homes: program and street face from the architect's 06/17/2025 presentation plans and elevations; room positions schematic` }] : []),
    ...(standIns.length ? [{ layer: `Home designs ${typesOf(standIns)}`, basis: 'stand-in' as const, detail: `${standIns.length} homes: these types are not in the catalogue, so each carries a stand-in design and says so` }] : []),
    { layer: 'Street sections (yard, walk, strip, pavement)', basis: 'inferred', detail: 'bounded by the parcel layer; curb lines are not surveyed' },
    { layer: `SP ${LANES_GOVERNING.sp} (${LANES_GOVERNING.ordinance})`, basis: 'not loaded', detail: 'the governing standards are not in the engine: the block is not checked against them' },
  ];
}

export function lanesBasis(homes: LanesBlock['homes']): string {
  const stand = homes.filter(h => h.standIn).length, schematic = homes.filter(h => !h.standIn && h.schematicPlan).length;
  return `The Lanes Phase 1 reference block: ${homes.length} recorded unit envelopes, homes placed through the product (${homes.length - stand} architect designs${schematic ? `, ${schematic} with schematic room positions` : ''}${stand ? `, ${stand} stand-ins` : ''}); street sections inferred; not checked against SP ${LANES_GOVERNING.sp} (${LANES_GOVERNING.ordinance}), which is not loaded`;
}
