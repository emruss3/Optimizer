// A planting bed laid on the single ground mesh stands clear of the lawn round it: its rim 1/2 in over the ground at its
// points, and the mound cut every 10 in so its edges follow the ground's bends (ground mesh step 8: 3 sq ft of the bed's
// rim flickered against the lawn at 2400 W Heiman St with the rim 3/8 in up, laid every 3.3 ft).
import { describe, expect, it } from 'vitest';
import { BED_RIM_OVER_MESH_M, meshLayPitch, mulchMound } from './siteScene';
import { drape, type Terrain } from './terrain';

const IN = 0.0254;
// a bank that bends 12% along a line 1 ft 2 1/2 in off the lattice's lines: 6% up to it, 6% down from it
const ridgeX = 0.37;
const ground = (x: number) => 0.3 - 0.06 * Math.abs(x - ridgeX);
const terrain = { heightAt: (x: number) => ground(x), outside: () => 0, elevationFt: () => 0, zeroFt: 0, source: 'display only', samples: 0, rangeFt: [0, 0] } as unknown as Terrain;

const island = (rim: number) => mulchMound(ridgeX + 0.11, 0, 2, 7919, rim);
/** the least height of the laid mound over the ground, read through each of its triangles on a fine grid, m */
const clearance = (pitch: number, rim = BED_RIM_OVER_MESH_M): number => {
  // a front island 13 ft across, its middle 4 in past the bend
  const laid = drape(island(rim), terrain, pitch, true);
  const a = laid.getAttribute('position');
  let least = Infinity;
  for (let t = 0; t + 2 < a.count; t += 3) {
    for (let i = 0; i <= 8; i++) for (let j = 0; i + j <= 8; j++) {
      const u = i / 8, v = j / 8, w = 1 - u - v;
      const x = a.getX(t) * w + a.getX(t + 1) * u + a.getX(t + 2) * v, z = a.getZ(t) * w + a.getZ(t + 1) * u + a.getZ(t + 2) * v;
      least = Math.min(least, z - ground(x));
    }
  }
  laid.dispose();
  return least;
};

describe('a planting bed on the single ground mesh', () => {
  it('is cut every 10 in, a part of any other kind no finer than 3.3 ft', () => {
    const mound = mulchMound(0, 0, 0.75, 1, BED_RIM_OVER_MESH_M);
    for (const owner of ['front-island:0', 'foundation-bed:3', 'entry-bed-12-4']) expect(meshLayPitch(owner, mound, 6)).toBe(0.25);
    expect(meshLayPitch('site-trees', mound, 6)).toBe(6);
    // (a bed 20 ft across or more is not one: it is laid as other parts are)
    expect(meshLayPitch('front-island:1', mulchMound(0, 0, 4, 1, BED_RIM_OVER_MESH_M), 6)).toBe(6);
  });
  it('stands at least 1/4 in over the ground everywhere, where the ground bends under it', () => {
    const pitch = meshLayPitch('front-island:0', island(BED_RIM_OVER_MESH_M), 6);
    expect(clearance(pitch)).toBeGreaterThanOrEqual(IN / 4);
    // (either half of the guard alone is not enough: laid every 3.3 ft, or with its rim 3/8 in up, it comes within 1/4 in)
    expect(clearance(1)).toBeLessThan(IN / 4);
    expect(clearance(pitch, 0.0095 - 0.005)).toBeLessThan(IN / 4);
    expect(BED_RIM_OVER_MESH_M + 0.005).toBeCloseTo(IN / 2, 6);
  });
});
