/**
 * One list of checks for the plan on the sheet, read by every surface that states a verdict: the KPI bar, Code
 * Compliance, the Checks tab, and the headers of the Grading and Utilities views (site audit, 12-10: on 2400 W Heiman
 * St the KPI bar read "1 of 14 checks fail", a block 2,020 ft long against a 1,600 ft limit, while Code Compliance read
 * "No failing check reported", the Checks tab listed one generator note and Grading read "all pass"; on 5525 Mt View
 * Rd a plan with 44 stalls and no drive to the street read "Checks · all pass" on Utilities).
 *
 * The list holds the engine's own tests, failed and passed, and the app's: street access, parking a car can reach,
 * whether a grading plan is drawn, and whether the utilities reach a building. It invents no check and no figure:
 * every row is read from state the planner already holds. The Grading and Utilities views keep their own design
 * checks; what their headers may say of them is decided here (sectionVerdict).
 */
import { ACCESS_READING_CONFLICT, NO_DRIVE_TO_STREET, NO_STREET_ACCESS, PARKING_NOT_REACHABLE } from './accessFinding';

export type CheckStatus = 'fail' | 'pass' | 'none';
export type CheckGroup = 'engine' | 'access' | 'grading' | 'utilities';

export interface PlanCheck {
  id: string;
  group: CheckGroup;
  /** the check by name, in plain words */
  label: string;
  /** 'none': listed with no verdict (a measurement, an assumption, a check that has not run). Never counted as a pass. */
  status: CheckStatus;
  /** what was found, with its number and unit */
  result: string;
  /** what it is held to; empty when the check states no limit */
  standard: string;
  detail?: string;
}

export interface PlanChecks {
  /** every check, the failing ones first */
  checks: PlanCheck[];
  failed: PlanCheck[];
  /** checks with a verdict, pass or fail: what "N of M checks fail" counts */
  graded: number;
  /** the failure that leaves the other checks without meaning: no street access, or parking no car can reach */
  noAccess: PlanCheck | null;
}

/** An engine test as the plan answer carries it: the subdivision engine's `pass`, the townhome engine's `ok`, and
 *  whatever figures the test brings (value, limit, threshold, acres…). */
export interface EngineTest { id: string; pass?: boolean | null; ok?: boolean | null }

export interface PlanChecksInput {
  /** the engine's self-graded tests and its own list of the ones that fail (the engine's list is the list) */
  engine?: { tests: ReadonlyArray<EngineTest>; fails: ReadonlyArray<string> } | null;
  /** the apartment engines' violations: an error is a failed check. A warning is not a check with a verdict: the
   *  Checks tab and Code Compliance list it as a warning, as before. */
  violations?: ReadonlyArray<{ code?: string; message?: string; severity?: string }>;
  /** the street access finding (api/accessFinding); null before the frontage or the engine's access reading is in */
  access?: { state: string; headline: string; why: string; frontageLabel?: string | null } | null;
  /** how far short of the street the drive stops, in feet, when the plan marks the break */
  gapFt?: number | null;
  /** the surface parking bays traced to the street (api/mfAccess); null on a plan with none to trace */
  parking?: { evaluated?: boolean; bays: number; served: number; stallsServed: number | null; stallsStriped: number | null } | null;
  /** the graded surface of this plan revision: `terrain` false while the parcel has no terrain data (not loaded yet,
   *  or unavailable), `measured` null while the grading is still being measured, or, with `ended`, when the
   *  measuring stopped without a result */
  site?: { terrain: boolean; ended?: boolean; measured: { cutCy: number; fillCy: number;
    /** buildings a water and sewer service reaches; null when the plan has no graded surface to lay utilities on */
    served: number | null; buildings: number; assumedPrivate?: number } | null } | null;
  /** each apartment building's vertical circulation as its floor plates draw it (render3d/verticalCirculation), and,
   *  where the engine's code program did not describe the building, why the plates drew the rulebook's instead */
  circulation?: ReadonlyArray<{ building: string; stories: number; stairs: number; elevatorBanks: number;
    needsStair: boolean; needsElevator: boolean; ok: boolean; codeFinding: string | null }> | null;
}

const n = (v: number) => (Number.isInteger(v) ? v : Math.round(v * 100) / 100).toLocaleString();
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

