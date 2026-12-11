/**
 * Catalog homes are merged by material and instanced (3D audit, 12-10; owner, 12-10: "make the 3d model faster,
 * cleaner"): 38 homes were 16,623 draws, each placement a copy of a model file of a thousand small meshes.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { instancePortfolioMesh, mergePortfolioMesh, orientPortfolioMesh, portfolioPlacementMatrix, type PlacedExterior } from './portfolioExteriorMesh';

/** A small model shaped like a model file: nested, turned, scaled and mirrored nodes; indexed and plain pieces; some without texture coordinates. */
function model() {
  const materials = [new THREE.MeshStandardMaterial({ name: 'siding' }), new THREE.MeshStandardMaterial({ name: 'roof' }), new THREE.MeshStandardMaterial({ name: 'glass', transparent: true })];
  const scene = new THREE.Group();
  scene.rotation.y = 0.2;
  let parent: THREE.Object3D = scene;
  for (let i = 0; i < 30; i++) {
    const node = new THREE.Group();
    node.position.set(i % 5 * 2.1 - 4, i % 3 * 1.4, -(i % 4) * 1.7);
    node.rotation.set(i * 0.31, i * 0.17, i * 0.07);
    node.scale.set(i % 7 === 3 ? -1 : 1, 1 + (i % 2) * 0.5, 1);
    (i % 6 === 0 ? scene : parent).add(node);
    parent = node;
    let geometry: THREE.BufferGeometry = i % 2 ? new THREE.BoxGeometry(1 + i * 0.05, 0.6, 2) : new THREE.CylinderGeometry(0.4, 0.7, 1.5, 7);
    if (i % 4 === 1) geometry = geometry.toNonIndexed();
    if (i % 5 === 2) geometry.deleteAttribute('uv');
    const mesh = new THREE.Mesh(geometry, materials[i % 3]);
    mesh.castShadow = i % 3 !== 2;
    mesh.receiveShadow = true;
    if (i % 3 === 2) mesh.userData.noOcclusion = true;
    mesh.position.y = 0.3;
    node.add(mesh);
  }
  return { scene, materials };
}

const triangles = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const placements: PlacedExterior[] = Array.from({ length: 12 }, (_, i) => ({
  id: `home-${i}`, slug: 'model', origin: [i * 14.5 - 60, (i % 3) * 31.2], axis: [i * 14.5 - 60 + Math.cos(i * 0.7), (i % 3) * 31.2 + Math.sin(i * 0.7)],
}));
const pad = (i: number) => 100 + i * 0.35;

describe('catalog homes as instances', () => {
  it('draws K placements of one model as at most one mesh a material', () => {
    const { scene, materials } = model();
    const homes = instancePortfolioMesh(mergePortfolioMesh(scene), placements.map((at, i) => portfolioPlacementMatrix(at, pad(i))));
    const meshes: THREE.InstancedMesh[] = [];
    homes.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.InstancedMesh); });
    expect(meshes.length).toBeLessThanOrEqual(materials.length);
    expect(new Set(meshes.map(m => m.material)).size).toBe(meshes.length);
    for (const m of meshes) {
      expect(m.isInstancedMesh).toBe(true);
      expect(m.count).toBe(placements.length);
      // glass casts no shadow and is left out of the contact shading, as on the copied model
      expect(m.castShadow).toBe(m.material !== materials[2]);
      expect(!!m.userData.noOcclusion).toBe(m.material === materials[2]);
      // the pieces without texture coordinates did not take them off the rest
      expect(m.geometry.getAttribute('uv')).toBeTruthy();
      expect(m.geometry.getAttribute('normal')).toBeTruthy();
    }
  });

  it('has the triangles and the place of every copied home, within 1 cm', () => {
    const { scene } = model();
    let perModel = 0;
    scene.traverse(o => { if ((o as THREE.Mesh).isMesh) perModel += triangles((o as THREE.Mesh).geometry); });
    const homes = instancePortfolioMesh(mergePortfolioMesh(scene), placements.map((at, i) => portfolioPlacementMatrix(at, pad(i))));
    homes.updateMatrixWorld(true);
    const meshes = homes.children as THREE.InstancedMesh[];
    expect(meshes.reduce((n, m) => n + triangles(m.geometry) * m.count, 0)).toBe(perModel * placements.length);

    const v = new THREE.Vector3(), at = new THREE.Matrix4();
    placements.forEach((placed, i) => {
      const copied = orientPortfolioMesh(placed, pad(i), scene.clone(true));
      copied.updateMatrixWorld(true);
      const want = new THREE.Box3().setFromObject(copied, true);
      const got = new THREE.Box3();
      for (const m of meshes) {
        m.getMatrixAt(i, at);
        at.premultiply(m.matrixWorld);
        const p = m.geometry.getAttribute('position');
        for (let k = 0; k < p.count; k++) got.expandByPoint(v.fromBufferAttribute(p, k).applyMatrix4(at));
      }
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(Math.abs(got.min[axis] - want.min[axis])).toBeLessThan(0.01);
        expect(Math.abs(got.max[axis] - want.max[axis])).toBeLessThan(0.01);
      }
    });
  });

  it('still draws a model whose pieces of one material will not join', () => {
    // one attribute stored two ways in the same file: texture coordinates as floats on one piece, as shorts on the other
    const scene = new THREE.Group(), material = new THREE.MeshStandardMaterial();
    const floats = new THREE.BoxGeometry(1, 1, 1), shorts = new THREE.BoxGeometry(2, 1, 1);
    shorts.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(shorts.getAttribute('uv').count * 2), 2, true));
    scene.add(new THREE.Mesh(floats, material), new THREE.Mesh(shorts, material));
    const refusal = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const pieces = mergePortfolioMesh(scene);
      expect(refusal).toHaveBeenCalled();
      // apart, but both there: a copied model drew this file, and so does the instanced one
      expect(pieces).toHaveLength(2);
      expect(pieces.every(piece => piece.material === material)).toBe(true);
      expect(pieces.reduce((n, piece) => n + triangles(piece.geometry), 0)).toBe(triangles(floats) + triangles(shorts));
      const homes = instancePortfolioMesh(pieces, placements.map((at, i) => portfolioPlacementMatrix(at, pad(i))));
      expect(homes.children.map(m => (m as THREE.InstancedMesh).count)).toEqual([placements.length, placements.length]);
    } finally {
      refusal.mockRestore();
    }
  });

  it('keeps a mirrored piece facing out', () => {
    const scene = new THREE.Group();
    const flipped = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    flipped.scale.x = -1;
    flipped.position.x = 5;
    scene.add(flipped);
    const [piece] = mergePortfolioMesh(scene);
    const g = piece!.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), face = new THREE.Vector3(), normal = new THREE.Vector3();
    for (let i = 0; i < g.index!.count; i += 3) {
      a.fromBufferAttribute(p, g.index!.getX(i)); b.fromBufferAttribute(p, g.index!.getX(i + 1)); c.fromBufferAttribute(p, g.index!.getX(i + 2));
      face.crossVectors(b.sub(a), c.sub(a)).normalize();
      expect(face.dot(normal.fromBufferAttribute(n, g.index!.getX(i)))).toBeGreaterThan(0.99);
    }
  });
});
