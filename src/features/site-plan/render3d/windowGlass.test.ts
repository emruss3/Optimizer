import type { Material, WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { Surfaces } from './textures';

function windowPanes(photographic: boolean) {
  const surfaces = new Surfaces(photographic);
  return [surfaces.glass(true), surfaces.glass(true, true), surfaces.glass(true, false, true)];
}

it('gives each Review window opacity its own shader regardless of which pane draws first', () => {
  const panes = windowPanes(false);
  const formulas = panes.map(pane => {
    const shader = { fragmentShader: '#include <opaque_fragment>' };
    pane.onBeforeCompile(shader as Parameters<Material['onBeforeCompile']>[0], {} as WebGLRenderer);
    return shader.fragmentShader;
  });
  expect(formulas[0]).toContain('mix(0.26, 0.80, edgeReflection)');
  expect(formulas[1]).toContain('mix(0.32, 0.80, edgeReflection)');
  expect(formulas[2]).toContain('mix(0.06, 0.80, edgeReflection)');

  const keys = panes.map(pane => pane.customProgramCacheKey());
  expect(new Set(keys).size).toBe(3);
  expect(windowPanes(false).map(pane => pane.customProgramCacheKey())).toEqual(keys);
  for (const pane of windowPanes(true)) expect(keys).not.toContain(pane.customProgramCacheKey());
});
