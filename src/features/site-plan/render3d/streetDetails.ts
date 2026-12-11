import * as THREE from 'three';
import polygonClipping, { type Polygon } from 'polygon-clipping';
import type { RenderSlab, RGBA } from '../ui/renderModel';
import { GROUND } from './groundLayers';
import { CURB_BACK_M, curbFrame, type CurbJoin } from './curbLines';

type XYZ = [number, number, number];
type HeightAt = (x: number, y: number) => number;
type Covered = (x: number, y: number) => boolean;

export type SurfaceCut = {
  x0: number; x1: number; y0: number; y1: number;
  edges: Array<(x: number, y: number) => number>;
  /** The same shape as a closed ring, where the cut is a rectangle: a lawn can be cut open by it before it is triangulated. */
  ring?: Array<[number, number]>;
};

/** Remove the lawn directly under a paved strip so a walk can descend below the adjacent grade. */
export function approachCut({ start, end, width }: NonNullable<RenderSlab['approach']>, inset = 0.004): SurfaceCut | null {
  const dx = end[0] - start[0], dy = end[1] - start[1], length = Math.hypot(dx, dy);
  if (length < 0.18) return null;
  const ux = dx / length, uy = dy / length;
  const half = width / 2 - inset;
  const along = (x: number, y: number) => (x - start[0]) * ux + (y - start[1]) * uy;
  const across = (x: number, y: number) => (y - start[1]) * ux - (x - start[0]) * uy;
  const corner = (t: number, d: number): [number, number] => [start[0] + ux * t - uy * d, start[1] + uy * t + ux * d];
  return {
    x0: Math.min(start[0], end[0]) - half, x1: Math.max(start[0], end[0]) + half,
    y0: Math.min(start[1], end[1]) - half, y1: Math.max(start[1], end[1]) + half,
    edges: [(x, y) => along(x, y), (x, y) => length - along(x, y), (x, y) => half + across(x, y), (x, y) => half - across(x, y)],
    ring: [corner(0, -half), corner(length, -half), corner(length, half), corner(0, half), corner(0, -half)],
  };
}

/** Cut the lower ground sheets, not the water itself. The fitted basin
 * supplies a rectangular ring in the same local metre frame as those sheets. */
export function poolBasinCut(slab: RenderSlab): SurfaceCut | null {
  if (slab.surface !== 'pool-water' || (slab.polygon[0]?.[0]?.[2] ?? 0) > 0.2) return null;
  const [a, b, c, d] = slab.polygon[0] ?? [];
  if (!a || !b || !c || !d) return null;
  const mid = (p: number[], q: number[]): [number, number] => [((p[0] ?? 0) + (q[0] ?? 0)) / 2, ((p[1] ?? 0) + (q[1] ?? 0)) / 2];
  const width = Math.hypot((d[0] ?? 0) - (a[0] ?? 0), (d[1] ?? 0) - (a[1] ?? 0));
  return approachCut({ start: mid(a, d), end: mid(b, c), width: width + 0.008,
    threshold: 0, pavement: 0, kind: 'walk' });
}

export function cutGround(geometry: THREE.BufferGeometry, cuts: SurfaceCut[]): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  cuts = cuts.filter(cut => box.min.x < cut.x1 && box.max.x > cut.x0 && box.min.y < cut.y1 && box.max.y > cut.y0);
  if (!cuts.length) return geometry;
  const attrs = Object.entries(geometry.attributes).map(([name, attr]) => ({ name, attr, rows: [] as number[] }));
  const pos = geometry.getAttribute('position'), index = geometry.index;
  const xy = (vertex: number) => [pos.getX(vertex), pos.getY(vertex)];
  const clip = (poly: number[][], edge: SurfaceCut['edges'][number]) => {
    const outside: number[][] = [], inside: number[][] = [];
    for (let n = 0; n < poly.length; n++) {
      const a = poly[n]!, b = poly[(n + 1) % poly.length]!;
      const fa = edge(a[0]!, a[1]!), fb = edge(b[0]!, b[1]!);
      if (fa <= 0) outside.push(a);
      if (fa >= 0) inside.push(a);
      if (fa * fb < 0) {
        const cut = a.map((v, p) => v + (b[p]! - v) * fa / (fa - fb));
        outside.push(cut);
        inside.push(cut);
      }
    }
    return { outside, inside };
  };
  const bounded = (vertices: number[][]) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of vertices) {
      x0 = Math.min(x0, x!); x1 = Math.max(x1, x!);
      y0 = Math.min(y0, y!); y1 = Math.max(y1, y!);
    }
    return { vertices, x0, x1, y0, y1 };
  };
  const crosses = (a: Pick<SurfaceCut, 'x0' | 'x1' | 'y0' | 'y1'>, b: SurfaceCut) =>
    a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  // Street walks can contribute hundreds of narrow cut pieces. Query
  // nearby pieces for each ground triangle, preserving the clipping order.
  const size=6, buckets = cuts.length < 48 ? null : new Map<number,number[]>();
  const key = (x:number,y:number) => x*100003+y;
  if(buckets) cuts.forEach((c,idx)=>{
    for(let x=Math.floor(c.x0/size);x<=Math.floor(c.x1/size);x++)
      for(let y=Math.floor(c.y0/size);y<=Math.floor(c.y1/size);y++){
        const k=key(x,y), row=buckets.get(k);
        if(row)row.push(idx);else buckets.set(k,[idx]);
      }
  });
  const near = (b:Pick<SurfaceCut,'x0'|'x1'|'y0'|'y1'>)=>{
    if(!buckets)return cuts;
    const out=new Set<number>();
    for(let x=Math.floor(b.x0/size);x<=Math.floor(b.x1/size);x++)
      for(let y=Math.floor(b.y0/size);y<=Math.floor(b.y1/size);y++)
        for(const i of buckets.get(key(x,y))??[])out.add(i);
    return [...out].sort((a,b)=>a-b).map(i=>cuts[i]!);
  };
  const count = index?.count ?? pos.count;
  for (let n = 0; n + 2 < count; n += 3) {
    const vs = [n, n + 1, n + 2].map(i => index?.getX(i) ?? i);
    const triangle = bounded(vs.map((v, i) => [...xy(v), Number(i === 0), Number(i === 1), Number(i === 2)]));
    let polygons = [triangle];
    for (const cut of near(triangle)) {
      if (!polygons.length) break;
      if (!crosses(triangle, cut)) continue;
      const remain: typeof polygons = [];
      for (const original of polygons) {
        // After a parcel-wide triangle splits, most fragments cannot meet the
        // next driveway or stoop. Keep them whole instead of cutting them on
        // the infinite extensions of that driveway's sides.
        if (!crosses(original, cut) || cut.edges.some(edge => original.vertices.every(p => edge(p[0]!, p[1]!) <= 0))) {
          remain.push(original);
          continue;
        }
        let poly = original.vertices;
        for (const edge of cut.edges) {
          const { outside, inside } = clip(poly, edge);
          if (outside.length >= 3) remain.push(bounded(outside));
          poly = inside;
          if (poly.length < 3) break;
        }
      }
      polygons = remain;
    }
    for (const { vertices } of polygons) for (let i = 1; i < vertices.length - 1; i++) {
      for (const point of [vertices[0]!, vertices[i]!, vertices[i + 1]!]) {
        for (const { attr, rows } of attrs) for (let k = 0; k < attr.itemSize; k++) rows.push(
          point[2]! * attr.getComponent(vs[0]!, k) + point[3]! * attr.getComponent(vs[1]!, k) + point[4]! * attr.getComponent(vs[2]!, k),
        );
      }
    }
  }
  const result = new THREE.BufferGeometry();
  for (const { name, attr, rows } of attrs) result.setAttribute(name, new THREE.Float32BufferAttribute(rows, attr.itemSize));
  return result;
}

