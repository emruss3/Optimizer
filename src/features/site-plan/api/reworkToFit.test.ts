import { describe, it, expect } from 'vitest';
import { needsRework, reworkToFitWarning, REWORK_TO_FIT_CODE } from './reworkToFit';

// the stored 12-09 answer for 468 Ponder Pl (fid 659461), as the audit read it (docs/audit/2026-12-10/mf.md, finding 3)
const PONDER_SKIPPED = { version: 'rework_to_fit_v2', skipped: 'no time left in this call for a redraw' };

describe('rework-to-fit that did not run is said on the sheet (MF-3, MAX-6)', () => {
  it('a skipped rework is a warning in the engine\'s own words, with the home count stated and not lowered', () => {
    const w = reworkToFitWarning({ rework_to_fit: PONDER_SKIPPED }, 101);
    expect(w?.code).toBe(REWORK_TO_FIT_CODE);
    expect(w?.state).toBe('skipped');
    expect(w?.headline).toBe('Rework to fit did not run.');
    expect(w?.detail).toBe('The engine reported "no time left in this call for a redraw", so the buildings were not redrawn to hold all 101 homes and their floors may hold fewer. The count stays at 101 homes.');
    expect(w?.message).toBe(`${w?.headline} ${w?.detail}`);
    // the fitted count (95 on that plan) is not the count the sheet is told to show
    expect(w?.message).not.toMatch(/\b95\b/);
  });

  it('says so without a home count, and when the engine gives no reason', () => {
    expect(reworkToFitWarning({ rework_to_fit: PONDER_SKIPPED })?.detail)
      .toBe('The engine reported "no time left in this call for a redraw", so the buildings were not redrawn to hold every planned home and their floors may hold fewer. The home count is not lowered.');
    expect(reworkToFitWarning({ rework_to_fit: { skipped: true } }, 12)?.detail)
      .toBe('The engine skipped it and gave no reason, so the buildings were not redrawn to hold all 12 homes and their floors may hold fewer. The count stays at 12 homes.');
    expect(reworkToFitWarning({ rework_to_fit: { skipped: 'out of time.' } }, 1_250)?.detail).toMatch(/reported "out of time", .* all 1,250 homes .* stays at 1,250 homes\./);
  });

  it('a plan with no rework answer, or one whose rework ran, carries no warning', () => {
    expect(reworkToFitWarning(null, 101)).toBeNull();
    expect(reworkToFitWarning({}, 101)).toBeNull();
    expect(reworkToFitWarning({ rework_to_fit: null }, 101)).toBeNull();
    expect(reworkToFitWarning({ rework_to_fit: 'skipped' }, 101)).toBeNull();
    expect(reworkToFitWarning({ rework_to_fit: { skipped: false } }, 101)).toBeNull();
    // the engine's answer when the redraw ran (fn_mf_frontage_plan_fitted)
    expect(reworkToFitWarning({ rework_to_fit: { version: 'rework_to_fit_v2', homes_planned: 101, floor_fit_first_draw: 95, floor_fit: 101, held: true,
      note: 'the buildings were redrawn larger until their floors hold the planned homes' } }, 101)).toBeNull();
  });

  it('needsRework is true only for the pending answer the engine does not send yet', () => {
    expect(needsRework({ rework_to_fit: { pending: true, target_homes: 101 } })).toBe(true);
    expect(needsRework({ rework_to_fit: { pending: false } })).toBe(false);
    expect(needsRework({ rework_to_fit: { pending: 'true' } })).toBe(false);
    expect(needsRework({ rework_to_fit: PONDER_SKIPPED })).toBe(false);
    expect(needsRework({})).toBe(false);
    expect(needsRework(null)).toBe(false);
  });

  it('a pending rework the app does not run yet is reported as not run, with the homes it was to fit', () => {
    const w = reworkToFitWarning({ rework_to_fit: { pending: true, target_homes: 101 } }, 101);
    expect(w?.state).toBe('pending');
    expect(w?.headline).toBe('Rework to fit has not run.');
    expect(w?.detail).toBe('The engine asked for a redraw of the buildings to fit 101 homes in a further request, which this version of the app does not make. Until it runs, the floors may hold fewer homes. The count stays at 101 homes.');
    // no target on the answer: the plan's own count is the one to fit
    expect(reworkToFitWarning({ rework_to_fit: { pending: true } }, 117)?.detail).toMatch(/to fit 117 homes in a further request/);
    expect(reworkToFitWarning({ rework_to_fit: { pending: true } })?.detail).toMatch(/to fit the planned homes in a further request.*The home count is not lowered\./);
  });
});
