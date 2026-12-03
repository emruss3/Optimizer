import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { placePoolCoordinates, poolCoordinates } from './poolSurface';

describe('pool surface optics', () => {
  it('measures the same distance from the lining in a rotated and translated basin', () => {
    const rotate = (x: number, y: number) => [12 + x * .8 - y * .6, -7 + x * .6 + y * .8] as const;
    const ring = [[0, 0], [9, 0], [9, 4.3], [0, 4.3]].map(([x, y]) => [...rotate(x!, y!)]);
    const result = poolCoordinates(ring)!(...rotate(8.1, 2));
    [8.1, 2, 9, 4.3].forEach((n, i) => expect(result[i]).toBeCloseTo(n, 6));
  });

  it('sets finite interior fallback attributes without mutating the basin geometry', () => {
    const g = new BufferGeometry();
    const vertices = new Float32BufferAttribute([0, 0, 2, 4, 5, 2], 3);
    g.setAttribute('position', vertices);
    expect(poolCoordinates([[0, 0], [0, 0], [0, 1], [0, 1]])).toBeNull();
    placePoolCoordinates(g, []);
    expect(g.getAttribute('position')).toBe(vertices);
    expect(Array.from(g.getAttribute('poolLocal').array)).toEqual([5, 5, 10, 10, 5, 5, 10, 10]);
    g.dispose();
  });
});
