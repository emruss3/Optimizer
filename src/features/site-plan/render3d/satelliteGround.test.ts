import { describe, expect, it } from 'vitest';
import { createGroundFrame } from '../scene/frame';
import {
  esriImageryUrl,
  localToLonLat,
  lonLatToMercator,
  metresPerDegree,
  satelliteBounds,
  satelliteImageSize,
  satelliteStaticUrl,
} from './satelliteGround';

const NASHVILLE = { latDeg: 36.1627, lonDeg: -86.7816 };
const WGS84_A = 6378137;

describe('satellite ground geo', () => {
  it('uses meridional metres-per-degree (not frame ky) at Nashville', () => {
    const m = metresPerDegree(NASHVILLE.latDeg);
    expect(m.y).toBeCloseTo(110_950, -2);
    expect(m.x).toBeCloseTo(89_980, -2); // ~89.9 km/deg at Nashville
    const ne = localToLonLat(NASHVILLE, 100, 50);
    expect(ne.lon).toBeGreaterThan(NASHVILLE.lonDeg);
    expect(ne.lat).toBeGreaterThan(NASHVILLE.latDeg);
    expect(ne.lon - NASHVILLE.lonDeg).toBeCloseTo(100 / m.x, 10);
    expect(ne.lat - NASHVILLE.latDeg).toBeCloseTo(50 / m.y, 10);
  });

  it('maps a point N metres north within ~0.5 m of the ground frame', () => {
    const originX = (NASHVILLE.lonDeg * Math.PI) / 180 * WGS84_A;
    const originY = WGS84_A * Math.log(Math.tan(Math.PI / 4 + (NASHVILLE.latDeg * Math.PI) / 360));
    const frame = createGroundFrame(originX, originY);
    const origin = { latDeg: frame.latDeg, lonDeg: frame.lonDeg };
    const N = 250;
    const ll = localToLonLat(origin, 0, N);
    const merc = lonLatToMercator(ll.lon, ll.lat);
    const [lx, ly] = frame.toMeters([merc.x, merc.y]);
    expect(Math.hypot(lx - 0, ly - N)).toBeLessThan(0.5);
  });

  it('covers neighbour parcels with a pad, else a ring around the scheme', () => {
    const fromParcels = satelliteBounds(120, [
      { polygon: [[[-40, -20, 0], [10, -20, 0], [10, 30, 0], [-40, 30, 0]]], elevation: 0.05 },
      { polygon: [[[0, 0, 0], [8, 0, 0], [8, 8, 0], [0, 8, 0]]], elevation: 8 }, // building: ignored
    ]);
    expect(fromParcels.west).toBeLessThan(-40);
    expect(fromParcels.east).toBeGreaterThan(10);
    expect(fromParcels.south).toBeLessThan(-20);
    expect(fromParcels.north).toBeGreaterThan(30);

    const fallback = satelliteBounds(100, []);
    expect(fallback.east).toBeCloseTo(135, 5);
    expect(fallback.west).toBeCloseTo(-135, 5);
  });

  it('sizes the static image to the bbox Web Mercator aspect, not a square', () => {
    const wide = { west: -200, south: -50, east: 200, north: 50 };
    const tall = { west: -50, south: -200, east: 50, north: 200 };
    const w = satelliteImageSize(NASHVILLE, wide, 1024);
    const t = satelliteImageSize(NASHVILLE, tall, 1024);
    expect(w.width).toBeGreaterThan(w.height);
    expect(t.height).toBeGreaterThan(t.width);
    expect(w.width).toBeLessThanOrEqual(1280);
    expect(w.height).toBeLessThanOrEqual(1280);

    const url = satelliteStaticUrl(NASHVILLE, wide, 'tok_test', 1024);
    expect(url).toContain(`/${w.width}x${w.height}?`);
    expect(url).not.toMatch(/\/1024x1024\?/);
    expect(url).toContain('styles/v1/mapbox/satellite-v9/static/');
    expect(url).toContain('access_token=tok_test');
    expect(satelliteStaticUrl({ latDeg: 0, lonDeg: 0 }, wide, 'tok')).toBeNull();
    expect(satelliteStaticUrl(NASHVILLE, wide, '')).toBeNull();

    const esri = esriImageryUrl(NASHVILLE, wide, 1024);
    expect(esri).toContain('World_Imagery/MapServer/export');
    expect(esri).toContain(`size=${w.width}%2C${w.height}`);
  });
});
