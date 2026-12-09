import { describe, expect, it } from 'vitest';
import { CAMERA_IDLE_MS, budgetViewport, elapsedDamping, isMotionFrame, motionBuffer, ORBIT_DAMPING } from './interactionBudget';

describe('large-site viewport interaction budget', () => {
  it.each([[800, 535], [1600, 1070], [3840, 2160], [2, 2]])('fits a %sx%s drawing buffer without changing the aspect materially', (w, h) => {
    const moving = motionBuffer(w, h);
    expect(moving.width * moving.height).toBeLessThanOrEqual(420_000);
    expect(moving.width).toBeLessThan(w);
    expect(moving.height).toBeLessThan(h);
    expect(Math.abs(moving.width - moving.height * w / h)).toBeLessThanOrEqual(Math.max(1, w / h));
  });

  it('uses the cheaper moving path on software even for a 27-home parcel', () => {
    expect(budgetViewport(27, true, false)).toBe(true);
    expect(budgetViewport(27, false, false)).toBe(false);
    expect(budgetViewport(80, false, true)).toBe(false);
    expect(budgetViewport(80, false, false)).toBe(true);
    const size = motionBuffer(1000, 700, true);
    expect(size.width * size.height).toBeLessThanOrEqual(80_000);
  });

  it('decays equally at 15 and 60 frames per second and caps a suspended frame', () => {
    expect(1 - elapsedDamping(1000 / 15)).toBeCloseTo(Math.pow(1 - ORBIT_DAMPING, 4), 8);
    expect(elapsedDamping(1000 / 60)).toBeCloseTo(ORBIT_DAMPING, 8);
    expect(elapsedDamping(2000)).toBe(elapsedDamping(180));
  });

  it('shows the cheap frame first and restores full quality only after damping has stopped', () => {
    expect(isMotionFrame(0, false, -Infinity, 0)).toBe(true);
    expect(isMotionFrame(1, true, -Infinity, 3000)).toBe(true);
    expect(isMotionFrame(10, false, 1000, 1012)).toBe(true);
    expect(isMotionFrame(20, false, 1150, 1000 + CAMERA_IDLE_MS)).toBe(true);
    expect(isMotionFrame(20, false, 1150, 1150 + CAMERA_IDLE_MS)).toBe(false);
  });
});
