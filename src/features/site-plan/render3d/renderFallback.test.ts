import { expect, it } from 'vitest';
import { classifyRenderFallback } from './renderFallback';

it('does not mount a second WebGL renderer after the browser refuses the first', () => {
  expect(classifyRenderFallback(new Error('Error creating WebGL context.'))).toBe('no-webgl');
  expect(classifyRenderFallback(new Error('A WebGL context could not be created.'))).toBe('no-webgl');
  expect(classifyRenderFallback(new Error('Texture build failed'))).toBe('simple-massing');
});
