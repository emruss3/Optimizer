/**
 * What limits the home count, and how many homes it costs (owner, 2026-12-10: "When something does limit the count,
 * say what it is and how many homes it costs").
 *
 * Apartments: the engine's unit program says it. `fn_mf_unit_mix` returns a `limits` object (release
 * `mf_parking_binds_only_where_required`, 12-10) that rides in the plan's `metrics.unit_program` and in the pro
 * forma's `unit_program`. This file reads it and words it; it never caps or changes a count.
 *
 * Lots: the by-right generator holds land out before it lays out lots (flood hazard, hillside over 25%, wetland).
 * When the plan draws under half the district's maximum, the line names that land with the summary's own acres.
 */

/** The engine's `limits` object as it is returned (docs/handoff/2026-12-10/engine/eng-parking-cap/proposal.md, section 3). */
export interface MfCountLimitsRaw {
  homes?: number | null;
  /** 'building area' | 'parking' | 'legal unit cap' */
  binding?: string | null;
  homes_on_building_area_alone?: number | null;
  homes_legal_unit_cap?: number | null;
  homes_without_parking_limit?: number | null;
  homes_without_legal_unit_cap?: number | null;
  /** present when the legal cap or parking binds: the homes that limit costs */
  binding_limit_costs_homes?: number | null;
  parking?: {
    limits_homes?: boolean | null;
    code_requires_parking?: boolean | null;
    basis?: string | null;
    code?: { overlay?: string | null; district?: string | null; source?: string | null } | null;
    stalls_drawn?: number | null;
    stalls_basis?: number | null;
    homes_if_parking_limited?: number | null;
    homes_kept_by_not_limiting?: number | null;
  } | null;
}

