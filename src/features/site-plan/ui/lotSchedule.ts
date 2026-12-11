/**
 * The Schedule tab for a subdivision or townhome plan (LIVE-10): one row per lot — lot, width by depth,
 * area in sq ft, home plan, heated sq ft, price — from the lots on the sheet and the homes placed on them.
 * Apartment plans keep the unit-mix table in TabulationPanel; this fills the empty Schedule for house lots.
 */
import type { Element } from '../../../engine/types';
import { homesSchedule } from '../housing/schedule';
import { homePrice } from '../housing/homeFacts';
import { housePricingTakeoff } from '../housing/pricingTakeoff';

export interface LotScheduleRow {
  lot: string;
  lotId: string;
  widthFt: number | null;
  depthFt: number | null;
  areaSqFt: number | null;
  homePlan: string;
  heatedSf: number | null;
  price: number | null;
}

function isLot(el: Element): boolean {
  return el.type !== 'building' && (/(^|[-:])lot-\d+$/i.test(el.id) || /^Lot\s+\d+$/i.test(el.name ?? ''));
}

function lotNumber(el: Element): number {
  return Number(/(\d+)/.exec(el.name ?? el.id)?.[1] ?? 0);
}

function money(n: number | null): string {
  if (n == null) return '—';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

function sizeCell(widthFt: number | null, depthFt: number | null): string {
  if (widthFt != null && depthFt != null) return `${Math.round(widthFt)} × ${Math.round(depthFt)} ft`;
  return '—';
}

/**
 * One row per lot on the sheet. Price uses the for-sale rate when given; otherwise the takeoff's
 * heated area alone (price shows as a dash until Financials has a rate).
 */
export function lotSchedule(
  elements: Element[],
  opts: { pricePerHeatedSf?: number | null; units?: number | null } = {},
): LotScheduleRow[] {
  const lots = elements.filter(isLot).sort((a, b) => lotNumber(a) - lotNumber(b));
  if (!lots.length) return [];
  const homes = homesSchedule(elements);
  const byLotName = new Map(homes.rows.map(r => [r.lot, r]));
  // also key by lot id when the schedule names the lot element
  for (const r of homes.rows) {
    const lotEl = lots.find(l => l.name === r.lot || l.id === r.lot);
    if (lotEl) byLotName.set(lotEl.id, r);
  }
  const takeoff = housePricingTakeoff(elements, opts.units ?? lots.length);
  const priceOf = (heatedSf: number | null, designId: string | null): number | null => {
    if (heatedSf == null) return null;
    const fromRate = homePrice({ heatedSf }, opts.pricePerHeatedSf);
    if (fromRate != null) return fromRate;
    // takeoff groups already priced by design: no per-lot price without a rate
    void takeoff; void designId;
    return null;
  };
  return lots.map(lot => {
    const p = lot.properties ?? {};
    const home = byLotName.get(lot.name ?? '') ?? byLotName.get(lot.id);
    const widthFt = typeof p.widthFt === 'number' ? p.widthFt : null;
    const depthFt = typeof p.depthFt === 'number' ? p.depthFt : null;
    const areaSqFt = typeof p.areaSqFt === 'number' ? Math.round(p.areaSqFt) : null;
    const heatedSf = home?.heatedSf ?? null;
    return {
      lot: lot.name ?? lot.id,
      lotId: lot.id,
      widthFt,
      depthFt,
      areaSqFt,
      homePlan: home?.design ?? (typeof p.houseLabel === 'string' && p.houseLabel ? p.houseLabel : '—'),
      heatedSf,
      price: priceOf(heatedSf, null),
    };
  });
}

export function lotScheduleCells(row: LotScheduleRow): {
  lot: string; size: string; area: string; home: string; heated: string; price: string;
} {
  return {
    lot: row.lot,
    size: sizeCell(row.widthFt, row.depthFt),
    area: row.areaSqFt == null ? '—' : `${row.areaSqFt.toLocaleString('en-US')} sq ft`,
    home: row.homePlan,
    heated: row.heatedSf == null ? '—' : `${Math.round(row.heatedSf).toLocaleString('en-US')} sq ft`,
    price: money(row.price),
  };
}
