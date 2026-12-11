/**
 * Real satellite ground for the 3D surroundings (opt-in).
 *
 * Neighbor parcels are otherwise flat green plates with illustrated buildings.
 * When this option is on, Mapbox satellite imagery is draped under the scheme
 * and those illustrations step back so the photo can read.
 */
import * as THREE from 'three';
import { MAPBOX_TOKEN } from '../../../lib/mapboxToken';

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

export type SatelliteSource = 'mapbox' | 'esri';

export interface SatelliteGround {
  texture: THREE.Texture;
  bounds: LocalBounds;
  source: SatelliteSource;
  dispose(): void;
}

export interface ImageryRequest {
  url: string;
  width: number;
  height: number;
  /** Bounding box in the image spatial reference (degrees for Mapbox lon/lat; metres for Esri 3857). */
  bbox: { xmin: number; ymin: number; xmax: number; ymax: number };
  /** EPSG code of bbox / image. */
  sr: 4326 | 3857;
  source: SatelliteSource;
}

/**
 * Ground metres per degree of longitude / latitude at the origin (WGS84).
 * Longitude uses the parallel radius (N·cos φ). Latitude uses the meridional
 * radius of curvature M = a(1−e²)/w^1.5 — not the frame.ts ky scale (that is
 * ground metres per EPSG:3857 metre and still carries cos φ).
 */
export function metresPerDegree(latDeg: number): { x: number; y: number } {
  const lat = (latDeg * Math.PI) / 180;
  const sin = Math.sin(lat);
  const cos = Math.cos(lat);
  const w2 = 1 - WGS84_E2 * sin * sin;
  const metresLon = (WGS84_A * cos * Math.PI) / (180 * Math.sqrt(w2));
  const metresLat = (WGS84_A * (1 - WGS84_E2) * Math.PI) / (180 * Math.pow(w2, 1.5));
  return { x: metresLon, y: metresLat };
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

/** Web Mercator metres for a lon/lat (EPSG:3857). */
export function lonLatToMercator(lonDeg: number, latDeg: number): { x: number; y: number } {
  const lat = Math.max(-85.05112878, Math.min(85.05112878, latDeg));
  const x = (lonDeg * Math.PI) / 180 * WGS84_A;
  const y = WGS84_A * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return { x, y };
}

/**
 * Pixel size so the image aspect matches the Web Mercator bbox.
 * A square request would letterbox and leave UV 0..1 covering pixels outside the bounds.
 */
export function satelliteImageSize(
  origin: GroundOrigin,
  bounds: LocalBounds,
  maxPx = 1024,
): { width: number; height: number; mercAspect: number } {
  const sw = localToLonLat(origin, bounds.west, bounds.south);
  const ne = localToLonLat(origin, bounds.east, bounds.north);
  const a = lonLatToMercator(sw.lon, sw.lat);
  const b = lonLatToMercator(ne.lon, ne.lat);
  const mercW = Math.max(1e-6, b.x - a.x);
  const mercH = Math.max(1e-6, b.y - a.y);
  const mercAspect = mercW / mercH;
  const cap = Math.max(256, Math.min(1280, Math.round(maxPx)));
  if (mercAspect >= 1) {
    const width = cap;
    const height = Math.max(256, Math.min(1280, Math.round(cap / mercAspect)));
    return { width, height, mercAspect };
  }
  const height = cap;
  const width = Math.max(256, Math.min(1280, Math.round(cap * mercAspect)));
  return { width, height, mercAspect };
}

/** Mapbox Static Images request (lon/lat bbox; Mapbox Static is Mercator-fitted). */
export function mapboxImageryRequest(
  origin: GroundOrigin,
  bounds: LocalBounds,
  token: string,
  size = 1024,
): ImageryRequest | null {
  if (!token || !Number.isFinite(origin.latDeg) || !Number.isFinite(origin.lonDeg)) return null;
  if (!(origin.latDeg || origin.lonDeg)) return null;
  const sw = localToLonLat(origin, bounds.west, bounds.south);
  const ne = localToLonLat(origin, bounds.east, bounds.north);
  if (!(ne.lon > sw.lon && ne.lat > sw.lat)) return null;
  const { width, height } = satelliteImageSize(origin, bounds, size);
  const box = `[${sw.lon},${sw.lat},${ne.lon},${ne.lat}]`;
  return {
    // The box goes in the path as written: Mapbox answers 404 when its brackets and commas are percent-encoded.
    url: `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/${box}/${width}x${height}?access_token=${encodeURIComponent(token)}`,
    width,
    height,
    bbox: { xmin: sw.lon, ymin: sw.lat, xmax: ne.lon, ymax: ne.lat },
    sr: 4326,
    source: 'mapbox',
  };
}

/** @deprecated Prefer mapboxImageryRequest — kept for call sites that only need the URL. */
export function satelliteStaticUrl(
  origin: GroundOrigin,
  bounds: LocalBounds,
  token: string,
  size = 1024,
): string | null {
  return mapboxImageryRequest(origin, bounds, token, size)?.url ?? null;
}

/**
 * Esri World Imagery for the same local box when Mapbox is not configured.
 * Bbox and image are EPSG:3857 so the Mercator-aspect pixel size matches the
 * image SR (a degree bbox with Mercator sizing reintroduces N–S drift).
 */
export function esriImageryRequest(
  origin: GroundOrigin,
  bounds: LocalBounds,
  size = 1024,
): ImageryRequest | null {
  if (!Number.isFinite(origin.latDeg) || !Number.isFinite(origin.lonDeg)) return null;
  if (!(origin.latDeg || origin.lonDeg)) return null;
  const sw = localToLonLat(origin, bounds.west, bounds.south);
  const ne = localToLonLat(origin, bounds.east, bounds.north);
  if (!(ne.lon > sw.lon && ne.lat > sw.lat)) return null;
  const a = lonLatToMercator(sw.lon, sw.lat);
  const b = lonLatToMercator(ne.lon, ne.lat);
  const { width, height } = satelliteImageSize(origin, bounds, size);
  const params = new URLSearchParams({
    bbox: `${a.x},${a.y},${b.x},${b.y}`,
    bboxSR: '3857',
    imageSR: '3857',
    size: `${width},${height}`,
    format: 'jpg',
    f: 'image',
  });
  return {
    url: `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?${params}`,
    width,
    height,
    bbox: { xmin: a.x, ymin: a.y, xmax: b.x, ymax: b.y },
    sr: 3857,
    source: 'esri',
  };
}

/** @deprecated Prefer esriImageryRequest. */
export function esriImageryUrl(
  origin: GroundOrigin,
  bounds: LocalBounds,
  size = 1024,
): string | null {
  return esriImageryRequest(origin, bounds, size)?.url ?? null;
}

/** Aspect of the request bbox in its image SR vs the pixel size (should match within ~1%). */
export function imageryAspectRatio(req: ImageryRequest): { bbox: number; pixels: number } {
  const bbox = (req.bbox.xmax - req.bbox.xmin) / Math.max(1e-9, req.bbox.ymax - req.bbox.ymin);
  const pixels = req.width / req.height;
  return { bbox, pixels };
}

/** Fetch imagery as a blob URL so WebGL textures work even when Image CORS is flaky. */
async function textureFromUrl(url: string, signal?: AbortSignal): Promise<THREE.Texture> {
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`Satellite imagery HTTP ${res.status}`);
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) throw new Error(`Satellite imagery was ${blob.type || 'not an image'}`);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const loader = new THREE.TextureLoader();
    const texture = await loader.loadAsync(objectUrl);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    // Keep the decoded bitmap; GPU upload happens on first draw.
    texture.needsUpdate = true;
    return texture;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function groundFromRequest(
  req: ImageryRequest,
  bounds: LocalBounds,
  signal?: AbortSignal,
): Promise<SatelliteGround> {
  const texture = await textureFromUrl(req.url, signal);
  return {
    texture,
    bounds,
    source: req.source,
    dispose() {
      texture.dispose();
    },
  };
}

