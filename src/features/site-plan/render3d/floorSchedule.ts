/**
 * Site audit 12-10, MF-2: the engine and the floor plate each count the homes on a floor, and they disagree on every
 * plan (62 against 60 at 1023 21st Ave N, 50 on its ground floor). This is the one comparison of the two: the engine's
 * homes a floor for each building against the homes the plate draws on each residential story (computeFloorplate for
 * the typical floor; the ground floor less the homes its lobby, leasing office, amenity and below-grade wall take).
 *
 * It reports the floors and the home types that fall short. It never lowers the engine's count to the plate's: the
 * owner's rule is to fix the lower number upward, so a shortfall is something to draw or rework, not a new total.
 */
import type { DrawingScene, SceneBuilding } from '../scene/types';
import {
  BELOW_GRADE_ROOM, RESIDENT_ROOMS, leasingBuildingId, makeGroundFloorStudy, makeUnitStudy, scheduledHomes, type StudyPlate,
} from './unitStudy';

/** Engine and plate agree on a floor when they are within this many homes (the engine's figure is a rounded-up average). */
export const FLOOR_SCHEDULE_TOLERANCE_HOMES = 1;

/** The engine's homes a floor for one structure. It counts touching bars as one building and writes the figure on each. */
export interface EngineFloorCount {
  /** Scene ids of the structure's bars. */
  buildingIds: string[];
  /** ceil(homes / residential stories) over the structure (engine fn_mf_building_code, `homes_per_floor`). */
  homesPerFloor: number;
}

export interface FloorScheduleFloor {
  buildingIds: string[];
  /** The bars' sheet tags: "A", or "A + B" for bars the engine counts as one structure. */
  building: string;
  /** The story as the Building stack numbers it (parking levels below count). */
  story: number;
  /** 1 is the first floor with homes. */
  residentialStory: number;
  level: 'ground' | 'typical';
  engine: number;
  /** 'derived': the plan carries no `homes_per_floor`, so it is worked out the engine's way from the building's homes. */
  engineBasis: 'engine' | 'derived';
  /** Home outlines the plate draws on this floor. */
  drawn: number;
  drawnMix: Record<string, number>;
  /** Engine less drawn. Negative where the plate draws more. */
  short: number;
  agrees: boolean;
}

export interface FloorScheduleBuilding {
  buildingIds: string[];
  building: string;
  stories: number;
  /** Homes the plan schedules in the structure. */
  scheduled: number;
  /** Homes the plates draw over all its floors. */
  drawn: number;
  short: number;
  engine: number;
  engineBasis: 'engine' | 'derived';
  /** Homes on a typical floor as drawn. */
  typicalFloor: number;
  /** Homes the ground floor gives up, by the room that takes them ("Resident amenity": 9). */
  groundRooms: Record<string, number>;
}

export interface FloorScheduleType { type: string; scheduled: number; drawn: number; short: number }

export interface FloorScheduleCheck {
  floors: FloorScheduleFloor[];
  buildings: FloorScheduleBuilding[];
  types: FloorScheduleType[];
  scheduled: number;
  drawn: number;
  short: number;
  /** The floors where engine and plate differ by more than the tolerance. */
  floorsPast: FloorScheduleFloor[];
  agrees: boolean;
}

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const add = (into: Record<string, number>, key: string, n: number) => { into[key] = (into[key] ?? 0) + n; };

/**
 * The engine's homes a floor in a stored plan, one entry per structure. Ids follow the plan's own mapping to the sheet
 * (seedFamilyPlanToElements: `mfgen-bldg-<structure_id>`). A plan older than the engine's building program carries no
 * figure and returns none.
 */
