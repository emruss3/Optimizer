/**
 * Site audit 12-10, MF-2: the engine and the floor plate count homes per floor separately. These are the plans the audit
 * read (docs/audit/2026-12-10/mf.md, finding 2): engine 62 a floor against 60 drawn, 50 on the ground floor, at 1023 21st
 * Ave N. On current main the plate from MF-1 draws 62 on a typical floor and 51 on the ground floor (2 homes along the
 * buried wall). 21 against 20 and 14 against 13 at 468 Ponder Pl; 32 homes against 28 at 5525 Mt View Rd with no
 * three-bedroom drawn though four are scheduled.
 *
 * Two kinds of test here. The floors hold what each story draws today, so the gap cannot widen unseen; raise a floor when
 * a plate draws more. The "not yet" tests are MF-2's done condition (no floor more than one home apart). They fail today
 * and are marked so: the gap closes when the engine returns the schedule it counted and the plate draws it, never by
 * lowering the engine's count to the plate's. When one starts passing, vitest reports it; drop its `.fails` then.
 */
import { describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import podium from './__fixtures__/21st-ave-n-553602-podium.json';
import mtView from './__fixtures__/mt-view-dec08-court.json';
import ponder from './__fixtures__/ponder-659461-floor-schedule.json';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildDrawingScene } from '../scene/buildScene';
import type { DrawingScene } from '../scene/types';
import type { Element } from '../../../engine/types';
import { ringIn3857 } from '../ui/parcelRing';
import { apartmentFitTakeoff } from './apartmentFitTakeoff';
import { engineFloorCounts, floorScheduleCheck, homeCountReading, FLOOR_SCHEDULE_TOLERANCE_HOMES, type EngineFloorCount } from './floorSchedule';

type StoredPlan = { plan: unknown; parcelGeometry: unknown };
/** The stored engine answer the way the workspace draws it: the plan's elements, then the drawing scene. */
function sceneOfPlan(parcelId: string, stored: StoredPlan): DrawingScene {
  const parcelRing = ringIn3857(stored.parcelGeometry as Polygon | MultiPolygon)!;
  const { elements } = seedFamilyPlanToElements(stored.plan as SeedFamilyResponse, { parcelRing });
  return buildDrawingScene({ parcelId, schemeId: 'floor-schedule', elements })!;
}

/** [building, story, the engine's homes a floor, the fewest homes the plate may draw there] */
type Floor = readonly [building: string, story: number, engine: number, drawn: number];
interface Case { name: string; scene: DrawingScene; engine: EngineFloorCount[]; scheduled: number; drawn: number; floors: readonly Floor[] }

const cases: Case[] = [
  {
    // podium, five floors of homes over one garage level: story 2 is the ground residential floor. 310 homes over five
    // floors is 62 a floor. MF-1's plate draws all 62 on a typical floor. The ground floor gives 11 to its rooms
    // (2 along the buried wall, 1 lobby and leasing office, 8 resident amenity) and draws 51.
    name: '1023 21st Ave N (553602), plan fa40af98',
    scene: sceneOfPlan('553602', podium),
    engine: engineFloorCounts(podium.plan),
    scheduled: 310, drawn: 299,
    floors: [['A', 2, 62, 51], ['A', 3, 62, 62], ['A', 4, 62, 62], ['A', 5, 62, 62], ['A', 6, 62, 62]],
  },
  {
    // two walk-up bars, three stories, 61 + 40 homes. Bar A holds the leasing office (1 home) and the amenity (3 homes)
    name: '468 Ponder Pl (659461), plan 47fbb32c stored 12-09',
    scene: buildDrawingScene({ parcelId: '659461', schemeId: 'floor-schedule', elements: ponder.elements as unknown as Element[] })!,
    engine: Object.entries(ponder.engineHomesPerFloor).map(([id, homesPerFloor]) => ({ buildingIds: [id], homesPerFloor })),
    scheduled: 101, drawn: 95,
    floors: [['A', 1, 21, 16], ['A', 2, 21, 20], ['A', 3, 21, 20], ['B', 1, 14, 13], ['B', 2, 14, 13], ['B', 3, 14, 13]],
  },
  {
    // two walk-up bars, three stories, 25 + 7 homes. The stored plan is older than the engine's building program and
    // carries no homes a floor, so the figure is the engine's own rule on its homes: ceil(25 / 3) and ceil(7 / 3)
    name: '5525 Mt View Rd (660125), plan stored 12-08',
    scene: sceneOfPlan('660125', mtView),
    engine: engineFloorCounts(mtView.plan),
    scheduled: 32, drawn: 28,
    floors: [['A', 1, 9, 6], ['A', 2, 9, 8], ['A', 3, 9, 8], ['B', 1, 3, 2], ['B', 2, 3, 2], ['B', 3, 3, 2]],
  },
];
const check = (c: Case) => floorScheduleCheck(c.scene, c.engine)!;

