import { describe, expect, it } from 'vitest';
import { foundationBeds } from './frontGarden';

// a 10 x 12 m house facing south (its walk at y = -3), the drive at its south-east corner
const house = [[0, 0], [10, 0], [10, 12], [0, 12]];
describe('foundation beds (owner, 12-07: "the landscaping is awful")', () => {
  it('runs a bed along the front wall, wraps the front corners, and plants an island away from the drive', () => {
    const { beds, shrubs, islands } = foundationBeds([{ ring: house, front: [5, -3], drive: [9, -2] }], () => false);
    // the front wall and both side returns
    expect(beds.length).toBeGreaterThanOrEqual(3);
    expect(shrubs.length).toBeGreaterThan(10);
    // every shrub beside the house stands in front of it or within the 3.2 m return of the front corners
    for (const [, y] of shrubs) expect(y).toBeLessThan(3.6);
    // the island is at the corner away from the drive (west), out in the front yard
    expect(islands).toHaveLength(1);
    expect(islands[0]![0]).toBeLessThan(5);
    expect(islands[0]![1]).toBeLessThan(-2);
  });

  it('stops at paving: a drive across the front leaves no bed there', () => {
    const paved = (x: number, y: number) => x > 6 && y < 0;
    const { shrubs } = foundationBeds([{ ring: house, front: [5, -3], drive: [9, -2] }], paved);
    expect(shrubs.every(([x, y]) => !paved(x, y))).toBe(true);
  });
});
