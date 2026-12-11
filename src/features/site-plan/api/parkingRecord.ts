/**
 * One parking record per plan (site audit 2026-12-10, NUM-9: "five parking counts on one page"). On 1023 21st Ave N the
 * apartment page said "not evaluated" in the KPI strip, "353 modeled" in the header, "151 drawn" in the garage plan,
 * "389" required in the schedule (the market target under a heading of required), "No parking counted" under Checks,
 * a ratio of 0.00 under Results and "Not in the app" in the workbook. The record names each number once:
 *
 *   required by code   the stalls the zoning code requires, with its basis; 0 where an overlay requires none (Nashville's
 *                      Urban Zoning Overlay). A 0 with a basis is a requirement, not an unknown.
 *   market target      what the engine aims at where the code asks for fewer: never a requirement, never a cap on homes
 *   drawn              the stalls on the plan: surface bays plus the stalls laid out on each garage level (the same
 *                      layout the Building stack's garage plans draw)
 *   modeled            the engine's own count, kept beside the drawn count with the difference said in words
 *
 * Every view reads these through `SiteMetrics` (`garageLevelStalls`, `parkingRequiredBasis`, `parkingMarketTarget`,
 * `stallsStructured`, `stallsDrawn`, `stallsRequired`, `stallsModeled`) and `ui/parkingCounts`.
 */
import type { Element, SiteMetrics } from '../../../engine/types';
import { parkingFacilityFromElements, parkingSupplyTruth, type ParcelRingSource } from './parkingFacility';
import { createGroundFrame } from '../scene/frame';
import { METERS_PER_FOOT } from '../../../engine/units';
export { requiredByCode } from './parkingRequired';

export interface GarageLevelStalls {
  /** P1, P2 … at and above grade, B1, B2 … below */
  label: string;
  /** stalls laid out on the level */
  drawn: number;
  /** the stalls the engine planned for the level, when it said */
  planned: number | null;
  /** the level's floor area, sq ft (its slab, on the ground) */
  sqFt?: number | null;
  /** stalls on the level a car reaches from the curb through the garage's aisles and ramps; null when not traced */
  reachable?: number | null;
}

/** Where the street is, so the garage's routes can be traced from the curb (the plan's parcel ring and frontage). */
export interface GarageRouteContext {
  parcelRing?: number[][] | null;
  parcelRingSource?: ParcelRingSource;
  frontageLines?: number[][][] | null;
}

/** Ground area of a polygon's outer ring, sq ft (plan elements are in EPSG:3857, whose metres are not ground metres). */
function groundSqFt(ring: ReadonlyArray<ArrayLike<number>> | undefined): number | null {
  if (!ring || ring.length < 3) return null;
  const f = createGroundFrame(ring[0]![0]!, ring[0]![1]!);
  const pts = Array.from(ring, p => f.toMeters(p));
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j]![0] - pts[i]![0]) * (pts[j]![1] + pts[i]![1]);
  return Math.round(Math.abs(a / 2) / (METERS_PER_FOOT * METERS_PER_FOOT));
}

const levelLabel = (index: number, display?: string) => display ?? (index < 0 ? `B${-index}` : `P${index}`);

/**
 * The stalls laid out on each level of the garages the app draws for a plan (the operable plate the app builds under a
 * podium). The same connected layout the Building stack's garage plans draw, so the garage plan and the count agree.
 * Null when the plan has no such garage or a garage has no layout.
 */
export function garageLevelStalls(elements: Element[], route: GarageRouteContext = {}): GarageLevelStalls[] | null {
  const garages = elements.filter(e => e.type === 'parking' && e.properties?.structured === true && e.properties?.schematic !== true);
  if (!garages.length) return null;
  const circulation = elements.filter(e => e.type === 'circulation');
  const out: GarageLevelStalls[] = [];
  for (const garage of garages) {
    // the same call the Building stack's garage plans make, with the street when the plan has one, so the routes it
    // traces (curb, entry, aisles, ramp) are the ones the garage review shows
    const facility = parkingFacilityFromElements([garage, ...circulation], {
      layout: 'connected',
      ...(route.parcelRing ? { parcelRing: route.parcelRing, parcelRingSource: route.parcelRingSource ?? 'real' } : {}),
      ...(route.frontageLines?.length ? { frontageLines: route.frontageLines } : {}),
    });
    if (!facility || facility.schematic || !facility.levels.length) return null;
    const levels = [...facility.levels].sort((a, b) => (a.index < 0) === (b.index < 0) ? Math.abs(a.index) - Math.abs(b.index) : a.index < 0 ? 1 : -1);
    for (const l of levels) {
      const stalls = facility.stalls.filter(s => s.levelId === l.id);
      out.push({
        label: levelLabel(l.index, l.displayLabel),
        drawn: stalls.length,
        planned: l.candidateStalls ?? null,
        sqFt: groundSqFt(l.slab?.coordinates[0]),
        reachable: stalls.some(s => s.reachable == null) ? null : stalls.filter(s => s.reachable === true).length,
      });
    }
  }
  return out;
}

