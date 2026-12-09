import { describe, expect, it } from 'vitest';
import { entryStepSlabs } from './entrySteps';

const FT = 0.3048;
describe('the engine entry ramp and stairs in the 3D', () => {
  it('draws one tread per riser, stepping from the door down to the court', () => {
    const s = entryStepSlabs('b1', [[0, 0], [10, 0]], 'stairs', 3 * FT, 5);
    expect(s).toHaveLength(5);
    const tops = s.map(t => t.polygon[0]![0]![2]! + t.elevation);
    for (let i = 1; i < tops.length; i++) expect(tops[i]!).toBeLessThan(tops[i - 1]!);
    expect(tops[0]!).toBeLessThan(0);
    expect(tops[tops.length - 1]!).toBeGreaterThan(-3 * FT);
    expect(s[0]!.label).toBe('Entry stairs · 5 risers · 3.0 ft rise');
  });
  it('slices a ramp up to a court above the door', () => {
    const s = entryStepSlabs('b1', [[0, 0], [12, 0]], 'ramp', -1, 1);
    expect(s.length).toBe(40);
    const tops = s.map(t => t.polygon[0]![0]![2]! + t.elevation);
    expect(tops[0]!).toBeGreaterThan(0); expect(tops[39]!).toBeCloseTo(1 - 1 / 80, 3);
    // 5 ft wide
    const r = s[0]!.polygon[0]!;
    expect(Math.hypot(r[2]![0]! - r[1]![0]!, r[2]![1]! - r[1]![1]!)).toBeCloseTo(5 * FT, 6);
  });
  it('draws nothing for a walk', () => {
    expect(entryStepSlabs('b1', [[0, 0], [10, 0]], 'walk', 0.1)).toEqual([]);
  });
});
