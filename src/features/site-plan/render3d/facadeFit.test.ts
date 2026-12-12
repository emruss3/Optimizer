/** Site audit 12-10, MF-1: on 1023 21st Ave N the fit study passed 78 of 310 homes. The podium ring has 43 points,
 *  edges of 0.1 to 0.5 ft and walls a degree or two off square; the plate was laid out in one frame taken from one
 *  wall, and a home's outside wall could move 1.5 in at most, so 44 of every 60 outlines on an upper floor poked
 *  through the facade or stood off it, and 63% of each floor was unassigned. Each arm now stands on its own walls and
 *  a home's outside wall goes to the real facade. Fixture: plan revision fa40af98 (310 homes), the audited one. */
import { describe, expect, it } from 'vitest';
import clipping from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { DEFAULT_INTERIOR_RULES, type HomeType } from '../../../components/site-planner/interiorRules';
import podium from './__fixtures__/21st-ave-n-553602-podium.json';
import ponder from './__fixtures__/ponder-659461-buildings.json';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildDrawingScene } from '../scene/buildScene';
import { polygonArea } from '../scene/frame';
import { apartmentFitTakeoff } from './apartmentFitTakeoff';
import { apartmentFloorArea } from './apartmentFloorArea';
import { makeUnitStudy } from './unitStudy';

const planHomes = (scene: NonNullable<ReturnType<typeof buildDrawingScene>>) =>
  scene.buildings.reduce((t, b) => t + (b.unitMix ?? []).reduce((s, m) => s + m.count, 0), 0);

describe('floor plates fit the real facade (MF-1)', () => {
  const { elements } = seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse);
  const scene = buildDrawingScene({ parcelId: podium.parcelId, schemeId: 'test', elements })!;
  const building = scene.buildings.find(b => makeUnitStudy(b))!;
  const study = makeUnitStudy(building)!;

  it('fits every outline of a typical floor on 1023 21st Ave N (16 of 60 before)', () => {
    expect(building.polygons[0]![0]!.length).toBeGreaterThan(40);
    expect(study.units.filter(u => !u.fit).map(u => [u.key, u.type, u.reason])).toEqual([]);
    // MF-6 density: mid-span travel stairs on needy bars only — 62 homes, 4 stairs, 0 homes cost.
    expect(study.units).toHaveLength(62);
    expect(study.coreKinds.filter(k => k === 'stair')).toHaveLength(4);
    expect(study.exitTravel?.homesCostOnPlate).toBe(0);
    const fit = apartmentFitTakeoff(scene, planHomes(scene))!;
    const typical = fit.ledger.filter(f => f.basis === 'typical-floor-repeat');
    expect(typical.length).toBeGreaterThan(0);
    for (const floor of typical) {
      expect(floor.outlines - floor.fitted).toBeLessThanOrEqual(1);
      expect(floor.fitted).toBeGreaterThanOrEqual(59);
    }
    // 78 of 310 before MF-1. Density fix restores the 299 drawn (was 294 when travel cost 1 home/floor).
    expect(planHomes(scene)).toBe(310);
    expect(fit.units).toBe(299);
    expect(fit.outlines).toBe(299);
  });

  it('leaves less of the floor unassigned than its corridors and cores take (63% before)', () => {
    const area = apartmentFloorArea(study, 'typical')!;
    expect(Math.round(area.grossSf)).toBe(61211);
    expect(area.unassignedSf).toBeLessThan(area.categories.corridor + area.categories.core);
    expect(area.unassignedSf / area.grossSf).toBeLessThan(0.02);
    // nothing drawn on the floor pokes through the facade or overlaps its neighbour
    expect(area.issues.filter(i => i.areaSf != null).map(i => [i.id, i.reason])).toEqual([]);
  });

  it('passes no home that pokes outside the footprint, and trims none below its template', () => {
    const footprint = building.polygons as unknown as Parameters<typeof clipping.difference>[1];
    for (const u of study.units) {
      const outside = clipping.difference([u.ring] as Parameters<typeof clipping.difference>[0], footprint)
        .reduce((t, p) => t + polygonArea(p as unknown as Parameters<typeof polygonArea>[0]), 0);
      expect(outside).toBeLessThan(0.01);
      expect(u.fit!.depth).toBeGreaterThanOrEqual(DEFAULT_INTERIOR_RULES.templateMinDepthFt[u.type as HomeType]);
      // the wall moved a few inches to the facade, not feet
      expect(u.fit!.facadeInsetFt).toBeLessThan(1);
    }
  });

  it('leaves the square plates of 468 Ponder Pl as they were: 95 of 95, the same floor area in homes', () => {
    const square = buildDrawingScene({ parcelId: ponder.parcelId, schemeId: 'test', elements: ponder.buildings as unknown as Element[] })!;
    const fit = apartmentFitTakeoff(square, planHomes(square))!;
    expect(planHomes(square)).toBe(101);
    expect([fit.units, fit.outlines]).toEqual([95, 95]);
    // sq ft of fitted homes a floor, as before the change: building 1's ground and upper floors, then building 2's
    expect(fit.ledger.map(f => [f.fitted, Math.round(f.fittedModuleSf)])).toEqual([[16, 13443], [20, 16548], [20, 16548], [13, 10629], [13, 10629], [13, 10629]]);
    for (const b of square.buildings) {
      const plate = makeUnitStudy(b)!;
      // a wall already on the facade stays there
      expect(plate.units.every(u => (u.fit?.facadeInsetFt ?? 1) <= 1 / 32)).toBe(true);
      expect(apartmentFloorArea(plate, 'typical')!.unassignedSf).toBeLessThan(1);
    }
  });
});
