import { expect, it } from 'vitest';
import { stillVerticalFov, UHD_STILL } from './nativeStill';

it('makes the native still 3840 × 2160 and never crops the live horizontal viewing angle', () => {
  expect(UHD_STILL).toEqual({ width: 3840, height: 2160 });
  expect(stillVerticalFov(42, 1)).toBeCloseTo(42);
  expect(stillVerticalFov(42, 16 / 9)).toBeCloseTo(42);
  const out = stillVerticalFov(42, 32 / 9);
  expect(out).toBeGreaterThan(42);
  expect(Math.tan(out * Math.PI / 360) * 16 / 9).toBeCloseTo(Math.tan(42 * Math.PI / 360) * 32 / 9);
});
