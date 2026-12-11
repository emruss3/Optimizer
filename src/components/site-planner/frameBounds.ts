/**
 * The box the plan frames when it focuses on some of its elements: their outline with room around it. One rule for
 * "Focus selection" and for a house lot chosen in the Homes panel (owner, 12-10: "it feels very clunky": choosing a lot
 * left the plan at the whole-site scale, where a 55-ft lot cannot be found).
 */
import type { Element } from '../../engine/types';

export interface FrameBounds { minX: number; minY: number; maxX: number; maxY: number }

/** Room around a selection, as a share of its longer side: a single building is seen with the lot around it. */
export const SELECTION_FRAME_PAD = 0.6;
/** Room around a house lot: the lot fills most of the canvas and the neighbours on each side stay in view. */
export const LOT_FRAME_PAD = 0.4;

/** The outline of the listed elements, in the plan's own coordinates; null when none of them is on the plan. */
export function boundsOfElements(elements: readonly Element[], ids: ReadonlySet<string>): FrameBounds | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of elements) {
    if (!ids.has(el.id)) continue;
    const g = el.geometry as { type?: string; coordinates?: unknown } | undefined;
    const rings = g?.type === 'Polygon' ? (g.coordinates as number[][][]) : g?.type === 'MultiPolygon' ? (g.coordinates as number[][][][]).flat() : [];
    for (const ring of rings) for (const [x, y] of ring) {
      if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/** The outline grown on every side by `padShare` of its longer side, plus a fixed margin. */
export function frameAround(bounds: FrameBounds, padShare: number, margin = 6): FrameBounds {
  const pad = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * padShare + margin;
  return { minX: bounds.minX - pad, minY: bounds.minY - pad, maxX: bounds.maxX + pad, maxY: bounds.maxY + pad };
}
