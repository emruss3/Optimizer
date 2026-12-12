import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { makeTerrain, gradeDesigned, drape, latticeHeight, EASE_M, gradeMassingSite, gradeSite, gradedEarthwork, GRADE_MAX, TIE_IN_RUN, ENTRY_RISE_FT, retainingWallTakeoff, ringEdgeDistance, RING_DISTANCE_EXACT_M, sidewalkRamps, SIDEWALK_RAMP_GRADE, within, type Terrain, SLOPE_AWAY_M } from './terrain';
import type { MassingData } from '../ui/massingData';
import { FT } from './shots';
import type { ParcelTopo } from '../api/parcelTopo';

// a 5 by 4 grid, 20 ft apart, rising 1 ft a column to the east; one cell left out
const topo = (): ParcelTopo => {
  const samples: Array<[number, number, number]> = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) if (!(c === 2 && r === 1)) samples.push([c, r, 500 + c]);
  return { parcel_ogc_fid: 1, spacing_ft: 20, grid: { origin_x: 1000, origin_y: 2000, cols: 5, rows: 4, spacing_ft: 20 }, contours: [], samples };
};
// the survey frame in feet to a model in metres, with the model's zero at the grid's first corner
const toModel = (p: [number, number]): [number, number] => [(p[0] - 1000) * FT, (p[1] - 2000) * FT];

describe('makeTerrain', () => {
  const t = makeTerrain(topo(), toModel)!;

  it('reads the samples where they are and between them', () => {
    expect(t.zeroFt).toBe(500);
    expect(t.elevationFt(20 * FT, -20 * FT)).toBeCloseTo(501, 5);
    expect(t.elevationFt(30 * FT, -20 * FT)).toBeCloseTo(501.5, 5);
    expect(t.heightAt(40 * FT, 0)).toBeCloseTo(2 * FT, 6);
  });

  it('north in the survey is north in the model: rows run south', () => {
    // every row holds the same heights here, so only the column matters
    expect(t.elevationFt(60 * FT, -60 * FT)).toBeCloseTo(503, 5);
  });

  it('fills a cell the survey left out from its neighbour, never from nothing', () => {
    const v = t.elevationFt(40 * FT, -20 * FT);
    expect(v).toBeGreaterThanOrEqual(501);
    expect(v).toBeLessThanOrEqual(503);
  });

  it('holds the edge past the grid and eases to one level', () => {
    expect(t.outside(40 * FT, -20 * FT)).toBe(0);
    const justOut = t.elevationFt(80 * FT + 1, -20 * FT);
    expect(justOut).toBeCloseTo(504, 0);
    const far = t.elevationFt(80 * FT + EASE_M + 50, -20 * FT);
    const farther = t.elevationFt(80 * FT + EASE_M + 500, 900);
    expect(far).toBeCloseTo(farther, 9);
    expect(far).toBeGreaterThan(500);
    expect(far).toBeLessThan(504);
  });

  it('is null without a usable grid', () => {
    expect(makeTerrain({ ...topo(), samples: [] }, toModel)).toBeNull();
  });
});

