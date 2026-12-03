/** Versioned mineral-shingle finish. UVs are metres along a roof face's eave and pitch. */
export const RESIDENTIAL_ROOF_SLOT = 'residential-shingle' as const;
export const ROOF_TILE_M = [10.8, 5.76] as const;
const COLS = 36, ROWS = 40; // 300 mm tab and 144 mm exposure; symmetric across tile seams
const wrap = (n: number, span: number) => ((n % span) + span) % span;
const hash = (x: number, y: number) => {
  const n = Math.imul(x + 37, 0x9e3779b1) ^ Math.imul(y + 71, 0x85ebca77);
  return ((n ^ Math.imul(n ^ (n >>> 13), 0xc2b2ae3d)) >>> 0) / 4294967296;
};
const smooth = (lo: number, hi: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export function shingleTexel(u: number, v: number): { shade: number; relief: number } {
  const y = wrap(v, 1) * ROWS, course = Math.floor(y), up = y - course;
  // The offset changes by course but is periodic at the large tile boundary.
  const x = wrap(u, 1) * COLS + (course % 2) * 0.5 + hash(1, course) * 0.22;
  const col = Math.floor(x), t = x - col;
  const lap = 1 - smooth(0.015, 0.1, up);
  const joint = (1 - smooth(0, 0.035, Math.min(t, 1 - t))) * smooth(1, 0.57, up);
  const fleck = hash(Math.floor(wrap(u, 1) * 2160), Math.floor(wrap(v, 1) * 1152)) - 0.5;
  const batch = hash(wrap(col, COLS), course);
  return {
    shade: 220 + (batch - 0.5) * 22 + fleck * 28 - lap * 22 - joint * 21,
    relief: 0.52 + (1 - up) * 0.14 - lap * 0.37 - joint * 0.21 + fleck * 0.035,
  };
}
