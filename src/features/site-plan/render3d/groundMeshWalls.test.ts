// The ground beside a retaining wall where the plan's own step leaves the wall's line (ground mesh step 8, round 3):
// listed as the plan's where the plan steps off every line of the mesh, and drawn on the piece's own side where a wall's
// last short stretch runs off along a line the step does not follow.
import { describe, expect, it } from 'vitest';
import { buildGroundMesh, PLAN_OFF_LINE, type GroundRegion } from './groundMesh';

const IN = 0.0254;
const GREEN = [90, 140, 70, 255], GREY = [120, 120, 120, 255];
const rect = (x0: number, y0: number, x1: number, y1: number): number[][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const lawn = (ring: number[][], extra: Partial<GroundRegion> = {}): GroundRegion => ({ owner: 'site', slot: 'grass|flat', color: GREEN, priority: 10, rings: [ring], heightClass: 0, ...extra });
const WINDOW: [number, number, number, number] = [0.5, 64.5, 0.5, 64.5];

describe('the ground within 3 ft of a wall, against the plan', () => {
  it('where the plan steps 10 in off the wall\'s line, on no line of the mesh, the ground drawn there is listed as the plan\'s step off its line', () => {
    // a 2 ft step 10 in east of the wall the grading found (x = 30.5): the strip between is drawn on the high side
    const plan = (x: number) => (x > 30.75 ? 0.6 : 0);
    const wall = [[30.5, 5], [30.5, 60]];
    const mesh = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'wall', path: wall, owner: 'retaining:0', slot: 'concrete|flat', color: GREY }], WINDOW, { wallsToCheck: [wall] });
    expect(mesh.stats.wallChecks!.points).toBeGreaterThan(800);
    const off = mesh.stats.steps.find(s => s.between[1] === PLAN_OFF_LINE);
    // every point checked 4 in east of the wall (x = 30.6) is drawn 2 ft off the plan, and listed where it is
    const strip = (off?.at ?? []).filter(([x]) => Math.abs(x - 30.6) < 0.01);
    expect(strip.length).toBeGreaterThan(100);
    expect(strip.every(([, , inches]) => inches > 6 && inches <= 0.6 / IN + 0.1)).toBe(true);
  });
  it('lists nothing where the plan\'s step lies on another line of the mesh, within 3/4 in of it: that line draws it', () => {
    // the same step 10 in east of the wall, with a line of the mesh (a crease) 3/8 in past it: the ground drawn off the
    // plan between the wall and that line is the mesh's own doing, not a step of the plan on no line
    const plan = (x: number) => (x > 30.75 ? 0.6 : 0);
    const wall = [[30.5, 5], [30.5, 60]];
    const mesh = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'wall', path: wall, owner: 'retaining:0', slot: 'concrete|flat', color: GREY },
      { kind: 'crease', path: [[30.76, 5], [30.76, 60]] }], WINDOW, { wallsToCheck: [wall] });
    expect(mesh.stats.wallChecks!.off).toBeGreaterThan(100);
    expect((mesh.stats.steps.find(s => s.between[1] === PLAN_OFF_LINE)?.at ?? []).filter(([x]) => Math.abs(x - 30.6) < 0.01)).toHaveLength(0);
  });
  it('lists nothing where the plan steps on the wall\'s line', () => {
    const plan = (x: number) => (x > 30.5 ? 0.6 : 0);
    const wall = [[30.5, 5], [30.5, 60]];
    const mesh = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80))], [{ kind: 'wall', path: wall, owner: 'retaining:0', slot: 'concrete|flat', color: GREY }], WINDOW, { wallsToCheck: [wall] });
    expect(mesh.stats.wallChecks!.off).toBe(0);
    expect(mesh.stats.steps.find(s => s.between[1] === PLAN_OFF_LINE)).toBeUndefined();
  });
});

describe('a wall whose last stretch is shorter than 4 in', () => {
  it('a piece past its end, between the step\'s run along a lot\'s outline and the stretch\'s own line, takes its own side (0 Union Hill Rd)', () => {
    // the plan steps 21 in along y = 20 to x = 30, then on along the lot's outline, rising 0.15 to 1; the wall the grading
    // traced turns 1 in further north at x = 30 for its last 1 in
    const stepY = (x: number) => (x <= 30 ? 20 : 20 + 0.15 * (x - 30));
    const plan = (x: number, y: number) => (y > stepY(x) ? 0.53 : 0);
    const lot: GroundRegion = { ...lawn([[5, 20], [30, 20], [50, 23], [50, 60], [5, 60]]), owner: 'lot:1', priority: 20 };
    const wall = [[5, 20], [30, 20], [30.023, 20.01]];
    const mesh = buildGroundMesh(plan, [lawn(rect(-10, -10, 80, 80)), lot], [{ kind: 'wall', path: wall, owner: 'retaining:0', slot: 'concrete|flat', color: GREY }], WINDOW);
    let worst = 0;
    for (let x = 30.05; x < 31.5; x += 0.05) for (let y = stepY(x) + 0.01; y < stepY(x) + 0.43 * (x - 30); y += 0.01) worst = Math.max(worst, Math.abs(mesh.heightAt(x, y) - plan(x, y)));
    expect(worst).toBeLessThan(IN);
  });
});
