// Measures the conditioned area of each Middle Tennessee placement model from the model itself (owner, 12-08:
// "Measure from 3D"), and writes src/features/site-plan/housing/measuredHomeAreas.json.
// Usage: npx vite-node scripts/housing/measure-home-areas.ts
//
// For each current placement model: the roof heights over a 1-ft grid seen from above. The ground floor is the house
// footprint (the design's own volumes, detached garage left out) wherever the model stands 8 ft or more over it, less
// an attached garage (each door's width by GARAGE_DEPTH_FT). The upper floor is the part of that footprint where the
// model stands UPPER_CLEAR_FT or more over the lowest point of the model: room for a second floor 10.5 ft up with
// 7 ft clear under the roof. Covered porches outside the volumes and one-story wings drop out by themselves.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PORTFOLIO_PLACEMENT_DESIGNS } from '../../src/features/site-plan/housing/portfolioPlacement';
import { authoredHomeRevision } from '../../src/features/site-plan/scene/homeRenderIdentity';
import { readCoordinatedGlb } from '../housing-preview/portfolio/readCoordinatedGlb';
import { GARAGE_DEPTH_FT } from '../../src/features/site-plan/housing/measuredArea';

const FT = 0.3048;
const COVERED_FT = 8;
const UPPER_CLEAR_FT = 17.5;
const CELL_FT = 1;

type V3 = [number, number, number];
function triangles(file: string): V3[][] {
  const b = readFileSync(file);
  const jsonLen = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const accessor = (i: number): number[][] => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView];
    const n = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type]!;
    const size = ({ 5126: 4, 5125: 4, 5123: 2, 5121: 1 } as Record<number, number>)[a.componentType]!;
    const read = (o: number) => a.componentType === 5126 ? b.readFloatLE(o) : a.componentType === 5125 ? b.readUInt32LE(o) : a.componentType === 5123 ? b.readUInt16LE(o) : b.readUInt8(o);
    const stride = v.byteStride ?? size * n, base = binStart + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count }, (_, k) => Array.from({ length: n }, (_, c) => read(base + k * stride + c * size)));
  };
  type M = number[][];
  const mul = (a: M, c: M): M => a.map((row, i) => c[0]!.map((_, k) => row.reduce((s, _, t) => s + a[i]![t]! * c[t]![k]!, 0)));
  const local = (n: { matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }): M => {
    if (n.matrix) return [0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => n.matrix![c * 4 + r]!));
    const [tx, ty, tz] = n.translation ?? [0, 0, 0], [sx, sy, sz] = n.scale ?? [1, 1, 1], [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
    const R = [[1 - 2 * (y! * y! + z! * z!), 2 * (x! * y! - z! * w!), 2 * (x! * z! + y! * w!)], [2 * (x! * y! + z! * w!), 1 - 2 * (x! * x! + z! * z!), 2 * (y! * z! - x! * w!)], [2 * (x! * z! - y! * w!), 2 * (y! * z! + x! * w!), 1 - 2 * (x! * x! + y! * y!)]];
    const t = [tx!, ty!, tz!];
    return [...R.map((row, r) => [row[0]! * sx!, row[1]! * sy!, row[2]! * sz!, t[r]!]), [0, 0, 0, 1]];
  };
  const out: V3[][] = [];
  const walk = (ni: number, parent: M) => {
    const n = j.nodes[ni], m = mul(parent, local(n));
    if (n.mesh != null) for (const prim of j.meshes[n.mesh].primitives) {
      if ((prim.mode ?? 4) !== 4) continue;
      const P = accessor(prim.attributes.POSITION).map(q => [0, 1, 2].map(r => m[r]![0]! * q[0]! + m[r]![1]! * q[1]! + m[r]![2]! * q[2]! + m[r]![3]!) as V3);
      const I = prim.indices != null ? accessor(prim.indices).map(q => q[0]!) : P.map((_, k) => k);
      for (let k = 0; k + 2 < I.length; k += 3) out.push([P[I[k]!]!, P[I[k + 1]!]!, P[I[k + 2]!]!]);
    }
    for (const c of n.children ?? []) walk(c, m);
  };
  const identity: M = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (const r of j.scenes[j.scene ?? 0].nodes) walk(r, identity);
  return out;
}

