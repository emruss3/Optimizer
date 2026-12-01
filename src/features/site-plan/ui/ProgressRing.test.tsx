import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ProgressRing, estimatedPercent } from './ProgressRing';

describe('the loading ring', () => {
  it('estimates from the time elapsed and never reads 100% while the work runs', () => {
    expect(estimatedPercent(0, 4000)).toBe(0);
    expect(estimatedPercent(4000, 4000)).toBe(63);
    expect(estimatedPercent(8000, 4000)).toBe(86);
    expect(estimatedPercent(600000, 4000)).toBe(95);
  });
  it('counts up in the box, and says the percentage is an estimate', () => {
    vi.useFakeTimers();
    render(<ProgressRing label="Pricing the plan" typicalMs={4000} />);
    const ring = screen.getByTestId('progress-ring');
    expect(ring.getAttribute('data-percent')).toBe('0');
    act(() => { vi.advanceTimersByTime(4000); });
    expect(Number(ring.getAttribute('data-percent'))).toBeGreaterThanOrEqual(60);
    expect(ring.textContent).toContain('%');
    expect(ring.getAttribute('title')).toMatch(/estimated/);
    vi.useRealTimers();
  });
});
