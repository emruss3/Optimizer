import { expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import ponder from '../../../../docs/audit/2026-12-10/grade-harness/plans/p659512-live-823c9300.json';
import { buildDrawingScene } from '../scene/buildScene';
import { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import { floorScheduleCheck } from '../render3d/floorSchedule';
import { apartmentFloorLinks } from './apartmentFloorLinks';

const scene = buildDrawingScene({ parcelId: '659512', schemeId: 'live:823c9300', elements: ponder.elements as unknown as Element[] })!;
const { ledger } = apartmentFitTakeoff(scene, 156)!;
const schedule = floorScheduleCheck(scene)!;
const buildingId = 'mfgen-bldg-3';
const id = buildingId + ':story:2';
const room = ledger.find(r => r.id === id)!;
const drawing = schedule.floors.find(f => f.buildingIds.includes(buildingId) && f.story === 2)!;

it('keeps two 16-home floors in different Ponder buildings distinct even when rows are reordered', () => {
  const links = apartmentFloorLinks([...ledger].reverse(), schedule, scene.buildings);
  expect(links.size).toBe(15);
  expect(ledger.filter(r => r.story === 2 && r.fitted === 16).map(r => links.get(r.id)))
    .toEqual(['mfgen-bldg-2', buildingId]);
});

it('withholds ambiguous, shared, unavailable and stale building targets', () => {
  const replace = (next: typeof drawing) => ({ ...schedule, floors: schedule.floors.map(f => f === drawing ? next : f) });
  for (const changed of [
    { ...schedule, floors: [...schedule.floors, drawing] },
    { ...schedule, floors: schedule.floors.filter(f => f !== drawing) },
    replace({ ...drawing, buildingIds: [buildingId, 'mfgen-bldg-2'] }),
    replace({ ...drawing, buildingIds: ['detached'] }),
    replace({ ...drawing, residentialStory: 1 }),
  ]) expect(apartmentFloorLinks(ledger, changed, scene.buildings).has(id)).toBe(false);
  expect(apartmentFloorLinks([...ledger, room], schedule, scene.buildings).has(id)).toBe(false);
  expect(apartmentFloorLinks([{ ...room, basis: 'unavailable' }], schedule, scene.buildings).has(id)).toBe(false);
  expect(apartmentFloorLinks(ledger, schedule, scene.buildings.filter(b => b.id !== buildingId)).has(id)).toBe(false);
  expect(apartmentFloorLinks(ledger, schedule, [...scene.buildings, ...scene.buildings]).size).toBe(0);
});