export interface ApproachAnchor {
  id: string;
  building: string;
  kind: 'walk' | 'apron';
  threshold: XYZ;
  connection: XYZ;
  facing?: [number, number];
}

/** Accumulate strips and faces as one geometry, with dimensions and UVs in metres. */
class Faces {
  private xyz: number[] = [];
  private uv: number[] = [];
  private tint: number[] = [];
  constructor(private readonly toned = false) {}

  quad(a: XYZ, b: XYZ, c: XYZ, d: XYZ, tones: readonly number[] = [1, 1, 1, 1]): void {
    const u = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const v = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    this.xyz.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (this.toned && Math.hypot(d[0] - a[0], d[1] - a[1]) > 0.08) {
      // Continuous ground UVs. Steep curb faces keep along/up mapping.
      for (const p of [a, b, c, a, c, d]) this.uv.push(p[0], p[1]);
    } else this.uv.push(0, 0, u, 0, u, v, 0, 0, u, v, 0, v);
    if (this.toned) for (const i of [0, 1, 2, 0, 2, 3]) {
      const t = tones[i] ?? 1;
      this.tint.push(t, t, t);
    }
  }

  done(): THREE.BufferGeometry | null {
    if (!this.xyz.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.toned) geometry.setAttribute('groundTint', new THREE.Float32BufferAttribute(this.tint, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/**
 * Give a threshold assembly enough length to meet graded pavement, but
 * only within its own accepted walk/apron footprint. Stop at a hole or
 * break even when another piece of paving lies beyond it.
 */
export function extendApproachOnPaving(
  approach: NonNullable<RenderSlab['approach']>,
  covered: Covered,
  maxExtensionM: number,
): NonNullable<RenderSlab['approach']> {
  const { start, end, width } = approach;
  const dx = end[0] - start[0], dy = end[1] - start[1], length = Math.hypot(dx, dy);
  if (length < 0.18 || maxExtensionM <= 0) return approach;
  const ux = dx / length, uy = dy / length;
  const inside = (t: number) => [-0.44, 0, 0.44].every(w =>
    covered(end[0] + ux * t - uy * w * width, end[1] + uy * t + ux * w * width));
  if (!inside(0)) return approach;
  let last = 0;
  for (let d = Math.min(0.09, maxExtensionM); d <= maxExtensionM + 1e-6; d += 0.09) {
    if (!inside(d)) break;
    last = d;
  }
  if (last < 0.08) return approach;
  return { ...approach, end: [end[0] + ux * last, end[1] + uy * last] };
}

export function approachGeometry(
  id: string,
  building: string,
  approach: NonNullable<RenderSlab['approach']>,
  pad: number,
  heightAt: HeightAt,
  residential?: { lawnOffset: number },
  pavingLattice?: number,
  /** How far the lawn beside the slab is drawn over `heightAt`, where that is not the lawn's usual lift: 0 on the single
   *  ground mesh, whose lawn is the ground itself (a slab below the lawn is edged up to this height and no higher). */
  lawnOver?: number,
  /** The joints are gaps in the slab's top, filled level with it, not strips laid 1/16 in over it (on the single ground
   *  mesh): two tops 1/16 in apart flicker in the browser, 46 sq ft of them at 2622 W Heiman St's aprons. */
  flushJoints?: boolean,
): { concrete: THREE.BufferGeometry | null; joints: THREE.BufferGeometry | null; anchor: ApproachAnchor } {
  const { start, end, width, kind } = approach;
  const x = end[0] - start[0], y = end[1] - start[1], length = Math.hypot(x, y);
  const first = pad + approach.threshold;
  const last = heightAt(...end) + approach.pavement;
  const anchor: ApproachAnchor = { id, building, kind, threshold: [...start, first], connection: [...end, last], ...(approach.facing ? { facing: approach.facing } : {}) };
  if (length < 0.18) return { concrete: null, joints: null, anchor };

  const rise = last - first;
  const risers = Math.ceil(Math.abs(rise) / 0.17);
  const stepped = kind === 'walk' && Math.abs(rise) > (residential ? 0.112 : 0.23) &&
    Math.abs(rise) / length > 0.09 && length >= (risers + 1) * 0.26;
  const steps = stepped ? risers + 1 : Math.max(1, Math.ceil(length / 1.52));
  const nx = -y / length, ny = x / length, half = width / 2;
  const top = (s: number, d: number, z: number): XYZ => [start[0] + x * s + nx * d, start[1] + y * s + ny * d, z];
  const below = (p: XYZ): XYZ => [p[0], p[1], Math.min(p[2] - 0.14, heightAt(p[0], p[1]) + 0.06)];
  const shoulder = (p: XYZ): XYZ => [p[0], p[1], Math.max(p[2], heightAt(p[0], p[1]) + (lawnOver ?? residential?.lawnOffset ?? GROUND.lotLawn))];
  const concrete = new Faces(true), joints = new Faces();
  // Split the contact at the same x, y and x+y lines as the draped
  // paving. The straight edges between the samples then match exactly.
  const seam: number[] = [-half, 0, half];
  if (pavingLattice) {
    for (const [origin, direction] of [[end[0], nx], [end[1], ny], [end[0] + end[1], nx + ny]] as const) {
      if (Math.abs(direction) < 1e-9) continue;
      const extent = Math.abs(direction * half);
      for (let k = Math.ceil((origin - extent) / pavingLattice); k * pavingLattice < origin + extent; k++) {
        const d = (k * pavingLattice - origin) / direction;
        if (Math.abs(d) < half - 1e-7) seam.push(d);
      }
    }
    seam.sort((a, b) => a - b);
  }
  for (let i = 0; i < steps; i++) {
    const a = i / steps, b = (i + 1) / steps;
    const z = stepped ? first + rise * i / (steps - 1) : first + rise * a;
    const next = stepped ? z : first + rise * b;
    // Keep the risers and threshold level. Only the last part of the
    // bottom tread/ramp takes on the sidewalk crossfall.
    const match = !!pavingLattice && i === steps - 1;
    const transition = match ? kind === 'apron' ? a : Math.max(a, b - 0.32 / length) : b;
    const transitionZ = stepped ? z : first + rise * transition;
    const al = top(a, half, z), ar = top(a, -half, z);
    const bl = top(transition, half, transitionZ), br = top(transition, -half, transitionZ);
    const tread = kind === 'walk' ? 0.97 + (i % 3) * 0.018 : 1;
    const tones = [tread,tread,tread,tread];
    const sides = (left: XYZ, right: XYZ, farLeft: XYZ, farRight: XYZ, atWalk = false) => {
      concrete.quad(left, farLeft, below(farLeft), below(left), [.96,.96,.74,.74]);
      concrete.quad(right, below(right), below(farRight), farRight, [.96,.74,.74,.96]);
      const leftShoulder = atWalk ? farLeft : shoulder(farLeft);
      const rightShoulder = atWalk ? farRight : shoulder(farRight);
      if (shoulder(left)[2] > left[2] || leftShoulder[2] > farLeft[2]) concrete.quad(farLeft, left, shoulder(left), leftShoulder);
      if (shoulder(right)[2] > right[2] || rightShoulder[2] > farRight[2]) concrete.quad(right, farRight, rightShoulder, shoulder(right));
    };
    if (transition > a + 1e-7) {
      // (with flush joints the top stops short of each joint by its half width, and the joint fills the gap)
      const jointGap = 0.007 / length, atA = flushJoints && !stepped && i > 0, atB = flushJoints && !stepped && i < steps - 1 && transition === b;
      if (atA || atB) {
        const s0 = atA ? a + jointGap : a, s1 = atB ? transition - jointGap : transition, z0 = first + rise * s0, z1 = first + rise * s1;
        if (s1 > s0) concrete.quad(top(s0, half, z0), top(s0, -half, z0), top(s1, -half, z1), top(s1, half, z1), tones);
      } else concrete.quad(al, ar, br, bl, tones);
      sides(al, ar, bl, br);
    }
    if (i === 0) concrete.quad(ar, al, below(al), below(ar));
    if (match) {
      const ends = seam.filter((d, j) => j === 0 || d - seam[j - 1]! > 1e-7).map(d => {
        const p: XYZ = [end[0] + nx * d, end[1] + ny * d, next];
        p[2] = heightAt(p[0], p[1]) + approach.pavement;
        return { d, p };
      });
      for (let j = 1; j < ends.length; j++) {
        const lo = ends[j - 1]!, hi = ends[j]!;
        concrete.quad(top(transition, hi.d, transitionZ), top(transition, lo.d, transitionZ), lo.p, hi.p, tones);
        concrete.quad(hi.p, lo.p, below(lo.p), below(hi.p));
      }
      sides(bl, br, ends[ends.length - 1]!.p, ends[0]!.p, true);
    } else if (i === steps - 1) concrete.quad(bl, br, below(br), below(bl));
    if (stepped && i < steps - 1) {
      const tread = first + rise * (i + 1) / (steps - 1);
      const tl = top(b, half, tread), tr = top(b, -half, tread);
      if (rise > 0) concrete.quad(br, bl, tl, tr, [.87,.87,.95,.95]);
      else concrete.quad(bl, br, tr, tl, [.95,.95,.87,.87]);
    } else if (i > 0 && !stepped) {
      const gap = 0.007 / length, lift = flushJoints ? 0 : 0.002;
      joints.quad(top(a - gap, half, z - rise * gap + lift), top(a - gap, -half, z - rise * gap + lift),
        top(a + gap, -half, z + rise * gap + lift), top(a + gap, half, z + rise * gap + lift));
    }
  }
  return { concrete: concrete.done(), joints: joints.done(), anchor };
}

/** End concrete at a mapped pavement boundary, not at an arbitrary score joint. */
function clearSpans(l: number, r: number, length: number, covered: (t: number) => boolean): Array<[number, number]> {
  const samples = Math.max(2, Math.ceil((r - l) * length / 0.20));
  let prev = l, coveredBefore = covered(l), start = l;
  const spans: Array<[number, number]> = [];
  for (let i = 1; i <= samples; i++) {
    const point = l + (r - l) * i / samples;
    const blocked = covered(point);
    if (blocked !== coveredBefore) {
      let lo = prev, hi = point;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) / 2;
        if (covered(mid) === coveredBefore) lo = mid;
        else hi = mid;
      }
      if (!coveredBefore && (lo - start) * length > 0.015) spans.push([start, lo]);
      if (coveredBefore) start = hi;
    }
    prev = point;
    coveredBefore = blocked;
  }
  if (!coveredBefore && (r - start) * length > 0.015) spans.push([start, r]);
  return spans;
}

/** Geometric gutters, curb faces and scored concrete drawn around mapped road lines. */
export function streetDetails(path: number[][], covered: Covered, continueWalk?: Covered): Array<{ geometry: THREE.BufferGeometry; color: RGBA; part: 'asphalt' | 'curb' | 'walk' | 'joint' }> {
  const road = new Faces(true), gutter = new Faces(true), walks = new Faces(true), joints = new Faces();
  let distance = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const ax = a[0] ?? 0, ay = a[1] ?? 0;
    const dx = (b[0] ?? 0) - ax, dy = (b[1] ?? 0) - ay, length = Math.hypot(dx, dy);
    if (length < 0.02) continue;
    const div = Math.max(1, Math.ceil(length / 1.52));
    for (const side of [1, -1]) {
      const nx = side * -dy / length, ny = side * dx / length;
      const p = (s: number, d: number, z: number): XYZ => [ax + dx * s + nx * d, ay + dy * s + ny * d, z];
      const strip = (faces: Faces, l: number, r: number, near: number, far: number, ln: number, lf: number,
        rn = ln, rf = lf, c0 = 1, c1 = 1) => {
        const a0 = p(l, near, ln), a1 = p(l, far, lf), b0 = p(r, near, rn), b1 = p(r, far, rf);
        if (side > 0) faces.quad(a0, b0, b1, a1, [c0, c0, c1, c1]);
        else faces.quad(a1, b1, b0, a0, [c1, c1, c0, c0]);
      };
      // A subtle crown and continuous wheel-path variation, not painted lanes.
      // The old rounded pavement strip remains below this surface at joints.
      const section = [
        [0, 0.171, 0.99], [0.63, 0.165, 1.0], [1.07, 0.158, 0.92],
        [1.72, 0.151, 0.96], [2.31, 0.144, 0.94], [2.86, 0.137, 1.02],
        [3.28, 0.131, 0.92], [3.55, 0.130, 0.80],
      ] as const;
      for (let k = 1; k < section.length; k++) {
        const [a, za, ca] = section[k - 1]!, [b, zb, cb] = section[k]!;
        strip(road, 0, 1, a, b, za, zb, za, zb, ca, cb);
      }
      const cut = (t: number, offsets: readonly number[], except?: Covered) => offsets.some(d => {
        const [x, y] = p(t, d, 0);
        return covered(x, y) && !except?.(x, y);
      });
      const blocksCurb = (t: number) => cut(t, [3.72, 4.05]);
      const blocksWalk = (t: number) => cut(t, [5.30, 5.92, 6.54], continueWalk);
      const curbTop = (t: number) => blocksCurb(t - 0.23 / length) || blocksCurb(t + 0.23 / length) ? 0.181 : 0.255;
      for (let j = 0; j < div; j++) {
        const start = j / div, end = (j + 1) / div;
        for (const [l, r] of clearSpans(start, end, length, blocksCurb)) {
          const h0 = curbTop(l), h1 = curbTop(r);
          strip(gutter, l, r, 3.52, 3.79, 0.133, 0.142, 0.133, 0.142, 0.89, 0.70);
          strip(gutter, l, r, 3.79, 3.83, 0.142, h0 - 0.017, 0.142, h1 - 0.017, 0.74, 0.92);
          strip(gutter, l, r, 3.83, 3.853, h0 - 0.017, h0, h1 - 0.017, h1, 0.92, 1.06);
          strip(gutter, l, r, 3.853, 3.975, h0, h0 - 0.004, h1, h1 - 0.004, 1.06, 1.03);
          strip(gutter, l, r, 3.975, 3.999, h0 - 0.004, h0 - 0.025, h1 - 0.004, h1 - 0.025, 1.03, 0.93);
          strip(gutter, l, r, 3.999, 4.01, h0 - 0.025, 0.092, h1 - 0.025, 0.092, 0.93, 0.72);
        }
        const wn = GROUND.streetWalkNear, wf = GROUND.streetWalkFar;
        const walkZ = (d: number) => wn + (wf - wn) * (d - 5.25) / 1.35;
        const panel = Math.floor((distance + (start + end) * length / 2) / 1.52);
        const t = 0.96 + (Math.sin(panel * 3.873 + side * 2.24) + 1) * 0.047;
        const grit = 0.82 + 0.14 * (0.5 + 0.5 * Math.sin(panel * 1.43 + side));
        // Keep the concrete through a validated flush crossing. At other
        // drive overlaps continuity still comes from the existing pavement.
        // Runoff tint hugs the contact, rather than painting a black outline.
        for (const [l, r] of clearSpans(start, end, length, blocksWalk)) {
          strip(walks, l, r, 5.25, 5.36, wn, walkZ(5.36), wn, walkZ(5.36), t * grit, t);
          strip(walks, l, r, 5.36, 6.50, walkZ(5.36), walkZ(6.50), walkZ(5.36), walkZ(6.50), t, t);
          strip(walks, l, r, 6.50, 6.60, walkZ(6.50), wf, walkZ(6.50), wf, t, t * (grit + 0.03));
          strip(walks, l, r, 5.22, 5.25, GROUND.roadVergeOuter, wn, GROUND.roadVergeOuter, wn, t * 0.74, t);
          strip(walks, l, r, 6.6, 6.63, wf, GROUND.roadVergeOuter, wf, GROUND.roadVergeOuter, t, t * 0.8);
          if (j > 0 && l === start && !blocksWalk(l - 0.005 / length) && !blocksWalk(l + 0.005 / length))
            strip(joints, l - 0.004 / length, l + 0.004 / length, 5.25, 6.6, wn + 0.001, wf + 0.001);
        }
      }
    }
    distance += length;
  }
  const result: ReturnType<typeof streetDetails> = [];
  const asphalt = road.done();
  if (asphalt) result.push({ geometry: asphalt, color: [118, 115, 111, 255], part: 'asphalt' });
  const curb = gutter.done(), walk = walks.done(), joint = joints.done();
  if (curb) result.push({ geometry: curb, color: [173, 166, 151, 255], part: 'curb' });
  if (walk) result.push({ geometry: walk, color: [198, 190, 173, 255], part: 'walk' });
  if (joint) result.push({ geometry: joint, color: [145, 136, 122, 255], part: 'joint' });
  return result;
}

/**
 * Design-reference assemblies. ST-200 applies only at the tagged West Heiman frontage.
 * C1.1's ribbon detail is a separate 6-in-wide paver edge with a 1-in top fall.
 * Values are inches, relative to the road/paver contact. Small corner segments are
 * visual approximations of drawn radii. These are not as-built elevations.
 */
const INCH = 0.0254;
export const CIVIL_CURB_SECTIONS = {
  // C1.1 ribbon curb (Final SP 2022SP-062-002), documented 8/7-in solid depth.
  'c11-paver-ribbon': [[0, 0], [1, 6], [-7, 6], [-7, 0], [0, 0]],
  // ST-200, Nashville Department of Transportation revision 5/5/2003.
  // Profile runs from pavement, across gutter to back of curb.
  'ndot-st200': [[0, 0], [-2, 24], [-1.8, 24.6], [3.4, 22.1],
    [4, 22.5], [4, 29.5], [3.6, 30], [-6, 30], [-8, 24], [-7, 0], [0, 0]],
} as const;
export type CivilCurbSection = keyof typeof CIVIL_CURB_SECTIONS;
interface CurbStation {
  at: [number, number];
  elevation: number;
  /** Oriented unit vector from the pavement edge toward the verge. */
  outward: [number, number];
}
const curbPoint = (a: CurbStation, b: CurbStation, t: number, inchesHigh: number, inchesOut: number): XYZ => {
  const nx = a.outward[0] + (b.outward[0] - a.outward[0]) * t;
  const ny = a.outward[1] + (b.outward[1] - a.outward[1]) * t;
  const n = Math.hypot(nx, ny) || 1;
  return [a.at[0] + (b.at[0] - a.at[0]) * t + nx / n * inchesOut * INCH,
    a.at[1] + (b.at[1] - a.at[1]) * t + ny / n * inchesOut * INCH,
    a.elevation + (b.elevation - a.elevation) * t + inchesHigh * INCH];
};

/** Fine construction scoring along the same finished curb section. Use the
 * actual section grades and do not add a joint in a mapped opening. */
export function civilCurbScoring(
  section: CivilCurbSection, stations: readonly CurbStation[], openings: ReadonlyArray<readonly [number, number]> = [],
): THREE.BufferGeometry | null {
  const strip = new Faces();
  const profile = CIVIL_CURB_SECTIONS[section];
  const exposed = section === 'ndot-st200' ? 6 : 1;
  let distance = 0, next = 3.05;
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1]!, b = stations[i]!;
    const dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1], length = Math.hypot(dx, dy);
    if (length < 1e-5) continue;
    const forward = dx * a.outward[1] - dy * a.outward[0] > 0;
    for (; next < distance + length; next += 3.05) {
      const d = next - distance;
      if (d < .006 || length - d < .006 ||
        openings.some(([s,e]) => next >= s - .012 && next <= e + .012)) continue;
      const point = (delta: number, h: number, o: number) => curbPoint(a,b,(d + delta) / length,h + .045,o);
      for (let k = 1; k <= exposed; k++) {
        const [ha, da] = profile[k - 1]!, [hb, db] = profile[k]!;
        const al = point(-.003,ha,da), ar = point(.003,ha,da), bl = point(-.003,hb,db), br = point(.003,hb,db);
        if (forward) strip.quad(al, ar, br, bl);
        else strip.quad(bl, br, ar, al);
      }
    }
    distance += length;
  }
  return strip.done();
}