describe('drape', () => {
  const t = makeTerrain(topo(), toModel)!;
  const sheet = (x0: number, y0: number, x1: number, y1: number, z: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, 1]).flat(), 3));
    return g;
  };

  it('lays a wide flat piece on the ground, keeping its own height above it', () => {
    const out = drape(sheet(0, -18, 24, 0, 0.13), t, 3);
    const p = out.getAttribute('position');
    expect(p.count).toBeGreaterThan(6);
    for (let i = 0; i < p.count; i++) {
      expect(p.getZ(i)).toBeCloseTo(0.13 + latticeHeight(t, p.getX(i), p.getY(i), 3), 5);
      // and the lattice stays close to the surveyed surface
      expect(Math.abs(latticeHeight(t, p.getX(i), p.getY(i), 3) - t.heightAt(p.getX(i), p.getY(i)))).toBeLessThan(0.03);
    }
  });

  it('keeps two pieces of different shape the same distance apart everywhere', () => {
    // a lawn and a road ribbon across it, cut quite differently
    const road = drape(sheet(3.7, -17, 9.1, -1, 0.13), t, 3);
    const p = road.getAttribute('position');
    // every face of the road lies on one flat triangle of the shared ground: its three corners and
    // its middle are all exactly 0.13 above that ground, so nothing under it can show through
    for (let i = 0; i < p.count; i += 3) {
      const mx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, my = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
      const mz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      expect(mz - latticeHeight(t, mx, my, 3)).toBeCloseTo(0.13, 5);
    }
  });

  it('covers the same ground after cutting', () => {
    const out = drape(sheet(0, -18, 24, 0, 0), t, 3);
    const p = out.getAttribute('position');
    let area = 0;
    for (let i = 0; i < p.count; i += 3) area += Math.abs((p.getX(i + 1) - p.getX(i)) * (p.getY(i + 2) - p.getY(i)) - (p.getX(i + 2) - p.getX(i)) * (p.getY(i + 1) - p.getY(i))) / 2;
    expect(area).toBeCloseTo(24 * 18, 2);
  });

  it('leans a flat face with the slope', () => {
    const out = drape(sheet(6, -12, 12, -6, 0), t, 3);
    const n = out.getAttribute('normal');
    // ground rises to the east, so the face tips to the west
    expect(n.getX(0)).toBeLessThan(0);
    expect(n.getZ(0)).toBeGreaterThan(0.9);
  });

  it('leaves a piece in the level far field whole', () => {
    const out = drape(sheet(5000, 5000, 9000, 9000, 0), t, 5);
    expect(out.getAttribute('position').count).toBe(6);
  });
});

describe('grading carries the streets (owner, 11-30: roads at grade, through the cut and fill)', () => {
  // rolling ground: a 1.5 m swell every 30 m across a 3% fall, the kind a street must be graded through
  const rolling = { heightAt: (x: number, y: number) => 0.03 * x + 1.5 * Math.sin(x / 30 * Math.PI * 2) + 0.5 * Math.cos(y / 25), outside: () => 0, zeroFt: 500,
    elevationFt: (x: number) => 500 + (0.03 * x) / FT, source: 'test', samples: 100, rangeFt: [495, 510] as [number, number] };
  const rect = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
  const data = {
    terrain: rolling, structures: [],
    slabs: [{ id: 'h1', part: 'wall', polygon: rect(10, 20, 20, 32) }],
    polygons: [{ id: 's1', kind: 'street', polygon: rect(0, 0, 120, 8) }, { id: 'd1', kind: 'driveway', polygon: rect(13, 8, 17, 20) }],
  } as unknown as MassingData;
  it('lays the street on the graded surface: no swell along it, at most 4% end to end', () => {
    const g = gradeMassingSite(data)!;
    expect(gradeMassingSite(data)).toBe(g);
    expect(gradeMassingSite({ ...data })).not.toBe(g);
    const along = Array.from({ length: 41 }, (_, i) => g.terrain.heightAt(i * 3, 4));
    const fit = (x: number) => along[0]! + ((along[40]! - along[0]!) * x) / 120;
    // flat: every point on one straight profile (the raw ground swells 1.5 m either side of it)
    for (let i = 0; i <= 40; i++) expect(Math.abs(along[i]! - fit(i * 3))).toBeLessThan(0.02);
    expect(Math.abs(along[40]! - along[0]!) / 120).toBeLessThanOrEqual(0.04 + 1e-9);
    // and no steeper than 4% across it
    for (const x of [15, 45, 75, 105]) expect(Math.abs(g.terrain.heightAt(x, 7.5) - g.terrain.heightAt(x, 0.5)) / 7).toBeLessThanOrEqual(0.04 + 1e-9);
    // and the cut and fill it takes are reported
    expect(g.grading!.deepest_cut_ft + g.grading!.deepest_fill_ft).toBeGreaterThan(1);
    // away from the work the ground is the survey again
    expect(g.terrain.heightAt(60, 60)).toBeCloseTo(rolling.heightAt(60, 60), 6);
  });
});

