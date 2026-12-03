import { describe, expect, it } from 'vitest';
import type { RenderSlab } from '../ui/renderModel';
import { poolAerialShot, poolDeckShot } from './poolDeckShot';

const pool = (z: number): RenderSlab => ({
  id: 'pool', building: true, label: 'Test pool', part: 'base', surface: 'pool-water', elevation: .063,
  color: [64, 164, 184, 255], polygon: [[[0,0,z],[10,0,z],[10,5,z],[0,5,z],[0,0,z]]],
});

describe('pool deck camera', () => {
  it('uses dry paving and preserves the garage host and pad elevations', () => {
    const grade = poolDeckShot(pool(0), () => 0)!;
    const deck = poolDeckShot(pool(7.3152), () => .4)!;
    expect(grade.position[0]).toBeCloseTo(1.8);
    expect(grade.position[1]).toBeCloseTo(-.7);
    expect(grade.target[1]).toBeGreaterThan(0);
    expect(deck.position[2] - grade.position[2]).toBeCloseTo(7.7152);
    expect(deck.target[2] - grade.target[2]).toBeCloseTo(7.7152);
  });

  it('centers the courtyard aerial on the same water and follows its podium level', () => {
    const grade = poolAerialShot(pool(0), () => 0)!;
    const podium = poolAerialShot(pool(4.2672), () => .4)!;
    expect(grade.target).toEqual([5, 2.5, .15]);
    expect(podium.position[2] - grade.position[2]).toBeCloseTo(4.6672);
    expect(podium.target[2] - grade.target[2]).toBeCloseTo(4.6672);
    expect(grade.position[2]).toBeGreaterThan(grade.target[2] + 15);
    expect(poolAerialShot({ ...pool(0), surface: 'pool-deck' }, () => 0)).toBeNull();
  });

  it('does not invent a camera for a failed or degenerate pool', () => {
    expect(poolDeckShot({ ...pool(0), surface: 'pool-deck' }, () => 0)).toBeNull();
    expect(poolDeckShot({ ...pool(0), polygon: [[]] }, () => 0)).toBeNull();
  });
});
