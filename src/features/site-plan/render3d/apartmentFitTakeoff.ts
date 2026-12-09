import { polygonArea } from '../scene/frame';
import type { DrawingScene } from '../scene/types';
import { makeGroundFloorStudy, makeUnitStudy, leasingBuildingId, scheduledHomes, type StudyPlate } from './unitStudy';

export type ApartmentFitMix = Record<string, number>;
export const APARTMENT_FIT_METHOD = 'ground-plus-repeated-typical-v1';

export interface ApartmentFitFloor {
  id: string;
  building: string;
  story: number;
  basis: 'typical-floor-repeat' | 'ground-floor' | 'unavailable';
  footprintSf: number;
  fittedModuleSf: number;
  mix: ApartmentFitMix;
  fitted: number;
  outlines: number;
  rejected: Record<string, number>;
}
const add = (mix: ApartmentFitMix, key: string, count: number) => { mix[key] = (mix[key] ?? 0) + count; };

/** Report the evidence the stack actually drew. A repeated typical plate is a sensitivity,
 * not a floor-by-floor allocation of the site program. */
export function apartmentFitTakeoff(scene: DrawingScene, planUnits: number) {
  const buildings = scene.buildings.filter(b => b.use === 'apartments');
  if (!buildings.length || !Number.isSafeInteger(planUnits) || planUnits <= 0) return null;
  const mix: ApartmentFitMix = {};
  const scheduled: ApartmentFitMix = {};
  const ledger: ApartmentFitFloor[] = [];
  const unavailableBuildings: string[] = [];
  let units = 0, outlines = 0;
  const leasingId = leasingBuildingId(buildings), siteHomes = scheduledHomes(buildings);
  for (const building of buildings) {
    for (const m of building.unitMix ?? []) {
      if (Number.isSafeInteger(m.count) && m.count > 0) add(scheduled, m.type, m.count);
    }
    const residential = Math.max(0, building.floors.value - building.parkingLevels);
    const typical = residential ? makeUnitStudy(building) : null;
    // the ground floor gives the homes nearest the elevators to the lobby, and in one building to the leasing office and
    // the resident amenity; the floors above repeat the typical plate
    const ground = residential ? makeGroundFloorStudy(building, { leasing: building.id === leasingId, siteHomes }) : null;
    const footprintSf = building.polygons.reduce((sum, rings) => sum + polygonArea(rings), 0);
    if (!(typical?.units.some(u => !!u.fit))) unavailableBuildings.push(building.tag || building.id);
    for (let index = 0; index < residential; index++) {
      const plate: StudyPlate | null = index === 0 && ground ? ground : typical;
      const fitted = plate?.units.filter(u => !!u.fit) ?? [];
      const perFloorMix: ApartmentFitMix = {};
      for (const unit of fitted) { add(perFloorMix, unit.type, 1); add(mix, unit.type, 1); }
      const rejected: Record<string, number> = {};
      for (const unit of plate?.units ?? []) if (!unit.fit) add(rejected, unit.reason ?? 'Room plan not verified', 1);
      const story = building.parkingLevels + index + 1;
      ledger.push({
        id: `${building.id}:story:${story}`, building: building.tag || building.id, story,
        basis: !plate ? 'unavailable' : plate === ground && ground !== typical ? 'ground-floor' : 'typical-floor-repeat', footprintSf,
        fittedModuleSf: fitted.reduce((sum, unit) => sum + polygonArea([unit.ring]), 0),
        mix: perFloorMix, fitted: fitted.length, outlines: plate?.units.length ?? 0, rejected,
      });
      units += fitted.length;
      outlines += plate?.units.length ?? 0;
    }
  }
  const counts = [...new Set([...Object.keys(scheduled), ...Object.keys(mix)])].map(type => ({
    type, scheduled: scheduled[type] ?? 0, fitted: mix[type] ?? 0,
  }));
  const scheduledTotal = Object.values(scheduled).reduce((sum, n) => sum + n, 0);
  return {
    units, outlines, mix, planUnits, scheduledTotal, counts, ledger, unavailableBuildings,
    programGap: planUnits - units,
    // Keep incomplete geometry visible, but never price more than the active site program allows.
    canPrice: !unavailableBuildings.length && units > 0 && units <= planUnits,
  };
}
