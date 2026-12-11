import { describe, expect, it } from 'vitest';
import { planHomesOf } from './planHomes';

describe('planHomesOf: the plan\'s homes from saved or engine metrics', () => {
  it('reads units over the pre-layout estimate (1011 21st Ave N, 12-11: units 127, units_est 72)', () => {
    expect(planHomesOf({ units: 127, units_est: 72 })).toBe(127);
  });
  it('reads a scheme saved with units only (498 saved multifamily schemes on live, 12-11, showed no homes)', () => {
    expect(planHomesOf({ units: 64 })).toBe(64);
  });
  it('falls back to the legacy name, and is missing, not zero, with neither', () => {
    expect(planHomesOf({ units_est: 42 })).toBe(42);
    expect(planHomesOf({ units_est: '42' })).toBe(42);
    expect(planHomesOf({ gfa_sqft: 1000 })).toBeNull();
    expect(planHomesOf(null)).toBeNull();
  });
});
