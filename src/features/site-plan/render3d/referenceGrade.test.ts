import { describe, expect, it } from 'vitest';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { lanesReferenceBlock } from '../housing/theLanesRoute';
import { buildSiteModel } from './siteScene';
import { GROUND } from './groundLayers';
import type { RenderSlab } from '../ui/renderModel';
import { approachGeometry, extendApproachOnPaving } from './streetDetails';
import { gradeMassingSite, latticeHeight, type Terrain } from './terrain';

const terrain: Terrain = {
  heightAt: (x, y) => x * 0.04 - y * 0.02,
  elevationFt: (x, y) => 435 + (x * 0.04 - y * 0.02) / 0.3048,
  outside: () => 0, zeroFt: 435, source: 'interpolated proposed design', samples: 25, rangeFt: [432, 440],
};
const apron: NonNullable<RenderSlab['approach']> = {
  start: [0, 0], end: [0.28, 0], width: 3, threshold: 0.1, pavement: 0.3, kind: 'apron',
};
const walk: NonNullable<RenderSlab['approach']> = {
  start: [0, 0], end: [0.73, 0], width: 1.07, threshold: 0.3, pavement: 0.3, kind: 'walk',
};

describe('source-controlled reference grade', () => {
  it('keeps the proposed surface and seats a known garage threshold without running the grading solver', () => {
    const data = {
      referenceGrade: { terrain, garageFloorFt: { a: 437.5 } },
      polygons: [{ id: 'a', building: true, polygon: [[[2, 1, 0]]] }, { id: 'b', building: true, polygon: [[[5, 1, 0]]] }],
      slabs: [{ id: 'a', approach: apron }],
    } as unknown as MassingData;
    const grade = gradeMassingSite(data)!;
    expect(grade.terrain).toBe(terrain);
    expect(grade.grading).toBeNull();
    expect(grade.padList).toEqual([]);
    const padZ = grade.pads.get('a')!;
    expect(terrain.zeroFt + (padZ + apron.threshold) / 0.3048).toBeCloseTo(437.5, 5);
    expect(grade.pads.get('b')).toBeCloseTo(terrain.heightAt(5, 1));
    const gradeAt = (x: number, y: number) => latticeHeight(terrain, x, y, 6);
    const m = approachGeometry('a-apron', 'a', apron, padZ, gradeAt);
    expect(m.anchor.connection[2]).toBeCloseTo(gradeAt(...apron.end) + apron.pavement);
    expect(m.anchor.threshold[2]).toBeCloseTo(padZ + apron.threshold);
    m.concrete?.dispose();
    m.joints?.dispose();
  });

  it('extends into accepted paving, makes real steps with sufficient run, and stops before a gap', () => {
    const covered = (x: number, y: number) => Math.abs(y) <= 0.55 && x >= 0.6 && (x < 2.2 || x > 2.55);
    const long = extendApproachOnPaving(walk, covered, 2.2);
    expect(long.end[0]).toBeGreaterThan(1.8);
    expect(long.end[0]).toBeLessThan(2.2);
    expect(extendApproachOnPaving(walk, (_x, y) => Math.abs(y) < 0.1, 2.2)).toBe(walk);
    const m = approachGeometry('a-walk', 'a', long, 0.65, () => 0);
    expect(m.anchor.threshold[2]).toBeCloseTo(0.95);
    expect(m.anchor.connection[2]).toBeCloseTo(0.3);
    expect(m.joints).toBeNull(); // real risers, not scored concrete painted to look like stairs
    m.concrete?.dispose();
  });
});

it('omits speculative lot fences from the reference and still draws them for an ordinary scheme', async () => {
  const reference = await lanesReferenceBlock();
  const data = buildMassingData(reference.elements);
  const containsFence = (source: MassingData) => {
    const model = buildSiteModel(source, { keepParts: true, noContext: true, light: true });
    try {
      return model.parts.some(p => p.owner.startsWith('lot:') && p.slot === 'wood');
    } finally {
      model.dispose();
    }
  };
  expect(data.referenceGrade).toBeDefined();
  expect(containsFence(data)).toBe(false);
  const ungraded = {...data};
  delete ungraded.referenceGrade;
  expect(containsFence(ungraded)).toBe(true);
});

it('separates the reference sidewalk finish from its base without changing the grade', async () => {
  const reference = await lanesReferenceBlock();
  const data = buildMassingData(reference.elements);
  const walk = data.polygons.find(p => p.kind === 'walk' && p.id)!;
  const model = buildSiteModel(data, { keepParts: true, noContext: true, light: true });
  try {
    const parts = model.parts.filter(p => p.owner === `pavement:${walk.id}`);
    expect(parts.map(p => p.slot)).toEqual(['soil', 'concrete']);
    const surface = parts[1]!.geometry.getAttribute('position');
    expect(surface.count).toBeGreaterThan(0);
    let finish = -Infinity;
    for (let i = 0; i < surface.count; i++) {
      finish = Math.max(finish, surface.getZ(i) - model.groundAt(surface.getX(i), surface.getY(i)));
    }
    expect(finish).toBeCloseTo(GROUND.pavement, 3);
  } finally {
    model.dispose();
  }
});
