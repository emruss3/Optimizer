import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { portfolioExteriorUrl, PORTFOLIO_PLACEMENT_DESIGNS } from '../housing/portfolioPlacement';
import { isVerifiedWarwick, WARWICK_SOURCE } from '../housing/warwickVerifiedSource';
import { loadPortfolioMesh, orientPortfolioMesh } from './portfolioExteriorMesh';

describe('authored Middle Tennessee exterior meshes', () => {
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('ships the matched, self-contained mesh for $name', ({ exteriorAsset, modelRevision }) => {
    const source = exteriorAsset!;
    const file = readFileSync('public' + portfolioExteriorUrl(source.slug,modelRevision));
    expect(createHash('sha256').update(file).digest('hex')).toBe(source.sha256);
    expect(file.toString('ascii', 0, 4)).toBe('glTF');
    expect(file.readUInt32LE(8)).toBe(file.length);
    const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
    expect(json.meshes.length).toBeGreaterThan(10);
    expect(json.buffers[0].uri).toBeUndefined();
    expect(json.images.every((im: { bufferView: number }) => Number.isInteger(im.bufferView))).toBe(true);
    // Read local metre bounds from glTF's mesh accessors, respecting node transforms.
    const bounds = new THREE.Box3();
    const modelAxis = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    const registered=isVerifiedWarwick(source.slug,modelRevision);
    if (registered) {
      const [front,left] = WARWICK_SOURCE.datumFt;
      modelAxis.multiply(new THREE.Matrix4().makeRotationY(-Math.PI/2).setPosition(-left*.3048,0,-front*.3048));
    }
    const vertex = (v: number[]) => new THREE.Vector3().fromArray(v);
    const visit = (index: number, parent: THREE.Matrix4) => {
      const n = json.nodes[index];
      if (registered && WARWICK_SOURCE.omittedSiteNodes.includes(n.name)) return;
      const local = n.matrix ? new THREE.Matrix4().fromArray(n.matrix) :
        new THREE.Matrix4().compose(vertex(n.translation ?? [0, 0, 0]),
          new THREE.Quaternion().fromArray(n.rotation ?? [0, 0, 0, 1]), vertex(n.scale ?? [1, 1, 1]));
      const transform = parent.clone().multiply(local);
      if (n.mesh != null) for (const primitive of json.meshes[n.mesh].primitives) {
        const a = json.accessors[primitive.attributes.POSITION];
        bounds.union(new THREE.Box3(vertex(a.min), vertex(a.max)).applyMatrix4(transform));
      }
      for (const child of n.children ?? []) visit(child, transform);
    };
    for (const node of json.scenes[json.scene ?? 0].nodes) visit(node, modelAxis);
    const [x, y, w, d] = source.screen;
    expect(bounds.min.x / .3048).toBeGreaterThanOrEqual(x - .001);
    expect(bounds.min.y / .3048).toBeGreaterThanOrEqual(y - .001);
    expect(bounds.max.x / .3048).toBeLessThanOrEqual(x + w + .001);
    expect(bounds.max.y / .3048).toBeLessThanOrEqual(y + d + .001);
    expect(bounds.max.z / .3048).toBeLessThanOrEqual(source.heightFt + .001);

  });

  it('converts glTF Y-up and -Z depth to the rotated lot frame at pad height, without rescaling', () => {
    const marker = new THREE.Object3D();
    marker.position.set(3, 2, -5);
    const group = orientPortfolioMesh({ id: 'home', slug: 'ga02', origin: [8, 9], axis: [8, 12] }, 1, marker);
    group.updateMatrixWorld(true);
    const world = marker.getWorldPosition(new THREE.Vector3());
    expect(world.x).toBeCloseTo(3);
    expect(world.y).toBeCloseTo(12);
    expect(world.z).toBeCloseTo(3);
  });
});

it('retries the exact pinned exterior without silently substituting another revision', async () => {
  const bytes = new ArrayBuffer(12);
  new DataView(bytes).setUint32(0, 0x46546c67, true);
  const scene = new THREE.Group();
  const load = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockRejectedValue(new Error('stale asset'));
  const parse = vi.spyOn(GLTFLoader.prototype, 'parseAsync')
    .mockImplementation(async () => ({ scene }) as Awaited<ReturnType<GLTFLoader['parseAsync']>>);
  const fetchAsset = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(bytes));
  try {
    await expect(loadPortfolioMesh('mj02', '4')).resolves.toBe(scene);
    expect(load).toHaveBeenCalledTimes(1);
    const request = load.mock.calls[0]![0];
    expect(request).toMatch(/placement\/mj02-v4\.glb$/);
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    expect(fetchAsset).toHaveBeenCalledWith(request, { cache: 'reload' });
    expect(parse).toHaveBeenCalledTimes(1);
    fetchAsset.mockImplementation(async () => new Response('<html></html>'));
    await expect(loadPortfolioMesh('mj02', '4')).rejects.toThrow('did not return a GLB');
    expect(parse).toHaveBeenCalledTimes(1);
  } finally {
    load.mockRestore();
    parse.mockRestore();
    fetchAsset.mockRestore();
  }
});


it('checks all four elevation assets against their mesh revision and image hashes', () => {
  const dir = 'public/home-designs/middle-tennessee/placement';
  const manifest = JSON.parse(readFileSync(dir + '/elevations/manifest.json','utf8'));
  for (const home of PORTFOLIO_PLACEMENT_DESIGNS) {
    const { slug, sha256 } = home.exteriorAsset!;
    const rev = home.modelRevision ?? '1';
    const receipt = manifest[rev === '1' ? slug : slug + '-v' + rev];
    expect(receipt?.meshSha256).toBe(sha256);
    for (const face of ['front','right','back','left']) {
      const file=readFileSync(dir + `/elevations/${slug}-v${rev}-${face}.webp`);
      expect(file.toString('ascii',8,12)).toBe('WEBP');
      expect(createHash('sha256').update(file).digest('hex')).toBe(receipt.elevations[face]);
    }
  }
});

it('ships Dogwood relief and glazing in the planner mesh, not only in the studio render', () => {
  const file = readFileSync('public/home-designs/middle-tennessee/placement/mj01-v6.glb');
  const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const named = (name: string) => json.materials.find((m: { name: string }) => m.name.startsWith(name));
  for (const name of ['Warm sand wire-cut brick','Cream coursed limestone','Weathered charcoal architectural shingles']) {
    expect(named(name)?.normalTexture?.index).toEqual(expect.any(Number));
  }
  expect(named('Clear reflective glazing')?.pbrMetallicRoughness?.baseColorTexture?.index).toEqual(expect.any(Number));
  expect(named('Warm flax vertical gable board')).toBeTruthy();
});

it('ships Dogwood gutters and grade leaders as a batched exterior mesh', () => {
  const file = readFileSync('public/home-designs/middle-tennessee/placement/mj01-v6.glb');
  const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const node = json.nodes.find((n: { name: string }) => n.name.includes('continuous gutter troughs and leaders'));
  expect(node).toBeDefined();
  const geometry = json.meshes[node.mesh].primitives[0];
  const material = json.materials[geometry.material].name;
  expect(material).toContain('satin charcoal coated aluminum');
  const accessor = json.accessors[geometry.attributes.POSITION];
  expect(accessor.count).toBeGreaterThan(100);
  expect(accessor.max[1] - accessor.min[1]).toBeGreaterThan(6); // covers the eaves down to the ground kick-out
});
