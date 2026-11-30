import { describe, it, expect } from 'vitest';
import { RENDER_SERVICE_CONFIGURED, RENDER_ACTION_EVENT } from './renderActions';

describe('renderActions', () => {
  it('exposes the 4K action channel name', () => {
    expect(RENDER_ACTION_EVENT).toBe('pp:render-action');
  });

  it('treats an unset VITE_RENDER_SERVICE_URL as offline (no worker claim)', () => {
    // Vitest / Vite leave the optional env empty unless a test harness sets it.
    // Production live proof (2026-11-30): compiled bundle has RENDER_SERVICE_CONFIGURED = false.
    expect(typeof RENDER_SERVICE_CONFIGURED).toBe('boolean');
    expect(RENDER_SERVICE_CONFIGURED).toBe(false);
  });
});
