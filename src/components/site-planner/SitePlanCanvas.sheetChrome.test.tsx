import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { SitePlanCanvas } from './SitePlanCanvas';
import type { Element } from '../../engine/types';

/**
 * UI-1: title block and legend draw only when showSheetChrome is on.
 * Spies on the 2D context — CONCEPT title text is unique to renderTitleBlock.
 */
describe('SitePlanCanvas showSheetChrome (UI-1)', () => {
  const fillText = vi.fn();
  const measureText = vi.fn(() => ({ width: 40 }));
  let originalGetContext: typeof HTMLCanvasElement.prototype.getContext;

  beforeEach(() => {
    fillText.mockClear();
    measureText.mockClear();
    class RO {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', RO);
    originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(function (this: HTMLCanvasElement) {
      const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        scale: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        rect: vi.fn(),
        roundRect: vi.fn(),
        quadraticCurveTo: vi.fn(),
        bezierCurveTo: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        clearRect: vi.fn(),
        clip: vi.fn(),
        setLineDash: vi.fn(),
        fillText,
        strokeText: vi.fn(),
        measureText,
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        canvas: this,
        font: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        textAlign: 'left' as CanvasTextAlign,
        textBaseline: 'alphabetic' as CanvasTextBaseline,
        globalAlpha: 1,
        setTransform: vi.fn(),
        resetTransform: vi.fn(),
      };
      return ctx;
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    vi.unstubAllGlobals();
  });

  const parcel: Element = {
    id: 'parcel',
    name: 'Parcel',
    type: 'parcel',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [40, 0], [40, 30], [0, 30], [0, 0]]] },
    properties: {},
  } as unknown as Element;

  const sheet = {
    project: '2400 W Heiman St',
    title: 'Site Plan',
    subtitle: 'Test',
    notes: ['By right'],
    date: '2026-12-11',
  };

  const viewport = { zoom: 2, panX: 40, panY: 40 };
  const processedGeometry = {
    geometry: parcel.geometry,
    bounds: { minX: 0, minY: 0, maxX: 40, maxY: 30 },
  };

  it('skips title block and legend when showSheetChrome is false', async () => {
    render(
      <div style={{ width: 400, height: 300 }}>
        <SitePlanCanvas
          elements={[parcel]}
          viewport={viewport}
          selectedElements={new Set()}
          processedGeometry={processedGeometry}
          analysis
          sheet={sheet}
          showSheetChrome={false}
        />
      </div>,
    );
    await waitFor(() => expect(fillText).toHaveBeenCalled());
    const texts = fillText.mock.calls.map(c => String(c[0]));
    expect(texts.some(t => t.includes('NOT FOR CONSTRUCTION'))).toBe(false);
    expect(texts.some(t => /LEGEND|House \(one per lot\)|Studio ·/i.test(t))).toBe(false);
  });

  it('draws title block when showSheetChrome is true', async () => {
    render(
      <div style={{ width: 400, height: 300 }}>
        <SitePlanCanvas
          elements={[parcel]}
          viewport={viewport}
          selectedElements={new Set()}
          processedGeometry={processedGeometry}
          analysis
          sheet={sheet}
          showSheetChrome
        />
      </div>,
    );
    await waitFor(() =>
      expect(fillText.mock.calls.map(c => String(c[0])).some(t => t.includes('NOT FOR CONSTRUCTION'))).toBe(true),
    );
    expect(fillText.mock.calls.map(c => String(c[0])).some(t => t.includes('2400 W Heiman'))).toBe(true);
  });
});
