// Street access as a finding the user can act on: what is known, why it is
// not settled, and what evidence would settle it. Every figure here is the
// engine's own; nothing is measured in the browser.
import type { LineString } from 'geojson';
import { geom2274To4326 } from '../../../utils/tnStatePlane';
import { feature4326To3857 } from '../../../utils/reproject';
import type { ParcelFrontage } from './parcelFrontage';
import type { MfAccessSummary } from './mfAccess';

export interface AccessFinding {
  /** 'conflict': two readings of one boundary disagree (ACCESS_READING_CONFLICT). A reading to check, not a failed check. */
  state: 'verified' | 'needs_verification' | 'conflict';
  headline: string;
  /** What the app knows, and where from. */
  why: string;
  /** Evidence that would settle it. Empty when nothing is open. */
  clears: string[];
  /** The street edge of the parcel in the plan's frame, when the frontage layer has one. */
  frontageLine: number[][] | null;
  frontageLabel: string | null;
}

/** No street, right-of-way or mapped lane on the parcel boundary: the plan's checks list fails street access on it. */
export const NO_STREET_ACCESS = 'No street access on record';
export const NO_DRIVE_TO_STREET = 'The drive does not reach the street';
/** Drawn parking exists, but some bays have no traversable trip to the curb. */
export const PARKING_NOT_REACHABLE = 'Parking is drawn without a route to the street';
/**
 * The engine reads no street access, while the parcel map shows street frontage and a street the plan draws meets the
 * parcel line on that frontage (live finding 12-10, NEW-2). The engine's reading is still the one trusted over the
 * frontage layer, which takes any edge no neighbour shares for a street (262 Martingale Dr: 404 ft of railroad); so
 * frontage alone is no conflict. It takes the plan's own street on that edge as well.
 */
export const ACCESS_READING_CONFLICT = 'Street access reading needs checking';
export const accessConflictLine = (frontageFt: number): string =>
  `The engine reads no street access, but the parcel map shows ${Math.round(frontageFt).toLocaleString()} ft of street frontage and the plan draws a street to it. The access reading needs checking.`;
const SURVEY = 'A boundary survey or recorded plat that shows the parcel line on a public right-of-way.';
const EASEMENT = 'A recorded access easement across the neighbouring parcel, with its width.';
const CURB = 'A driveway permit or approved curb cut for the street the plan enters from.';
const JOIN = 'A continuous drive that joins the parking network to the street entry. The break is marked in red on the plan and in the 3D review.';

function frontageInPlanFrame(frontage: ParcelFrontage | null | undefined): number[][] | null {
  const g = frontage?.primary?.geom_2274 as LineString | undefined;
  if (!g || g.type !== 'LineString' || !Array.isArray(g.coordinates) || g.coordinates.length < 2) return null;
  try {
    const out = feature4326To3857(geom2274To4326(g) as never) as LineString;
    return out.coordinates as number[][];
  } catch {
    return null;
  }
}

/** Primary fabric frontage in the plan frame — used to re-anchor site entry. */
export function frontageLinesInPlanFrame(frontage: ParcelFrontage | null | undefined): number[][][] {
  const primary = frontageInPlanFrame(frontage);
  return primary ? [primary] : [];
}

