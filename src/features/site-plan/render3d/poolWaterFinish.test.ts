import { describe, expect, it } from 'vitest';
import { poolWaterTexel } from './poolWaterFinish';

describe('illustrative pool water', () => {
  it('tiles without a seam in either direction and keeps the relief independent from the color', () => {
    for (const [x, y] of [[0, 0], [.125, .64], [.31, .91], [.95, -.03]] as const) {
      const q = poolWaterTexel(x, y);
      expect(poolWaterTexel(x + 1, y).color).toBeCloseTo(q.color, 7);
      expect(poolWaterTexel(x, y + 1).height).toBeCloseTo(q.height, 7);
      expect(q.color).not.toBeCloseTo(q.height, 0);
    }
  });

  it('has restrained highlights and never clips either texture', () => {
    const grid = Array.from({ length: 1024 }, (_, i) => poolWaterTexel((i % 32) / 32, Math.floor(i / 32) / 32));
    const colors = grid.map(q => q.color), height = grid.map(q => q.height);
    expect(Math.min(...colors)).toBeGreaterThan(190);
    expect(Math.max(...colors)).toBeLessThan(250);
    expect(Math.max(...colors) - Math.min(...colors)).toBeGreaterThan(22);
    expect(Math.min(...height)).toBeGreaterThan(0);
    expect(Math.max(...height)).toBeLessThan(255);
  });
});
