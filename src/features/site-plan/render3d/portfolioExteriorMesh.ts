import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { portfolioExteriorUrl } from '../housing/portfolioPlacement';

export interface PlacedExterior {
  id: string;
  slug: string;
  revision?: string;
  origin: [number, number];
  axis: [number, number];
}

export function orientPortfolioMesh(placed: PlacedExterior, pad: number, mesh: THREE.Object3D) {
  const group = new THREE.Group();
  group.position.set(...placed.origin, pad);
  group.rotation.z = Math.atan2(placed.axis[1] - placed.origin[1], placed.axis[0] - placed.origin[0]);
  // Blender's +Y (house depth) was exported to glTF as -Z. The site model uses Z up.
  const frame = new THREE.Group();
  frame.rotation.x = Math.PI / 2;
  frame.add(mesh);
  group.add(frame);
  return group;
}

export async function loadPortfolioMesh(slug: string, revision = '1') {
  const url = portfolioExteriorUrl(slug, revision);
  const loader = new GLTFLoader();
  const { scene } = await loader.loadAsync(url).catch(async () => {
    // Retry the exact pinned asset once with revalidation, not a different
    // revision or design. A stale CDN/browser response can fail to parse.
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) throw new Error(`Catalog model ${slug} v${revision} returned HTTP ${response.status}.`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength < 12 || new DataView(bytes).getUint32(0, true) !== 0x46546c67) {
      throw new Error(`Catalog model ${slug} v${revision} did not return a GLB.`);
    }
    return loader.parseAsync(bytes, url.slice(0, url.lastIndexOf('/') + 1));
  });
  scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const materials = Array.isArray(o.material) ? o.material : [o.material];
    const clear = materials.every(m => m.transparent || ('transmission' in m && Number(m.transmission) > 0));
    o.castShadow = !clear;
    o.receiveShadow = true;
    if (clear) o.userData.noOcclusion = true;
  });
  return scene;
}

export function disposePortfolioMeshes(models: THREE.Object3D[]) {
  const geometry = new Set<THREE.BufferGeometry>();
  const material = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  for (const model of models) model.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    geometry.add(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) material.add(m);
  });
  for (const m of material) {
    for (const value of Object.values(m)) if (value instanceof THREE.Texture) textures.add(value);
    m.dispose();
  }
  for (const g of geometry) g.dispose();
  for (const t of textures) t.dispose();
}
