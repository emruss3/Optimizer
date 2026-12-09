/**
 * Sale comps for a for-sale plan (owner, 12-02: "don't we have sale comps for single family homes we can pull in?").
 * The recorded new-home sales behind the engine's price (public.fn_new_home_comps: the same radius, lookback and $/SF
 * filter as fn_plan_proforma), on the map and in a table. Untick a sale to leave it out; the median $/SF of the sales
 * left, times the design's home size, can be used as the sale price per home.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { CompsMap } from './CompsMap';

export interface SaleComp {
  address: string; zip?: string | null; sale_date: string; sale_price: number; finished_sf: number; price_psf: number;
  year_built?: number | null; structure_type?: string | null; lat: number; lon: number; dist_mi: number;
  /** where the heated SF came from: 'assessor building record' or 'building permit' (2024 on) */
  sf_source?: string | null; permit_no?: string | null;
}
export interface SaleCompSet {
  subject: { lat: number; lon: number }; radius_mi: number; lookback_months: number; since: string; min_n: number; n: number;
  price_psf: { p25: number | null; p50: number | null; p75: number | null }; latest_sale: string | null;
  basis: string; caveat: string; comps: SaleComp[];
  /** search actually used (owner, 12-09: 12 months by default; too few sales: dense area reads back 18 months,
   *  less dense area widens the radius), e.g. "1 mi, 12 months (dense area)" */
  search?: string; search_step?: 'base' | 'dense_area_longer_window' | 'less_dense_area_wider_radius';
  dense?: boolean; density_sales_1mi_12m?: number; density_threshold?: number;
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

export async function fetchSaleComps(ogcFid: number): Promise<SaleCompSet> {
  if (!supabase) throw new Error('No database connection');
  const { data, error } = await supabase.rpc('fn_new_home_comps', { p_ogc_fid: ogcFid });
  if (error) throw new Error(error.message);
  if (!data || (data as { error?: string }).error) throw new Error((data as { error?: string } | null)?.error ?? 'No comps returned');
  return data as SaleCompSet;
}

/** Median of a list (the middle value, or the mean of the two middle values) */
export function median(xs: number[]): number | null {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const usd0 = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;
const dateUs = (d: string) => { const [y, m, dd] = d.split('-'); return y && m && dd ? `${m}/${dd}/${y}` : d; };

export const SaleComps: React.FC<{
  ogcFid: number;
  /** the design's heated SF per home, to turn $/SF into a price per home */
  homeSf: number;
  /** the price per home the model uses now */
  pricePerHome: number;
  onUsePrice: (price: number, evidence: AppliedSaleEvidence) => void;
  /** for tests */
  initial?: SaleCompSet;
}> = ({ ogcFid, homeSf, pricePerHome, onUsePrice, initial }) => {
  const [set, setSet] = useState<SaleCompSet | null>(initial ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [out, setOut] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (initial) return;
    let live = true;
    setSet(null); setErr(null); setOut(new Set());
    fetchSaleComps(ogcFid).then(d => live && setSet(d)).catch(e => live && setErr(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [ogcFid, initial]);
  const kept = useMemo(() => (set?.comps ?? []).filter((_, i) => !out.has(i)), [set, out]);
  const psf = median(kept.map(c => c.price_psf));
  const implied = psf != null && homeSf > 0 ? Math.round((psf * homeSf) / 1000) * 1000 : null;
  const pins = useMemo(() => (set?.comps ?? []).map((c, i) => ({ id: i, n: i + 1, lat: c.lat, lon: c.lon, label: `${c.address} · ${usd0(c.sale_price)} · $${c.price_psf}/SF`, inSet: !out.has(i) })), [set, out]);

  if (err) return <p className="text-[13px] text-gray-600" role="status" data-testid="fs-comps-error">Sale comps unavailable: {err}. The price input keeps its source.</p>;
  if (!set) return <p className="text-[13px] text-gray-500" data-testid="fs-comps-loading">Loading recorded new-home sales…</p>;
  const few = kept.length < set.min_n;
  return (
    <div data-testid="fs-comps">
      <p className="mb-2 text-[13.5px] text-gray-700" data-testid="fs-comps-summary">
        {set.comps.length} new-home sale{set.comps.length === 1 ? '' : 's'} within {set.radius_mi} mi in the last {set.lookback_months} months
        {` (since ${dateUs(set.since)}${set.latest_sale ? `, latest ${dateUs(set.latest_sale)}` : ''})`}.
        {psf != null && <> Median <b>${Math.round(psf)}/SF</b> across the {kept.length} counted{out.size ? ` (${out.size} left out)` : ''}
          {implied != null && <>; at {Math.round(homeSf).toLocaleString('en-US')} SF a home that is <b>{usd0(implied)}</b></>}.</>}
        {' '}The model uses {usd0(pricePerHome)} a home now.
      </p>
      {set.search_step && set.search_step !== 'base' && (
        <p className="mb-2 text-[12.5px] text-gray-600" data-testid="fs-comps-search">
          {set.search_step === 'dense_area_longer_window'
            ? `Too few sales in the last 12 months within ${set.radius_mi} mi. Dense area (${set.density_sales_1mi_12m} recorded sales within 1 mi in the last year), so the window was extended to ${set.lookback_months} months.`
            : `Too few sales within 1 mi. Less dense area (${set.density_sales_1mi_12m} recorded sales within 1 mi in the last year), so the radius was widened to ${set.radius_mi} mi.`}
        </p>
      )}
      {few && <p className="mb-2 rounded-md bg-amber-50 px-2 py-1 text-[12.5px] text-amber-900" data-testid="fs-comps-few">Fewer than {set.min_n} sales counted: the engine would price from resale comps instead.</p>}
      {implied != null && psf != null && (
        <button type="button" data-testid="fs-comps-use" onClick={() => onUsePrice(implied, { source: set.basis, medianPsf: psf, heatedSf: homeSf, price: implied, sales: kept })}
          className="mb-3 rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-[13px] font-semibold text-blue-700 hover:bg-blue-100">
          Use {usd0(implied)} a home
        </button>
      )}
      {set.comps.length > 0 && <CompsMap subject={{ lat: set.subject.lat, lon: set.subject.lon, label: 'Subject parcel' }} comps={pins} radiusMi={set.radius_mi} />}
      {set.comps.length > 0 ? (
        <div className="max-h-[26rem] overflow-auto">
          <table className="w-full text-[13px] tabular-nums" data-testid="fs-comps-table">
            <thead className="sticky top-0 bg-white text-[12px] text-gray-500"><tr className="border-b border-gray-200">
              {['Count', '#', 'Address', 'Sold', 'Price', 'Heated SF', '$ / SF', 'Built', 'Type', 'Distance'].map(h => <th key={h} className={`px-2 py-1.5 font-medium ${h === 'Address' || h === 'Type' ? 'text-left' : 'text-right'}`}>{h}</th>)}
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
                <td className="px-2 py-1 text-right">{c.dist_mi.toFixed(2)} mi</td>
              </tr>))}</tbody>
          </table>
        </div>
      ) : <p className="text-[13px] text-gray-600">No recorded new-home sales in the radius and window.</p>}
      <p className="mt-2 text-[11.5px] text-gray-500">{set.basis}. {set.caveat}</p>
    </div>
  );
};

export default SaleComps;
