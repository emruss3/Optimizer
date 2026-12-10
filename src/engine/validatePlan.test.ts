import { describe, it, expect } from 'vitest';
import { validatePlanElements, rejectionChip, OVERLAP_TOLERANCE_M2 } from './validatePlan';
import type { Element } from './types';

const rect = (id: string, type: string, x: number, y: number, w: number, h: number): Element => ({
  id,
  type: type as Element['type'],
  name: id,
  geometry: {
    type: 'Polygon',
    coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]],
  },
  properties: {},
  metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
} as unknown as Element);

describe('validatePlanElements (zero-overlap invariant)', () => {
  it('passes a clean plan with edge-adjacent elements', () => {
    const v = validatePlanElements([
      rect('b1', 'building', 0, 0, 30, 15),
      rect('p1', 'parking', 0, 15, 30, 18), // shares an edge — adjacency, not overlap
      rect('a1', 'parking-aisle', 0, 33, 30, 7),
      rect('g1', 'greenspace', 40, 0, 20, 40),
    ]);
    expect(v.ok).toBe(true);
    expect(v.overlaps).toHaveLength(0);
    expect(v.reason).toBeNull();
  });

  it('rejects parking overlapping a building (the failure-state garbage)', () => {
    const v = validatePlanElements([
      rect('b1', 'building', 0, 0, 30, 15),
      rect('p1', 'parking', 20, 5, 30, 18), // 10×10 m over the building
    ]);
    expect(v.ok).toBe(false);
    expect(v.overlaps[0].areaM2).toBeGreaterThan(90);
    expect(v.reason).toMatch(/building overlaps parking|parking overlaps building/);
    expect(rejectionChip(v)).toMatch(/overlap \((building|parking)×(building|parking)\)/);
  });

  it('rejects building-on-building stacking', () => {
    const v = validatePlanElements([
      rect('b1', 'building', 0, 0, 30, 15),
      rect('b2', 'building', 5, 5, 30, 15),
    ]);
    expect(v.ok).toBe(false);
  });

  it('reports the overlap in square feet on the ground, not the sheet\'s projected square metres (0 Delk Ave, 12-10)', () => {
    // At Nashville a projected metre is about 0.81 m on the ground: the 105 m² the live sheet printed was 736 sq ft.
    const x = -9664700, y = 4325100;
    const v = validatePlanElements([
      rect('h1', 'building', x, y, 15, 10),
      rect('h2', 'building', x + 4.5, y, 15, 10), // 10.5 × 10 m of the sheet over the first
    ]);
    expect(v.overlaps[0]!.areaM2).toBe(105);
    expect(v.overlaps[0]!.areaSqFt).toBe(736);
    expect(v.reason).toBe('building overlaps building (736 sq ft)');
  });

  it('tolerates sub-threshold slivers (float noise, shared corners)', () => {
    const v = validatePlanElements([
      rect('b1', 'building', 0, 0, 30, 15),
      rect('p1', 'parking', 29.7, 0, 30, 3), // 0.3 m × 3 m = 0.9 m² < tolerance
    ]);
    expect(v.ok).toBe(true);
    expect(OVERLAP_TOLERANCE_M2).toBe(1);
  });

  it('ignores greenspace overlaps by design (courts under decorative rings)', () => {
    const v = validatePlanElements([
      rect('b1', 'building', 0, 0, 30, 15),
      rect('g1', 'greenspace', 0, 0, 60, 60),
    ]);
    expect(v.ok).toBe(true);
  });

  it('worst overlap leads the reason', () => {
    const v = validatePlanElements([
      rect('b1', 'building', 0, 0, 30, 15),
      rect('p1', 'parking', 28, 0, 10, 10),   // small
      rect('c1', 'circulation', 0, 0, 30, 15), // total
    ]);
    expect(v.ok).toBe(false);
    expect(v.overlaps[0].bType === 'circulation' || v.overlaps[0].aType === 'circulation').toBe(true);
  });
});

/** Amenity carve-outs: the server's clubhouse occupies the host bar's ground
 *  floor — same mass, deliberately coincident (amenity_program_ground_floor_v1).
 *  Containment is legal; anything less stays a defect. */
describe('validatePlanElements (ground-floor amenity carve-outs)', () => {
  const amenity = (id: string, x: number, y: number, w: number, h: number): Element => {
    const el = rect(id, 'building', x, y, w, h);
    (el.properties as { use?: string }).use = 'amenity';
    return el;
  };

  it('passes a clubhouse fully contained in its host bar', () => {
    const v = validatePlanElements([
      rect('bldg-1', 'building', 0, 0, 60, 20),
      amenity('amenity-1', 2, 2, 15, 12), // wholly inside the bar
    ]);
    expect(v.ok).toBe(true);
  });

  it('rejects an amenity only PARTIALLY overlapping a building', () => {
    const v = validatePlanElements([
      rect('bldg-1', 'building', 0, 0, 60, 20),
      amenity('amenity-1', 50, 10, 20, 15), // hangs off the bar
    ]);
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/building overlaps building/);
  });

  it('rejects an amenity overlapping parking (the 667574 pool-court defect)', () => {
    const v = validatePlanElements([
      amenity('amenity-2', 0, 0, 20, 25),
      rect('park-3', 'parking', 15, 0, 30, 18),
    ]);
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/parking/);
  });

  it('rejects two amenities stacked on each other', () => {
    const v = validatePlanElements([
      amenity('amenity-1', 0, 0, 20, 20),
      amenity('amenity-2', 5, 5, 20, 20),
    ]);
    expect(v.ok).toBe(false);
  });

  it('rejects a drive aisle crossing a building — the Davis-frame case (order-5 item 4)', () => {
    // "1 issue" must never render from a non-gesture path: circulation×building
    // is a first-class overlap, and gateNonGesturePlan applies this validator
    // to worker, fallback, saved-plan, and SF paths alike.
    const v = validatePlanElements([
      rect('bldg-1', 'building', 0, 0, 60, 20),
      rect('aisle-1', 'circulation', 20, -5, 8, 40), // aisle straight through the bar
    ]);
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/drive overlaps building|building overlaps drive/);
  });

  it('still rejects plain building-on-building even when one is large enough to contain', () => {
    const v = validatePlanElements([
      rect('b1', 'building', 0, 0, 60, 30),
      rect('b2', 'building', 10, 10, 10, 10), // contained but NOT an amenity
    ]);
    expect(v.ok).toBe(false);
  });
});

