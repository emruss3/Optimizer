import type { ApartmentFitFloor } from '../render3d/apartmentFitTakeoff';
import type { FloorScheduleCheck } from '../render3d/floorSchedule';
import type { SceneBuilding } from '../scene/types';

/** A ledger story is a physical floor, including any podium below. Never pick a bar
 * from a grouped row, guess by a repeated unit count or fall back to the first floor. */
export function apartmentFloorLinks(
  ledger: ApartmentFitFloor[], schedule: FloorScheduleCheck, buildings: SceneBuilding[],
): Map<string, string> {
  const links = new Map<string, string>();
  for (const row of ledger) {
    if (row.basis === 'unavailable' || !Number.isSafeInteger(row.story) || row.story < 1) continue;
    const matches = buildings.filter(b => row.id === `${b.id}:story:${row.story}`);
    const b = matches[0];
    if (matches.length !== 1 || !b?.id || b.use !== 'apartments' || (b.tag || b.id) !== row.building
      || row.story <= b.parkingLevels || row.story > b.floors.value) continue;
    if (ledger.filter(r => r.id === row.id || (r.story === row.story && r.building === row.building)).length !== 1) continue;
    const floors = schedule.floors.filter(f => f.story === row.story && (f.building === row.building || f.buildingIds.includes(b.id)));
    const floor = floors[0];
    if (floors.length !== 1 || !floor || floor.buildingIds.length !== 1 || floor.buildingIds[0] !== b.id
      || floor.building !== row.building || floor.residentialStory !== row.story - b.parkingLevels) continue;
    links.set(row.id, b.id);
  }
  return links;
}
