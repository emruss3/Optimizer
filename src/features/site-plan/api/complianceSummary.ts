/**
 * Code Compliance, summarized (proforma workspace reorganization, 2026-12-01): the planner's own checks, grouped
 * into the findings a reader starts from. It invents no check and no figure: each row is read from state the
 * planner already holds (violations, the engine's flags, the open items, the parking counts, the context state,
 * terrain). A check that never ran is "Not verified"; it is never shown as met. Concept checks, not an approval.
 */
import type { ParkingCounts } from '../ui/parkingCounts';
import type { ContextApplicationState } from '../ui/ContextLineage';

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

export function complianceFindings(input: {
  contextState: ContextApplicationState;
  /** the planner's own checks: errors and warnings */
  violations: Array<{ severity?: string; message?: string }>;
  /** engine flags that ask something of the user */
  actionableFlags: number;
  /** solves the engine rejected */
  rejected: number;
  /** the plan's open items (upper bound, routes not traced, drive not reaching the street) */
  openItems: string[];
  parking: ParkingCounts | null;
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
    const errors = input.violations.filter(v => v.severity === 'error').length;
    const warnings = input.violations.length - errors;
    const asks = input.actionableFlags + input.rejected;
    out.push({
      key: 'checks',
      label: 'Plan geometry checks',
      finding: errors ? `${errors} failing check${errors === 1 ? '' : 's'}${warnings ? `, ${warnings} warning${warnings === 1 ? '' : 's'}` : ''}`
        : warnings || asks ? `${warnings + asks} item${warnings + asks === 1 ? '' : 's'} to review`
        : 'No failing check reported in this group',
      status: errors ? 'unresolved' : warnings || asks ? 'review' : 'met',
    });
    const p = input.parking;
    const surface = p?.eligibleSurface;
    const grade = input.drivewayGrade;
    const highGrade = !!grade && grade.maxPct > grade.limitPct;
    // When the detailed surface screen is present, use that exact basis.
    // Null is not eligible supply, and a coarse route trace cannot upgrade it.
    const supply = surface !== undefined ? surface : (p?.reachable ?? p?.fitted ?? null);
    const counted = p ? (p.drawn ?? p.structured ?? p.reported ?? null) : null;
    const untraced = input.openItems.some(s => /routes to the .* stalls not checked/.test(s));
    out.push({
      key: 'parking',
      label: 'Parking & access',
      finding: input.routeUnresolved ? 'The drive does not reach the street'
        : !p || (counted == null && p.required == null) ? 'No parking counted for this plan'
        : surface != null && p.required != null ? `${surface} modeled fit and access of ${p.required} required${highGrade ? ` · driveway ${grade!.maxPct}% vs ${grade!.limitPct}% concept limit` : ''}`
        : highGrade ? `Driveway ${grade!.maxPct}% vs ${grade!.limitPct}% concept limit`
        : surface === null ? 'Modeled surface fit and access not evaluated'
        : untraced ? `${counted ?? '—'} stalls counted; routes to them not checked`
        : p.required != null && supply != null ? `${supply} reachable of ${p.required} required`
        : p.required != null ? `${counted ?? '—'} counted against ${p.required} required`
        : `${counted} counted; requirement not evaluated`,
      status: input.routeUnresolved || highGrade ? 'unresolved'
        : !p || (counted == null && p.required == null) ? 'not-verified'
        : surface === null ? 'not-verified'
        : untraced && surface === undefined ? 'review'
        : p.required != null && supply != null ? (supply >= p.required ? 'met' : 'unresolved')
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
  out.push({
    key: 'terrain',
    label: 'Terrain & grading',
    finding: input.conceptGrade ? 'Existing terrain and concept grading modeled; no civil grading plan verified' : input.hasTopo ? 'Existing contours loaded; no concept grading evaluated' : 'Contours unavailable',
    status: input.hasTopo ? 'review' : 'not-verified',
  });
  return out;
}
