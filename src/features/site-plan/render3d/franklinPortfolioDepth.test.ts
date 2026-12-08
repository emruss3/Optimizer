import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findHome } from '../housing/originalDesigns';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

const dir = 'public/home-designs/middle-tennessee/placement';
type Asset = {
  nodes: { name: string; mesh?: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { max: [number, number, number] }[];
};
function asset(slug: string, r: number): Asset {
  const b = readFileSync(`${dir}/${slug}-v${r}.glb`);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as Asset;
}
function frontEdge(model: Asset, name: string): number {
  const node = model.nodes.find(n => n.name === name)!;
  return Math.max(...model.meshes[node.mesh!]!.primitives.map(p =>
    model.accessors[p.attributes.POSITION]!.max[2]));
}

it.each([
  { slug: 'fr01', node: 'Deep left hip wing front', feet: .87, millwork: 'Conar cream-painted architectural trim' },
  { slug: 'fr02', node: 'Traditional two-story square front', feet: 1.36, millwork: 'Hardeman painted square millwork' },
])('physically projects the $slug facade and preserves the original arrival', ({ slug, node, feet, millwork }) => {
  const old = asset(slug, 2);
  const version = slug === 'fr01' ? 5 : 4;
  const next = asset(slug, version);
  expect((frontEdge(next, node) - frontEdge(old, node)) / .3048).toBeCloseTo(feet, 2);
  expect(next.nodes.some(n => n.name.endsWith(millwork))).toBe(true);
  // the release this check was written for, kept as an archived identity once a later release became current
  // (0d08073 moved Conar to v7 and Hardeman to v5); its facade and arrival are what is checked here
  const home = findAuthoredHome(findHome(`tn-middle-${slug}-v1`)!.id, String(version))!;
  const archive = findAuthoredHome(home.id, '2')!;
  expect(home.modelRevision).toBe(String(version));
  expect(archive.modelRevision).toBe('2');
  expect(home.exteriorAsset?.entry).toEqual(archive.exteriorAsset?.entry);
  expect(home.exteriorAsset?.garage).toEqual(archive.exteriorAsset?.garage);
  expect(home.exteriorAsset?.screen).toEqual(archive.exteriorAsset?.screen);
});