describe('gradeSite retaining walls at steep paved-to-adjacent drops', () => {
  const survey = (slope: number): Terrain => ({
    heightAt: (_x, y) => slope * y,
    outside: () => 0,
    zeroFt: 500,
    elevationFt: (_x, y) => 500 + (slope * y) / FT,
    source: 'test',
    samples: 100,
    rangeFt: [480, 520],
  });
  const rect = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> =>
    [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

  it('keeps paved work at ≤4% and pads on existing ground, not one shared lawn plane', () => {
    // Steep site: parking on the low side, building a short gap uphill. Old gradeSite
    // pulled both onto one ≤4% plane and eased a continuous grass ramp between them.
    const slope = 0.35;
    const g = gradeSite(survey(slope), [{ id: 'b1', ring: rect(0, 14, 20, 28) }], [rect(0, 0, 20, 10)]);
    const pad = g.pads.get('b1')!;
    const midPark = g.terrain.heightAt(10, 5);
    const midBldg = g.terrain.heightAt(10, 21);
    // Pad follows existing ground under the footprint (mean), not the paved plane.
    expect(midBldg).toBe(pad);
    expect(pad).toBeGreaterThan(survey(slope).heightAt(10, 5) + 1.5);
    expect(Math.abs(midBldg - midPark)).toBeGreaterThan(1.5);
    // Parking itself stays within the paved grade cap end to end.
    expect(Math.abs(g.terrain.heightAt(18, 5) - g.terrain.heightAt(2, 5)) / 16).toBeLessThanOrEqual(GRADE_MAX + 1e-6);
    // A retaining wall is reported where 3:1 cannot absorb the drop.
    expect(g.walls?.length).toBeGreaterThan(0);
    expect(Math.max(...(g.walls ?? []).map(w => w.height_ft))).toBeGreaterThan(2);
    // Construction takeoff: length × height face area for the sitework cost line.
    for (const w of g.walls!) {
      expect(w.length_ft).toBeGreaterThan(0);
      // face_sf is length × height rounded to 0.1 SF (same as gradeSite)
      expect(w.face_sf).toBeCloseTo(Math.round(w.length_ft * w.height_ft * 10) / 10, 5);
    }
    const takeoff = retainingWallTakeoff(g.walls);
    expect(takeoff.face_sf).toBeGreaterThan(0);
    expect(takeoff.length_ft).toBeGreaterThan(0);
  });

  it('does not invent a continuous ≤4% grass slope across a short steep gap', () => {
    const slope = 0.4;
    const g = gradeSite(survey(slope), [{ id: 'b1', ring: rect(-5, 12, 15, 24) }], [rect(-5, 0, 15, 8)]);
    // Sample the strip between parking and building: the finished surface must not
    // lie on one gentle plane joining the two (the old bug).
    const zPark = g.terrain.heightAt(5, 7.5);
    const zPad = g.pads.get('b1')!;
    const gap = 12 - 8; // metres of clear strip
    const samples = Array.from({ length: 5 }, (_, i) => {
      const y = 8.5 + i * 0.6;
      return g.terrain.heightAt(5, y);
    });
    // Either a sharp grade break (small span while ends differ a lot) or a slope steeper than 4%.
    const endDz = Math.abs(zPad - zPark);
    expect(endDz / Math.max(gap, 0.1)).toBeGreaterThan(GRADE_MAX + 0.05);
    // And the mid-strip is not a smooth ≤4% lerp from parking to pad.
    const lerp = (t: number) => zPark + (zPad - zPark) * t;
    let onGentleRamp = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = (0.5 + i * 0.6) / gap;
      if (Math.abs(samples[i]! - lerp(t)) < 0.15) onGentleRamp++;
    }
    expect(onGentleRamp).toBeLessThan(samples.length);
    expect(g.walls!.length).toBeGreaterThan(0);
  });

  it('puts the grade break on the paved edge with the wall (not halfway to the pad)', () => {
    const slope = 0.35;
    const g = gradeSite(survey(slope), [{ id: 'b1', ring: rect(0, 14, 20, 28) }], [rect(0, 0, 20, 10)]);
    expect(g.walls?.length).toBeGreaterThan(0);
    const wall = g.walls!.reduce((a, w) => (w.height_ft > a.height_ft ? w : a));
    // Just inside the paved edge stays on the paved plane.
    const zIn = g.terrain.heightAt(10, 9.7);
    const zPark = g.terrain.heightAt(10, 5);
    expect(Math.abs(zIn - zPark)).toBeLessThan(0.2);
    // Just outside the paved edge is at the wall top (pad side), not paved level.
    const zOut = g.terrain.heightAt(10, 10.3);
    expect(Math.abs(zOut - wall.topM)).toBeLessThan(0.35);
    expect(Math.abs(zOut - zPark)).toBeGreaterThan(wall.height_ft * FT * 0.4);
    expect(Math.abs(zOut - zIn)).toBeGreaterThan(0.8);
  });

  it('skips walls when a 3:1 tie-in fits the paved-to-pad drop', () => {
    // Mild slope and a wide gap: 3:1 absorbs the difference, no wall.
    const slope = 0.05;
    const g = gradeSite(survey(slope), [{ id: 'b1', ring: rect(0, 40, 20, 55) }], [rect(0, 0, 20, 10)]);
    const pad = g.pads.get('b1')!;
    const zPark = g.terrain.heightAt(10, 5);
    const gapM = 30; // parking ends at y=10, building starts at y=40
    expect(Math.abs(pad - zPark)).toBeLessThanOrEqual(gapM / TIE_IN_RUN + 0.5);
    expect(g.walls ?? []).toHaveLength(0);
  });

  it('holds one floor across the bars of a shared structure', () => {
    const slope = 0.2;
    const g = gradeSite(
      survey(slope),
      [{ id: 'a', ring: rect(0, 20, 10, 30) }, { id: 'b', ring: rect(12, 22, 22, 32) }],
      [rect(0, 0, 22, 8)],
      [['a', 'b']],
    );
    expect(g.pads.get('a')).toBe(g.pads.get('b'));
  });
});

