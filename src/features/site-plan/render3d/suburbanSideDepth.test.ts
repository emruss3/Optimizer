import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Box { min: number[]; max: number[] }
interface Document {
  nodes: { name?: string; mesh?: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: Box[];
}

function read(slug: string): Document {
  const file = readFileSync(`public/home-designs/middle-tennessee/placement/${slug}-v4.glb`);
  return JSON.parse(file.toString('utf8',20,20+file.readUInt32LE(12)));
}

const getBounds = (g: Document, name: string) => {
  const mesh = g.nodes.find(n=>n.name?.startsWith(name))?.mesh;
  if (mesh==null) throw Error(`Missing real modeled geometry: ${name}`);
  return g.accessors[g.meshes[mesh]!.primitives[0]!.attributes.POSITION]!;
};
const overlap = (a: Box, b: Box, axis: number)=>Math.min(a.max[axis]!,b.max[axis]!)-Math.max(a.min[axis]!,b.min[axis]!);
const feet = .3048;

describe('suburban V4 side relief is in the exact live placement GLB', () => {
  it.each([['ga02',33.85],['mj02',49.29]] as const)('%s recesses glass behind the right masonry and projects the drip sill', (slug,x) => {
    const g = read(slug);
    const pane = getBounds(g,'Neutral blue low-e sidewall glass');
    const reveal = getBounds(g,'Brushed cream cast-stone sill');
    expect((x-pane.max[0]!/feet)).toBeGreaterThan(.25);
    expect(reveal.max[0]!/feet-x).toBeGreaterThan(.26);
  });

  it.each([
    ['ga02','Station right stepped roof eave',43,18],
    ['ga02','Station left upper eave',42,18],
    ['ga02','Station porch front drip edge',10,8],
    ['ga02','Station projecting loft canopy',8,18],
    ['mj02','Gladeview upper right full-length eave',39,18],
    ['mj02','Gladeview lower west garage eave',22,8],
    ['mj02','Gladeview main rear horizontal eave',28,18],
    ['mj02','Gladeview rear roof front lower eave',22,7],
    ['mj02','Gladeview entry projecting metal drip',8,8],
  ] as const)('%s: %s has a continuous capped trough and connected leader', (slug, name, run, drop) => {
    const g = read(slug);
    const trough = getBounds(g, name+' continuous capped gutter');
    const pipe = getBounds(g,name+' connected outlet elbow');
    // Export Y-up. Horizontal depth is X/Z, vertical Y.
    expect(Math.max(trough.max[0]!-trough.min[0]!, trough.max[2]!-trough.min[2]!)/feet).toBeGreaterThan(run);
    expect((pipe.max[1]!-pipe.min[1]!)/feet).toBeGreaterThan(drop);
    expect([0,1,2].every(axis=>overlap(trough,pipe,axis)>0)).toBe(true);
  });
});
