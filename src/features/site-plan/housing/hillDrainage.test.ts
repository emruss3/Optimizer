import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

const directory = 'public/home-designs/middle-tennessee/placement';
const cases = [['br01', 11], ['br02', 12], ['gh01', 12]] as const;

it.each(cases)('embeds %s bulk-material relief and all %s physically coupled roof runs', (slug, count) => {
  const b = readFileSync(`${directory}/${slug}-v4.glb`);
  const jsonLength = b.readUInt32LE(12);
  const g = JSON.parse(b.toString('utf8', 20, 20 + jsonLength));
  const pos = (nodeName: string) => {
    const n = g.nodes.find((node: {name: string}) => node.name === nodeName);
    expect(n.extras).toMatchObject({joinedRunCount: count, physicalModeledDrainage: true});
    const mesh = g.meshes[n.mesh];
    const points: Vector3[] = [];
    const unique = new Set<string>();
    for (const primitive of mesh.primitives) {
      const accessor = g.accessors[primitive.attributes.POSITION];
      const view = g.bufferViews[accessor.bufferView];
      const start = jsonLength + 28 + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      for (let i = 0; i < accessor.count; i++) {
        const at = start + i * (view.byteStride ?? 12);
        const v = new Vector3(b.readFloatLE(at), b.readFloatLE(at + 4), b.readFloatLE(at + 8));
        const key = v.toArray().map(k => k.toFixed(5)).join(',');
        if (!unique.has(key)) points.push(v);
        unique.add(key);
      }
    }
    return points;
  };
  const gutters = pos('Continuous open roof gutters');
  const spouts = pos('Coupled elbow downspouts');
  const hubs = pos('Gutter drop outlets and wall straps');
  expect(gutters.length).toBe(count * 24);
  expect(spouts.length).toBeGreaterThanOrEqual(count * 12);
  expect(Math.max(...spouts.map(v=>v.y)) - Math.min(...spouts.map(v=>v.y))).toBeGreaterThan(4);
  const intersections = new Set(hubs.filter(h => gutters.some(g => h.distanceTo(g) < .2)
    && spouts.some(s => h.distanceTo(s) < .073)).map(v=>v.toArray().map(k=>(k/.3).toFixed(0)).join(',')));
  expect(intersections.size).toBeGreaterThanOrEqual(count);
  expect(g.materials).toEqual(expect.arrayContaining([
    expect.objectContaining({name: expect.stringContaining('Regional ashlar'), normalTexture: expect.objectContaining({index: expect.any(Number)})}),
    expect.objectContaining({name: expect.stringContaining('varied sky/interior return'),
      pbrMetallicRoughness: expect.objectContaining({baseColorTexture: expect.objectContaining({index: expect.any(Number)})})}),
  ]));
});

describe('hill homes current vs. archived fit', () => {
  it.each(cases)('keeps %s exterior screens, anchors and volumes unchanged from v3', slug => {
    const release = PORTFOLIO_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === slug)!;
    const current = findAuthoredHome(release.id, '4')!;
    const previous = findAuthoredHome(current.id, '3')!;
    expect(previous.modelRevision).toBe('3');
    expect(current.modelRevision).toBe('4');
    expect(previous.exteriorAsset?.screen).toEqual(current.exteriorAsset?.screen);
    expect(previous.exteriorAsset?.entry).toEqual(current.exteriorAsset?.entry);
    expect(previous.exteriorAsset?.garage).toEqual(current.exteriorAsset?.garage);
    expect(previous.exteriorAsset?.court).toEqual(current.exteriorAsset?.court);
    expect(previous.volumes).toEqual(current.volumes);
  });
});
