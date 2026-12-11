/**
 * Rezoning scenarios for a parcel (owner, 2026-12-01: "There should be an option to upzone within our pro forma/site
 * planner"). Every residential district's caps on the parcel's measured lot area, from jurisdiction_zoning_standards
 * (Metro code 17.12.020), through fn_rezone_options_app. A scenario, never by right.
 */
import { supabase } from '../../../lib/supabase';
import { shareCall } from '../../../lib/shareCall';

export interface RezoneOption {
  district: string;
  subtype?: string | null;
  current?: boolean;
  lots_max?: number | null;
  min_lot_sf?: number | null;
  homes_per_lot?: number | null;
  lot_far?: number | null;
  attached_max?: number | null;
  mf_max?: number | null;
  density_du_ac?: number | null;
  mf_far?: number | null;
  height_ft?: number | null;
  mixed_far?: number | null;
  max_homes: number;
}
export interface RezoneOptions { district: string | null; acres: number | null; lot_sqft?: number | null; source: string; options: RezoneOption[] }

export function fetchRezoneOptions(ogcFid: number): Promise<RezoneOptions | null> {
  if (!supabase) return Promise.resolve(null);
  // The district menu sits on the planner, so this loads with that panel.
  // A second open of the same parcel shares the call already in flight.
  return shareCall(`fn_rezone_options_app:${ogcFid}`, async () => {
    const { data, error } = await supabase!.rpc('fn_rezone_options_app', { p_ogc_fid: ogcFid });
    if (error || !data) return null;
    return data as RezoneOptions;
  });
}

/** What a district allows, in one line: the most homes and the housing type that reaches it */
export function rezoneSummary(o: RezoneOption): string {
  const n = (v: number) => Math.round(v).toLocaleString('en-US');
  const parts: string[] = [];
  if (o.mf_max) parts.push(`${n(o.mf_max)} apartments (${o.density_du_ac} / acre${o.height_ft ? `, ${o.height_ft} ft` : ''}${o.mf_far ? `, FAR ${o.mf_far}` : ''})`);
  if (o.attached_max) parts.push(`${n(o.attached_max)} townhomes`);
  if (o.lots_max) parts.push(`${n(o.lots_max)} lots${(o.homes_per_lot ?? 1) > 1 ? ` (${n(o.lots_max * (o.homes_per_lot ?? 1))} homes as two-family)` : ''}`);
  if (!o.mf_max && o.mixed_far) parts.push(`apartments by floor area (FAR ${o.mixed_far}), no density cap`);
  return parts.join(' · ');
}
