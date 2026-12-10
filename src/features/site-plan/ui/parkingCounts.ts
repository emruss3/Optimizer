/**
 * One reading of a plan's parking, labelled the same on every surface (audit
 * 2026-11-26: at 6420 Holt Rd the plan reported 150 drawn stalls, the engine
 * summary 64, the headline 0 — the street-reachable count shown without its
 * name — and 115 required).
 *
 *   drawn                    stalls in the bays drawn on the sheet
 *   engine summary           the count the engine's own summary gives
 *   reachable from the street  stalls on bays a car reaches through the drawn drives
 *   required                 the requirement the plan is held to
 *   modeled                  engine/program claim (may include undrawn garage)
 *   schematicClaim           dashed client outline — never supply (535 Main P0)
 *
 * Unknown is not zero: a count nobody checked is left out, never printed as 0.
 */
import type { Element, SiteMetrics } from '../../../engine/types';

export interface ParkingCounts {
  drawn: number | null;
  reported: number | null;
  reachable: number | null;
  /** usable in a stall-by-stall takeoff at 9 x 18 ft (api/stallTakeoff) */
  fitted: number | null;
  eligibleSurface?: number | null;
  /** stalls inside a parking structure (podium or wrap garage), not drawn as bays */
  structured: number | null;
  required: number | null;
  /** false when the requirement was not evaluated for this sketch */
  requiredEvaluated: boolean;
  /**
   * Engine/program claim when distinct from drawn/structured supply — e.g. a
   * podium that reports stalls but only ships a schematic plate.
   */
  modeled: number | null;
  /** Schematic / synthesized outline claim — never treated as provided supply. */
  schematicClaim: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);

/** One number for the site's data table. Keep a disputed mixed total out of the single-value row. */
export function parkingSiteDataCount(m: Pick<SiteMetrics, 'stallsDrawn' | 'stallsStructured' | 'stallsProvided' | 'parkingStatus'> | null | undefined): number | null {
  const drawn = num(m?.stallsDrawn);
  if (num(m?.stallsStructured) != null) {
    return m?.parkingStatus === 'needs_verification' ? null : num(m?.stallsProvided);
  }
  return drawn ?? num(m?.stallsProvided);
}

export function parkingCounts(m: SiteMetrics | null | undefined): ParkingCounts {
  const drawn = num(m?.stallsDrawn);
  const reported = num(m?.stallsReported);
  const structured = num(m?.stallsStructured);
  const schematicClaim = num((m as { stallsSchematic?: unknown } | null | undefined)?.stallsSchematic);
  const modeled = num((m as { stallsModeled?: unknown } | null | undefined)?.stallsModeled)
    ?? (schematicClaim != null && structured == null ? (reported ?? schematicClaim) : null)
    ?? (reported != null && drawn == null && structured == null ? reported : null);
  return {
    drawn: drawn ?? (reported == null && structured == null && schematicClaim == null ? num(m?.stallsProvided) : null),
    reported,
    reachable: num(m?.stallsReachable),
    fitted: num(m?.stallsFitted),
    ...(m?.stallsEligibleSurface !== undefined ? { eligibleSurface: m.stallsEligibleSurface } : {}),
    structured,
    required: num(m?.stallsRequired) && (m?.stallsRequired as number) > 0 ? num(m?.stallsRequired) : null,
    requiredEvaluated: m?.parkingStatus !== 'not_evaluated',
    modeled,
    schematicClaim,
  };
}

/** In geometry review, show each stage even when the counts happen to agree. */
export function parkingReviewParts(c: ParkingCounts): string[] {
  const info = [
    c.structured == null ? null : `${c.structured.toLocaleString()} in garage`,
    c.drawn == null ? null : `${c.drawn.toLocaleString()} drawn`,
    c.reported == null || c.reported === c.drawn || c.reported === c.structured ? null : `${c.reported.toLocaleString()} reported`,
    c.reachable == null ? null : `${c.reachable.toLocaleString()} reachable`,
    c.required == null ? null : `${c.required.toLocaleString()} required`,
  ].filter((v): v is string => v != null);
  if (c.eligibleSurface != null) info.push(`${c.eligibleSurface.toLocaleString()} meet the modeled surface screen`);
  if (info.length && c.reachable == null) info.push('reachability not checked');
  return info;
}