/**
 * Sweep an explicitly authored curb run on finished edge elevations. Openings
 * are along-run metres for mapped ramps or driveway cuts. This never guesses
 * those locations from a polygon perimeter or modifies solver geometry.
 */
export function civilCurbSection(
  section: CivilCurbSection, stations: readonly CurbStation[], openings: ReadonlyArray<readonly [number, number]> = [],
): THREE.BufferGeometry | null {
  const strip = new Faces(true);
  const profile = CIVIL_CURB_SECTIONS[section];
  let distance = 0;
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1]!, b = stations[i]!;
    const dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1], length = Math.hypot(dx, dy);
    if (length < 1e-5) continue;
    const at = (d: number, h: number, offset: number) => curbPoint(a,b,d / length,h,offset);
    const forward = dx * a.outward[1] - dy * a.outward[0] > 0;
    // Split exactly at authored opening limits, not at discretized mesh samples.
    const offsets = [0, length, ...openings.flatMap(o => o.map(x => x - distance)
      .filter(x => x > 0 && x < length))].sort((x, y) => x - y);
    for (let j = 1; j < offsets.length; j++) {
      const l = offsets[j - 1]!, r = offsets[j]!, mid = (l + r) / 2 + distance;
      if (r - l < 1e-5 || openings.some(([s, e]) => mid >= s && mid <= e)) continue;
      for (let k = 1; k < profile.length; k++) {
        const [ha, da] = profile[k - 1]!, [hb, db] = profile[k]!;
        const al = at(l, ha, da), ar = at(r, ha, da), bl = at(l, hb, db), br = at(r, hb, db);
        if (forward) strip.quad(al, ar, br, bl);
        else strip.quad(bl, br, ar, al);
      }
    }
    distance += length;
  }
  return strip.done();
}

