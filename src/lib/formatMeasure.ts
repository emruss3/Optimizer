/**
 * A measurement with its unit, or a plain "Not recorded" when it is missing (map-to-underwriting brief, scope 4: Full
 * Analysis printed "N/A ft" and "N/A%"). Zero is a value; null, undefined, empty and non-numbers are missing.
 */
export const NOT_RECORDED = 'Not recorded';

export function measure(value: unknown, unit: '' | 'ft' | '%' | 'DU/acre' | 'acres' | 'SF' = '', digits = 2): string {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return NOT_RECORDED;
  const text = n.toLocaleString(undefined, { maximumFractionDigits: digits });
  if (!unit) return text;
  return unit === '%' ? `${text}%` : `${text} ${unit}`;
}

/** The first value that is recorded, for fields that come from either the parcel or its zoning record */
export function firstRecorded(...values: unknown[]): unknown {
  return values.find(v => v != null && v !== '' && !(typeof v === 'number' && !Number.isFinite(v)));
}
