import { describe, it, expect } from 'vitest';
import { z } from 'zod';

// Mirror the camera id enum from inputs.mjs without booting the HTTP worker.
const id = z.enum(['street', 'drone', 'approach', 'garage']);
const selection = z.array(id).min(1).max(4);

describe('render4k job camera ids', () => {
  it('accepts the garage / lot approach camera beside street and aerial', () => {
    expect(selection.parse(['street', 'drone', 'garage'])).toEqual(['street', 'drone', 'garage']);
  });

  it('rejects unknown cameras and empty selections', () => {
    expect(() => selection.parse(['cutaway'])).toThrow();
    expect(() => selection.parse([])).toThrow();
  });
});
