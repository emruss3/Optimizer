import { polygonArea } from '../scene/frame';
import type { DrawingScene } from '../scene/types';
import { makeUnitStudy } from './unitStudy';

export type ApartmentFitMix = Record<string, number>;

export interface ApartmentFitFloor {
  id: string;
  building: string;
  story: number;
  basis: 'typical-floor-repeat' | 'unavailable';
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
  for (const building of buildings) {
    for (const m of building.unitMix ?? []) {
      if (Number.isSafeInteger(m.count) && m.count > 0) add(scheduled, m.type, m.count);
    }
    const residential = Math.max(0, building.floors.value - building.parkingLevels);
    const plate = residential ? makeUnitStudy(building) : null;
    const fitted = plate?.units.filter(u => !!u.fit) ?? [];
    if (!fitted.length) unavailableBuildings.push(building.tag || building.id);
    const perFloorMix: ApartmentFitMix = {};
    for (const unit of fitted) {
      add(perFloorMix, unit.type, 1);
      add(mix, unit.type, residential);
    }
    const rejected: Record<string, number> = {};
    for (const unit of plate?.units ?? []) {
      if (!unit.fit) add(rejected, unit.reason ?? 'Room plan not verified', 1);
    }
    const outlineCount = plate?.units.length ?? 0;
    const footprintSf = building.polygons.reduce((sum, rings) => sum + polygonArea(rings), 0);
    const fittedModuleSf = fitted.reduce((sum, unit) => sum + polygonArea([unit.ring]), 0);
    for (let index = 0; index < residential; index++) {
      const story = building.parkingLevels + index + 1;
      ledger.push({
        id: `${building.id}:story:${story}`, building: building.tag || building.id, story,
        basis: plate ? 'typical-floor-repeat' : 'unavailable', footprintSf, fittedModuleSf,
        mix: perFloorMix, fitted: fitted.length, outlines: outlineCount, rejected,
      });
    }
    units += fitted.length * residential;
    outlines += outlineCount * residential;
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