export function engineFloorCounts(
  plan: { buildings?: ReadonlyArray<object | null> | null } | null | undefined,
  idPrefix = 'mfgen',
): EngineFloorCount[] {
  const groups = new Map<string, EngineFloorCount>();
  const structures = (plan?.buildings ?? []).filter((b): b is Record<string, unknown> => !!b && !!(b as { geom_2274?: unknown }).geom_2274);
  structures.forEach((b, i) => {
    const homesPerFloor = finite(b.homes_per_floor);
    if (homesPerFloor == null || homesPerFloor <= 0) return;
    const key = typeof b.structure_group === 'string' && b.structure_group ? b.structure_group : `b${i + 1}`;
    const id = `${idPrefix}-bldg-${(b.structure_id as string | number | null | undefined) ?? i + 1}`;
    const group = groups.get(key);
    if (group) group.buildingIds.push(id);
    else groups.set(key, { buildingIds: [id], homesPerFloor });
  });
  return [...groups.values()];
}

interface Bar { building: SceneBuilding; stories: number; homes: number; typical: StudyPlate | null; ground: StudyPlate | null }

/**
 * Compare the engine's homes a floor with what the floor plates draw, floor by floor.
 * @param engine the plan's own counts (engineFloorCounts); a building without one is compared with the figure the
 *   engine's rule gives for its homes and stories, marked 'derived'
 */
export function floorScheduleCheck(scene: DrawingScene, engine: readonly EngineFloorCount[] = []): FloorScheduleCheck | null {
  const apartments = scene.buildings.filter(b => b.use === 'apartments');
  if (!apartments.length) return null;
  const leasingId = leasingBuildingId(apartments), siteHomes = scheduledHomes(apartments);
  const bars = new Map<string, Bar>(apartments.map(building => {
    const stories = Math.max(0, building.floors.value - building.parkingLevels);
    const mixHomes = (building.unitMix ?? []).reduce((t, m) => t + (Number.isFinite(m.count) ? m.count : 0), 0);
    return [building.id, {
      building, stories, homes: building.units?.value ?? mixHomes,
      typical: stories ? makeUnitStudy(building) : null,
      ground: stories ? makeGroundFloorStudy(building, { leasing: building.id === leasingId, siteHomes }) : null,
    }];
  }));

  // one structure per engine count; every other apartment building stands alone
  const counted = new Set<string>();
  const structures: Array<{ bars: Bar[]; engine: number | null }> = [];
  for (const e of engine) {
    const own = e.buildingIds.map(id => bars.get(id)).filter((b): b is Bar => !!b && !counted.has(b.building.id));
    if (!own.length) continue;
    own.forEach(b => counted.add(b.building.id));
    structures.push({ bars: own, engine: e.homesPerFloor });
  }
  for (const bar of bars.values()) if (!counted.has(bar.building.id)) structures.push({ bars: [bar], engine: null });

  const floors: FloorScheduleFloor[] = [];
  const buildings: FloorScheduleBuilding[] = [];
  const scheduledMix: Record<string, number> = {}, drawnMix: Record<string, number> = {};
  for (const s of structures) {
    const stories = Math.max(0, ...s.bars.map(b => b.stories));
    const scheduled = s.bars.reduce((t, b) => t + b.homes, 0);
    if (!stories) continue;
    const perFloor = s.engine ?? Math.ceil(scheduled / stories);
    const engineBasis = s.engine != null ? 'engine' as const : 'derived' as const;
    const buildingIds = s.bars.map(b => b.building.id);
    const tag = s.bars.map(b => b.building.tag || b.building.id).join(' + ');
    for (const b of s.bars) for (const m of b.building.unitMix ?? []) if (Number.isFinite(m.count) && m.count > 0) add(scheduledMix, m.type, m.count);
    let drawn = 0;
    for (let story = 1; story <= stories; story++) {
      const mix: Record<string, number> = {};
      for (const b of s.bars) {
        if (story > b.stories) continue;
        for (const u of (story === 1 && b.ground ? b.ground : b.typical)?.units ?? []) add(mix, u.type, 1);
      }
      const count = Object.values(mix).reduce((t, n) => t + n, 0);
      for (const [type, n] of Object.entries(mix)) add(drawnMix, type, n);
      drawn += count;
      floors.push({
        buildingIds, building: tag, story: s.bars[0]!.building.parkingLevels + story, residentialStory: story,
        level: story === 1 ? 'ground' : 'typical', engine: perFloor, engineBasis, drawn: count, drawnMix: mix,
        short: perFloor - count, agrees: Math.abs(perFloor - count) <= FLOOR_SCHEDULE_TOLERANCE_HOMES,
      });
    }
    const groundRooms: Record<string, number> = {};
    for (const b of s.bars) for (const name of b.ground?.serviceNames ?? []) if (RESIDENT_ROOMS.has(name) || name === BELOW_GRADE_ROOM) add(groundRooms, name, 1);
    buildings.push({
      buildingIds, building: tag, stories, scheduled, drawn, short: scheduled - drawn, engine: perFloor, engineBasis,
      typicalFloor: s.bars.reduce((t, b) => t + (b.typical?.units.length ?? 0), 0), groundRooms,
    });
  }
  if (!buildings.length) return null;
  const types = [...new Set([...Object.keys(scheduledMix), ...Object.keys(drawnMix)])].map(type => {
    const scheduled = scheduledMix[type] ?? 0, drawn = drawnMix[type] ?? 0;
    return { type, scheduled, drawn, short: scheduled - drawn };
  });
  const scheduled = buildings.reduce((t, b) => t + b.scheduled, 0), drawn = buildings.reduce((t, b) => t + b.drawn, 0);
  const floorsPast = floors.filter(f => !f.agrees);
  return { floors, buildings, types, scheduled, drawn, short: scheduled - drawn, floorsPast, agrees: floorsPast.length === 0 };
}

