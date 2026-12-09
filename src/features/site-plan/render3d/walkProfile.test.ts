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
