import { describe, expect, it } from 'vitest';
import { engineDoorWall } from './massingData';
import { wallsOf } from './architecture/kit';

describe('the facade door follows the engine door', () => {
  const ring = [[0, 0], [30, 0], [30, 12], [0, 12], [0, 0]];
  it('finds the wall the engine door stands on and how far along it', () => {
    const walls = wallsOf([ring]);
    const hit = engineDoorWall(walls, [21, 12.4])!;
    const w = walls[hit.index]!;
    // the north wall, 30 m long, running one way or the other
    expect(w.len).toBeCloseTo(30);
    expect(Math.abs(w.a[1]! - 12)).toBeLessThan(1e-9);
    expect(Math.abs(hit.along - (w.a[0]! < 15 ? 21 : 9))).toBeLessThan(1e-6);
  });
  it('ignores a door point away from every wall', () => {
    expect(engineDoorWall(wallsOf([ring]), [15, 20])).toBeNull();
  });
});
