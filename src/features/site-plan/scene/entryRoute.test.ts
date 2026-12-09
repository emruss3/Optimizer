import { describe, expect, it } from 'vitest';
import { entryRouteLabel, entryRouteMarks, isEntryRouteKind } from './entryRoute';

describe('entry route', () => {
  it('names the route with its rise', () => {
    expect(entryRouteLabel('walk')).toBe('Accessible entry walk');
    expect(entryRouteLabel('ramp', { riseFt: -3.1, rampRuns: 2 })).toBe('Entry ramp 1:12 · 2 runs · 3.1 ft rise');
    expect(entryRouteLabel('stairs', { riseFt: 17.6, risers: 31 })).toBe('Entry stairs · 31 risers · 17.6 ft rise');
  });
  it('draws treads across a stair and nothing on a walk', () => {
    const line = [[0, 0], [10, 0]];
    expect(entryRouteMarks(line, 'walk', 2, 1, true)).toEqual([]);
    const treads = entryRouteMarks(line, 'stairs', 2, 1, true);
    expect(treads.length).toBe(5);
    for (const [p, q] of treads) { expect(p[0]).toBeCloseTo(q[0]); expect(Math.abs(p[1] - q[1])).toBeCloseTo(2); }
  });
  it('points ramp chevrons up the slope', () => {
    const line = [[0, 0], [10, 0]];
    const up = entryRouteMarks(line, 'ramp', 5, 1, true);
    expect(up.length).toBe(4);
    for (const [p, tip] of up) expect(tip[0]).toBeLessThan(p[0]);
    for (const [p, tip] of entryRouteMarks(line, 'ramp', 5, 1, false)) expect(tip[0]).toBeGreaterThan(p[0]);
  });
  it('knows the kinds', () => {
    expect(isEntryRouteKind('ramp')).toBe(true);
    expect(isEntryRouteKind('elevator')).toBe(false);
  });
});
