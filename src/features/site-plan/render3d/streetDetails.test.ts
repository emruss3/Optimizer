import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { RenderSlab } from '../ui/renderModel';
import { approachGeometry, cutGround, planCurb, poolBasinCut, streetDetails } from './streetDetails';

describe('street geometry', () => {
  it('meets the building threshold and the pavement on a slope', () => {
    const { anchor, concrete, joints } = approachGeometry('walk', 'A', {
      start: [0, 0], end: [9, 0], width: 1.4, threshold: 0.17, pavement: 0.3, kind: 'walk',
    }, 0.7, x => -x / 6);
    expect(anchor.threshold[2]).toBeCloseTo(0.87);
    expect(anchor.connection[2]).toBeCloseTo(-1.2);
    expect(concrete!.getAttribute('position').count).toBeGreaterThan(90);
    expect(joints).toBeNull(); // step risers are geometry
  });

  it('breaks the raised curb and sidewalk where a driveway crosses it', () => {
    const pieces = streetDetails([[0, 0], [18, 0]], (x, y) => x > 6 && x < 12 && y > 0);
    expect(pieces.map(p => p.part)).toEqual(['curb', 'walk', 'joint']);
    for (const piece of pieces) {
      const p = piece.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) > 0) expect(p.getX(i) > 7 && p.getX(i) < 11).toBe(false);
      }
    }
  });

  it('leaves the seam between connected pieces of pavement open', () => {
    expect(planCurb([[0, 0], [8, 0]], () => true)).toBeNull();
    const curb = planCurb([[0, 0], [8, 0]], (_x, y) => y < 0);
    expect(curb?.getAttribute('position').count).toBeGreaterThan(0);
  });
});

it('cuts turf over a recessed basin but leaves an elevated pool alone', () => {
  const pool: RenderSlab = {
    id: 'pool', building: true, part: 'base', label: 'Pool deck', surface: 'pool-water', color: [64, 164, 184, 255],
    elevation: 0.063, polygon: [[[0, 0, 0], [4, 3, 0], [1, 7, 0], [-3, 4, 0], [0, 0, 0]]],
  };
  const sheet = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
    -10, -10, 0.12, 10, -10, 0.12, 10, 10, 0.12,
    -10, -10, 0.12, 10, 10, 0.12, -10, 10, 0.12,
  ], 3));
  const cut = poolBasinCut(pool)!;
  const coords = cutGround(sheet, [cut]).getAttribute('position');
  let area = 0;
  for (let i = 0; i < coords.count; i += 3) {
    const x = (coords.getX(i) + coords.getX(i + 1) + coords.getX(i + 2)) / 3;
    const y = (coords.getY(i) + coords.getY(i + 1) + coords.getY(i + 2)) / 3;
    expect(cut.edges.every(edge => edge(x, y) > 1e-5)).toBe(false);
    area += Math.abs((coords.getX(i + 1) - coords.getX(i)) * (coords.getY(i + 2) - coords.getY(i))
      - (coords.getY(i + 1) - coords.getY(i)) * (coords.getX(i + 2) - coords.getX(i))) / 2;
  }
  expect(area).toBeCloseTo(375, 4);
  expect(poolBasinCut({ ...pool, polygon: pool.polygon.map(r => r.map(([x, y]) => [x!, y!, 4])) })).toBeNull();
});
