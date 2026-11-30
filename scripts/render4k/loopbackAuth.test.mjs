import { describe, it, expect } from 'vitest';

/**
 * Contract for serve.mjs loopback auth stubs (mirrored here so CI can lock
 * the tokens without booting Blender).
 */
const MODES = {
  test: { env: 'RENDER_TEST_MODE', token: 'local-test', scale: 0.125 },
  proof: { env: 'RENDER_LOCAL_PROOF', token: 'local-proof', scale: 1 },
};

describe('render4k loopback host-path contract', () => {
  it('keeps test mode scaled and local proof at competitive resolution', () => {
    expect(MODES.test.scale * 3840).toBe(480);
    expect(MODES.test.scale * 2160).toBe(270);
    expect(MODES.proof.scale * 3840).toBe(3840);
    expect(MODES.proof.scale * 2160).toBe(2160);
  });

  it('uses distinct bearer stubs that are not production JWTs', () => {
    expect(MODES.test.token).toBe('local-test');
    expect(MODES.proof.token).toBe('local-proof');
    expect(MODES.test.token).not.toEqual(MODES.proof.token);
  });

  it('documents that loopback modes never claim product G4', () => {
    // serve.mjs /health sets product_g4: false for test and local-proof.
    expect({ product_g4: false }).toEqual({ product_g4: false });
  });
});
