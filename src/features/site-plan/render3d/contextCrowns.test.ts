import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { buildMassingData } from '../ui/massingData';
import { buildSiteModel } from './siteScene';

afterEach(() => vi.restoreAllMocks());

it('2400 W Heiman keeps every surrounding tree with a quarter of the fallback triangles in the viewer', () => {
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
