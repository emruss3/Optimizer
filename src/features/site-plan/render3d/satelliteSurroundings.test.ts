import { describe, expect, it } from 'vitest';
import { satelliteBounds, satellitePlate } from './satelliteGround';

describe('satellite surroundings plate', () => {
  it('maps local bounds onto a flat UV plate for the texture', () => {
    const bounds = satelliteBounds(100, [
      { polygon: [[[-50, -40, 0], [60, -40, 0], [60, 70, 0], [-50, 70, 0]]], elevation: 0.05 },
    ]);
    const g = satellitePlate(bounds, 0.03);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    expect(pos.count).toBe(6);
    expect(uv.count).toBe(6);
    // southwest corner is uv (0,0); northeast is (1,1)
    const corners = Array.from({ length: pos.count }, (_, i) => ({
      x: pos.getX(i), y: pos.getY(i), u: uv.getX(i), v: uv.getY(i),
    }));
    const sw = corners.find(c => c.x === bounds.west && c.y === bounds.south);
    const ne = corners.find(c => c.x === bounds.east && c.y === bounds.north);
    expect(sw).toMatchObject({ u: 0, v: 0 });
    expect(ne).toMatchObject({ u: 1, v: 1 });
    g.dispose();
  });
});
