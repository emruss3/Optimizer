import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RenderUnavailable, fallbackStill } from './RenderUnavailable';
import { classifyRenderFallback } from './renderFallback';

const scene = { key: 'parcel|scheme', planRevision: 'p1', appearanceRevision: 'a1' };
const still = { identity: scene, src: 'data:image/jpeg;base64,test' };

describe('3D fallback', () => {
  it('returns to the same plan and avoids retrying an unsupported graphics context', () => {
    const onBack = vi.fn(), onRetry = vi.fn();
    render(<RenderUnavailable noWebgl scene={scene} still={still} onBack={onBack} onRetry={onRetry} />);
    expect(screen.getByText(/Illustrated still of this revision/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry 3D' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to 2D Plan' }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('labels changed appearances and never shows a still from another scheme', () => {
    expect(fallbackStill({ ...scene, appearanceRevision: 'a2' }, still)?.current).toBe(false);
    expect(fallbackStill({ ...scene, style: 'brick' }, { ...still, identity: { ...scene, style: 'infill' } })?.current).toBe(false);
    expect(fallbackStill({ ...scene, planRevision: 'p2' }, still)?.current).toBe(false);
    expect(fallbackStill({ ...scene, key: 'parcel|other' }, still)).toBeNull();
    expect(fallbackStill(undefined, still)).toBeNull();
  });

  it('allows retry after a context loss without attempting a second renderer automatically', () => {
    expect(classifyRenderFallback(new Error('WebGL context lost'))).toBe('interrupted');
    const retry = vi.fn();
    render(<RenderUnavailable noWebgl={false} scene={scene} onRetry={retry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry 3D' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
