import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { OutcomeLine } from './PlanFeedback';

const state = (p: Partial<Parameters<typeof OutcomeLine>[0]>) => {
  const { unmount } = render(<OutcomeLine changed={false} dismissed={false} redrawing={false} sawRedraw={false} newRevision={false} count={2} why={null} {...p} />);
  const el = screen.getByTestId('plan-feedback-outcome');
  const out = [el.getAttribute('data-state'), el.textContent];
  unmount();
  return out;
};

describe('the AI editor shows that it is working (owner, 12-01: "We need a loading bar or something")', () => {
  it('a moving bar and the seconds so far while the redraw starts and runs; none once it lands', () => {
    render(<OutcomeLine changed dismissed={false} redrawing={false} sawRedraw={false} newRevision={false} count={2} why={null} elapsedSec={7} />);
    expect(screen.getByTestId('plan-feedback-outcome').textContent).toContain('Starting the redraw… · 7 s');
    expect(screen.getByTestId('plan-feedback-progress')).toBeTruthy();
  });
  it('no bar after the redraw lands', () => {
    render(<OutcomeLine changed dismissed={false} redrawing={false} sawRedraw newRevision count={2} why={null} elapsedSec={9} />);
    expect(screen.queryByTestId('plan-feedback-progress')).toBeNull();
  });
});

describe('the AI editor says what happened to the plan (owner, 12-01: "I can\'t tell if anything is actually happening")', () => {
  it('no change: says so first, with the reason', () => {
    expect(state({ why: 'No setting places a garage entrance.' })).toEqual(['unchanged', 'No change to the plan. No setting places a garage entrance.']);
  });
  it('changed: starting, redrawing, then redrawn on the new revision, or the redraw failed', () => {
    expect(state({ changed: true })[0]).toBe('starting');
    expect(state({ changed: true, redrawing: true })).toEqual(['redrawing', 'Redrawing the plan with 2 setting changes…']);
    expect(state({ changed: true, sawRedraw: true, newRevision: true })[0]).toBe('redrawn');
    expect(state({ changed: true, sawRedraw: true, newRevision: false })[0]).toBe('same');
    expect(state({ changed: true, sawRedraw: true, runError: 'canceling statement due to statement timeout' })).toEqual(['failed', 'The redraw failed: canceling statement due to statement timeout. The plan on screen is unchanged; Undo this change or try the note again.']);
    expect(state({ changed: true, dismissed: true })[0]).toBe('undone');
  });
});
