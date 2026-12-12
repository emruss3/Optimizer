/**
 * The district's housing caps for a parcel, by housing type (fn_zoning_unit_caps_app, 2026-12-01). From
 * jurisdiction_zoning_standards (Metro code 17.12.020): minimum lot area for detached / two-family lots (A), lot area per
 * attached home (B.1), density for multifamily (B), FAR for mixed nonresidential (C). Open to every visitor.
 */
import { readOpenPart } from './parcelOpenBundle';
import { supabase } from '../../../lib/supabase';
import { shareCall } from '../../../lib/shareCall';

export interface ZoningUnitCaps {
  district?: string | null;
  acres?: number | null;
  lot_sqft?: number | null;
  is_sp?: boolean;
  subtype?: string | null;
  has_standards?: boolean;
  lots?: { max: number; min_lot_sf: number; engine_arithmetic?: number | null; homes_per_lot: number; max_far?: number | null; source?: string | null } | null;
  attached?: { max: number; lot_sf_per_home: number; source?: string | null } | null;
  multifamily?: { max: number; density_du_ac: number; max_far?: number | null; source?: string | null } | null;
  mixed_far?: number | null;
}

export function fetchZoningUnitCaps(ogcFid: number): Promise<ZoningUnitCaps | null> {
  if (!supabase) return Promise.resolve(null);
  return shareCall(`fn_zoning_unit_caps_app:${ogcFid}`, async () => {
    const { data, error } = await readOpenPart(ogcFid, 'unit_caps', () =>
      supabase!.rpc('fn_zoning_unit_caps_app', { p_ogc_fid: ogcFid }));
    if (error || !data) return null;
    return data as ZoningUnitCaps;
  });
}
