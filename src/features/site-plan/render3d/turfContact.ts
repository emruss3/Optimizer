import * as THREE from 'three';
import { pointInPolygon } from '../scene/frame';

type Ring = number[][];
type XY = [number, number];

function points(r: Ring) {
  const v = r.map(p => new THREE.Vector2(p[0]!,p[1]!));
  if (v.length > 3 && v[0]!.distanceToSquared(v.at(-1)!) < 1e-9) v.pop();
  return v;
}

/** Turf has no extruded face at a sidewalk. Its underside is soil, not a green curb. */
export function turfPatch(rings: Ring[], z: number) {
  const outer = rings[0];
  if (!outer || outer.length < 3) return null;
  const shape = new THREE.Shape(points(outer));
  shape.holes = rings.slice(1).map(r => new THREE.Path(points(r)));
  const mesh = new THREE.ShapeGeometry(shape);
  mesh.translate(0,0,z);
  return mesh;
}

/** Short, irregular turf only on the grass side of the authored walk. Roots
 * sit on the existing finish. Both sides of each narrow blade are visible. */
export function turfContact(
  walks: Ring[][], turf: Ring[][], z: number | ((x: number, y: number) => number), onHardscape: (x: number, y: number) => boolean, budget: number,
) {
  const xyz: number[] = [], uv: number[] = [], tint: number[] = [];
  const elevation = typeof z === 'number' ? () => z : z;
  const embed = typeof z === 'number' ? 0 : .003;
  let seed = 924883, blades = 0;
  const rnd = () => (seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296;
  const allowed = (x: number,y: number) => turf.some(p => pointInPolygon(x,y,p)) && !onHardscape(x,y);
  const bounds = turf.flatMap(p => p[0] ?? []);
  if (!bounds.length) return null;
  const west = Math.min(...bounds.map(p=>p[0]!)) - .15, east = Math.max(...bounds.map(p=>p[0]!)) + .15;
  const south = Math.min(...bounds.map(p=>p[1]!)) - .15, north = Math.max(...bounds.map(p=>p[1]!)) + .15;
  for (const [edge] of walks) {
    if (!edge) continue;
    if (blades >= budget) break;
    for (let i = 1; i < edge.length && blades < budget; i++) {
      const [ax,ay] = edge[i-1] as XY, [bx,by] = edge[i] as XY;
      if (Math.max(ax,bx) < west || Math.min(ax,bx) > east || Math.max(ay,by) < south || Math.min(ay,by) > north) continue;
      const len = Math.hypot(bx-ax,by-ay);
      if (len < .08) continue;
      const ux = (bx-ax)/len, uy = (by-ay)/len;
      const f = (s: number,d: number): XY => [ax+ux*s-uy*d,ay+uy*s+ux*d];
      for (let s=.03; s<len-.025 && blades<budget; s+=.026+rnd()*.052) {
        if (rnd() < .23) continue;
        for (const side of [-1,1]) {
          for (let k=0;k<3 && blades<budget;k++) {
            const along=s+(rnd()-.5)*.034, d=side*(.01+rnd()*.083);
            const a=f(along-.0032,d), b=f(along+.0032,d), tip=f(along+(rnd()-.5)*.028,d+side*(rnd()-.25)*.016);
            if (![a,b,tip].every(p => allowed(...p))) continue;
            const h=.014+rnd()*.03, q=rnd();
            const A=[...a,elevation(...a)-embed], B=[...b,elevation(...b)-embed], C=[...tip,elevation(...tip)+h];
            const dark=[.62+q*.22,.66+q*.18,.5+q*.32], light=[.95+q*.24,1.02+q*.16,.81+q*.21];
            xyz.push(...A,...B,...C);
            uv.push(...a,...b,...tip);
            tint.push(...dark,...dark,...light);
            blades++;
          }
        }
      }
    }
  }
  if (!xyz.length) return null;
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('groundTint',new THREE.Float32BufferAttribute(tint,3));
  g.computeVertexNormals();
  return g;
}
