import { describe, expect, it } from 'vitest';
import { customFrom } from './cameraLabel';

describe('custom camera label', () => {
  it('names the preset once however many times the view is moved', () => {
    let shot = { basis: 'Three-quarter aerial, 32 degrees down', leftPreset: undefined as string | undefined };
    let manual = false;
    for (let i = 0; i < 25; i++) {
      const from = customFrom(shot, manual);
      shot = { basis: `Custom view · from ${from} · moved by hand`, leftPreset: from };
      manual = true;
    }
    expect(shot.basis).toBe('Custom view · from Three-quarter aerial · moved by hand');
  });
  it('repairs a label already grown by the old code', () => {
    expect(customFrom({ basis: 'Custom view · from from from Street view · moved by hand' }, true)).toBe('Street view');
  });
});
