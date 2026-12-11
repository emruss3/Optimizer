import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Element } from '../../engine/types';
import { LOT_FRAME_PAD, SELECTION_FRAME_PAD, boundsOfElements, frameAround } from './frameBounds';

const rect = (id: string, x0: number, y0: number, x1: number, y1: number): Element =>
  ({ id, name: id, type: 'other', properties: {}, geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] } }) as Element;

describe('the box the plan frames for a chosen lot (owner, 12-10: "it feels very clunky")', () => {
  // a 55 x 110 lot with its house, and a neighbour that must not widen the frame
  const plan = [rect('lot-1', 0, 0, 55, 110), rect('pad-1', 5, 25, 50, 75), rect('lot-2', 55, 0, 110, 110)];

  it('is the outline of the house and its lot, not of the whole plan', () => {
    expect(boundsOfElements(plan, new Set(['pad-1', 'lot-1']))).toEqual({ minX: 0, minY: 0, maxX: 55, maxY: 110 });
    expect(boundsOfElements(plan, new Set(['pad-1']))).toEqual({ minX: 5, minY: 25, maxX: 50, maxY: 75 });
    expect(boundsOfElements(plan, new Set(['gone']))).toBeNull();
  });

  it('reads every part of a MultiPolygon and skips broken points', () => {
    const multi = { id: 'm', name: 'm', type: 'other', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [
      [[[0, 0], [10, 0], [10, 10], [0, 0]]], [[[40, 40], [50, 40], [50, Number.NaN], [50, 60], [40, 40]]],
    ] } } as unknown as Element;
    expect(boundsOfElements([multi], new Set(['m']))).toEqual({ minX: 0, minY: 0, maxX: 50, maxY: 60 });
  });

  it('leaves room around the lot: 40% of its longer side, so the lot fills most of the canvas with its neighbours in view', () => {
    const lot = boundsOfElements(plan, new Set(['pad-1', 'lot-1']))!;
    const frame = frameAround(lot, LOT_FRAME_PAD);
    // 110 * 0.4 + 6 = 50 on every side
    expect(frame).toEqual({ minX: -50, minY: -50, maxX: 105, maxY: 160 });
    // the lot is over half the frame's height, and the neighbouring lot's near half is inside it
    expect(110 / (frame.maxY - frame.minY)).toBeGreaterThan(0.5);
    expect(frame.maxX).toBeGreaterThan(55 + 27);
    // tighter than the room left around a selected building
    expect(LOT_FRAME_PAD).toBeLessThan(SELECTION_FRAME_PAD);
  });
});

describe('the plan keeps the larger share beside the Homes panel', () => {
  it('at 1280 px wide the plan canvas is at least half the width, with the drawing tools out or away', () => {
    const css = readFileSync('src/features/site-plan/housing/homeStudio.css', 'utf8');
    const dock = /--home-dock:\s*min\((\d+)px,\s*(\d+)vw\)/.exec(css);
    expect(dock).not.toBeNull();
    const panel = Math.min(Number(dock![1]), (Number(dock![2]) / 100) * 1280);
    // the workspace beside the panel, less the canvas margins (16 px each side) and, while editing, the tool strip (64 px)
    expect(1280 - panel - 32).toBeGreaterThanOrEqual(640);
    expect(1280 - panel - 32 - 64).toBeGreaterThanOrEqual(640);
    // and the panel is wide enough for the eight columns of the homes table
    expect(panel).toBeGreaterThanOrEqual(520);
  });
});
