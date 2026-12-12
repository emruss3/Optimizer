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
import { garageLevelsLine, type GarageLevelStalls } from '../api/parkingRecord';
import { requiredByCode } from '../api/parkingRequired';
import type { TownhomeParking } from '../api/townhomeParking';
import { screenFailuresLine } from '../api/surfaceParkingRecord';

export interface ParkingCounts {
  drawn: number | null;
  reported: number | null;
  reachable: number | null;
  /** usable in a stall-by-stall takeoff at 9 x 18 ft (api/stallTakeoff) */
  fitted: number | null;
  eligibleSurface?: number | null;
  /** the drawn surface stalls that do not pass the screen, grouped by why (api/surfaceParkingRecord) */
  screenFailures?: Array<{ reason: string; stalls: number; bays: string[] }> | null;
  /** the most stalls the code allows, where it sets a maximum: a ceiling, never a requirement */
  codeMax?: number | null;
  /** stalls inside a parking structure (podium or wrap garage), not drawn as bays */
  structured: number | null;
  required: number | null;
  /** the code basis of the requirement, when the plan names it ("Urban Zoning Overlay: no minimum"): 0 is then a requirement */
  requiredBasis?: string | null;
  /** where the code requires none, the market target the plan parks toward: a multifamily plan is parked (owner,
   *  2026-12-11), so this is the parking the plan provides for, though never called required */
  marketTarget?: number | null;
  /** stalls laid out on each garage level the app draws (api/parkingRecord) */
  garageLevels?: GarageLevelStalls[] | null;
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
    ...(m?.stallsScreenFailures ? { screenFailures: m.stallsScreenFailures } : {}),
    ...(typeof m?.parkingCodeMax === 'number' ? { codeMax: m.parkingCodeMax } : {}),
    structured,
    required: requiredByCode(m),
    requiredBasis: requiredByCode(m) != null ? (m?.parkingRequiredBasis ?? null) : null,
    ...(requiredByCode(m) === 0 && typeof m?.parkingMarketTarget === 'number' && m.parkingMarketTarget > 0 ? { marketTarget: Math.round(m.parkingMarketTarget) } : {}),
    garageLevels: m?.garageLevelStalls?.length ? m.garageLevelStalls : null,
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
  if (c.structured != null && c.garageLevels) parts.push(`${c.structured.toLocaleString()} drawn in the garage (${garageLevelsLine(c.garageLevels)})`);
  else if (c.structured != null) parts.push(`${c.structured.toLocaleString()} in a garage (structured parking)`);
  if (c.drawn != null) parts.push(`${c.drawn.toLocaleString()} drawn`);
  if (c.reported != null && c.reported !== c.drawn && c.reported !== c.structured) {
    parts.push(`${c.reported.toLocaleString()} in the engine summary`);
  }
  const inventory = c.structured != null ? c.structured + (c.drawn ?? 0) : c.drawn;
  if (c.modeled != null && c.garageLevels && inventory != null && c.modeled !== inventory) {
    const d = c.modeled - inventory;
    parts.push(`the engine modeled ${c.modeled.toLocaleString()}, ${Math.abs(d).toLocaleString()} ${d > 0 ? 'more' : 'fewer'} than drawn`);
  } else if (c.modeled != null && !c.garageLevels && c.modeled !== c.structured && c.modeled !== c.reported && c.modeled !== c.drawn) {
    parts.push(`${c.modeled.toLocaleString()} modeled (not drawn as supply)`);
  }
  if (c.schematicClaim != null) {
    parts.push(`${c.schematicClaim.toLocaleString()} on a schematic outline (not counted)`);
  }
  if (c.reachable != null && c.reachable !== c.drawn && c.reachable !== c.structured) {
    parts.push(`${c.reachable.toLocaleString()} reachable from the street`);
  }
  // the surface screen's stages, each where it keeps fewer than are drawn, and the stalls that fail it named with why
  // (the bay-fit estimate is a stage of the screen: once the screen has run, its count and the stalls it names say it)
  if (c.fitted != null && c.eligibleSurface !== undefined) {
    if (c.eligibleSurface == null && c.fitted !== c.drawn) parts.push(`${c.fitted.toLocaleString()} in the preliminary bay-fit estimate`);
  }
  else if (c.fitted != null && c.structured != null) parts.push(`${c.fitted.toLocaleString()} usable surface stalls at 9 × 18 ft on an aisle`);
  else if (c.fitted != null && c.fitted !== (c.reachable ?? c.drawn)) parts.push(`${c.fitted.toLocaleString()} usable at 9 × 18 ft on an aisle`);
  if (c.eligibleSurface != null && c.eligibleSurface !== c.drawn) {
    parts.push(`${c.eligibleSurface.toLocaleString()} meet the modeled surface screen${c.screenFailures?.length ? `: ${screenFailuresLine(c.screenFailures)}` : ''}`);
  }
  if (!parts.length && c.reported != null) parts.push(`${c.reported.toLocaleString()} in the engine summary`);
  return parts;
}