/**
 * Prefer Mapbox Static when a token is configured; if that request fails
 * (token scope, billing, 4xx/5xx, non-image body), fall back to Esri World Imagery
 * so Satellite does not die as a green lawn with a silent ✕.
 */
export async function loadSatelliteGround(opts: {
  origin: GroundOrigin;
  extent: number;
  contextPolygons?: Array<{ polygon: number[][][]; elevation: number }>;
  token?: string | undefined;
  size?: number;
  signal?: AbortSignal;
}): Promise<SatelliteGround> {
  const token = opts.token ?? MAPBOX_TOKEN;
  const bounds = satelliteBounds(opts.extent, opts.contextPolygons);
  const mapbox = mapboxImageryRequest(opts.origin, bounds, token ?? '', opts.size);
  const esri = esriImageryRequest(opts.origin, bounds, opts.size);
  if (!mapbox && !esri) throw new Error('Satellite ground needs a real site origin.');

  if (mapbox) {
    try {
      return await groundFromRequest(mapbox, bounds, opts.signal);
    } catch (err) {
      if (!esri) throw err;
      opts.signal?.throwIfAborted();
      console.warn(
        '[satelliteGround] Mapbox Static failed; falling back to Esri World Imagery',
        err instanceof Error ? err.message : err,
      );
    }
  }
  return groundFromRequest(esri!, bounds, opts.signal);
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
