// Designs linked to a project, by the parcels that make it up (handoff 11-27, "My plans").
// Canonical source for The Lanes parcel IDs: housing/lanesParcels.ts ← qa/sites/the-lanes/site.json.
// A street-name match is never taken for a link.
import { WEST_HEIMAN_IDS } from './westHeimanDesigns';
import { LANES_G2_MISSING, lanesProjectParcelIds } from './lanesParcels';

export interface ProjectPlanLink {
  projectId: string;
  name: string;
  /** App parcel ids (ogc_fid) of the parent, common element, and each known phase unit. */
  parcels: string[];
  designIds: readonly string[];
  /**
   * What is still needed before the designs are dimensioned / SP-checked.
   * Null only when nothing material is missing for the link itself.
   * Parcel membership is proven separately via `parcels` + `provenance`.
   */
  missing: string | null;
  /** Where the parcel list and design seed came from. */
  provenance: string;
}

const LANES_PARCELS = lanesProjectParcelIds();

export const PROJECT_PLAN_LINKS: readonly ProjectPlanLink[] = [
  {
    projectId: 'the-lanes-2500-w-heiman',
    name: 'The Lanes · 2518 W Heiman St',
    // Master 661807, common 550729, Phase 1 units 037–056 (not 2611 W Heiman / neighbours).
    parcels: LANES_PARCELS,
    designIds: WEST_HEIMAN_IDS,
    missing: LANES_G2_MISSING.map((g) => g.item).join('; '),
    provenance:
      'qa/sites/the-lanes/site.json (single source for master/common/Phase 1 fids) + phase1-envelopes.json; ' +
      'West Heiman B2/E2/F2 schematic studies from architect unit sheets Revision 14',
  },
];

/** Runtime guard: The Lanes link must never ship with empty parcels (re-plat regression). */
export function assertProjectPlanParcelsPopulated(
  links: readonly ProjectPlanLink[] = PROJECT_PLAN_LINKS,
): void {
  const lanes = links.find((l) => l.projectId === 'the-lanes-2500-w-heiman');
  if (!lanes) return;
  if (lanes.parcels.length < 22) {
    throw new Error(
      `The Lanes My Plans link has ${lanes.parcels.length} parcels — expected ≥22 (master+common+20 units)`,
    );
  }
}

assertProjectPlanParcelsPopulated();

/** The project plans linked to this parcel, if any (parent, common, or child unit). */
export function projectPlansFor(
  ogcFid: string | number | null | undefined,
  links: readonly ProjectPlanLink[] = PROJECT_PLAN_LINKS,
): { project: ProjectPlanLink; designIds: string[] } | null {
  if (ogcFid == null) return null;
  const id = String(ogcFid);
  const project = links.find((l) => l.parcels.includes(id));
  return project ? { project, designIds: [...project.designIds] } : null;
}

/** True when this parcel is a known member of any project plan link. */
export function isProjectPlanParcel(
  ogcFid: string | number | null | undefined,
  links: readonly ProjectPlanLink[] = PROJECT_PLAN_LINKS,
): boolean {
  return projectPlansFor(ogcFid, links) != null;
}
