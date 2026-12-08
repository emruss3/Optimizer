/**
 * The site unit prices of the default cost set (fn_site_rates_app): public works bid averages and takeoff rules, read
 * once per session for the Utilities view. Null when the database cannot be reached; the view then shows quantities
 * without prices.
 */
import { supabase } from '../../../lib/supabase';
import { withRpcRetry } from '../../../lib/rpcRetry';
import type { SiteRates } from '../render3d/utilitiesPlan';

let cached: Promise<{ set: string; rates: SiteRates } | null> | null = null;

export function fetchSiteRates(): Promise<{ set: string; rates: SiteRates } | null> {
  if (cached) return cached;
  const p = (async () => {
    try {
      if (!supabase) return null;
      const client = supabase;
      const { data, error } = await withRpcRetry(() => client.rpc('fn_site_rates_app'), { label: 'siteRates' });
      if (error || !data || typeof data !== 'object') return null;
      const d = data as { set?: string; rates?: SiteRates };
      return d.rates ? { set: d.set ?? 'default', rates: d.rates } : null;
    } catch {
      return null;
    }
  })();
  cached = p;
  p.then(v => { if (!v) cached = null; }).catch(() => { cached = null; });
  return p;
}
