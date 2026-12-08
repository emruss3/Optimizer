import { describe, it, expect } from 'vitest';
import { roughGraded, pavedPlanes, GRADE_MAX, LIMIT_BLEND_M, gradingLimitWeight, type Terrain } from './terrain';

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

// owner, 12-08: the cut/fill map showed grading across the neighbours' land and the held-out hillside
describe('rough grading stays on the property and off held-out land', () => {
  const site: Array<[number, number]> = [[20, 20], [180, 20], [180, 180], [20, 180]];
  const hillside: Array<[number, number]> = [[120, 120], [160, 120], [160, 160], [120, 160]];
  const g = roughGraded(survey, 0, 200, 0, 200, undefined, { site, keepOut: [hillside] });
  it('leaves the survey untouched off the property and on the held-out hillside', () => {
    for (const [x, y] of [[10, 100], [100, 190], [5, 5], [140, 140], [125, 155]] as const) expect(g(x, y)).toBe(bumpy(x, y));
  });
  it('still grades the hummocks out well inside the property', () => {
    let worst = 0;
    for (let x = 60; x <= 100; x += 2) for (let y = 60; y <= 100; y += 2) worst = Math.max(worst, Math.abs(g(x, y) - 0.03 * x));
    expect(worst).toBeLessThan(0.1);
  });
  it('fades in over 20 ft inside each line, so nothing steps there', () => {
    expect(gradingLimitWeight({ site }, 20 + LIMIT_BLEND_M / 2, 100)).toBeCloseTo(0.5, 2);
    expect(gradingLimitWeight({ site }, 100, 100)).toBe(1);
    expect(gradingLimitWeight({ site, keepOut: [hillside] }, 120 - LIMIT_BLEND_M / 4, 140)).toBeCloseTo(0.25, 2);
  });
});

// owner, 12-08: "If you can use it on other areas of the site, we should try that"
describe('balancing the cut and fill on the open ground', () => {
  it('raises or lowers the open ground by the balance it is given, and leaves the rest of the rough grading as it was', () => {
    const plain = roughGraded(survey, 0, 200, 0, 200);
    const lowered = roughGraded(survey, 0, 200, 0, 200, undefined, undefined, (x: number) => (x > 100 ? -0.5 : 0));
    expect(lowered(150, 100) - plain(150, 100)).toBeCloseTo(-0.5, 6);
    expect(lowered(50, 100)).toBeCloseTo(plain(50, 100), 9);
    // outside the graded window the survey stands, balance or not
    expect(lowered(-10, 50)).toBe(bumpy(-10, 50));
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
