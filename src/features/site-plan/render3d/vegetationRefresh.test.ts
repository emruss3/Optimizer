import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { buildMassingData } from '../ui/massingData';
import { loadTreeKit, buildSiteModel } from './siteScene';
import { Surfaces } from './textures';

vi.mock('@dgreenheck/ez-tree', () => ({
  Tree: class {
    options = { seed: 0, branch: { levels: 2, sections: [4, 3, 2, 1], segments: [4, 3, 2, 1] },
      leaves: { count: 4, size: 1, sizeVariance: 0.5 } };
    branchesMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2, 0.3), new THREE.MeshPhongMaterial());
    leavesMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshPhongMaterial());
    loadPreset() {}
    generate() {}
  },
}));

it('refines vegetation without replacing the site, picking or external surroundings, and waits to apply', async () => {
  const materials = [vi.spyOn(Surfaces.prototype, 'get'), vi.spyOn(Surfaces.prototype, 'foliage')];
  for (const spy of materials) spy.mockImplementation(() => new THREE.MeshStandardMaterial());
  const data = { ...buildMassingData([]), extent: 60, trees: [{ position: [4, 5], radiusM: 3 }] };
  const model = buildSiteModel(data as ReturnType<typeof buildMassingData>, { photoSurroundings: true });
  try {
    const tiles = new THREE.Group();
    const stage = new THREE.Scene();
    stage.add(tiles, model.root);
    const old = model.root.getObjectByName('vegetation');
    const other = model.root.children.filter(child => child !== old);
    const { pick } = model;
    expect(await loadTreeKit()).toBe(true);
    let resume!: (ready: boolean) => void;
    const gate = new Promise<boolean>(resolve => { resume = resolve; });
    const pending = model.refreshVegetation(() => gate);
    expect(model.root.getObjectByName('vegetation')).toBe(old);
    resume(true);
    expect(await pending).toBe(true);
    expect(model.root.getObjectByName('vegetation')).not.toBe(old);
    expect(model.root.children.filter(child => child.name !== 'vegetation')).toEqual(other);
    expect(model.pick).toBe(pick);
    expect(stage.children).toEqual([tiles, model.root]);
    expect(await model.refreshVegetation()).toBe(false);
  } finally {
    model.dispose();
    for (const spy of materials) spy.mockRestore();
  }
});
