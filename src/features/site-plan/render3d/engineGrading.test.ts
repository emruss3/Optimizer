/**
 * The engine's grading in the 3D (owner, 12-07, 2601 Osage St: "I thought we had a cut/fill and retaining wall model site
 * up in our site planner? ... You can't build a house like either of these"): each house pad at the engine's finished
 * elevation, and the engine's retaining walls standing where the finished ground steps.
 */
import { describe, expect, it } from 'vitest';
import { engineCourtPlane, gradeSite, terracedPlane, retainingWallTakeoff, type Terrain } from './terrain';

const FT = 0.3048;
// a hillside rising 1 m for every 5 m east (20%)
const slope: Terrain = {
  heightAt: (x: number) => x * 0.2, outside: () => 0, zeroFt: 400,
  elevationFt: (x: number) => 400 + (x * 0.2) / FT, source: 'test', samples: 1, rangeFt: [380, 420],
};
const box = (x: number, y: number, w: number, d: number): Array<[number, number]> => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

describe('the engine grading in the 3D', () => {
  it('seats each pad at the engine elevation instead of the mean of the ground under it', () => {
    const plain = gradeSite(slope, [{ id: 'a', ring: box(0, 0, 10, 10) }], []);
    const graded = gradeSite(slope, [{ id: 'a', ring: box(0, 0, 10, 10) }], [], [], { padFt: { a: 404 } });
    expect(plain.pads.get('a')).toBeCloseTo(0.8, 1);
    expect(graded.pads.get('a')).toBeCloseTo(4 * FT, 3);
    expect(graded.terrain.heightAt(5, 5)).toBeCloseTo(4 * FT, 3);
  });

  it('stands an engine wall where two pads at different levels meet, and prices its face', () => {
    // two pads 2 m apart, 2 m different in level: a 3:1 slope cannot join them, so a wall stands on the line between
    const buildings = [{ id: 'low', ring: box(0, 0, 10, 10) }, { id: 'high', ring: box(12, 0, 10, 10) }];
    const padFt = { low: 400, high: 400 + 2 / FT };
    const wall = { path: [[11, -2], [11, 12]], heightM: 2 };
    const g = gradeSite(slope, buildings, [], [], { padFt, walls: [wall] });
    const engineWalls = (g.walls ?? []).filter(w => w.path[0]![0] === 11);
    expect(engineWalls).toHaveLength(1);
    expect(engineWalls[0]!.topM - engineWalls[0]!.bottomM).toBeGreaterThan(1);
    expect(retainingWallTakeoff(g.walls).face_sf).toBeGreaterThan(0);
    // where the ground does not step there is no wall
    const flat = gradeSite(slope, buildings, [], [], { padFt: { low: 400, high: 400 }, walls: [wall] });
    expect((flat.walls ?? []).filter(w => w.path[0]![0] === 11)).toHaveLength(0);
  });
});

// owner, 12-08: "If you have to grade off the property, that means the site doesn't balance"
describe('grading stays on the property', () => {
  it('leaves the ground beyond the property line as surveyed, even beside a pad set at the line', () => {
    const site = box(-20, -20, 30, 40); // the property line runs along the pad's east wall (x = 10)
    const open = gradeSite(slope, [{ id: 'a', ring: box(0, 0, 10, 10) }], [], [], { padFt: { a: 404 } });
    const held = gradeSite(slope, [{ id: 'a', ring: box(0, 0, 10, 10) }], [], [], { padFt: { a: 404 } }, { site });
    // without the limit the pad's tie-in reaches past the line; with it the ground there is the survey
    expect(Math.abs(open.terrain.heightAt(12, 5) - slope.heightAt(12, 5))).toBeGreaterThan(0.05);
    expect(held.terrain.heightAt(12, 5)).toBe(slope.heightAt(12, 5));
    expect(held.terrain.heightAt(30, 5)).toBe(slope.heightAt(30, 5));
    // the pad itself is still level inside the property
    expect(held.terrain.heightAt(5, 5)).toBeCloseTo(open.terrain.heightAt(5, 5), 6);
  });
});

// owner, 12-09: "The 3d, 2D, grading and Proforma always need to work in tangent": the engine may set the court above or
// below its best fit so an entrance works; the 3D paves the engine's court, not a refit of the ground
describe('the 3D paves the engine court', () => {
  it('reads the plane through the engine points', () => {
    const plane = engineCourtPlane(slope, [[0, 0, 400], [10, 0, 401], [0, 10, 402]])!;
    expect(plane(0, 0)).toBeCloseTo(0, 6);
    expect(plane(10, 0)).toBeCloseTo(1 * FT, 6);
    expect(plane(5, 5)).toBeCloseTo(1.5 * FT, 6);
    expect(engineCourtPlane(slope, [[0, 0, 400], [10, 0, 401], [20, 0, 402]])).toBeNull();
  });
  it('puts the paving on the engine court, 3 ft below the ground fit', () => {
    const lot = box(0, 0, 20, 20);
    const fit = gradeSite(slope, [], [lot]);
    // a level court 3 ft below the ground at the middle of the lot (the slope there is 2 m = 6.56 ft above 400)
    const zMid = 400 + 2 / FT - 3;
    const engine = gradeSite(slope, [], [lot], [], { courtPlane: [[0, 0, zMid], [20, 0, zMid], [0, 20, zMid]] });
    expect(engine.terrain.heightAt(10, 10)).toBeCloseTo((zMid - 400) * FT, 2);
    expect(engine.terrain.heightAt(18, 10)).toBeCloseTo((zMid - 400) * FT, 2);
    expect(Math.abs(fit.terrain.heightAt(10, 10) - engine.terrain.heightAt(10, 10))).toBeGreaterThan(0.5);
  });
});

describe('terracedPlane (fn_mf_terrace_z): parking at the level of the building it serves', () => {
  const survey = { zeroFt: 500 };
  const court = () => 0; // the court at the model's zero (500 ft)
  const terrace = { center: [0, 0] as [number, number], zFt: 510, radiusM: 9, rampM: 50, ramp: [[0, -5], [100, -5], [100, 5], [0, 5], [0, -5]] as Array<[number, number]> };
  it('is level at the terrace elevation within its radius', () => {
    const z = terracedPlane(survey, court, [terrace]);
    expect(z(3, 4)).toBeCloseTo(10 * 0.3048, 6);
  });
  it('blends back to the court along its ramp only', () => {
    const z = terracedPlane(survey, court, [terrace]);
    expect(z(9 + 25, 0)).toBeCloseTo(5 * 0.3048, 6); // halfway down the ramp
    expect(z(9 + 60, 0)).toBe(0);                    // past the ramp
    expect(z(0, 20)).toBe(0);                        // beside the terrace, off the ramp: the court (behind its wall)
  });
  it('is the court when there are no terraces', () => {
    expect(terracedPlane(survey, court, undefined)).toBe(court);
  });
});