describe('a building that enters from the paving sits on it (5525 Mt View Rd, 12-09: "the door is 3 ft. below grade")', () => {
  const survey = (slope: number): Terrain => ({
    heightAt: (_x, y) => slope * y, outside: () => 0, zeroFt: 500, elevationFt: (_x, y) => 500 + (slope * y) / FT,
    source: 'test', samples: 100, rangeFt: [480, 520],
  });
  const rect = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

  it('sets the floor ENTRY_RISE_FT above the paving where its walk meets it, with no wall between door and curb', () => {
    const slope = 0.12;
    // parking below, building uphill with its wall 2 m from the curb (inside a 12 ft walk)
    const g = gradeSite(survey(slope), [{ id: 'b1', ring: rect(0, 12, 20, 26) }], [rect(0, 0, 20, 10)]);
    const pad = g.pads.get('b1')!;
    const curb = g.terrain.heightAt(10, 9.9);
    expect(pad - curb).toBeGreaterThan(0);
    expect(pad - curb).toBeLessThan(ENTRY_RISE_FT * FT + GRADE_MAX * 2 + 0.05);
    // no wall stands along the paved edge the door opens onto
    const front = (g.walls ?? []).filter(w => w.path.some(p => p[1] > 9 && p[1] < 12.5 && p[0] > 1 && p[0] < 19));
    expect(front.filter(w => w.height_ft > 1)).toHaveLength(0);
  });

  it('leaves a building far from the paving on its own ground', () => {
    const slope = 0.12;
    const g = gradeSite(survey(slope), [{ id: 'b1', ring: rect(0, 30, 20, 44) }], [rect(0, 0, 20, 10)]);
    expect(Math.abs(g.pads.get('b1')! - slope * 37)).toBeLessThan(0.2);
  });

  it('takes the engine floor (fn_mf_entry_grading) over its own, so the view and the pro forma use one floor (owner 12-09)', () => {
    const slope = 0.12;
    // the engine says 503.5 ft; the view would otherwise put this far building on its own ground (~514.6 ft)
    const g = gradeSite(survey(slope), [{ id: 'b1', ring: rect(0, 30, 20, 44) }], [rect(0, 0, 20, 10)], [], { padFt: { b1: 503.5 } });
    expect(g.pads.get('b1')!).toBeCloseTo((503.5 - 500) * FT, 6);
    expect(g.padList[0]!.pad_elevation_ft).toBeCloseTo(503.5, 1);
  });
});

