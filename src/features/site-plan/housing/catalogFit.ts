// One fit result per authored design for the target lot (handoff 11-27, Buildable plans). The same
// result drives diagnostic browsing, actual selection, Preview and Apply. Browsing a
// library record is separate from choosing a verified candidate for a specific lot.
//
// P1 (Nov 30 2026): maturity ≠ fit ≠ placement. Geometric "no-fit" under unloaded SP is a named
// failure category, never a verified SP rejection. Provisional clears when rules are missing.
import type { Element } from '../../../engine/types';
import { findHome, type HomeDesign } from './originalDesigns';
import { placeHome, type FitCheck, type FitResult } from './placement';
import { designMatchesHouseTypology } from './homeDesignsGate';
import { withoutHomeParts } from './carry';
import {
  classifyFitFailure,
  fitBadge,
  fitStateForResult,
  maturityForAuthoredDesign,
  type DesignMaturity,
  type FitConstraintFailure,
  type FitState,
  MATURITY_LABEL,
} from './planStates';
import { isAuthoredDesignExactReady } from './catalogEvidence';
import { authoredHomeKey, authoredHomeModelFingerprint, placedHome } from '../scene/homeRenderIdentity';

export type CatalogFitStatus = 'fits' | 'no-fit' | 'other-typology' | 'no-lot' | 'insufficient-data';

export interface CatalogFitRow {
  design: HomeDesign;
  status: CatalogFitStatus;
  /** The placement when it fits; the reason when it does not; null when no lot is chosen. */
  result: FitResult | null;
  /** What the badge says, short. */
  badge: string;
  /** Separated fit state (provisional when governing rules are not loaded). */
  fitState: FitState;
  /** Machine-readable failure when status is no-fit / other-typology. */
  failure: FitConstraintFailure | null;
  maturity: DesignMaturity;
}

const ORDER: Record<CatalogFitStatus, number> = {
  fits: 0,
  'no-fit': 1,
  'insufficient-data': 2,
  'other-typology': 3,
  'no-lot': 4,
};

export interface CatalogFitOptions {
  /** Positive project rule-provenance signal. Absence never means loaded. */
  governingRulesLoaded?: boolean;
  /** Optional code governing a known project, e.g. the controlling SP. */
  governingRuleLabel?: string;
  /** The height limit in stories, where the district states one: the same screen the starter applies. */
  maxStories?: number | null | undefined;
}

export const isVerifiedCatalogCandidate = (row: CatalogFitRow): boolean => {
  if (row.fitState !== 'checked' || !row.result?.placement || !isAuthoredDesignExactReady(row.design.id)) return false;
  const released = findHome(row.design.id);
  return Boolean(released && authoredHomeModelFingerprint(released) === authoredHomeModelFingerprint(row.design));
};

export const isStudyCatalogCandidate = (row: CatalogFitRow): boolean =>
  row.status === 'fits' && Boolean(row.result?.placement);

/**
 * The designs a lot's list is built from: the catalogue's, with the home standing on the lot first, as the release that
 * stands there (owner, 12-10: "Look at the function of the single-family home selection and UI/UX -- it feels very
 * clunky"). 2400 W Heiman St: 20 of the 38 homes the app had placed were refused by their own lot's list, 16 of them
 * because the list tested the catalogue's current release under the same id, a different house.
 */
export function designsForLot(designs: readonly HomeDesign[], house: Element | null | undefined): HomeDesign[] {
  const own = placedHome(house?.properties)?.design;
  if (!own || !designs.some(d => d.id === own.id)) return [...designs];
  const key = authoredHomeKey(own);
  return [designs.find(d => authoredHomeKey(d) === key) ?? own, ...designs.filter(d => authoredHomeKey(d) !== key)];
}

