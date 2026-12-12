/**
 * Design maturity ≠ fit ≠ placement (P1 Buildable Plans audit, Nov 30 2026).
 *
 * Never sell "0 fit" under missing rules as a verified rejection. Recorded /
 * illustrative placements stay distinct from verified geometric fit.
 */

/** How complete the design asset itself is (independent of any lot). */
export type DesignMaturity =
  | 'listing' // publisher listing facts only
  | 'schematic' // authored room zones / volumes for site study
  | 'dimensioned' // checked against dimensioned sheets
  | 'project-reviewed'; // project / SP reviewed

/** Outcome of a fit check against a specific lot. */
export type FitState =
  | 'not-run'
  | 'insufficient-data'
  | 'failed' // named constraints with required/actual
  | 'provisional' // geometry cleared; governing rules (e.g. SP) not loaded
  | 'checked'; // geometry + governing rules cleared

/** How a design sits on a lot in the plan. */
export type PlacementState =
  | 'pad' // engine provisional pad; no home selected
  | 'suggested' // starter / auto suggestion
  | 'preview' // studio preview, not committed
  | 'recorded' // as-recorded / reference-block illustrative placement
  | 'applied' // user-committed, not pinned through a re-solve
  | 'applied-locked' // user-committed and pinned through re-solves
  | 'needs-recheck'; // sheet or lot changed since last fit

export const MATURITY_LABEL: Record<DesignMaturity, string> = {
  listing: 'Listing facts',
  schematic: 'Schematic concept',
  dimensioned: 'Dimensioned project plan',
  'project-reviewed': 'Project-reviewed plan',
};

export const FIT_LABEL: Record<FitState, string> = {
  'not-run': 'Fit not run',
  'insufficient-data': 'Insufficient data to check fit',
  failed: 'Fit failed',
  provisional: 'Provisional fit · governing rules not loaded',
  checked: 'Fit checked',
};

/**
 * The state of a lot's home, in four plain words used on every screen (owner, 12-10: "The single family UI/UX needs to
 * be clean and clear"). Six different words described one home: "Suggested placement", "starter concept", "Applied",
 * "concept study", "Geometry study", "verification incomplete".
 *
 *  - Empty: no home on the lot.
 *  - Suggested: the app put a home here; a new plan suggests afresh.
 *  - Chosen: a home picked for this lot (by hand, or on the recorded plan); kept on a new plan where it still fits.
 *  - Locked: chosen and held; a new plan that cannot keep it says so.
 */
export type HomeState = 'empty' | 'suggested' | 'chosen' | 'locked';
export const HOME_STATES: readonly HomeState[] = ['empty', 'suggested', 'chosen', 'locked'];
export const HOME_STATE_LABEL: Record<HomeState, string> = { empty: 'Empty', suggested: 'Suggested', chosen: 'Chosen', locked: 'Locked' };

export function homeStateOf(properties: Record<string, unknown> | null | undefined): HomeState {
  const placement = placementStateFromHouse(properties);
  if (placement === 'pad') return 'empty';
  if (properties?.housingAssignmentLocked === true) return 'locked';
  return properties?.housingAssignmentSource === 'starter' ? 'suggested' : 'chosen';
}

/** What else is true of the home, said after its state: it is the recorded plan's, or it waits on a recheck. */
export function homeStateNote(properties: Record<string, unknown> | null | undefined): string | null {
  const placement = placementStateFromHouse(properties);
  if (placement === 'needs-recheck') return 'needs a recheck';
  if (placement === 'recorded') return 'on the recorded plan';
  // SF-11: suggested without a recorded height limit — show on the lot, not only in the fit reason
  if (placement === 'suggested' && properties?.housingHeightVerified === false) return 'height not verified';
  return null;
}

/** "Chosen", "Chosen · on the recorded plan": the state as every screen prints it. */
export function homeStateText(properties: Record<string, unknown> | null | undefined): string {
  const note = homeStateNote(properties);
  return HOME_STATE_LABEL[homeStateOf(properties)] + (note ? ` · ${note}` : '');
}

/** "43 lots: 33 suggested, 4 chosen, 1 locked, 5 empty": the plan's homes by state, the states with none left out. */
export function homeStateSummary(states: readonly HomeState[]): string {
  const count = (s: HomeState) => states.filter(x => x === s).length;
  const parts = (['suggested', 'chosen', 'locked', 'empty'] as const).filter(s => count(s) > 0).map(s => `${count(s)} ${s}`);
  return `${states.length} lot${states.length === 1 ? '' : 's'}${parts.length ? `: ${parts.join(', ')}` : ''}`;
}

