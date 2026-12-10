import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { EngineWorkingBar, engineWork, engineWorkText } from './EngineWorkingBar';

const idle = { drawing: false, competition: 'done' as const, placing: null, deep: null };

describe('the page says when the engine is still working on the layout (owner, 12-04)', () => {
  it('names the step that matters: drawing, putting a layout on the sheet, comparing, then searching', () => {
    expect(engineWork({ ...idle, drawing: true, competition: 'loading' })).toEqual({ kind: 'drawing' });
    expect(engineWork({ ...idle, placing: 'grid', competition: 'loading' })).toEqual({ kind: 'placing', what: 'grid' });
    expect(engineWork({ ...idle, competition: 'loading', notePattern: 'grid' })).toEqual({ kind: 'comparing', note: 'grid' });
    expect(engineWork({ ...idle, deep: { done: false, stopped: false, triesDone: 3, triesTotal: 12 } })).toEqual({ kind: 'searching', done: 3, total: 12 });
    expect(engineWork({ ...idle, deep: { done: true, stopped: false, triesDone: 12, triesTotal: 12 } })).toBeNull();
    expect(engineWork({ ...idle, deep: { done: false, stopped: true, triesDone: 2, triesTotal: 12 } })).toBeNull();
    expect(engineWork(idle)).toBeNull();
  });

  it('stops when the zoning context has failed: the block on the sheet is the one state shown (audit 12-10)', () => {
    expect(engineWork({ ...idle, drawing: true, contextFailed: true })).toBeNull();
    expect(engineWork({ ...idle, queued: 2, competition: 'loading', contextFailed: true })).toBeNull();
    expect(engineWork({ ...idle, drawing: true, contextFailed: false })).toEqual({ kind: 'drawing' });
  });

  it('says the layout may still change while layouts are compared', () => {
    expect(engineWorkText({ kind: 'comparing', note: 'grid' })).toMatch(/your note applied \(grid\).*may still change/);
  });

  it('shows a moving bar while it works, a filling one while it searches, and nothing when idle', () => {
    const { rerender, container } = render(<EngineWorkingBar work={{ kind: 'comparing', note: null }} />);
    expect(screen.getByTestId('engine-working').getAttribute('data-kind')).toBe('comparing');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBeNull();
    rerender(<EngineWorkingBar work={{ kind: 'searching', done: 6, total: 12 }} />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    rerender(<EngineWorkingBar work={null} />);
    expect(container.querySelector('[data-testid="engine-working"]')).toBeNull();
  });

  it('stays up while the first layout is being compared, and says it is queued while that waits for an engine slot (live audit 12-10)', () => {
    expect(engineWork({ ...idle, firstLayout: true })).toEqual({ kind: 'checking' });
    expect(engineWork({ ...idle, firstLayout: true, queued: 1 })).toEqual({ kind: 'queued', firstLayout: true });
    // the plan itself is waiting: the plain queued line
    expect(engineWork({ ...idle, drawing: true, firstLayout: true, queued: 1 })).toEqual({ kind: 'queued' });
    expect(engineWork({ ...idle, drawing: true, firstLayout: true })).toEqual({ kind: 'drawing' });
    expect(engineWorkText({ kind: 'checking' })).toMatch(/comparing this first layout.*not priced.*may be replaced/);
    expect(engineWorkText({ kind: 'queued', firstLayout: true })).toMatch(/Queued.*first layout.*not priced/);
    expect(engineWorkText({ kind: 'queued' })).toMatch(/Yours starts as soon as one finishes/);
  });
});
