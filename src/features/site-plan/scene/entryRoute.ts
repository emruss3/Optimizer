/**
 * The engine's entrance route for an apartment building (fn_mf_entry_grading_core: entry_route_geom_2274 from the door
 * to its arrival point on the paving, owner 12-09: "The 3d, 2D, grading and Proforma always need to work in tangent").
 * A walk up to 5% draws as a plain line; a ramp (5% to 1:12) draws with chevrons pointing up the slope; a stepped entrance
 * (steeper, allowed only where the building is exempt for terrain) draws with stair treads. Units are whatever the caller
 * draws in (canvas EPSG:3857 or sheet feet).
 */
export type XY = [number, number];
export type EntryRouteKind = 'walk' | 'ramp' | 'stairs';

export const ENTRY_ROUTE_COLOR = '#0F766E';

export function isEntryRouteKind(v: unknown): v is EntryRouteKind {
  return v === 'walk' || v === 'ramp' || v === 'stairs';
}

/** The words for the route: what it is and how much it climbs. */
export function entryRouteLabel(kind: EntryRouteKind, o: { riseFt?: number | null; risers?: number | null; rampRuns?: number | null } = {}): string {
  const rise = o.riseFt != null && Number.isFinite(o.riseFt) && Math.abs(o.riseFt) >= 0.5 ? ` · ${Math.abs(o.riseFt).toFixed(1)} ft rise` : '';
  if (kind === 'stairs') return `Entry stairs${o.risers ? ` · ${o.risers} risers` : ''}${rise}`;
  if (kind === 'ramp') return `Entry ramp 1:12${o.rampRuns ? ` · ${o.rampRuns} run${o.rampRuns === 1 ? '' : 's'}` : ''}${rise}`;
  return 'Accessible entry walk';
}

/**
 * Marks along the route, `spacing` apart, `half` either side of it: stair treads across the route, or a ramp's chevrons
 * pointing up the slope. `upTowardStart` is true when the start of the line (the door) is the high end.
 */
export function entryRouteMarks(line: ReadonlyArray<ArrayLike<number>>, kind: EntryRouteKind, spacing: number, half: number, upTowardStart: boolean): Array<[XY, XY]> {
  const out: Array<[XY, XY]> = [];
  if (kind === 'walk' || !(spacing > 0) || !(half > 0) || line.length < 2) return out;
  let carry = spacing / 2;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const ax = a[0] ?? 0, ay = a[1] ?? 0, bx = b[0] ?? 0, by = b[1] ?? 0;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-9) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
    // the direction up the slope
    const sx = upTowardStart ? -ux : ux, sy = upTowardStart ? -uy : uy;
    let d = carry;
    for (; d <= len; d += spacing) {
      const px = ax + ux * d, py = ay + uy * d;
      if (kind === 'stairs') out.push([[px + nx * half, py + ny * half], [px - nx * half, py - ny * half]]);
      else {
        const tip: XY = [px + sx * half * 0.6, py + sy * half * 0.6];
        out.push([[px + nx * half, py + ny * half], tip], [[px - nx * half, py - ny * half], tip]);
      }
    }
    carry = d - len;
  }
  return out;
}
