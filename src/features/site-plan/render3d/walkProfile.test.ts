import { expect, it } from 'vitest';
import { pointInPolygon } from '../scene/frame';
import { chooseEntryFace, clearAlongNormal, designEntryWalking, DRIVEWAY_MOUTH_MAX_M, ENTRY_DRIVE_CROSS_MAX_M, ENTRY_WALK_MAX_POPS, type EntrySite } from './entryWalk';
import { distance, fitAnchoredWalk, finishedWalkRings, sectionWalk, type XY } from './walkGrading';

it('keeps the landing and turn level and follows grade between fixed elevation ties', () => {
  const allowance = [0,0,8,16,16,24,32];
  const ground = [0,0,0.4,0.75,0.76,0.4,0];
  const result = fitAnchoredWalk(ground, allowance, 0, 0, .05)!;
  expect(result[0]).toBe(0);
  expect(result[1]).toBe(0);
  expect(result[3]).toBeCloseTo(result[4]!,6);
  expect(result[3]).toBeGreaterThan(.7);
  expect(result.at(-1)).toBe(0);
  for(let i=1;i<result.length;i++)
    expect(Math.abs(result[i]! - result[i-1]!)).toBeLessThanOrEqual((allowance[i]! - allowance[i-1]!) * .05 + 1e-8);
  expect(fitAnchoredWalk(ground, allowance, 0, 2, .05)).toBe(null);
});

it('uses both deck edges for the exact plan polygon and does not fill a loop sidewalk interior', () => {
  const points: XY[] = [[0,0], [10,0], [10,10], [0,10], [0,0]];
  const walk = sectionWalk('loop', 'public', points.map(at => ({ at, z:0 })), 2)!;
  const rings = finishedWalkRings(walk);
  expect(rings).toHaveLength(2);
  expect(rings[0]![0]).toEqual(rings[0]!.at(-1));
  expect(walk.heightAt(5,5)).toBe(null);
  expect(walk.heightAt(0,5)).toBe(0);
});

it('distinguishes a drive cutting off frontage from a walk that needs more run', () => {
  const site: EntrySite = {
    parcel: [[0,0],[30,0],[30,20],[0,20],[0,0]],
    frontage: [[1,0],[29,0]],
    entries: [{ id: 'door', door: { at: [15,14], normal: [0,-1], z: 0 } }],
    buildings: [], hazards: [],
    vehicles: [{ polygon: [[[0,7],[30,7],[30,10],[0,10],[0,7]]] }],
  };
  const flat = () => 0, noCrossing = () => null;
  const cutOff = designEntryWalking(site, new Map([['door',0]]), flat, flat, noCrossing).entries[0]!;
  expect(cutOff.state).toBe('blocked');
  expect(cutOff.reason).toMatch(/No protected corridor/);
  expect(cutOff.walk).toBeUndefined();
  expect(cutOff.landing).toBeDefined();
  const steep = designEntryWalking({ ...site, vehicles: [] }, new Map([['door',8]]), flat, flat, noCrossing).entries[0]!;
  expect(steep.state).toBe('blocked');
  expect(steep.reason).toMatch(/sampled protected corridors are too short.*more ft of sloped run/);
  expect(steep.walk).toBeUndefined();
});

it('finishes the protected-walk search on a large steep site within its time budget', () => {
  // 451 Ponder Pl (12-09): every corridor failed the slope check, so each door searched the full grid and the page froze
  const doors = Array.from({ length: 12 }, (_, k) => ({ id: `door-${k}`, door: { at: [20 + k * 15, 150.5] as XY, normal: [0, -1] as XY, z: 0 } }));
  const site: EntrySite = {
    parcel: [[0,0],[220,0],[220,220],[0,220],[0,0]],
    frontage: [[2,0],[218,0]],
    entries: doors,
    buildings: doors.map(d => ({ polygon: [[[d.door.at[0] - 5, 150.5], [d.door.at[0] + 5, 150.5], [d.door.at[0] + 5, 165], [d.door.at[0] - 5, 165], [d.door.at[0] - 5, 150.5]]] as XY[][] })),
    hazards: [], vehicles: [],
  };
  const flat = () => 0, noCrossing = () => null;
  const t0 = performance.now();
  // the doors sit 30 m above the street walk: no corridor fits the slope, so the search would explore everything
  const plan = designEntryWalking(site, new Map(doors.map(d => [d.id, 30])), flat, flat, noCrossing, 800);
  expect(performance.now() - t0).toBeLessThan(4000);
  expect(plan.entries).toHaveLength(12);
  expect(plan.entries.every(e => e.state === 'blocked')).toBe(true);
  // timeout / budget exhaustion now names a Partial result (GRD-8), never only "Not evaluated"
  expect(plan.entries.every(e => !/Not evaluated/.test(e.reason))).toBe(true);
}, 20000);

