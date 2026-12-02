import { describe, expect, it } from 'vitest';
import { localToLonLat, metresPerDegree, satelliteBounds, satelliteStaticUrl } from './satelliteGround';

const NASHVILLE = { latDeg: 36.1627, lonDeg: -86.7816 };

describe('satellite ground geo', () => {
  it('converts local metres near Nashville without flipping axes', () => {
    const m = metresPerDegree(NASHVILLE.latDeg);
    expect(m.x).toBeGreaterThan(80_000);
    expect(m.y).toBeGreaterThan(80_000);
    const ne = localToLonLat(NASHVILLE, 100, 50);
    expect(ne.lon).toBeGreaterThan(NASHVILLE.lonDeg);
    expect(ne.lat).toBeGreaterThan(NASHVILLE.latDeg);
    expect(ne.lon - NASHVILLE.lonDeg).toBeCloseTo(100 / m.x, 10);
    expect(ne.lat - NASHVILLE.latDeg).toBeCloseTo(50 / m.y, 10);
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

  it('builds a Mapbox satellite static URL for a real origin', () => {
    const bounds = { west: -80, south: -60, east: 80, north: 60 };
    const url = satelliteStaticUrl(NASHVILLE, bounds, 'tok_test', 512);
    expect(url).toContain('styles/v1/mapbox/satellite-v9/static/');
    expect(url).toContain('512x512');
    expect(url).toContain('access_token=tok_test');
    expect(satelliteStaticUrl({ latDeg: 0, lonDeg: 0 }, bounds, 'tok')).toBeNull();
    expect(satelliteStaticUrl(NASHVILLE, bounds, '')).toBeNull();
  });
});
