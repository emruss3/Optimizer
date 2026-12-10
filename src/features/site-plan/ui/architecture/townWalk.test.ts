/** 451 Ponder Pl (owner, 12-09): "the steps from the house to the sidewalk don't touch". A townhome's front walk stopped at a
 *  3 m stub in the lawn wherever the sidewalk lay more than 12 m ahead; it now runs to the pavement up to about 100 ft. */
import { expect, it } from 'vitest';
import { buildArchitecture } from './index';
import { TOWN_WALK_MAX_M } from './town';
import type { SceneHeight } from '../../scene/heights';

const height = { aboveGradeFt: 32, basis: 'estimated', label: 'Estimated height', levelsFt: [10, 20, 30, 32], assumption: null, note: '' } as unknown as SceneHeight;
// a 6 x 12 m row home: the door end faces south (y = 0), the garage end north (y = 12) onto a lane
const rings = [[[0, 0], [6, 0], [6, 12], [0, 12], [0, 0]]];
const lane = Array.from({ length: 13 }, (_, i) => [i * 0.5, 15] as [number, number]);
const sidewalkAt = (y: number) => Array.from({ length: 13 }, (_, i) => [i * 0.5, -y] as [number, number]);

const frontWalk = (pavement: Array<[number, number]>) => buildArchitecture('t1', 'Townhome 1', rings, 'townhome', height, pavement)
  .slabs.filter(s => s.approach?.kind === 'walk').map(s => s.approach!);

it('runs the front walk from the stoop to a sidewalk 20 m ahead', () => {
  const walks = frontWalk([...lane, ...sidewalkAt(20)]);
  expect(walks).toHaveLength(1);
  expect(walks[0]!.end[1]).toBeLessThan(-19);
});

it('keeps the stub and front path where no pavement lies within reach ahead', () => {
  const walks = frontWalk([...lane, ...sidewalkAt(TOWN_WALK_MAX_M + 6)]);
  expect(walks).toHaveLength(1);
  expect(walks[0]!.end[1]).toBeGreaterThan(-5);
});
