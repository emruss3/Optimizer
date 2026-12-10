import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { buildSiteModel, groundMeshOn } from './siteScene';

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
afterEach(() => vi.unstubAllEnvs());

describe('the ground is measured where it is built, before it is rebuilt as one mesh (owner, 12-10: "the grading plane and the 3d model need ot match")', () => {
  it('counts every triangle that is kept, by kind, and times the laying and the cutting', () => {
    const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
    const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
    const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
    data.trees = [];
    const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    try {
      const stats = model.groundStats;
      const kept: Record<string, number> = {};
      for (const p of model.parts) {
        const kind = `${p.owner.split(':')[0]}|${p.slot}`;
        kept[kind] = (kept[kind] ?? 0) + (p.geometry.index ?? p.geometry.getAttribute('position')).count / 3;
      }
      expect(model.parts.length).toBeGreaterThan(20);
      expect(stats.triangles).toEqual(kept);
      expect(stats.triangles['site|grass']).toBeGreaterThan(100);
      // this plan is graded, so its parts are laid on the ground; whether anything is cut depends on the plan
      expect(Number.isFinite(stats.layMs) && stats.layMs > 0).toBe(true);
      expect(Number.isFinite(stats.cutMs) && stats.cutMs >= 0).toBe(true);
      expect(stats.fallbacks).toBe(0);
      expect(stats.mesh).toBeUndefined();
    } finally { model.dispose(); }
  });

  it('the single ground mesh is off unless it is asked for', () => {
    vi.stubEnv('GROUND_MESH', '');
    vi.stubEnv('VITE_GROUND_MESH', '');
    expect(groundMeshOn({})).toBe(false);
    expect(groundMeshOn({ groundMesh: true })).toBe(true);
    vi.stubEnv('GROUND_MESH', '1');
    expect(groundMeshOn({})).toBe(true);
    // the option wins over the environment, so one test can build both ways
    expect(groundMeshOn({ groundMesh: false })).toBe(false);
  });
});
