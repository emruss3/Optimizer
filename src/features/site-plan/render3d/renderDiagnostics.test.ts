import { describe, expect, it } from 'vitest';
import { FrameLog, percentile, pixelDiff, pixelMeans } from './renderDiagnostics';

describe('render diagnostics', () => {
  it('reads percentiles by nearest rank and keeps a bounded frame log', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([10, 20, 30, 40], 95)).toBe(40);
    const log = new FrameLog(3);
    [5, 50, 16, 17].forEach(v => log.add(v));
    expect(log.stats()).toEqual({ count: 3, p50: 17, p95: 50, max: 50 });
    log.add(Number.NaN);
    expect(log.stats().count).toBe(3);
  });
  it('measures the mean colour of a frame and how much two frames differ', () => {
    const grey = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255]);
    const lighter = new Uint8ClampedArray([120, 120, 120, 255, 100, 100, 100, 255]);
    expect(pixelMeans(grey)).toEqual({ luma: 100, r: 100, g: 100, b: 100 });
    expect(pixelDiff(grey, lighter)).toEqual({ mean: 10, changedShare: 0.5 });
    expect(pixelDiff(grey, grey)).toEqual({ mean: 0, changedShare: 0 });
  });
});
