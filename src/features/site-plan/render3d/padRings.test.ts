import { describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { gradeMassingSite, within } from './terrain';

describe('the grading says which ring each pad was levelled on (owner, 12-10: "the grading plane and the 3d model need ot match")', () => {
  it('gives one ring per pad, in the plan\'s order, and the plan is level at the pad\'s height inside it', () => {
    const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
    const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
    const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
    const grade = gradeMassingSite(data)!;
    const rings = grade.padRings!;
    expect(rings.size).toBeGreaterThan(0);
    expect([...rings.keys()]).toEqual([...grade.pads.keys()]);
    let read = 0;
    for (const [id, ring] of rings) {
      expect(ring.length).toBeGreaterThanOrEqual(3);
      // the ring is the convex hull the pad was levelled on: every corner of the building's own outline lies in or on it
      const footprint = data.polygons.find(p => p.building && p.id === id)?.polygon[0] ?? [];
      const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
      for (const v of footprint) expect(within(cx + (v[0]! - cx) * 0.999, cy + (v[1]! - cy) * 0.999, ring)).toBe(true);
      // where no paving or walk lies over the pad, the plan there is the pad's level
      const paved = data.polygons.some(p => !p.building && (p.polygon[0]?.length ?? 0) >= 3 && within(cx, cy, p.polygon[0]!.map(v => [v[0]!, v[1]!] as [number, number])));
      if (paved) continue;
      expect(grade.terrain.heightAt(cx, cy)).toBeCloseTo(grade.pads.get(id)!, 6);
      read++;
    }
    expect(read).toBeGreaterThan(0);
  });
});
