import { describe, expect, it } from 'vitest';
import { PARCEL_TIE_REACH_M, PARCEL_TIE_WALK_BAND_M, tieAtParcelLine, type ParcelLineApron } from './parcelLineTie';

// A court over flat ground at 0, its drive leaving across the parcel line at y = 0 (the site is y > 0) and an apron drawn
// 6 m out onto the street, as ui/massingData streetConnection draws it with no centre line on record. The frontage line
// runs along the parcel line, so the sidewalk strip is the first 1.91 m inside it.
const apron: ParcelLineApron = { id: 'illustration:street-connection', mouth: [[0, 0], [7, 0]], lengthM: 6, ring: [[0, 0], [7, 0], [7, -6], [0, -6], [0, 0]] };
const ground = () => 0;
const onSite = (_x: number, y: number) => y >= 0;
const frontage: Array<[number, number]> = [[-50, 0], [50, 0]];

describe('tieAtParcelLine', () => {
  it('holds the drive on the ground across the sidewalk strip, then climbs to the court within the drive limit', () => {
    const court = () => 1.2;
    const tie = tieAtParcelLine(ground, [apron], court, 0.12, onSite, frontage)!;
    expect(tie.walls).toHaveLength(0);
    const t = tie.ties[0]!;
    expect(t.ramped).toBe(true);
    expect(t.holdM).toBeCloseTo(PARCEL_TIE_WALK_BAND_M, 1);
    expect(t.maxGrade).toBe(0.12);
    // the strip is the ground as it is, so the drive meets the apron and the sidewalk with no step
    expect(tie.plane(3.5, 0.01)).toBe(0);
    expect(tie.plane(3.5, t.holdM - 0.05)).toBe(0);
    // the court is met within the reach, and paving away from the mouth is untouched
    expect(tie.plane(3.5, t.onSiteM + 0.5)).toBeCloseTo(1.2, 3);
    expect(tie.plane(40, 30)).toBe(1.2);
    // off the site nothing is regraded
    expect(tie.plane(3.5, -1)).toBe(1.2);
    // no quarter metre steeper than the limit, along the drive and across the ground beside it
    for (const x of [-3, 0, 3.5, 7, 10]) for (let y = 0; y < 20; y += 0.25) {
      expect(Math.abs(tie.plane(x, y + 0.25) - tie.plane(x, y)) / 0.25).toBeLessThanOrEqual(0.1201);
    }
    for (const y of [0.5, 3, 6, 9]) for (let x = -12; x < 19; x += 0.25) {
      expect(Math.abs(tie.plane(x + 0.25, y) - tie.plane(x, y)) / 0.25).toBeLessThanOrEqual(0.1201);
    }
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

  it('draws a wall across the drive on the parcel line where the court is too high to meet within the reach', () => {
    // 4 m up: a 12% climb would need 33 m, past the 18.3 m reach
    const tie = tieAtParcelLine(ground, [apron], () => 4, 0.12, onSite, frontage)!;
    const t = tie.ties[0]!;
    expect(t.ramped).toBe(false);
    expect(t.maxGrade).toBeCloseTo(4 / PARCEL_TIE_REACH_M, 2);
    // the court is left as it is
    expect(tie.plane(3.5, 0.5)).toBe(4);
    // one wall the width of the mouth on the line, 13 ft 1 in high, priced on its face
    expect(tie.walls).toHaveLength(1);
    const w = tie.walls[0]!;
    expect(w.path.every(p => Math.abs(p[1]) < 1e-9)).toBe(true);
    expect(w.length_ft).toBeCloseTo(23, 0);
    expect(w.height_ft).toBeCloseTo(13.1, 1);
    expect(w.face_sf).toBeCloseTo(w.length_ft * w.height_ft, 0);
    expect(w.topM).toBe(4);
    expect(w.bottomM).toBe(0);
  });

  it('leaves out an apron with no width', () => {
    expect(tieAtParcelLine(ground, [{ ...apron, mouth: [[0, 0], [0.5, 0]] }], () => 1, 0.12, onSite, frontage)).toBeNull();
  });
});
