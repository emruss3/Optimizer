/**
 * Code Compliance, summarized (proforma workspace reorganization, 2026-12-01): the planner's own checks, grouped
 * into the findings a reader starts from. It invents no check and no figure: each row is read from state the
 * planner already holds (violations, the engine's flags, the open items, the parking counts, the context state,
 * terrain). A check that never ran is "Not verified"; it is never shown as met. Concept checks, not an approval.
 */
import { townhomeParkingWords, type ParkingCounts } from '../ui/parkingCounts';
import type { ContextApplicationState } from '../ui/ContextLineage';
import { checksCount, failingLine, type PlanChecks } from './planChecks';
import { screenFailuresLine } from './surfaceParkingRecord';
import type { TownhomeParking } from './townhomeParking';

export type ComplianceStatus = 'met' | 'review' | 'unresolved' | 'not-verified';
export const COMPLIANCE_LABEL: Record<ComplianceStatus, string> = {
  met: 'Met (screened)',
  review: 'Needs review',
  unresolved: 'Unresolved',
  'not-verified': 'Not verified',
};

export interface ComplianceFinding {
  key: 'context' | 'checks' | 'parking' | 'pedestrian' | 'capacity' | 'terrain';
  label: string;
  finding: string;
  status: ComplianceStatus;
}

const countedBelowCode = (parking: TownhomeParking) =>
  parking.provided != null && parking.required != null && parking.provided < parking.required;

