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
});
