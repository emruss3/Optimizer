/**
 * MF-6 battery: homes / stairs / worst travel before (exit-count stairs only)
 * vs after (Table 1017.2 travel enforcement) on fixture parcels.
 */
import { describe, expect, it } from 'vitest';
import { computeFloorplate, measureFloorplateExitTravel } from './unitLayout';
import { exitAccessTravelLimits } from '../../features/site-plan/code/apartmentExitTravel';
import podium553602 from '../../features/site-plan/render3d/__fixtures__/21st-ave-n-553602-podium.json';
import ponder659461 from '../../features/site-plan/render3d/__fixtures__/ponder-659461-buildings.json';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../../features/site-plan/api/generateMfPlan';
import { buildDrawingScene } from '../../features/site-plan/scene/buildScene';
import type { Element } from '../../engine/types';
import { makeUnitStudy, residentialStoryCount } from '../../features/site-plan/render3d/unitStudy';
import { apartmentStudyEgress } from '../../features/site-plan/render3d/apartmentStudyEgress';

const FT = 0.3048;

function rowForBuilding(label: string, building: NonNullable<ReturnType<typeof buildDrawingScene>>['buildings'][number]) {
  const study = makeUnitStudy(building);
  if (!study) return null;
  const footprint = building.polygons[0]![0]!;
  const metres = footprint.map(([x, y]) => [x * FT, y * FT]);
  const holes = building.polygons[0]!.slice(1).map(r => r.map(([x, y]) => [x * FT, y * FT]));
  const floors = residentialStoryCount(building);
  const code = building.buildingCode ?? { exitStairs: 2, elevator: false };
  const before = computeFloorplate(
    metres,
    building.unitMix ?? undefined,
    floors,
    holes,
    building.apartmentBrief,
    { ...code, enforceExitTravel: false },
  );
  const after = computeFloorplate(
    metres,
    building.unitMix ?? undefined,
    floors,
    holes,
    building.apartmentBrief,
    code,
  );
  const limits = exitAccessTravelLimits('13');
  const beforeTravel = measureFloorplateExitTravel(before, limits);
  const afterTravel = after.exitTravel?.measure ?? measureFloorplateExitTravel(after, limits);
  const egress = apartmentStudyEgress(after.exitTravel ? { ...study, exitTravel: after.exitTravel } : study);
  const row = {
    label,
    homesBefore: before.units.length,
    homesAfter: after.units.length,
    homesDelta: after.units.length - before.units.length,
    stairsBefore: before.cores.filter(c => c.kind === 'stair').length,
    stairsAfter: after.cores.filter(c => c.kind === 'stair').length,
    stairsAdded: after.cores.filter(c => c.kind === 'stair').length - before.cores.filter(c => c.kind === 'stair').length,
    worstTravelBeforeFt: beforeTravel?.worstTravelFt == null ? null : Math.round(beforeTravel.worstTravelFt),
    worstTravelAfterFt: afterTravel?.worstTravelFt == null ? null : Math.round(afterTravel.worstTravelFt),
    withinAfter: afterTravel?.withinTravel ?? null,
    studyHomes: study.units.length,
    studyStairs: study.coreKinds.filter(k => k === 'stair').length,
    stackTravelFt: egress?.longestDoorToStairReservationFt == null ? null : Math.round(egress.longestDoorToStairReservationFt),
  };
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(row));
  return row;
}

describe('MF-6 battery delta (fixture plates)', () => {
  it('reports homes/stairs/travel before → after on 553602 and 659461', () => {
    const { elements } = seedFamilyPlanToElements(podium553602.plan as unknown as SeedFamilyResponse);
    const scene553 = buildDrawingScene({ parcelId: podium553602.parcelId, schemeId: 'mf6', elements })!;
    const rows = scene553.buildings.map((b, i) => rowForBuilding(`553602 1023 21st Ave N bldg ${i + 1}`, b)).filter(Boolean);

    const scenePonder = buildDrawingScene({
      parcelId: ponder659461.parcelId,
      schemeId: 'mf6',
      elements: ponder659461.buildings as unknown as Element[],
    })!;
    for (const [i, b] of scenePonder.buildings.entries()) {
      const row = rowForBuilding(`659461 468 Ponder Pl bldg ${i + 1}`, b);
      if (row) rows.push(row);
    }

    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const r of rows) {
      if (!r) continue;
      // No large unexpected home loss on the plate.
      expect(r.homesDelta).toBeGreaterThanOrEqual(-(Math.max(1, r.stairsAdded) + 2));
      if (r.stairsAdded > 0 && r.worstTravelAfterFt != null) {
        expect(r.worstTravelAfterFt).toBeLessThanOrEqual(250);
      }
    }
    const site = rows.find(r => r && r.label.startsWith('553602'));
    expect(site).toBeTruthy();
    expect(site!.stairsAdded).toBeGreaterThanOrEqual(1);
    expect(site!.worstTravelBeforeFt!).toBeGreaterThan(250);
    expect(site!.worstTravelAfterFt!).toBeLessThanOrEqual(250);
  });
});
