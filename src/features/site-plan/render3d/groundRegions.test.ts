import { beforeAll, describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { pointInPolygon } from '../scene/frame';
import { buildSiteModel, type SiteModel } from './siteScene';
import { openTopEdges } from './groundMeshEdges';

// the textures draw on a 2D canvas, which the test DOM lacks: a stand-in that accepts every call
beforeAll(() => {
  const image = (w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
  const ctx: object = new Proxy({}, {
    get: (_t, k) => k === 'createImageData' || k === 'getImageData' ? (a: number, b: number, c?: number, d?: number) => image(c ?? a, d ?? b)
      : k === 'measureText' ? () => ({ width: 1 })
      : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: () => {} })
      : k === 'canvas' ? undefined : () => {},
    set: () => true,
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
});

const plan = (): MassingData => {
  const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
  const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
  const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
  data.trees = [];
  return data;
};
const build = (data: MassingData, groundMesh: boolean) => buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh });

/** The first word of an owner: what kind of thing is drawn ('site', 'pavement', 'court-pavement', 'approach', ...). */
const kind = (owner: string) => owner.split(':')[0]!;
/** Not ground: things that stand on it or are painted on it, which the single mesh does not draw. */
const NOT_GROUND = /^(building|curb|stripes|hazard|plinth|retaining|portfolio|tree|car|cars|site-trees|foundation-bed|front-island|entry|plant|shrub|bush)/;

/** The kind of the highest up-facing ground part over each point, read from the parts' own triangles. */
function topKinds(model: SiteModel): (x: number, y: number) => string | null {
  const at = tops(model);
  return (x, y) => at(x, y)?.kind ?? null;
}

/** The highest up-facing ground part over each point: its kind and its height. */
function tops(model: SiteModel): (x: number, y: number) => { kind: string; z: number } | null {
  const tris: Array<{ t: number[]; kind: string }> = [];
  for (const p of model.parts) {
    const k = kind(p.owner);
    if (NOT_GROUND.test(k) || /joints|scoring|fringe/.test(p.owner)) continue;
    const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry;
    const a = g.getAttribute('position');
    for (let i = 0; i + 2 < a.count; i += 3) {
      const t = [a.getX(i), a.getY(i), a.getZ(i), a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1), a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)];
      const nz = (t[3]! - t[0]!) * (t[7]! - t[1]!) - (t[4]! - t[1]!) * (t[6]! - t[0]!);
      if (nz > 1e-6) tris.push({ t, kind: k });
    }
  }
  return (x, y) => {
    let best: string | null = null, z = -Infinity;
    for (const { t, kind: k } of tris) {
      if (x < Math.min(t[0]!, t[3]!, t[6]!) || x > Math.max(t[0]!, t[3]!, t[6]!) || y < Math.min(t[1]!, t[4]!, t[7]!) || y > Math.max(t[1]!, t[4]!, t[7]!)) continue;
      const d = (t[4]! - t[7]!) * (t[0]! - t[6]!) + (t[6]! - t[3]!) * (t[1]! - t[7]!);
      const u = ((t[4]! - t[7]!) * (x - t[6]!) + (t[6]! - t[3]!) * (y - t[7]!)) / d, v = ((t[7]! - t[1]!) * (x - t[6]!) + (t[0]! - t[6]!) * (y - t[7]!)) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const h = u * t[2]! + v * t[5]! + (1 - u - v) * t[8]!;
      if (h > z) { z = h; best = k; }
    }
    return best == null ? null : { kind: best, z };
  };
}