/** A curb stands this far above the paving it edges, m: 6 in. */
export const CURB_HEIGHT_M = 6 * INCH;
/**
 * The top of a curb laid on the single ground mesh: `road` is the mesh's paving at the curb's line and `line` the ground
 * just behind the line. A court's or a drive's curb stands 6 in over the paving whatever the ground behind it does: there
 * the plan has no curb step, and the ground behind is whatever the tie-in made it (where it happened to stand 5 1/2 in to
 * 8 in over the paving the curb took that height, 5.5 to 6.4 in at 468 Ponder Pl). A designed street's curb (`street`)
 * is the plan's own step wherever the plan steps up from the street there by 1 in or more: the curb is that step, as
 * the plan draws it (6 1/2 to 6 3/4 in most often; 2.7 to 11.7 in where 4701 Bowfield Dr's walks are graded off the
 * curb's, and held at 6 in there the curb stood 5.6 in under the walk behind it and 3.4 in over it). Where the plan does
 * not step up (a drive's mouth, a plan with no curb there) the curb keeps 6 in.
 */
export function curbTopOnMesh(road: number, line: number, street: boolean): number {
  const step = line - road;
  return road + (street && step >= INCH ? step : CURB_HEIGHT_M);
}
/**
 * The curb-and-gutter section, as offsets from the paving's edge (negative: into the paving) and heights, with a shade
 * for each face: a 24-in concrete gutter pan, a battered face, a rounded top 6 in above the paving and the back edge
 * down to the lawn. `road` is the top of the paving the curb edges and `back` the lawn behind it. The pan lies 5/8 in
 * proud of the paving at its lowest, so it is never within 1/4 in of the asphalt under it or of a stall stripe painted
 * on that asphalt: it lay 1/8 in over a parking court and flickered against it.
 */
