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
import type { LanesApprovedGrade, LanesCivilData } from './theLanesCivil';

/** Re-export canonical parcel IDs (single source: housing/lanesParcels.ts ← site.json). */
export {
  LANES_IDS,
  LANES_PHASE1_UNITS,
  LANES_G2_MISSING,
  LANES_CATALOGUE_BY_TYPE,
  LANES_SCHEMATIC_TYPES,
  lanesProjectParcelIds,
  lanesLotId,
  lanesHouseId,
  lanesUnitByFid,
  lanesUnitByIndex,
  lanesDesignForType,
  lanesIsSchematicPlan,
  isLanesParcel,
  type LanesPhase1Unit,
} from './lanesParcels';
import { LANES_IDS } from './lanesParcels';

/** What governs the project, and the record the block is drawn from. */
export const LANES_GOVERNING = {
  sp: '2022SP-062-001', ordinance: 'BL2023-1712',
  declaration: 'Horizontal property regime declaration, Davidson County Register of Deeds instrument 20250121-0004613 (recorded 2025-01-21)',
} as const;

export interface LanesReference {
  elements: Element[];
  homes: LanesBlock['homes'];
  /** each layer of the block and what it rests on, for the sheet and the card */
  evidence: Array<{ layer: string; basis: 'recorded' | 'catalogue' | 'approved design' | 'stand-in' | 'inferred' | 'not loaded'; detail: string }>;
  basis: string;
}

/** The Phase 1 reference block, built through the product's placement from the recorded envelopes. */
export async function lanesReferenceBlock(): Promise<LanesReference> {
  const [{ buildLanesBlock }, data, { withLanesCivil }, civil, grade] = await Promise.all([
    import('./theLanesBlock'),
    import('../../../../qa/sites/the-lanes/phase1-envelopes.json').then(m => (m.default ?? m) as unknown as LanesBlockData),
    import('./theLanesCivil'),
    import('../../../../qa/sites/the-lanes/phase1-final-sp.json').then(m => (m.default ?? m) as LanesCivilData),
    import('../../../../qa/sites/the-lanes/phase1-approved-grade.json').then(m => (m.default ?? m) as LanesApprovedGrade),
  ]);
  const block = buildLanesBlock(data, true);
  const { elements, treeCount } = withLanesCivil(block, civil, grade);
  return { elements, homes: block.homes, evidence: lanesEvidence(block.homes, treeCount), basis: lanesBasis(block.homes) };
}

export function lanesEvidence(homes: LanesBlock['homes'], treeCount: number): LanesReference['evidence'] {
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
    { layer: 'Street pavement and sidewalk centerlines', basis: 'approved design', detail: 'Final SP 2022SP-062-002, sheet C1.1, aligned to the Phase 1 envelopes. Walk edges are reconstructed at the specified five-foot interior width; not an as-built survey.' },
    { layer: 'Tree locations', basis: 'approved design', detail: `${treeCount} proposed tree positions from sheet L2; canopy sizes are illustrative.` },
    { layer: 'Grade in the 3D reference', basis: 'approved design', detail: 'Interpolated from proposed contours. Edge elevations are held where not supported by controls. Door and garage fits are illustrative, not as-built or earthwork quantities.' },
    { layer: 'Road B curb and gutter pilot', basis: 'inferred', detail: 'One straight frontage uses the ST-200 assembly shown in the C1.1 street section. The back edge follows the aligned drawing; finish heights and exact curb locations are not surveyed.' },
    { layer: 'Yard edges and remaining curb profiles', basis: 'inferred', detail: 'not taken from a finished-grade survey; curb lines are not surveyed' },
    { layer: `SP ${LANES_GOVERNING.sp} (${LANES_GOVERNING.ordinance})`, basis: 'not loaded', detail: 'the governing standards are not in the engine: the block is not checked against them' },
  ];
}

export function lanesBasis(homes: LanesBlock['homes']): string {
  const stand = homes.filter(h => h.standIn).length, schematic = homes.filter(h => !h.standIn && h.schematicPlan).length;
  return `The Lanes Phase 1 reference block: ${homes.length} recorded unit envelopes, homes placed through the product (${homes.length - stand} architect designs${schematic ? `, ${schematic} with schematic room positions` : ''}${stand ? `, ${stand} stand-ins` : ''}); approved Final SP street and planting geometry (design reference, not as-built); not checked against SP ${LANES_GOVERNING.sp} (${LANES_GOVERNING.ordinance}), which is not loaded`;
}