describe('the single ground mesh is cut from the finishes the scene drew before (owner, 12-10: "the grading plane and the 3d model need ot match")', () => {
  it('draws each point of the parcel in the finish the separate sheets drew on top there, at 99% of points or better', () => {
    const data = plan();
    const before = build(data, false), after = build(data, true);
    try {
      expect(before.groundMesh).toBeNull();
      const mesh = after.groundMesh!;
      expect(mesh).toBeTruthy();
      const top = topKinds(before);
      const parcel = data.lawn[0]!.polygon;
      const buildings = data.polygons.filter(p => p.building);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of parcel[0]!) { x0 = Math.min(x0, x!); x1 = Math.max(x1, x!); y0 = Math.min(y0, y!); y1 = Math.max(y1, y!); }
      const pairs = new Map<string, number>();
      let n = 0, same = 0;
      // every 3.3 ft, a little off the lattice so no point falls on a line
      for (let y = y0 + 0.37; y < y1; y += 1) for (let x = x0 + 0.41; x < x1; x += 1) {
        if (!pointInPolygon(x, y, parcel) || buildings.some(b => pointInPolygon(x, y, b.polygon))) continue;
        const was = top(x, y);
        if (!was) continue;
        const r = mesh.regions[mesh.mesh.finishAt(x, y)];
        const now = r ? kind(r.owner) : 'ground';
        n++;
        if (now === was) same++;
        else pairs.set(`${was} -> ${now}`, (pairs.get(`${was} -> ${now}`) ?? 0) + 1);
      }
      expect(n).toBeGreaterThan(1500);
      expect(same / n, JSON.stringify([...pairs])).toBeGreaterThanOrEqual(0.99);
    } finally { before.dispose(); after.dispose(); }
  });

  it('keeps today\'s owners and material slots for the ground, and leaves no slit and no open edge', () => {
    const data = plan();
    const before = build(data, false), after = build(data, true);
    try {
      const known = new Set(before.parts.map(p => `${kind(p.owner)}|${p.slot}`));
      const mesh = after.groundMesh!.mesh;
      for (const g of mesh.groups) if (!g.face) expect(known, `${g.owner} ${g.slot}`).toContain(`${kind(g.owner)}|${g.slot.split('|')[0]}`);
      // the parts the scene keeps from the mesh carry the same names
      const fromMesh = new Set(mesh.groups.map(g => `${g.owner}|${g.slot.split('|')[0]}`));
      expect(after.parts.filter(p => fromMesh.has(`${p.owner}|${p.slot}`)).length).toBeGreaterThan(0);
      expect(mesh.stats.openEdges).toBe(0);
      const cutOut = after.groundMesh!.regions.filter(r => r.emit === false);
      const edges = openTopEdges(mesh, (x, y) => cutOut.some(r => pointInPolygon(x, y, r.rings)));
      expect(edges.open, edges.examples.join('; ')).toBe(0);
    } finally { before.dispose(); after.dispose(); }
  });

  it('lifts nothing that is ground: what is drawn is the plan, and what stands on the ground stands on the mesh', () => {
    const data = plan();
    const before = build(data, false), after = build(data, true);
    try {
      const grade = after.grade!.terrain, mesh = after.groundMesh!.mesh;
      const parcel = data.lawn[0]!.polygon;
      const buildings = data.polygons.filter(p => p.building);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of parcel[0]!) { x0 = Math.min(x0, x!); x1 = Math.max(x1, x!); y0 = Math.min(y0, y!); y1 = Math.max(y1, y!); }
      const was = tops(before), now = tops(after);
      const off = { before: [] as number[], after: [] as number[] };
      for (let y = y0 + 0.37; y < y1; y += 1) for (let x = x0 + 0.41; x < x1; x += 1) {
        if (!pointInPolygon(x, y, parcel) || buildings.some(b => pointInPolygon(x, y, b.polygon))) continue;
        const a = was(x, y), b = now(x, y);
        if (!a || !b || a.kind === 'approach' || b.kind === 'approach') continue;
        off.before.push(Math.abs(a.z - grade.heightAt(x, y)) / 0.0254);
        off.after.push(Math.abs(b.z - grade.heightAt(x, y)) / 0.0254);
        // trees, cars and the camera stand on the drawn top
        expect(after.groundAt(x, y)).toBe(mesh.heightAt(x, y));
      }
      const share = (l: number[], inches: number) => l.filter(v => v > inches).length / l.length;
      const median = (l: number[]) => [...l].sort((p, q) => p - q)[Math.floor(l.length / 2)]!;
      expect(off.after.length).toBeGreaterThan(1500);
      // the separate sheets: a median 1.2 in off the plan and over half the parcel more than an inch off (measured 54.6%)
      expect(median(off.before)).toBeGreaterThan(1);
      expect(share(off.before, 1)).toBeGreaterThan(0.4);
      // the mesh: a median under 1/16 in (measured 0.01 in); 2.4% more than an inch off, where the plan bends inside a
      // cell or steps on no line the mesh was given (walls, step 6 of the build plan)
      expect(median(off.after)).toBeLessThan(1 / 16);
      expect(share(off.after, 1)).toBeLessThan(0.04);
      expect(share(off.after, 6)).toBeLessThan(0.01);
    } finally { before.dispose(); after.dispose(); }
  });
});