const curbSection = (road: number, back: number) => [
  [-0.61, road + 0.019, 0.9], [-0.03, road + 0.016, 0.84], [0, road + 0.016, 0.78],
  [0.025, road + CURB_HEIGHT_M - 0.013, 0.74], [0.045, road + CURB_HEIGHT_M, 1.0], [0.15, road + CURB_HEIGHT_M, 1.03],
  [0.165, road + CURB_HEIGHT_M - 0.013, 0.92], [0.175, Math.min(back, road + CURB_HEIGHT_M - 0.015), 0.8],
] as const;

/**
 * A curb and gutter along a road edge (the side where `paved` is true is the road), found by reading the ground to
 * each side of `path`: for a street laid between parcels, whose edges are not the plan's. The heights are those of the
 * surfaces it meets (owner, 12-07: "The curb / gutters still aren't real": the curb was a bar standing 30 cm above the
 * inferred streets, with no gutter).
 */
export function planCurb(path: number[][], paved: Covered, heights: { road?: number; back?: number } = {}): THREE.BufferGeometry | null {
  const profile = curbSection(heights.road ?? GROUND.pavement, heights.back ?? GROUND.parcelLawn);
  const curb = new Faces(true);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const ax = a[0] ?? 0, ay = a[1] ?? 0;
    const dx = (b[0] ?? 0) - ax, dy = (b[1] ?? 0) - ay;
    const length = Math.hypot(dx, dy);
    if (length < 0.1) continue;
    const div = Math.max(1, Math.ceil(length / 1.25));
    const nx = -dy / length, ny = dx / length;
    const p = (s: number, d: number, z: number): XYZ => [ax + dx * s + nx * d, ay + dy * s + ny * d, z];
    for (let j = 0; j < div; j++) {
      const l = j / div, r = (j + 1) / div, mid = (l + r) / 2;
      const [lx, ly] = p(mid, 0.22, 0), [rx, ry] = p(mid, -0.22, 0);
      const left = paved(lx, ly), right = paved(rx, ry);
      if (left === right) continue;
      const outside = left ? -1 : 1;
      for (let k = 1; k < profile.length; k++) {
        const [da, za, ta] = profile[k - 1]!, [db, zb, tb] = profile[k]!;
        const al = p(l, outside * da, za), ar = p(r, outside * da, za);
        const bl = p(l, outside * db, zb), br = p(r, outside * db, zb);
        if (left) curb.quad(bl, br, ar, al, [tb, tb, ta, ta]);
        else curb.quad(al, ar, br, bl, [ta, ta, tb, tb]);
      }
    }
  }
  return curb.done();
}

/**
 * The same curb and gutter swept along one of the plan's curb lines (render3d/curbLines), the paving on the left of
 * the line: 6 in above that paving (owner, 12-10: "The streets need to have curbs/gutters"; at 2400 W Heiman the curb
 * stood 12.7 in over the street, set from a road height the street was not drawn at). Corners are mitred, so the curb
 * and its gutter turn with a parking court's edge and close round an island.
 */
export function curbAndGutter(path: ReadonlyArray<readonly number[]>, heights: { road: number; back: number }): THREE.BufferGeometry | null {
  const profile = curbSection(heights.road, heights.back);
  const pts = path.map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]).filter((p, i, all) => !i || Math.hypot(p[0] - all[i - 1]![0], p[1] - all[i - 1]![1]) > 1e-4);
  const closed = pts.length > 3 && Math.hypot(pts[0]![0] - pts[pts.length - 1]![0], pts[0]![1] - pts[pts.length - 1]![1]) < 1e-3;
  if (closed) pts.pop();
  const n = pts.length, edges = closed ? n : n - 1;
  if (edges < 1) return null;
  // each edge's unit normal away from the paving (the paving is on the left)
  const out = Array.from({ length: edges }, (_, i) => {
    const a = pts[i]!, b = pts[(i + 1) % n]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / length, -(b[0] - a[0]) / length] as [number, number];
  });
  // at a corner the section runs along the mitre, so the two edges' curbs meet in one line; at a hairpin, and at the
  // line's two ends, each edge is cut square to itself (one shared direction at a hairpin twisted the edge before it
  // across its own line: the wedge island at 451 Ponder Pl lost the curb down one side)
  const mitre = pts.map((_, i) => {
    const before = closed || i > 0 ? out[(i + edges - 1) % edges] : undefined, after = closed || i < edges ? out[i % edges] : undefined;
    if (!before || !after) return null;
    const k = 1 + before[0] * after[0] + before[1] * after[1];
    return k < 0.3 ? null : [(before[0] + after[0]) / k, (before[1] + after[1]) / k] as [number, number];
  });
  const curb = new Faces(true);
  for (let i = 0; i < edges; i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!, ma = mitre[i] ?? out[i]!, mb = mitre[(i + 1) % n] ?? out[i]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const div = Math.max(1, Math.ceil(length / 1.25));
    const p = (s: number, d: number, z: number): XYZ => [
      a[0] + ma[0] * d + (b[0] + mb[0] * d - a[0] - ma[0] * d) * s,
      a[1] + ma[1] * d + (b[1] + mb[1] * d - a[1] - ma[1] * d) * s, z];
    for (let j = 0; j < div; j++) {
      const l = j / div, r = (j + 1) / div;
      for (let k = 1; k < profile.length; k++) {
        const [da, za, ta] = profile[k - 1]!, [db, zb, tb] = profile[k]!;
        curb.quad(p(l, db, zb), p(r, db, zb), p(r, da, za), p(l, da, za), [tb, tb, ta, ta]);
      }
    }
  }
  return curb.done();
}

