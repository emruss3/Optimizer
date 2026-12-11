import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SchemesRail from './SchemesRail';
import { optionsListNeedsSignIn, type MfCandidate } from '../api/generateMfPlan';

const cand = (over: Partial<MfCandidate>): MfCandidate => ({
  id: 'c1',
  createdAt: '2026-07-14T12:00:00Z',
  seed: 1,
  pins: [],
  parentId: null,
  metrics: { units_est: 75, stalls: 52, far: 0.7 },
  contextId: null,
  contextHash: null,
  ...over,
});

describe('SchemesRail (saved candidates keep their context identity)', () => {
  it('marks candidates from an older or pre-contract context; current ones stay clean', () => {
    render(
      <SchemesRail
        candidates={[
          cand({ id: 'current', contextId: 'ctx-active' }),
          cand({ id: 'older', contextId: 'ctx-old' }),
          cand({ id: 'legacy', contextId: null }),
        ]}
        activeId={null}
        onView={() => undefined}
        activeContextId="ctx-active"
        onRegenerateWithCurrentContext={() => undefined}
      />
    );
    // Older-context candidates keep the explicit regenerate action;
    // PRE-CONTRACT candidates now collapse under the stale disclosure
    // (work order 2026-07-20 §4a) instead of rendering as full rows.
    expect(screen.getAllByText('Regenerate with current context')).toHaveLength(1);
    expect(screen.getByTitle(/Saved under an older context version/)).toBeTruthy();
    expect(screen.getByText(/1 older scheme \(pre-context/)).toBeTruthy();
    expect(screen.getByText('stale')).toBeTruthy();
  });

  it('without an active context nothing is flagged (no context to be older than)', () => {
    render(
      <SchemesRail
        candidates={[cand({ id: 'legacy', contextId: null })]}
        activeId={null}
        onView={() => undefined}
        activeContextId={null}
        onRegenerateWithCurrentContext={() => undefined}
      />
    );
    expect(screen.queryByText('Regenerate with current context')).toBeNull();
  });

  it('viewing passes the candidate through untouched; regenerate is a separate explicit action', () => {
    const onView = vi.fn();
    const onRegen = vi.fn();
    const older = cand({ id: 'older', contextId: 'ctx-old' });
    render(
      <SchemesRail
        candidates={[older]}
        activeId={null}
        onView={onView}
        activeContextId="ctx-active"
        onRegenerateWithCurrentContext={onRegen}
      />
    );
    fireEvent.click(screen.getByText('75 u'));
    expect(onView).toHaveBeenCalledWith(older); // carries its STORED contextId
    expect(onRegen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Regenerate with current context'));
    expect(onRegen).toHaveBeenCalledWith(older);
  });
});

describe('SchemesRail (decide between saved schemes)', () => {
  const three = [
    cand({ id: 'c', contextId: 'ctx', createdAt: '2026-07-14T14:00:00Z' }),
    cand({ id: 'b', contextId: 'ctx', createdAt: '2026-07-14T13:00:00Z' }),
    cand({ id: 'a', contextId: 'ctx', createdAt: '2026-07-14T12:00:00Z' }),
  ];

  it('names schemes oldest first and offers Underwrite on each', () => {
    const onUnderwrite = vi.fn();
    render(<SchemesRail candidates={three} activeId={null} onView={() => undefined} onUnderwrite={onUnderwrite} />);
    expect(screen.getByText('Option 1')).toBeTruthy();
    expect(screen.getByText('Option 3')).toBeTruthy();
    expect(screen.getAllByText('Underwrite this scheme')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('scheme-underwrite-a'));
    expect(onUnderwrite).toHaveBeenCalledWith(three[2]);
  });

  it('says margin is priced for the newest schemes only, once the list is longer than that', () => {
    const many = Array.from({ length: 5 }, (_, i) => cand({ id: `s${i}`, contextId: 'ctx', createdAt: `2026-07-14T1${i}:00:00Z` }));
    const { rerender } = render(<SchemesRail candidates={many} activeId={null} onView={() => undefined} />);
    expect(screen.getByTestId('schemes-margin-limit').textContent).toMatch(/priced for the 4 newest schemes/);
    rerender(<SchemesRail candidates={three} activeId={null} onView={() => undefined} />);
    expect(screen.queryByTestId('schemes-margin-limit')).toBeNull();
  });

  it('compares only once two schemes are ticked', () => {
    const onCompare = vi.fn();
    render(<SchemesRail candidates={three} activeId={null} onView={() => undefined} onCompare={onCompare} />);
    const go = screen.getByTestId('schemes-compare') as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByTestId('scheme-pick-a'));
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByTestId('scheme-pick-c'));
    fireEvent.click(go);
    expect(onCompare).toHaveBeenCalledWith([three[0], three[2]]);
  });
});

describe('SchemesRail with nothing stored (audit 12-10: "Compare options" opened a blank panel)', () => {
  it('says there is nothing to compare yet and offers Create another option outside edit mode', () => {
    const create = vi.fn();
    render(<SchemesRail candidates={[]} activeId={null} onView={() => undefined} onCreateOption={create} />);
    expect(screen.getByTestId('schemes-empty').textContent).toMatch(/Nothing to compare yet/);
    fireEvent.click(screen.getByTestId('schemes-create-option'));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('offers no button where no engine can redraw the plan, and says what lists an option', () => {
    render(<SchemesRail candidates={[]} activeId={null} onView={() => undefined} />);
    expect(screen.queryByTestId('schemes-create-option')).toBeNull();
    expect(screen.getByTestId('schemes-empty').textContent).toMatch(/once an apartment or townhome plan is on the sheet/);
  });

  it('says so when the list needs a sign-in, with the way to sign in beside it', () => {
    render(<SchemesRail candidates={[]} activeId={null} onView={() => undefined} needsSignIn signIn={<button>Sign in</button>} onCreateOption={() => undefined} />);
    expect(screen.getByTestId('schemes-sign-in').textContent).toMatch(/Sign in to see the options saved for this parcel/);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByTestId('schemes-empty').textContent).not.toMatch(/Nothing to compare yet/);
  });

  it('reads a refused list as a sign-in, and a plain failure as not one', () => {
    expect(optionsListNeedsSignIn(401, { message: 'Unauthorized' })).toBe(true);
    expect(optionsListNeedsSignIn(400, { code: '42501', message: 'permission denied for function fn_list_mf_candidates' })).toBe(true);
    expect(optionsListNeedsSignIn(500, { message: 'statement timeout' })).toBe(false);
    expect(optionsListNeedsSignIn(200, null)).toBe(false);
  });
});