describe('the engine\'s homes a floor in a stored plan', () => {
  it('is read per structure, with the scene id of each of its bars', () => {
    expect(engineFloorCounts(podium.plan)).toEqual([{ buildingIds: ['mfgen-bldg-1'], homesPerFloor: 62 }]);
    // every count lands on a building of the scene (the ids follow the plan's own mapping to the sheet)
    const ids = new Set(cases[0]!.scene.buildings.map(b => b.id));
    expect(engineFloorCounts(podium.plan).flatMap(e => e.buildingIds).every(id => ids.has(id))).toBe(true);
    // touching bars are one building to the engine, which writes the structure's figure on each of them
    const g = { type: 'Polygon' };
    expect(engineFloorCounts({ buildings: [
      { geom_2274: g, structure_id: 1, structure_group: 's1', homes_per_floor: 30 },
      { geom_2274: g, structure_id: 2, structure_group: 's1', homes_per_floor: 30 },
      { geom_2274: g, homes_per_floor: 12 },
      { structure_id: 9, homes_per_floor: 5 },
      null,
    ] })).toEqual([{ buildingIds: ['mfgen-bldg-1', 'mfgen-bldg-2'], homesPerFloor: 30 }, { buildingIds: ['mfgen-bldg-3'], homesPerFloor: 12 }]);
  });

  it('is absent from a plan older than the building program, and is then worked out the engine\'s way', () => {
    expect(engineFloorCounts(mtView.plan)).toEqual([]);
    expect(engineFloorCounts(null)).toEqual([]);
    const mt = check(cases[2]!);
    expect(mt.buildings.map(b => [b.building, b.scheduled, b.stories, b.engine, b.engineBasis])).toEqual([['A', 25, 3, 9, 'derived'], ['B', 7, 3, 3, 'derived']]);
    expect(check(cases[0]!).buildings.map(b => b.engineBasis)).toEqual(['engine']);
  });
});

describe.each(cases)('homes per floor, engine against floor plate: $name', c => {
  it('counts the homes the fit takeoff counts, floor by floor', () => {
    const takeoff = apartmentFitTakeoff(c.scene, c.scheduled)!;
    expect(check(c).floors.map(f => [f.building, f.story, f.drawn])).toEqual(takeoff.ledger.map(row => [row.building, row.story, row.outlines]));
    expect(check(c).drawn).toBe(takeoff.outlines);
  });

  it('draws no fewer homes on any floor than it does today', () => {
    const result = check(c);
    expect(result.scheduled).toBe(c.scheduled);
    expect(result.floors.map(f => [f.building, f.story, f.engine])).toEqual(c.floors.map(([building, story, engine]) => [building, story, engine]));
    for (const [i, [building, story, , floor]] of c.floors.entries()) {
      expect(result.floors[i]!.drawn, `building ${building} story ${story}`).toBeGreaterThanOrEqual(floor);
    }
    expect(result.drawn).toBeGreaterThanOrEqual(c.drawn);
    expect(result.short).toBeLessThanOrEqual(c.scheduled - c.drawn);
  });

  it('says where the missing homes are: the typical plate, and the rooms on the ground floor', () => {
    const result = check(c);
    for (const b of result.buildings) {
      const rooms = Object.values(b.groundRooms).reduce((t, n) => t + n, 0);
      expect(b.short).toBe(b.scheduled - b.typicalFloor * b.stories + rooms);
    }
    expect(result.types.reduce((t, x) => t + x.scheduled, 0)).toBe(result.scheduled);
    expect(result.types.reduce((t, x) => t + x.drawn, 0)).toBe(result.drawn);
    expect(result.floorsPast).toEqual(result.floors.filter(f => Math.abs(f.engine - f.drawn) > FLOOR_SCHEDULE_TOLERANCE_HOMES));
  });

  it.fails('NOT YET (fails until the engine returns its per-floor schedule and the plate draws it): no floor more than one home apart', () => {
    const result = check(c);
    expect(result.floorsPast.map(f => `building ${f.building} story ${f.story}: engine ${f.engine}, drawn ${f.drawn}`)).toEqual([]);
    expect(result.agrees).toBe(true);
  });
});