/** The one home count the sheet states. The plates' lower count is never the count. */
export interface HomeCountReading {
  /** Homes the plan holds. Never the plates' lower count. */
  homes: number;
  /** Homes the plates draw. */
  drawn: number;
  /** Homes the plates do not draw. */
  short: number;
  /** True when every floor is within one home of the plan. */
  agrees: boolean;
  /** What a person reads. Names the ground-floor rooms when they take the homes. */
  sentence: string;
}

const ROOM_ORDER = ['Storage / mechanical (below grade)', 'Lobby / leasing office', 'Resident amenity'];

const roomList = (rooms: Record<string, number>): string => {
  const names = Object.keys(rooms).filter(name => (rooms[name] ?? 0) > 0).sort((a, b) => {
    const ia = ROOM_ORDER.indexOf(a), ib = ROOM_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
  const parts = names.map(name => `${(rooms[name] ?? 0).toLocaleString('en-US')} ${name}`);
  if (parts.length <= 1) return parts[0] ?? '';
  const last = parts[parts.length - 1] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${last}`;
};

/**
 * The count the header, Concept fit, Financials and the Excel note share. `planHomes` is the plan's own count.
 * A shortfall stays in the sentence, with the rooms that take the homes, and the count is not lowered to the plates.
 */
export function homeCountReading(check: FloorScheduleCheck, planHomes: number): HomeCountReading {
  const homes = Math.max(Math.round(planHomes), check.scheduled);
  const drawn = check.drawn;
  const short = homes - drawn;
  const n = (v: number) => v.toLocaleString('en-US');
  const groundRooms: Record<string, number> = {};
  for (const b of check.buildings) for (const [name, count] of Object.entries(b.groundRooms)) add(groundRooms, name, count);
  const roomHomes = Object.values(groundRooms).reduce((t, count) => t + count, 0);
  const holds = check.floorsPast.length === 0 && short <= FLOOR_SCHEDULE_TOLERANCE_HOMES;
  if (holds) return { homes, drawn, short: Math.max(0, short), agrees: true, sentence: `${n(homes)} homes` };
  const rooms = roomList(groundRooms);
  const onlyGround = check.floorsPast.every(f => f.level === 'ground');
  const explained = roomHomes > 0 && roomHomes === check.short && homes === check.scheduled && onlyGround;
  const roomBuildings = check.buildings.filter(b => Object.values(b.groundRooms).some(count => count > 0)).length;
  const floors = check.floorsPast.map(f => `${f.building}, floor ${f.story}, draws ${n(f.drawn)} of ${n(f.engine)}`);
  // where the rooms do not account for the shortfall, each building floor by floor, so the whole gap is named and the
  // rooms are stated as what the ground floor holds, not as the cause (1011 21st Ave N, 12-11: "Ground-floor rooms take
  // 5 homes" beside A's floor 1 drawing 6 fewer, A's floors 2 to 6 drawing 10 of 11 each, and B drawing 66 of 63)
  const byBuilding = check.buildings.filter(b => b.drawn !== b.scheduled || check.floors.some(f => f.building === b.building && f.drawn !== f.engine))
    .map(b => {
      const held = roomList(b.groundRooms);
      // a ground floor that holds rooms is named on its own; otherwise like floors run together
      const runs: { from: number; to: number; drawn: number; engine: number; ground: boolean }[] = [];
      for (const f of check.floors.filter(x => x.building === b.building).sort((x, y) => x.story - y.story)) {
        const last = runs[runs.length - 1];
        const ground = f.level === 'ground' && !!held;
        if (last && last.to === f.story - 1 && last.drawn === f.drawn && last.engine === f.engine && !last.ground && !ground) last.to = f.story;
        else runs.push({ from: f.story, to: f.story, drawn: f.drawn, engine: f.engine, ground });
      }
      const parts = runs.map(r => {
        const which = r.from === r.to ? `floor ${r.from} draws` : `floors ${r.from} to ${r.to} draw`;
        const each = r.from === r.to ? '' : ' each';
        const of = r.drawn === r.engine ? `${n(r.drawn)}${each}` : `${n(r.drawn)} of ${n(r.engine)}${each}`;
        return `${which} ${of}${r.ground ? ` (its ground floor holds ${held})` : ''}`;
      });
      // the building's total against the homes the plan puts in it, and the floor figure said once for what it is: the
      // plan's homes over its floors, rounded up, so six floors of it can pass the building's total (live build
      // 32daa61: "B draws 66 of 63" beside "floors 1 to 6 draw 11 each")
      const floorFigure = runs.some(r => r.drawn !== r.engine)
        ? b.engineBasis === 'derived' ? ` (${n(b.engine)} a floor, rounded up)` : ` (${n(b.engine)} a floor by the engine)` : '';
      const total = b.drawn < b.scheduled ? `${n(b.drawn)} of the ${n(b.scheduled)} the plan puts in it`
        : b.drawn > b.scheduled ? `${n(b.drawn)}, ${n(b.drawn - b.scheduled)} more than the ${n(b.scheduled)} the plan puts in it`
          : `${n(b.drawn)}, the ${n(b.scheduled)} the plan puts in it`;
      return `${b.building} draws ${total}${floorFigure}: ${parts.join(', ')}.`;
    });
  const cause = explained
    ? `${roomBuildings > 1 ? 'Ground floors give' : 'The ground floor gives'} ${n(roomHomes)} ${roomHomes === 1 ? 'home' : 'homes'} to ${roomBuildings > 1 ? 'their rooms' : 'its rooms'}: ${rooms}.`
    : [
        byBuilding.length ? byBuilding.join(' ') : floors.length ? `${floors.join('; ')}.` : `The plates draw ${n(drawn)}.`,
        homes !== check.scheduled ? `The buildings schedule ${n(check.scheduled)}.` : '',
      ].filter(Boolean).join(' ');
  return {
    homes, drawn, short, agrees: false,
    sentence: `${n(homes)} homes. The plates draw ${n(drawn)}. ${cause} The count stays at ${n(homes)}.`,
  };
}
