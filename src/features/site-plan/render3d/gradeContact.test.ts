import { describe, expect, it } from 'vitest';
import { gradeContactTriangles } from './gradeContact';

describe('proposed hillside material contact', () => {
  const ring = [[0,0],[6,0],[6,6],[0,6],[0,0]];
  it('extends to the model surface without changing the pad or footprint', () => {
    const triangles = gradeContactTriangles(ring, 3, x => x / 3);
    const heights = triangles.filter((_, i) => i % 3 === 2);
    expect(Math.min(...heights)).toBeCloseTo(-0.02);
    expect(Math.max(...heights)).toBe(3);
    expect(triangles.length).toBeGreaterThan(4 * 18);
    for (let i = 0; i < triangles.length; i += 3) {
      const x = triangles[i], y = triangles[i+1];
      expect(x === 0 || x === 6 || y === 0 || y === 6).toBe(true);
    }
  });
  it('does not invent a foundation in a cut or where the surface is missing', () => {
    expect(gradeContactTriangles(ring, 3, () => 4)).toEqual([]);
    expect(gradeContactTriangles(ring, 3, () => NaN)).toEqual([]);
  });
});
