/** Metre-scale finish profiles for authored catalog homes. No tessellation is
 * added to walls. Each profile supplies a neutral base color and a normal map. */
export const RESIDENTIAL_CLADDING = {
  'residential-lap': { tile: [2.4, 1.2192], roughness: .73, metalness: 0 },
  'residential-batten': { tile: [1.8288, 2.4], roughness: .76, metalness: 0 },
  'residential-brick': { tile: [2.286, 1.2192], roughness: .88, metalness: 0 },
  'residential-seam': { tile: [1.68, 2.4], roughness: .49, metalness: .18 },
} as const;
export type ResidentialCladding = keyof typeof RESIDENTIAL_CLADDING;
export const isResidentialCladding = (kind: string): kind is ResidentialCladding =>
  Object.prototype.hasOwnProperty.call(RESIDENTIAL_CLADDING, kind);
const mod = (a: number, n = 1) => ((a % n) + n) % n;
const smooth = (low: number, high: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number) => {
  const v = Math.imul(x + 167, 0x45d9f3b) ^ Math.imul(y + 337, 0x27d4eb2d);
  return ((v ^ (v >>> 13)) >>> 0) / 0xffffffff;
};

export function claddingTexel(kind: ResidentialCladding, u: number, v: number) {
  u = mod(u);
  v = mod(v);
  const grain = hash(Math.floor(u * 1024), Math.floor(v * 1024)) - .5;
  const fibre = Math.sin((v * 156 + .28 * Math.sin(u * Math.PI * 14)) * Math.PI * 2);
  if (kind === 'residential-lap') {
    const course = mod(v * 8) * .1524;
    // A proud lower edge which bevels back to the wall, with a smooth
    // transition at the next board rather than painting on a heavy stripe.
    const height = smooth(0, .006, course) * (.012 - course * .060);
    return { height: height + grain * .00045 + fibre * .00016,
      shade: 246 - 18 * (1 - smooth(.002, .012, course)) + grain * 5 + fibre * 1.4 };
  }
  if (kind === 'residential-batten' || kind === 'residential-seam') {
    const metal = kind === 'residential-seam';
    const spacing = metal ? .42 : .3048;
    const center = Math.abs(mod(u * (metal ? 4 : 6)) - .5) * spacing;
    const relief = (metal ? .023 : .020) * (1 - smooth(metal ? .006 : .021, metal ? .016 : .033, center));
    const edge = smooth(.026, .035, center) * (1 - smooth(.035, .046, center));
    return { height: relief + (metal ? .00008 : .00040) * grain,
      shade: 245 - (metal ? 5 : 13) * edge + grain * (metal ? 2 : 5) };
  }
  const row = Math.floor(v * 16);
  const x = u * 10 + (row % 2 ? .5 : 0);
  const dx = Math.min(mod(x), 1 - mod(x)) * .2286;
  const dy = Math.min(mod(v * 16), 1 - mod(v * 16)) * .0762;
  const column = mod(Math.floor(x), 10);
  const warp = Math.sin((mod(x) * 6 + mod(v * 16) * 3) * Math.PI) * .0009;
  const face = smooth(.0035, .013, Math.min(dx, dy) + warp);
  return { height: face * (.0105 + .003 * hash(column, row)) + grain * (face * .0011 + .0004),
    shade: 206 * (1 - face) + (228 + 31 * hash(column + 31, row) + grain * 14) * face };
}