/** Machine-readable fit failure with required vs actual when known. */
export interface FitConstraintFailure {
  category:
    | 'typology'
    | 'envelope'
    | 'setback'
    | 'access'
    | 'height'
    | 'alley'
    | 'frontage'
    | 'missing-boundary'
    | 'geometry'
    | 'unknown';
  message: string;
  required?: string | number | null;
  actual?: string | number | null;
}

const CATEGORY_PATTERNS: Array<{ category: FitConstraintFailure['category']; re: RegExp }> = [
  { category: 'typology', re: /attached|detached|row home|house lot/i },
  { category: 'height', re: /roof height|height exceeds|ft limit/i },
  { category: 'alley', re: /alley|rear garage|rear-load/i },
  { category: 'frontage', re: /front street|vehicle approach|driveway/i },
  { category: 'access', re: /approach|access|walk/i },
  { category: 'setback', re: /setback/i },
  { category: 'missing-boundary', re: /parcel or lot boundary|no placed footprint/i },
  { category: 'envelope', re: /footprint|envelope|cleared the available/i },
  { category: 'geometry', re: /geometry could not be checked/i },
];

/** Classify a free-text placeHome reason into a named constraint failure. */
export function classifyFitFailure(reason: string | undefined | null): FitConstraintFailure {
  if (!reason?.trim()) {
    return { category: 'unknown', message: 'does not fit', required: null, actual: null };
  }
  for (const { category, re } of CATEGORY_PATTERNS) {
    if (re.test(reason)) return { category, message: reason, required: null, actual: null };
  }
  return { category: 'unknown', message: reason, required: null, actual: null };
}

/**
 * When governing ordinance / SP is not loaded, a geometric clear is provisional —
 * never "checked" / verified rejection of the project standards.
 */
export function fitStateForResult(opts: {
  ran: boolean;
  placed: boolean;
  reason?: string | null;
  /** e.g. SP 2022SP-062-001 not in the engine */
  governingRulesLoaded: boolean;
  insufficientData?: boolean;
}): FitState {
  if (!opts.ran) return 'not-run';
  if (opts.insufficientData) return 'insufficient-data';
  if (!opts.placed) return 'failed';
  return opts.governingRulesLoaded ? 'checked' : 'provisional';
}

/** Placement state from house element properties (stable lotId preferred over index). */
export function placementStateFromHouse(
  properties: Record<string, unknown> | null | undefined,
  opts?: { preview?: boolean },
): PlacementState {
  if (opts?.preview) return 'preview';
  if (!properties) return 'pad';
  if (properties.housingNeedsRecheck === true) return 'needs-recheck';
  const id = typeof properties.housingDesignId === 'string' ? properties.housingDesignId : null;
  if (!id) return 'pad';
  if (properties.housingAssignmentSource === 'starter') return 'suggested';
  if (properties.housingAssignmentSource === 'recorded' || properties.housingPlacementKind === 'recorded') {
    return 'recorded';
  }
  if (properties.housingPlacementStatus === 'placed' || properties.housingPlacementStatus === 'schematic') {
    return properties.housingAssignmentLocked === true ? 'applied-locked' : 'applied';
  }
  return 'pad';
}

export function maturityForAuthoredDesign(opts: {
  designId: string;
  dimensionedIds?: ReadonlySet<string>;
  projectReviewedIds?: ReadonlySet<string>;
}): DesignMaturity {
  if (opts.projectReviewedIds?.has(opts.designId)) return 'project-reviewed';
  if (opts.dimensionedIds?.has(opts.designId)) return 'dimensioned';
  return 'schematic';
}

export function maturityForStock(verification: string | null | undefined): DesignMaturity {
  if (verification === 'verified' || verification === 'trial-cleared') return 'listing';
  return 'listing';
}

/** Short badge that never claims verified rejection when rules are missing. */
export function fitBadge(state: FitState, failure?: FitConstraintFailure | null): string {
  switch (state) {
    case 'not-run':
      return 'choose a lot to check';
    case 'insufficient-data':
      return 'insufficient data';
    case 'provisional':
      return 'provisional fit · rules not loaded';
    case 'checked':
      return 'fits · checked';
    case 'failed':
      return failure ? shortFailureBadge(failure) : 'does not fit';
    default:
      return 'fit unknown';
  }
}

function shortFailureBadge(f: FitConstraintFailure): string {
  // a decimal point does not end the clause ("50.9 ft wide")
  const first = f.message.split(/[;:]|\.(?=\s|$)/)[0]!.trim();
  const base = first.length > 40 ? `${first.slice(0, 38)}…` : first;
  return `${f.category}: ${base}`;
}