it('with a 1 ms budget on an open flat site still returns a connected walk via the timeout fallback (GRD-8)', () => {
  // Door on the south face of the pad; free ground to the street walk.
  const site: EntrySite = {
    parcel: [[0,0],[40,0],[40,30],[0,30],[0,0]],
    frontage: [[1,0],[39,0]],
    entries: [{ id: 'door', door: { at: [20, 22], normal: [0, -1], z: 0 } }],
    buildings: [{ polygon: [[[15,22],[25,22],[25,28],[15,28],[15,22]]] }],
    hazards: [], vehicles: [],
  };
  const flat = () => 0, noCrossing = () => null;
  const entry = designEntryWalking(site, new Map([['door', 0]]), flat, flat, noCrossing, 1).entries[0]!;
  expect(entry.state).toBe('connected');
  expect(entry.walk).toBeDefined();
  expect(entry.reason).toMatch(/Partial|Protected concept walk/);
  expect(entry.reason).not.toMatch(/Not evaluated/);
});

it('timeout fallback stays blocked when every path to frontage is sealed (GRD-8)', () => {
  // Frontage sidewalk can form (y < 3), but a mid-site building seals every span from the door.
  const site: EntrySite = {
    parcel: [[0,0],[40,0],[40,30],[0,30],[0,0]],
    frontage: [[1,0],[39,0]],
    entries: [{ id: 'door', door: { at: [20, 28], normal: [0, -1], z: 0 } }],
    buildings: [
      { polygon: [[[15,28],[25,28],[25,30],[15,30],[15,28]]] },
      { polygon: [[[0,3],[40,3],[40,25],[0,25],[0,3]]] },
    ],
    hazards: [], vehicles: [],
  };
  const flat = () => 0, noCrossing = () => null;
  const entry = designEntryWalking(site, new Map([['door', 0]]), flat, flat, noCrossing, 1).entries[0]!;
  expect(entry.state).toBe('blocked');
  expect(entry.reason).toMatch(/Partial/);
  expect(entry.reason).not.toMatch(/Not evaluated/);
  expect(entry.walk).toBeUndefined();
  expect(entry.landing).toBeDefined();
});

it('a sealed nearest door hitting the pop cap still lets a later door connect (GRD-8 / #618)', () => {
  // Door A is nearer the frontage but trapped behind a full-width parking wall (searched first)
  // with a large free courtyard to explore — a tiny pop cap stops A mid-search. Door B is farther
  // with a clear west corridor. B must still connect; A must take the Partial/step-budget path
  // (not "No protected corridor"). Fails if pop-cap sets site-wide timedOut and skips B.
  expect(ENTRY_WALK_MAX_POPS).toBeGreaterThanOrEqual(2_000);
  const site: EntrySite = {
    parcel: [[0,0],[80,0],[80,60],[0,60],[0,0]],
    frontage: [[1,0],[79,0]],
    entries: [
      { id: 'a', door: { at: [50, 28], normal: [0, -1], z: 0 } },
      { id: 'b', door: { at: [6, 48], normal: [0, -1], z: 0 } },
    ],
    buildings: [
      { polygon: [[[45,28],[55,28],[55,38],[45,38],[45,28]]] },
      { polygon: [[[1,48],[11,48],[11,56],[1,56],[1,48]]] },
    ],
    hazards: [],
    // Continuous parking wall across the strip — only a narrow west gap for B.
    vehicles: [{ polygon: [[[12,1],[78,1],[78,18],[12,18],[12,1]]] }],
  };
  const flat = () => 0;
  const plan = designEntryWalking(site, new Map([['a', 0], ['b', 0]]), flat, flat, () => null, 8_000, 32);
  const a = plan.entries.find(e => e.id === 'a')!;
  const b = plan.entries.find(e => e.id === 'b')!;
  expect(b.state).toBe('connected');
  expect(a.reason).toMatch(/Partial/);
  expect(a.reason).toMatch(/step budget/);
  expect(a.reason).not.toMatch(/No protected corridor/);
});