/** The engines' tests by name, with the unit their value and limit are in. `min`: the limit is a floor. */
const ENGINE_TESTS: Record<string, { label: string; unit?: string; min?: boolean }> = {
  'eff.homes_per_acre': { label: 'Homes per acre' },
  'home.green_front_fire_reach': { label: 'Fire access to homes facing a green' },
  'block.length': { label: 'Block length', unit: 'ft' },
  'street.dead_end_max': { label: 'Dead-end street length', unit: 'ft' },
  'street.grade_max': { label: 'Street grade on existing ground', unit: '%' },
  'street.row_on_site': { label: 'Right-of-way on the parcel' },
  'lot.min_area': { label: 'Smallest lot', unit: 'sq ft', min: true },
  'density.max_homes': { label: 'Homes against the density cap', unit: 'homes' },
  'storm.low_point': { label: 'Stormwater pond at the low point' },
  'open.unassigned': { label: 'Open land with no use' },
  'access.landlocked': { label: 'Street access as the engine reads it' },
  'access.second_connection': { label: 'Street connections', min: true },
  'access.exterior_driveways': { label: 'Driveways onto the existing street' },
  'access.private_drive_length': { label: 'Shared private drive length', unit: 'ft' },
  'access.private_drive_max_lots': { label: 'Lots on a shared private drive', unit: 'lots' },
  'access.lane_on_held_land': { label: 'Lane on held land' },
  'cost.street_ft_per_lot': { label: 'New street per lot', unit: 'ft' },
  'yield.vs_arithmetic': { label: 'Lot yield against a 62% estimate' },
  'flood.freeboard': { label: 'Pads above the base flood elevation' },
  'flood.cut_fill_balance': { label: 'Flood fill balanced by cut' },
  'alley.run_max': { label: 'Alley run', unit: 'ft' },
  'hazard.crossing_too_long': { label: 'Crossing of held land', unit: 'ft' },
};

