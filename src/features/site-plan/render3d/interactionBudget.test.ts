import { describe, expect, it } from 'vitest';
import { CAMERA_IDLE_MS, motionBuffer, isMotionFrame } from './interactionBudget';

describe('large-site viewport interaction budget', () => {
  it.each([[800, 535], [1600, 1070], [3840, 2160], [2, 2]])('fits a %sx%s drawing buffer without changing the aspect materially', (w, h) => {
    const moving = motionBuffer(w, h);
    expect(moving.width * moving.height).toBeLessThanOrEqual(420_000);
    expect(moving.width).toBeLessThan(w);
    expect(moving.height).toBeLessThan(h);
    expect(Math.abs(moving.width - moving.height * w / h)).toBeLessThanOrEqual(Math.max(1, w / h));
  });

  it('shows the cheap frame first and restores full quality only after damping has stopped', () => {
    expect(isMotionFrame(0, false, -Infinity, 0)).toBe(true);
    expect(isMotionFrame(1, true, -Infinity, 3000)).toBe(true);
    expect(isMotionFrame(10, false, 1000, 1012)).toBe(true);
    expect(isMotionFrame(20, false, 1150, 1000 + CAMERA_IDLE_MS)).toBe(true);
    expect(isMotionFrame(20, false, 1150, 1150 + CAMERA_IDLE_MS)).toBe(false);
  });
});