/**
 * The ground a curb on `path` is laid over, read from `heightAt`: under the gutter pan the paving's own, and for the
 * face, top and back, which stand just outside the paving, the paving's at its edge. The ground beside a paved edge is
 * not the paving's: a bank, a wall, a building's apron, the court's plane beside a drive that ramps down to the street
 * (the Dec 8 Meharry drive, cut into the hill: its curb stood up to 51 in over the paving along the building and 15 in
 * under it on the downhill side; 1023 21st Ave N: 1.7 in over the entry drive at the street).
 */
export function curbSeat(path: ReadonlyArray<readonly number[]>, heightAt: (x: number, y: number) => number): (x: number, y: number) => number {
  // read this far inside the paving's edge, and this far short of a corner or an end of the line, m
  const inside = 0.03;
  const edges = path.slice(1).flatMap((b, i) => {
    const a = path[i]!, ax = a[0] ?? 0, ay = a[1] ?? 0, dx = (b[0] ?? 0) - ax, dy = (b[1] ?? 0) - ay, length = Math.hypot(dx, dy);
    if (length < 1e-4) return [];
    const bx = ax + dx, by = ay + dy;
    // the unit normal toward the paving, which is on the line's left
    return [{ ax, ay, dx, dy, length, nx: -dy / length, ny: dx / length, x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by), y1: Math.max(ay, by) }];
  });
  return (x, y) => {
    let best = Infinity, at: [number, number] | null = null;
    for (const e of edges) {
      const gx = Math.max(e.x0 - x, 0, x - e.x1), gy = Math.max(e.y0 - y, 0, y - e.y1);
      if (gx * gx + gy * gy >= best) continue;
      const t = Math.max(0, Math.min(1, ((x - e.ax) * e.dx + (y - e.ay) * e.dy) / (e.length * e.length)));
      const d = (x - e.ax - e.dx * t) ** 2 + (y - e.ay - e.dy * t) ** 2;
      if (d >= best) continue;
      best = d;
      // on the paving, as far in as the edge is read: its own ground
      if ((x - e.ax) * e.nx + (y - e.ay) * e.ny >= inside - 1e-6) { at = null; continue; }
      const short = Math.min(0.5, inside / e.length), s = Math.max(short, Math.min(1 - short, t));
      at = [e.ax + e.dx * s + e.nx * inside, e.ay + e.dy * s + e.ny * inside];
    }
    return at ? heightAt(at[0], at[1]) : heightAt(x, y);
  };
}


/** How far a curb's section may lie from the heights read at a station it leaves out, m: 1/16 in, half the 1/8 in by
 *  which its back laps the ground behind, and the T13 curb gate's own 1/16 in. */
export const CURB_STATION_TOL_M = INCH / 16;

/**
 * The stations of a curb's run that are built: the first, the last, and each one past which the run to the next kept
 * station would lie more than `tol` from a station between them at any point of the section (sections are lists of
 * [offset, height, shade] at stations equally spaced along the line). Exported for its test.
 */
export function keptStations(sections: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>>, tol: number): number[] {
  const n = sections.length;
  if (n <= 2) return [...Array(n).keys()];
  const fits = (a: number, b: number): boolean => {
    const A = sections[a]!, B = sections[b]!;
    for (let i = a + 1; i < b; i++) {
      const s = (i - a) / (b - a), S = sections[i]!;
      for (let k = 0; k < S.length; k++) if (Math.abs(S[k]![1] - (A[k]![1] + (B[k]![1] - A[k]![1]) * s)) > tol) return false;
    }
    return true;
  };
  const kept = [0];
  let from = 0;
  while (from < n - 1) {
    // (the run is grown while it fits, a station at a time, up to 64 stations: 105 ft at 20 in)
    let to = from + 1;
    while (to + 1 < n && to + 1 - from <= 64 && fits(from, to + 1)) to++;
    kept.push(to);
    from = to;
  }
  return kept;
}

/** The heights a curb on the single ground mesh is built to at one station: the paving at its line, its top, and the
 *  ground behind its back edge. Absolute metres. */
export interface CurbHeights { road: number; top: number; back: number }

/**
 * The curb on the single ground mesh: the swept section, built to three heights at every station instead of laid over
 * the ground (owner, 12-10: "the grading plane and the 3d model need ot match"). The gutter is no longer part of it:
 * the mesh draws the gutter as a concrete finish of the paving, at the paving's own height, so nothing lies 5/8 in over
 * the paving to flicker against it. The mesh leaves the strip under the curb's top and back out (curbStrip, 0 to 7 in
 * behind the line) and this closes it: the face from the paving up, the rounded top, the back down to the ground behind
 * (or up to it, where the ground stands above the top), and each end of a line that is not closed. Face and back run
 * 2 in below what they meet, so no hairline opens where the mesh's edge and the section's differ by a fraction of an
 * inch between stations.
 */
