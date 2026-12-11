import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { portfolioExteriorUrl } from '../housing/portfolioPlacement';
import { isVerifiedWarwick, WARWICK_SOURCE } from '../housing/warwickVerifiedSource';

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

/** Where one placement stands, as one matrix: the same position, turn and axis change orientPortfolioMesh builds. */
export function portfolioPlacementMatrix(placed: PlacedExterior, pad: number): THREE.Matrix4 {
  const turn = Math.atan2(placed.axis[1] - placed.origin[1], placed.axis[0] - placed.origin[0]);
  return new THREE.Matrix4().makeRotationZ(turn).setPosition(placed.origin[0], placed.origin[1], pad)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
}

/** One material's worth of a model, in the model's own frame. */
export interface ExteriorPiece {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  castShadow: boolean;
  receiveShadow: boolean;
  noOcclusion: boolean;
}

/**
 * A model file is a thousand small meshes that share a couple of dozen materials. Placed as a copy per home, 38 homes
 * were 16,623 draws and 15,950 shadow casters on a site that is itself under 100 meshes (3D audit, 12-10; owner, 12-10:
 * "make the 3d model faster, cleaner"). Here each node's transform is baked into its geometry and the meshes of one
 * material become one piece, so a model is one draw a material however many homes use it (instancePortfolioMesh).
 *
 * Some pieces of one material carry texture coordinates and some do not. The ones without get zeros, which is what the
 * graphics card reads for a missing attribute anyway; dropping the attribute instead would take the texture off the rest.
 */
export function mergePortfolioMesh(source: THREE.Object3D): ExteriorPiece[] {
  source.updateMatrixWorld(true);
  const seen = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const groups = new Map<unknown, { like: THREE.Mesh; parts: THREE.BufferGeometry[] }>();
  source.traverse(o => {
    if (!(o instanceof THREE.Mesh) || !o.geometry?.getAttribute('position') || !seen(o)) return;
    const g: THREE.BufferGeometry = o.geometry.clone();
    g.morphAttributes = {};
    g.applyMatrix4(o.matrixWorld);
    // a mirrored node turns its faces inside out; put the winding back
    if (o.matrixWorld.determinant() < 0) {
      if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
      const ix = g.index!;
      for (let i = 0; i + 2 < ix.count; i += 3) { const b = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, b); }
    }
    // a mesh with several materials keeps its own groups, so it stays a piece of its own
    const key = Array.isArray(o.material) ? o : o.material;
    if (!Array.isArray(o.material)) g.clearGroups();
    const group = groups.get(key);
    if (group) group.parts.push(g);
    else groups.set(key, { like: o, parts: [g] });
  });
  const pieces: ExteriorPiece[] = [];
  const pieceOf = (like: THREE.Mesh, geometry: THREE.BufferGeometry): ExteriorPiece =>
    ({ geometry, material: like.material, castShadow: like.castShadow, receiveShadow: like.receiveShadow, noOcclusion: !!like.userData.noOcclusion });
  for (const { like, parts } of groups.values()) {
    let geometry = parts[0]!;
    if (parts.length > 1) {
      const sizes = new Map<string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
      for (const g of parts) for (const [name, a] of Object.entries(g.attributes)) if (!sizes.has(name)) sizes.set(name, a);
      const mixedIndex = parts.some(g => g.index) && !parts.every(g => g.index);
      const ready = parts.map(g => {
        const h = mixedIndex && g.index ? g.toNonIndexed() : g;
        const count = h.getAttribute('position').count;
        for (const [name, a] of sizes) if (!h.getAttribute(name)) {
          const Kind = a.array.constructor as new (n: number) => THREE.TypedArray;
          h.setAttribute(name, new THREE.BufferAttribute(new Kind(count * a.itemSize), a.itemSize, a.normalized));
        }
        return h;
      });
      const merged = mergeGeometries(ready, false);
      // Pieces that will not join (one attribute stored two ways in the same file) stay apart: more draws for that
      // material, but the home is drawn. A copied model drew every file that loaded, and so must this.
      if (!merged) { for (const g of ready) pieces.push(pieceOf(like, g)); continue; }
      geometry = merged;
    }
    pieces.push(pieceOf(like, geometry));
  }
  return pieces;
}

/** Every home of one model: one instanced mesh a material, one instance a placement. */
export function instancePortfolioMesh(pieces: ExteriorPiece[], placements: THREE.Matrix4[]): THREE.Group {
  const group = new THREE.Group();
  for (const piece of pieces) {
    const mesh = new THREE.InstancedMesh(piece.geometry, piece.material, placements.length);
    placements.forEach((at, i) => mesh.setMatrixAt(i, at));
    mesh.instanceMatrix.needsUpdate = true;
    // the mesh is kept or culled as a whole, by a sphere that holds every placement
    mesh.computeBoundingSphere();
    mesh.castShadow = piece.castShadow;
    mesh.receiveShadow = piece.receiveShadow;
    if (piece.noOcclusion) mesh.userData.noOcclusion = true;
    group.add(mesh);
  }
  return group;
}

/** Keep the verified GLB intact. The planner owns site pavement and the grade. */
export function registerPortfolioSourceFrame(slug: string, revision: string, scene: THREE.Group) {
  if (!isVerifiedWarwick(slug, revision)) return scene;
  for (const name of WARWICK_SOURCE.omittedSiteNodes) {
    const node = scene.getObjectByName(name);
    if (!node) throw new Error(`Verified Warwick model is missing the site reference node ${name}.`);
    node.removeFromParent();
  }
  const frame = new THREE.Group();
  const [front, left] = WARWICK_SOURCE.datumFt;
  frame.rotation.y = -Math.PI / 2;
  frame.position.set(-left * .3048, 0, -front * .3048);
  frame.add(scene);
  return frame;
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
  return registerPortfolioSourceFrame(slug, revision, scene);
}

export function disposePortfolioMeshes(models: THREE.Object3D[]) {
  const geometry = new Set<THREE.BufferGeometry>();
  const material = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  for (const model of models) model.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.InstancedMesh) o.dispose();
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
