import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

const GLB = 'public/home-designs/middle-tennessee/placement';
type Coordinate = [number, number, number];
interface GlbDescription {
  nodes: Array<{ name: string; mesh: number }>;
  meshes: Array<{ primitives: [{ attributes: { POSITION: number } }] }>;
  accessors: Array<{ min: Coordinate; max: Coordinate }>;
}

function depthFt(slug: string, name: string) {
  const f = readFileSync(`${GLB}/${slug}-v3.glb`);
  const glb = JSON.parse(f.toString('utf8', 20, 20 + f.readUInt32LE(12))) as GlbDescription;
  const node = glb.nodes.find(x => x.name === name);
  expect(node, name).toBeDefined();
  const bounds = glb.accessors[glb.meshes[node!.mesh]!.primitives[0].attributes.POSITION]!;
  // Don’t mistake glTF’s upright Y for model depth, which runs along Z.
  return (bounds.max[2] - bounds.min[2]) / .3048;
}

describe('estate geometry relief', () => {
  it('bakes a Lockwood stacked stone return and a supported porch into the placed GLB', () => {
    expect(depthFt('br01', 'Lockwood upper bay belly')).toBeGreaterThan(1.6);
    expect(depthFt('br01', 'Lockwood covered doorway sloping roof solid')).toBeGreaterThan(3.5);
    expect(depthFt('br01', 'Lockwood limestone porch support shaft')).toBeGreaterThan(.4);
  });

  it('bakes real projecting Harpeth dormer cheeks and an entry canopy into the placed GLB', () => {
    for (let i = 1; i <= 3; i++) {
      expect(depthFt('br02', `Harpeth dormer ${i} solid projecting gable cheek`)).toBeGreaterThan(3.2);
    }
    expect(depthFt('br02', 'Harpeth entrance deep portico sloping roof solid')).toBeGreaterThan(4.25);
  });

  it.each(['br01', 'br02'])('keeps %s lot-fit, entry, garage and court fixed across the visual revision', slug => {
    const id = `tn-middle-${slug}-v1`;
    const old = findAuthoredHome(id, '2')!;
    const current = findAuthoredHome(id, '3')!;
    expect(current.modelRevision).toBe('3');
    expect(old.modelRevision).toBe('2');
    expect(current.volumes).toEqual(old.volumes);
    for (const key of ['screen', 'entry', 'garage', 'court'] as const) {
      expect(current.exteriorAsset?.[key]).toEqual(old.exteriorAsset?.[key]);
    }
  });
});