describe('drives that join (2700 Charlotte Ave, 12-03)', () => {
  it('two drives overlapping where they meet are one paved surface, not a defect', () => {
    const v = validatePlanElements([rect('d1', 'circulation', 0, 0, 30, 8), rect('d2', 'circulation', 26, 0, 8, 40)]);
    expect(v.ok).toBe(true);
  });

  it('a drive across a building still fails', () => {
    const v = validatePlanElements([rect('d1', 'circulation', 0, 0, 30, 8), rect('b', 'building', 10, -5, 10, 20)]);
    expect(v.ok).toBe(false);
  });
});

describe('structured parking (2026-10-07, the wrap garage)', () => {
  it('a garage under the bars is the deck they stand on, not parking under a building', () => {
    const garage = rect('g', 'parking', 0, 0, 60, 40);
    (garage.properties as Record<string, unknown>).structured = true;
    const v = validatePlanElements([
      garage,
      rect('b1', 'building', 0, 0, 60, 12), // a bar on the deck
      rect('b2', 'building', 0, 28, 60, 12), // the bar opposite
      rect('d', 'circulation', 62, 0, 8, 40), // the side drive beside the block
    ]);
    expect(v.ok).toBe(true);
    expect(v.overlaps).toHaveLength(0);
  });

  it('surface parking under a building still fails the gate', () => {
    const v = validatePlanElements([
      rect('p', 'parking', 0, 0, 60, 40),
      rect('b1', 'building', 0, 0, 60, 12),
    ]);
    expect(v.ok).toBe(false);
  });
});

describe('validatePlanElements — rings a clip left degenerate (0 Hart Ln, 2026-11-10)', () => {
  // The house and its driveway as the app drew them on lot 45: the driveway was cut to the
  // house, which left pairs of corner points a few microns apart. polygon-clipping throws on
  // them, and the gate read the throw as a 2 m² overlap and rejected a 51-lot plan.
  // full precision, as drawn: rounding these to the centimetre hides the failure
  const house: number[][][] = [[[-9657115.350184377, 4331262.396164069], [-9657118.040487362, 4331262.335095311], [-9657117.959681174, 4331258.744009076], [-9657123.206321627, 4331258.624910639], [-9657122.802056888, 4331240.659454039], [-9657114.52764536, 4331240.847281249], [-9657114.52233126, 4331240.611115394], [-9657114.434688877, 4331240.61310482], [-9657114.378699765, 4331238.124871117], [-9657110.869770095, 4331238.204521046], [-9657110.983185759, 4331243.244941453], [-9657110.862898026, 4331243.24767187], [-9657111.286319, 4331262.065340492], [-9657115.340669462, 4331261.973309685], [-9657115.350184377, 4331262.396164069]]];
  const drive: number[][][] = [[[-9657119.726977315, 4331270.080944474], [-9657119.551907947, 4331262.300786399], [-9657118.040487356, 4331262.335095102], [-9657118.040487362, 4331262.335095311], [-9657115.350184377, 4331262.396164069], [-9657115.350184377, 4331262.396164009], [-9657115.024366554, 4331262.403559957], [-9657115.200038971, 4331270.210661507], [-9657116.866328457, 4331269.953976278], [-9657119.726977315, 4331270.080944474]]];
  const el = (id: string, type: string, coordinates: number[][][]) =>
    ({ id, type, name: id, geometry: { type: 'Polygon', coordinates }, properties: {}, metadata: {} }) as never;

  it('the library does throw on these rings, which is what the gate has to survive', async () => {
    const polyclip = (await import('polygon-clipping')).default;
    expect(() => polyclip.intersection([house] as never, [drive] as never)).toThrow();
  });

  it('a driveway that meets its house along an edge is not an overlap', () => {
    const v = validatePlanElements([el('pad', 'building', house), el('drive', 'circulation', drive)]);
    expect(v.overlaps).toEqual([]);
    expect(v.ok).toBe(true);
  });

  it('a driveway laid across the house still is', () => {
    const across = [[[-9657121, 4331245], [-9657112, 4331245], [-9657112, 4331255], [-9657121, 4331255], [-9657121, 4331245]]];
    const v = validatePlanElements([el('pad', 'building', house), el('drive', 'circulation', across)]);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('building overlaps drive');
  });
});