export function curbOnGround(path: ReadonlyArray<readonly number[]>, at: (x: number, y: number, ox: number, oy: number) => CurbHeights, join?: CurbJoin, station = 0.5, tolM = CURB_STATION_TOL_M): THREE.BufferGeometry | null {
  const f = curbFrame(path, join);
  if (!f) return null;
  const { pts, closed, out, mitre } = f, n = pts.length, edges = closed ? n : n - 1;
  // (where the ground behind stands above the curb's shoulder the back runs up to it and 1/8 in past, so the ground's
  // edge, straight between its own points, never stands clear of the back, straight between the curb's stations)
  const SKIRT = 2 * INCH, LAP = INCH / 8, STATION = station, END_IN_M = 0.03;
  const profile = (h: (d: number) => CurbHeights): Array<[number, number, number]> => {
    const front = h(0), backAt = h(CURB_BACK_M), shoulder = backAt.top - 0.015;
    return [[0, front.road - SKIRT, 0.78], [0, front.road, 0.78], [0.025, h(0.025).top - 0.013, 0.74], [0.045, h(0.045).top, 1.0], [0.15, h(0.15).top, 1.03],
      [0.165, h(0.165).top - 0.013, 0.92], [CURB_BACK_M, shoulder, 0.8], [CURB_BACK_M, backAt.back > shoulder ? backAt.back + LAP : backAt.back - SKIRT, 0.8]];
  };
  const curb = new Faces(true);
  const cap = (pos: (d: number, z: number) => XYZ, prof: Array<[number, number, number]>, bottom: number) => {
    for (let k = 1; k < prof.length; k++) {
      const [da, za] = prof[k - 1]!, [db, zb] = prof[k]!;
      if (db - da < 1e-6) continue;
      const q = [pos(da, bottom), pos(db, bottom), pos(db, zb), pos(da, za)] as const;
      curb.quad(q[0], q[1], q[2], q[3], [0.8, 0.8, 0.8, 0.8]);
      curb.quad(q[3], q[2], q[1], q[0], [0.8, 0.8, 0.8, 0.8]);
    }
  };
  for (let i = 0; i < edges; i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!, ma = mitre[i] ?? out[i]!, mb = mitre[(i + 1) % n] ?? out[i]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-3) continue;
    const div = Math.max(1, Math.ceil(length / STATION));
    const dirAt = (s: number): [number, number] => [ma[0] + (mb[0] - ma[0]) * s, ma[1] + (mb[1] - ma[1]) * s];
    const p = (s: number, d: number, z: number): XYZ => { const m = dirAt(s); return [a[0] + (b[0] - a[0]) * s + m[0] * d, a[1] + (b[1] - a[1]) * s + m[1] * d, z]; };
    // Near a corner the section runs along the mitre, askew to the line: each point of it takes the heights of the
    // line where it lies square off the line, so the top is 6 in over the paving beside it and not over the paving a
    // few inches along (0.1 in out on a 3% drive). The section at a joint itself reads the corner, which both edges share.
    const tx = (b[0] - a[0]) / length, ty = (b[1] - a[1]) / length;
    const station = (s: number) => {
      const m = dirAt(s), l = Math.hypot(m[0], m[1]) || 1, along = s > 0 && s < 1 ? (m[0] * tx + m[1] * ty) / length : 0;
      const memo = new Map<number, CurbHeights>();
      // (at a line's free end, a driveway's mouth most often, the ground behind is read 1 1/4 in back from the end:
      // read at the end itself it was the mouth's apron below, the back ran down to it, and between that station and
      // the next the lawn's corner stood clear above the curb, a wedge of sky, 4701 Bowfield Dr)
      const free = (s === 0 && !closed && i === 0 && !mitre[0]) || (s === 1 && !closed && i === edges - 1 && !mitre[n - 1]);
      return profile(d => {
        const t = free && d >= CURB_BACK_M ? (s === 0 ? Math.min(0.5, END_IN_M / length) : Math.max(0.5, 1 - END_IN_M / length)) : Math.max(0, Math.min(1, s + along * d));
        let h = memo.get(t);
        if (!h) { h = at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, m[0] / l, m[1] / l); memo.set(t, h); }
        return h;
      });
    };
    let left = station(0);
    // (an end another curb runs on from is no end: the two sections meet on the mitre)
    if (!closed && i === 0 && !mitre[0]) cap((d, z) => p(0, d, z), left, Math.min(left[0]![1], left[left.length - 1]![1]));
    // Every station is read, and only those the section needs are built: a station is left out where every point of its
    // section lies within `tolM` of the straight run between the stations kept either side (the curb's points run
    // straight along the line between two stations, so only their heights can differ). Built at every station, the
    // curbs of the streets laid between parcels were 37,861 triangles at 2400 W Heiman St, the plan's own 31,800.
    const sections = [left];
    for (let j = 1; j <= div; j++) sections.push(station(j / div));
    const kept = keptStations(sections, tolM);
    for (let q = 1; q < kept.length; q++) {
      const jl = kept[q - 1]!, jr = kept[q]!, l = jl / div, r = jr / div, right = sections[jr]!;
      left = sections[jl]!;
      for (let k = 1; k < left.length; k++) {
        const [da, zla, ta] = left[k - 1]!, [db, zlb, tb] = left[k]!, zra = right[k - 1]![1], zrb = right[k]![1];
        if (Math.abs(zlb - zla) < 1e-6 && Math.abs(zrb - zra) < 1e-6 && db - da < 1e-6) continue;
        curb.quad(p(l, db, zlb), p(r, db, zrb), p(r, da, zra), p(l, da, zla), [tb, tb, ta, ta]);
      }
    }
    left = sections[div]!;
    if (!closed && i === edges - 1 && !mitre[n - 1]) cap((d, z) => p(1, d, z), left, Math.min(left[0]![1], left[left.length - 1]![1]));
  }
  return curb.done();
}

/** Seat the street-end vertices of an existing driveway on the road crown.
 * This is a rendering join, not a change to the plan footprint or civil grading. */
export function seatDriveApron(geometry: THREE.BufferGeometry | null, roadDistance: (x: number, y: number) => number): THREE.BufferGeometry | null {
  if (!geometry) return null;
  const a = geometry.getAttribute('position');
  let changed = false;
  for (let i = 0; i < a.count; i++) {
    const z = a.getZ(i);
    if (z < 0.05) continue;
    const d = roadDistance(a.getX(i), a.getY(i));
    if (d >= 4.4) continue;
    const roadTop = 0.171 - Math.min(d, 3.55) * (0.041 / 3.55) + 0.004;
    const blend = Math.max(0, Math.min(1, (d - 3.55) / 0.85));
    const joined = roadTop + (z - roadTop) * blend;
    a.setZ(i, Math.min(z, joined));
    changed = true;
  }
  if (changed) {
    a.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  return geometry;
}

/** Scoring on existing walk ribbons. Do not draw seams through a paved crossing or corner. */
export function walkScoring(path: number[][], width: number, z: number, crossing: Covered): THREE.BufferGeometry | null {
  if (width < 0.75) return null;
  const joints = new Faces();
  const half = width / 2 - 0.035;
  let next = 1.48, run = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const x = a[0] ?? 0, y = a[1] ?? 0;
    const dx = (b[0] ?? 0) - x, dy = (b[1] ?? 0) - y, length = Math.hypot(dx, dy);
    if (length < 0.05) continue;
    const tx = dx / length, ty = dy / length;
    const limit = run + length;
    for (; next < limit; next += 1.48) {
      const offset = next - run;
      if (offset < 0.20 || length - offset < 0.20) continue;
      const p = (l: number, d: number): XYZ => [x + tx * (offset + l) - ty * d, y + ty * (offset + l) + tx * d, z + 0.001];
      if ([-half, -half / 2, 0, half / 2, half].some(d => { const [x, y] = p(0, d); return crossing(x, y); })) continue;
      joints.quad(p(-0.004, -half), p(0.004, -half), p(0.004, half), p(-0.004, half));
    }
    run = limit;
  }
  return joints.done();
}

/** Illustrative concrete scoring for a narrow authored walk polygon rather
 * than a centerline. Clip each joint to the exact polygon, including holes. */
