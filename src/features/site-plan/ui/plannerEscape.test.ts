import { describe, it, expect, vi } from 'vitest';
import { plannerEscape, leavingAsksFirst } from './plannerEscape';

describe('Escape in the planner (audit 12-10: it closed the whole planner with a draft on the sheet)', () => {
  it('closes the top open panel or dialog only, and does not leave', () => {
    const leave = vi.fn(), closeSheets = vi.fn(), closeStudio = vi.fn();
    const did = plannerEscape({
      selfClosingOpen: false,
      layers: [{ open: false, close: vi.fn() }, { open: true, close: closeSheets }, { open: true, close: closeStudio }],
      leave,
    });
    expect(did).toBe('closed-panel');
    expect(closeSheets).toHaveBeenCalledTimes(1);
    expect(closeStudio).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
  });

  it('leaves the key to a small panel that closes itself', () => {
    const leave = vi.fn(), close = vi.fn();
    expect(plannerEscape({ selfClosingOpen: true, layers: [{ open: true, close }], leave })).toBe('left-to-panel');
    expect(close).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
  });

  it('asks to leave only when nothing is open', () => {
    const leave = vi.fn();
    expect(plannerEscape({ selfClosingOpen: false, layers: [{ open: false, close: vi.fn() }], leave })).toBe('asked-to-leave');
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('asks before leaving a draft, and not a saved version or an empty sheet', () => {
    expect(leavingAsksFirst(false)).toBe(true);
    expect(leavingAsksFirst(true)).toBe(false);
    expect(leavingAsksFirst(null)).toBe(false);
  });
});
