import { describe, expect, it, vi } from 'vitest';
import { withSheetChromeForCapture } from './sheetChromeCapture';

describe('withSheetChromeForCapture (UI-1)', () => {
  it('turns chrome on for capture then restores the prior value', async () => {
    let chrome = false;
    const setChrome = vi.fn((value: boolean | ((prev: boolean) => boolean)) => {
      chrome = typeof value === 'function' ? value(chrome) : value;
    });
    const capture = vi.fn(() => {
      expect(chrome).toBe(true);
    });
    withSheetChromeForCapture(setChrome, capture);
    expect(chrome).toBe(true);
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    expect(capture).toHaveBeenCalledTimes(1);
    expect(chrome).toBe(false);
  });

  it('restores true when chrome was already on', async () => {
    let chrome = true;
    const setChrome = vi.fn((value: boolean | ((prev: boolean) => boolean)) => {
      chrome = typeof value === 'function' ? value(chrome) : value;
    });
    withSheetChromeForCapture(setChrome, () => undefined);
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    expect(chrome).toBe(true);
  });
});
