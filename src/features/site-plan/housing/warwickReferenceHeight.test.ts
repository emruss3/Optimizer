import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

function parse(revision: number) {
  const bytes = readFileSync(`public/home-designs/middle-tennessee/placement/gh01-v${revision}.glb`);
  const size = bytes.readUInt32LE(12);
  return { bytes, start: size + 28, mesh: JSON.parse(bytes.toString('utf8', 20, size + 20)) };
}

function peaks(revision: number) {
  const { bytes, start, mesh } = parse(revision);
  const geo = mesh.nodes.find((n: { name: string }) => n.name === 'Dominant main street gable left roof');
  let right = 0;
  let left = 0;
  for (const primitive of mesh.meshes[geo.mesh].primitives) {
    const accessor = mesh.accessors[primitive.attributes.POSITION];
    const view = mesh.bufferViews[accessor.bufferView];
    const offset = start + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    for (let i = 0; i < accessor.count; i++) {
      const at = offset + i * (view.byteStride ?? 12);
      const x = bytes.readFloatLE(at) / .3048;
      const height = bytes.readFloatLE(at + 4) / .3048;
      if (x >= 54) right = Math.max(right, height);
      if (x <= 29) left = Math.max(left, height);
    }
  }
  return { right, left };
}

it('raises the right Tudor roof but keeps the existing maximum height and exact V5 lot anchors', () => {
  const old = peaks(5);
  const current = peaks(6);
  expect(current.right - old.right).toBeCloseTo(4.55, 2);
  expect(current.left).toBeCloseTo(old.left, 4);
  expect(current.right).toBeLessThan(current.left);
  const id = 'tn-middle-gh01-v1';
  const previous = findAuthoredHome(id, '5')!;
  const active = findAuthoredHome(id,'6')!;
  expect(active.modelRevision).toBe('6');
  expect(active.volumes).toEqual(previous.volumes);
  for (const key of ['entry', 'garage', 'court', 'screen', 'heightFt'] as const)
    expect(active.exteriorAsset?.[key]).toEqual(previous.exteriorAsset?.[key]);
});