/** "0 required by code (Urban Zoning Overlay: no minimum (Metro 2022))", "92 required"; null when unknown. */
export function requiredText(c: Pick<ParkingCounts, 'required' | 'requiredBasis' | 'codeMax'>): string | null {
  if (c.required == null) return null;
  return `${c.required.toLocaleString()} required${c.requiredBasis ? ` by code (${c.requiredBasis})` : ''}${c.codeMax != null ? `, ${c.codeMax.toLocaleString()} the most the code allows` : ''}`;
}

/** The stalls the plan draws: surface bays plus garage levels (or the engine's summary when nothing is drawn). */
export function parkingDrawnTotal(c: ParkingCounts): number | null {
  return (c.structured != null ? c.structured + (c.drawn ?? 0) : c.drawn) ?? (c.schematicClaim == null && c.modeled == null ? c.reported : null);
}

/**
 * The plan's stalls against the market target it parks toward, where the code requires none: the KPI strip's Stalls
 * tile and the header's limit line read this one figure (a multifamily plan is parked, owner 2026-12-11), with the
 * homes the engine set the target for (its first layout, `units_est`), so a target set for fewer homes is said as such.
 */
export function stallsAgainstMarketTarget(m: SiteMetrics | null | undefined): { drawn: number | null; target: number | null; targetHomes: number | null } {
  const c = parkingCounts(m);
  const drawn = parkingDrawnTotal(c) ?? (typeof m?.stallsProvided === 'number' ? Math.round(m.stallsProvided) : null);
  const target = c.required === 0 && c.marketTarget != null && c.marketTarget > 0 ? c.marketTarget : null;
  const targetHomes = target != null && typeof m?.engineParking?.ratioHomes === 'number' && m.engineParking.ratioHomes > 0 ? Math.round(m.engineParking.ratioHomes) : null;
  return { drawn, target, targetHomes };
}

/** Supply and requirement in one line. */
export function parkingCountsLine(c: ParkingCounts): string | null {
  const parts = parkingSupplyParts(c);
  if (c.required != null) parts.push(requiredText(c)!);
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

/**
 * The "Parking stalls" fact in the workspace dock and Concept fit: stalls drawn against the stalls required by code,
 * with what they are (garage, per home, the basis of a 0). Null when the plan counts no stalls.
 */
export function parkingFact(m: SiteMetrics | null | undefined, units: number | null | undefined) {
  const pk = parkingCounts(m);
  const n = (v: number) => Math.round(v).toLocaleString();
  // drawn: surface bays and garage levels together (NUM-9)
  const stalls = parkingDrawnTotal(pk) ?? pk.reported;
  if (stalls == null) return null;
  return {
    label: 'Parking stalls' as const, value: n(stalls),
    max: pk.required != null ? n(pk.required) : null, maxLabel: 'required' as const,
    pct: pk.required ? (stalls / pk.required) * 100 : null,
    detail: [
      pk.structured != null ? (pk.garageLevels ? `${pk.drawn ? `${n(pk.structured)} ` : ''}in the garage (${garageLevelsLine(pk.garageLevels)})` : pk.drawn ? `${n(pk.structured)} in a garage` : 'in a garage') : null,
      units ? `${(stalls / units).toFixed(2)} per home` : null,
      pk.required === 0 && pk.requiredBasis ? `none required: ${pk.requiredBasis}` : null,
    ].filter(Boolean).join(' · ') || null,
  };
}

/** The Results tab's "Stalls" line: drawn over required by code; null when neither is known. */
export function stallsOverRequired(m: SiteMetrics | null | undefined): string | null {
  const c = parkingCounts(m);
  const drawn = parkingDrawnTotal(c) ?? (typeof m?.stallsProvided === 'number' ? m.stallsProvided : null);
  if (drawn == null && c.required == null) return null;
  return `${drawn ?? '—'} / ${c.required ?? '—'}`;
}

/** Results and Compliance read the same counts, coverage and per-home denominator. */
export function townhomeParkingWords(p: TownhomeParking) {
  const unknown = p.homes - p.garagesKnown;
  const countText = p.provided == null ? 'Unknown' : `${p.complete ? '' : 'At least '}${p.provided.toLocaleString()}`;
  const ratio = p.ratio == null ? 'Unknown'
    : `${p.ratio > 0 && p.ratio < 0.005 ? '<0.01' : p.ratio.toFixed(2)}${p.complete ? '' : ' counted'} per home`;
  const detail = [
    p.homeCountConflict ? 'Check the home count and lot assignments' : null,
    p.guestConflict ? 'Check conflicting guest counts' : p.guestStalls == null ? 'Guest count unknown' : `${p.guestStalls} guest`,
    p.garagesKnown > 0 ? `${p.garageStalls} in home garages` : null,
    unknown > 0 ? `Garage count missing for ${unknown} home${unknown === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' · ');
  const code = p.required == null ? 'Requirement not evaluated' : `${p.required} required by code`;
  const total = p.provided == null ? 'Total stalls unknown' : `${countText} stall${p.provided === 1 ? '' : 's'} · ${p.ratio == null ? 'Ratio unknown' : ratio}`;
  return { countText, ratio, detail, code, total };
}
