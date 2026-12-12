/**
 * The parcel's height limit in stories, from the code rules the engine resolves for it (fn_rules_for_parcel, topic
 * height_max_stories). The planner context carries a limit in feet only, and a residential district often states its
 * limit in stories (Metro Nashville R6, 17.12.020A: 3 stories), so homes were never suggested there (owner, 12-04).
 * Only an adopted rule counts. Null when none is recorded or the service is unreachable.
 */
import { readOpenPart } from './parcelOpenBundle';
import { supabase } from '../../../lib/supabase';
import { shareCall } from '../../../lib/shareCall';

export function fetchHeightLimitStories(ogcFid: number, product = 'single_family'): Promise<number | null> {
  if (!supabase) return Promise.resolve(null);
  return shareCall(`fn_rules_for_parcel:${ogcFid}:${product}`, async () => {
    try {
      const direct = () => supabase!.rpc('fn_rules_for_parcel', { p_ogc_fid: ogcFid, p_product: product });
      const { data, error } = product === 'single_family' ? await readOpenPart(ogcFid, 'rules', direct) : await direct();
      if (error || !Array.isArray(data)) return null;
      return storiesLimitOf(data);
    } catch {
      return null;
    }
  });
}

/** The adopted height_max_stories value among the parcel's rules. */
export function storiesLimitOf(rules: unknown[]): number | null {
  for (const r of rules) {
    const row = r as { topic?: unknown; status?: unknown; value?: unknown };
    if (row?.topic !== 'height_max_stories' || row.status !== 'adopted') continue;
    const n = Number(row.value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}
