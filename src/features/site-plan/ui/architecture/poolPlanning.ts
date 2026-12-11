import polygonClipping from 'polygon-clipping';
import type { Element } from '../../../../engine/types';
import { METERS_PER_FOOT } from '../../../../engine/units';
import { createGroundFrame, polygonArea } from '../../scene/frame';
import { buildingHeight } from '../../scene/heights';
import { outdoorAmenityKind } from '../../scene/outdoorAmenity';
import { fitPool, type PoolFit } from './pool';

export const poolReserved = (el: Element): boolean => el.type === 'building' && el.properties?.use === 'amenity'
  && outdoorAmenityKind(el.name, el.properties?.outdoor, el.properties?.outdoorUse) === 'pool';

const DRAWABLE = new Set(['building', 'parking-bay', 'parking', 'parking-aisle', 'circulation', 'road', 'greenspace']);
export const massingDrawable = (e: Element): boolean => DRAWABLE.has(e.type) && (e.geometry?.coordinates?.[0]?.length ?? 0) >= 4;

export function massingFrame(elements: Element[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of elements) for (const ring of el.geometry.coordinates) for (const [x, y] of ring) {
    if (x == null || y == null) continue;
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY, frame: createGroundFrame((minX + maxX) / 2, (minY + maxY) / 2) };
}

export interface PoolAssessment {
  id: string;
  status: 'included' | 'does-not-fit';
  support: 'grade' | 'garage-deck' | 'unresolved';
  garageId: string | null;
  deckElevationFt: number;
  fit: PoolFit | null;
  reservationSqFt: number | null;
  reason: string | null;
}

const garageLevels = (garage: Element) => Math.max(1, Math.round(Number(garage.properties?.levels) || 1));
const deckHeightFt = (garage: Element) => buildingHeight('apartments', garageLevels(garage)).aboveGradeFt;

/** A single assessment supplies the status and the actual 3D basin fit.
 * No partially supported deck is reassigned to grade or clipped silently. */
export function assessPools(elements: Element[], project?: (p: number[]) => number[]): PoolAssessment[] {
  const candidates = elements.filter(poolReserved);
  if (!candidates.length) return [];
  const drawable = elements.filter(massingDrawable);
  const frame = !project && drawable.length ? massingFrame(drawable).frame : null;
  const local = project ?? ((p: number[]) => frame?.toMeters(p) ?? p);
  const rings = (el: Element) => (el.geometry?.coordinates ?? []).map(r => r.map(local)) as polygonClipping.Polygon;
  const garages = drawable.filter(e => e.type === 'parking' && e.properties?.structured === true).map(e => ({ element: e, polygon: rings(e) }));
  const buildings = drawable.filter(e => e.type === 'building' && e.properties?.use !== 'amenity').map(e => rings(e));
  const gradeCourts = drawable.filter(e => e.type === 'greenspace' && e.properties?.atGrade === true).map(e => rings(e));
  const area = (p: polygonClipping.MultiPolygon) => p.reduce((sum, r) => sum + polygonArea(r), 0);
  return candidates.map(el => {
    const pad = rings(el);
    const base: PoolAssessment = { id: el.id, status: 'does-not-fit', support: 'unresolved', garageId: null, deckElevationFt: 0, fit: null, reservationSqFt: null, reason: null };
    const reject = (reason: string) => ({ ...base, reason });
    try {
      if (!massingDrawable(el) || polygonArea(pad) <= 0.01) return reject('The pool reservation has no usable boundary.');
      base.reservationSqFt = Math.round(polygonArea(pad) / METERS_PER_FOOT ** 2);
      const support = el.properties?.poolLevel === 'grade' || el.properties?.atGrade === true ? 'grade'
        : el.properties?.poolLevel === 'garage-deck' ? 'garage-deck' : null;
      // a pool at grade wholly inside an at-grade courtyard stands over the garage's level below grade, not on its deck
      // (an inset podium: 1023 21st Ave N, 12-09); the garage under that courtyard is no conflict
      const inGradeCourt = support === 'grade' && gradeCourts.some(c => area(polygonClipping.difference(pad, c)) <= 0.0001);
      const touches = inGradeCourt ? [] : garages.filter(g => area(polygonClipping.intersection(pad, g.polygon)) > 0.0001);
      const garageId = typeof el.properties?.poolGarageId === 'string' ? el.properties.poolGarageId : null;
      if ((support === 'grade' && (touches.length || garageId)) || touches.length > 1)
        return reject('Pool support conflicts with the garage footprint.');
      const garage = touches[0];
      if (garage && area(polygonClipping.difference(pad, garage.polygon)) > 0.0001)
        return reject('Pool reservation crosses the garage edge. Refit it wholly on the deck or move it clear of the garage.');
      if ((support === 'garage-deck' || garageId) && (!garage || (garageId && garage.element.id !== garageId)))
        return reject('The specified garage deck does not support the pool reservation.');
      const fit = el.properties?.poolDeckSizing === 'podium-furnished-fit'
        ? fitPool(pad, true) ?? fitPool(pad) : fitPool(pad);
      if (garage) {
        base.support = 'garage-deck';
        base.garageId = garage.element.id;
        base.deckElevationFt = deckHeightFt(garage.element);
      } else {
        base.support = 'grade';
      }
      if (buildings.some(footprint => area(polygonClipping.intersection(pad, footprint)) > 0.0001))
        return reject('Pool reservation overlaps a building footprint.');
      if (!fit) return { ...base, reason: 'Not enough clear room for a basin and surrounding deck.' };
      return { ...base, status: 'included', fit };
    } catch {
      return reject('The reservation or its supporting geometry could not be checked.');
    }
  });
}

export const poolWaterSf = (fit: PoolFit): number => Math.round(fit.w * fit.d / METERS_PER_FOOT ** 2);
