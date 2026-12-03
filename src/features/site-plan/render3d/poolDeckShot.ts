import type { RenderSlab } from '../ui/renderModel';
import { FT, type Shot } from './shots';

/** Stand inside the circulation strip of the actual fitted pool, inside its
 * guaranteed dry deck band. The host pad offset is the same one used by
 * the mesh. This is a presentation camera, not a check of the route there. */
export function poolDeckShot(pool: RenderSlab, padAt: (x: number, y: number) => number): Shot | null {
  const [a, b, c, d] = pool.polygon[0] ?? [];
  if (pool.surface !== 'pool-water' || !a || !b || !c || !d) return null;
  const geometry = [a, b, c, d];
  if (geometry.some(p => p.length < 3 || !p.slice(0, 3).every(Number.isFinite))) return null;
  const near = [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
  const far = [(c[0]! + d[0]!) / 2, (c[1]! + d[1]!) / 2];
  const dx = far[0]! - near[0]!, dy = far[1]! - near[1]!, depth = Math.hypot(dx, dy);
  if (depth < 2 || Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) < 4) return null;
  // A diagonal across the deck makes both the edge and the enclosure
  // readable rather than framing a band of water straight on.
  const wx = b[0]! - a[0]!, wy = b[1]! - a[1]!;
  const eyeX = near[0]! - .32 * wx - dx / depth * 0.7, eyeY = near[1]! - .32 * wy - dy / depth * 0.7;
  const tx = near[0]! + dx * .86 + .14 * wx, ty = near[1]! + dy * .86 + .14 * wy;
  const waterBase = (x: number, y: number) => a[2]! + padAt(x, y);
  const eye = waterBase(eyeX, eyeY) + .15 + 5.5 * FT;
  const aim = waterBase(tx, ty) + .56;
  if (![eye, aim].every(Number.isFinite)) return null;
  return { position: [eyeX, eyeY, eye], target: [tx, ty, aim], fovDeg: 55, lift: 1,
    basis: 'Pool deck · eye level on the modeled dry paving', subject: pool.id };
}

/** Low three-quarter overview centered on the real water mesh, not parcel extents. */
export function poolAerialShot(pool: RenderSlab, padAt: (x: number, y: number) => number): Shot | null {
  const eye = poolDeckShot(pool, padAt);
  if (!eye) return null;
  const [a, b, c] = pool.polygon[0]!;
  const width = Math.hypot(b![0]! - a![0]!, b![1]! - a![1]!);
  const x = (a![0]! + c![0]!) / 2, y = (a![1]! + c![1]!) / 2, z = a![2]! + padAt(x, y);
  if (!Number.isFinite(z)) return null;
  const k = Math.max(15, 1.1 * width);
  const [u, v] = eye.position;
  const distance = Math.hypot(u - x, v - y);
  return { position: [x + (u - x) * k / distance, y + (v - y) * k / distance, z + k * 1.30],
    target: [x, y, z + .15], fovDeg: 52, lift: 1, basis: 'Pool courtyard · three-quarter view of water, dry deck and shade', subject: pool.id };
}
