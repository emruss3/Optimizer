/** The grading plan's line work, shared by the Grading view and the 2D plan's Grading layer (owner, 12-08: "All of
 *  these things need to communicate. The grading plan, 2d design, 3d design, and financials."). */
import { describe, expect, it } from 'vitest';
import { gradingReport } from './gradingReport';
import { chainSegments, gradingOverlay, simplifyLine, smoothLine } from './gradingOverlay';
import type { Terrain } from './terrain';

const FT = 0.3048;
const plane = (h: (x: number, y: number) => number): Terrain => ({
  heightAt: h, outside: () => 0, zeroFt: 500, elevationFt: (x, y) => 500 + h(x, y) / FT, source: 'test', samples: 1, rangeFt: [490, 520],
});
const existing = plane((_x, y) => y * 0.1);
const finishedH = (x: number, y: number) => (y >= 20 && y <= 32 && x >= 0 && x <= 10) ? 2 : (x >= 3 && x <= 7 && y >= 0 && y < 20) ? (y / 20) * 2 : y * 0.1;
const report = gradingReport({
  existing, grade: { terrain: plane(finishedH), pads: new Map([['h1', 2]]), padList: [{ building: 'h1', pad_elevation_ft: 506.6, lowest_ground_ft: 506.6, highest_ground_ft: 510.5, deepest_cut_ft: 3.9, deepest_fill_ft: 0 }], profiles: [], walls: [] },
  polygons: [
    { id: 'h1', building: true, polygon: [[[0, 20], [10, 20], [10, 32], [0, 32], [0, 20]]] },
    { id: 'd1', kind: 'driveway', polygon: [[[3, 0], [7, 0], [7, 20], [3, 20], [3, 0]]] },
  ],
});

describe('the grading overlay', () => {
  it('draws proposed contours only where the grading changes the ground, in the frame it is given', () => {
    // a frame that shifts by (1000, 2000) and doubles: the 2D canvas uses its own projected frame the same way
    const toFrame = ([x, y]: [number, number]): [number, number] => [1000 + 2 * x, 2000 + 2 * y];
    const o = gradingOverlay(report, toFrame);
    expect(o.contours.length).toBeGreaterThan(0);
    const pts = o.contours.flatMap(c => c.lines.flat());
    expect(pts.every(([x, y]) => x > 900 && y > 1900)).toBe(true);
    // the untouched hillside east of the house (x > 25 m) carries no proposed contour
    expect(pts.some(([x]) => (x - 1000) / 2 > 25)).toBe(false);
    expect(o.contours.filter(c => c.index).every(c => c.elevationFt % o.indexFt === 0)).toBe(true);
    // each contour is drawn as joined lines, not loose cell pieces
    expect(o.contours.every(c => c.lines.every(l => l.length >= 2))).toBe(true);
    expect(o.contours.some(c => c.lines.some(l => l.length > 4))).toBe(true);
  });

  it('joins traced pieces into one line and smooths it without moving its ends', () => {
    const lines = chainSegments([[0, 0, 1, 0], [2, 1, 1, 0], [2, 1, 3, 1]]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveLength(4);
    const smooth = smoothLine(lines[0]!);
    expect(smooth[0]).toEqual(lines[0]![0]);
    expect(smooth[smooth.length - 1]).toEqual(lines[0]![3]);
    expect(smooth.length).toBeGreaterThan(4);
  });

  it('straightens a staircase traced along the grid into the line it steps around', () => {
    const stairs: Array<[number, number]> = [];
    for (let k = 0; k < 10; k++) stairs.push([k, k], [k + 1, k]);
    stairs.push([10, 10]);
    const line = simplifyLine(stairs, 0.75);
    expect(line).toEqual([[0, 0], [10, 10]]);
  });

  it('labels the finished floor at the house, and points the driveway arrow downhill', () => {
    const o = gradingOverlay(report, p => p);
    expect(o.floors).toHaveLength(1);
    expect(o.floors[0]!.text).toMatch(/^FF \d+\.\d$/);
    expect(o.floors[0]!.at[0]).toBeCloseTo(5, 0);
    expect(o.floors[0]!.at[1]).toBeCloseTo(26, 0);
    const arrow = o.arrows[0]!;
    expect(Math.hypot(...arrow.down)).toBeCloseTo(1, 6);
    // the drive climbs north to the pad, so downhill is south
    expect(arrow.down[1]).toBeLessThan(-0.9);
    // a frame flipped north-down (the Grading view's pixels) flips the arrow with it
    const flipped = gradingOverlay(report, ([x, y]) => [x, -y]);
    expect(flipped.arrows[0]!.down[1]).toBeGreaterThan(0.9);
  });
});
