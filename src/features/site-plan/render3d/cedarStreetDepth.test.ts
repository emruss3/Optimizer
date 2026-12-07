import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface GlbShape {
  nodes: { name?: string; mesh?: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
}

function bounds(slug: string, rev: number, name: string) {
  const file = readFileSync(`public/home-designs/middle-tennessee/placement/${slug}-v${rev}.glb`);
  const doc: GlbShape=JSON.parse(file.toString('utf8',20,20+file.readUInt32LE(12)));
  const node=doc.nodes.find(n=>n.name===name);
  if (node?.mesh==null) throw Error(`missing ${name} in ${slug} v${rev}`);
  return doc.accessors[doc.meshes[node.mesh]!.primitives[0]!.attributes.POSITION]!;
}

describe('Gladeview and Paddock street depth in actual placement GLBs', () => {
  it.each([
    ['mj02','Rear navy second story front window glazing','Entry three-foot canopy',.57,4.19],
    ['ga01','Full body porch villa front window glazing','Bedroom eyebrow roof',.48,2.57],
  ] as const)('%s sets the glass back and has a projecting roof element', (slug,glass,roof,reveal,projection) => {
    const before=bounds(slug,2,glass),after=bounds(slug,3,glass);
    const canopy=bounds(slug,3,roof);
    // In glTF, plus Z faces the street. A decrease moves the outermost pane inside.
    expect((before.max[2]!-after.max[2]!)/.3048).toBeCloseTo(reveal,2);
    expect((canopy.max[2]!-canopy.min[2]!)/.3048).toBeCloseTo(projection,2);
  });

  it('lowers Gladeview’s main roof below the silhouette of the street gables', () => {
    const before=bounds('mj02',2,'Rear navy second story slope');
    const after=bounds('mj02',3,'Rear navy second story slope');
    expect((before.max[1]!-after.max[1]!)/.3048).toBeGreaterThan(.9);
  });
});
