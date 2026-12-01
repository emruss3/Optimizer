/**
 * The map's area filter and the one summary of what the map is restricting (map-to-underwriting brief, 12-01, scope 4).
 *
 * Before: three presets named "All Parcels (0+ sqft)", "Large Only (5k+ sqft)" and "Huge Only (20k+ sqft)". 20,000 SF is
 * less than half an acre, so "huge" misled. The presets also said "All Parcels" while the legend hid every class but
 * one.
 *
 * Now: presets "Any size", "5,000+ SF" and "20,000+ SF", plus a custom minimum and maximum in SF or acres. The map's
 * filter bar (ActiveFilters) lists the area, the zoning districts and the hidden legend classes together, with one Clear all.
 */
export const SF_PER_ACRE = 43560;

/** Lot area bounds in square feet; null is unbounded */
export interface AreaRange { minSf: number | null; maxSf: number | null }
export const ANY_AREA: AreaRange = { minSf: null, maxSf: null };

export const AREA_PRESETS: ReadonlyArray<{ id: string; label: string; range: AreaRange }> = [
  { id: 'any', label: 'Any size', range: ANY_AREA },
  { id: '5k', label: '5,000+ SF', range: { minSf: 5000, maxSf: null } },
  { id: '20k', label: '20,000+ SF', range: { minSf: 20000, maxSf: null } },
];

/** The preset this range is, or null for a custom range */
export function presetOf(r: AreaRange): string | null {
  return AREA_PRESETS.find(p => p.range.minSf === r.minSf && p.range.maxSf === r.maxSf)?.id ?? null;
}

export type AreaUnit = 'sf' | 'ac';
export function toSf(value: number | null, unit: AreaUnit): number | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  return unit === 'ac' ? Math.round(value * SF_PER_ACRE) : Math.round(value);
}
export function fromSf(sf: number | null, unit: AreaUnit): number | null {
  if (sf == null) return null;
  return unit === 'ac' ? Math.round((sf / SF_PER_ACRE) * 100) / 100 : sf;
}

/** A Mapbox filter for the range (true when unbounded) */
export function areaFilterExpr(r: AreaRange): unknown[] | true {
  const area = ['to-number', ['get', 'sqft']];
  const parts: unknown[] = [];
  if (r.minSf != null && r.minSf > 0) parts.push(['>=', area, r.minSf]);
  if (r.maxSf != null) parts.push(['<=', area, r.maxSf]);
  if (!parts.length) return true;
  return parts.length === 1 ? (parts[0] as unknown[]) : ['all', ...parts];
}

const fmtArea = (sf: number) => (sf >= SF_PER_ACRE ? `${(sf / SF_PER_ACRE).toLocaleString(undefined, { maximumFractionDigits: 2 })} ac` : `${sf.toLocaleString()} SF`);
export function describeArea(r: AreaRange): string | null {
  const { minSf: lo, maxSf: hi } = r;
  if ((lo == null || lo <= 0) && hi == null) return null;
  if (lo != null && lo > 0 && hi != null) return `Area ${fmtArea(lo)} to ${fmtArea(hi)}`;
  if (hi != null) return `Area up to ${fmtArea(hi)}`;
  return `Area ${fmtArea(lo as number)} or more`;
}
