import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findHome } from '../housing/originalDesigns';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

type Point = [number, number, number];
type Accessor = { bufferView: number; byteOffset?: number; componentType: number; count: number; max: Point; min: Point };
type Asset = {
  nodes: {name: string; mesh?: number}[];
  meshes: {primitives: {attributes: {POSITION: number}; indices: number}[]}[];
  accessors: Accessor[];
  bufferViews: {byteOffset?: number; byteStride?: number}[];
  materials: {name: string; normalTexture?: unknown; pbrMetallicRoughness?: {baseColorTexture?: unknown}}[];
};
function model(slug: string, version: number) {
  const file = readFileSync(`public/home-designs/middle-tennessee/placement/${slug}-v${version}.glb`);
  const jsonEnd = 20 + file.readUInt32LE(12);
  return {
    asset: JSON.parse(file.subarray(20, jsonEnd).toString('utf8')) as Asset,
    bin: file.subarray(jsonEnd + 8),
  };
}

/** Weld normals/export-duplicated vertices by position before walking real connected geometry. */
function components(m: ReturnType<typeof model>, nodeName: string) {
  const node = m.asset.nodes.find(n => n.name === nodeName);
  if (node?.mesh == null) throw new Error(`Missing mesh ${nodeName}`);
  const points: Point[] = [];
  const parents: number[] = [];
  const ids = new Map<string, number>();
  const root = (i: number): number => parents[i] === i ? i : root(parents[i]!);
  for (const p of m.asset.meshes[node.mesh]!.primitives) {
    const pos = m.asset.accessors[p.attributes.POSITION]!;
    const bv = m.asset.bufferViews[pos.bufferView]!;
    const posIds = Array.from({length: pos.count}, (_, i) => {
      const at = (bv.byteOffset ?? 0) + (pos.byteOffset ?? 0) + i * (bv.byteStride ?? 12);
      const point: Point = [m.bin.readFloatLE(at),m.bin.readFloatLE(at + 4),m.bin.readFloatLE(at + 8)];
      const key = point.map(x => x.toFixed(5)).join('|');
      const active = ids.get(key);
      if (active !== undefined) return active;
      const id = points.length;
      ids.set(key,id);
      points.push(point);
      parents.push(id);
      return id;
    });
    const index = m.asset.accessors[p.indices]!;
    const v = m.asset.bufferViews[index.bufferView]!;
    const at = (v.byteOffset ?? 0) + (index.byteOffset ?? 0);
    const read = (i: number) => posIds[index.componentType === 5125
      ? m.bin.readUInt32LE(at + i*4) : index.componentType === 5123
        ? m.bin.readUInt16LE(at + i*2) : m.bin.readUInt8(at + i)]!;
    for(let i=0; i<index.count; i+=3) {
      const first = root(read(i));
      parents[root(read(i + 1))] = first;
      parents[root(read(i + 2))] = first;
    }
  }
  const map = new Map<number, Point[]>();
  points.forEach((p,id) => {
    const key = root(id);
    const group = map.get(key) ?? [];
    group.push(p);
    map.set(key,group);
  });
  return [...map.values()];
}
const extent = (points: Point[], axis: 0|1|2) =>
  [Math.min(...points.map(p => p[axis])), Math.max(...points.map(p => p[axis]))] as const;

describe('Franklin V4 drainage and material geometry', () => {
  it.each([
    {slug:'fr01',house:'Conar',runs:6,spouts:7,returns:3},
    {slug:'fr02',house:'Hardeman',runs:4,spouts:6,returns:2},
  ])('joins the $house turns and seats every leader at a gutter', ({slug,house,runs,spouts,returns}) => {
    const version = slug === 'fr01' ? 5 : 4;
    const mesh = model(slug, version);
    const channels = components(mesh,'Coordinated gutter channels');
    const leaders = components(mesh,'Connected rain leaders');
    expect(channels).toHaveLength(runs);
    expect(leaders).toHaveLength(spouts);
    expect(channels.filter(c => {
      const [x,X] = extent(c,0);
      const [z,Z] = extent(c,2);
      return X-x > .19 && Z-z > .19;
    })).toHaveLength(returns);
    // World Y is altitude in GLB. The top of each pipe is within the
    // physical channel's width and is not left floating below the eave.
    for (const leader of leaders) {
      const [lo,hi] = extent(leader,1);
      expect(hi-lo).toBeGreaterThan(2.45);
      const inlet = leader.filter(p => p[1] > hi-.007);
      expect(inlet.length).toBeGreaterThan(1);
      const inside = channels.some(channel => {
        const [x,X] = extent(channel,0);
        const [y,Y] = extent(channel,1);
        const [z,Z] = extent(channel,2);
        return inlet.every(p => p[0] > x-.018 && p[0] < X+.018 &&
          p[1] > y-.033 && p[1] < Y+.033 &&
          p[2] > z-.018 && p[2] < Z+.018);
      });
      expect(inside).toBe(true);
    }
    for (const name of ['hand-painted lap siding','pressed clay foundation','weathered charcoal asphalt']) {
      const selected = mesh.asset.materials.find(m => m.name === `${house} ${name} PBR`);
      expect(selected?.normalTexture).toBeTruthy();
      expect(selected?.pbrMetallicRoughness?.baseColorTexture).toBeTruthy();
    }
    // the release this check was written for, kept as an archived identity once a later release became current
    // (0d08073 moved Conar to v7 and Hardeman to v5); its drainage and footprint are what is checked here
    const current = findAuthoredHome(findHome(`tn-middle-${slug}-v1`)!.id, String(version))!;
    const archived = findAuthoredHome(current.id,'3')!;
    expect(current.modelRevision).toBe(String(version));
    expect(archived.modelRevision).toBe('3');
    expect(current.volumes).toEqual(archived.volumes);
    expect(current.exteriorAsset?.entry).toEqual(archived.exteriorAsset?.entry);
    expect(current.exteriorAsset?.garage).toEqual(archived.exteriorAsset?.garage);
    expect(current.exteriorAsset?.screen).toEqual(archived.exteriorAsset?.screen);
  });
});
