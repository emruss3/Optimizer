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
import { parkingFacilityFromElements } from './parkingFacility';
export { requiredByCode } from './parkingRequired';

export interface GarageLevelStalls {
  /** P1, P2 … at and above grade, B1, B2 … below */
  label: string;
  /** stalls laid out on the level */
  drawn: number;
  /** the stalls the engine planned for the level, when it said */
  planned: number | null;
}

const levelLabel = (index: number, display?: string) => display ?? (index < 0 ? `B${-index}` : `P${index}`);

/**
 * The stalls laid out on each level of the garages the app draws for a plan (the operable plate the app builds under a
 * podium). The same connected layout the Building stack's garage plans draw, so the garage plan and the count agree.
 * Null when the plan has no such garage or a garage has no layout.
 */
export function garageLevelStalls(elements: Element[]): GarageLevelStalls[] | null {
  const garages = elements.filter(e => e.type === 'parking' && e.properties?.structured === true && e.properties?.schematic !== true);
  if (!garages.length) return null;
  const circulation = elements.filter(e => e.type === 'circulation');
  const out: GarageLevelStalls[] = [];
  for (const garage of garages) {
    const facility = parkingFacilityFromElements([garage, ...circulation], { layout: 'connected' });
    if (!facility || facility.schematic || !facility.levels.length) return null;
    const levels = [...facility.levels].sort((a, b) => (a.index < 0) === (b.index < 0) ? Math.abs(a.index) - Math.abs(b.index) : a.index < 0 ? 1 : -1);
    for (const l of levels) {
      out.push({ label: levelLabel(l.index, l.displayLabel), drawn: facility.stalls.filter(s => s.levelId === l.id).length, planned: l.candidateStalls ?? null });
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
  const reason = modeled == null || modeled === drawn
    ? null
    : modeled > drawn
      ? `the garage levels draw ${drawn.toLocaleString()} stalls (${byLevel}); the engine modeled ${modeled.toLocaleString()}, ${(modeled - drawn).toLocaleString()} more than the plates hold${short.length ? ` (${short.map(l => `${l.label} holds ${l.drawn} of the ${l.planned} planned`).join(', ')})` : ''}. The plan counts and prices the ${drawn.toLocaleString()} drawn`
      : `the garage levels draw ${drawn.toLocaleString()} stalls (${byLevel}), ${(drawn - modeled).toLocaleString()} more than the ${modeled.toLocaleString()} the engine modeled. The plan counts and prices the ${drawn.toLocaleString()} drawn`;
  // the engine's reason ("client garage plate … modeled") no longer holds once the plates are laid out
  const rest: SiteMetrics = { ...metrics };
  delete rest.parkingStatusReason;
  return {
    ...rest,
    stallsStructured: garage,
    stallsProvided: drawn,
    parkingRatio: units > 0 ? drawn / units : 0,
    garageLevelStalls: levels.map(l => ({ ...l })),
    ...(reason
      ? { parkingStatus: 'needs_verification' as const, parkingStatusReason: reason }
      : { parkingStatus: 'verified' as const }),
  };
}

/** The total the plan draws: surface bays plus garage levels; null when neither is counted. */
export function stallsDrawnTotal(m: Pick<SiteMetrics, 'stallsDrawn' | 'stallsStructured'> | null | undefined): number | null {
  if (!m || (m.stallsDrawn == null && m.stallsStructured == null)) return null;
  return (m.stallsDrawn ?? 0) + (m.stallsStructured ?? 0);
}
