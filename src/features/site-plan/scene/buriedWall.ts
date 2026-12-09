/**
 * The civil symbol for first-floor wall below the ground outside it (engine fn_mf_entry_grading buried_wall_geom_2274;
 * owner, 12-09: "you just can't have units along the underground area"): the wall line with short ticks on the ground
 * side, away from the building. Units are whatever the caller draws in (canvas EPSG:3857 or sheet feet).
 */
export type XY = [number, number];

/** Tick segments every `spacing` along each line, `length` long, pointing away from `inside` (the building's centre). */
export function buriedWallTicks(lines: ReadonlyArray<ReadonlyArray<ArrayLike<number>>>, inside: XY, spacing: number, length: number): Array<[XY, XY]> {
  const out: Array<[XY, XY]> = [];
  if (!(spacing > 0) || !(length > 0)) return out;
  for (const line of lines) {
    let carry = spacing / 2;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!;
      const ax = a[0] ?? 0, ay = a[1] ?? 0, bx = b[0] ?? 0, by = b[1] ?? 0;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-9) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      // the normal that points away from the building
      let nx = -uy, ny = ux;
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      if ((mx - inside[0]) * nx + (my - inside[1]) * ny < 0) { nx = -nx; ny = -ny; }
      let d = carry;
      for (; d <= len; d += spacing) {
        const px = ax + ux * d, py = ay + uy * d;
        out.push([[px, py], [px + nx * length, py + ny * length]]);
      }
      carry = d - len;
    }
  }
  return out;
}

export const BURIED_WALL_COLOR = '#92400E';
export const BURIED_WALL_LABEL = 'Below grade · no homes';