/** The highest point of the model over each 1-ft cell, plan coordinates in feet (x east, y = −z of the glTF). */
function heightField(tris: V3[][]) {
  const pts = tris.flat().map(([x, y, z]) => [x / FT, -z / FT, y / FT] as V3);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, base = Infinity;
  for (const [x, y, z] of pts) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); base = Math.min(base, z); }
  const x0 = Math.floor(minX) - 1, y0 = Math.floor(minY) - 1;
  const nx = Math.ceil(maxX - x0) + 2, ny = Math.ceil(maxY - y0) + 2;
  const top = new Float64Array(nx * ny).fill(-Infinity);
  for (let t = 0; t < pts.length; t += 3) {
    const [a, b, c] = [pts[t]!, pts[t + 1]!, pts[t + 2]!];
    const minX = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - x0) / CELL_FT)), maxX = Math.min(nx - 1, Math.floor((Math.max(a[0], b[0], c[0]) - x0) / CELL_FT));
    const minY = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - y0) / CELL_FT)), maxY = Math.min(ny - 1, Math.floor((Math.max(a[1], b[1], c[1]) - y0) / CELL_FT));
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    for (let i = minX; i <= maxX; i++) for (let k = minY; k <= maxY; k++) {
      const px = x0 + (i + 0.5) * CELL_FT, py = y0 + (k + 0.5) * CELL_FT;
      let h: number;
      if (Math.abs(det) < 1e-9) h = Math.max(a[2], b[2], c[2]); // a vertical face: its top edge over the cell it stands on
      else {
        const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / det, l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / det, l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        h = l1 * a[2] + l2 * b[2] + l3 * c[2];
      }
      if (h > top[k * nx + i]!) top[k * nx + i] = h;
    }
  }
  return { x0, y0, nx, ny, top, base };
}

const out = resolve('src/features/site-plan/housing/measuredHomeAreas.json');
// Preserve historic measured revisions. A new release must never reprice a
// saved placement by replacing the area of its prior asset.
const results: Record<string, unknown> = JSON.parse(readFileSync(out,'utf8')).models;
const rounded=(n:number)=>Math.round(n*100)/100;
for (const h of PORTFOLIO_PLACEMENT_DESIGNS) {
  const ext = h.exteriorAsset;
  if (!ext) continue;
  const revision = authoredHomeRevision(h);
  const key = `${ext.slug}-v${revision}`;
  const file = resolve('public/home-designs/middle-tennessee/placement', `${key}.glb`);
  const bytes = readFileSync(file);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const coordinated=readCoordinatedGlb(bytes);
  if (coordinated) {
    const groundSf=coordinated.floors[0]!.conditionedSf;
    const upperSf=rounded(coordinated.floors.slice(1).reduce((sum,f)=>sum+f.conditionedSf,0));
    const garageSf=rounded(coordinated.floors.reduce((sum,f)=>sum+f.garageSf,0));
    results[key]={design:h.name,sha256,matchesRelease:sha256===ext.sha256,method:'mesh-slabs',
      groundSf,upperSf,heatedSf:rounded(groundSf+upperSf),garageSf};
    continue;
  }
  const field = heightField(triangles(file));
  const rects = h.volumes.map(v => v.rect);
  const holds = (px: number, py: number, [x, y, w, d]: readonly number[]) => px >= x! - 0.5 && px <= x! + w! + 0.5 && py >= y! - 0.5 && py <= y! + d! + 0.5;
  const garageBlocks = ext.detachedGarage ? rects.filter(r => ext.garage.some(g => holds(g.at[0], g.at[1], r))) : [];
  const house = rects.filter(r => !garageBlocks.includes(r));
  const inHouse = (px: number, py: number) => house.some(([x, y, w, d]) => px >= x && px <= x + w && py >= y && py <= y + d);
  let ground = 0, upper = 0;
  for (let k = 0; k < field.ny; k++) for (let i = 0; i < field.nx; i++) {
    const px = field.x0 + (i + 0.5) * CELL_FT, py = field.y0 + (k + 0.5) * CELL_FT;
    if (!inHouse(px, py)) continue;
    const rise = field.top[k * field.nx + i]! - field.base;
    if (rise >= COVERED_FT) ground += CELL_FT * CELL_FT;
    if (rise >= UPPER_CLEAR_FT) upper += CELL_FT * CELL_FT;
  }
  const garage = ext.detachedGarage ? 0 : ext.garage.reduce((t, g) => t + g.width * GARAGE_DEPTH_FT, 0);
  const groundSf = Math.max(0, Math.round(ground - garage)), upperSf = Math.round(upper);
  results[key] = { design: h.name, sha256, matchesRelease: sha256 === ext.sha256, groundSf, upperSf, heatedSf: groundSf + upperSf, garageSf: Math.round(garage) };
  console.log(key.padEnd(9), h.name.padEnd(26), 'ground', groundSf, 'upper', upperSf, 'heated', groundSf + upperSf, sha256 === ext.sha256 ? '' : '(sha differs from release)');
}
writeFileSync(out, JSON.stringify({
  method: `Coordinated releases are measured from the exported slab geometry by use and story. Earlier placement models use roof heights on a ${CELL_FT}-ft grid; ground floor = house footprint covered ${COVERED_FT} ft or more, less an attached garage (door width x ${GARAGE_DEPTH_FT} ft); upper floor = footprint ${UPPER_CLEAR_FT} ft or more under the roof.`,
  models: results,
}, null, 2) + '\n');
console.log('wrote', out);