export interface MfCountLimits {
  homes: number;
  binding: string;
  homesOnBuildingAreaAlone: number | null;
  homesLegalUnitCap: number | null;
  homesWithoutParkingLimit: number | null;
  homesWithoutLegalUnitCap: number | null;
  bindingLimitCostsHomes: number | null;
  parking: {
    limitsHomes: boolean | null;
    codeRequiresParking: boolean | null;
    basis: string | null;
    /** where the code sets no minimum: the overlay, else the district */
    codePlace: string | null;
    /** the code's own words for it ("17.20.040.G: no parking required within the UZO; ...") */
    codeSource: string | null;
    stallsDrawn: number | null;
    stallsBasis: number | null;
    homesIfParkingLimited: number | null;
    homesKeptByNotLimiting: number | null;
  } | null;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const homesWord = (v: number) => `${n0(v)} ${Math.round(v) === 1 ? 'home' : 'homes'}`;

/** The engine's `limits` object, checked field by field. Null when it carries no count or no binding limit. */
export function parseMfCountLimits(raw: unknown): MfCountLimits | null {
  const o = obj(raw);
  if (!o) return null;
  const homes = num(o.homes);
  const binding = str(o.binding);
  if (homes == null || homes <= 0 || !binding) return null;
  const p = obj(o.parking);
  const code = obj(p?.code);
  return {
    homes,
    binding,
    homesOnBuildingAreaAlone: num(o.homes_on_building_area_alone),
    homesLegalUnitCap: num(o.homes_legal_unit_cap),
    homesWithoutParkingLimit: num(o.homes_without_parking_limit),
    homesWithoutLegalUnitCap: num(o.homes_without_legal_unit_cap),
    bindingLimitCostsHomes: num(o.binding_limit_costs_homes),
    parking: p ? {
      limitsHomes: bool(p.limits_homes),
      codeRequiresParking: bool(p.code_requires_parking),
      basis: str(p.basis),
      codePlace: str(code?.overlay) ?? str(code?.district),
      codeSource: str(code?.source),
      stallsDrawn: num(p.stalls_drawn),
      stallsBasis: num(p.stalls_basis),
      homesIfParkingLimited: num(p.homes_if_parking_limited),
      homesKeptByNotLimiting: num(p.homes_kept_by_not_limiting),
    } : null,
  };
}

/**
 * The limits a response carries. A plan response has them at `metrics.unit_program.limits` (the unit program as
 * `fn_mf_apply_unit_mix` stores it; eng-parking-cap/tests.sql G2); the pro forma at `unit_program.limits`. The plan's
 * `unit_program_feedback` summary is read last, in case a later release copies the object there.
 */
export function mfCountLimitsOf(resp: unknown): MfCountLimits | null {
  const r = obj(resp);
  if (!r) return null;
  return parseMfCountLimits(obj(obj(r.metrics)?.unit_program)?.limits)
    ?? parseMfCountLimits(obj(r.unit_program)?.limits)
    ?? parseMfCountLimits(obj(r.unit_program_feedback)?.limits);
}

/**
 * The basis of a requirement of none, as the record states it: "Urban Zoning Overlay: no minimum (Metro Code
 * 17.20.040.G)". Null unless the engine says the code requires no parking here.
 */
export function noParkingRequiredBasis(l: MfCountLimits | null | undefined): string | null {
  const p = l?.parking;
  if (p?.codeRequiresParking !== false) return null;
  const section = p.codeSource?.match(/^\s*([0-9][0-9A-Za-z.]*)\s*:/)?.[1] ?? null;
  return `${p.codePlace ?? 'The zoning code'}: no minimum${section ? ` (Metro Code ${section})` : ''}`;
}

/**
 * What binds, in words a reader knows. Multifamily plans are parked (owner, 2026-12-11: "For multifamily, the reality
 * is that you need parking"): where parking binds, it is parking at the market ratio, never called a preference, and
 * only called required where the code requires it.
 */
function bindingWords(l: MfCountLimits): string {
  if (l.binding === 'legal unit cap') return 'the legal unit cap';
  if (l.binding === 'parking') return l.parking?.codeRequiresParking === true ? 'required parking' : l.parking?.codeRequiresParking === false ? 'parking at the market ratio' : 'parking';
  return l.binding;
}

/** The homes the binding limit costs, as a sentence. Null when building area binds (nothing is lost to a rule) or the engine gave no figure. */
function bindingCost(l: MfCountLimits, garageClause = true): string | null {
  const cost = l.bindingLimitCostsHomes;
  if (cost == null || cost <= 0) return null;
  if (l.binding === 'legal unit cap') return `The legal unit cap costs ${homesWord(cost)}.`;
  if (l.binding === 'parking') {
    if (l.parking?.codeRequiresParking === true) return `Required parking costs ${homesWord(cost)} (counted at the market ratio by home type).`;
    if (l.parking?.codeRequiresParking === false) return `Parking every home at the market ratio costs ${homesWord(cost)}${garageClause ? '; a garage would allow more (see Compare options)' : ''}.`;
    return `Parking costs ${homesWord(cost)} (a market ratio by home type; no parking code entry for this parcel).`;
  }
  return `${l.binding[0]?.toUpperCase() ?? ''}${l.binding.slice(1)} costs ${homesWord(cost)}.`;
}

/** The plan's stalls against the market target it parks toward, as the KPI strip states them (SiteMetrics). */
export interface StallsAgainstTarget {
  drawn: number | null | undefined;
  target: number | null | undefined;
  /** the homes the target was set for, where the engine set it for its first layout (SiteMetrics engineParking.ratioHomes) */
  targetHomes?: number | null | undefined;
}

/**
 * Where the engine set parking aside in sizing the homes (`limits_homes` false: the code requires none) and parking
 * every home at the market ratio would hold the plan to fewer: the homes that would hold and how many fewer. A
 * multifamily plan is parked (owner, 2026-12-11: "For multifamily, the reality is that you need parking"), so this is
 * said, never set aside. 1023 21st Ave N (553602): 310, 39 fewer than 349; 1011 21st Ave N (487850): 79, 48 fewer
 * than 127. Null where the code requires parking (the engine's binding says it) or parking would hold every home.
 */
export function marketParkingShortfall(l: MfCountLimits | null | undefined): { homes: number; fewer: number } | null {
  const p = l?.parking;
  if (!l || !p || p.codeRequiresParking === true || p.limitsHomes !== false) return null;
  const hp = p.homesIfParkingLimited;
  if (hp == null || !(hp >= 0) || hp >= l.homes) return null;
  return { homes: Math.round(hp), fewer: Math.round(l.homes - hp) };
}

/**
 * The plan's parking said against its homes: the stalls short of the market target, and the homes parking every home
 * at the market ratio would hold. Null where the plan meets the target and parking would hold every home.
 * "The plan is short of parking for its 349 homes: it draws 353 stalls against a 389-stall market target (set for the
 * 280 homes the engine first laid out), 36 short, and parking every home at the market ratio would hold it to 310
 * homes, 39 fewer (the engine's count)."
 */
export function parkingShortSentence(l: MfCountLimits | null | undefined, homes: number, stalls?: StallsAgainstTarget | null): string | null {
  const drawn = stalls?.drawn != null && stalls.drawn >= 0 ? Math.round(stalls.drawn) : null;
  const target = stalls?.target != null && stalls.target > 0 ? Math.round(stalls.target) : null;
  const targetHomes = stalls?.targetHomes != null && stalls.targetHomes > 0 && Math.round(stalls.targetHomes) !== Math.round(homes) ? Math.round(stalls.targetHomes) : null;
  const stallPart = drawn != null && target != null && drawn < target
    ? `it draws ${n0(drawn)} stalls against a ${n0(target)}-stall market target${targetHomes != null ? ` (set for the ${homesWord(targetHomes)} the engine first laid out)` : ''}, ${n0(target - drawn)} short`
    : null;
  const s = marketParkingShortfall(l);
  const homesPart = s ? `parking every home at the market ratio would hold it to ${homesWord(s.homes)}, ${n0(s.fewer)} fewer (the engine's count)` : null;
  if (!stallPart && !homesPart) return null;
  return `The plan is short of parking for its ${homesWord(homes)}: ${[stallPart, homesPart].filter(Boolean).join(', and ')}.`;
}

/** A parking edit keeps the program and targets. Only the recounted supply can speak for the edited layout. */
export function editedParkingLimit(homes: number, stalls: StallsAgainstTarget): CountLimitLine {
  const short = parkingShortSentence(null, homes, stalls);
  const text = short ?? (stalls.drawn === 0
    ? `${homesWord(homes)}. No parking remains on this plan. The homes still need parking.`
    : `${homesWord(homes)}. Parking was edited. Check the remaining stalls and their access.`);
  return { text, binding: 'parking edited' };
}

/**
 * The sentences after the count: the binding limit's cost, and where the engine set parking aside in sizing the unit
 * program (`limits_homes` false, where the code requires none), the homes parking every home at the market ratio would
 * hold: a multifamily plan is parked (owner, 2026-12-11), so the code's zero frees no homes. Where the surface lot holds
 * the plan's building area the page says so in its own line (surfaceParkingLimitLine).
 */
function limitSentences(l: MfCountLimits, stalls?: StallsAgainstTarget | null): string[] {
  const cost = bindingCost(l);
  const parking = parkingShortSentence(l, l.homes, stalls);
  return [cost, parking].filter((x): x is string => !!x);
}

/**
 * One line beside the home count: what limits it and what that costs.
 * "349 homes, limited by building area. The plan is short of parking for its 349 homes: …"; "310 homes, limited by
 * required parking. Required parking costs 39 homes…"
 * `shownHomes` is the count the page shows; when it differs from the engine's, the line says whose count it words.
 * `afterBinding` follows the first sentence: where building area binds below the code's floor area, what that costs.
 * `stalls`: the plan's stalls against its market target, as the KPI strip states them.
 */
export function mfCountLimitLine(l: MfCountLimits, shownHomes?: number | null, afterBinding?: string | null, stalls?: StallsAgainstTarget | null): string {
  const differs = shownHomes != null && Math.round(shownHomes) !== Math.round(l.homes);
  // `afterBinding`: what the binding limit is, when it is not a code limit (overviewLimits floorAreaShortfall)
  return [`${differs ? 'The engine counts ' : ''}${homesWord(l.homes)}, limited by ${bindingWords(l)}.`, ...(afterBinding ? [afterBinding] : []), ...limitSentences(l, stalls)].join(' ');
}

/** The same without the count, for a sentence that has just given it: "Limited by building area. The plan is short of parking…". */
export function mfCountLimitNote(l: MfCountLimits): string {
  return [`Limited by ${bindingWords(l)}.`, ...limitSentences(l)].join(' ');
}

/** The binding limit and its cost as a clause: "the legal unit cap, which costs 49 homes"; "building area (parking every home at the market ratio would hold it to 310 homes)". */
export function mfBindingClause(l: MfCountLimits): string {
  const cost = l.bindingLimitCostsHomes;
  const s = marketParkingShortfall(l);
  return `${bindingWords(l)}${cost != null && cost > 0 && l.binding !== 'building area' ? `, which costs ${homesWord(cost)}` : ''}`
    + (s ? ` (parking every home at the market ratio would hold it to ${homesWord(s.homes)})` : '');
}

export interface SurfaceParkingLimitInput {
  homes: number;
  /** the homes maximum the header states, with parking in a garage, and the floor area it stands on */
  garageHomes: number;
  garageGsf: number;
  /** the code's floor-area ratio, where it sets the ceiling */
  far?: number | null;
  /** the stalls the plan draws, and the market target it parks toward (SiteMetrics.parkingMarketTarget) */
  stallsDrawn?: number | null;
  marketTarget?: number | null;
  /** the homes the market target was set for (SiteMetrics engineParking.ratioHomes) */
  targetHomes?: number | null;
  /** the engine's limits on the plan: its own parking cost and the homes parking at the market ratio would hold */
  limits?: MfCountLimits | null;
}

/**
 * The limit line of a multifamily plan held below the code's floor area by its own surface lot (owner, 2026-12-11:
 * "For multifamily, the reality is that you need parking"). The plan is parked; the lot takes the land a larger
 * building would need, so the surface lot is the limit, and a garage is what would allow the code's maximum. Where the
 * lot is also short of parking for the homes drawn, that is said with the engine's count, so the line never claims the
 * lot parks more homes than it does. 1011 21st Ave N (fid 487850, MUG): "127 homes, limited by surface parking: the
 * plan parks its homes on a surface lot, and the lot takes the land a larger building would need. That costs 147 homes
 * against the 274 max. The plan is short of parking for its 127 homes: it draws 95 stalls against a 108-stall market
 * target (set for the 72 homes the engine first laid out), 13 short, and parking every home at the market ratio would
 * hold it to 79 homes, 48 fewer (the engine's count). A garage would allow up to 274 homes (240,240 GSF, FAR 3); see
 * Compare options." The lot is never called a preference, and the code's zero is not said to free the homes.
 */
export function surfaceParkingLimitLine(i: SurfaceParkingLimitInput): string {
  const drawn = i.stallsDrawn != null && i.stallsDrawn > 0 ? Math.round(i.stallsDrawn) : null;
  const target = i.marketTarget != null && i.marketTarget > 0 ? Math.round(i.marketTarget) : null;
  const how = drawn != null && target != null && drawn >= target
    ? `parks every home at the market ratio (${n0(drawn)} stalls drawn, ${n0(target)} the market target)`
    : 'parks its homes on a surface lot';
  const cost = Math.round(i.garageHomes - i.homes);
  const far = i.far != null && i.far > 0 ? `, FAR ${Number(i.far.toFixed(2))}` : '';
  // the engine's own parking cost, where its parking binds (said without a second garage clause: the line ends on one)
  const engineCost = i.limits && i.limits.binding === 'parking' ? bindingCost(i.limits, false) : null;
  const short = parkingShortSentence(i.limits, i.homes, { drawn, target, targetHomes: i.targetHomes });
  return [
    `${homesWord(i.homes)}, limited by surface parking: the plan ${how}, and the lot takes the land a larger building would need.`,
    ...(cost > 0 ? [`That costs ${homesWord(cost)} against the ${n0(i.garageHomes)} max.`] : []),
    ...(engineCost ? [engineCost] : []),
    ...(short ? [short] : []),
    `A garage would allow up to ${homesWord(i.garageHomes)} (${n0(i.garageGsf)} GSF${far}); see Compare options.`,
  ].join(' ');
}

/* ── lots: land held out ───────────────────────────────────────────────── */

/** What the header offers beside the line: the fill scenario (an override), or the way back to by right. */
export type CountLimitAction = 'fill-scenario' | 'by-right';

/** The line under the home count on the project header, and the one action it offers. */
export interface CountLimitLine {
  text: string;
  /** what limits the count: 'building area', 'parking', 'legal unit cap', 'flood', 'hillside', 'wetland', 'held land', 'fill scenario' */
  binding: string;
  action?: CountLimitAction | null;
}

/** One cause the by-right generator holds land out for, with the acres it reports (api/sfV1Plan `sfV1HeldLand`). */
export interface HeldLand {
  kind: 'flood' | 'floodway' | 'hillside' | 'wetland';
  acres: number;
}

export interface HeldLandInput {
  lots: number;
  /** the district's maximum the header prints ("/ 307 max"); null when the zoning sets none */
  max: number | null;
  /** the acreage the header prints beside the address */
  parcelAcres: number | null;
  basis: 'by_right' | 'override';
  /** the fill scenario is the plan on the sheet: the answer itself says so (an override that holds out only the
   *  floodway), not a run that is still out */
  fillScenario: boolean;
  /** the land held out, by cause */
  held: ReadonlyArray<HeldLand>;
  /** an override can be run on this parcel (not on multifamily land, where lots route to the townhome engine) */
  canOverride: boolean;
}

const ac = (v: number) => v.toFixed(1);
const lotsWord = (v: number) => `${n0(v)} ${Math.round(v) === 1 ? 'lot' : 'lots'}`;
const HELD_WORDS: Record<HeldLand['kind'], { is: string; listed: string }> = {
  flood: { is: 'are in the flood hazard area', listed: 'in the flood hazard area' },
  floodway: { is: 'are in the regulatory floodway', listed: 'in the regulatory floodway' },
  hillside: { is: 'are hillside steeper than 25%, held out', listed: 'of hillside steeper than 25%' },
  wetland: { is: 'are wetland and water buffer, held out', listed: 'of wetland and water buffer' },
};

/** The fill scenario, said the same way wherever it is offered: it is an override, never the by-right answer. */
export const FILL_SCENARIO_LABEL = 'Try the fill scenario (an override, not by right)';
export const FILL_SCENARIO_TITLE = 'Fill scenario: hold out only the regulatory floodway and fill the rest of the floodplain to the pad target';
export const BY_RIGHT_LABEL = 'Back to by right';

/**
 * Why a lot plan draws far fewer lots than the district's maximum: the land the generator held out, in acres, and
 * about how many of the maximum's lots sit on it. Shown when the plan draws under half the maximum and land is held
 * out; with the fill scenario on the sheet it says that plan is an override, at any count.
 * "1 lot by right: 69.1 of 70.7 acres are in the flood hazard area. That land accounts for about 300 of the 307 max."
 */
export function heldLandLimit(i: HeldLandInput): CountLimitLine | null {
  if (!(i.lots > 0)) return null;
  const parcel = i.parcelAcres != null && i.parcelAcres > 0 ? i.parcelAcres : null;
  const of = parcel != null ? ` of ${ac(parcel)} acres` : ' acres';
  const held = i.held.filter(h => h.acres >= 0.05);

  if (i.fillScenario) {
    const floodway = held.find(h => h.kind === 'floodway') ?? null;
    const what = floodway ? `${ac(floodway.acres)}${of} are in the regulatory floodway and stay held out; the rest of the flood hazard area is filled` : 'only the regulatory floodway is held out; the rest of the flood hazard area is filled';
    return { text: `${lotsWord(i.lots)} under the fill scenario, an override, not by right: ${what}.`, binding: 'fill scenario', action: i.canOverride ? 'by-right' : null };
  }

  if (i.max == null || !(i.lots < i.max / 2) || !held.length) return null;
  // the holds can overlap and the engine reports each whole: never more than the parcel, never more than the gap
  const heldTotal = held.reduce((a, h) => a + h.acres, 0);
  const share = parcel != null ? Math.min(1, heldTotal / parcel) : null;
  const cost = share != null ? Math.min(Math.round(i.max * share), Math.round(i.max - i.lots)) : null;
  if (cost != null && cost < 1) return null;
  const basisWord = i.basis === 'override' ? 'under an override' : 'by right';
  const one = held.length === 1 ? held[0]! : null;
  const head = one
    ? `${lotsWord(i.lots)} ${basisWord}: ${ac(one.acres)}${of} ${HELD_WORDS[one.kind].is}.`
    : `${lotsWord(i.lots)} ${basisWord}. Held out${parcel != null ? ` of ${ac(parcel)} acres` : ''}: ${held.map(h => `${ac(h.acres)} ac ${HELD_WORDS[h.kind].listed}`).join(', ')}.`;
  const tail = cost != null ? ` ${one ? 'That land accounts for' : 'Together that land accounts for up to'} about ${n0(cost)} of the ${n0(i.max)} max.` : '';
  return {
    text: `${head}${tail}`,
    binding: one ? one.kind : 'held land',
    action: i.canOverride && held.some(h => h.kind === 'flood') ? 'fill-scenario' : null,
  };
}
