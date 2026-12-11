/**
 * Sale comps for a for-sale plan (owner, 12-02: "don't we have sale comps for single family homes we can pull in?").
 * The recorded new-home sales behind the engine's price (public.fn_new_home_comps: the same radius, lookback and $/SF
 * filter as fn_plan_proforma), on the map and in a table. Untick a sale to leave it out; the median $/SF of the sales
 * left, times the design's home size, can be used as the sale price per home.
 *
 * By product (site audit LIVE-3): the call names the plan's product and its home sizes. While the engine's switch
 * `sale_price_by_product.on` is off it answers as before, with every product in the list, and this view reads as
 * before with the product shown on each sale. When it is on, the list is the plan's own product and the price for
 * each home size comes back with it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { shareCall } from '../../../lib/shareCall';
import { CompsMap } from './CompsMap';

export interface SaleComp {
  address: string; zip?: string | null; sale_date: string; sale_price: number; finished_sf: number; price_psf: number;
  year_built?: number | null; structure_type?: string | null; lat: number; lon: number; dist_mi: number;
  /** where the heated SF came from: 'assessor building record' or 'building permit' (2024 on) */
  sf_source?: string | null; permit_no?: string | null;
  /** detached ('sfd'), attached ('th') or neither, by the engine's rule (cost.fn_new_home_product) */
  product?: 'sfd' | 'th' | 'other' | null;
}
export type SaleProduct = 'sfd' | 'th';
/** The engine's price for one home size asked for (cost.fn_new_home_price_by_product). */
export interface PriceBySize {
  home_sf: number; price: number; price_psf?: number; n_used?: number; basis?: string;
  comp_sf_min?: number; comp_sf_max?: number; outside_comp_sizes?: boolean; above_highest_sale?: boolean;
}
/** How the engine prices a size from sales of other sizes: the band it reads and the elasticity it adjusts by. */
export interface SizeRule { bandPct: number; elasticity: number }
export interface SaleCompSet {
  subject: { lat: number; lon: number }; radius_mi: number; lookback_months: number; since: string; min_n: number; n: number;
  price_psf: { p25: number | null; p50: number | null; p75: number | null }; latest_sale: string | null;
  basis: string; caveat: string; comps: SaleComp[];
  /** search actually used (owner, 12-09: 12 months by default; too few sales: dense area reads back 18 months,
   *  less dense area widens the radius), e.g. "1 mi, 12 months (dense area)" */
  search?: string; search_step?: 'base' | 'dense_area_longer_window' | 'less_dense_area_wider_radius' | 'dense_area_longer_window_wider_radius';
  dense?: boolean; density_sales_1mi_12m?: number; density_threshold?: number;
  /** set when the list holds the plan's product only (the engine's switch on, and enough sales of the product) */
  product?: SaleProduct | null;
  /** the price at each size asked for, in the order asked */
  price_by_size?: PriceBySize[] | null;
  price_basis?: string | null;
  /** why the list and the price went back to sales of every product: too few sales of the plan's product */
  price_fallback?: string | null;
  /** sales of the product left out because one deed recorded several homes at one price */
  shared_deed_left_out?: number | null;
}

export interface AppliedSaleEvidence {
  source: string;
  medianPsf: number;
  heatedSf: number;
  price: number;
  sales: SaleComp[];
}
export function activeSaleEvidence(e: AppliedSaleEvidence | undefined, price: number, sf: number) {
  return e?.price === price && e.heatedSf === sf ? e : undefined;
}

/** The sizes go as JSON numbers: the engine does not read a size written as text. */
export function fetchSaleComps(ogcFid: number, by?: { product: SaleProduct; sizes: number[] }): Promise<SaleCompSet> {
  if (!supabase) return Promise.reject(new Error('No database connection'));
  const args = by ? { p_ogc_fid: ogcFid, p_opt: { product: by.product, sizes: by.sizes } } : { p_ogc_fid: ogcFid };
  return shareCall(`fn_new_home_comps:${JSON.stringify(args)}`, async () => {
    const { data, error } = await supabase!.rpc('fn_new_home_comps', args);
    if (error) throw new Error(error.message);
    if (!data || (data as { error?: string }).error) throw new Error((data as { error?: string } | null)?.error ?? 'No comps returned');
    return data as SaleCompSet;
  });
}

