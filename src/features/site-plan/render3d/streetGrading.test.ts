import { describe, expect, it } from 'vitest';
import type { Terrain } from './terrain';
import { gradePublicStreets, streetProfile, STREET_CROWN, STREET_HALF_M, STREET_MAX_GRADE } from './streetGrading';

// a survey that covers x in [-100, 100]: a steady 3% rise with 0.6 m bumps every 20 m, easing to its mean level outside,
// the way makeTerrain answers beyond its grid
const covered = (x: number) => Math.abs(x) <= 100;
const bumpy = (x: number, y: number) => 0.03 * x + 0.6 * Math.sin(x / 3.2) + 0.2 * Math.sin(y / 5);
const survey: Terrain = {
  heightAt: (x, y) => covered(x) ? bumpy(x, y) : 0,
  outside: (x) => Math.max(0, Math.abs(x) - 100),
  zeroFt: 0, elevationFt: (x, y) => (covered(x) ? bumpy(x, y) : 0) / 0.3048, source: 'test', samples: 1, rangeFt: [0, 1],
};
const road = { path: [[-180, 0], [180, 0]] };

describe('public streets on a graded profile (owner, 12-09: "We need all streets and sidewalks to be graded")', () => {
  it('takes the bumps out of the street and keeps the hill', () => {
    const p = streetProfile([[-180, 0], [180, 0]], survey)!;
    const d2 = p.z.slice(2).map((z, i) => Math.abs(z - 2 * p.z[i + 1]! + p.z[i]!));
    expect(Math.max(...d2)).toBeLessThan(0.05);
    const at = (x: number) => p.z[p.stations.findIndex(s => s - 180 >= x)]!;
    expect(at(60) - at(-60)).toBeGreaterThan(2.5); // the 3% rise over 120 m is still there
    for (let i = 1; i < p.z.length; i++) expect(Math.abs(p.z[i]! - p.z[i - 1]!) / (p.stations[i]! - p.stations[i - 1]!)).toBeLessThanOrEqual(STREET_MAX_GRADE + 1e-9);
  });

  it('holds the street level beyond the survey instead of easing it back to the mean (the hump at the edge of coverage)', () => {
    const g = gradePublicStreets(survey, [road]);
    expect(Math.abs(g.heightAt(170, 0) - g.heightAt(130, 0))).toBeLessThan(0.05);
    expect(g.heightAt(150, 0)).toBeGreaterThan(2); // the raw survey would say 0 here
  });

  it('crowns the street and eases the ground to it outside the sidewalk', () => {
    const g = gradePublicStreets(survey, [road]);
    expect(g.heightAt(40, 0) - g.heightAt(40, STREET_HALF_M)).toBeCloseTo(STREET_CROWN * STREET_HALF_M, 3);
    expect(g.heightAt(40, 40)).toBeCloseTo(survey.heightAt(40, 40), 6); // well clear of the street: untouched
  });

  it('leaves the property to the site grading', () => {
    const site: Array<[number, number]> = [[-30, 6], [30, 6], [30, 60], [-30, 60], [-30, 6]];
    const g = gradePublicStreets(survey, [road], site);
    expect(g.heightAt(0, 20)).toBeCloseTo(survey.heightAt(0, 20), 6);
  });
});