/** Every design, fitted to the lot, fits first; within a status the catalogue's own order is kept. */
export function catalogFitRows(
  designs: readonly HomeDesign[],
  house: Element | null | undefined,
  elements: Element[],
  siteBoundary?: Element['geometry'] | null,
  maxHeightFt?: number | null,
  opts?: CatalogFitOptions,
): CatalogFitRow[] {
  const governingRulesLoaded = opts?.governingRulesLoaded === true;
  // a house carrying a committed concept is fitted without that concept's porch, walk and pad
  const base = house ? withoutHomeParts(elements, house.id) : elements;
  const rows = designs.map((design, i): CatalogFitRow & { i: number } => {
    const maturity = maturityForAuthoredDesign({
      designId: design.id,
      dimensionedIds: DIMENSIONED_PROJECT_PLANS,
    });
    if (!house) {
      return {
        design,
        status: 'no-lot',
        result: null,
        badge: fitBadge('not-run'),
        fitState: 'not-run',
        failure: null,
        maturity,
        i,
      };
    }
    if (!designMatchesHouseTypology(design, house)) {
      const reason = design.attached
        ? 'an attached design: this lot is a detached house lot'
        : 'a detached design: this lot is an attached townhome pad';
      const failure = classifyFitFailure(reason);
      failure.category = 'typology';
      return {
        design,
        status: 'other-typology',
        result: { reason },
        badge: design.attached ? 'attached · not this lot type' : 'detached · not this lot type',
        fitState: 'failed',
        failure,
        maturity,
        i,
      };
    }
    const result = placeHome(design, house, base, siteBoundary, maxHeightFt, opts?.maxStories);
    if (result.placement) {
      const e = result.placement.evidence;
      const lotEvidenceComplete = Boolean(e?.setbacksRecorded && e.frontageRecorded && e.heightRecorded && e.siteBoundaryChecked);
      const fitState = fitStateForResult({
        ran: true,
        placed: true,
        governingRulesLoaded: governingRulesLoaded && lotEvidenceComplete,
      });
      return {
        design,
        status: 'fits',
        result,
        // (it read "Geometry study · verification incomplete": two more words for a home that fits)
        badge: fitState === 'provisional' ? `Fits${!governingRulesLoaded && opts?.governingRuleLabel ? ` · ${opts.governingRuleLabel} not loaded` : ''}`
          : isAuthoredDesignExactReady(design.id) ? fitBadge(fitState) : 'Fits',
        fitState,
        failure: null,
        maturity,
        i,
      };
    }
    const failure = classifyFitFailure(result.reason);
    // the placer's own record of the check that turned the home back, with what it takes and what the lot leaves
    if (result.check) {
      failure.category = CHECK_CATEGORY[result.check.kind];
      failure.required = result.check.needFt ?? null;
      failure.actual = result.check.haveFt ?? null;
    }
    const insufficientData = /could not be checked|no placed footprint|no mapped vehicle approach|boundary is needed|could not be attributed|not a single valid footprint/i.test(result.reason ?? '');
    const fitState = fitStateForResult({
      ran: true,
      placed: false,
      reason: result.reason,
      governingRulesLoaded,
      insufficientData,
    });
    // Never imply SP / ordinance rejection when those rules are not loaded.
    const badge = insufficientData ? 'Insufficient geometry to check fit'
      : !governingRulesLoaded ? `Geometry: ${shortReason(result.reason)}` : fitBadge(fitState, failure);
    return {
      design,
      status: insufficientData ? 'insufficient-data' : 'no-fit',
      result,
      badge: badge.length > 52 ? `${badge.slice(0, 50)}…` : badge,
      fitState,
      failure,
      maturity,
      i,
    };
  });
  return rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.i - b.i).map(({ i: _i, ...row }) => row);
}

const CHECK_CATEGORY: Record<FitCheck['kind'], NonNullable<CatalogFitRow['failure']>['category']> = {
  width: 'envelope', depth: 'envelope', outline: 'envelope', boundary: 'envelope', overlap: 'envelope',
  height: 'height', stories: 'height', alley: 'alley', driveway: 'frontage', parking: 'access', walk: 'access',
};

/** How near a refused home came, nearest first: a home a few inches too wide leads, one that needs an alley the plan
 *  does not have comes last. For the order of the homes that do not fit a lot. */
export function refusalRank(row: CatalogFitRow): number {
  const check = row.result?.check;
  if (!check) return row.status === 'other-typology' ? 5000 : 4000;
  if (check.kind === 'outline') return 0;
  if (check.kind === 'width' || check.kind === 'depth') return 1 + Math.max(0, (check.needFt ?? 0) - (check.haveFt ?? 0));
  return check.kind === 'alley' ? 3000 : check.kind === 'height' || check.kind === 'stories' ? 2000 : 1000;
}

/** The first clause of a fit reason, for a list badge. A decimal point does not end a clause ("50.9 ft wide"). */
export function shortReason(reason: string | undefined): string {
  if (!reason) return 'does not fit';
  const first = reason.split(/[;:]|\.(?=\s|$)/)[0]!.trim();
  return first.length > 46 ? `${first.slice(0, 44)}…` : first;
}

/** The lots on the plan a design fits, for "Find compatible lots". */
export function compatibleLots(
  design: HomeDesign,
  houses: Element[],
  elements: Element[],
  siteBoundary?: Element['geometry'] | null,
  maxHeightFt?: number | null,
  opts?: CatalogFitOptions & { verifiedOnly?: boolean },
): Element[] {
  return houses.filter(h => {
    const [row] = catalogFitRows([design], h, elements, siteBoundary, maxHeightFt, opts);
    return row != null && (opts?.verifiedOnly ? isVerifiedCatalogCandidate(row) : isStudyCatalogCandidate(row));
  });
}

/**
 * What a design is, by the source that was actually verified. Every authored design in the
 * catalogue today is a schematic concept: room zones and volumes drawn for site fit, not a
 * dimensioned set. The West Heiman studies follow the plans' revision 14 room zones, and are still
 * schematic until checked against the dimensioned sheets.
 */
export type DesignSource = 'project-plan' | 'authored-concept' | 'stock-listing';

export const SOURCE_LABEL: Record<DesignSource, string> = {
  'project-plan': 'Dimensioned project plan',
  'authored-concept': 'Authored concept · schematic',
  'stock-listing': 'Stock listing footprint',
};

/** Designs verified against dimensioned project sheets. None yet: a design is added here only once checked. */
export const DIMENSIONED_PROJECT_PLANS: ReadonlySet<string> = new Set<string>();

export function authoredSource(designId: string): DesignSource {
  return DIMENSIONED_PROJECT_PLANS.has(designId) ? 'project-plan' : 'authored-concept';
}

export function authoredMaturityLabel(designId: string): string {
  return MATURITY_LABEL[
    maturityForAuthoredDesign({ designId, dimensionedIds: DIMENSIONED_PROJECT_PLANS })
  ];
}
