import type { SiteMetrics } from '../../../engine/types';
import { captureBasisParts, type CaptureBasis } from './maxBuildout';

/**
 * The engine's plan basis as a person reads it. The engine writes it for a log: "plan feedback: {} Achieved 111127
 * GSF (100.0%) with 2 building(s), 6 stories, 110/108 stalls; clamp parking_land; access connected." (1011 21st Ave N,
 * 2026-12-11, audit item 4: raw JSON in text people read). This drops JSON objects and arrays, puts thousands
 * separators in whole numbers of five digits or more, and turns snake_case words into words. It replaces the preliminary
 * home estimate with the final plan and drops the unnamed capture after "Achieved N GSF". That
 * "(100.0%)" is the floor area over the generator's own target, and stood on the line beside the page's capture of the
 * floor-area maximum ("46% capture") as a second capture with no basis named (12-11, round 3).
 */
export function readablePlanBasis(
  raw: string | null | undefined,
  metrics?: Pick<SiteMetrics, 'totalUnits' | 'totalBuiltSF'> | null,
): string | null {
  if (raw == null) return null;
  let s = String(raw);
  // The generator writes this estimate before it sizes the mix. Replace the whole estimate,
  // including the old gross area per home, without changing targets, parking or access notes.
  const homes = metrics?.totalUnits;
  if (homes != null && Number.isSafeInteger(homes) && homes >= 0) {
    const gross = metrics?.totalBuiltSF;
    const size = homes > 0 && gross != null && Number.isFinite(gross) && gross > 0
      ? ` (${Math.round(gross / homes).toLocaleString('en-US')} gross sq ft per home)` : '';
    // Re-read our own segment too. A saved version or manual edit may carry a previously mapped basis.
    const estimate = /(^|·\s*)[\d,]+\s+(?:units?\s*@\s*~?[\d,.]+\s+GSF(?:\/unit)?|homes?(?: \([\d,]+ gross sq ft per home\))?)(?=\s*(?:·|$))/gi;
    s = s.replace(estimate, (_, lead: string) => `${lead}${homes.toLocaleString('en-US')} ${homes === 1 ? 'home' : 'homes'}${size}`);
  }
  // a labelled JSON value goes with its label, and only its label: at the start of the text or of a sentence the label
  // may be up to three words ("plan feedback: {}"); inside a sentence it is the one word before the colon ("Achieved
  // more homes with steer: {} 2 buildings" keeps "Achieved more homes with 2 buildings"). A bare one goes on its own.
  const json = String.raw`(?:\{[^{}]*\}|\[[^[\]]*\])`;
  s = s.replace(new RegExp(String.raw`(^|[.;]\s+)[A-Za-z][\w-]*(?: [A-Za-z][\w-]*){0,2}:\s*${json}\s*`, 'g'), '$1');
  s = s.replace(new RegExp(String.raw`\b[A-Za-z][\w-]*:\s*${json}\s*`, 'g'), '');
  s = s.replace(/(\{[^{}]*\}|\[[^[\]]*\])/g, '');
  s = s.replace(/(\bAchieved [\d,]+ GSF) \(\d+(?:\.\d+)?%\)/g, '$1');
  s = s.replace(/\b\d{5,}\b/g, d => Number(d).toLocaleString('en-US'));
  s = s.replace(/\b([a-z]+(?:_[a-z]+)+)\b/g, w => w.replace(/_/g, ' '));
  s = s.replace(/\s{2,}/g, ' ').replace(/\s+([.;,])/g, '$1').trim();
  return s || null;
}

/**
 * The plan basis where the code requires no parking (an Urban Zoning Overlay parcel): the engine's stall figures
 * ("110/108 stalls", its count against a requirement the code does not make) go, since the page states the plan's
 * parking once, from its one parking record (NUM-9). Its parking-land clamp ("clamp parking land") is said in words:
 * a multifamily plan is parked (owner, 2026-12-11), so the land its surface lot takes is what limits the homes, as the
 * header's limit line says (1011 21st Ave N). Elsewhere the text is returned as it is.
 */
export const PARKING_LAND_CLAMP_WORDS = 'the engine trimmed the building area to leave land for its surface lot, which limits the homes here';

export function planBasisForParking(text: string | null | undefined, noParkingRequired: boolean): string | null {
  if (text == null) return null;
  if (!noParkingRequired) return text;
  let s = text;
  s = s.replace(/,\s*\d[\d,]*\s*\/\s*\d[\d,]*\s+stalls\b/gi, '');
  s = s.replace(/(^|;)(\s*)clamp parking[ _]land\s*(?=;|\.|$)/gi, (_w, lead: string, sp: string) => `${lead}${sp || ' '}${PARKING_LAND_CLAMP_WORDS}`);
  s = s.replace(/;\s*;/g, ';').replace(/;\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();
  return s || null;
}

/** The plan-basis summary's parts: the plan's basis, its condition, the context, then the floor area against its one maximum. */
export function planBasisSummaryParts(i: {
  basis: string | null | undefined;
  conditional?: string | null | undefined;
  contextLabel: string;
  /** the plan measured against the maximum the header states, from captureBasis */
  capture: CaptureBasis | null;
  /** the buildout's surface-parking bound, said alone where the plan has no floor area to measure */
  surfaceMaxGsf?: number | null | undefined;
  noParkingRequired: boolean;
}): string[] {
  const parts: string[] = [];
  const basis = planBasisForParking(i.basis, i.noParkingRequired);
  if (basis) parts.push(basis.split(' · ').slice(0, 2).join(' · '));
  // the precondition a sketch rests on is part of the one-line answer, not a receipt (1289 Currey Rd, 2026-11-09)
  if (i.conditional) parts.push(`conditional: ${i.conditional}`);
  parts.push(i.contextLabel);
  // one claim, one denominator: a structure-parked plan is measured against the structured ceiling
  if (i.capture) parts.push(...captureBasisParts(i.capture));
  else if (i.surfaceMaxGsf != null && i.surfaceMaxGsf > 0) parts.push(`${Math.round(i.surfaceMaxGsf).toLocaleString()} GSF upper bound`);
  return parts;
}
