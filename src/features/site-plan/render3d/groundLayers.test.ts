import { describe, expect, it } from 'vitest';
import { GROUND, WALK_OVER_LAWN_M } from './groundLayers';
import { streetDetails } from './streetDetails';

describe('ground layer stack (sidewalk over grass)', () => {
  it('keeps every lawn sheet below street and plan walks', () => {
    const lawns = [GROUND.neighbourLawn, GROUND.parcelLawn, GROUND.lotLawn, GROUND.greenspace, GROUND.roadVergeInner, GROUND.roadVergeOuter];
    for (const z of lawns) {
      expect(z).toBeLessThan(GROUND.streetWalkNear);
      expect(z).toBeLessThan(GROUND.walkRibbon);
      expect(z).toBeLessThan(GROUND.pavement);
    }
    expect(WALK_OVER_LAWN_M).toBeGreaterThanOrEqual(0.05);
    expect(GROUND.streetWalkFar).toBeGreaterThan(GROUND.streetWalkNear);
    expect(GROUND.pavement).toBeGreaterThan(GROUND.walkRibbon);
  });

  it('builds street sidewalks above the lot lawn after draping offsets', () => {
    const pieces = streetDetails([[0, 0], [20, 0]], () => false);
    const walk = pieces.find(p => p.part === 'walk');
    expect(walk).toBeTruthy();
    const pos = walk!.geometry.getAttribute('position');
    const zs = Array.from({ length: pos.count }, (_, i) => pos.getZ(i)).filter(z => z > 0.1);
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(GROUND.streetWalkNear - 1e-6);
    expect(Math.min(...zs)).toBeGreaterThan(GROUND.lotLawn + 0.04);
  });
});
