import { describe, expect, it } from 'vitest';
import { EYE_M, CLICK_REACH_M, WALL_CLEAR_M, groundHit, headingToward, look, step, turn, walkTo, walkerView, zoomFov, type Walker } from './streetWalk';

const slope = (x: number, y: number) => 0.05 * x + 0.02 * y;
const start: Walker = { x: 0, y: 0, heading: 0, pitch: 0 };

describe('street view in the 3D model', () => {
  it('stands the eye 5 ft 3 in above the finished ground, wherever the person is dropped', () => {
    const { eye, target } = walkerView({ x: 10, y: 20, heading: 90, pitch: 0 }, slope);
    expect(eye[2]).toBeCloseTo(slope(10, 20) + EYE_M, 6);
    // facing east: the point ahead is one metre east at the same height
    expect(target[0]).toBeCloseTo(11, 6);
    expect(target[1]).toBeCloseTo(20, 6);
    expect(target[2]).toBeCloseTo(eye[2], 6);
  });

  it('looks around in place and never flips over the top', () => {
    const w = look(start, -30, 200);
    expect(w.heading).toBe(330);
    expect(w.pitch).toBe(80);
    expect([w.x, w.y]).toEqual([0, 0]);
    expect(turn(start, 15).heading).toBe(15);
  });

  it('walks to a clicked point, faces the way it walked, and keeps to the ground', () => {
    const w = walkTo(start, [3, 4]);
    expect([w.x, w.y]).toEqual([3, 4]);
    expect(w.heading).toBeCloseTo(headingToward([0, 0], [3, 4]), 6);
    expect(walkerView(w, slope).eye[2]).toBeCloseTo(slope(3, 4) + EYE_M, 6);
  });

  it('jumps at most about 160 ft per click, as Street View moves to the next spot along the street', () => {
    const w = walkTo(start, [0, 500]);
    expect(w.y).toBeCloseTo(CLICK_REACH_M, 6);
  });

  it('stops short of a wall instead of walking into a building', () => {
    const wall = (x: number, _y: number, dx: number, _dy: number, reach: number) => dx > 0 && 5 - x <= reach ? 5 - x : null;
    const w = walkTo(start, [20, 0], wall);
    expect(w.x).toBeCloseTo(5 - WALL_CLEAR_M, 6);
    // pressed up against it, a step forward goes nowhere
    const stuck = step({ ...w, heading: 90 }, 1, wall);
    expect(stuck.x).toBeCloseTo(w.x, 6);
  });

  it('steps forward and back along the heading without turning', () => {
    const w = step({ ...start, heading: 90 }, 1);
    expect(w.x).toBeCloseTo(0.9, 6);
    expect(w.heading).toBe(90);
    expect(step(w, -1).x).toBeCloseTo(0, 6);
  });

  it('finds where a line of sight meets the ground, and nothing when looking at the sky', () => {
    const hit = groundHit([0, 0, 10], [1, 0, -1], () => 0)!;
    expect(hit[0]).toBeCloseTo(10, 3);
    expect(groundHit([0, 0, 10], [1, 0, 0.2], () => 0, 500)).toBeNull();
    // on a slope it lands on the slope, not on a flat datum
    const onSlope = groundHit([0, 0, 10], [1, 0, -0.5], slope)!;
    expect(10 - 0.5 * onSlope[0]).toBeCloseTo(slope(onSlope[0], onSlope[1]), 3);
  });

  it('zooms the lens between 30 and 90 degrees', () => {
    expect(zoomFov(75, -100000)).toBe(30);
    expect(zoomFov(75, 100000)).toBe(90);
    expect(zoomFov(75, -100)).toBeLessThan(75);
  });
});

describe('the compass name in the camera label', () => {
  it('names the eight points', async () => {
    const { compassPoint } = await import('./streetWalk');
    expect([0, 44, 90, 180, 225, 315, 359].map(compassPoint)).toEqual(['north', 'northeast', 'east', 'south', 'southwest', 'northwest', 'north']);
  });
});
