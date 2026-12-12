import { describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import type { Element } from '../../../engine/types';
import { reconcileApartments } from '../api/apartmentReconciliation';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import podium from '../render3d/__fixtures__/21st-ave-n-553602-podium.json';
import ponder from '../render3d/__fixtures__/ponder-659461-floor-schedule.json';
import { apartmentFloorEvidenceId, createPublicationReceipt } from '../finance/publishScenario';
import { APARTMENT_FIT_METHOD, apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import { floorScheduleCheck } from '../render3d/floorSchedule';
import { buildDrawingScene } from '../scene/buildScene';
import { ringIn3857 } from '../ui/parcelRing';
import { PRICED_553602 } from './__fixtures__/pricedAnswer553602';

// These are the stored plans, including the older 310-home podium, not the current engine maximum.
describe.each([
  { parcelId: '553602', homes: 310, drawn: 299, building: 'A', story: 6, typical: 62 },
  { parcelId: '659461', homes: 101, drawn: 95, building: 'B', story: 3, typical: 13 },
])('NUM-12 apartment floor identities on $parcelId', ({ parcelId, homes, drawn, building, story, typical }) => {
  it('distinguishes a legitimate repeated layout from a duplicated story with identical totals and bedroom mix', () => {
    const elements = parcelId === '553602' ? seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse, {
      parcelRing: ringIn3857(podium.parcelGeometry as Polygon | MultiPolygon)!,
    }).elements : ponder.elements as unknown as Element[];
    const scene = buildDrawingScene({ parcelId, schemeId: 'floor-schedule', elements })!;
    const floors = floorScheduleCheck(scene)!;
    const fit = apartmentFitTakeoff(scene, homes)!;
    const planMix = Object.fromEntries(floors.types.map(row => [row.type, row.scheduled]));
    const price = parcelId === '553602' ? PRICED_553602 : null;
    const compare = (ledger: typeof fit.ledger) => reconcileApartments({ homes, planMix, floors, price, fit: { ...fit, ledger } });
    const clean = compare(fit.ledger);
    expect(clean.note).toContain(`${drawn} homes against ${homes} in the plan`);
    expect(clean.note).not.toMatch(/repeat|omit|no entry/);
    const earlier = fit.ledger.find(row => row.building === building && row.story === story - 1)!;
    const later = fit.ledger.find(row => row.building === building && row.story === story)!;
    expect(earlier.id).not.toBe(later.id);
    expect(earlier.fitted).toBe(typical);
    expect(later).toMatchObject({ fitted: typical, outlines: earlier.outlines, mix: earlier.mix });
    const duplicated = fit.ledger.map(row => row === later ? earlier : row);
    const duplicate = compare(duplicated);
    expect(apartmentFloorEvidenceId(APARTMENT_FIT_METHOD, floors, { ...fit, ledger: duplicated }))
      .not.toBe(apartmentFloorEvidenceId(APARTMENT_FIT_METHOD, floors, fit));
    expect(duplicate.details).toContain(`repeat building ${building}, floor ${story - 1}`);
    expect(duplicate.details).toContain(`omit building ${building}, floor ${story}`);
    expect(duplicate.note).toContain(`${drawn} homes against ${homes} in the plan`);
    if (price) expect(duplicate.note).toContain('Pricing uses 349 homes against 310 in the plan');
  });
});

describe('apartment publication evidence on the stored 310-home podium', () => {
  const { elements, metrics } = seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse, {
    parcelRing: ringIn3857(podium.parcelGeometry as Polygon | MultiPolygon)!,
  });
  const sceneOf = (els: Element[]) => buildDrawingScene({ parcelId: '553602', schemeId: 'floor-schedule', elements: els,
    schedule: { units: metrics?.totalUnits ?? null, stalls: metrics?.stallsDrawn ?? metrics?.stallsProvided ?? null, status: metrics?.parkingStatus ?? null } })!;
  const scene = sceneOf(elements);
  const schedule = floorScheduleCheck(scene)!;
  const fit = apartmentFitTakeoff(scene, 310)!;
  type FloorInputs = Parameters<typeof apartmentFloorEvidenceId>;
  const receipt = (floors: FloorInputs[1], rooms: FloorInputs[2]) => createPublicationReceipt({
    parcelId: '553602', revision: scene.identity.planRevision, optionId: null, product: 'mf', modelVersion: 'test', scenario: 'Base case',
    takeoff: { units: 310, stalls: 353, gsf: 306033 }, floorEvidenceId: apartmentFloorEvidenceId(APARTMENT_FIT_METHOD, floors, rooms),
  }, { purchasePrice: 12000000 });
  const original = receipt(schedule, fit);

  it('is stable across a round trip, row order and bedroom key order', () => {
    expect(receipt(JSON.parse(JSON.stringify(schedule)), JSON.parse(JSON.stringify(fit)))).toEqual(original);
    const shuffled = { ...schedule, types: [...schedule.types].reverse(), floors: [...schedule.floors].reverse() };
    const ledger = [...fit.ledger].reverse().map(row => ({ ...row, mix: Object.fromEntries(Object.entries(row.mix).reverse()) }));
    expect(receipt(shuffled, { ...fit, ledger })).toEqual(original);
  });

  it('keeps omitted floor arrays distinct from empty lists and complete evidence without changing assumptions', () => {
    const receipts = [original, receipt({ ...schedule, floors: undefined }, fit), receipt(schedule, { ...fit, ledger: undefined }),
      receipt({ ...schedule, floors: [] }, fit), receipt(schedule, { ...fit, ledger: [] })];
    expect(new Set(receipts.map(r => r.runId)).size).toBe(receipts.length);
    expect(new Set(receipts.map(r => r.assumptionsHash)).size).toBe(1);
    expect(receipt(schedule, fit)).toEqual(original);
  });

  it('changes the publication receipt after redistributing fits, drawing changes or missing proof at unchanged totals', () => {
    const ledger = fit.ledger.map((row, index) => ({ ...row, fitted: row.fitted + (index === 0 ? 1 : index === 1 ? -1 : 0) }));
    expect(ledger.reduce((sum, row) => sum + row.fitted, 0)).toBe(fit.units);
    const floors = schedule.floors.map((row, index) => index ? row : { ...row, buildingIds: ['other'] });
    for (const next of [receipt(schedule, { ...fit, ledger }), receipt({ ...schedule, floors }, fit),
      receipt(schedule, null), receipt(null, fit), receipt(null, null)]) {
      expect(next.runId).not.toBe(original.runId);
      expect(next.floorEvidenceId).not.toBe(original.floorEvidenceId);
      expect(next.assumptionsHash).toBe(original.assumptionsHash);
      expect(next.takeoff).toEqual(original.takeoff);
    }
  });

  it('distinguishes five and four residential levels without changing the saved scenario key', () => {
    const changed = sceneOf(elements.map(e => e.properties?.overGarage === true
      ? { ...e, properties: { ...e.properties, residentialLevels: 4 } } : e));
    const rooms = apartmentFitTakeoff(changed, 310)!;
    expect(changed.identity.planRevision).toBe(scene.identity.planRevision);
    expect([fit.units, rooms.units]).toEqual([299, 229]);
    const next = receipt(floorScheduleCheck(changed), rooms);
    expect(next.runId).not.toBe(original.runId);
    expect(next.assumptionsHash).toBe(original.assumptionsHash);
  });
});
