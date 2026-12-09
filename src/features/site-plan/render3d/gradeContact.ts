/**
 * Render-only foundation contact from a known pad and the same surface used by
 * the model. No grading, retaining-wall quantities or structural sizing.
 * Segment samples avoid a footing that bridges hollows between footprint corners.
 */
export function gradeContactTriangles(
  ring: readonly (readonly number[])[],
  pad: number,
  ground: (x: number, y: number) => number,
): number[] {
  const out: number[] = [];
  if (ring.length < 3 || !Number.isFinite(pad)) return out;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const ax = a[0]!, ay = a[1]!, dx = b[0]! - ax, dy = b[1]! - ay;
    const length = Math.hypot(dx, dy);
    if (!Number.isFinite(length) || length < 0.01) continue;
    const steps = Math.min(128, Math.ceil(length / 1.5));
    for (let j = 0; j < steps; j++) {
      const x0 = ax + dx * j / steps, y0 = ay + dy * j / steps;
      const x1 = ax + dx * (j + 1) / steps, y1 = ay + dy * (j + 1) / steps;
      const g0 = ground(x0, y0), g1 = ground(x1, y1);
      if (!Number.isFinite(g0) || !Number.isFinite(g1)) continue;
      const z0 = Math.min(g0 - 0.02, pad), z1 = Math.min(g1 - 0.02, pad);
      if (pad - Math.min(z0, z1) < 0.025) continue;
      out.push(x0,y0,z0, x1,y1,z1, x1,y1,pad, x0,y0,z0, x1,y1,pad, x0,y0,pad);
    }
  }
  return out;
}
