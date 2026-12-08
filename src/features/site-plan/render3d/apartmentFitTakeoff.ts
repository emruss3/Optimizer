import type { DrawingScene } from '../scene/types';
import { makeUnitStudy, residentialStoryCount } from './unitStudy';

export type ApartmentFitMix = Record<string, number>;

/** A typical-floor sensitivity from precisely the room fits shown in the stack.
 * Unfitted outlines, back-of-house rooms and parking floors earn no units. */
export function apartmentFitTakeoff(scene: DrawingScene, planUnits: number) {
  const buildings = scene.buildings.filter(b => b.use === 'apartments');
  if (!buildings.length || !Number.isSafeInteger(planUnits) || planUnits <= 0) return null;
  const mix: ApartmentFitMix = {};
  let units = 0, outlines = 0, completeCoverage = true;
  for (const building of buildings) {
    const floors = residentialStoryCount(building);
    const plate = makeUnitStudy(building);
    if (!plate?.units.some(u => u.fit) || building.floors.value <= building.parkingLevels) completeCoverage = false;
    for (const unit of plate?.units ?? []) {
      outlines += floors;
      if (!unit.fit) continue;
      units += floors;
      mix[unit.type] = (mix[unit.type] ?? 0) + floors;
    }
  }
  return {
    units, outlines, mix,
    // Do not introduce more density than the active site scheme allows.
    canPrice: completeCoverage && units > 0 && units <= planUnits,
  };
}
