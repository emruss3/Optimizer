import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { buildMassingData } from '../ui/massingData';
import { buildSiteModel, type SiteModel } from './siteScene';

afterEach(() => vi.restoreAllMocks());

function checkStems(mesh: THREE.InstancedMesh, groundAt: SiteModel['groundAt']) {
  const far = mesh.name === 'far-trees';
  const position = mesh.geometry.getAttribute('position'), tint = mesh.geometry.getAttribute('color');
  const points = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
  const start = points.length - (far ? 4 : 6) * 3;
  const foliage: THREE.Triangle[] = [];
  for (let i = 0; i < points.length; i += 3) {
    const tri = new THREE.Triangle(points[i], points[i + 1], points[i + 2]);
    expect(tri.getArea()).toBeGreaterThan(0);
    if (i < start) foliage.push(tri);
    else expect(tint.getX(i)).toBeGreaterThan(tint.getY(i));
  }

  // Each tip must be inside the solid crown, including the three corners
  // of the nearby tree's taper. A detached trunk below the leaves fails.
  const foot = Math.min(...points.map(p => p.z));
  const stem = points.slice(start);
  const tips = stem.filter(p => p.z > foot + 0.01);
  expect(tips.length).toBeGreaterThan(0);
  for (const tip of tips) {
    for (const sign of [-1, 1]) {
      const ray = new THREE.Ray(tip, new THREE.Vector3(0, 0, sign));
      expect(foliage.some(t => ray.intersectTriangle(t.a, t.b, t.c, false, new THREE.Vector3()))).toBe(true);
    }
  }

  // Compare the first, middle and last treetops to their heights above the
  // planting datum before stems (2a401c23). Check every base, including slopes.
  const heights = far ? [6.30423, 5.72504, 5.58824] : [6.17253, 9.33977, 13.10543];
  const sample = [0, Math.floor(mesh.count / 2), mesh.count - 1];
  const crownTop = Math.max(...points.map(p => p.z));
  const m = new THREE.Matrix4(), base = new THREE.Vector3();
  const corners = stem.filter(p => p.z < foot + 0.01);
  let maxGap = -Infinity, maxLean = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    const e = m.elements;
    maxLean = Math.max(maxLean, Math.abs(e[8]), Math.abs(e[9]));
    for (const corner of corners) {
      base.copy(corner).applyMatrix4(m);
      maxGap = Math.max(maxGap, base.z - groundAt(base.x, base.y));
    }
    const index = sample.indexOf(i);
    if (index >= 0) expect(e[14] + crownTop * e[10] - groundAt(e[12], e[13])).toBeCloseTo(heights[index]!, 4);
  }
  expect(maxLean).toBe(0);
  expect(maxGap).toBeLessThan(0);
}

it('2400 W Heiman seats the surrounding trees without changing treetops or the reduced triangle budget', () => {
  // jsdom cannot paint the placeholder textures. Only geometry is measured.
  const image = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  const ctx = new Proxy({}, {
    get: (_, key) => key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => image(w, h)
      : key === 'createImageData' ? image : key === 'measureText' ? () => ({ width: 1 })
      : key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern' ? () => ({ addColorStop() {} })
      : () => {},
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as unknown as HTMLCanvasElement['getContext']);
  const capture = JSON.parse(readFileSync('docs/audit/2026-12-10/grade-harness/plans/sf550510.json', 'utf8'));
  const data = buildMassingData(capture.elements, capture.opts);
  data.portfolioExteriors = []; // keep the test offline
  const count = (interactive: boolean) => {
    const model = buildSiteModel(data, { interactive, omitParkedCars: true });
    try {
      const grove = (name: string) => {
        const mesh = model.root.getObjectByName(name);
        if (!(mesh instanceof THREE.InstancedMesh)) throw new Error('Missing ' + name);
        if (interactive) checkStems(mesh, model.groundAt);
        const { geometry } = mesh;
        const n = geometry.getAttribute('normal');
        // A smooth crown has distinct radial normals at the corners of one triangle.
        expect(new THREE.Vector3().fromBufferAttribute(n, 0).dot(new THREE.Vector3().fromBufferAttribute(n, 1))).toBeLessThan(0.99);
        const faces = (geometry.index ?? geometry.getAttribute('position')).count / 3;
        return { trees: mesh.count, triangles: mesh.count * faces };
      };
      return { far: grove('far-trees'), nearby: grove('surrounding-trees') };
    } finally {
      model.dispose();
    }
  };

  expect(count(false)).toEqual({ far: { trees: 5433, triangles: 434640 }, nearby: { trees: 1054, triangles: 337280 } });
  expect(count(true)).toEqual({ far: { trees: 5433, triangles: 108660 }, nearby: { trees: 1054, triangles: 84320 } });
}, 120_000);
