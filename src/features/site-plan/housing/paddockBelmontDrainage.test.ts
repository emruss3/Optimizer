import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

type XYZ = [number, number, number];
type GlbJson = {
  nodes: { name: string; mesh: number }[];
  meshes: { primitives: { attributes: { POSITION: number }; material: number }[] }[];
  materials: { name: string; pbrMetallicRoughness?: { baseColorTexture?: unknown } }[];
  accessors: { min: XYZ; max: XYZ; count: number }[];
};
const ft = .3048;
const load = (slug: string): GlbJson => {
  const b = readFileSync(`public/home-designs/middle-tennessee/placement/${slug}-v4.glb`);
  return JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12))) as GlbJson;
};
function nodeBounds(glb: GlbJson, prefix: string) {
  const n = glb.nodes.find(n=>n.name.startsWith(prefix));
  expect(n,prefix).toBeDefined();
  const mesh = glb.meshes[n!.mesh]!.primitives[0]!;
  const a = glb.accessors[mesh.attributes.POSITION]!;
  return { lo: a.min.map(x=>x/ft), hi: a.max.map(x=>x/ft), count:a.count };
}

describe('Paddock and Belmont physical roof-to-grade detail', () => {
  it('fills Paddock from grade to brick and bakes lighter laid stone and long gutter runs into the placement GLB', () => {
    const glb = load('ga01');
    const backing = nodeBounds(glb,'Paddock foundation continuous masonry backing');
    expect(backing.lo[1]).toBeLessThan(0);
    expect(backing.hi[1]).toBeGreaterThan(1.36);
    expect(backing.hi[0]).toBeGreaterThan(28);
    expect(backing.lo[2]).toBeLessThan(-38);
    const tones=glb.materials.filter(m=>m.name.startsWith('Paddock laid limestone stem'));
    expect(tones).toHaveLength(4);
    expect(tones.every(m=>m.pbrMetallicRoughness?.baseColorTexture)).toBe(true);
    const drains=nodeBounds(glb,'Paddock bronze powder-coated drainage channel');
    expect(drains.lo[1]).toBeLessThan(.3);
    expect(drains.hi[1]).toBeGreaterThan(20);
    expect(drains.lo[2]).toBeLessThan(-69);
    expect(drains.hi[2]).toBeGreaterThan(8);
    expect(drains.count).toBeGreaterThan(1000);
  });

  it('closes Belmont’s upper enclosure and routes parapet and terrace drains without exposing a front gutter', () => {
    const glb=load('gh02');
    const enclosure=nodeBounds(glb,'Belmont closed right upper envelope');
    expect(enclosure.hi[0]).toBeGreaterThan(28.5);
    expect(enclosure.lo[1]).toBeLessThan(12.1);
    expect(enclosure.hi[1]).toBeGreaterThan(28);
    expect(enclosure.lo[2]).toBeLessThan(-38);
    expect(glb.materials.filter(m=>m.name.startsWith('Belmont articulated side cement panel'))).toHaveLength(4);
    const rain=nodeBounds(glb,'Belmont folded zinc coping');
    const drain=nodeBounds(glb,'Belmont graphite concealed membrane channel');
    expect(rain.lo[1]).toBeLessThan(.3);
    expect(rain.hi[1]).toBeGreaterThan(28.3);
    expect(drain.lo[1]).toBeGreaterThan(12.7);
    expect(drain.hi[1]).toBeGreaterThan(28);
  });

  it.each(['ga01','gh02'])('preserves %s doors, lot fit and saved V3 identity', slug=>{
    const id=`tn-middle-${slug}-v1`;
    const current=findAuthoredHome(id,slug==='gh02'?'7':undefined)!;
    const old=findAuthoredHome(id,'3')!;
    expect(current.modelRevision).toBe(slug === 'gh02' ? '7' : '4');
    expect(old.modelRevision).toBe('3');
    expect(current.volumes).toEqual(old.volumes);
    for(const key of ['entry','garage','screen','court'] as const)
      expect(current.exteriorAsset?.[key]).toEqual(old.exteriorAsset?.[key]);
  });
});
