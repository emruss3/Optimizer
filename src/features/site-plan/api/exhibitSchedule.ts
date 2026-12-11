// The few figures a decision turns on, as rows a sheet can print.
//
// A sheet that leaves the app has to carry what the screen says: how many
// stalls are drawn against how many are required, what the floor area is a
// share of, how the building is stacked, and whether a car can reach the
// street. Each row is the workspace's own figure. Nothing here is measured.
//
// Zero carries a value. An absent supply carries a reason. A shortfall is
// said in words so it survives a grey print. Townhome guest parking is a
// target of the engine, kept distinct from a required multifamily test.
import type { CaptureBasis } from './maxBuildout';
import { garageLevelsText } from '../scene/garageLevels';
import type { SiteMetrics } from '../../../engine/types';
import { garageLevelsLine, type GarageLevelStalls } from './parkingRecord';
import { requiredByCode } from './parkingRequired';

export interface ScheduleRow { label: string; value: string }

export interface ExhibitScheduleInput {
  units?: number | null;
  /** stalls the plan draws, bay by bay */
  stallsDrawn?: number | null;
  /** separately counted stalls in an engine garage */
  stallsStructured?: number | null;
  /** a mixed plan whose surface or garage component has no independent count */
  parkingInventoryIncomplete?: boolean;
  /** stalls the engine's summary reports */
  stallsReported?: number | null;
  /**
   * Curb-reachable stalls (mfAccess.stallsServed). When set and below drawn,
   * the Parking row names usable supply separately from the striped total.
   */
  stallsUsable?: number | null;
  stallsFitted?: number | null;
  stallsEligible?: number | null;
  feasibilityNote?: string | null;
  /** stalls the placed program requires */
  stallsRequired?: number | null;
  /** the code basis of the requirement; with it a requirement of 0 prints as one ("0 required by code (…)", NUM-9) */
  stallsRequiredBasis?: string | null;
  /** stalls laid out on each level of a garage the app draws (api/parkingRecord) */
  garageLevelStalls?: ReadonlyArray<GarageLevelStalls> | null;
  /**
   * Townhome guest stalls drawn on the plan. Distinct from multifamily
   * required parking: a target of the engine, not one of its graded tests
   * unless the engine says so.
   */
  guestStalls?: number | null;
  /** Townhome guest-parking target (e.g. Mt View 8). */
  guestTarget?: number | null;
  /** True when the engine's own test list grades guest parking. */
  guestGraded?: boolean | null;
  builtGsf?: number | null;
  capture?: CaptureBasis | null;
  /** parking levels of a garage on the plan, and the residential levels over it */
  garageLevels?: number | null;
  /** parking levels below grade, counted with the ones above so the line reads the level list Building stack shows */
  garageLevelsBelow?: number | null;
  residentialLevels?: number | null;
  /** true when no drive on the plan reaches the street */
  routeUnresolved?: boolean;
  /** true when the massing context for this parcel was not verified */
  contextUnverified?: boolean;
}

const n = (v: number, d = 0) => v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

/** The parking figures of an apartment schedule, from the plan's one parking record (NUM-9). */
export function apartmentParkingInput(m: SiteMetrics | null | undefined): Pick<ExhibitScheduleInput,
  'units' | 'stallsDrawn' | 'stallsStructured' | 'stallsReported' | 'stallsRequired' | 'stallsRequiredBasis' | 'garageLevelStalls'> {
  const required = requiredByCode(m);
  return {
    units: m?.totalUnits ?? null,
    stallsDrawn: m?.stallsDrawn ?? null,
    stallsStructured: m?.stallsStructured ?? null,
    stallsReported: m?.stallsReported ?? m?.stallsProvided ?? null,
    stallsRequired: m?.stallsRequired ?? null,
    stallsRequiredBasis: required != null ? (m?.parkingRequiredBasis ?? null) : null,
    garageLevelStalls: m?.garageLevelStalls?.length ? m.garageLevelStalls : null,
  };
}

/** "92 required", "0 required by code (Urban Zoning Overlay: no minimum (Metro 2022))"; null when there is nothing to say. */
function requiredPart(required: number | null, basis: string | null | undefined): string | null {
  if (required == null || required < 0) return null;
  if (required === 0 && !basis) return null;
  return `${n(required)} required${basis ? ` by code (${basis})` : ''}`;
}

