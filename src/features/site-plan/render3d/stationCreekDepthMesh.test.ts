import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Node = { name: string; mesh?: number; translation?: number[]; rotation?: number[] };
type Primitive = { attributes: { POSITION: number } };
type Accessor = { min: number[]; max: number[] };

const file = readFileSync('public/home-designs/middle-tennessee/placement/ga02-v3.glb');
const gltf = JSON.parse(file.toString('utf8',20,20+file.readUInt32LE(12))) as {
  nodes: Node[];
  meshes: Array<{ primitives: Primitive[] }>;
  accessors: Accessor[];
};

function streetDepthFeet(prefix: string) {
  const node = gltf.nodes.find(n => n.name.startsWith(prefix))!;
  expect(node).toBeTruthy();
  expect(node.translation).toBeUndefined();
  expect(node.rotation).toBeUndefined();
  const accessor = gltf.accessors[gltf.meshes[node.mesh!]!.primitives[0]!.attributes.POSITION]!;
  // Blender glTF is Y-up, with +Z pointing toward the street.
  return [-accessor.max[2]!/.3048, -accessor.min[2]!/.3048] as const;
}

describe('Station Creek dimension is in the shipped mesh', () => {
  it('steps the upper roof and builds a real return between loft and base wall', () => {
    const [roofNose, roofReturn] = streetDepthFeet('Right eave forward roof slab');
    expect(roofNose).toBeCloseTo(-2.37,2);
    expect(roofReturn).toBeCloseTo(-.48,2);
    const [bayNose, bayReturn] = streetDepthFeet('Station v3 shaded stone beige');
    expect(bayNose).toBeLessThan(-2.65);
    expect(bayReturn).toBeGreaterThan(.10);
  });
  it('sets glass back behind the loft face, while the garage aperture stays put', () => {
    const [paneNose] = streetDepthFeet('Station v3 neutral reflective insulated glazing');
    expect(paneNose-(-2.65)).toBeGreaterThan(.28);
    const [garageNose] = streetDepthFeet('Integrated first floor and garage front garage face');
    expect(garageNose).toBeCloseTo(-.045,2);
  });
});
