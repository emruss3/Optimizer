/**
 * The schedule's unit table and parking figures (TabulationPanel), as plain functions the tie-out tests read (NUM-9):
 * the per-type "Pkg req" column, the Stalls line, the Ratio and the receipt that says where the requirement comes from.
 */
import type { Element, SiteMetrics } from '../../../engine/types';
import { PARKING_RATIO_DEFAULTS, type UnitMixEntry } from '../../../engine/model';
import { parkingCounts, parkingDrawnTotal, requiredText } from './parkingCounts';
import { requiredByCode } from '../api/parkingRequired';

const TYPE_LABELS: Record<UnitMixEntry['type'], string> = {
  studio: 'Studio',
  '1br': '1 Bed',
  '2br': '2 Bed',
  '3br': '3 Bed',
  townhome: 'Townhome',
};

export interface TabulationRow {
  label: string;
  units: number;
  pct: number;
  avgSqft: number;
  pkgReq: number;
  monthlyRentPerSqFt?: number;
  /** homes the plan counts that the unit mix gives no type */
  untyped?: boolean;
}

export function tabulationRows(buildings: Element[], metrics: SiteMetrics | null): { rows: TabulationRow[]; mixOverNote: string | null } {
  let mixOverNote: string | null = null;
  const byType = new Map<UnitMixEntry['type'], { units: number; sf: number }>();
  for (const b of buildings) {
    const mix = (b.properties?.unitMix as UnitMixEntry[] | undefined) ?? [];
    for (const e of mix) {
      const cur = byType.get(e.type) ?? { units: 0, sf: 0 };
      cur.units += e.count;
      cur.sf += e.count * e.avgSqft;
      byType.set(e.type, cur);
    }
  }
  let total = [...byType.values()].reduce((s, v) => s + v.units, 0);
  if (total === 0) return { rows: [], mixOverNote: null };

  // The plan's count against the mix (audit 11-26, 535 Main St: 131 over
  // 129): the difference is its own row, not two invented homes in the
  // largest type, so the total still matches the headline.
  const kpiTotal = metrics?.totalUnits;
  const residual = kpiTotal != null && kpiTotal > 0 ? Math.round(kpiTotal) - total : 0;
  if (residual > 0) total += residual;
  // A detached house rides the 'townhome' mix slot (the mix has no house
  // type); on a sheet of houses only, the row says what it is — the single
  // house on 0 Riverfront Dr was tabulated as a "Townhome" (2026-11-04).
  const allHouses = buildings.length > 0 && buildings.every(b => b.properties?.house === true || b.properties?.singleFamilyHouse === true);
  const rows = (Object.keys(TYPE_LABELS) as UnitMixEntry['type'][])
    .filter(t => byType.has(t))
    .map(t => {
      const v = byType.get(t)!;
      const ratio = PARKING_RATIO_DEFAULTS[t];
      return {
        label: allHouses && t === 'townhome' ? (v.units === 1 ? 'Single-family house' : 'Single-family houses') : TYPE_LABELS[t],
        units: v.units,
        pct: (v.units / total) * 100,
        avgSqft: v.units ? v.sf / v.units : 0,
        pkgReq: Math.ceil(v.units * ratio),
        monthlyRentPerSqFt: metrics?.apartmentProgram?.monthlyRentPerSqFt?.[t],
      } as TabulationRow;
    });
  if (residual > 0) {
    rows.push({ label: 'No type in the unit mix', units: residual, pct: (residual / total) * 100, avgSqft: 0, pkgReq: 0, untyped: true });
  } else if (residual < 0) {
    mixOverNote = `The unit mix lists ${total} homes, ${-residual} more than the ${Math.round(kpiTotal!)} the plan counts.`;
  }
  // The requirement the plan is held to is the engine's (its ratio, with
  // guest and accessible stalls where it counts them). The per-type column
  // splits THAT figure by units (largest remainder), so the table's total
  // is the header's: 0 Whites Creek Pike (2026-11-09) tabulated 80 stalls
  // required from typology defaults under a header that said 92.
  const engineRequired = metrics?.stallsRequired;
  // where the code requires none (the Urban Zoning Overlay), no home type requires a stall: the typology defaults are a
  // market ratio, and printing them under "Pkg req" read 389 required on 1023 21st Ave N (NUM-9)
  if (requiredByCode(metrics) === 0) rows.forEach(r => { r.pkgReq = 0; });
  else if (typeof engineRequired === 'number' && engineRequired > 0 && total > 0) {
    const raw = rows.map(r => (r.units / total) * engineRequired);
    const floors = raw.map(Math.floor);
    let left = Math.round(engineRequired) - floors.reduce((s, v) => s + v, 0);
    const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
    for (let k = 0; left > 0 && k < order.length; k++, left--) { const i = order[k]![1]; floors[i] = (floors[i] ?? 0) + 1; }
    rows.forEach((r, i) => { r.pkgReq = floors[i] ?? 0; });
  }
  return { rows, mixOverNote };
}

/** Where the requirement comes from: the code's 0 with its basis, the engine's count, or the typology defaults. */
export function parkingReceipt(metrics: SiteMetrics | null): string {
  return metrics?.parkingStatus === 'not_evaluated'
    ? 'Parking requirement: not evaluated for this sketch'
    : requiredByCode(metrics) === 0
      ? `Parking ${requiredText(parkingCounts(metrics))}${metrics?.parkingMarketTarget ? ` · market target ${metrics.parkingMarketTarget.toLocaleString()}, not required` : ''}`
    : typeof metrics?.stallsRequired === 'number' && metrics.stallsRequired > 0
      ? `Parking required: ${metrics.stallsRequired} from the engine, split by units${metrics.parkingStatus === 'needs_verification' ? ' · provided count needs verification' : ''}`
      : 'Parking ratios: typology defaults';
}

/** The Stalls line when the counts agree: drawn over required by code ("353 / 0"). */
export function tabulationStalls(metrics: SiteMetrics | null): string {
  const c = parkingCounts(metrics);
  const drawn = metrics?.stallsProvided ?? parkingDrawnTotal(c) ?? 0;
  return `${drawn} / ${metrics?.parkingStatus === 'not_evaluated' ? 'not evaluated' : (c.required ?? metrics?.stallsRequired ?? 0)}`;
}

/** Stalls drawn per home, two places ("1.14"). */
export function tabulationRatio(metrics: SiteMetrics | null): string | null {
  if (!metrics?.totalUnits) return null;
  return ((metrics.stallsProvided ?? parkingDrawnTotal(parkingCounts(metrics)) ?? 0) / metrics.totalUnits).toFixed(2);
}