/** Multifamily (or any counted) parking: drawn / reported / usable / required. */
function parkingRow(i: ExhibitScheduleInput): ScheduleRow | null {
  const drawn = i.stallsDrawn ?? null, reported = i.stallsReported ?? null, required = i.stallsRequired ?? null;
  const reachable = i.stallsUsable ?? null;
  const eligible = i.stallsEligible ?? null;
  const structured = i.stallsStructured ?? null;
  if (i.parkingInventoryIncomplete) {
    const parts = [
      drawn == null ? null : `${n(drawn)} surface`,
      structured == null ? null : `${n(structured)} in garage`,
      reported == null ? null : `${n(reported)} reported`,
      required == null || required <= 0 ? null : `${n(required)} required`,
      'total not verified',
    ].filter(Boolean);
    return { label: 'Parking', value: parts.join(' · ') };
  }
  const levels = i.garageLevelStalls?.length ? i.garageLevelStalls : null;
  if (structured != null && (drawn != null || levels)) {
    const surface = drawn ?? 0;
    const total = structured + surface;
    const disagreement = reported != null && reported !== total;
    const parts = levels
      // a garage the app lays out: the stalls on each level, then the surface bays when there are any
      ? [surface ? `${n(total)} total` : null, `${n(structured)} drawn in the garage (${garageLevelsLine(levels)})`, surface ? `${n(surface)} surface` : null]
        .filter((v): v is string => v != null)
      : [`${n(total)} total`, `${n(surface)} surface`, `${n(structured)} in garage`];
    if (disagreement) parts.push(`${n(reported!)} reported`);
    if (reachable != null && !(levels && reachable === total)) parts.push(`${n(reachable)} reachable`);
    const req = requiredPart(required, i.stallsRequiredBasis);
    if (req) parts.push(req);
    if (required != null && required > 0 && total < required) parts.push(`${n(required - total)} short of required`);
    if (i.units && !disagreement && (reachable == null || reachable === total)) parts.push(`${n(total / i.units, 2)} per home`);
    return { label: 'Parking', value: parts.join(' · ') };
  }
  const hasDrawn = i.stallsDrawn != null;
  const hasReported = i.stallsReported != null;
  const hasRequired = required != null && (required > 0 || (required === 0 && !!i.stallsRequiredBasis));
  // nothing named about supply or need → no parking row
  if (!hasDrawn && !hasReported && !hasRequired) return null;

  // Adequacy stands on curb-reachable supply when access excludes some striped bays.
  const accessCuts = reachable != null && drawn != null && reachable < drawn;
  const supplied = drawn ?? reported;
  const parts: string[] = [];

  if (supplied == null) {
    // absent supply carries a reason; the required count still prints
    parts.push('Unknown · supply not measured');
  } else if (accessCuts) {
    parts.push(`${n(drawn!)} drawn`, `${n(reachable!)} reachable`);
    if (hasReported && reported !== drawn) parts.push(`${n(reported!)} reported`);
  } else if (hasDrawn && hasReported && drawn !== reported) {
    parts.push(`${n(drawn!)} drawn`, `${n(reported!)} reported`);
  } else {
    parts.push(`${n(supplied)} ${hasDrawn ? 'drawn' : 'supplied'}`);
  }

  if (!accessCuts && reachable != null) parts.push(`${n(reachable)} reachable`);
  // each screen where it keeps fewer than are drawn: all of them passing is said once, as the drawn count
  if (i.stallsFitted != null && i.stallsFitted !== drawn && (eligible == null || eligible === drawn)) parts.push(`${n(i.stallsFitted)} pass the stall/aisle screen on traced bays`);
  if (eligible != null && eligible !== drawn) parts.push(`${n(eligible)} eligible under the surface screen`);
  if (hasRequired) parts.push(requiredPart(required, i.stallsRequiredBasis)!);

  const disagree = hasDrawn && hasReported && drawn !== reported;
  // a per-home ratio needs one count to stand on: it is left off when the two disagree or supply is unknown
  if (i.units && supplied != null && !disagree && !accessCuts) parts.push(`${n(supplied / i.units, 2)} per home`);

  // a shortfall is said in words, so it reads on a grey print as well as in colour
  if (hasRequired && eligible != null && eligible < required!) parts.push(`${n(required! - eligible)} eligible short of required`);
  else if (hasRequired && supplied != null && !accessCuts && i.stallsFitted == null) {
    if (supplied < required!) parts.push(`${n(required! - supplied)} short of required`);
    else if (disagree && reported != null && reported < required!) parts.push(`reported count ${n(required! - reported)} short of required`);
  }

  return { label: 'Parking', value: parts.join(' · ') };
}

