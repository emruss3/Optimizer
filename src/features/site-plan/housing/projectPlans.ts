// Designs linked to a project, by the parcels that make it up (handoff 11-27, "My plans").
// Canonical source for The Lanes parcel IDs: housing/lanesParcels.ts ← qa/sites/the-lanes/site.json.
// A street-name match is never taken for a link.
import {
  LANES_G2_MISSING,
  LANES_PROJECT_DESIGN_IDS,
  LANES_PROJECT_PARCEL_MIN,
  MY_PLANS_UNAVAILABLE_INCOMPLETE,
  isLanesParcel,
  lanesProjectParcelIds,
  lanesProjectParcelsComplete,
} from './lanesParcels';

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

export { MY_PLANS_UNAVAILABLE_INCOMPLETE };

const LANES_PARCELS_RAW = lanesProjectParcelIds();

/** True when site.json drifted and My Plans must not publish a partial link. */
export const LANES_PARCEL_TABLE_INCOMPLETE = !lanesProjectParcelsComplete(LANES_PARCELS_RAW);

const LANES_LINK: ProjectPlanLink = {
  projectId: 'the-lanes-2500-w-heiman',
  name: 'The Lanes · 2518 W Heiman St',
  // Master 661807, common 550729, Phase 1 units 037–056 (not 2611 W Heiman / neighbours).
  // Incomplete tables keep parcels empty so we never silently link a partial set.
  parcels: LANES_PARCEL_TABLE_INCOMPLETE ? [] : LANES_PARCELS_RAW,
  designIds: LANES_PARCEL_TABLE_INCOMPLETE ? [] : LANES_PROJECT_DESIGN_IDS,
  missing: LANES_PARCEL_TABLE_INCOMPLETE
    ? MY_PLANS_UNAVAILABLE_INCOMPLETE
    : LANES_G2_MISSING.map((g) => g.item).join('; '),
  provenance:
    'qa/sites/the-lanes/site.json (single source for master/common/Phase 1 fids) + phase1-envelopes.json; ' +
    'West Heiman B2/E2/F2 schematic studies from architect unit sheets Revision 14; ' +
    'A/C/D/G/H presentation-derived studies with schematic room positions',
};

export const PROJECT_PLAN_LINKS: readonly ProjectPlanLink[] = [LANES_LINK];

/**
 * Hard guard for vitest / CI — never call at module load.
 * SiteWorkspace imports this module for every parcel; a throw here would crash
 * the whole workspace when site.json drifts. Runtime uses degrade instead.
 */
export function assertProjectPlanParcelsPopulated(
  links: readonly ProjectPlanLink[] = PROJECT_PLAN_LINKS,
): void {
  if (!lanesProjectParcelsComplete()) {
    throw new Error(
      `The Lanes parcel table is incomplete (${lanesProjectParcelIds().length} ids) — refuse to publish an empty My Plans link`,
    );
  }
  const lanes = links.find((l) => l.projectId === 'the-lanes-2500-w-heiman');
  if (!lanes || lanes.parcels.length < LANES_PROJECT_PARCEL_MIN) {
    throw new Error(
      `The Lanes My Plans link has ${lanes?.parcels.length ?? 0} parcels — expected ≥${LANES_PROJECT_PARCEL_MIN} (master+common+20 units)`,
    );
  }
}

/** The project plans linked to this parcel, if any (parent, common, or child unit). */
export function projectPlansFor(
  ogcFid: string | number | null | undefined,
  links: readonly ProjectPlanLink[] = PROJECT_PLAN_LINKS,
): { project: ProjectPlanLink; designIds: string[] } | null {
  if (ogcFid == null) return null;
  const id = String(ogcFid);

  // Runtime degrade (Lanes only): incomplete table → status message, not a throw.
  if (LANES_PARCEL_TABLE_INCOMPLETE && isLanesParcel({ ogc_fid: id })) {
    const project = links.find((l) => l.projectId === 'the-lanes-2500-w-heiman') ?? LANES_LINK;
    return {
      project: {
        ...project,
        parcels: [],
        designIds: [],
        missing: MY_PLANS_UNAVAILABLE_INCOMPLETE,
      },
      designIds: [],
    };
  }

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
