import { expect, it } from 'vitest';
import { designEntryWalking, type EntrySite } from './entryWalk';
import { fitAnchoredWalk, finishedWalkRings, sectionWalk, type XY } from './walkGrading';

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
  expect(entry.walk).toBeUndefined();
  expect(entry.landing).toBeDefined();
});
