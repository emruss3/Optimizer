import type { Element } from '../../engine/types';
import { reconcileUnitMix } from '../../features/site-plan/ui/unitMixReconcile';
import { UNIT_COLORS, UNIT_LABELS } from './unitLayout';

/** The schedule's count-weighted size for each type, in the order and colors of the plate. */
export function apartmentLegendRows(buildings: Element[]): Array<[string, string]> {
  const { rows } = reconcileUnitMix(buildings, null);
  return rows.filter(row => row.units > 0).map(({ type, units, sf, incompleteArea }) => {
    const size = !incompleteArea && sf > 0 && Number.isFinite(sf) ? ` · ${Math.round(sf / units).toLocaleString('en-US')} sq ft` : '';
    return [`${UNIT_LABELS[type] ?? type}${size}`, UNIT_COLORS[type] ?? '#E2E8F0'];
  });
}
