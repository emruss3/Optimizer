import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { calibrationMedian, clipRing, enuFromEcef, patchTileCutout, pointInClipRing } from './googleTiles';
import { buildSiteModel } from './siteScene';
import { buildMassingData } from '../ui/massingData';

describe('Google 3D surroundings', () => {
  it('puts the WGS84 origin at zero with north and up on the correct model axes', () => {
    const lat = 36.164, lon = -86.78, h = 147;
    const phi = lat * Math.PI / 180, lambda = lon * Math.PI / 180;
    const a = 6378137, b = 6356752.314245179;
    const n = a * a / Math.hypot(a * Math.cos(phi), b * Math.sin(phi));
    const up = new THREE.Vector3(Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi));
    const origin = new THREE.Vector3(n * up.x, n * up.y, b * b / (a * a) * n * up.z).addScaledVector(up, h);
    const north = new THREE.Vector3(-Math.sin(phi) * Math.cos(lambda), -Math.sin(phi) * Math.sin(lambda), Math.cos(phi));
    const m = enuFromEcef(lat, lon, h);
    expect(origin.clone().applyMatrix4(m).length()).toBeLessThan(1e-6);
    expect(origin.clone().addScaledVector(north, 100).applyMatrix4(m).distanceTo(new THREE.Vector3(0, 100, 0))).toBeLessThan(1e-6);
    expect(origin.clone().addScaledVector(up, 10).applyMatrix4(m).z).toBeCloseTo(10, 6);
  });

  it('clips a concave parcel without clipping the notch or discarding outside context', () => {
    const ring = clipRing([[0, 0], [8, 0], [8, 4], [4, 4], [4, 9], [0, 9], [0, 0]]);
    expect(ring).toHaveLength(6);
    expect(pointInClipRing(3, 8, ring)).toBe(true);
    expect(pointInClipRing(6, 1, ring)).toBe(true);
    expect(pointInClipRing(6, 8, ring)).toBe(false);
    expect(pointInClipRing(-0.1, 4, ring)).toBe(false);
    expect(clipRing([[0, 0], [2, 2], [4, 4]])).toEqual([]);
    const mat = new THREE.MeshBasicMaterial();
    const shader = { vertexShader: '#include <project_vertex>', fragmentShader: '#include <clipping_planes_fragment>', uniforms: {} };
    mat.onBeforeCompile = () => {};
    patchTileCutout(mat, ring);
    mat.onBeforeCompile(shader as Parameters<THREE.Material['onBeforeCompile']>[0], {} as THREE.WebGLRenderer);
    expect(shader.uniforms).toHaveProperty('ppParcel.value');
    expect(shader.vertexShader).toContain('vec2(ppWorld.x, -ppWorld.z)');
    expect(shader.fragmentShader).toContain('if (ppInside(ppSite)) discard');
    mat.dispose();
  });

  it('requires multiple perimeter hits and ignores isolated roofs and trees', () => {
    expect(calibrationMedian([2, 2.3, 2.1, 2.2, 1.9, -15, -31, NaN])).toBeCloseTo(2);
    expect(calibrationMedian([0, NaN, Infinity, 3])).toBeNull();
    expect(calibrationMedian([1, 2, 3, 4, 5, 6])).toBe(3.5);
  });

  it('keeps the scheme while omitting synthetic far ground and neighbours', () => {
    const rect = (x: number, y: number) => [[[x, y], [x + 12, y], [x + 12, y + 12], [x, y + 12], [x, y]]];
    const data = {
      ...buildMassingData([]),
      lawn: [{ polygon: rect(0, 0), elevation: 0 }],
      contextPolygons: [{ polygon: rect(20, 0), elevation: 7 }, { polygon: rect(38, 0), elevation: 0 }],
    } as ReturnType<typeof buildMassingData>;
    const ordinary = buildSiteModel(data, { keepParts: true, review: true });
    const google = buildSiteModel(data, { keepParts: true, review: true, photoSurroundings: true });
    try {
      const owners = google.parts.map(p => p.owner);
      expect(ordinary.parts.map(p => p.owner)).toEqual(expect.arrayContaining(['ground', 'context-building:0', 'context-parcels']));
      expect(owners).not.toContain('ground');
      expect(owners).not.toContain('context-building:0');
      expect(owners).not.toContain('context-parcels');
      expect(owners).not.toContain('streets');
      expect(owners).toContain('site');
    } finally {
      ordinary.dispose();
      google.dispose();
    }
  });
});