it('mapped frontage sidewalk continues across a thin driveway mouth at the public baseline (GRD-8)', () => {
  // ~6 m drive cuts the strip — under DRIVEWAY_MOUTH_MAX_M, so the strip carries through.
  const site: EntrySite = {
    parcel: [[0,0],[40,0],[40,24],[0,24],[0,0]],
    frontage: [[1,0],[39,0]],
    entries: [{ id: 'door', door: { at: [20, 16], normal: [0, -1], z: 0 } }],
    buildings: [{ polygon: [[[15,16],[25,16],[25,22],[15,22],[15,16]]] }],
    hazards: [],
    vehicles: [{ polygon: [[[17,0],[23,0],[23,10],[17,10],[17,0]]] }],
  };
  expect(DRIVEWAY_MOUTH_MAX_M).toBeGreaterThanOrEqual(6);
  const flat = () => 0;
  const tied = designEntryWalking(site, new Map([['door', 0]]), flat, flat, () => null);
  expect(tied.frontageGaps).toBe(0);
  expect(tied.entries[0]?.state).toBe('connected');
  expect(tied.walks.some(w => w.kind === 'frontage' && w.stations.length > 10)).toBe(true);
});

it('mapped frontage sidewalk still gaps along a long parking edge without an apron (GRD-8)', () => {
  // ~30 m of parking along the frontage — longer than a driveway mouth — must gap.
  const site: EntrySite = {
    parcel: [[0,0],[50,0],[50,24],[0,24],[0,0]],
    frontage: [[1,0],[49,0]],
    entries: [{ id: 'door', door: { at: [25, 16], normal: [0, -1], z: 0 } }],
    buildings: [{ polygon: [[[20,16],[30,16],[30,22],[20,22],[20,16]]] }],
    hazards: [],
    vehicles: [{ polygon: [[[5,0],[35,0],[35,8],[5,8],[5,0]]] }],
  };
  const flat = () => 0;
  const plan = designEntryWalking(site, new Map([['door', 0]]), flat, flat, () => null);
  expect(plan.frontageGaps).toBeGreaterThan(0);
});

it('door walks may cross a drive aisle but not ride it past ENTRY_DRIVE_CROSS_MAX_M (GRD-8)', () => {
  // Door south of a wide E–W drive; frontage north of the drive. A short cross connects;
  // a route that rides the aisle lengthwise would exceed the cross cap and is rejected.
  expect(ENTRY_DRIVE_CROSS_MAX_M).toBeGreaterThanOrEqual(DRIVEWAY_MOUTH_MAX_M);
  const site: EntrySite = {
    parcel: [[0, 0], [60, 0], [60, 40], [0, 40], [0, 0]],
    frontage: [[1, 39], [59, 39]],
    entries: [{ id: 'door', door: { at: [30, 6], normal: [0, 1], z: 0 } }],
    buildings: [{ polygon: [[[25, 1], [35, 1], [35, 6], [25, 6], [25, 1]]] }],
    hazards: [],
    vehicles: [{ polygon: [[[2, 14], [58, 14], [58, 22], [2, 22], [2, 14]]], kind: 'drive' }],
  };
  const flat = () => 0;
  const plan = designEntryWalking(site, new Map([['door', 0]]), flat, flat, () => 0);
  expect(plan.entries[0]?.state).toBe('connected');
  const walk = plan.entries[0]!.walk!;
  const drive = site.vehicles[0]!;
  const pts = walk.stations.map(s => s.at);
  let run = 0, maxRun = 0, on = false;
  for (let i = 0; i < pts.length; i++) {
    const soft = pointInPolygon(...pts[i]!, drive.polygon);
    if (soft) {
      if (on && i > 0) run += distance(pts[i - 1]!, pts[i]!);
      else run = 0;
      on = true;
      maxRun = Math.max(maxRun, run);
    } else { on = false; run = 0; }
  }
  expect(maxRun).toBeGreaterThan(0);
  expect(maxRun).toBeLessThanOrEqual(ENTRY_DRIVE_CROSS_MAX_M);
});

it('chooseEntryFace prefers a farther face with a clear corridor over a nearer face into parking', () => {
  // open-first sort: face 0 is farther from frontage but has a long clear run; face 1 is
  // nearer but opens into parking within the landing+corridor start.
  const parcel: XY[] = [[0,0],[60,0],[60,40],[0,40],[0,0]];
  const frontage: XY[] = [[1,0],[59,0]];
  const parking = { polygon: [[[10,2],[50,2],[50,28],[10,28],[10,2]]] as XY[][] };
  const walls = [
    { index: 0, at: [5, 20] as XY, normal: [0, -1] as XY, length: 12 },
    { index: 1, at: [30, 30] as XY, normal: [0, -1] as XY, length: 40 },
  ];
  expect(clearAlongNormal(walls[1]!.at, walls[1]!.normal, parcel, [parking])).toBeLessThan(3);
  expect(clearAlongNormal(walls[0]!.at, walls[0]!.normal, parcel, [parking])).toBeGreaterThan(10);
  expect(chooseEntryFace(walls, parcel, frontage, [parking])).toBe(0);
});
