import { describe, it, expect } from 'vitest';
import { designStateOf, pricingIdentity, currentResult, takeoffGaps } from './designGate';

const takeoff = { kind: 'mf', units: 185, gsf: 190911, stories: 6 };
const opt = { hold_years: 5 };
const done = (key: string) => ({ status: 'done' as const, data: { irr: 0.12 }, key });

describe('design-first underwriting (owner, 12-01)', () => {
  it('prices only a completed design: none without a takeoff or a revision, and nothing while the planner draws', () => {
    expect(designStateOf({ hasTakeoff: false, drawing: false, revision: null })).toBe('none');
    expect(designStateOf({ hasTakeoff: true, drawing: false, revision: null })).toBe('none');
    expect(designStateOf({ hasTakeoff: true, drawing: true, revision: 'r1' })).toBe('drawing');
    expect(designStateOf({ hasTakeoff: true, drawing: false, revision: 'r1' })).toBe('ready');
  });

  it('two revisions with the same units and GSF but different geometry never share a result', () => {
    const a = pricingIdentity({ ogcFid: 553602, revision: 'rev-a', takeoff, options: opt });
    const b = pricingIdentity({ ogcFid: 553602, revision: 'rev-b', takeoff, options: opt });
    expect(a).not.toBe(b);
    expect(currentResult(done(a), b, 'ready', true)).toEqual({ status: 'loading', data: null });
    expect(currentResult(done(a), a, 'ready', true).data).toEqual({ irr: 0.12 });
  });

  it('a result from another parcel, option set or an earlier plan is never shown, and nothing is shown without a design', () => {
    const here = pricingIdentity({ ogcFid: 553602, revision: 'r1', takeoff, options: opt });
    expect(currentResult(done(pricingIdentity({ ogcFid: 659493, revision: 'r1', takeoff, options: opt })), here, 'ready', false).status).toBe('idle');
    expect(currentResult(done(pricingIdentity({ ogcFid: 553602, revision: 'r1', takeoff, options: { hold_years: 7 } })), here, 'ready', false).data).toBeNull();
    expect(currentResult(done(here), here, 'drawing', true)).toEqual({ status: 'idle', data: null });
    expect(currentResult(done(here), here, 'none', true)).toEqual({ status: 'idle', data: null });
  });

  it('returns a current terminal error for retry, never a stale one or stale loading state', () => {
    const failed = { status: 'error' as const, data: null, key: 'A', error: 'pricing did not respond' };
    expect(currentResult(failed, 'A', 'ready', true)).toEqual(failed);
    expect(currentResult(failed, 'B', 'ready', true)).toEqual({ status: 'loading', data: null });
    expect(currentResult({ status: 'loading', data: null, key: 'A' }, 'B', 'ready', false)).toEqual({ status: 'idle', data: null });
  });

  it('validates the takeoff for its product: missing quantities stop pricing instead of counting as zero', () => {
    expect(takeoffGaps({ kind: 'mf', units: 185, gsf: 190911 })).toEqual([]);
    expect(takeoffGaps({ kind: 'mf', units: 185, gsf: 0 })).toEqual(['gross floor area']);
    expect(takeoffGaps({ kind: 'sf', units: 24, siteAcres: 6.1, streetFt: 0 })).toEqual([]);
    expect(takeoffGaps({ kind: 'sf', units: 24, siteAcres: null, streetFt: null })).toEqual(['site area', 'street length']);
    expect(takeoffGaps({ kind: 'th', units: 0, siteAcres: 2 })).toEqual(['homes']);
    expect(designStateOf({ hasTakeoff: true, drawing: false, revision: 'r1', gaps: ['street length'] })).toBe('incomplete');
    expect(currentResult({ status: 'done', data: 1, key: 'k' }, 'k', 'incomplete', true)).toEqual({ status: 'idle', data: null });
  });
});