describe('the walk around a building is level (2700 Charlotte Ave, 12-03: "clean up the sidwalks so that they are flat")', () => {
  // bumpy ground: a 0.4 m hummock every 4 m
  const bumpy: Terrain = {
    heightAt: (x, y) => 0.4 * Math.sin(x * 1.6) * Math.cos(y * 1.6), outside: () => 0, zeroFt: 500,
    elevationFt: (x, y) => 500 + (0.4 * Math.sin(x * 1.6) * Math.cos(y * 1.6)) / FT, source: 'test', samples: 100,
  } as Terrain;
  const rect = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

  it('out to the apron the ground is the pad; past it the tie-in starts', () => {
    const g = gradeSite(bumpy, [{ id: 'b', ring: rect(0, 0, 40, 20), apronM: 1.83 }], [rect(0, 40, 40, 60)]);
    const pad = g.pads.get('b')!;
    for (let x = 0; x <= 40; x += 0.7) {
      expect(g.terrain.heightAt(x, -1)).toBeCloseTo(pad, 6);
      expect(g.terrain.heightAt(x, 21.7)).toBeCloseTo(pad, 6);
    }
    // past the apron the ground falls away at 5% for 10 ft (owner, 12-10: "level the sides of the buildings (slight slope
    // away form the building)"), then the tie-in to the bumpy ground starts
    for (let x = 0; x <= 40; x += 0.7) expect(g.terrain.heightAt(x, -1.83 - 2)).toBeCloseTo(pad - 0.05 * 2, 6);
    // a building without a walk starts the fall at its wall
    const plain = gradeSite(bumpy, [{ id: 'b', ring: rect(0, 0, 40, 20) }], [rect(0, 40, 40, 60)]);
    const plainPad = plain.pads.get('b')!;
    for (let x = 0; x <= 40; x += 0.7) expect(plain.terrain.heightAt(x, -1.5)).toBeCloseTo(plainPad - 0.05 * 1.5, 6);
    const heights = Array.from({ length: 40 }, (_, i) => plain.terrain.heightAt(i + 0.5, -6));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.05);
  });

  it('the ground falls away from every wall, uphill side too, and ties in past 10 ft', () => {
    const hill: Terrain = { heightAt: (_x, y) => 0.1 * y, outside: () => 0, zeroFt: 500, elevationFt: (_x, y) => 500 + (0.1 * y) / FT, source: 'test', samples: 100 } as Terrain;
    const g = gradeSite(hill, [{ id: 'b', ring: rect(0, 0, 30, 15) }], [rect(0, -30, 30, -20)]);
    const pad = g.pads.get('b')!;
    for (const d of [0.5, 1.5, 3]) {
      expect(g.terrain.heightAt(15, 15 + d)).toBeCloseTo(pad - 0.05 * d, 6); // uphill: a swale, not ground sloping in
      expect(g.terrain.heightAt(15, -d)).toBeCloseTo(pad - 0.05 * d, 6);     // downhill
      expect(g.terrain.heightAt(-d, 7)).toBeCloseTo(pad - 0.05 * d, 6);
    }
    // past the band the uphill ground climbs back at no more than 3:1
    const edge = pad - 0.05 * SLOPE_AWAY_M;
    expect(g.terrain.heightAt(15, 15 + SLOPE_AWAY_M + 3)).toBeLessThanOrEqual(edge + 3 / 3 + 1e-6);
    expect(g.terrain.heightAt(15, 15 + SLOPE_AWAY_M + 3)).toBeGreaterThan(edge);
  });

  it('the drawn apron out to the street is not raised onto the site\'s paved plane', () => {
    const slope: Terrain = { heightAt: (_x, y) => -0.1 * y, outside: () => 0, zeroFt: 500, elevationFt: (_x, y) => 500 - (0.1 * y) / FT, source: 'test', samples: 100 } as Terrain;
    const poly = (id: string, kind: string, r: Array<[number, number]>) => ({ id, kind, polygon: [r.map(q => [q[0], q[1]])], elevation: 0.15, color: [0, 0, 0, 255] as [number, number, number, number] });
    const data = {
      terrain: slope, slabs: [], walks: [], structures: [],
      polygons: [poly('lot', 'parking', rect(0, 0, 30, 30)), poly('illustration:street-connection', 'drive', rect(10, 30, 18, 40))],
    } as unknown as MassingData;
    const g = gradeMassingSite(data)!;
    // the lot is on a ≤4% plane above the 10% ground at its north edge; the apron's far end comes down toward the street
    const atMouth = g.terrain.heightAt(14, 30.2), atStreet = g.terrain.heightAt(14, 39.8);
    expect(atStreet).toBeLessThan(atMouth - 0.5);
  });
});

