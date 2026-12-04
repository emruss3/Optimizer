import * as THREE from 'three';
import { pointInPolygon } from '../scene/frame';

type XYZ = [number, number, number];
type Ring = number[][];
type Color = readonly [number, number, number];
const palette = (r: number, g: number, b: number): Color =>
  new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace).toArray();
const SEDGE = [palette(98, 125, 73), palette(135, 150, 88), palette(115, 145, 97)];
const FORB = [palette(89, 126, 77), palette(110, 142, 83), palette(140, 157, 91)];
const BLOOM = [palette(182, 138, 168), palette(206, 182, 120), palette(140, 130, 179)];
const STEM = palette(116, 124, 68);

function clearance(x: number, y: number, polygon: Ring[]): number {
  let nearest = Infinity;
  for (const ring of polygon) for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
    const ax = a[0] ?? 0, ay = a[1] ?? 0, dx = (b[0] ?? 0) - ax, dy = (b[1] ?? 0) - ay;
    const length2 = dx * dx + dy * dy;
    if (length2 === 0) continue;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length2));
    nearest = Math.min(nearest, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
  }
  return Math.sqrt(nearest);
}

/** Illustrative sedges, upright rushes and occasional flowering plants.
 * Every plant's envelope fits inside a clipped bed, including around holes.
 * Its base follows the existing bed surface. This is not a planting plan. */
export function biogardenPlanting(
  polygon: Ring[], bedAt: (x: number, y: number) => number, id: string, light = false,
): THREE.BufferGeometry | null {
  const ring = polygon[0] ?? [];
  if (ring.length < 3) return null;
  const xs = ring.map(p => p[0] ?? 0), ys = ring.map(p => p[1] ?? 0);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), width = Math.max(...xs) - x0, depth = Math.max(...ys) - y0;
  if (Math.min(width, depth) < .3) return null;
  let seed = 2166136261;
  for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const key = seed;
  const phase = random() * Math.PI * 2;
  const pos: number[] = [], uv: number[] = [], tint: number[] = [];
  const triangle = (a: XYZ, b: XYZ, c: XYZ, color: Color, top = 1.12) => {
    pos.push(...a, ...b, ...c);
    uv.push(0, 0, 1, 0, .5, 1);
    tint.push(...color.map(v => v * .69), ...color, ...color.map(v => v * top));
  };
  const tuft = (x: number, y: number, edge: number, plantSeed: number, size: number) => {
    const detail = () => { plantSeed = (Math.imul(plantSeed, 1664525) + 1013904223) >>> 0; return plantSeed / 4294967296; };
    const onRim = edge < .82;
    const form = detail();
    const forb = form < (onRim ? .56 : .23);
    const upright = !onRim && form > .65;
    const origin: XYZ = [x, y, bedAt(x, y)];
    const height = size * (forb ? .34 : upright ? .63 : .46) * (.74 + detail() * .59);
    const spread = Math.min(edge * .82, size * (upright ? .17 : .44) * (.70 + detail() * .50));
    const blooms = forb && detail() < .42;
    const bloom = BLOOM[Math.floor(detail() * BLOOM.length)]!;
    const blades = forb ? (light ? 6 : 9) : light ? 8 : 13;
    for (let j = 0; j < blades; j++) {
      const angle = j * 2.39996 + phase + detail() * .45;
      const dx = Math.cos(angle), dy = Math.sin(angle), n = Math.min(spread * .23, forb ? .043 : .017);
      const reach = spread * (.54 + detail() * .36);
      const h = height * (.62 + detail() * .48);
      const base: XYZ = [x + dx * .018, y + dy * .018, origin[2]];
      const mid: XYZ = [x + dx * reach * .53, y + dy * reach * .53, origin[2] + h * .67];
      const tip: XYZ = [x + dx * reach, y + dy * reach, origin[2] + h * (forb ? .79 : 1)];
      const l: XYZ = [mid[0] - dy * n, mid[1] + dx * n, mid[2]];
      const r: XYZ = [mid[0] + dy * n, mid[1] - dx * n, mid[2]];
      const leaf = (forb ? FORB : SEDGE)[j % 3]!;
      triangle(base, r, l, leaf);
      triangle(l, r, tip, leaf, 1.05);
    }
    if (blooms) {
      const stemTop = origin[2] + height * 1.4;
      triangle(origin, [x + .009, y, stemTop], [x - .009, y, stemTop], STEM);
      triangle(origin, [x, y + .009, stemTop], [x, y - .009, stemTop], STEM);
      for (let i = 0; i < 5; i++) {
        const theta = i * Math.PI * .4, d = .077;
        triangle([x, y, stemTop], [x + Math.cos(theta - .36) * d, y + Math.sin(theta - .36) * d, stemTop + .019],
          [x + Math.cos(theta + .36) * d, y + Math.sin(theta + .36) * d, stemTop + .037], bloom);
      }
    }
  };
  const cell = Math.max(.76, Math.sqrt(width * depth / 300));
  const cols = Math.max(1, Math.round(width / cell)), rows = Math.max(1, Math.round(depth / cell));
  for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) {
    const x = x0 + (col + .13 + random() * .74) * width / cols;
    const y = y0 + (row + .13 + random() * .74) * depth / rows;
    if (!pointInPolygon(x, y, polygon)) continue;
    const edge = clearance(x, y, polygon);
    if (edge < .14) continue;
    // Uneven drifts of plants leave exposed media between them. The rim
    // uses lower plants and the interior adds upright rushes.
    const drift = .68 + .18 * Math.sin(x * .66 + y * .31 + phase) + .13 * Math.cos(y * .79 - x * .34 - phase);
    if (random() > drift) continue;
    const cellSeed = key ^ Math.imul(col + 1, 3935559001) ^ Math.imul(row + 1, 2691343689);
    tuft(x, y, edge, cellSeed, 1);
    if (drift > .73 && random() < .62) {
      const angle = random() * Math.PI * 2, hop = .18 + random() * .24;
      const px = x + Math.cos(angle) * hop, py = y + Math.sin(angle) * hop;
      if (!pointInPolygon(px, py, polygon)) continue;
      const inset = clearance(px, py, polygon);
      if (inset >= .14) tuft(px, py, inset, cellSeed ^ 0x5ca1ab1e, .72);
    }
  }
  if (!pos.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('groundTint', new THREE.Float32BufferAttribute(tint, 3));
  geometry.computeVertexNormals();
  return geometry;
}
