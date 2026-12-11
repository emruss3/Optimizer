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
  it('reads the ground outside the footprint when asked (the single ground mesh: the pad level is inside the line)', () => {
    // a pad 3 m up inside the square, the ground at 0 outside it: read on the line it could be either
    const ground = (x: number, y: number) => (x > 0 && x < 6 && y > 0 && y < 6 ? 3 : 0);
    expect(gradeContactTriangles(ring, 3, ground, 0.025).filter((_, i) => i % 3 === 2).some(z => z < 0)).toBe(true);
    const cw = [...ring].reverse();
    expect(gradeContactTriangles(cw, 3, ground, 0.025).filter((_, i) => i % 3 === 2).some(z => z < 0)).toBe(true);
  });
});
