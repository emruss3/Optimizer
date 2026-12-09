import type { HousePricingBasis } from '../api/planFinancials';
import { missingSaleBasis, runForSale, type ForSaleResult, type ForSaleValues } from './forSaleModel';

export function salePublicationBlock(v: ForSaleValues, r: ForSaleResult): string | null {
  const basis = missingSaleBasis(v);
  if (basis) return basis;
  if (r.timeline.duration > 600) return 'The selected schedule exceeds the 600-month export horizon';
  if (!((v.phases?.length || (v.home_sf > 0 && v.vertical_psf > 0)) && Number.isFinite(r.totals.totalCost) && Number.isFinite(r.totals.revenue))) {
    return 'Enter a valid home area and construction cost before publishing financials';
  }
  if (!(v.selling_cost_pct >= 0 && v.selling_cost_pct < 1)) return 'Enter a selling cost between 0% and less than 100%';
  return null;
}

export function saleBudget(v: ForSaleValues, r: ForSaleResult) {
  const t = r.totals;
  const direct = v.home_sf * v.vertical_psf * (1 + v.cost_growth) ** (r.timeline.firstStart / 12);
  const rows: Array<[string, number]> = [
    ['Land purchase', t.land], ['Acquisition closing costs', t.closing], ['Sitework', t.sitework],
    ['Permits, capacity and taps', t.cityFees], ['Site soft costs', t.siteSoft],
    ...(v.homes === 1 ? [['Direct house construction', direct], ['GC fee', t.vertical - direct]] as Array<[string, number]>
      : [['Vertical construction and GC fee', t.vertical]] as Array<[string, number]>),
    ['Home soft costs', t.verticalSoft], ['Construction interest', t.interest], ['Facility fees', t.loanFee],
  ];
  return rows;
}

export function saleDesignRows(basis: HousePricingBasis | undefined) {
  if (!basis) return [];
  const rows: Array<{ label: string; homes: number; heatedSf: number | null; beds: number | null; source: string }> = basis.byDesign.map(g => ({
    label: g.design, homes: g.homes, heatedSf: g.heatedSf, beds: g.beds,
    source: g.basis === 'revision-linked-schematic' ? `Measured schematic V${g.version}` : 'Assigned catalog design',
  }));
  if (basis.unassignedHomes > 0) rows.push({
    label: 'Lots without a home design', homes: basis.unassignedHomes, heatedSf: basis.allowanceHomeSf,
    beds: null, source: basis.allowanceHomeSf == null ? 'No area assigned' : 'Engine allowance',
  });
  return rows;
}

/** Compare adverse cases at the selected acquisition price. Do not solve a new land bid for each stress. */
export function modeledSaleBasis(v: ForSaleValues) {
  const ph = v.phases;
  return ph?.length ? {
    sf: ph.reduce((n, p) => n + p.heatedSf * p.homes, 0) / v.homes,
    price: ph.reduce((n, p) => n + p.price * p.homes, 0) / v.homes,
  } : { sf: v.home_sf, price: v.price_per_home };
}

export function saleStressCases(v: ForSaleValues, base: ForSaleResult) {
  return [
    ['Selected case', base],
    ['Home sale prices −5%', runForSale({ ...v, price_per_home: v.price_per_home * .95, phases: v.phases?.map(p => ({ ...p, price: p.price * .95 })) })],
    ['Vertical construction rate +10%', runForSale({ ...v, vertical_psf: v.vertical_psf * 1.10, phases: v.phases?.map(p => ({ ...p, verticalPsf: p.verticalPsf * 1.10 })) })],
    ['Closing pace −25%', runForSale({ ...v, sales_per_month: v.sales_per_month * .75, phases: v.phases?.map(p => ({ ...p, closesPerMonth: Math.max(.01, p.closesPerMonth * .75) })) })],
  ] as const;
}
