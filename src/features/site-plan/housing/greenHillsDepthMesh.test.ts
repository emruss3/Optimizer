import { findAuthoredHome } from '../scene/homeRenderIdentity';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findHome } from './originalDesigns';

interface Primitive { attributes: { POSITION: number } }
interface HouseMesh {
  meshes: Array<{ name: string; primitives: Primitive[] }>;
  accessors: Array<{ min: number[]; max: number[] }>;
}
const feet = .3048;
function model(slug: string): HouseMesh {
  const b = readFileSync(`public/home-designs/middle-tennessee/placement/${slug}-v3.glb`);
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as HouseMesh;
}
function bounds(m: HouseMesh, name: string) {
  const mesh = m.meshes.find(o => o.name === name);
  expect(mesh, name).toBeDefined();
  const a = m.accessors[mesh!.primitives[0]!.attributes.POSITION]!;
  return { min: a.min.map(x=>x/feet), max: a.max.map(x=>x/feet) };
}

describe('Green Hills exterior depth is authored into the placed meshes', () => {
  it('projects two real Warwick glass banks from their existing wall faces', () => {
    const m = model('gh01');
    const glazing = bounds(m, 'Tudor warm-grey outer glazing depth assembly');
    // glTF stores plan depth as -Z. The original main fronts sit at y=0 and
    // y=-9.6, so both outer sash faces are materially ahead of the masonry.
    expect(glazing.min[2]).toBeGreaterThan(1.6);
    expect(glazing.max[2]).toBeGreaterThan(10.15);
    expect(bounds(m,'Tudor charcoal standing seam depth assembly').max[2]).toBeGreaterThan(10.8);
    expect(findHome('tn-middle-gh01-v1')?.exteriorAsset?.garage).toEqual([
      {at:[54.6,.4],width:18,face:'left'},
    ]);
  });
  it('runs Belmont lining through the depth of the actual upper terrace', () => {
    const m = model('gh02');
    const wood = bounds(m,'Belmont golden thermally finished wood depth assembly');
    expect(wood.min[2]).toBeLessThan(-8.35);
    expect(wood.max[2]).toBeGreaterThan(-.42);
    expect(bounds(m,'Belmont recessed warm diffuser 2900K depth assembly').max[1]).toBeGreaterThan(23.55);
    expect(findAuthoredHome('tn-middle-gh02-v1','3')?.exteriorAsset?.garage).toEqual([
      {at:[14.6,1.34],width:18},
    ]);
  });
});
