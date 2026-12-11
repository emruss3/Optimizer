/** Where the mains run on a plan with no designed street (site audit 12-10, NUM-6 / GP-4 / TH-2). */
import { describe, expect, it } from 'vitest';
import { centrelines, serviceCorridors } from './serviceCorridor';

type P = [number, number];
const FT = 0.3048;
const rect = (x: number, y: number, w: number, d: number): P[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
const length = (l: P[]) => l.slice(1).reduce((t, q, i) => t + Math.hypot(q[0] - l[i]![0], q[1] - l[i]![1]), 0);
const total = (lines: Array<{ path: P[] }>) => lines.reduce((t, l) => t + length(l.path), 0);

describe('the centreline of a strip of pavement', () => {
  it('runs down the middle of a straight alley, end to end less half its width at each end', () => {
    // a 300 ft alley, 24 ft wide
    const lines = centrelines([rect(0, 0, 300 * FT, 24 * FT)]);
    expect(lines).toHaveLength(1);
    const l = lines[0]!;
    expect(length(l.path) / FT).toBeGreaterThan(300 - 24 - 4);
    expect(length(l.path) / FT).toBeLessThanOrEqual(300);
    for (const p of l.path) expect(Math.abs(p[1] - 12 * FT)).toBeLessThan(0.6);
    expect(l.halfM / FT).toBeGreaterThan(10);
    expect(l.halfM / FT).toBeLessThan(13);
    expect(l.ends).toEqual([true, true]);
  });

  it('follows an alley drawn at an angle', () => {
    const a = (25 * Math.PI) / 180, turn = (p: P): P => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
    const lines = centrelines([rect(0, 0, 80, 7).map(turn)]);
    expect(lines).toHaveLength(1);
    const [from, to] = [lines[0]!.path[0]!, lines[0]!.path[lines[0]!.path.length - 1]!];
    expect(Math.abs(Math.atan2(to[1] - from[1], to[0] - from[0]) * 180 / Math.PI)).toBeCloseTo(25, 0);
    expect(length(lines[0]!.path)).toBeGreaterThan(70);
  });

  it('splits a T into three runs that meet at the junction', () => {
    // a 7 m alley running 100 m east, and a 7 m leg running 40 m north from its middle (one outline)
    const tee: P[] = [[0, 0], [100, 0], [100, 7], [53.5, 7], [53.5, 47], [46.5, 47], [46.5, 7], [0, 7]];
    const lines = centrelines([tee]);
    expect(lines).toHaveLength(3);
    const joints = lines.flatMap(l => [l.path[0]!, l.path[l.path.length - 1]!]).filter(p => Math.hypot(p[0] - 50, p[1] - 3.5) < 2.5);
    expect(joints).toHaveLength(3);
    expect(total(lines)).toBeGreaterThan(100 + 40 - 3 * 4);
    expect(total(lines)).toBeLessThan(100 + 44);
  });

  it('goes round a block: a loop alley is taken off round its island, once', () => {
    const lines = centrelines([rect(0, 0, 60, 40), rect(7, 7, 46, 26)]);
    // the middle of a 7 m alley round a 46 x 26 m island: 2 x (53 + 33)
    expect(total(lines)).toBeGreaterThan(2 * (53 + 33) - 8);
    expect(total(lines)).toBeLessThan(2 * (53 + 33) + 4);
  });

  it('does not run a main into a notch shallower than the alley is wide', () => {
    // the same straight alley with a 5 m wide, 3 m deep pocket off one side
    const notched: P[] = [[0, 0], [100, 0], [100, 7], [55, 7], [55, 10], [50, 10], [50, 7], [0, 7]];
    const lines = centrelines([notched]);
    expect(total(lines)).toBeLessThan(100);
    for (const l of lines) for (const p of l.path) expect(p[1]).toBeLessThan(6);
  });
});

describe('the runs the mains follow', () => {
  const alley = { id: 'alley-1', shape: [rect(0, 20, 100, 7)], court: true };
  const street: P[] = [[-50, 0], [150, 0]];

  it('reads each station\'s height off the grading plan', () => {
    const runs = serviceCorridors({ paving: [alley], existing: [street], buildings: [], heightAt: (x, y) => 10 + x * 0.01 + y * 0 });
    const main = runs.find(r => !r.tie)!;
    expect(main.z).toHaveLength(main.pts.length);
    main.pts.forEach((p, i) => expect(main.z[i]).toBeCloseTo(10 + p[0] * 0.01, 6));
    // a station at least every 5 m
    for (let i = 1; i < main.pts.length; i++) expect(Math.hypot(main.pts[i]![0] - main.pts[i - 1]![0], main.pts[i]![1] - main.pts[i - 1]![1])).toBeLessThanOrEqual(5.001);
    expect(main.court).toBe(true);
  });

  it('joins the alley to the public street by the shortest run', () => {
    const runs = serviceCorridors({ paving: [alley], existing: [street], buildings: [], heightAt: () => 0 });
    const tie = runs.filter(r => r.tie);
    expect(tie).toHaveLength(1);
    const [from, to] = [tie[0]!.pts[0]!, tie[0]!.pts[tie[0]!.pts.length - 1]!];
    expect(to[1]).toBeCloseTo(0, 6);
    expect(from[1]).toBeCloseTo(23.5, 0);
    expect(Math.hypot(to[0] - from[0], to[1] - from[1])).toBeLessThan(24.5);
  });

  it('takes the run round a building rather than under it', () => {
    // homes stand between the alley and the street along all of it but the last 15 m
    const runs = serviceCorridors({ paving: [alley], existing: [street], buildings: [rect(-5, 5, 90, 10)], heightAt: () => 0 });
    const tie = runs.find(r => r.tie)!;
    expect(tie.pts[0]![0]).toBeGreaterThan(85);
  });

  it('joins a second piece of pavement to the first, and only the nearer one to the street', () => {
    const back = { id: 'alley-2', shape: [rect(0, 60, 100, 7)], court: true };
    const runs = serviceCorridors({ paving: [alley, back], existing: [street], buildings: [], heightAt: () => 0 });
    const ties = runs.filter(r => r.tie);
    expect(ties.map(t => t.id).sort()).toEqual(['alley-1:tie', 'alley-2:tie']);
    const second = ties.find(t => t.id === 'alley-2:tie')!;
    // from the back alley's middle line (y 63.5) to the front alley's (y 23.5), not all the way to the street
    expect(Math.abs(second.pts[0]![1] - second.pts[second.pts.length - 1]![1])).toBeCloseTo(40, 0);
  });

  it('has nothing to follow on a plan with no alley or street', () => {
    expect(serviceCorridors({ paving: [], existing: [street], buildings: [], heightAt: () => 0 })).toEqual([]);
  });
});