/** Median of a list (the middle value, or the mean of the two middle values) */
export function median(xs: number[]): number | null {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * The engine's price for a home of one size from a set of sales (cost.fn_new_home_price_by_product): the sales within
 * the band of that size, or the `minN` nearest in size when fewer are in the band, each adjusted to the size by the
 * size elasticity; then the median. Used when a sale is left out of the list, so the price is still by size.
 */
export function priceAtSize(sales: Array<Pick<SaleComp, 'sale_price' | 'finished_sf' | 'sale_date'>>, size: number, rule: SizeRule, minN: number): number | null {
  const ok = sales.filter(s => s.finished_sf > 0 && s.sale_price > 0);
  if (!ok.length || !(size > 0)) return null;
  const band = ok.filter(s => s.finished_sf >= size * (1 - rule.bandPct) && s.finished_sf <= size * (1 + rule.bandPct));
  const off = (s: { finished_sf: number }) => Math.abs(Math.log(s.finished_sf / size));
  const used = band.length >= minN ? band
    : [...ok].sort((a, b) => off(a) - off(b) || b.sale_date.localeCompare(a.sale_date) || a.sale_price - b.sale_price).slice(0, minN);
  return median(used.map(s => s.sale_price * (size / s.finished_sf) ** rule.elasticity));
}

const PRODUCT_LABEL: Record<string, string> = { sfd: 'Detached', th: 'Attached', other: 'Other' };
const productHomes = (p: SaleProduct) => (p === 'th' ? 'attached' : 'detached');

const usd0 = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;
const dateUs = (d: string) => { const [y, m, dd] = d.split('-'); return y && m && dd ? `${m}/${dd}/${y}` : d; };

export const SaleComps: React.FC<{
  ogcFid: number;
  /** the design's heated SF per home, to turn $/SF into a price per home */
  homeSf: number;
  /** the price per home the model uses now */
  pricePerHome: number;
  onUsePrice: (price: number, evidence: AppliedSaleEvidence) => void;
  /** the plan's product: detached homes are compared with detached sales, townhomes with attached */
  product?: SaleProduct | undefined;
  /** the homes on the plan by house plan; without it the one home size is asked for */
  mix?: Array<{ heatedSf: number; homes: number }> | undefined;
  /** the engine's size rule (from the pro forma's price search), to price by size when a sale is left out */
  sizeRule?: SizeRule | undefined;
  /** for tests */
  initial?: SaleCompSet;
}> = ({ ogcFid, homeSf, pricePerHome, onUsePrice, product, mix, sizeRule, initial }) => {
  const asked = useMemo(() => {
    const rows = mix?.length && mix.every(m => m.heatedSf > 0 && m.homes > 0) ? mix : homeSf > 0 ? [{ heatedSf: homeSf, homes: 1 }] : [];
    return { rows, key: rows.map(r => r.heatedSf).join(',') };
  }, [mix, homeSf]);
  const askedNow = useRef(asked);
  askedNow.current = asked;
  const [held, setHeld] = useState<{ set: SaleCompSet; sizes: string } | null>(initial ? { set: initial, sizes: asked.key } : null);
  const set = held?.set ?? null;
  const [err, setErr] = useState<string | null>(null);
  const [out, setOut] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (initial) return;
    let live = true;
    setHeld(null); setErr(null); setOut(new Set());
    const a = askedNow.current;
    fetchSaleComps(ogcFid, product ? { product, sizes: a.rows.map(r => r.heatedSf) } : undefined)
      .then(d => live && setHeld({ set: d, sizes: a.key })).catch(e => live && setErr(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [ogcFid, initial, product]);
  // A list by product carries a price for each size asked, so a new home size is a new question. While the engine
  // lists every product (its switch off) the sizes change nothing in its answer, and it is not asked again.
  const byProduct = !!(set?.product || set?.price_fallback);
  useEffect(() => {
    if (initial || !product || !held || !byProduct || held.sizes === asked.key) return;
    let live = true;
    const a = askedNow.current;
    fetchSaleComps(ogcFid, { product, sizes: a.rows.map(r => r.heatedSf) })
      .then(d => live && setHeld({ set: d, sizes: a.key })).catch(() => { /* the list on screen stays; its prices by size are not used */ });
    return () => { live = false; };
  }, [ogcFid, initial, product, held, byProduct, asked.key]);
  const kept = useMemo(() => (set?.comps ?? []).filter((_, i) => !out.has(i)), [set, out]);
  const psf = median(kept.map(c => c.price_psf));
  // by size: the engine's own price for each size while every sale listed is counted; with a sale left out, the same
  // rule on the sales that remain. Averaged over the homes on the plan.
  const sized = useMemo(() => {
    if (!set?.product || !held || held.sizes !== asked.key || !asked.rows.length) return null;
    const engine = set.price_by_size;
    const each = out.size === 0 && engine?.length === asked.rows.length ? engine.map(p => p.price)
      : sizeRule ? asked.rows.map(r => priceAtSize(kept, r.heatedSf, sizeRule, set.min_n)) : null;
    if (!each || each.some(p => p == null || !Number.isFinite(p))) return null;
    const homes = asked.rows.reduce((n, r) => n + r.homes, 0);
    return Math.round(asked.rows.reduce((sum, r, i) => sum + r.homes * each[i]!, 0) / homes);
  }, [set, held, asked, out, kept, sizeRule]);
  const implied = sized ?? (psf != null && homeSf > 0 ? Math.round((psf * homeSf) / 1000) * 1000 : null);
  const pins = useMemo(() => (set?.comps ?? []).map((c, i) => ({ id: i, n: i + 1, lat: c.lat, lon: c.lon, label: `${c.address} · ${usd0(c.sale_price)} · $${c.price_psf}/SF`, inSet: !out.has(i) })), [set, out]);

  const showProduct = (set?.comps ?? []).some(c => c.product != null);
  if (err) return <p className="text-[13px] text-gray-600" role="status" data-testid="fs-comps-error">Sale comps unavailable: {err}. The price input keeps its source.</p>;
  if (!set) return <p className="text-[13px] text-gray-500" data-testid="fs-comps-loading">Loading recorded new-home sales…</p>;
  const few = kept.length < set.min_n;
  const ofProduct = set.product ? ` of new ${productHomes(set.product)} homes` : '';
  return (
    <div data-testid="fs-comps">
      <p className="mb-2 text-[13.5px] text-gray-700" data-testid="fs-comps-summary">
        {set.comps.length} {set.product ? `sale${set.comps.length === 1 ? '' : 's'} of new ${productHomes(set.product)} homes` : `new-home sale${set.comps.length === 1 ? '' : 's'}`} within {set.radius_mi} mi in the last {set.lookback_months} months
        {` (since ${dateUs(set.since)}${set.latest_sale ? `, latest ${dateUs(set.latest_sale)}` : ''})`}.
        {psf != null && <> Median <b>${Math.round(psf)}/SF</b> across the {kept.length} counted{out.size ? ` (${out.size} left out)` : ''}
          {implied != null && (sized != null
            ? <>. Priced by home size from the sales nearest each size, {asked.rows.length > 1 ? 'the homes on the plan average' : `a home of ${Math.round(asked.rows[0]!.heatedSf).toLocaleString('en-US')} sq ft is`} <b>{usd0(implied)}</b></>
            : <>; at {Math.round(homeSf).toLocaleString('en-US')} SF a home that is <b>{usd0(implied)}</b></>)}.</>}
        {' '}The model uses {usd0(pricePerHome)} a home now.
        {set.product && !!set.shared_deed_left_out && ` ${set.shared_deed_left_out} sale${set.shared_deed_left_out === 1 ? ' is' : 's are'} left out: several homes recorded on one deed at one price.`}
      </p>
      {set.price_fallback && (
        <p className="mb-2 rounded-md bg-amber-50 px-2 py-1 text-[12.5px] text-amber-900" role="status" data-testid="fs-comps-product-fallback">
          Too few sales of this product: {set.price_fallback}. The price falls back to new-home sales of every product, and those are the sales listed.
        </p>
      )}
      {set.search_step && set.search_step !== 'base' && (
        <p className="mb-2 text-[12.5px] text-gray-600" data-testid="fs-comps-search">
          {set.search_step === 'dense_area_longer_window'
            ? `Too few sales${ofProduct} in the last 12 months within ${set.radius_mi} mi. Dense area (${set.density_sales_1mi_12m} recorded sales within 1 mi in the last year), so the window was extended to ${set.lookback_months} months.`
            : set.search_step === 'dense_area_longer_window_wider_radius'
            ? `Too few sales${ofProduct} within 1 mi, even over ${set.lookback_months} months. Dense area (${set.density_sales_1mi_12m} recorded sales within 1 mi in the last year), so the radius was also widened to ${set.radius_mi} mi.`
            : `Too few sales${ofProduct} within 1 mi. Less dense area (${set.density_sales_1mi_12m} recorded sales within 1 mi in the last year), so the radius was widened to ${set.radius_mi} mi.`}
        </p>
      )}
      {few && <p className="mb-2 rounded-md bg-amber-50 px-2 py-1 text-[12.5px] text-amber-900" data-testid="fs-comps-few">Fewer than {set.min_n} sales counted: the engine would price from {set.product ? 'new-home sales of every product' : 'resale comps'} instead.</p>}
      {implied != null && psf != null && (
        <button type="button" data-testid="fs-comps-use" onClick={() => onUsePrice(implied, { source: sized != null ? set.price_basis ?? set.basis : set.basis, medianPsf: psf, heatedSf: homeSf, price: implied, sales: kept })}
          className="mb-3 rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-[13px] font-semibold text-blue-700 hover:bg-blue-100">
          Use {usd0(implied)} a home
        </button>
      )}
      {set.comps.length > 0 && <CompsMap subject={{ lat: set.subject.lat, lon: set.subject.lon, label: 'Subject parcel' }} comps={pins} radiusMi={set.radius_mi} />}
      {set.comps.length > 0 ? (
        <div className="max-h-[26rem] overflow-auto">
          <table className="w-full text-[13px] tabular-nums" data-testid="fs-comps-table">
            <thead className="sticky top-0 bg-white text-[12px] text-gray-500"><tr className="border-b border-gray-200">
              {['Count', '#', 'Address', 'Sold', 'Price', 'Heated SF', '$ / SF', 'Built', 'Type', ...(showProduct ? ['Product'] : []), 'Distance'].map(h => <th key={h} className={`px-2 py-1.5 font-medium ${h === 'Address' || h === 'Type' || h === 'Product' ? 'text-left' : 'text-right'}`}>{h}</th>)}
            </tr></thead>
            <tbody>{set.comps.map((c, i) => (
              <tr key={`${c.address}-${c.sale_date}-${i}`} className={`border-b border-gray-100 ${out.has(i) ? 'text-gray-400' : 'text-gray-800'}`}>
                <td className="px-2 py-1 text-right"><input type="checkbox" aria-label={`Count ${c.address}`} checked={!out.has(i)}
                  onChange={() => setOut(o => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; })} /></td>
                <td className="px-2 py-1 text-right">{i + 1}</td>
                <td className="px-2 py-1 text-left">{c.address}</td>
                <td className="px-2 py-1 text-right">{dateUs(c.sale_date)}</td>
                <td className="px-2 py-1 text-right">{usd0(c.sale_price)}</td>
                <td className="px-2 py-1 text-right">{Math.round(c.finished_sf).toLocaleString('en-US')}</td>
                <td className="px-2 py-1 text-right">${c.price_psf}</td>
                <td className="px-2 py-1 text-right" title={c.sf_source === 'building permit' ? `Permit ${c.permit_no ?? ''} issued ${c.year_built ?? ''}; heated SF from the permit` : undefined}>{c.year_built ?? '—'}{c.sf_source === 'building permit' ? ' (permit)' : ''}</td>
                <td className="px-2 py-1 text-left">{(c.structure_type ?? '').toLowerCase()}</td>
                {showProduct && <td className="px-2 py-1 text-left" data-testid="fs-comps-product">{c.product ? PRODUCT_LABEL[c.product] ?? c.product : '—'}</td>}
                <td className="px-2 py-1 text-right">{c.dist_mi.toFixed(2)} mi</td>
              </tr>))}</tbody>
          </table>
        </div>
      ) : <p className="text-[13px] text-gray-600">No recorded {set.product ? `sales of new ${productHomes(set.product)} homes` : 'new-home sales'} in the radius and window.</p>}
      <p className="mt-2 text-[11.5px] text-gray-500">{set.basis}. {set.caveat}</p>
    </div>
  );
};

export default SaleComps;