describe('a house on the public street (4701 Bowfield: drives at up to 29% from the property line)', () => {
  // a 25% hillside rising north; the new street is far to the south, the house fronts the public street at y = 0
  const hill = { heightAt: (_x: number, y: number) => 0.25 * y, outside: () => 0, zeroFt: 500, elevationFt: (_x: number, y: number) => 500 + (0.25 * y) / FT, source: 'test', samples: 100 } as unknown as Terrain;
  const rect = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
  const data = {
    terrain: hill, structures: [], walks: [],
    streetLines: [{ id: 's1:cl0', path: [[0, -116], [120, -116]] }],
    slabs: [{ id: 'h1', part: 'wall', polygon: rect(10, 6.5, 20, 18) }],
    polygons: [{ id: 's1', kind: 'street', polygon: rect(0, -120, 120, -112) }, { id: 'd1', kind: 'driveway', polygon: rect(13, 0, 17, 6.5) }],
  } as unknown as MassingData;

  it('sets the pad within the driveway limit of the drive\'s street end', () => {
    const g = gradeMassingSite(data)!;
    const pad = g.pads.get('h1')!, mouth = g.terrain.heightAt(15, 0.05);
    // the ground under the house averages 3 m up; the 6.5 m drive allows 0.78 m at 12%
    expect(pad - mouth).toBeLessThanOrEqual(0.12 * 6.5 + 0.02);
    for (let y = 0.5; y < 6; y += 0.5) expect(Math.abs(g.terrain.heightAt(15, y + 0.5) - g.terrain.heightAt(15, y)) / 0.5).toBeLessThanOrEqual(0.125);
  });
});

describe('a loop street\'s island is ground, not pavement (4701 Bowfield: a 106,101 SF island graded and taken off as street)', () => {
  // a 5% slope rising north; a loop: a 60 m square of paving with a 40 m island, its centreline round the middle of the ring
  const slope = { heightAt: (_x: number, y: number) => 0.05 * y, outside: () => 0, zeroFt: 500, elevationFt: (_x: number, y: number) => 500 + (0.05 * y) / FT, source: 'test', samples: 100 } as unknown as Terrain;
  const sq = (a: number, b: number) => [[a, a], [b, a], [b, b], [a, b], [a, a]];
  const data = {
    terrain: slope, structures: [], walks: [], slabs: [],
    streetLines: [{ id: 'loop:cl0', path: [[5, 5], [55, 5], [55, 55], [5, 55], [5, 5]] }],
    polygons: [{ id: 'loop', kind: 'street', polygon: [sq(0, 60), sq(10, 50)] }],
  } as unknown as MassingData;

  it('keeps the island\'s ground and gives it a curb, where the crowned street used to run across it', () => {
    const g = gradeMassingSite(data)!;
    // deep in the island, beyond the verge and its tie-in: the survey (it was swept with the street's section)
    expect(g.terrain.heightAt(30, 30)).toBeCloseTo(slope.heightAt(30, 30), 1);
    // just inside the island's edge, the verge stands a curb above the street beside it
    expect(g.terrain.heightAt(30, 10.5) - g.terrain.heightAt(30, 9.5)).toBeGreaterThan(0.1);
  });

  it('measures the island as ground in the earthwork, not cut to the pavement section', () => {
    const g = gradeMassingSite(data)!;
    const holed = gradedEarthwork(slope, g.terrain, data.polygons);
    const filled = gradedEarthwork(slope, g.terrain, [{ kind: 'street', polygon: [sq(0, 60)] }]);
    // the 1,600 m² island under an 11 in section would add some 450 m³ (590 CY) of cut
    expect(filled.cutCy - holed.cutCy).toBeGreaterThan(400);
  });
});