export function complianceFindings(input: {
  contextState: ContextApplicationState;
  /** The plan's one list of checks (api/planChecks), the same the KPI bar and the Checks tab read: the "Plan checks"
   *  row names its failing checks and the terrain row reads its grading, so this page cannot report none where the
   *  planner counts one (site audit, 12-10: 2400 W Heiman St, "No failing check reported" beside "1 of 14 checks fail"). */
  checks: PlanChecks;
  /** the planner's own violations: the warnings are counted here (the errors are failing checks of the list) */
  violations: Array<{ severity?: string; message?: string }>;
  /** engine flags that ask something of the user */
  actionableFlags: number;
  /** solves the engine rejected */
  rejected: number;
  /** the plan's open items (upper bound, routes not traced, drive not reaching the street) */
  openItems: string[];
  parking: ParkingCounts | null;
  townhomeParking?: TownhomeParking | null;
  routeUnresolved: boolean;
  drivewayGrade?: { maxPct: number; limitPct: number } | null;
  /** surveyed contours are loaded for the parcel */
  hasTopo: boolean;
  conceptGrade?: boolean;
  pedestrian?: { total: number; connected: number; frontageGaps: number };
  /** a plan is on the sheet */
  planDrawn: boolean;
  /** the plan carries floor area and there is an upper bound to hold it to */
  hasUpperBound?: boolean;
}): ComplianceFinding[] {
  const out: ComplianceFinding[] = [];
  const cs = input.contextState;
  out.push({
    key: 'context',
    label: 'Zoning context',
    finding: cs === 'applied' ? 'Ordinance context applied to the plan'
      : cs === 'standards-direct' ? 'District standards applied directly'
      : cs === 'applied-fallback' ? 'Context applied on fallback evidence'
      : cs === 'compiling' ? 'Context still compiling'
      : cs === 'stale' ? 'The use or context changed after the plan was drawn'
      : cs === 'blocked' ? 'Generation blocked for this use'
      : 'Context not verified',
    status: cs === 'applied' || cs === 'standards-direct' ? 'met'
      : cs === 'applied-fallback' || cs === 'stale' ? 'review'
      : cs === 'blocked' ? 'unresolved'
      : 'not-verified',
  });
  if (input.planDrawn) {
    const fails = input.checks.failed.length;
    const warnings = input.violations.filter(v => v.severity !== 'error').length;
    const asks = input.actionableFlags + input.rejected;
    out.push({
      key: 'checks',
      label: 'Plan checks',
      // the failing checks by name with their numbers: "2 failing checks: Block length: 2,020 ft (limit 1,600 ft); …"
      finding: fails ? `${fails} failing check${fails === 1 ? '' : 's'}: ${failingLine(input.checks)}${warnings ? `, ${warnings} warning${warnings === 1 ? '' : 's'}` : ''}`
        : warnings || asks ? `${warnings + asks} item${warnings + asks === 1 ? '' : 's'} to review`
        : checksCount(input.checks),
      // a list with no verdict in it is not a pass
      status: fails ? 'unresolved' : warnings || asks ? 'review' : input.checks.graded ? 'met' : 'not-verified',
    });
    const p = input.parking;
    const surface = p?.eligibleSurface;
    const grade = input.drivewayGrade;
    const highGrade = !!grade && grade.maxPct > grade.limitPct;
    // When the detailed surface screen is present, use that exact basis.
    // Null is not eligible supply, and a coarse route trace cannot upgrade it.
    const supply = surface !== undefined ? surface : (p?.reachable ?? p?.fitted ?? null);
    // drawn: surface bays and garage levels together (NUM-9)
    const counted = p ? ((p.structured != null ? p.structured + (p.drawn ?? 0) : p.drawn) ?? p.reported ?? null) : null;
    // where the code requires none, the market target the plan parks toward is stated beside the code's 0: a multifamily
    // plan is parked (owner, 2026-12-11), so the target is the parking the plan provides for
    const target = p?.marketTarget != null && p.required === 0 ? p.marketTarget : null;
    const targetWords = target != null && counted != null
      ? `; ${target.toLocaleString()}-stall market target, ${counted >= target ? 'met' : `${(target - counted).toLocaleString()} short`}` : '';
    const required = p && p.required != null ? `${p.required.toLocaleString()} required${p.requiredBasis ? ` by code (${p.requiredBasis})` : ''}${targetWords}` : null;
    const town = input.townhomeParking ? townhomeParkingWords(input.townhomeParking) : null;
    const untraced = input.openItems.some(s => /routes to the .* stalls not checked/.test(s));
    out.push({
      key: 'parking',
      label: 'Parking & access',
      finding: town ? [
        input.routeUnresolved ? 'The drive does not reach the street' : null,
        highGrade ? `Driveway ${grade!.maxPct}% vs ${grade!.limitPct}% concept limit` : null,
        town.total, town.detail, town.code,
      ].filter(Boolean).join(' · ')
        : input.routeUnresolved ? 'The drive does not reach the street'
        : !p || (counted == null && p.required == null) ? 'No parking counted for this plan'
        // the surface screen against a requirement it falls short of
        : surface != null && p.required != null && surface < p.required ? `${surface} modeled fit and access of ${p.required} required${highGrade ? ` · driveway ${grade!.maxPct}% vs ${grade!.limitPct}% concept limit` : ''}`
        // otherwise the drawn stalls first, then how many pass the screen and why the rest do not, then the requirement
        : surface != null && p.required != null && counted != null
          ? `${counted.toLocaleString()} stalls drawn, ${surface === counted ? 'all' : surface.toLocaleString()} meet the modeled fit and access screen${p.screenFailures?.length && surface < counted ? ` (${screenFailuresLine(p.screenFailures)})` : ''}; ${required}${highGrade ? ` · driveway ${grade!.maxPct}% vs ${grade!.limitPct}% concept limit` : ''}`
        : highGrade ? `Driveway ${grade!.maxPct}% vs ${grade!.limitPct}% concept limit`
        : surface === null ? 'Modeled surface fit and access not evaluated'
        : untraced ? `${counted ?? '—'} stalls drawn${required ? `, ${required}` : ''}; routes to them not checked`
        // a garage the app lays out: the stalls it draws first, then how many a car reaches, then the requirement (NUM-9)
        : p.required != null && supply != null && p.garageLevels && counted != null
          ? `${counted.toLocaleString()} stalls drawn, ${supply === counted ? 'all' : supply.toLocaleString()} reachable from the street, ${required}`
        : p.required != null && supply != null ? `${supply} reachable of ${p.required} required`
        : p.required != null ? `${counted ?? '—'} drawn against ${required}`
        : `${counted} counted; requirement not evaluated`,
      status: input.routeUnresolved || highGrade ? 'unresolved'
        : input.townhomeParking ? (input.townhomeParking.complete && countedBelowCode(input.townhomeParking) ? 'unresolved' : 'not-verified')
        : !p || (counted == null && p.required == null) ? 'not-verified'
        : surface === null ? 'not-verified'
        : untraced && surface === undefined ? 'review'
        // a drawn stall that does not pass is not a shortfall against the code, but the drawing needs review
        : p.required != null && supply != null ? (supply < p.required ? 'unresolved' : surface != null && counted != null && surface < counted ? 'review'
          // short of the market target the plan parks toward: not a code failure, but not met either
          : target != null && counted != null && counted < target ? 'review' : 'met')
        : 'review',
    });
    const w = input.pedestrian;
    if (w && (w.total || w.frontageGaps)) out.push({
      key: 'pedestrian', label: 'Pedestrian grade & frontage',
      finding: [w.total ? `${w.connected} of ${w.total} modeled door-to-frontage walks` : null,
        w.frontageGaps ? 'Frontage sidewalk gap remains' : null, 'Public tie-in not verified'].filter(Boolean).join(' · '),
      status: w.connected < w.total || w.frontageGaps ? 'unresolved' : 'review',
    });
    const over = input.openItems.find(s => /upper bound|ceiling|exceeds|over the/i.test(s));
    // only where there is a bound to hold the floor area to: a lot subdivision has none, so no row claims it was met
    if (over || input.hasUpperBound) out.push({
      key: 'capacity',
      label: 'Floor area & capacity',
      finding: over ?? 'Within the stated upper bound',
      status: over ? 'review' : 'met',
    });
  }
  // The grading the Grading view draws, read from the same list (the page said "Grading plan: Not drawn" over a plan
  // with 10,724 CY of cut on the Grading view). A concept grading plan is never met: no civil plan is verified.
  const grading = input.planDrawn ? input.checks.checks.find(c => c.id === 'grading.plan') : undefined;
  out.push({
    key: 'terrain',
    label: 'Terrain & grading',
    finding: grading?.status === 'pass' ? `Concept grading plan ${grading.result}; no civil grading plan verified`
      : grading && input.hasTopo ? `Existing contours loaded; grading: ${grading.result}`
      : input.conceptGrade ? 'Existing terrain and concept grading modeled; no civil grading plan verified' : input.hasTopo ? 'Existing contours loaded; no concept grading evaluated' : 'Contours unavailable',
    status: input.hasTopo ? 'review' : 'not-verified',
  });
  return out;
}