export function polygonWalkJoints(rings: Polygon): polygonClipping.MultiPolygon {
  const outer = rings[0];
  if (!outer || outer.length < 4) return [];
  let axis: [number, number] = [1,0], longest = 0;
  for (let i = 1; i < outer.length; i++) {
    const a = outer[i - 1]!, b = outer[i]!, dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy);
    if (d > longest) { longest = d; axis = [dx / d, dy / d]; }
  }
  const [ux,uy] = axis, [x,y] = outer[0]!;
  const along = outer.map(p => (p[0] - x) * ux + (p[1] - y) * uy);
  const cross = outer.map(p => (p[1] - y) * ux - (p[0] - x) * uy);
  const start = Math.min(...along), end = Math.max(...along);
  const left = Math.min(...cross), right = Math.max(...cross), width = right - left;
  // Avoid labeling wide pads, residual driveway slivers, or irregular courts with walk joints.
  if (width < .72 || width > 3.1 || end - start < Math.max(2.4,width * 1.7) || longest < 2) return [];
  const at = (s: number, d: number): [number,number] => [x + ux * s - uy * d, y + uy * s + ux * d];
  const pieces: polygonClipping.MultiPolygon = [];
  try {
    for (let s = start + 1.48; s < end - .25 && pieces.length < 300; s += 1.48) {
      const a = at(s - .003,left), b = at(s + .003,left),
        c = at(s + .003,right), d = at(s - .003,right);
      pieces.push(...polygonClipping.intersection(rings, [[a,b,c,d,a]]));
    }
  } catch { return []; }
  return pieces;
}

/** A bounded, irregular grass silhouette where the modeled verge meets the walk.
 * These are close-range blades, not a new landscape layer or a land-cover inference. */
export function vergeFringe(path: number[][], covered: Covered, budget: number): THREE.BufferGeometry | null {
  const xyz: number[] = [], uv: number[] = [], color: number[] = [];
  let seed = 29579;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let run = 0, next = 0.16;
  for (let i = 1; i < path.length && xyz.length / 9 < budget; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const x = a[0] ?? 0, y = a[1] ?? 0;
    const dx = (b[0] ?? 0) - x, dy = (b[1] ?? 0) - y, len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    const tx = dx / len, ty = dy / len;
    const end = run + len;
    // Keep cost bounded even for a long mapped street far outside the scene.
    const beforeX = Math.abs(tx) > 0.00001 ? (-85 - x) / tx : -Infinity;
    const afterX = Math.abs(tx) > 0.00001 ? (85 - x) / tx : Infinity;
    const beforeY = Math.abs(ty) > 0.00001 ? (-85 - y) / ty : -Infinity;
    const afterY = Math.abs(ty) > 0.00001 ? (85 - y) / ty : Infinity;
    const lo = Math.max(0, Math.min(beforeX, afterX), Math.min(beforeY, afterY));
    const hi = Math.min(len, Math.max(beforeX, afterX), Math.max(beforeY, afterY));
    next = Math.max(next, run + lo);
    for (; next < run + hi && xyz.length / 9 < budget; next += 0.22 + rand() * 0.25) {
      const s = next - run;
      if (s < 0.12 || len - s < 0.12) continue;
      const cx = x + s * tx, cy = y + s * ty;
      if (Math.hypot(cx, cy) > 78) continue;
      for (const side of [-1, 1]) {
        for (const edge of [4.065, 5.13]) {
          if (xyz.length / 9 >= budget) break;
          const d = side * (edge + rand() * 0.06);
          const px = cx - ty * d, py = cy + tx * d;
          if (covered(px, py) || covered(cx - ty * side * 4.05, cy + tx * side * 4.05)) continue;
          const width = 0.012 + rand() * 0.025, height = 0.025 + rand() * 0.07;
          const angle = rand() * Math.PI * 2, wx = Math.cos(angle) * width, wy = Math.sin(angle) * width;
          const lean = (rand() - 0.5) * 0.09;
          const base = GROUND.roadVergeOuter - 0.008;
          const tip = 0.81 + rand() * 0.27;
          xyz.push(px - wx, py - wy, base, px + wx, py + wy, base, px + lean * tx, py + lean * ty, base + height);
          uv.push(px - wx, py - wy, px + wx, py + wy, px + lean * tx, py + lean * ty);
          color.push(0.61, 0.65, 0.54, 0.66, 0.70, 0.58, tip, tip, tip * 0.9);
        }
      }
    }
    run = end;
    if (next < run) next = run + 0.14;
  }
  if (!xyz.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('groundTint', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}


/** Soil exposed in patches by sidewalk edging and curb runoff. The strip tapers
 * to nothing where the lawn is healthy. Vertices stay in the modeled verge. */
export function vergeSoil(path: number[][], covered: Covered, budget: number): THREE.BufferGeometry | null {
  if (budget < 2) return null;
  const soil = new Faces(true);
  let run = 0, triangles = 0;
  for (let i = 1; i < path.length && triangles + 2 <= budget; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const x = a[0] ?? 0, y = a[1] ?? 0;
    const dx = (b[0] ?? 0) - x, dy = (b[1] ?? 0) - y, len = Math.hypot(dx, dy);
    if (len < 0.12) continue;
    const tx = dx / len, ty = dy / len;
    const pos = (s: number, d: number, z: number): XYZ => [x + tx * s - ty * d, y + ty * s + tx * d, z];
    // Crop the iteration range near the model so a long contextual road is cheap.
    const along = -(x * tx + y * ty);
    const start = Math.ceil(Math.max(0, along - 65) / 0.32) * 0.32;
    const finish = Math.min(len, along + 65);
    for (let l = start; l < finish && triangles + 2 <= budget; l += 0.32) {
      const r = Math.min(l + 0.32, finish), mid = (l + r) / 2;
      if (r - l < 0.03 || Math.hypot(x + tx * mid, y + ty * mid) > 63) continue;
      for (const side of [-1, 1]) for (const edge of [4.022, 5.218]) {
        if (triangles + 2 > budget) continue;
        const intoGrass = edge < 5 ? 1 : -1;
        const width = (s: number) => {
          const v = run + s + side * 1.83 + edge * 1.91;
          const patch = 0.29 + 0.38 * Math.sin(v * 1.37) + 0.23 * Math.sin(v * 3.16 + 1.1) + 0.10 * Math.sin(v * 11.1);
          return Math.max(0, patch) * (edge < 5 ? 0.15 : 0.19);
        };
        const wa = width(l), wb = width(r);
        if (Math.max(wa, wb) < 0.025) continue;
        const offset = (w: number) => side * (edge + intoGrass * w);
        if ([l, mid, r].some(s => [0, width(s) / 2, width(s)].some(w => {
          const [px, py] = pos(s, offset(w), 0);
          return covered(px, py);
        }))) continue;
        const z = GROUND.roadVergeOuter + 0.0032;
        const a = pos(l, offset(0), z), b = pos(r, offset(0), z);
        const c = pos(r, offset(Math.max(0.002, wb)), z - 0.0018);
        const d = pos(l, offset(Math.max(0.002, wa)), z - 0.0018);
        if (side * intoGrass > 0) soil.quad(a, b, c, d, [0.78, 0.78, 1.07, 1.07]);
        else soil.quad(d, c, b, a, [1.07, 1.07, 0.78, 0.78]);
        triangles += 2;
      }
    }
    run += len;
  }
  return soil.done();
}