describe('the ring index answers exactly as the full scan (0 Martingale Dr: a 147-lot 3D built in a minute)', () => {
  // a 120-vertex star, its arms 40 to 140 m out, and points over and around it
  const star: Array<[number, number]> = Array.from({ length: 120 }, (_, i) => { const a = (i / 120) * Math.PI * 2, r = i % 2 ? 40 : 140 + 20 * Math.sin(i); return [r * Math.cos(a), r * Math.sin(a)]; });
  const scanInside = (x: number, y: number) => { let c = false; for (let i = 0, j = star.length - 1; i < star.length; j = i++) { const [xi, yi] = star[i]!, [xj, yj] = star[j]!; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const scanDistance = (x: number, y: number) => { let best = Infinity; for (let i = 0, j = star.length - 1; i < star.length; j = i++) { const a = star[j]!, b = star[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)); best = Math.min(best, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t)); } return best; };
  it('inside and edge distance match at 4,000 points; beyond the exact range the distance reads at least that range', () => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 4000; n++) {
      const x = (rnd() - 0.5) * 500, y = (rnd() - 0.5) * 500;
      expect(within(x, y, star)).toBe(scanInside(x, y));
      const exact = scanDistance(x, y), got = ringEdgeDistance(x, y, star);
      if (exact <= RING_DISTANCE_EXACT_M) expect(got).toBeCloseTo(exact, 9);
      else expect(got).toBeGreaterThanOrEqual(RING_DISTANCE_EXACT_M);
    }
  });
});

describe('the ring index takes each 4 m cell\'s edges from its 16 m square, and answers to the last bit as every edge measured', () => {
  // a wavy ring of 600 edges (a street outline with many short edges), and points over it, round it and out past the
  // exact range: within that range the distance is the least of every edge's, measured as the index measures one
  const ring: Array<[number, number]> = Array.from({ length: 600 }, (_, i) => {
    const a = (i / 600) * Math.PI * 2, r = 90 + 12 * Math.sin(7 * a) + 3 * Math.sin(53 * a);
    return [r * Math.cos(a) + 0.37, r * Math.sin(a) - 0.21];
  });
  const every = (x: number, y: number) => {
    let best = Infinity;
    for (let e = 0; e < ring.length; e++) {
      const a = ring[e === 0 ? ring.length - 1 : e - 1]!, b = ring[e]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      best = Math.min(best, Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t)));
    }
    return best;
  };
  it('at 30,000 points', () => {
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let measured = 0;
    for (let n = 0; n < 30_000; n++) {
      // (half the points within 20 m of the ring, where many edges are nearly as near)
      const near = n % 2 === 0, a = rnd() * Math.PI * 2, r = near ? 90 + (rnd() - 0.5) * 40 : rnd() * 260;
      const x = r * Math.cos(a), y = r * Math.sin(a), want = every(x, y), got = ringEdgeDistance(x, y, ring);
      if (want <= RING_DISTANCE_EXACT_M) { expect(got).toBe(want); measured++; } else expect(got).toBeGreaterThanOrEqual(RING_DISTANCE_EXACT_M);
    }
    expect(measured).toBeGreaterThan(20_000);
  });
});

describe('no steps on a public sidewalk (owner, 12-09: "You can\'t have steps on a public sidewalk")', () => {
  // a straight 40 m walk along x; the street's level rises 5% and leaps 0.3 m at x = 20 (the nearest station changing legs)
  const walk = [{ path: [[0, 0], [40, 0]] as Array<[number, number]>, half: 0.76 }];
  const base = (x: number) => 0.05 * x + (x > 20 ? 0.3 : 0);
  it('spreads the leap over a ramp centred on it, adding no more than the ramp grade', () => {
    const fix = sidewalkRamps(walk, x => base(x));
    let worst = 0;
    for (let x = 0.1; x < 39.9; x += 0.05) {
      const d = (base(x + 0.05) + fix(x + 0.05, 0) - base(x) - fix(x, 0)) / 0.05;
      worst = Math.max(worst, d);
    }
    expect(worst).toBeLessThanOrEqual(0.05 + SIDEWALK_RAMP_GRADE + 1e-6);
    // the ramp runs over the jump divided by the ramp grade, centred on it; outside it nothing changes
    expect(fix(20 - 0.3 / SIDEWALK_RAMP_GRADE / 2 - 0.1, 0)).toBe(0);
    expect(fix(20 + 0.3 / SIDEWALK_RAMP_GRADE / 2 + 0.1, 0)).toBe(0);
    // across the walk the same; it fades out across the strip
    expect(fix(19, 0.7)).toBeCloseTo(fix(19, 0), 9);
    expect(fix(19, 3)).toBe(0);
  });
  it('leaves a bend in the street\'s grade alone', () => {
    const bend = (x: number) => (x < 20 ? 0.08 * x : 1.6 + 0.01 * (x - 20));
    const fix = sidewalkRamps(walk, x => bend(x));
    for (let x = 0; x <= 40; x += 0.5) expect(fix(x, 0)).toBe(0);
  });
});