/** `street.row_on_site` reads "Street · row on site" when the table has no name for it. */
const nameOf = (id: string) => {
  const words = id.replace(/\./g, ' · ').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function engineCheck(test: EngineTest, failed: boolean): PlanCheck {
  const t = test as EngineTest & Record<string, unknown>;
  const meta = ENGINE_TESTS[t.id];
  const unit = meta?.unit;
  const withUnit = (v: number) => (unit === '%' ? `${n(v)}%` : unit ? `${n(v)} ${unit}` : n(v));
  const value = num(t.value);
  const result = value != null ? withUnit(value)
    : typeof t.value === 'string' && t.value ? t.value
    : num(t.area_sf) != null ? `${n(num(t.area_sf)!)} sq ft`
    : num(t.acres) != null ? `${n(num(t.acres)!)} ac`
    : num(t.value_sf_outside) != null ? `${n(num(t.value_sf_outside)!)} sq ft outside`
    : num(t.lots) != null && num(t.arithmetic_at_62pct) != null ? `${plural(num(t.lots)!, 'lot')}; the estimate would say ${n(num(t.arithmetic_at_62pct)!)}`
    : num(t.fill_cy) != null ? `${n(num(t.fill_cy)!)} CY of fill`
    : num(t.pad_target_ft) != null ? `pads at ${n(num(t.pad_target_ft)!)} ft`
    // the engine sends the row with no value where the plan has none of the thing (a shared drive on a street plan)
    : 'value' in t && t.value === null ? 'none on this plan'
    : '';
  const limit = num(t.limit) ?? num(t.threshold);
  // the townhome engine says which way its threshold runs; the subdivision engine's limits are ceilings but for a few
  const floor = t.op === '>=' || (t.op == null && meta?.min === true);
  const standard = limit != null ? (limit >= 1e8 ? 'no limit here' : `${floor ? 'minimum' : 'limit'} ${withUnit(limit)}`)
    : num(t.needed) != null ? `needs ${n(num(t.needed)!)}`
    : num(t.needed_sf) != null ? `needs ${n(num(t.needed_sf)!)} sq ft`
    : num(t.limit_sf) != null ? `limit ${n(num(t.limit_sf)!)} sq ft`
    : '';
  const verdict = typeof t.pass === 'boolean' ? t.pass : typeof t.ok === 'boolean' ? t.ok : null;
  // a pass the engine reached by assuming access (2400 W Heiman St: "access assumed through adjoining vacant land") is
  // an assumption, not a pass; a row that reads false and is not in the engine's fails is a figure, not a failed check
  const status: CheckStatus = failed ? 'fail' : verdict === true && t.access_assumed !== true ? 'pass' : 'none';
  const over = status === 'pass' && value != null && limit != null && limit < 1e8 && !floor && value > limit;
  const overFt = num(t.ft_over_limit);
  const detail = over ? `over the limit${overFt != null && overFt > 0 ? ` for ${n(overFt)} ft` : ''}, within the engine's allowance`
    : status === 'none' && verdict === false ? `a figure ${floor ? 'under its minimum' : 'over its limit'}: a flag, not a failed check`
    : typeof t.rule === 'string' ? t.rule : undefined;
  return { id: t.id, group: 'engine', label: meta?.label ?? nameOf(t.id), status, result, standard, ...(detail ? { detail } : {}) };
}

function accessCheck(access: NonNullable<PlanChecksInput['access']>, gapFt: number | null | undefined): PlanCheck {
  const base = { id: 'access.street', group: 'access' as const, label: 'Street access' };
  if (access.headline === NO_STREET_ACCESS) return { ...base, status: 'fail', result: 'none on record', standard: 'a street, right-of-way or mapped lane on the boundary', detail: access.why };
  if (access.headline === NO_DRIVE_TO_STREET) {
    return { ...base, status: 'fail', result: gapFt != null ? `the drive stops ${gapFt < 10 ? gapFt.toFixed(1) : Math.round(gapFt)} ft short of the street` : 'the drive does not reach the street',
      standard: 'a drawn drive to the street', detail: access.why };
  }
  // a drive meets the street edge and bays are stranded behind it: the failure is the parking check's, and the access
  // is not called a pass on the strength of a stub
  if (access.headline === PARKING_NOT_REACHABLE) return { ...base, status: 'none', result: 'a drive meets the street; parking bays are not joined to it', standard: '', detail: access.why };
  // the engine reads none where the parcel map shows frontage the plan's street meets: two readings that disagree are
  // a reading to check, not a failed check (live finding 12-10, NEW-2)
  if (access.headline === ACCESS_READING_CONFLICT) {
    const shown = access.frontageLabel ? `${access.frontageLabel.replace(/^Street frontage · /, '')} of street frontage` : 'street frontage';
    return { ...base, status: 'none', result: `readings disagree: the engine reads none; the parcel map shows ${shown} and the plan's street meets it`, standard: '', detail: access.why };
  }
  if (access.state === 'verified') return { ...base, status: 'pass', result: access.frontageLabel ? access.frontageLabel.replace(/^Street frontage · /, '').concat(' of street frontage') : 'a street on the boundary', standard: '', detail: access.why };
  // a private lane, or a street edge that is an estimate: to verify, neither a pass nor a failure
  const open = access.headline.replace(/^Street access /, '');
  return { ...base, status: 'none', result: open.charAt(0).toLowerCase() + open.slice(1), standard: '', detail: access.why };
}

function parkingCheck(p: NonNullable<PlanChecksInput['parking']>): PlanCheck | null {
  if (p.bays <= 0) return null;
  const base = { id: 'parking.reachable', group: 'access' as const, label: 'Parking a car can reach', standard: 'every stall on a drive to the street' };
  if (p.evaluated === false) return { ...base, status: 'none', result: `${plural(p.bays, 'parking bay')} drawn; no street edge to trace them to` };
  const counted = p.stallsServed != null && p.stallsStriped != null;
  const result = counted ? `${n(p.stallsServed!)} of ${plural(p.stallsStriped!, 'stall')} reached from the street` : `${n(p.served)} of ${plural(p.bays, 'parking bay')} reached from the street`;
  return { ...base, status: p.served >= p.bays ? 'pass' : 'fail', result };
}

function siteChecks(site: NonNullable<PlanChecksInput['site']>): PlanCheck[] {
  const grading = { id: 'grading.plan', group: 'grading' as const, label: 'Grading plan', standard: 'concept grading on the terrain model, not a civil plan' };
  const utilities = { id: 'utilities.served', group: 'utilities' as const, label: 'Utilities reach the buildings', standard: 'a water and sewer service to each building' };
  if (!site.terrain) return [
    { ...grading, status: 'none', result: 'not drawn: no terrain data on hand for this parcel' },
    { ...utilities, status: 'none', result: 'not laid out: no terrain data on hand for this parcel' },
  ];
  const m = site.measured;
  // a measuring that stopped without a result does not read "being measured" for good
  if (!m) return site.ended
    ? [{ ...grading, status: 'none', result: 'could not be measured' }, { ...utilities, status: 'none', result: 'could not be laid out' }]
    : [{ ...grading, status: 'none', result: 'being measured' }, { ...utilities, status: 'none', result: 'being laid out' }];
  return [
    m.cutCy > 0 || m.fillCy > 0
      ? { ...grading, status: 'pass', result: `drawn: ${n(Math.round(m.cutCy))} CY of cut, ${n(Math.round(m.fillCy))} CY of fill` }
      : { ...grading, status: 'none', result: 'nothing is graded on this plan' },
    m.served == null ? { ...utilities, status: 'none', result: 'not laid out: the plan has no graded surface' }
      : m.buildings <= 0 ? { ...utilities, status: 'none', result: 'no building on the plan' }
      : m.served < m.buildings ? { ...utilities, status: 'fail', result: `${m.served} of ${plural(m.buildings, 'building')} served` }
      : m.assumedPrivate ? { ...utilities, status: 'none', result: `Modeled private mains for ${plural(m.assumedPrivate, 'building')}. Confirm the public tap.` }
      : { ...utilities, status: 'pass', result: `${plural(m.served, 'building')} served` },
  ];
}

/** Each apartment building: an exit stair to every floor above the first, an elevator at the rulebook's height (owner,
 *  12-11: "You have to have vertical circulation"); and the engine's code program where it did not describe the building. */
function circulationChecks(list: NonNullable<PlanChecksInput['circulation']>): PlanCheck[] {
  return list.flatMap(c => {
    const drawn = [c.stairs ? plural(c.stairs, 'exit stair') : 'no stair', c.elevatorBanks ? plural(c.elevatorBanks, 'elevator bank') : 'no elevator'].join(' and ');
    const row: PlanCheck = {
      id: `building.circulation.${c.building}`, group: 'engine', label: `Stairs and elevator, building ${c.building}`,
      status: c.ok ? 'pass' : 'fail', result: `${c.stories} ${c.stories === 1 ? 'story' : 'stories'}: the floor plates draw ${drawn}`,
      standard: [c.needsStair ? 'an exit stair to every floor above the first' : null, c.needsElevator ? 'an elevator at this height' : null].filter(Boolean).join('; ') || 'one story: the exits are doors at grade',
    };
    return c.codeFinding ? [row, { id: `building.code_program.${c.building}`, group: 'engine' as const, label: `Engine code program, building ${c.building}`,
      status: 'none' as const, result: c.codeFinding, standard: 'the engine counts the stories the plan draws' }] : [row];
  });
}

export function planChecks(input: PlanChecksInput): PlanChecks {
  const rows: PlanCheck[] = [];
  if (input.engine) {
    const fails = new Set(input.engine.fails);
    for (const t of input.engine.tests) rows.push(engineCheck(t, fails.has(t.id)));
    // a fail the engine lists without a test row is still a failing check
    for (const id of input.engine.fails) if (!input.engine.tests.some(t => t.id === id)) rows.push(engineCheck({ id }, true));
  }
  (input.violations ?? []).filter(v => v.severity === 'error').forEach((v, i) => rows.push({
    // the engines' codes are words run together (farExceeded, geometry-overlap): said as words
    id: v.code ?? `violation-${i}`, group: 'engine', label: v.code ? nameOf(v.code.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ').toLowerCase()) : 'Plan check',
    status: 'fail', result: v.message ?? '', standard: '',
  }));
  const street = input.access ? accessCheck(input.access, input.gapFt) : null;
  const parking = input.parking ? parkingCheck(input.parking) : null;
  if (street) rows.push(street);
  if (parking) rows.push(parking);
  if (input.site) rows.push(...siteChecks(input.site));
  if (input.circulation) rows.push(...circulationChecks(input.circulation));

  const noAccess = street?.status === 'fail' ? street
    : parking?.status === 'fail' && input.parking!.served === 0 ? parking
    : null;
  const failed = rows.filter(c => c.status === 'fail').sort((a, b) => Number(b === noAccess) - Number(a === noAccess));
  return {
    checks: [...failed, ...rows.filter(c => c.status !== 'fail')],
    failed,
    graded: rows.filter(c => c.status !== 'none').length,
    noAccess,
  };
}

/** A check in one line, by name with its numbers: "Block length: 2,020 ft (limit 1,600 ft)". */
export function checkLine(c: PlanCheck): string {
  const body = [c.result, c.status === 'fail' && c.standard ? `(${c.standard})` : ''].filter(Boolean).join(' ');
  return body ? `${c.label}: ${body}` : c.label;
}

/** The failing checks in a sentence, the first `show` by name with their numbers. */
export function failingLine(list: PlanChecks, show = 2): string {
  const more = list.failed.length - show;
  return list.failed.slice(0, show).map(checkLine).join('; ') + (more > 0 ? `; and ${more} more` : '');
}

/** The count the KPI bar and the Checks tab lead with: "2 of 16 checks fail", "All 16 checks pass". */
export function checksCount(list: PlanChecks): string {
  if (list.failed.length) return list.graded === 1 ? 'The 1 check fails' : `${list.failed.length} of ${list.graded} checks fail`;
  return list.graded === 1 ? 'The 1 check passes' : list.graded ? `All ${list.graded} checks pass` : 'No check has a verdict yet';
}

/**
 * What the money surfaces say of a plan that fails its access check (site audit 12-10, LIVE-1: 5525 Mt View Rd priced a
 * layout with 44 stalls and no drive to the street at $9.50M, and nothing on Financials said so). The plan is still
 * priced and no home is dropped: the figures are flagged, by the failing check's own name and numbers, until the plan
 * has a way to the street. Null when the plan has access, or its access is only unverified.
 * `line` is the banner's sentence; `short` goes on the pro forma's plan line and into the workbook.
 */
export function accessFlag(list: PlanChecks | null | undefined): { check: PlanCheck; line: string; short: string } | null {
  const check = list?.noAccess ?? null;
  if (!check) return null;
  return {
    check,
    line: `${checkLine(check)}. The costs and returns price the plan as drawn; they hold only once the plan has a way to the street.`,
    short: `Fails its access check (${check.result})`,
  };
}

/**
 * What the header over a view's own design checks may say (the Grading view's, the Utilities view's). "All pass" is
 * said only of the checks that belong to the view, and only when the plan has street access: a design check on a site
 * no street reaches is not a pass. `plan`: the plan's failing checks, to list under the header so none is hidden.
 */
export function sectionVerdict(own: ReadonlyArray<{ pass: boolean; notEvaluated?: boolean }>, group: 'grading' | 'utilities', list: PlanChecks | null | undefined): { text: string; plan: PlanCheck[] } {
  const graded = own.filter(c => !c.notEvaluated);
  const review = graded.filter(c => !c.pass).length;
  const noAccess = list?.noAccess ?? null;
  // the plan's check of the same subject (no building served by the utilities) stands against the header too
  const subject = list?.failed.find(c => c.group === group) ?? null;
  const parts = [
    review ? `${review} to review` : null,
    subject ? subject.result : null,
    noAccess ? (noAccess.id === 'access.street' ? `no street access: ${noAccess.result}` : `no parking a car can reach: ${noAccess.result}`) : null,
  ].filter(Boolean);
  // A skipped utility check is still visible in the table. Count it in the heading too.
  const text = parts.length ? parts.join(' · ')
    : group === 'utilities' && graded.length > 0 && graded.length < own.length
      ? `${graded.length} passed · ${own.length - graded.length} not evaluated`
    : graded.length === 1 ? `the 1 ${group} check passes`
    : graded.length ? `all ${graded.length} ${group} checks pass`
    : 'not evaluated';
  return { text, plan: list?.failed ?? [] };
}
