import { describe, expect, it } from 'vitest';
import { buriedWallTicks } from './buriedWall';

describe('buried wall symbol', () => {
  it('ticks the ground side of the wall, away from the building, at even spacing', () => {
    // wall along y = 0, building centre above it at y = 10: ticks point down (y < 0)
    const t = buriedWallTicks([[[0, 0], [20, 0]]], [10, 10], 5, 2);
    expect(t.map(([a]) => a[0])).toEqual([2.5, 7.5, 12.5, 17.5]);
    for (const [a, b] of t) { expect(a[1]).toBe(0); expect(b[1]).toBeCloseTo(-2, 9); }
  });
  it('carries the spacing round a corner and draws nothing for bad input', () => {
    const t = buriedWallTicks([[[0, 0], [6, 0], [6, 6]]], [3, 3], 4, 1);
    expect(t).toHaveLength(3);
    expect(t[2]![1]![0]).toBeCloseTo(7, 9); // on the second leg, pointing out (+x)
    expect(buriedWallTicks([[[0, 0], [6, 0]]], [3, 3], 0, 1)).toEqual([]);
  });
});