describe('a driveway mouth is a dropped curb and an apron, not a 6 in step (owner, 12-10: "If the grading plan doesn\'t align with somethign, we need to fix it")', () => {
  const IN = 0.0254;
  const gentle = { heightAt: (x: number, y: number) => 0.02 * x + 0.01 * y, outside: () => 0, zeroFt: 500, elevationFt: (x: number, y: number) => 500 + (0.02 * x + 0.01 * y) / FT, source: 'test', samples: 100 } as unknown as Terrain;
  // a 30 ft street along y = 0 (its pavement edge at y = -4.572), a 6 ft planting strip, then a 5 ft walk; a house set
  // back on the south side and its 13 ft driveway from the pavement edge to the house
  const edge = -4.572, walkY = edge - 6 * FT - 2.5 * FT;
  const street = [[[0, edge], [200, edge], [200, -edge], [0, -edge]] as Array<[number, number]>];
  const house = { id: 'h1', ring: [[90, -24], [104, -24], [104, -14], [90, -14]] as Array<[number, number]> };
  const drive = [[95, edge], [99, edge], [99, -14], [95, -14]] as Array<[number, number]>;
  const walks = [{ id: 'w', path: [[0, walkY], [200, walkY]] as Array<[number, number]>, half: 2.5 * FT }];
  const lines = [{ id: 's', line: [[0, 0], [200, 0]] as Array<[number, number]> }];
  const g = gradeDesigned(gentle, [house], street, [], lines, undefined, undefined, [drive], undefined, 0, [], walks);
  const g0 = gradeDesigned(gentle, [house], street, [], lines, undefined, undefined, [], undefined, 0, [], walks);
  const h = (x: number, y: number) => g.terrain.heightAt(x, y), h0 = (x: number, y: number) => g0.terrain.heightAt(x, y);

  it('steps under 1 in from the street onto the driveway across its mouth', () => {
    for (const x of [95.5, 97, 98.5]) expect(Math.abs(h(x, edge - 0.01) - h(x, edge + 0.01))).toBeLessThan(1 * IN);
  });
  it('ramps across the planting strip to the walk, which holds its grade', () => {
    const walkEdge = walkY + 2.5 * FT;
    expect(Math.abs(h(97, walkEdge - 0.02) - h(97, walkEdge + 0.02))).toBeLessThan(0.25 * IN);
    // the walk keeps the level it has with no driveway, and so does the verge behind it, where the driveway is already
    // past the curb
    for (const y of [walkY, walkY - 2.5 * FT - 0.3, walkY - 2.5 * FT - 1]) expect(Math.abs(h(97, y) - h0(97, y))).toBeLessThan(IN / 16);
    // a steady rise across the strip, no steeper than the curb height over the strip
    let prev = h(97, edge - 0.01);
    for (let y = edge - 0.2; y > walkEdge; y -= 0.2) { const z = h(97, y); expect(z).toBeGreaterThanOrEqual(prev - 1e-6); prev = z; }
  });
  it('beside the driveway the curb still stands 6 in or more', () => {
    for (const x of [80, 92, 102]) {
      expect(h(x, edge - 0.01) - h(x, edge + 0.01)).toBeGreaterThan(5.5 * IN);
      for (const y of [edge - 0.01, edge - 1, walkY]) expect(Math.abs(h(x, y) - h0(x, y))).toBeLessThan(IN / 16);
    }
  });
});
