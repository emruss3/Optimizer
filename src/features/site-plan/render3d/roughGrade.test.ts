import { describe, it, expect } from 'vitest';
import { roughGraded, pavedPlanes, GRADE_MAX, type Terrain } from './terrain';

// a site sloping 3% east with 0.5 m hummocks every 8 m, the kind of texture a 1 m survey carries
const bumpy = (x: number, y: number) => 0.03 * x + 0.5 * Math.sin(x / 8 * 2 * Math.PI) * Math.sin(y / 8 * 2 * Math.PI);
const survey: Terrain = { heightAt: bumpy, outside: () => 0, zeroFt: 0, elevationFt: (x, y) => bumpy(x, y) / 0.3048, source: 'test', samples: 0, rangeFt: [0, 0] };

describe('rough grading between the built work (owner, 12-02: "The topography looks very lumpy")', () => {
  const g = roughGraded(survey, 0, 200, 0, 200);
  it('grades the hummocks out inside the window and keeps the general fall of the site', () => {
    let worst = 0;
    for (let x = 60; x <= 140; x += 2) for (let y = 60; y <= 140; y += 2) worst = Math.max(worst, Math.abs(g(x, y) - 0.03 * x));
    expect(worst).toBeLessThan(0.1);   // 0.5 m hummocks reduced to a few centimetres
  });
  it('leaves the survey as it is outside the window, and meets it at the edge', () => {
    expect(g(-10, 50)).toBeCloseTo(bumpy(-10, 50), 9);
    expect(g(0.001, 50)).toBeCloseTo(bumpy(0.001, 50), 2);
  });
});

describe('each connected paved area on one even surface', () => {
  const lot: Array<[number, number]> = [[10, 10], [60, 10], [60, 40], [10, 40]];
  const aisle: Array<[number, number]> = [[60, 20], [90, 20], [90, 28], [60, 28]];   // touches the lot
  const apart: Array<[number, number]> = [[150, 150], [170, 150], [170, 170], [150, 170]];
  const planes = pavedPlanes(bumpy, [lot, aisle, apart]);
  it('joins pieces that touch and keeps a separate piece apart', () => {
    expect(planes).toHaveLength(2);
    expect(planes.map(p => p.rings.length).sort()).toEqual([1, 2]);
  });
  it('is a plane no steeper than the paved limit', () => {
    const p = planes.find(q => q.rings.length === 2)!;
    const z0 = p.z(20, 20), zx = p.z(21, 20), zy = p.z(20, 21);
    expect(Math.hypot(zx - z0, zy - z0)).toBeLessThanOrEqual(GRADE_MAX + 1e-9);
    // planar: the middle of a segment is the mean of its ends
    expect(p.z(40, 25)).toBeCloseTo((p.z(20, 15) + p.z(60, 35)) / 2, 9);
  });
});
