import { describe, expect, it } from 'vitest';
import { courtAmenities } from './courtAmenities';

type XY = [number, number];
const court: XY[] = [[0, 0], [40, 0], [40, 30], [0, 30], [0, 0]];
const pool: XY[] = [[14, 11], [26, 11], [26, 19], [14, 19], [14, 11]];
const centre = (ring: number[][]) => [ring.reduce((a, q) => a + q[0]!, 0) / ring.length, ring.reduce((a, q) => a + q[1]!, 0) / ring.length];

describe('an open podium courtyard is programmed (owner, 12-09: "dog park, grill areas, etc.")', () => {
  it('puts a fenced dog run and grill stations on the lawn, inside the court and clear of the pool deck', () => {
    const slabs = courtAmenities('court:g', court, [pool]);
    const labels = slabs.map(s => s.label);
    expect(labels).toContain('Dog run · pet turf');
    expect(labels.filter(l => l === 'Dog run fence')).toHaveLength(4);
    expect(labels.filter(l => l === 'Grill counter').length).toBeGreaterThanOrEqual(1);
    for (const s of slabs) {
      expect(s.id).toBe('court:g');
      for (const q of s.polygon[0]!) {
        expect(q[0]).toBeGreaterThanOrEqual(-1e-6); expect(q[0]).toBeLessThanOrEqual(40 + 1e-6);
        expect(q[1]).toBeGreaterThanOrEqual(-1e-6); expect(q[1]).toBeLessThanOrEqual(30 + 1e-6);
      }
      const [x, y] = centre(s.polygon[0]!);
      expect(x! > 12 && x! < 28 && y! > 9 && y! < 21, `${s.label} on the pool deck`).toBe(false);
    }
  });

  it('keeps off the ground under the podium deck', () => {
    // the deck band covers the west half: a ring whose hole is the east half
    const band: XY[][] = [[[-5, -5], [45, -5], [45, 35], [-5, 35], [-5, -5]], [[20, 0], [40, 0], [40, 30], [20, 30], [20, 0]]];
    const slabs = courtAmenities('court:g', court, [], [band]);
    expect(slabs.length).toBeGreaterThan(0);
    for (const s of slabs) expect(centre(s.polygon[0]!)[0]!).toBeGreaterThan(20);
  });

  it('places nothing in a court too small for either', () => {
    expect(courtAmenities('court:g', [[0, 0], [6, 0], [6, 5], [0, 5], [0, 0]], [])).toEqual([]);
  });
});
