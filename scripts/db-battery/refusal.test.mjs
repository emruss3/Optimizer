import { describe, expect, it } from 'vitest';
import floors from './floors.json';
import { verdictMismatch } from './refusal.mjs';

const floor = floors['480089'];
const refusal = {
  error: 'planner_generation_not_allowed',
  buildability: { verdict: 'unbuildable_depth', suggested_typology: 'single_family',
    max_inscribed_width_ft: 31.4, min_width_ft: 67.3, envelope_sqft: 8039 },
};

describe('live solver refusal floor', () => {
  it('accepts the remeasured depth refusal with a single-family alternative', () => {
    expect(verdictMismatch(floor, refusal)).toBe(null);
  });
  it('does not accept a different reason, a bare label or implausible dimensions', () => {
    for (const patch of [
      { verdict: 'unbuildable_area' }, { suggested_typology: null }, { max_inscribed_width_ft: null },
      { min_width_ft: 30 }, { envelope_sqft: 3752 }, { max_inscribed_width_ft: 65 },
    ]) {
      expect(verdictMismatch(floor, { ...refusal, buildability: { ...refusal.buildability, ...patch } })).not.toBe(null);
    }
    expect(verdictMismatch(floor, { buildings: [{}] })).not.toBe(null);
  });
});
