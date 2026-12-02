import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createGroundFrame } from '../scene/frame';
import {
  esriImageryRequest,
  imageryAspectRatio,
  loadSatelliteGround,
  localToLonLat,
  lonLatToMercator,
  mapboxImageryRequest,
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

  it('sizes Mapbox and Esri images so bbox aspect in image SR matches pixels within 1%', () => {
    const wide = { west: -200, south: -50, east: 200, north: 50 };
    const tall = { west: -50, south: -200, east: 50, north: 200 };

    const mapWide = mapboxImageryRequest(NASHVILLE, wide, 'tok_test', 1024)!;
    const mapTall = mapboxImageryRequest(NASHVILLE, tall, 'tok_test', 1024)!;
    // Mapbox Static fits a lon/lat bbox in Mercator — pixel size is Mercator aspect.
    const mercWide = satelliteImageSize(NASHVILLE, wide, 1024);
    expect(Math.abs(mapWide.width / mapWide.height / mercWide.mercAspect - 1)).toBeLessThan(0.01);
    expect(mapWide.width).toBeGreaterThan(mapWide.height);
    // Mapbox 404s on a percent-encoded box (owner console, 12-02): brackets and commas go in the path as written.
    expect(mapWide.url).toMatch(/\/static\/\[-86\.\d+,36\.\d+,-86\.\d+,36\.\d+\]\/\d+x\d+\?/);
    expect(mapWide.url).not.toContain('%5B');

    const esriWide = esriImageryRequest(NASHVILLE, wide, 1024)!;
    const esriTall = esriImageryRequest(NASHVILLE, tall, 1024)!;
    expect(esriWide.sr).toBe(3857);
    expect(esriWide.url).toContain('bboxSR=3857');
    expect(esriWide.url).toContain('imageSR=3857');
    // Degree bbox must not appear — Mercator metres are ~1e6–1e7 at Nashville.
    expect(Math.abs(esriWide.bbox.xmin)).toBeGreaterThan(1_000_000);

    for (const req of [esriWide, esriTall, mapWide, mapTall]) {
      const { bbox, pixels } = imageryAspectRatio(req);
      // Esri: bbox is already 3857, so aspect must match pixels directly.
      // Mapbox: lon/lat bbox aspect ≠ Mercator; check Mercator-sized pixels instead.
      if (req.sr === 3857) {
        expect(Math.abs(bbox / pixels - 1)).toBeLessThan(0.01);
      } else {
        const sized = satelliteImageSize(NASHVILLE, req === mapWide ? wide : tall, 1024);
        expect(Math.abs(req.width / req.height / sized.mercAspect - 1)).toBeLessThan(0.01);
      }
    }

    expect(satelliteStaticUrl(NASHVILLE, wide, 'tok_test', 1024)).toContain(`/${mapWide.width}x${mapWide.height}?`);
    expect(satelliteStaticUrl({ latDeg: 0, lonDeg: 0 }, wide, 'tok')).toBeNull();
    expect(satelliteStaticUrl(NASHVILLE, wide, '')).toBeNull();
  });
});

describe('loadSatelliteGround Mapbox → Esri fallback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function stubTextureLoad() {
    const fakeTex = {
      colorSpace: '', anisotropy: 0, wrapS: 0, wrapT: 0, needsUpdate: false, dispose: vi.fn(),
    } as unknown as THREE.Texture;
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockResolvedValue(fakeTex);
    return fakeTex;
  }

  function stubObjectUrls() {
    // jsdom may omit blob URL helpers; install then spy so call sites stay on URL.*.
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: () => '' });
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: () => {} });
    }
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  }

  it('uses Esri when Mapbox Static returns an error', async () => {
    stubTextureLoad();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.mapbox.com')) {
        return { ok: false, status: 401, blob: async () => new Blob(['no']) } as Response;
      }
      return {
        ok: true,
        status: 200,
        blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    stubObjectUrls();

    const ground = await loadSatelliteGround({
      origin: NASHVILLE,
      extent: 100,
      token: 'bad-token',
      size: 512,
    });
    expect(ground.source).toBe('esri');
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('api.mapbox.com'))).toBe(true);
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('arcgisonline.com'))).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('falling back to Esri'),
      expect.any(String),
    );
    ground.dispose();
  });

  it('uses Esri directly when no Mapbox token is configured', async () => {
    stubTextureLoad();
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      status: 200,
      blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }),
    }) as Response);
    vi.stubGlobal('fetch', fetchMock);
    stubObjectUrls();

    const ground = await loadSatelliteGround({
      origin: NASHVILLE,
      extent: 80,
      token: '',
      size: 256,
    });
    expect(ground.source).toBe('esri');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('arcgisonline.com');
    ground.dispose();
  });
});
