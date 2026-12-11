import { describe, expect, it } from 'vitest';
import { buildingFootprints, nudgeOffFootprints } from './walkDrop';

describe('nudgeOffFootprints (3D-9)', () => {
  const house: Array<[number, number]> = [
    [0, 0], [10, 0], [10, 8], [0, 8], [0, 0],
  ];

  it('leaves a point already on open ground alone', () => {
    expect(nudgeOffFootprints([20, 4], [house])).toEqual([20, 4]);
  });

  it('moves a drop inside a footprint to open ground outside the wall', () => {
    const out = nudgeOffFootprints([5, 4], [house]);
    // outside the 10×8 rectangle (margin keeps the point clear of the wall)
    const inside = out[0]! > -0.1 && out[0]! < 10.1 && out[1]! > -0.1 && out[1]! < 8.1;
    expect(inside).toBe(false);
    // still near the house, not teleported across the site
    expect(Math.hypot(out[0]! - 5, out[1]! - 4)).toBeLessThan(12);
    expect(Math.hypot(out[0]! - 5, out[1]! - 4)).toBeGreaterThan(1);
  });

  it('reads building footprints and skips provisional site surfaces', () => {
    const rings = buildingFootprints([
      { building: true, polygon: [[[0, 0], [10, 0], [10, 8], [0, 8]]] },
      { building: true, siteSurface: true, polygon: [[[20, 0], [30, 0], [30, 8], [20, 8]]] },
      { building: false, polygon: [[[40, 0], [50, 0], [50, 8], [40, 8]]] },
    ]);
    expect(rings).toHaveLength(1);
    expect(rings[0]![0]).toEqual([0, 0]);
  });
});
