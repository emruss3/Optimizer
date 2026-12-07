import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { PlacedExterior } from './portfolioExteriorMesh';

type XY = [number, number];
type XYZ = [number, number, number];
type Support = { boundsFt: readonly [number, number, number, number]; topFt: number };
const FT = .3048;
const SAMPLE_STEP_M = .35;
const JOIN_GRADE_M = .045;
const MIN_REVEAL_M = .02;

/** Below the outer faces of V4's porch base and authored stepped masonry.
 * Dimensions are taken from the exported rev4 mesh, not its roof envelope.
 * Each ring is intentionally 1/2 inch inboard of the visible stone.
 */
const PADDOCK_V4_SUPPORT: readonly Support[] = [
  { boundsFt: [-.69,-7.807,28.866,-.052], topFt: .10 },
  { boundsFt: [12.762,-9.870,16.648,-9.207], topFt: .10 },
  { boundsFt: [12.762,-9.207,16.648,-8.517], topFt: .10 },
  { boundsFt: [12.762,-8.517,16.648,-7.874], topFt: .10 },
];

/** Render-only extensions from the bottom of the authored stone to the
 * finished grade. The exterior transform, parcel fit and drive are untouched.
 * Do not emit a visible skirt where the finished surface already meets it.
 */
export function portfolioGradeContact(
  at: PlacedExterior,
  pad: number,
  finishedHeight: (x: number, y: number) => number,
): BufferGeometry | null {
  if (at.slug !== 'ga01' || at.revision !== '4' || !Number.isFinite(pad)) return null;
  const dx = at.axis[0] - at.origin[0], dy = at.axis[1] - at.origin[1];
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 1e-6) return null;
  const c = dx / length, s = dy / length;
  const world = (x: number, y: number): XY => [at.origin[0] + FT * (x*c - y*s), at.origin[1] + FT * (x*s + y*c)];
  const positions: number[] = [], uv: number[] = [];
  const quad = (a: XYZ, b: XYZ, c: XYZ, d: XYZ, u: number, v: number) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(u,a[2],v,b[2],v,c[2],u,a[2],v,c[2],u,d[2]);
  };
  for (const { boundsFt: [x0,y0,x1,y1], topFt } of PADDOCK_V4_SUPPORT) {
    const ring = [world(x0,y0), world(x1,y0), world(x1,y1), world(x0,y1)];
    const top = pad + FT * topFt;
    for (let edge = 0; edge < ring.length; edge++) {
      const start = ring[edge]!, end = ring[(edge + 1) % ring.length]!;
      const dx = end[0] - start[0], dy = end[1] - start[1];
      const run = Math.hypot(dx,dy), n = Math.ceil(run / SAMPLE_STEP_M);
      for (let i=0;i<n;i++) {
        const f0=i/n, f1=(i+1)/n;
        const a: XY = [start[0]+f0*dx, start[1]+f0*dy];
        const b: XY = [start[0]+f1*dx, start[1]+f1*dy];
        const za = finishedHeight(...a), zb = finishedHeight(...b);
        if (!Number.isFinite(za) || !Number.isFinite(zb) || Math.min(za, zb) >= top - MIN_REVEAL_M) continue;
        // Submerge from the exact drawn terrain by a few cm to avoid hairline
        // gaps between the triangulated lawn and the supporting stem.
        const a0 = Math.min(top, za - JOIN_GRADE_M), b0 = Math.min(top, zb - JOIN_GRADE_M);
        quad([...a,a0], [...b,b0], [...b,top], [...a,top], f0*run, f1*run);
      }
    }
  }
  if (!positions.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}