/** True when the counts do not all say the same supply. */
export function parkingCountsDisagree(c: ParkingCounts): boolean {
  if (c.eligibleSurface !== undefined && c.structured == null) {
    if (c.eligibleSurface == null) return false; // not checked is not a conflicting count
    const stages = [c.eligibleSurface, c.drawn, c.reported, c.fitted, c.reachable].filter(v => v != null);
    return new Set(stages).size > 1;
  }
  // A schematic/modeled claim with no authoritative supply is itself a split:
  // the sheet must not collapse it into "0 / required" (535 Main P0).
  if (c.schematicClaim != null && c.structured == null && c.drawn == null) return true;
  if (c.modeled != null && c.structured == null && c.drawn == null && c.reported == null) return true;
  // Surface and garage stalls are separate parts of the site count.
  const inventory = c.structured != null ? c.structured + (c.drawn ?? 0) : c.drawn;
  const supply = [inventory, c.reported, c.reachable, c.modeled, c.schematicClaim]
    .filter((v): v is number => v != null);
  return new Set(supply).size > 1;
}

/** The supply figures, each with its name: "150 drawn · 64 in the engine summary · 0 reachable from the street". */
export function parkingSupplyParts(c: ParkingCounts): string[] {
  const parts: string[] = [];
  if (c.structured != null) parts.push(`${c.structured.toLocaleString()} in a garage (structured parking)`);
  if (c.drawn != null) parts.push(`${c.drawn.toLocaleString()} drawn`);
  if (c.reported != null && c.reported !== c.drawn && c.reported !== c.structured) {
    parts.push(`${c.reported.toLocaleString()} in the engine summary`);
  }
  if (c.modeled != null && c.modeled !== c.structured && c.modeled !== c.reported && c.modeled !== c.drawn) {
    parts.push(`${c.modeled.toLocaleString()} modeled (not drawn as supply)`);
  }
  if (c.schematicClaim != null) {
    parts.push(`${c.schematicClaim.toLocaleString()} on a schematic outline (not counted)`);
  }
  if (c.reachable != null && c.reachable !== c.drawn && c.reachable !== c.structured) {
    parts.push(`${c.reachable.toLocaleString()} reachable from the street`);
  }
  if (c.fitted != null && c.eligibleSurface !== undefined) parts.push(`${c.fitted.toLocaleString()} in the preliminary bay-fit estimate`);
  else if (c.fitted != null && c.structured != null) parts.push(`${c.fitted.toLocaleString()} usable surface stalls at 9 × 18 ft on an aisle`);
  else if (c.fitted != null && c.fitted !== (c.reachable ?? c.drawn)) parts.push(`${c.fitted.toLocaleString()} usable at 9 × 18 ft on an aisle`);
  if (c.eligibleSurface != null) parts.push(`${c.eligibleSurface.toLocaleString()} meet the modeled surface screen`);
  if (!parts.length && c.reported != null) parts.push(`${c.reported.toLocaleString()} in the engine summary`);
  return parts;
}

/** Supply and requirement in one line. */
export function parkingCountsLine(c: ParkingCounts): string | null {
  const parts = parkingSupplyParts(c);
  if (c.required != null) parts.push(`${c.required.toLocaleString()} required`);
  else if (!c.requiredEvaluated) parts.push('requirement not evaluated');
  return parts.length ? parts.join(' · ') : null;
}

/**
 * The supply that meets the requirement: reachable when checked, else
 * authoritative structured + drawn. Schematic claims never count.
 */
export function parkingSupplyForAdequacy(c: ParkingCounts): number | null {
  if (c.eligibleSurface !== undefined) return c.eligibleSurface;
  if (c.reachable != null) return c.reachable;
  if (c.structured != null) return c.structured + (c.drawn ?? 0);
  if (c.drawn != null) return c.drawn;
  if (c.reported != null && c.schematicClaim == null) return c.reported;
  return null;
}

/**
 * The stalls a plan counts on parking bays or garages that no route was traced to, or null when
 * there are none or the reachable count is known. Houses' own drives are not counted: a lot fronts
 * its street by construction. Schematic outlines are excluded — they are not supply to trace.
 */
export function parkingStallsUntraced(elements: Element[], m: SiteMetrics | null | undefined): number | null {
  if (!m || num(m.stallsReachable) != null) return null;
  const bays = elements.filter(e =>
    e.type === 'parking'
    && e.properties?.schematic !== true
    && !(e.properties?.synthesized === true && e.properties?.operable !== true),
  );
  if (!bays.length) return null;
  const c = parkingCounts(m);
  const supply = c.structured != null ? c.structured + (c.drawn ?? 0) : c.drawn ?? c.reported;
  return supply != null && supply > 0 ? supply : null;
}