/** Townhome guest parking: target and shortfall in words (Mt View 0 of 8). */
function guestParkingRow(i: ExhibitScheduleInput): ScheduleRow | null {
  if (i.guestStalls == null) return null;
  const graded = i.guestGraded === true;
  const basis = graded ? 'graded by the engine' : 'a target of the engine, not one of its tests';
  if (i.guestTarget == null) return { label: 'Parking', value: `Guest parking ${n(i.guestStalls)} stalls · ${basis}` };
  const gap = i.guestTarget - i.guestStalls;
  const text = gap > 0
    ? `Guest parking ${n(i.guestStalls)} of ${n(i.guestTarget)} stalls · ${n(gap)} short · ${basis}`
    : `Guest parking ${n(i.guestStalls)} of ${n(i.guestTarget)} stalls · ${basis}`;
  return { label: 'Parking', value: text };
}

export function exhibitSchedule(i: ExhibitScheduleInput): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  // multifamily counted parking first; guest-only townhome sheets use the guest row
  const parking = parkingRow(i) ?? guestParkingRow(i);
  if (parking) rows.push(parking);
  if (i.capture && i.builtGsf) {
    rows.push({ label: 'Floor area', value: `${n(i.builtGsf)} of ${n(i.capture.denominatorGsf)} GSF ${i.capture.label} (${n(i.capture.pct, 1)}%)` });
  }
  if (i.garageLevels && i.garageLevels > 0) {
    rows.push({ label: 'Program', value: `${garageLevelsText({ aboveGrade: i.garageLevels, belowGrade: Math.max(0, i.garageLevelsBelow ?? 0) })}${i.residentialLevels ? ` + ${n(i.residentialLevels)} residential` : ''}` });
  }
  if (i.routeUnresolved) {
    rows.push({
      label: 'Street access',
      value: 'Unresolved: no traversable drive from parking to the street',
    });
  }
  if (i.feasibilityNote) rows.push({ label: 'Feasibility', value: i.feasibilityNote });
  if (i.contextUnverified) rows.push({ label: 'Context', value: 'Not verified' });
  return rows;
}

/** Which product owns the decision schedule on the sheet. */
export type ExhibitProductKind = 'seed' | 'home-study' | 'apartment' | 'townhome' | 'detached' | 'conditional' | 'none';

export type ExhibitProduct =
  | { product: 'seed'; revision?: string | null }
  | { product: 'home-study'; revision?: string | null }
  | { product: 'apartment'; input: ExhibitScheduleInput; revision?: string | null }
  | {
      product: 'townhome';
      guestStalls?: number | null;
      guestTarget?: number | null;
      guestGraded?: boolean | null;
      contextUnverified?: boolean;
      revision?: string | null;
    }
  | { product: 'detached'; revision?: string | null; homes?: ScheduleRow[] }
  | { product: 'conditional'; input: ExhibitScheduleInput; revision?: string | null }
  | { product: 'none'; revision?: string | null };

export interface ResolveExhibitProductInput {
  seedViewOn?: boolean;
  homeStudyOn?: boolean;
  apartmentOnSheet?: boolean;
  apartment?: ExhibitScheduleInput | null;
  townhomeOnSheet?: boolean;
  guestStalls?: number | null;
  guestTarget?: number | null;
  guestGraded?: boolean | null;
  /** Detached SF only — must not include thv3 (see isDetachedSfPlanElement). */
  detachedSfOnSheet?: boolean;
  /** the homes on a detached plan, by design (housing/schedule homesScheduleRows) */
  homes?: ScheduleRow[];
  conditional?: ExhibitScheduleInput | null;
  contextUnverified?: boolean;
  revision?: string | null;
}