export function accessFinding(input: {
  frontage: ParcelFrontage | null | undefined;
  /** The engine's own access reading, when a plan answer carries one. */
  engineAccess: { type: string; message: string | null } | null | undefined;
  /** Flags on the plan and its context. */
  flags: string[];
  /** Drives on the plan and whether one reaches the parcel line; null when the plan has no drives to check. */
  drives: MfAccessSummary | null;
  /** A street the plan draws meets the parcel line on the frontage the parcel map reports (mfAccess planStreetMeets). */
  streetOnFrontage?: boolean;
}): AccessFinding | null {
  const { frontage, engineAccess, flags, drives } = input;
  const line = frontageInPlanFrame(frontage);
  const ft = frontage && !frontage.landlocked && frontage.total_frontage_ft > 0 ? Math.round(frontage.total_frontage_ft) : null;
  const label = ft != null ? `Street frontage · ${ft} ft` : null;
  const base = { frontageLine: line, frontageLabel: label };

  if (engineAccess?.type === 'none' && ft != null && line && input.streetOnFrontage === true) {
    return {
      ...base,
      state: 'conflict',
      headline: ACCESS_READING_CONFLICT,
      why: `${engineAccess.message ? `The engine's reading: ${engineAccess.message.replace(/\.$/, '')}. ` : ''}The parcel map shows ${ft.toLocaleString()} ft of street frontage, and a street the plan draws meets the parcel line on it. The frontage is from the parcel map, not a survey, so neither reading is settled.`,
      clears: [SURVEY, 'The engine\'s access reading for this parcel, read again against the street the plan meets.'],
    };
  }
  if (engineAccess?.type === 'none' || (!engineAccess && frontage?.landlocked === true)) {
    return {
      ...base, frontageLine: null, frontageLabel: null,
      state: 'needs_verification',
      headline: NO_STREET_ACCESS,
      why: engineAccess?.message ?? 'The parcel map shows no boundary on a street, right-of-way or mapped lane. The plan assumes access by easement.',
      clears: [EASEMENT, SURVEY],
    };
  }
  if (engineAccess?.type === 'private_lane') {
    return {
      ...base,
      state: 'needs_verification',
      headline: 'Access is by a private lane',
      why: engineAccess.message ?? 'The parcel is reached over a private lane, not a public street.',
      clears: [EASEMENT, 'The maintenance agreement for the lane, if one is recorded.'],
    };
  }
  if (flags.includes('entry_heuristic_no_row_frontage')) {
    return {
      ...base,
      state: 'needs_verification',
      headline: 'Street access needs verification',
      why: 'No right-of-way edge was found on the parcel boundary. The entry was placed on the longest edge as a stand-in.',
      clears: [SURVEY, EASEMENT],
    };
  }
  if (flags.includes('frontage_geometry_is_placeholder_until_road_edge_upgrade')) {
    return {
      ...base,
      state: 'needs_verification',
      headline: 'Street access needs verification',
      why: line
        ? 'The plan enters from the edge the parcel map shows as street frontage. That edge comes from the parcel map, not from a surveyed road edge.'
        : 'The street edge used for the entry is an estimate, not a surveyed road edge.',
      clears: [SURVEY, CURB],
    };
  }
  if (drives && drives.drives > 0 && !drives.curb) {
    return {
      ...base,
      state: 'needs_verification',
      headline: NO_DRIVE_TO_STREET,
      why: 'No drive on this plan reaches the street edge, so the parking has no drawn way out.',
      clears: ['A plan whose entry drive meets the street edge. The break is marked in red on the plan and in the 3D review. Recalculate, or draw the drive to the street edge.', CURB],
    };
  }
  // Field audit 32a264a: a curb stub plus an isolated bay must not read as served.
  if (drives && drives.bays > 0 && drives.served < drives.bays) {
    const short = drives.bays - drives.served;
    return {
      ...base,
      state: 'needs_verification',
      headline: PARKING_NOT_REACHABLE,
      why: drives.stallsServed != null && drives.stallsStriped != null
        ? `${short} of ${drives.bays} parking bay${drives.bays === 1 ? '' : 's'} ${short === 1 ? 'has' : 'have'} no traversable drive to the street. Striped count stays visible; ${drives.stallsServed} of ${drives.stallsStriped} striped stalls are on reachable bays.`
        : `${short} of ${drives.bays} parking bay${drives.bays === 1 ? '' : 's'} ${short === 1 ? 'has' : 'have'} no traversable drive to the street. Striped count stays visible; only curb-reachable bays are included in this reachability count.`,
      clears: [JOIN, CURB],
    };
  }
  if (!frontage && !engineAccess) return null;
  return {
    ...base,
    state: 'verified',
    headline: 'Street frontage found',
    why: ft != null
      ? `The parcel map shows ${ft} ft of boundary on a street. This is from the parcel map, not a survey.`
      : 'The engine reads a street on the parcel boundary. This is from the parcel map, not a survey.',
    clears: [],
  };
}

/**
 * The engine's basis line beside the drawn plan's measured access (audit 9379472 F2): where the
 * drawn drives reach no parking bay from the street, a "connected" access claim in the line is
 * corrected in place. Nothing changes when the access was not checked or some bay is reached.
 */
export function reconcileBasisAccess(basis: string, access: { evaluated?: boolean; bays: number; served: number } | null): string {
  if (!access || !access.evaluated || access.bays <= 0 || access.served >= access.bays) return basis;
  const note = access.served === 0 ? `the drawn drives reach none of the ${access.bays} parking bays from the street`
    : `the drawn drive trace reaches only ${access.served} of ${access.bays} parking bays`;
  const claim = /\baccess\b[^·;.]*\bconnected\b|\bconnected\b[^·;.]*\baccess\b/i;
  return claim.test(basis) ? basis.replace(claim, m => `${m} (engine summary — ${note})`) : basis;
}
