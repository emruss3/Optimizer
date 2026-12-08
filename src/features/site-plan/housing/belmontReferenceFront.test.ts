import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

const ft=.3048;
type Glb = {
  materials: {name: string; alphaMode?: string; emissiveTexture?: {index: number}; pbrMetallicRoughness?: {
    baseColorFactor?: [number, number, number, number]; baseColorTexture?: {index: number}
  }}[];
  nodes: {name: string; mesh: number}[];
  meshes: {primitives: {attributes: {POSITION: number, TEXCOORD_0?: number}; material: number}[]}[];
  accessors: {min: number[]; max: number[]}[];
};
function read(version: number): Glb {
  const raw = readFileSync(`public/home-designs/middle-tennessee/placement/gh02-v${version}.glb`);
  return JSON.parse(raw.toString('utf8', 20, 20+raw.readUInt32LE(12))) as Glb;
}
const primitive = (glb: Glb, name: string) =>
  glb.meshes[glb.nodes.find(n=>n.name===name)!.mesh]!.primitives[0]!;
const bounds = (glb: Glb, name: string) => {
  const b=glb.accessors[primitive(glb,name).attributes.POSITION]!;
  return [b.min.map(x=>x/ft),b.max.map(x=>x/ft)] as const;
};
describe('Belmont Terrace reference-informed depth', () => {
  it('uses clear glass in the unchanged upper opening with two individually textured light wells behind it', () => {
    const v4=read(4), v5=read(5);
    const glass='Upper framed glazing aperture glass';
    expect(bounds(v5,glass)).toEqual(bounds(v4,glass));
    const material=v5.materials[primitive(v5,glass).material]!;
    expect(material.alphaMode).toBe('BLEND');
    expect(material.pbrMetallicRoughness?.baseColorFactor?.[3]).toBeCloseTo(.18);
    const [left,right]=[1,2].map(i=>{
      const name=`Belmont luminous twin room return ${i}`;
      const piece=primitive(v5,name);
      const [[loX,,loY],[hiX,,hiY]]=bounds(v5,name);
      expect(hiY).toBeLessThan(-9);
      expect(loY).toBeGreaterThan(-9.2);
      expect(piece.attributes.TEXCOORD_0).toBeDefined();
      return {loX,hiX,image:v5.materials[piece.material]!.emissiveTexture?.index};
    });
    expect(left?.image).toBeDefined();
    expect(right?.image).toBeDefined();
    expect(left?.image).not.toBe(right?.image);
    expect(left!.hiX).toBeLessThan(right!.loX);
  });

  it('bakes timber grain and the warm light wash onto separate real surfaces above the openings', () => {
    const glb=read(5);
    const ceiling=primitive(glb,'Longitudinal warm timber soffit board');
    expect(glb.materials[ceiling.material]?.name).toContain('honey timber');
    expect(glb.materials[ceiling.material]?.pbrMetallicRoughness?.baseColorTexture).toBeDefined();
    expect(glb.materials[ceiling.material]?.emissiveTexture).toBeDefined();
    const header='Belmont cantilever light-washed concrete header';
    expect(bounds(glb,header)[0][1]).toBeGreaterThan(bounds(glb,'Recessed garage door')[1][1]!);
    expect(glb.materials[primitive(glb,header).material]?.emissiveTexture).toBeDefined();
  });

  it('retains archived v4 and v5 and preserves plan fit, paving and the modeled thresholds', () => {
    const id='tn-middle-gh02-v1';
    const old=findAuthoredHome(id,'4')!, current=findAuthoredHome(id)!;
    expect(old.modelRevision).toBe('4');
    expect(findAuthoredHome(id,'5')?.modelRevision).toBe('5');
    expect(findAuthoredHome(id,'6')?.modelRevision).toBe('6');
    expect(current.modelRevision).toBe('8');
    const compact=findAuthoredHome(id,'7')!;
    expect(compact.volumes).toEqual(old.volumes);
    for(const k of ['entry','garage','screen','court'] as const)
      expect(compact.exteriorAsset?.[k]).toEqual(old.exteriorAsset?.[k]);
    for(const n of ['Recessed garage door','Separate recessed entry leaf','Recessed entry stoop'])
      expect(bounds(read(6),n)).toEqual(bounds(read(4),n));
  });
});
