// Designs linked to a project, by the parcels that make it up (handoff 11-27, "My plans").
// Canonical source for The Lanes parcel IDs: housing/theLanesRoute.ts (qa/sites/the-lanes).
// A street-name match is never taken for a link.
import { WEST_HEIMAN_IDS } from './westHeimanDesigns';
import { LANES_GOVERNING, lanesProjectParcelIds } from './theLanesRoute';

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
    missing:
      `SP ${LANES_GOVERNING.sp} (${LANES_GOVERNING.ordinance}) is not loaded; ` +
      'dimensioned architectural sheets are not verified against the Revision 14 B/E/F studies; ' +
      'types A, C, D, G, H have no catalogue sheets (stand-ins only)',
    provenance:
      'qa/sites/the-lanes/site.json + phase1-envelopes.json (Davidson County parcels, 2026-11-30); ' +
      'West Heiman B2/E2/F2 schematic studies from architect unit sheets Revision 14',
  },
];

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
