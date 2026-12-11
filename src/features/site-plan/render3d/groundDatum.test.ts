import { beforeAll, describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { buildSiteModel } from './siteScene';
import { latticeHeight } from './terrain';
import { GROUND, GROUND_DATUM_M } from './groundLayers';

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

const IN = 0.0254;

describe('the 3D ground stands on the grading plan (grading audit, 12-10; owner: "the grading plane and the 3d model need ot match")', () => {
  it('the lawn lies an inch under the plan and paving a quarter inch over it: neither is lifted above floors and graded walks', () => {
    expect((GROUND.lotLawn - GROUND_DATUM_M) / IN).toBeCloseTo(-1, 1);
    expect((GROUND.parcelLawn - GROUND_DATUM_M) / IN).toBeLessThan(-1);
    const paving = (GROUND.homePavement - GROUND_DATUM_M) / IN;
    expect(paving).toBeGreaterThan(0);
    expect(paving).toBeLessThan(0.5);
  });

  it('on a graded apartment plan, on the ground it had before the single mesh, the parcel lawn is drawn below the plan, where it used to stand 5 in above it', () => {
    const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon);
    const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
    const data = buildMassingData(elements, { topo: capture.topo as ParcelTopo, parcelRing, contextRoads: [] });
    data.trees = [];
    const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh: false });
    try {
      const plan = model.grade!.terrain;
      const lawn = model.parts.filter(p => p.owner === 'site' && p.slot === 'grass');
      expect(lawn.length).toBeGreaterThan(0);
      const gaps: number[] = [];
      for (const p of lawn) {
        const a = p.geometry.getAttribute('position');
        for (let i = 0; i < a.count; i += 7) gaps.push(a.getZ(i) - latticeHeight(plan, a.getX(i), a.getY(i), 6));
      }
      gaps.sort((x, y) => x - y);
      const median = gaps[Math.floor(gaps.length / 2)]!;
      expect(gaps.length).toBeGreaterThan(200);
      // the parcel lawn's own lift, on the plan lowered by the datum: 1.8 in under the plan
      expect(median / IN).toBeCloseTo((GROUND.parcelLawn - GROUND_DATUM_M) / IN, 1);
      expect(median).toBeLessThan(0);
    } finally { model.dispose(); }
  });

  it('with the single ground mesh the parcel lawn is the plan itself: nothing is lowered or lifted', () => {
    const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
    const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
    const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
    data.trees = [];
    const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh: true });
    try {
      expect(model.groundMesh).toBeTruthy();
      const plan = model.grade!.terrain;
      const lawn = model.parts.filter(p => p.owner === 'site' && p.slot === 'grass');
      expect(lawn.length).toBeGreaterThan(0);
      const gaps: number[] = [];
      for (const p of lawn) {
        const a = p.geometry.getAttribute('position');
        for (let i = 0; i < a.count; i += 7) gaps.push(a.getZ(i) - plan.heightAt(a.getX(i), a.getY(i)));
      }
      gaps.sort((x, y) => x - y);
      expect(gaps.length).toBeGreaterThan(200);
      expect(Math.abs(gaps[Math.floor(gaps.length / 2)]!) / IN).toBeLessThan(1 / 16);
    } finally { model.dispose(); }
  });
});
