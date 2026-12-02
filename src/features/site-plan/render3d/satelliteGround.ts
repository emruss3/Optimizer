/**
 * Real satellite ground for the 3D surroundings (opt-in).
 *
 * Neighbor parcels are otherwise flat green plates with illustrated buildings.
 * When this option is on, Mapbox satellite imagery is draped under the scheme
 * and those illustrations step back so the photo can read.
 */
import * as THREE from 'three';
import { MAPBOX_TOKEN } from '../../../lib/mapbox';

const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014;

export interface GroundOrigin {
  latDeg: number;
  lonDeg: number;
}

export interface LocalBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface SatelliteGround {
  texture: THREE.Texture;
  bounds: LocalBounds;
  dispose(): void;
}

/** Metres per degree of longitude / latitude at the origin (WGS84), matching scene/frame. */
export function metresPerDegree(latDeg: number): { x: number; y: number } {
  const lat = (latDeg * Math.PI) / 180;
  const sin = Math.sin(lat);
  const cos = Math.cos(lat);
  const w2 = 1 - WGS84_E2 * sin * sin;
  const kx = cos / Math.sqrt(w2);
  const ky = (cos * (1 - WGS84_E2)) / Math.pow(w2, 1.5);
  return { x: (kx * WGS84_A * Math.PI) / 180, y: (ky * WGS84_A * Math.PI) / 180 };
}

/** Local ground metres (east, north of origin) → WGS84 degrees. */
export function localToLonLat(origin: GroundOrigin, x: number, y: number): { lon: number; lat: number } {
  const m = metresPerDegree(origin.latDeg);
  return { lon: origin.lonDeg + x / m.x, lat: origin.latDeg + y / m.y };
}

/** Cover the neighbour parcels when known; otherwise a ring around the scheme. */
export function satelliteBounds(
  extent: number,
  context: Array<{ polygon: number[][][]; elevation: number }> | undefined,
): LocalBounds {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const c of context ?? []) {
    if (c.elevation >= 1) continue;
    const ring = c.polygon[0];
    if (!ring) continue;
    for (const p of ring) {
      const x = p[0] ?? 0, y = p[1] ?? 0;
      if (x < west) west = x;
      if (x > east) east = x;
      if (y < south) south = y;
      if (y > north) north = y;
    }
  }
  if (!Number.isFinite(west)) {
    const half = Math.max(80, extent * 1.35);
    return { west: -half, south: -half, east: half, north: half };
  }
  // a little air past the last neighbour so the photo does not cut off at the lot line
  const pad = Math.max(18, extent * 0.08);
  return { west: west - pad, south: south - pad, east: east + pad, north: north + pad };
}

/** Mapbox Static Images URL for a local-metre box (satellite-v9, no labels). */
export function satelliteStaticUrl(
  origin: GroundOrigin,
  bounds: LocalBounds,
  token: string,
  size = 1024,
): string | null {
  if (!token || !Number.isFinite(origin.latDeg) || !Number.isFinite(origin.lonDeg)) return null;
  if (!(origin.latDeg || origin.lonDeg)) return null;
  const sw = localToLonLat(origin, bounds.west, bounds.south);
  const ne = localToLonLat(origin, bounds.east, bounds.north);
  if (!(ne.lon > sw.lon && ne.lat > sw.lat)) return null;
  const px = Math.max(256, Math.min(1280, Math.round(size)));
  const box = `[${sw.lon},${sw.lat},${ne.lon},${ne.lat}]`;
  return `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/${encodeURIComponent(box)}/${px}x${px}?access_token=${encodeURIComponent(token)}`;
}

export async function loadSatelliteGround(opts: {
  origin: GroundOrigin;
  extent: number;
  contextPolygons?: Array<{ polygon: number[][][]; elevation: number }>;
  token?: string | undefined;
  size?: number;
}): Promise<SatelliteGround> {
  const token = opts.token ?? MAPBOX_TOKEN;
  const bounds = satelliteBounds(opts.extent, opts.contextPolygons);
  const url = satelliteStaticUrl(opts.origin, bounds, token ?? '', opts.size);
  if (!url) throw new Error('Satellite ground needs a Mapbox token and a real site origin.');
  const texture = await new THREE.TextureLoader().loadAsync(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return {
    texture,
    bounds,
    dispose() {
      texture.dispose();
    },
  };
}

/** A flat quad in local metres with UVs matching a geo-bounded satellite texture. */
export function satellitePlate(bounds: LocalBounds, z: number): THREE.BufferGeometry {
  const { west: w, south: s, east: e, north: n } = bounds;
  const pos = new Float32Array([
    w, s, z, e, s, z, e, n, z,
    w, s, z, e, n, z, w, n, z,
  ]);
  const uv = new Float32Array([
    0, 0, 1, 0, 1, 1,
    0, 0, 1, 1, 0, 1,
  ]);
  const nor = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1,
    0, 0, 1, 0, 0, 1, 0, 0, 1,
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}