/** "P1 157, B1 196" */
export function garageLevelsLine(levels: ReadonlyArray<GarageLevelStalls>): string {
  return levels.map(l => `${l.label} ${l.drawn.toLocaleString()}`).join(', ');
}

/**
 * The plan's metrics with the stalls its garage levels draw counted as provided (a garage the app lays out stall by
 * stall is drawn parking, not a claim), the engine's count kept as modeled, and the status saying how the two compare.
 */
export function withGarageLayout(metrics: SiteMetrics, levels: ReadonlyArray<GarageLevelStalls> | null): SiteMetrics {
  if (!levels?.length) return metrics;
  const garage = levels.reduce((t, l) => t + l.drawn, 0);
  const surface = metrics.stallsDrawn ?? 0;
  const drawn = garage + surface;
  const modeled = metrics.stallsModeled ?? null;
  const units = metrics.totalUnits ?? 0;
  const byLevel = garageLevelsLine(levels);
  const short = levels.filter(l => l.planned != null && l.drawn < l.planned);
  // stalls a car reaches from the curb, when every level was traced (with no surface bays to trace apart)
  const reachable = surface === 0 && levels.every(l => l.reachable != null) ? levels.reduce((t, l) => t + (l.reachable ?? 0), 0) : null;
  const unreached = levels.filter(l => l.reachable != null && l.reachable < l.drawn);
  const countReason = modeled == null || modeled === drawn
    ? null
    : modeled > drawn
      ? `the garage levels draw ${drawn.toLocaleString()} stalls (${byLevel}); the engine modeled ${modeled.toLocaleString()}, ${(modeled - drawn).toLocaleString()} more than the plates hold${short.length ? ` (${short.map(l => `${l.label} holds ${l.drawn} of the ${l.planned} planned`).join(', ')})` : ''}. The plan counts and prices the ${drawn.toLocaleString()} drawn`
      : `the garage levels draw ${drawn.toLocaleString()} stalls (${byLevel}), ${(drawn - modeled).toLocaleString()} more than the ${modeled.toLocaleString()} the engine modeled. The plan counts the ${drawn.toLocaleString()} drawn`;
  // a stall no traced route reaches is drawn but not shown to work: the plan is not verified until it is
  const routeReason = unreached.length
    ? `${unreached.map(l => `${l.label}: ${l.reachable!.toLocaleString()} of ${l.drawn.toLocaleString()} stalls reach the street`).join(', ')} through the garage's aisles and ramp`
    : null;
  const reason = [countReason, routeReason].filter(Boolean).join('; ') || null;
  // the engine's reason ("client garage plate … modeled") no longer holds once the plates are laid out
  const rest: SiteMetrics = { ...metrics };
  delete rest.parkingStatusReason;
  delete rest.stallsReachable;
  return {
    ...rest,
    stallsStructured: garage,
    stallsProvided: drawn,
    parkingRatio: units > 0 ? drawn / units : 0,
    garageLevelStalls: levels.map(l => ({ ...l })),
    ...(reachable != null ? { stallsReachable: reachable } : {}),
    ...(reason
      ? { parkingStatus: 'needs_verification' as const, parkingStatusReason: reason }
      : { parkingStatus: 'verified' as const }),
  };
}

/**
 * The stalls a set of plan elements draws, read off the elements alone (a scheme's replayed drawing, before any
 * metrics): surface bays by their stall counts, an engine garage by its own count, and a garage the app draws by the
 * stalls laid out on its levels. Null when nothing on the drawing is counted.
 */
export function stallsDrawnOnElements(elements: Element[]): number | null {
  const truth = parkingSupplyTruth(elements, null);
  const surface = truth.drawnSurface;
  if (truth.structuredAuthoritative != null) return (surface ?? 0) + truth.structuredAuthoritative;
  const operable = elements.some(e => e.type === 'parking' && e.properties?.structured === true && e.properties?.operable === true && e.properties?.schematic !== true);
  const levels = operable ? garageLevelStalls(elements) : null;
  const garage = levels?.length ? levels.reduce((t, l) => t + l.drawn, 0) : null;
  if (garage == null && surface == null) return null;
  return (surface ?? 0) + (garage ?? 0);
}

