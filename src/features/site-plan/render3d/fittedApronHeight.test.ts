/**
 * 2400 W Heiman (owner, 12-09): "The stoops and garage aprons need to meet the driveway correctly." With catalogue homes
 * on the plan, every driveway follows the yard at the house paving height, but a provisional pad's generic house kept
 * its garage apron and front walk on a 0.3 m slab: a 5 in ledge where each met the drive.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3, type InstancedMesh } from 'three';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { buildSiteModel } from './siteScene';
import { GROUND } from './groundLayers';
import { authoredHomeRevision, findAuthoredHome } from '../scene/homeRenderIdentity';
import * as exterior from './portfolioExteriorMesh';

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

it('does not substitute houses on a 24-lot plan with seven unassigned pads and one failed model', async () => {
  const loaded = findAuthoredHome('tn-middle-mj01-v1')!;
  const unavailable = findAuthoredHome('tn-middle-mj02-v1')!;
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const loader = vi.spyOn(exterior, 'loadPortfolioMesh').mockImplementation(async slug => {
    if (slug === unavailable.exteriorAsset!.slug) throw new Error('test asset failure');
    return new Group().add(new Mesh(new BoxGeometry(8, 6, 10), new MeshStandardMaterial()));
  });
  const homes = Array.from({ length: 24 }, (_, i) => {
    const x = i % 8 * 64, y = Math.floor(i / 8) * 110;
    const design = i === 16 ? unavailable : loaded;
    const placed = i < 17 ? {
      housingDesignId: design.id,
      housingAssetVersion: authoredHomeRevision(design),
      housingPlacementStatus: 'placed',
      housingElevation: 'Original',
      homeOrigin: frame.fromFeet([x, y]), homeAxis: frame.fromFeet([x + 1, y]),
    } : {};
    return rect(`home-${i}`, `Lot ${i + 1} pad`, 'building', x, y, 32, 40, { house: true, floors: 2, ...placed });
  });
  const data = buildMassingData(homes);
  expect(data.portfolioExteriors).toHaveLength(17);
  expect(data.homeModelIssues?.filter(issue => issue.kind === 'unassigned')).toHaveLength(7);
  expect(data.slabs.filter(s => s.homeFootprint)).toHaveLength(24);
  expect(data.slabs.filter(s => !s.homeFootprint && !s.approach)).toHaveLength(0);
  expect(data.windows).toHaveLength(0);
  expect(data.roofs).toHaveLength(0);
  const model = buildSiteModel(data, { light: true });
  try {
    await model.portfolioReady;
    expect(model.portfolioMeshFailures).toEqual(['home-16']);
    // one group a model, holding every home of that model
    const placedHomes = model.root.children.filter(x => x.userData.portfolioMesh);
    expect(placedHomes).toHaveLength(1);
    expect(placedHomes[0]!.userData.placements).toHaveLength(16);
    // the model's one piece is one mesh, with an instance standing where each of those homes is placed
    expect(placedHomes[0]!.children).toHaveLength(1);
    const piece = placedHomes[0]!.children[0] as InstancedMesh;
    expect(piece.count).toBe(16);
    const at = new Matrix4(), stands = new Vector3();
    (placedHomes[0]!.userData.placements as string[]).forEach((id, i) => {
      const placed = data.portfolioExteriors!.find(p => p.id === id)!;
      piece.getMatrixAt(i, at);
      expect(stands.setFromMatrixPosition(at).distanceTo(new Vector3(...placed.origin, model.grade?.pads.get(id) ?? 0))).toBeLessThan(0.001);
    });
    // a model kept for the way back gives up its graphics memory and still holds its homes (modelPark.ts)
    const freed = vi.fn();
    piece.geometry.addEventListener('dispose', freed);
    model.releaseGpu();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(model.root.children.filter(x => x.userData.portfolioMesh)).toHaveLength(1);
    expect(model.root.getObjectByName('plain|flat|portfolio:home-16')?.visible).toBe(true);
    expect(model.root.getObjectByName('plain|flat|portfolio:home-0')?.visible).toBe(false);
    expect(model.root.children.some(x => x.name.startsWith('plain|solid|portfolio:'))).toBe(false);
  } finally {
    model.dispose();
    loader.mockRestore();
    warning.mockRestore();
  }
  // a disposed model has let its homes go
  expect(model.root.children.some(x => x.userData.portfolioMesh)).toBe(false);
});

const frame = createGroundFrame(-9662400, 4317000);
const rect = (id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as unknown as Element);

it('ends a provisional house\'s garage apron and front walk at the driveway\'s own height', () => {
  const elements = [
    rect('sfv1-lot-1', 'Lot 1', 'other', 0, 0, 55, 110),
    rect('sfv1-street-1', 'Street', 'circulation', -10, -30, 75, 26),
    rect('sfv1-pad-1', 'House 1 · provisional pad', 'building', 12, 25, 34, 40, { house: true, floors: 2, lotId: 'sfv1-lot-1' }),
    rect('sfv1-drive-1', 'Driveway', 'circulation', 30, -4, 12, 29, { kind: 'driveway', lotId: 'sfv1-lot-1' }),
  ];
  const base = buildMassingData(elements, {});
  // another lot on the plan carries a catalogue home: the plan's driveways are drawn at the house paving height
  const data = { ...base, authoredHomes: ['sfv1-pad-9'], trees: [] };
  const model = buildSiteModel(data, { keepParts: true, light: true });
  try {
    const mine = model.ground.approaches.filter(a => a.building === 'sfv1-pad-1');
    expect(mine.map(a => a.kind).sort()).toEqual(['apron', 'walk']);
    for (const a of mine) {
      const [x, y, z] = a.connection as [number, number, number];
      expect(z - model.groundAt(x, y)).toBeCloseTo(GROUND.homePavement, 3);
    }
  } finally { model.dispose(); }
});

it('on the single ground mesh ends the garage apron and front walk on the drawn top of the driveway they meet', () => {
  const elements = [
    rect('sfv1-lot-1', 'Lot 1', 'other', 0, 0, 55, 110),
    rect('sfv1-street-1', 'Street', 'circulation', -10, -30, 75, 26),
    rect('sfv1-pad-1', 'House 1 · provisional pad', 'building', 12, 25, 34, 40, { house: true, floors: 2, lotId: 'sfv1-lot-1' }),
    rect('sfv1-drive-1', 'Driveway', 'circulation', 30, -4, 12, 29, { kind: 'driveway', lotId: 'sfv1-lot-1' }),
  ];
  const base = buildMassingData(elements, {});
  // a survey that falls 3% toward the street, so the plan is graded and the mesh is used
  const slope = (_x: number, y: number) => 0.03 * y;
  const terrain = { heightAt: slope, outside: () => 0, zeroFt: 500, elevationFt: (x: number, y: number) => 500 + slope(x, y) / 0.3048, source: 'test', samples: 1, rangeFt: [0, 1] as [number, number] };
  const data = { ...base, authoredHomes: ['sfv1-pad-9'], trees: [], terrain };
  const model = buildSiteModel(data, { keepParts: true, light: true, groundMesh: true });
  try {
    expect(model.groundMesh).toBeTruthy();
    const mine = model.ground.approaches.filter(a => a.building === 'sfv1-pad-1');
    expect(mine.map(a => a.kind).sort()).toEqual(['apron', 'walk']);
    for (const a of mine) {
      const [x, y, z] = a.connection as [number, number, number];
      const [tx, ty] = a.threshold;
      const l = Math.hypot(x - tx, y - ty), bx = x + (x - tx) / l * 0.05, by = y + (y - ty) / l * 0.05;
      // no quarter-inch house paving over a lowered ground: the drive is the plan, and the slab ends on it
      if (model.groundMesh!.regions[model.groundMesh!.mesh.finishAt(bx, by)]?.paved) expect(Math.abs(z - model.groundAt(bx, by))).toBeLessThan(0.0254 / 16);
      else expect(Math.abs(z - model.groundAt(x, y))).toBeLessThan(0.0254 / 16);
    }
  } finally { model.dispose(); }
});
