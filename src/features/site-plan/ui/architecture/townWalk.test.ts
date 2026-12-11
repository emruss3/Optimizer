/**
 * GRD-6 / TH-1 / 3D-4 / 3D-5: townhome front walks reach hard pavement (court walk or
 * sidewalk), never cross another home, and garage aprons read as asphalt at the door width.
 */
import { expect, it } from 'vitest';
import { buildArchitecture } from './index';
import { DRIVE_APRON, TOWN_WALK_MAX_M } from './town';
import { buildTownCourtWalks, clearReachOf, rayClear, TOWN_COURT_STANDOFF_M } from './townCourtWalk';
import { wallsOf } from './kit';
import type { SceneHeight } from '../../scene/heights';

const height = { aboveGradeFt: 32, basis: 'estimated', label: 'Estimated height', levelsFt: [10, 20, 30, 32], assumption: null, note: '' } as unknown as SceneHeight;
// a 6 x 12 m row home: the door end faces south (y = 0), the garage end north (y = 12) onto a lane
const rings = [[[0, 0], [6, 0], [6, 12], [0, 12], [0, 0]]];
const lane = Array.from({ length: 13 }, (_, i) => [i * 0.5, 15] as [number, number]);
const sidewalkAt = (y: number) => Array.from({ length: 13 }, (_, i) => [i * 0.5, -y] as [number, number]);

const frontWalk = (pavement: Array<[number, number]>, neighbours: number[][][] = []) =>
  buildArchitecture('t1', 'Townhome 1', rings, 'townhome', height, pavement, 1, 'modern', neighbours)
    .slabs.filter(s => s.approach?.kind === 'walk').map(s => s.approach!);

const apron = (pavement: Array<[number, number]>) => {
  const a = buildArchitecture('t1', 'Townhome 1', rings, 'townhome', height, pavement);
  const slab = a.slabs.find(s => s.approach?.kind === 'apron');
  return slab ? { approach: slab.approach!, surface: slab.surface, color: slab.color } : null;
};

it('runs the front walk from the stoop to a sidewalk 20 m ahead', () => {
  const walks = frontWalk([...lane, ...sidewalkAt(20)]);
  expect(walks).toHaveLength(1);
  expect(walks[0]!.end[1]).toBeLessThan(-19);
});

it('reaches a court walk ahead of a green instead of a floating stub in the lawn', () => {
  const court = buildTownCourtWalks(
    [{ id: 't1', ring: rings[0]! }],
    lane,
  );
  expect(court.walks.length).toBeGreaterThan(0);
  expect(court.targets.length).toBeGreaterThan(0);
  const walks = frontWalk([...lane, ...court.targets]);
  expect(walks).toHaveLength(1);
  // lands on the court walk (~3.95 m out), not a short stub under 5 m that stops in the lawn with no hard target
  expect(walks[0]!.end[1]).toBeLessThan(-(TOWN_COURT_STANDOFF_M - 0.4));
  expect(walks[0]!.end[1]).toBeGreaterThan(-(TOWN_COURT_STANDOFF_M + 1.2));
});

it('lays one court walk along a row of doors that fronts a green and ties it toward the lane', () => {
  const row = [
    { id: 'a', ring: [[0, 0], [6, 0], [6, 12], [0, 12], [0, 0]] },
    { id: 'b', ring: [[6, 0], [12, 0], [12, 12], [6, 12], [6, 0]] },
    { id: 'c', ring: [[12, 0], [18, 0], [18, 12], [12, 12], [12, 0]] },
  ];
  const alley = Array.from({ length: 40 }, (_, i) => [i * 0.5, 15] as [number, number]);
  const court = buildTownCourtWalks(row, alley);
  expect(court.walks).toHaveLength(1);
  const path = court.walks[0]!.path;
  expect(path.length).toBeGreaterThanOrEqual(3);
  // runs along the door fronts (south) near the standoff, not across the mews
  expect(path.every(p => (p[1] ?? 0) < 2)).toBe(true);
});

it('refuses a stoop path that would cross another building', () => {
  const front = wallsOf(rings)[0]!; // south door wall at y = 0, outward -Y
  // pavement beyond a neighbour that sits in the walk's path
  const beyond = [[3, -8] as [number, number]];
  const neighbour = [[1, -4], [5, -4], [5, -1], [1, -1], [1, -4]];
  expect(rayClear([3, 0.35], beyond[0]!, [neighbour])).toBe(false);
  expect(clearReachOf(front, beyond, 1.2, [neighbour])).toBeNull();
  const walks = frontWalk([...lane, ...beyond], [neighbour]);
  expect(walks).toHaveLength(0);
});

it('does not invent a floating stub when nothing hard lies within reach', () => {
  const walks = frontWalk([...lane, ...sidewalkAt(TOWN_WALK_MAX_M + 6)]);
  expect(walks).toHaveLength(0);
});

it('draws the garage apron in asphalt at the door width, not sidewalk concrete', () => {
  const a = apron(lane);
  expect(a).not.toBeNull();
  expect(a!.surface).toBe(DRIVE_APRON.surface);
  expect(a!.color.slice(0, 3)).toEqual(DRIVE_APRON.color.slice(0, 3));
  // door width for a 6 m home is 4.9 m; previously the apron was door + 0.4 m
  expect(a!.approach.width).toBeCloseTo(4.9, 5);
  expect(a!.approach.width).toBeLessThan(5.1);
});
