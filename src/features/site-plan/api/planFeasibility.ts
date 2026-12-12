import type { ApartmentReconciliation } from './apartmentReconciliation';

/** Reporting assessment, separate from takeoff/price readiness and never a permit finding. */
export type FeasibilityState = 'pending' | 'conditional' | 'failed' | 'screened';
export interface PlanFeasibility {
  revision: string | null;
  fingerprint: string;
  state: FeasibilityState;
  reasons: string[];
  studyOnly?: boolean;
}
type Evidence = {
  revision: string | null;
  drawing: boolean;
  multifamily: boolean;
  access: 'clear' | 'unresolved' | 'failed' | 'unknown';
  contextReview: boolean;
  heightConflict: boolean;
  planRejected: boolean;
  openChecks: boolean;
  parkingRequired: number | null;
  parkingEligible: number | null;
  parkingDisagrees: boolean;
  parkingVerificationReason?: string | null;
  apartmentUnitsEdited?: boolean;
  apartments?: Pick<ApartmentReconciliation, 'status' | 'note'> | null;
  fit: { demonstrated: number; scheduled: number } | null;
};
export function assessPlanFeasibility(i: Evidence): PlanFeasibility {
  const fingerprint = JSON.stringify(i);
  const reasons: string[] = [];
  if (i.drawing || !i.revision) return { revision: i.revision, fingerprint, state: 'pending', reasons: ['The selected plan is not settled.'] };
  if (i.contextReview) reasons.push('Planning context needs review.');
  if (i.heightConflict) reasons.push('The published capacity height and compiled screening plane differ.');
  if (i.planRejected || i.openChecks) reasons.push('One or more plan checks are outstanding.');
  if (i.multifamily) {
    if (i.access !== 'clear') reasons.push(i.access === 'failed' ? 'No route to mapped frontage was found.' : 'Public-street access is not resolved.');
    if (i.parkingDisagrees) reasons.push('Engine and drawn parking counts disagree.');
    else if (i.parkingVerificationReason) reasons.push(i.parkingVerificationReason.replace(/\.?$/, '.'));
    if (i.parkingRequired != null && i.parkingEligible == null) reasons.push('Eligible parking supply has not been demonstrated.');
    if (i.parkingRequired != null && i.parkingEligible != null && i.parkingEligible < i.parkingRequired)
      reasons.push(`${i.parkingEligible} surface stalls meeting the modeled access and fit screen against ${i.parkingRequired} required.`);
    if (i.parkingRequired == null) reasons.push('The applicable parking requirement is not established.');
    if (i.apartmentUnitsEdited) reasons.push('The edited apartment mix is a separate pricing study.');
    if (i.apartments?.note) reasons.push(i.apartments.note);
    else if (!i.fit) reasons.push('Room-fit evidence is unavailable.');
    else if (i.fit.demonstrated < i.fit.scheduled) reasons.push(`Room-fit study shows ${i.fit.demonstrated} of ${i.fit.scheduled} scheduled units.`);
  }
  const studyOnly = i.multifamily && (i.apartments?.status === 'unsupported' || !!i.apartmentUnitsEdited);
  return { revision: i.revision, fingerprint, reasons, studyOnly, state: i.planRejected || i.access === 'failed' ? 'failed'
    : reasons.length ? 'conditional' : 'screened' };
}
export function conditionalPricing(f: PlanFeasibility): string | null {
  if (f.studyOnly) return 'Study only';
  return f.state === 'conditional' || f.state === 'failed' ? 'Conditional pricing' : null;
}
