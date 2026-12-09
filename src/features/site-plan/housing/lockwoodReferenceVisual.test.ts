import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

it('uses the new Lockwood facade in the placed mesh without changing the lot or garage requirements', () => {
  const id = 'tn-middle-br01-v1';
  const current = findAuthoredHome(id)!;
  const archived = findAuthoredHome(id, '5')!;
  expect(current.modelRevision).toBe('6');
  expect(archived.modelRevision).toBe('5');
  expect(current.volumes).toEqual(archived.volumes);
  for (const key of ['screen', 'entry', 'garage', 'court'] as const) {
    expect(current.exteriorAsset?.[key]).toEqual(archived.exteriorAsset?.[key]);
  }
  const b = readFileSync('public/home-designs/middle-tennessee/placement/br01-v6.glb');
  const glb = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
  for (const name of ['Lockwood above-entry railing course 0', 'Scheduled window pane attic 1-1', 'Continuous open roof gutters', 'Lockwood entry full soffit', 'Center returned soffit 2']) {
    expect(glb.nodes).toContainEqual(expect.objectContaining({ name, mesh: expect.any(Number) }));
  }
  const count = (prefix: string) => glb.nodes.filter((n: { name?: string }) => n.name?.startsWith(prefix)).length;
  expect(count('Scheduled window pane ')).toBe(156);
  expect(count('Scheduled door pane ')).toBe(12);
  expect(glb.materials).toContainEqual(expect.objectContaining({
    name: expect.stringContaining('Lockwood warm-white painted masonry'),
    pbrMetallicRoughness: expect.objectContaining({ baseColorTexture: { index: expect.any(Number) } }),
  }));
});
