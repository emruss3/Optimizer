/**
 * MF-6 stair density: fewest stairs that bring worst travel ≤ 250 ft.
 * Guards against the old jump-to-stairsSuggested path that put an end stair
 * on every bank of every U wing (+6 stairs / −5 homes on live 553602).
 */
import { describe, expect, it } from 'vitest';
import { computeFloorplate } from './unitLayout';
import podium553602 from '../../features/site-plan/render3d/__fixtures__/21st-ave-n-553602-podium.json';
import ponder659461 from '../../features/site-plan/render3d/__fixtures__/ponder-659461-buildings.json';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../../features/site-plan/api/generateMfPlan';
import { buildDrawingScene } from '../../features/site-plan/scene/buildScene';
import type { Element } from '../../engine/types';
import { residentialStoryCount } from '../../features/site-plan/render3d/unitStudy';

const FT = 0.3048;
const mix = [
  { type: '1br', count: 200, avgSqft: 700 },
  { type: '2br', count: 100, avgSqft: 1000 },
];

function plateOf(
  building: NonNullable<ReturnType<typeof buildDrawingScene>>['buildings'][number],
  enforce: boolean,
) {
  const footprint = building.polygons[0]![0]!;
  const metres = footprint.map(([x, y]) => [x * FT, y * FT]);
  const holes = building.polygons[0]!.slice(1).map(r => r.map(([x, y]) => [x * FT, y * FT]));
  const code = building.buildingCode ?? { exitStairs: 2, elevator: false };
  return computeFloorplate(
    metres,
    building.unitMix ?? undefined,
    residentialStoryCount(building),
    holes,
    building.apartmentBrief,
    enforce ? code : { ...code, enforceExitTravel: false },
  );
}

describe('MF-6 stair density (fewest to 250 ft)', () => {
  it('on a ~900 ft bar adds one mid-span stair, not a flood', () => {
    const ring = [[0, 0], [280, 0], [280, 20], [0, 20], [0, 0]];
    const off = computeFloorplate(ring, mix, 5, [], null, { exitStairs: 2, elevator: true, enforceExitTravel: false });
    const on = computeFloorplate(ring, mix, 5, [], null, { exitStairs: 2, elevator: true });
    const stairsOff = off.cores.filter(c => c.kind === 'stair').length;
    const stairsOn = on.cores.filter(c => c.kind === 'stair').length;
    expect(stairsOff).toBe(2);
    expect(stairsOn).toBe(3);
    expect(on.exitTravel!.measure!.worstTravelFt!).toBeLessThanOrEqual(250);
    expect(on.exitTravel!.homesCostOnPlate).toBeLessThanOrEqual(2);
  });

  it('on a large U adds mid-span extras only on the longest arm, keeps travel ≤ 250, and does not cost 5 homes', () => {
    // ~135 m arms — same order as the live 553602 courtyard plate.
    const U = [
      [0, 0], [135, 0], [135, 18], [18, 18], [18, 110], [135, 110], [135, 128], [0, 128], [0, 0],
    ];
    const off = computeFloorplate(U, mix, 5, [], null, { exitStairs: 2, elevator: true, enforceExitTravel: false });
    const on = computeFloorplate(U, mix, 5, [], null, { exitStairs: 2, elevator: true });
    const stairsOff = off.cores.filter(c => c.kind === 'stair').length;
    const stairsOn = on.cores.filter(c => c.kind === 'stair').length;
    const added = stairsOn - stairsOff;
    expect(stairsOff).toBeGreaterThanOrEqual(2);
    // Fewest: well under the old 6-extra flood; enough to meet the limit.
    expect(added).toBeGreaterThanOrEqual(0);
    expect(added).toBeLessThanOrEqual(3);
    expect(on.exitTravel?.measure?.worstTravelFt ?? Infinity).toBeLessThanOrEqual(250);
    expect(on.exitTravel!.homesCostOnPlate).toBeLessThanOrEqual(2);
  });

  it('reports before/after homes on 553602 and Ponder fixtures', () => {
    const { elements } = seedFamilyPlanToElements(podium553602.plan as unknown as SeedFamilyResponse);
    const scene553 = buildDrawingScene({ parcelId: podium553602.parcelId, schemeId: 'mf6-density', elements })!;
    const rows: Array<{ label: string; homesBefore: number; homesAfter: number; stairsBefore: number; stairsAfter: number; worstAfter: number | null }> = [];

    for (const [i, b] of scene553.buildings.entries()) {
      const before = plateOf(b, false);
      const after = plateOf(b, true);
      rows.push({
        label: `553602 bldg ${i + 1}`,
        homesBefore: before.units.length,
        homesAfter: after.units.length,
        stairsBefore: before.cores.filter(c => c.kind === 'stair').length,
        stairsAfter: after.cores.filter(c => c.kind === 'stair').length,
        worstAfter: after.exitTravel?.measure?.worstTravelFt ?? null,
      });
    }

    const scenePonder = buildDrawingScene({
      parcelId: ponder659461.parcelId,
      schemeId: 'mf6-density',
      elements: ponder659461.buildings as unknown as Element[],
    })!;
    for (const [i, b] of scenePonder.buildings.entries()) {
      const before = plateOf(b, false);
      const after = plateOf(b, true);
      rows.push({
        label: `659461 bldg ${i + 1}`,
        homesBefore: before.units.length,
        homesAfter: after.units.length,
        stairsBefore: before.cores.filter(c => c.kind === 'stair').length,
        stairsAfter: after.cores.filter(c => c.kind === 'stair').length,
        worstAfter: after.exitTravel?.measure?.worstTravelFt ?? null,
      });
    }

    // eslint-disable-next-line no-console
    console.log(JSON.stringify(rows));
    const site = rows.find(r => r.label.startsWith('553602'))!;
    expect(site.stairsAfter - site.stairsBefore).toBeLessThanOrEqual(2);
    expect(site.homesBefore - site.homesAfter).toBeLessThanOrEqual(2);
    if (site.worstAfter != null) expect(site.worstAfter).toBeLessThanOrEqual(250);
    for (const r of rows.filter(x => x.label.startsWith('659461'))) {
      expect(r.homesAfter).toBe(r.homesBefore);
      expect(r.stairsAfter).toBe(r.stairsBefore);
    }
  });
});
