import { describe, it, expect } from 'vitest';
import { maximizeCandidates, searchMaxUnits, type MfChanges } from './mfMaximize';
import type { MfFeedbackRealized } from './generateMfPlan';

const PARTIS = ['street_bar_parking_behind', 'L_scheme_bar_on_frontage_wing_deep', 'perpendicular_bars_court_to_street', 'surface'];

describe('apartment notes that ask for more homes search for the most (owner, 12-02)', () => {
  it('tries the AI change first, then every parti with one to three buildings at its depth', () => {
    const base: MfChanges = { pattern: 'L_scheme_bar_on_frontage_wing_deep', params: { bar_count: 2, bar_depth_ft: 65 } };
    const c = maximizeCandidates(base, PARTIS);
    expect(c[0]).toEqual(base);
    expect(c).toHaveLength(12); // the AI's own change is also one of the 12 grid points
    expect(c.every(x => x.params.bar_depth_ft === 65)).toBe(true);
    expect(new Set(c.map(x => x.pattern))).toEqual(new Set(PARTIS));
  });

  it('keeps the plan with the most homes the engine could build, skipping failures', async () => {
    const units: Record<string, number | null> = { 'street_bar_parking_behind|1': 82, 'street_bar_parking_behind|2': 87, 'surface|3': null };
    const realize = async (c: MfChanges): Promise<MfFeedbackRealized> => {
      const k = `${c.pattern}|${c.params.bar_count}`;
      const u = k in units ? units[k]! : 60;
      return u == null
        ? { plan: null, checks: null, baseChecks: null, applied: null, error: 'planner_drive_network_disconnected' }
        : { plan: { units: u } as never, checks: { units: u }, baseChecks: null, applied: null, error: null };
    };
    const r = await searchMaxUnits(maximizeCandidates({ pattern: null, params: {} }, PARTIS), realize);
    expect(r.best?.units).toBe(87);
    expect(r.best?.changes).toEqual({ pattern: 'street_bar_parking_behind', params: { bar_count: 2, bar_depth_ft: 64 } });
    expect(r.built).toBe(r.tried - 1);
  });

  it('stops once the by-right count is reached', async () => {
    let calls = 0;
    const realize = async (): Promise<MfFeedbackRealized> => { calls++; return { plan: {} as never, checks: { units: 110 }, baseChecks: null, applied: null, error: null }; };
    const r = await searchMaxUnits(maximizeCandidates({ pattern: null, params: {} }, PARTIS), realize, { target: 110 });
    expect(calls).toBe(1);
    expect(r.best?.units).toBe(110);
  });
});
