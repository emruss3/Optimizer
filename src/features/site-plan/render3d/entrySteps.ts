import type { RenderSlab } from '../ui/renderModel';
import { entryRouteLabel, type EntryRouteKind } from '../scene/entryRoute';

/** The engine's entrance route is 5 ft wide (FHAG / IBC 1012.5.1 ramp and 1011.2 stair clear width rounded up). */
export const ENTRY_ROUTE_WIDTH_M = 5 * 0.3048;
/** A ramp is drawn as slices this long, metres: smooth to the eye, few enough parts. */
const RAMP_SLICE_M = 0.3;

/**
 * The engine's entry ramp or stairs as solid concrete in the 3D (fn_mf_entry_grading_core entry_route_geom_2274, owner
 * 12-09: "The 3d, 2D, grading and Proforma always need to work in tangent"). The route runs from the door (the building's
 * pad, z = 0) to its arrival point on the engine's court, `riseM` below the door (negative: the court is above it).
 * Stairs get one tread per riser the engine counted; a ramp is sliced finely so it reads as a slope. Slabs are
 * pad-relative and carry the building's id, as the garage ramps do. A walk draws nothing: the walk grading lays it.
 */
export function entryStepSlabs(id: string, path: ReadonlyArray<readonly [number, number]>, kind: EntryRouteKind, riseM: number, risers?: number | null, rampRuns?: number | null): RenderSlab[] {
  if (kind === 'walk' || path.length < 2 || !Number.isFinite(riseM)) return [];
  const [a, b] = [path[0]!, path[path.length - 1]!];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.5) return [];
  const ix = (b[0] - a[0]) / len, iy = (b[1] - a[1]) / len, tx = -iy, ty = ix, half = ENTRY_ROUTE_WIDTH_M / 2;
  const zArr = -riseM, base = Math.min(0, zArr) - 0.15;
  const n = kind === 'stairs' ? Math.max(2, Math.round(risers ?? Math.ceil(Math.abs(riseM) / 0.1778))) : Math.max(2, Math.ceil(len / RAMP_SLICE_M));
  const label = entryRouteLabel(kind, { riseFt: riseM / 0.3048, risers: risers ?? null, rampRuns: rampRuns ?? null });
  const out: RenderSlab[] = [];
  for (let i = 0; i < n; i++) {
    const s0 = (i / n) * len, s1 = ((i + 1) / n) * len;
    // a stair tread sits a whole riser from the last; a ramp slice at the slope's height in its middle
    const top = kind === 'stairs' ? (zArr * (i + 1)) / (n + 1) : (zArr * (i + 0.5)) / n;
    out.push({
      id, building: true, part: 'detail', surface: 'concrete', color: [178, 174, 166, 255], label,
      polygon: [[
        [a[0] + ix * s0 - tx * half, a[1] + iy * s0 - ty * half, base],
        [a[0] + ix * s1 - tx * half, a[1] + iy * s1 - ty * half, base],
        [a[0] + ix * s1 + tx * half, a[1] + iy * s1 + ty * half, base],
        [a[0] + ix * s0 + tx * half, a[1] + iy * s0 + ty * half, base],
      ]],
      elevation: Math.max(0.05, top - base),
    });
  }
  return out;
}
