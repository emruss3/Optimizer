import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { describe3dFailure, read3dReadiness } from './observe-3d.mjs';

test('distinguishes an unsupported renderer from a still-building plan', () => {
  const observe = (elements, text = '') => {
    vi.stubGlobal('document', { querySelector: selector => elements[selector], body: { innerText: text } });
    try { return read3dReadiness(); } finally { vi.unstubAllGlobals(); }
  };
  assert.equal(observe({ '[data-testid="massing-no-webgl"]': {} }), 'no-webgl');
  assert.equal(observe({ '[data-testid="massing-unavailable"]': {} }), 'interrupted');
  const view = '[data-testid="massing-3d"]';
  assert.equal(observe({ [view]: { getAttribute: k => k === 'data-rendered' ? 'pbr' : 'false' } }), false);
  assert.equal(observe({ [view]: { getAttribute: k => k === 'data-rendered' ? 'pbr' : 'true' } }), 'ready');
  assert.equal(observe({}, 'Generate a plan to see the 3D massing'), 'no plan');
});

test('unsupported and interrupted states still fail an asserted render', () => {
  assert.match(describe3dFailure('no-webgl', 100), /WebGL is unavailable/);
  assert.match(describe3dFailure('interrupted', 100), /interrupted/);
  assert.match(describe3dFailure(null, 12_000), /12 s/);
  assert.equal(describe3dFailure('ready', 100), null);
});
