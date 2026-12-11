import { describe, expect, it } from 'vitest';
import { PARCEL_TIE_REACH_M, PARCEL_TIE_WALK_BAND_M, tieAtParcelLine, type ParcelLineApron } from './parcelLineTie';

// A court over flat ground at 0, its drive leaving across the parcel line at y = 0 (the site is y > 0) and an apron drawn
// 6 m out onto the street, as ui/massingData streetConnection draws it with no centre line on record. The frontage line
// runs along the parcel line, so the sidewalk strip is the first 1.91 m inside it.
const apron: ParcelLineApron = { id: 'illustration:street-connection', mouth: [[0, 0], [7, 0]], lengthM: 6, ring: [[0, 0], [7, 0], [7, -6], [0, -6], [0, 0]] };
const ground = () => 0;
const onSite = (_x: number, y: number) => y >= 0;
const frontage: Array<[number, number]> = [[-50, 0], [50, 0]];
/** the steepest step between points `d` apart over a box, along x, along y and on both diagonals */
const steepest = (z: (x: number, y: number) => number, x0: number, x1: number, y0: number, y1: number, d = 0.25) => {
  let worst = 0;
  for (let x = x0; x < x1; x += d) for (let y = y0; y < y1; y += d) {
    const here = z(x, y);
    for (const [dx, dy] of [[d, 0], [0, d], [d, d], [d, -d]] as const) worst = Math.max(worst, Math.abs(z(x + dx, y + dy) - here) / Math.hypot(dx, dy));
  }
  return worst;
};

describe('tieAtParcelLine', () => {
  it('holds the drive on the ground across the sidewalk strip, then climbs to the court within the drive limit', () => {
    const court = () => 1.2;
    const tie = tieAtParcelLine(ground, [apron], court, 0.12, onSite, frontage)!;
    const t = tie.ties[0]!;
    expect(t.ramped).toBe(true);
    expect(t.holdM).toBeCloseTo(PARCEL_TIE_WALK_BAND_M, 1);
    expect(t.maxGrade).toBe(0.12);
    expect(t.stepM).toBeCloseTo(1.2, 3);
    // the strip is the ground as it is, so the drive meets the apron and the sidewalk with no step
    expect(tie.plane(3.5, 0.01)).toBe(0);
    expect(tie.plane(3.5, t.holdM - 0.05)).toBe(0);
    // the court is met within the reach, and paving away from the mouth is untouched
    expect(tie.plane(3.5, t.onSiteM + 1)).toBeCloseTo(1.2, 2);
    expect(tie.plane(80, 70)).toBe(1.2);
    // off the site nothing is regraded
    expect(tie.plane(3.5, -1)).toBe(1.2);
    // nowhere steeper than the limit, along the drive and across the ground beside it
    expect(steepest(tie.plane, -14, 21, 0.25, 22)).toBeLessThanOrEqual(0.1205);
  });

  it('holds parking stalls to the court’s own grade, and the aisle beside them with them', () => {
    // a row of stalls 3 m to 20 m in, beside the drive's west side; the drive and its aisles take the drive limit
    const stalls = (x: number, y: number) => x >= -8 && x <= -0.5 && y >= 3 && y <= 20;
    const limitAt = (x: number, y: number) => stalls(x, y) ? 0.04 : 0.12;
    const tie = tieAtParcelLine(ground, [apron], () => 1.2, 0.12, onSite, frontage, { limitAt })!;
    expect(tie.ties[0]!.ramped).toBe(true);
    // the stalls are no steeper than 4% anywhere, the drive no steeper than 12%
    expect(steepest(tie.plane, -7.75, -0.75, 3.25, 19.75)).toBeLessThanOrEqual(0.0405);
    expect(steepest(tie.plane, 1, 6, 0.25, 30)).toBeLessThanOrEqual(0.1205);
    // the near stalls stand below the court (cut), rising to it at their own grade, and meet it farther in
    expect(tie.plane(-4, 4)).toBeLessThan(0.4);
    expect(tie.plane(-4, 45)).toBeCloseTo(1.2, 3);
    // away from the stalls the drive is free to climb at its own limit
    expect(tie.plane(10, 14)).toBeCloseTo(1.2, 2);
  });

  it('falls to a court below the street the same way', () => {
    const tie = tieAtParcelLine(ground, [apron], () => -0.9, 0.12, onSite, frontage)!;
    expect(tie.ties[0]!.ramped).toBe(true);
    expect(tie.plane(3.5, 0.5)).toBe(0);
    expect(tie.plane(3.5, 20)).toBeCloseTo(-0.9, 3);
  });

  it('climbs from the parcel line where the mouth is not on the frontage (no sidewalk strip)', () => {
    const tie = tieAtParcelLine(ground, [apron], () => 1.2, 0.12, onSite, [])!;
    expect(tie.ties[0]!.holdM).toBe(0);
    expect(tie.plane(3.5, 0.5)).toBeGreaterThan(0);
    expect(tie.plane(3.5, 0.5)).toBeLessThan(0.12 * 0.5 + 0.01);
  });

  it('leaves a step no more than a curb’s face as the plan draws it', () => {
    expect(tieAtParcelLine(ground, [apron], () => 0.15, 0.12, onSite, frontage)).toBeNull();
    expect(tieAtParcelLine(ground, [apron], () => -0.15, 0.12, onSite, frontage)).toBeNull();
  });

  it('reports a drive that cannot climb to the court within the reach, and neither regrades it nor walls it across', () => {
    // 4 m up: a 12% climb would need 33 m, past the 18.3 m reach
    const tie = tieAtParcelLine(ground, [apron], () => 4, 0.12, onSite, frontage)!;
    const t = tie.ties[0]!;
    expect(t.ramped).toBe(false);
    expect(t.maxGrade).toBeCloseTo(4 / PARCEL_TIE_REACH_M, 2);
    expect(t.stepM).toBeCloseTo(4, 3);
    // the court is left as it is: a wall across the drive would close the site's only way in
    expect(tie.plane(3.5, 0.5)).toBe(4);
    expect(tie.plane(3.5, 10)).toBe(4);
    expect(tie).not.toHaveProperty('walls');
  });

  it('leaves out an apron with no width', () => {
    expect(tieAtParcelLine(ground, [{ ...apron, mouth: [[0, 0], [0.5, 0]] }], () => 1, 0.12, onSite, frontage)).toBeNull();
  });
});
