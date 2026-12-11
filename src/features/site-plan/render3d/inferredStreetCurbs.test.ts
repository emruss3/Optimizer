import { describe, expect, it } from 'vitest';
import type { Polygon as ClipPolygon } from 'polygon-clipping';
import type { MassingData } from '../ui/massingData';
import { inferredStreetCurbs } from './siteScene';

// A street laid between parcels, 66 ft by 26 ft (20 m by 8 m), counter-clockwise, as streetSurface gives one.
const street: ClipPolygon = [[[0, 0], [20, 0], [20, 8], [0, 8], [0, 0]]];
const plan = (over: Partial<Pick<MassingData, 'polygons' | 'roads' | 'curbs'>> = {}) =>
  ({ polygons: [], roads: [], curbs: [], ...over }) as unknown as Pick<MassingData, 'polygons' | 'roads' | 'curbs'>;
/** the length of curb within `r` of a point */
const near = (curbs: ReturnType<typeof inferredStreetCurbs>, x: number, y: number, r: number) =>
  curbs.some(c => c.path.some((p, i) => {
    const q = c.path[i + 1];
    if (!q) return false;
    const dx = q[0]! - p[0]!, dy = q[1]! - p[1]!, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]!) * dx + (y - p[1]!) * dy) / l2));
    return Math.hypot(x - p[0]! - t * dx, y - p[1]! - t * dy) < r;
  }));

describe('the curbs of a street laid between parcels, as lines of the single ground mesh (ground mesh step 8)', () => {
  it('run all round a street with nothing beside it, as one closed line with the street on its left', () => {
    const curbs = inferredStreetCurbs(plan(), [street], []);
    expect(curbs).toHaveLength(1);
    const path = curbs[0]!.path;
    expect(path[0]).toEqual(path[path.length - 1]);
    let area = 0;
    for (let i = 0; i + 1 < path.length; i++) area += path[i]![0]! * path[i + 1]![1]! - path[i + 1]![0]! * path[i]![1]!;
    expect(area / 2).toBeCloseTo(160, 0);
    expect(curbs[0]!.owner).toBe('streets:gap-0:curb');
  });

  it('stop where a curb of the plan\'s own meets the street: a court\'s curb at a drive\'s mouth is not run over by the street\'s (onPlanCurb, 451 Ponder Pl)', () => {
    // a drive's curb running north from the street's north edge at x = 10
    const curbs = inferredStreetCurbs(plan({ curbs: [{ id: 'drive:0', paving: 'drive', kind: 'drive', path: [[10, 8], [10, 20]] }] as MassingData['curbs'] }), [street], []);
    // (the drive's curb, gutter and back cover 2 ft 6 in of the street's edge, from 9.4 to 10.18 m: the street's curb is
    // open over the half-metre pieces of its edge whose middle lies there)
    expect(near(curbs, 9.75, 8, 0.2)).toBe(false);
    // and runs on either side of it
    expect(near(curbs, 5, 8, 0.05)).toBe(true);
    expect(near(curbs, 15, 8, 0.05)).toBe(true);
    expect(curbs.every(c => /^streets:gap-0-\d+:curb$/.test(c.owner))).toBe(true);
  });

  it('stop where the plan\'s paving, another such street or a mapped street lies outside the edge', () => {
    const drive = { id: 'd', kind: 'driveway', polygon: [[[12, 8], [14, 8], [14, 14], [12, 14], [12, 8]]] };
    const other: ClipPolygon = [[[20, 0], [30, 0], [30, 8], [20, 8], [20, 0]]];
    const curbs = inferredStreetCurbs(plan({ polygons: [drive] as MassingData['polygons'], roads: [{ path: [[-10, -3], [30, -3]] }] as MassingData['roads'] }), [street, other], []);
    expect(near(curbs, 13, 8, 0.1)).toBe(false);
    expect(near(curbs, 20, 4, 0.1)).toBe(false);
    // the south edge lies within half a mapped street's width of its centre line
    expect(near(curbs, 10, 0, 0.1)).toBe(false);
    expect(near(curbs, 5, 8, 0.05)).toBe(true);
  });

  it('draw no curb along an edge the parcel\'s lawn or a neighbour\'s is drawn over (1023 21st Ave N: the street ran under the parcel)', () => {
    const lawn = [[[-5, 4], [25, 4], [25, 20], [-5, 20], [-5, 4]]];
    const curbs = inferredStreetCurbs(plan(), [street], [], [lawn]);
    expect(near(curbs, 10, 8, 0.1)).toBe(false);
    expect(near(curbs, 10, 0, 0.05)).toBe(true);
  });
});