describe('what the comparison reports', () => {
  it('states the plan\'s count and names the rooms that take the rest (1023 21st)', () => {
    const reading = homeCountReading(check(cases[0]!), 310);
    expect(reading.homes).toBe(310);
    expect(reading.drawn).toBe(299);
    expect(reading.agrees).toBe(false);
    expect(reading.sentence).toBe('310 homes. The plates draw 299. The ground floor gives 11 homes to its rooms: 2 Storage / mechanical (below grade), 1 Lobby / leasing office and 8 Resident amenity. The count stays at 310.');
    // a higher plan count is kept; the plates' 299 is not the count
    const higher = homeCountReading(check(cases[0]!), 349);
    expect(higher.homes).toBe(349);
    expect(higher.sentence.startsWith('349 homes. The plates draw 299.')).toBe(true);
    expect(higher.sentence).toContain('The buildings schedule 310.');
    expect(higher.sentence.endsWith('The count stays at 349.')).toBe(true);
    expect(homeCountReading(check(cases[1]!), 101).homes).toBe(101);
    expect(homeCountReading(check(cases[2]!), 32).homes).toBe(32);
  });

  it('states just the count when every floor is within one home', () => {
    expect(homeCountReading({
      floors: [], buildings: [], types: [], scheduled: 12, drawn: 12, short: 0, floorsPast: [], agrees: true,
    }, 12)).toEqual({ homes: 12, drawn: 12, short: 0, agrees: true, sentence: '12 homes' });
  });

  it('names the ground-floor rooms that take homes, and how many', () => {
    expect(check(cases[0]!).buildings[0]!.groundRooms).toEqual({ 'Storage / mechanical (below grade)': 2, 'Lobby / leasing office': 1, 'Resident amenity': 8 });
    expect(check(cases[1]!).buildings.map(b => b.groundRooms)).toEqual([{ 'Leasing office': 1, 'Resident amenity': 3 }, {}]);
    expect(check(cases[2]!).buildings.map(b => b.groundRooms)).toEqual([{ 'Leasing office': 1, 'Resident amenity': 1 }, {}]);
  });

  it('names the home type that falls short: four three-bedrooms scheduled at Mt View, none drawn', () => {
    expect(check(cases[2]!).types).toContainEqual({ type: '3br', scheduled: 4, drawn: 0, short: 4 });
  });

  it('adds the bars of one structure together before comparing', () => {
    const c = cases[1]!;
    const one = floorScheduleCheck(c.scene, [{ buildingIds: ['mfgen-bldg-1', 'mfgen-bldg-2'], homesPerFloor: 34 }])!;
    expect(one.buildings).toHaveLength(1);
    expect(one.buildings[0]).toMatchObject({ building: 'A + B', scheduled: 101, drawn: 95, engine: 34, typicalFloor: 33 });
    expect(one.floors.map(f => [f.story, f.level, f.engine, f.drawn, f.short, f.agrees])).toEqual([
      [1, 'ground', 34, 29, 5, false], [2, 'typical', 34, 33, 1, true], [3, 'typical', 34, 33, 1, true]]);
  });

  it('has nothing to compare on a plan with no apartments', () => {
    expect(floorScheduleCheck({ ...cases[0]!.scene, buildings: [] })).toBeNull();
  });
});
