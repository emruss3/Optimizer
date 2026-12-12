/**
 * The plan's unit count against the unit mix its buildings carry (audit
 * 2026-11-26, 535 Main St: 131 in the headline over 13 + 52 + 45 + 19 = 129).
 *
 * The headline and the schedule used to add the difference to the largest
 * type so they agreed — which invented two one-bedroom homes. Now both read
 * this one result: the mix as the buildings carry it, and the difference
 * named, so a reader sees 129 typed homes and 2 the plan counts without a type.
 */
import type { FinancialsResult } from '../api/planFinancials';
import type { Element } from '../../../engine/types';

export interface MixRow {
  type: string;
  units: number;
  sf: number;
  /** A historical wing gave a count without a usable size. Its type has no supported average. */
  incompleteArea?: true;
}

/** The legend and Schedule use the same size, or neither quotes one for an incomplete type. */
export function averageUnitSqft(row: MixRow): number | null {
  return !row.incompleteArea && row.units > 0 && row.sf > 0 && Number.isFinite(row.sf) ? row.sf / row.units : null;
}

export interface UnitMixReconciliation {
  rows: MixRow[];
  /** Homes the mix lists. */
  mixUnits: number;
  /** Homes the plan counts (metrics.totalUnits), or the mix total when the plan gives none. */
  plannedUnits: number;
  /** plannedUnits − mixUnits: positive = homes without a type, negative = the mix lists more than the plan. */
  residual: number;
}

export function reconcileUnitMix(buildings: Element[], plannedUnits: number | null | undefined): UnitMixReconciliation {
  const byType = new Map<string, MixRow>();
  for (const b of buildings) {
    const mix = b.properties?.unitMix as Array<{ type?: string; count?: number; avgSqft?: number }> | undefined;
    for (const e of mix ?? []) {
      if (!e?.type || !(Number(e.count) > 0)) continue;
      const count = Math.round(Number(e.count));
      const cur = byType.get(e.type) ?? { type: e.type, units: 0, sf: 0 };
      cur.units += count;
      const size = Number(e.avgSqft);
      if (size > 0 && Number.isFinite(size)) cur.sf += count * size;
      else if (count > 0) cur.incompleteArea = true;
      byType.set(e.type, cur);
    }
  }
  const rows = [...byType.values()];
  const mixUnits = rows.reduce((s, r) => s + r.units, 0);
  const planned = plannedUnits != null && plannedUnits > 0 ? Math.round(plannedUnits) : mixUnits;
  return { rows, mixUnits, plannedUnits: planned, residual: mixUnits > 0 ? planned - mixUnits : 0 };
}

/** "2 homes the plan counts have no type in the unit mix" / "the unit mix lists 3 more homes than the plan counts". */
export function residualWords(r: UnitMixReconciliation): string | null {
  if (r.residual === 0) return null;
  if (r.residual > 0) return `${r.residual} home${r.residual === 1 ? '' : 's'} without a type in the unit mix (the mix lists ${r.mixUnits} of ${r.plannedUnits})`;
  return `the unit mix lists ${r.mixUnits} homes, ${-r.residual} more than the ${r.plannedUnits} the plan counts`;
}

/**
 * The unit program's two drawn columns, named (1011 21st Ave N, live build 32daa61: a column headed "Drawn" summed to
 * 127, the plan's homes, while the sentence above it said the plates draw 121). "In the plan" is the plan's homes by
 * type, the count the pro forma keeps; "Plates draw" is what the floor plates draw by type. Null where they agree.
 */
export interface ProgramColumns {
  planMix: Record<string, number>;
  platesMix: Record<string, number> | null;
  planTotal: number;
  platesTotal: number | null;
  note: string | null;
}

const mixTotal = (m: Record<string, number>) => Object.values(m).reduce((t, v) => t + (Number.isFinite(v) ? v : 0), 0);

/**
 * `financed` is the count the pro forma prices (its unit program). The note calls the plan's homes "the count priced
 * here" only where that count is the plan's; where the pro forma prices another count it says so instead.
 */
export function programColumns(planMix: Record<string, number>, platesMix: Record<string, number> | null | undefined, financed?: number | null): ProgramColumns {
  const planTotal = mixTotal(planMix);
  const types = [...new Set([...Object.keys(planMix), ...Object.keys(platesMix ?? {})])];
  const differ = !!platesMix && types.some(t => (planMix[t] ?? 0) !== (platesMix[t] ?? 0));
  if (!differ) return { planMix, platesMix: null, planTotal, platesTotal: null, note: null };
  const platesTotal = mixTotal(platesMix!);
  const gap = planTotal - platesTotal;
  const n = (v: number) => v.toLocaleString('en-US');
  const priced = financed == null || !Number.isFinite(financed) ? ''
    : Math.round(financed) === planTotal ? ', the count priced here' : ` (the pro forma prices ${n(Math.round(financed))})`;
  const note = `In the plan: the plan's ${n(planTotal)} homes by type${priced}. Plates draw: the ${n(platesTotal)} homes the floor plates draw by type`
    + `${gap > 0 ? `, ${n(gap)} fewer; the count stays at ${n(planTotal)}` : gap < 0 ? `, ${n(-gap)} more than the plan` : ', the same count in another mix'}.`;
  return { planMix, platesMix: platesMix!, planTotal, platesTotal, note };
}

type PricedRows = NonNullable<NonNullable<FinancialsResult['unit_program']>['by_type']>;

/** A drawn type can be absent from the pricing rows. Only a complete price establishes a zero. */
export function programRows(rows: PricedRows, columns: ProgramColumns | null, financed: number | null): PricedRows {
  if (!columns) return rows;
  const types = new Set([...Object.keys(columns.planMix), ...Object.keys(columns.platesMix ?? {})]);
  for (const row of rows) types.delete(row.unit_type);
  const complete = financed != null && new Set(rows.map(r => r.unit_type)).size === rows.length
    && rows.every(r => r.unit_type?.trim() && r.units != null && Number.isSafeInteger(r.units) && r.units >= 0)
    && rows.reduce((sum, r) => sum + (r.units ?? 0), 0) === financed;
  return [...rows, ...Array.from(types, unit_type => ({ unit_type, ...(complete ? { units: 0 } : {}) }))];
}