/** The total the plan draws: surface bays plus garage levels; null when neither is counted. */
export function stallsDrawnTotal(m: Pick<SiteMetrics, 'stallsDrawn' | 'stallsStructured'> | null | undefined): number | null {
  if (!m || (m.stallsDrawn == null && m.stallsStructured == null)) return null;
  return (m.stallsDrawn ?? 0) + (m.stallsStructured ?? 0);
}

/**
 * A scheme's parking stalls in Compare schemes: what its replayed drawing lays out once it is loaded (the count the
 * workspace shows when the scheme is on the sheet), the figure saved with the scheme until then.
 */
export function schemeStalls(saved: number | null, drawing: Element[] | null): { stalls: number | null; drawn: boolean } {
  const drawn = drawing?.length ? stallsDrawnOnElements(drawing) : null;
  return drawn != null ? { stalls: drawn, drawn: true } : { stalls: saved, drawn: false };
}

/** One garage level as the pricing answer reads it: a priced line, inside the podium building rate, or not priced. */
export interface GarageLevelPricing { label: string; drawn: number; sqFt: number | null; priced: 'line' | 'inside building rate' | 'not priced' }

/**
 * How the pricing answer prices the garage levels the plan draws (NUM-9: the pro forma prices what is drawn). A level is
 * priced when the answer carries its "Structured parking, level <label>" line with an amount, inside the building rate
 * when the line says so, and otherwise not priced. The engine says when it could not price a level (fn_plan_proforma
 * flag `structured_parking_unpriced`, release proforma_garage_delux_2026-12-11: no rate loaded). `note` says the gap
 * in words for the Financials tab, and is null when every level drawn is on a priced line and the engine raises no flag.
 */
export function garagePricing(
  levels: ReadonlyArray<{ label: string; drawn: number; sqFt?: number | null }> | null | undefined,
  budget: ReadonlyArray<{ line: string; amount?: number | null }> | null | undefined,
  flags?: ReadonlyArray<string> | null,
): { levels: GarageLevelPricing[]; note: string | null } | null {
  if (!levels?.length) return null;
  const lines = (budget ?? []).filter(b => /^Structured parking, level /.test(b.line));
  const out = levels.map<GarageLevelPricing>(l => {
    const line = lines.find(b => new RegExp(`^Structured parking, level ${l.label}\\b`).test(b.line));
    const priced = !line ? 'not priced' as const
      : /inside the building rate/.test(line.line) ? 'inside building rate' as const
        : (line.amount ?? 0) > 0 ? 'line' as const : 'not priced' as const;
    return { label: l.label, drawn: l.drawn, sqFt: l.sqFt ?? null, priced };
  });
  const unpricedFlag = (flags ?? []).find(f => f.startsWith('structured_parking_unpriced'));
  const unpriced = out.filter(l => l.priced === 'not priced');
  if (!unpriced.length && !unpricedFlag) return { levels: out, note: null };
  const stalls = out.reduce((t, l) => t + l.drawn, 0);
  const byLevel = out.map(l => `${l.label} ${l.drawn.toLocaleString()}`).join(', ');
  const level = (l: GarageLevelPricing) => `${l.label} (${l.drawn.toLocaleString()} stalls${l.sqFt ? `, ${l.sqFt.toLocaleString()} sq ft` : ''})`;
  const below = unpriced.some(l => l.label.startsWith('B'));
  const flagSqFt = Number(/(\d+) SF/.exec(unpricedFlag ?? '')?.[1] ?? NaN);
  const note = !lines.length
    ? `The garage draws ${stalls.toLocaleString()} stalls (${byLevel}). The pricing answer has no garage line: the garage is priced only as part of the podium building rate, not level by level${below ? ', and the excavation below grade is not priced' : ''}.`
    : unpriced.length
      ? `The garage draws ${stalls.toLocaleString()} stalls (${byLevel}). Not priced: ${unpriced.map(level).join(', ')}, with no garage rate loaded${below ? ', and the excavation below grade' : ''}.`
      : `The garage draws ${stalls.toLocaleString()} stalls (${byLevel}). The pro forma reports ${Number.isFinite(flagSqFt) ? `${flagSqFt.toLocaleString()} sq ft of ` : ''}garage with no garage rate loaded.`;
  return { levels: out, note };
}
