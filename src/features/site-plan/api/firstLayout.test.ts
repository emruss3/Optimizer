import { describe, it, expect, vi } from 'vitest';
import { compareOutcome, isPlaceholderLayout } from './firstLayout';
import { ENGINE_BUSY_CODE } from './engineGate';

vi.mock('../../../lib/supabase', () => ({ supabase: null }));

describe('what the engine\'s comparison means for the first layout (live audit 12-10)', () => {
  it('a first layout is a placeholder while its comparison runs and after it fails, and not once it has an answer', () => {
    expect(isPlaceholderLayout({ run: 1, state: 'pending', note: null })).toBe(true);
    expect(isPlaceholderLayout({ run: 1, state: 'failed', note: 'x' })).toBe(true);
    for (const state of ['kept', 'replaced', 'accepted'] as const) expect(isPlaceholderLayout({ run: 1, state, note: null })).toBe(false);
    expect(isPlaceholderLayout(null)).toBe(false);
  });

  it('says the plan is unchanged when the first layout stays', () => {
    expect(compareOutcome({ data: { ai_pick: { picked: 'engine', n_model_designs: 1 } }, error: null }))
      .toEqual({ kind: 'kept', note: 'The engine compared this layout with 1 other layout and kept it. The plan is unchanged.' });
    expect(compareOutcome({ data: { ai_pick: { picked: 'engine' } }, error: null }))
      .toMatchObject({ kind: 'kept', note: expect.stringMatching(/its other layouts and kept it/) });
  });

  it('names the layout that takes the sheet', () => {
    expect(compareOutcome({ data: { ai_pick: { picked: 'podium', engine: { units: 32 }, winner: { units: 48 } } }, error: null }))
      .toEqual({ kind: 'replace', action: 'A podium layout (parking in a garage): 48 homes instead of 32' });
    expect(compareOutcome({ data: { ai_pick: { picked: 'engine_alternative', engine: { units: 32 }, winner: { units: 32 } } }, error: null }))
      .toEqual({ kind: 'replace', action: 'Another engine layout: fewer design flags, same homes' });
  });

  it('gives the cause when the comparison did not finish', () => {
    expect(compareOutcome({ data: null, error: { code: ENGINE_BUSY_CODE, message: 'busy' } }))
      .toMatchObject({ kind: 'failed', cause: expect.stringMatching(/busy with other plans/) });
    expect(compareOutcome({ data: null, error: { code: '57014', message: 'statement timeout' } }))
      .toMatchObject({ kind: 'failed', cause: expect.stringMatching(/longer than the engine allows/) });
    expect(compareOutcome({ data: {}, error: null })).toEqual({ kind: 'failed', cause: 'The engine returned no result for the comparison.' });
  });
});
