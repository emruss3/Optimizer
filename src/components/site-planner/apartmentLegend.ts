import type { Element } from '../../engine/types';
import { averageUnitSqft, reconcileUnitMix } from '../../features/site-plan/ui/unitMixReconcile';
import { UNIT_COLORS, UNIT_LABELS } from './unitLayout';

/** The schedule's count-weighted size for each type, in the order and colors of the plate. */
export function apartmentLegendRows(buildings: Element[]): Array<[string, string]> {
  const { rows } = reconcileUnitMix(buildings, null);
  return rows.filter(row => row.units > 0).map(row => {
    const { type } = row;
    const average = averageUnitSqft(row);
    const size = average == null ? '' : ` · ${Math.round(average).toLocaleString('en-US')} sq ft`;
    return [`${UNIT_LABELS[type] ?? type}${size}`, UNIT_COLORS[type] ?? '#E2E8F0'];
  });
}