/**
 * Product order: seed → apartment → home-study → townhome → detached → conditional.
 * - Apartment beats home-study so an MF schedule is not wiped by a leftover study
 *   overlay (home study suppresses SF/TH decision rows only).
 * - Apartment beats detached SF when both families are present.
 * - Townhome must win over detached so Mt View guest parking is not emptied by the
 *   old `seedViewOn || sfPlanOnSheet` short-circuit (thv3 was inside isSfPlanElement).
 */
export function resolveExhibitProduct(i: ResolveExhibitProductInput): ExhibitProduct {
  const revision = i.revision ?? null;
  if (i.seedViewOn) return { product: 'seed', revision };
  if (i.apartmentOnSheet) {
    return { product: 'apartment', input: i.apartment ?? {}, revision };
  }
  // Home study clears decision rows on SF / townhome sheets so a preview does not
  // mix underwriting facts with the study. Apartment already returned above.
  if (i.homeStudyOn) return { product: 'home-study', revision };
  if (i.townhomeOnSheet) {
    return {
      product: 'townhome',
      guestStalls: i.guestStalls ?? null,
      guestTarget: i.guestTarget ?? null,
      guestGraded: i.guestGraded ?? false,
      contextUnverified: i.contextUnverified,
      revision,
    };
  }
  if (i.detachedSfOnSheet) return { product: 'detached', revision, ...(i.homes?.length ? { homes: i.homes } : {}) };
  if (i.conditional) return { product: 'conditional', input: i.conditional, revision };
  return { product: 'none', revision };
}

/** Schedule rows for the selected product. Seed / detached / home-study carry none. */
export function scheduleForProduct(product: ExhibitProduct): ScheduleRow[] {
  switch (product.product) {
    case 'apartment':
    case 'conditional':
      return exhibitSchedule(product.input);
    case 'detached':
      // each design on the plan, with its lots and what kind of geometry it is (PR 221 audit:
      // "reference export should carry per-lot family/version and classify schematic stock")
      return product.homes ?? [];
    case 'townhome':
      return exhibitSchedule({
        guestStalls: product.guestStalls,
        guestTarget: product.guestTarget,
        guestGraded: product.guestGraded,
        contextUnverified: product.contextUnverified,
      });
    default:
      return [];
  }
}

export type GuestBasis = 'engine-target' | 'engine-graded';

export interface LayoutDecisionFacts {
  rows: ScheduleRow[];
  parking: string | null;
  floorArea: string | null;
  guestSupply: number | null;
  guestTarget: number | null;
  guestBasis: GuestBasis | null;
  revision: string | null;
}

/**
 * Workspace / Compare / sheet facts for the product on the sheet. Guest supply,
 * target, and basis travel as data so a generic stall count cannot stand in.
 */
export function layoutDecisionFacts(opts: {
  product: ExhibitProduct;
  builtGsf?: number | null;
  maxGsf?: number | null;
}): LayoutDecisionFacts {
  const rows = scheduleForProduct(opts.product);
  const parking = rows.find(r => r.label === 'Parking')?.value ?? null;
  const floorFromRows = rows.find(r => r.label === 'Floor area')?.value ?? null;
  const built = opts.builtGsf ?? null;
  const max = opts.maxGsf ?? null;
  const floorArea = floorFromRows
    ?? (built != null ? `${n(Math.round(built))} GSF` : null)
    ?? (max != null ? `Unknown · upper bound ${n(Math.round(max))} GSF` : null);

  if (opts.product.product === 'townhome') {
    const graded = opts.product.guestGraded === true;
    const supply = opts.product.guestStalls ?? null;
    const target = opts.product.guestTarget ?? null;
    // Townhome carries no placed floor area: the ceiling is said as a ceiling
    // (Unknown · upper bound), never as the plan's area.
    // Guest basis names how the target was set; supply alone (no target) is not a basis.
    return {
      rows,
      parking,
      floorArea,
      guestSupply: supply,
      guestTarget: target,
      guestBasis: target == null
        ? null
        : graded ? 'engine-graded' : 'engine-target',
      revision: opts.product.revision ?? null,
    };
  }

  return {
    rows,
    parking,
    floorArea,
    guestSupply: null,
    guestTarget: null,
    guestBasis: null,
    revision: opts.product.revision ?? null,
  };
}
