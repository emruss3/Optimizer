import { UNIT_TYPES, type Program } from '../finance/devModel';
import type { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import type { FloorScheduleCheck } from '../render3d/floorSchedule';
import type { FinancialsResult } from './planFinancials';

type Mix = Record<string, number>;
type Fit = NonNullable<ReturnType<typeof apartmentFitTakeoff>>;
type DrawingFloor = Pick<FloorScheduleCheck['floors'][number], 'buildingIds' | 'building' | 'story' | 'drawn' | 'drawnMix'>;
type RoomFloor = Pick<Fit['ledger'][number], 'id' | 'building' | 'story' | 'basis' | 'outlines' | 'fitted' | 'mix'>;
type Building = Pick<FloorScheduleCheck['buildings'][number], 'scheduled'>
  & Partial<Pick<FloorScheduleCheck['buildings'][number], 'building' | 'buildingIds' | 'drawn' | 'stories'>>;
type Evidence = {
  homes: number;
  planMix: Mix | null;
  floors: (Pick<FloorScheduleCheck, 'scheduled' | 'drawn' | 'types'> & {
    buildings: readonly Building[];
    floors?: readonly DrawingFloor[] | undefined;
  }) | null;
  fit: (Pick<Fit, 'units' | 'mix' | 'unavailableBuildings'> & { ledger?: readonly RoomFloor[] | undefined }) | null;
  price: FinancialsResult | null;
};

export interface ApartmentReconciliation {
  status: 'matched' | 'conditional' | 'unsupported';
  note: string | null;
  /** Additional findings for a view already carrying the detailed floor count. */
  details: string | null;
  platesMix: Mix | null;
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
/** Only a complete breakdown establishes a zero for a type absent from the table. */
export const completeApartmentMix = (mix: Mix | null | undefined, units: number | null): mix is Mix =>
  !!mix && Object.keys(mix).length > 0 && Object.entries(mix).every(([key, n]) => key.trim() && count(n))
  && Object.values(mix).reduce((a, b) => a + b, 0) === units;
const differs = (a: Mix, b: Mix) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].some(key => (a[key] ?? 0) !== (b[key] ?? 0));

/** Match the actual story number (including parking), never the display tag, array index or rounded target.
 * A typical plate may repeat. Its building and story must still identify exactly one record on each side. */
function compareFloors(schedule: NonNullable<Evidence['floors']>, fit: NonNullable<Evidence['fit']>, conflicts: string[], missing: string[]) {
  const unavailable = new Set(fit.unavailableBuildings);
  const label = (row: DrawingFloor | RoomFloor) => `building ${row.building}, floor ${row.story}`;
  const drawings = new Map<string, DrawingFloor>();
  const rooms = new Map<string, RoomFloor>();
  const stories = new Map<string, number>();
  const grouped = new Set<string>();
  let incomplete = false;
  for (const floor of schedule.floors ?? []) {
    // An engine structure can join several bars with different heights and parking offsets.
    if (floor.buildingIds.length > 1) {
      floor.buildingIds.forEach(id => grouped.add(id));
      continue;
    }
    if (!floor.buildingIds[0] || !count(floor.story) || !floor.story) {
      incomplete = true;
      continue;
    }
    const building = floor.buildingIds[0];
    const id = `${building}:story:${floor.story}`;
    if (drawings.has(id)) conflicts.push(`The floor schedule repeats ${label(floor)}.`);
    else {
      drawings.set(id, floor);
      stories.set(building, (stories.get(building) ?? 0) + 1);
    }
  }
  if (grouped.size || incomplete) missing.push('separate floor records for each building');
  for (const room of fit.ledger ?? []) {
    if (rooms.has(room.id)) conflicts.push(`The room drawings repeat ${label(room)}.`);
    else rooms.set(room.id, room);
    if (!incomplete && schedule.floors?.length && !drawings.has(room.id)
      && ![...grouped].some(id => room.id === `${id}:story:${room.story}`))
      conflicts.push(`The floor schedule has no entry for ${label(room)}.`);
  }
  for (const b of schedule.buildings) {
    if (!b.building || unavailable.has(b.building)) continue;
    if (schedule.scheduled === schedule.drawn && count(b.drawn) && count(b.scheduled) && b.scheduled && b.scheduled !== b.drawn)
      conflicts.push(`Building ${b.building} draws ${b.drawn} homes against ${b.scheduled} scheduled.`);
    // A floor omitted from both lists has no unmatched ID. Check the independent story count.
    if (!incomplete && drawings.size && b.buildingIds?.length === 1 && !grouped.has(b.buildingIds[0]!) && count(b.stories)) {
      const found = stories.get(b.buildingIds[0]!) ?? 0;
      if (found !== b.stories)
        conflicts.push(`Building ${b.building} has ${found} floor ${found === 1 ? 'record' : 'records'} for ${b.stories} residential ${b.stories === 1 ? 'story' : 'stories'}.`);
    }
  }
  if (!schedule.floors?.length || !fit.ledger?.length) {
    missing.push('building and floor records');
    return;
  }
  // The same building may be absent from both lists, including the building summary.
  // Sum observed outlines and fitted homes only, never the rounded targets.
  if (!unavailable.size && !fit.ledger.some(row => row.basis === 'unavailable')) {
    const drawn = schedule.floors.reduce((n, floor) => n + floor.drawn, 0);
    const fitted = fit.ledger.reduce((n, room) => n + room.fitted, 0);
    if (count(drawn) && count(schedule.drawn) && drawn !== schedule.drawn)
      conflicts.push(`Floor records show ${drawn} outlines against ${schedule.drawn} in the floor total.`);
    if (count(fitted) && count(fit.units) && fitted !== fit.units)
      conflicts.push(`Room records show ${fitted} fits against ${fit.units} in the room total.`);
  }
  for (const [id, floor] of drawings) {
    const room = rooms.get(id);
    const where = label(floor);
    if (!room) {
      if (unavailable.has(floor.building)) missing.push(`room drawings for ${where}`);
      else conflicts.push(`The room drawings omit ${where}.`);
    } else if (room.story !== floor.story) {
      conflicts.push(`The room drawings for ${where} are marked floor ${room.story}.`);
    } else if (room.basis === 'unavailable' || !count(room.outlines) || !count(room.fitted) || !count(floor.drawn)) {
      missing.push(`room drawings for ${where}`);
    } else if (floor.drawn !== room.outlines) {
      conflicts.push(`The schedule shows ${floor.drawn} outlines and the room drawings show ${room.outlines} in ${where}.`);
    } else if (room.fitted !== floor.drawn) {
      if (!unavailable.has(floor.building) || room.fitted > floor.drawn)
        conflicts.push(`The room drawings show ${room.fitted} fits against ${floor.drawn} outlines in ${where}.`);
    } else if (floor.drawn > 0) {
      if (!completeApartmentMix(floor.drawnMix, floor.drawn) || !completeApartmentMix(room.mix, room.fitted))
        missing.push(`bedroom mix for ${where}`);
      else if (differs(floor.drawnMix, room.mix)) conflicts.push(`The bedroom mixes differ in ${where}.`);
    }
  }
}

// Use a summary to recover unlisted types only if every known detail agrees.
// Keep a malformed or contradictory record distinct from one that is simply incomplete.
export function apartmentPriceEvidence(price: FinancialsResult) {
  const units = price.unit_program?.units ?? price.units ?? null;
  const summary = price.unit_program?.unit_mix;
  const reported = completeApartmentMix(summary, units) ? summary : null;
  const rows = price.unit_program?.by_type ?? [];
  const counts: Mix = {};
  const seen = new Set<string>();
  let conflict = false;
  for (const row of rows) {
    const key = row.unit_type;
    if (!key?.trim() || seen.has(key)) conflict = true;
    seen.add(key);
    if (row.units == null) continue;
    if (!count(row.units) || (reported && row.units !== (reported[key] ?? 0))) conflict = true;
    counts[key] = row.units;
  }
  if (count(units) && Object.values(counts).reduce((sum, n) => sum + n, 0) > units) conflict = true;
  const priced = rows.length === Object.keys(counts).length && completeApartmentMix(counts, units) ? counts : null;
  const recovered = !priced && !conflict && reported && (price.units == null || price.units === units)
    && Object.keys(reported).every(key => !reported[key] || UNIT_TYPES.some(t => t === key)) ? reported : null;
  return { priced, reported, conflict, recovered };
}

/**
 * Compare the reported site, building and story evidence. Never sum rounded per-floor targets or
 * infer identities for individual apartments. A pricing study can use a different market mix.
 * Preserve that case and the plan maximum, and disclose the difference.
 */
export function reconcileApartments({ homes, planMix, floors, fit, price }: Evidence): ApartmentReconciliation {
  const conflicts: string[] = [];
  const missing: string[] = [];
  const plan = completeApartmentMix(planMix, homes) ? planMix : null;
  if (!plan) missing.push('plan bedroom mix');

  let platesMix: Mix | null = null;
  let floorCount: string | null = null;
  if (!floors?.buildings.length || !count(floors.scheduled)
    || floors.buildings.some(b => !count(b.scheduled) || !b.scheduled)) missing.push('building schedule');
  else if (floors.scheduled !== homes)
    conflicts.push(`Buildings schedule ${floors.scheduled} homes against ${homes} in the plan.`);

  const partial = !!fit?.unavailableBuildings.length;
  const drawnCount = floors && count(floors.drawn) && floors.drawn && !partial ? floors.drawn : null;
  if (!floors || !drawnCount) {
    missing.push('complete apartment floor drawings');
  } else {
    // Site counts must agree exactly, even when each rounded floor target is within one home.
    if (floors.drawn !== homes) {
      const short = homes - floors.drawn;
      floorCount = `Floor drawings show ${floors.drawn} homes against ${homes} in the plan, ${Math.abs(short)} ${short > 0 ? 'fewer' : 'more'}.`;
    }
    const drawn = Object.fromEntries(floors.types.map(row => [row.type, row.drawn]));
    if (completeApartmentMix(drawn, floors.drawn)) {
      platesMix = drawn;
      if (plan && homes === floors.drawn && differs(plan, drawn))
        conflicts.push('The floor drawings and plan have different bedroom mixes.');
    } else missing.push('floor bedroom mix');
  }

  if (!fit || !count(fit.units)) missing.push('room-fit count');
  else if (partial) missing.push(`remaining room drawings (${fit.units} fits shown so far)`);
  else if (fit.units !== (drawnCount ?? homes))
    conflicts.push(`Room drawings show ${fit.units} homes against ${drawnCount ?? homes} ${drawnCount ? 'on the floors' : 'in the plan'}.`);
  else if (!completeApartmentMix(fit.mix, fit.units)) missing.push('room-fit bedroom mix');
  else if (platesMix && differs(platesMix, fit.mix))
    conflicts.push('The room drawings and floor drawings have different bedroom mixes.');
  if (floors && fit) compareFloors(floors, fit, conflicts, missing);

  const units = price?.unit_program?.units ?? price?.units;
  if (!price || !count(units)) missing.push('priced apartment count');
  else {
    if (units !== homes) conflicts.push(`Pricing uses ${units} homes against ${homes} in the plan.`);
    if (count(price.units) && price.units !== units)
      conflicts.push(`The price lists ${price.units} homes and its unit program lists ${units}.`);
    const { priced, reported, conflict } = apartmentPriceEvidence(price);
    if (!priced || (price.unit_program?.unit_mix && !reported)) missing.push('complete pricing by bedroom type');
    if (conflict && !(priced && reported && differs(priced, reported)))
      conflicts.push('Check repeated or conflicting bedroom counts in the price details.');
    if (priced && Object.keys(priced).some(t => priced[t]! > 0 && !UNIT_TYPES.some(type => type === t)))
      conflicts.push('The detailed model omits a priced apartment type.');
    if (priced && reported && differs(priced, reported))
      conflicts.push('The pricing summary and detailed pricing have different bedroom mixes.');
    const mix = priced ?? reported;
    if (mix && plan && units === homes && differs(plan, mix))
      conflicts.push('Pricing uses a different bedroom mix from the plan.');
    // A missing plan breakdown does not erase a comparison between two complete observations.
    if (!plan && mix && platesMix && units === drawnCount && differs(platesMix, mix))
      conflicts.push('Pricing and the floor drawings have different bedroom mixes.');
  }

  const status = floorCount || conflicts.length ? 'unsupported' : missing.length ? 'conditional' : 'matched';
  const needed = missing.length ? `Still needed for comparison · ${missing.join(', ')}.` : null;
  const details = [...conflicts, needed].filter(Boolean).join(' ') || null;
  const note = [floorCount, details].filter(Boolean).join(' ') || null;
  return { status, note, details, platesMix };
}

/** The selected scenario can change counts after the original pricing response. */
export function apartmentUnitsEdited(baseline: Program, selected: Program): boolean {
  return UNIT_TYPES.some(type => selected.units[type] !== baseline.units[type]);
}
