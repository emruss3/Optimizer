import { supabase } from './supabase';
import { hasSession } from './authSession';
import { mark } from './timeline';
import { withRpcDeadline, withRpcRetry } from './rpcRetry';

export interface ParcelHit {
  ogcFid: number;
  address: string;
  parcelNumber: string | null;
  zoning: string | null;
  /** Deeded acres when the session can read `parcels.deeded_acres` (LIVE-10). Absent for signed-out visitors. */
  acres?: number | null;
}

export const SEARCH_TIMEOUT_MS = 12_000;
/** Acres lookup is secondary: never stall the result list for a full search deadline. */
export const ACRES_TIMEOUT_MS = 3_000;

interface ParcelSearchRow {
  ogc_fid: number;
  address: string | null;
  parcelnumb: string | null;
  zoning: string | null;
}

/** Street words as the assessor writes them ("2500 West Heiman Street" → "2500 W HEIMAN ST"). */
const ABBREV: Record<string, string> = {
  NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W',
  AVENUE: 'AVE', STREET: 'ST', DRIVE: 'DR', ROAD: 'RD', LANE: 'LN', COURT: 'CT', BOULEVARD: 'BLVD',
  PLACE: 'PL', CIRCLE: 'CIR', HIGHWAY: 'HWY', PARKWAY: 'PKWY', TERRACE: 'TER', TRAIL: 'TRL',
};
export function assessorStyle(term: string): string {
  return term.toUpperCase().split(' ').map(w => ABBREV[w] ?? w).join(' ');
}

/**
 * Parcel search (audit 9379472 F7): an address or parcel number as before; the app's own parcel ID
 * (the number in planner links and fixtures, e.g. 675423) found exactly; and when the words as typed
 * find nothing, one more try with street words abbreviated the assessor's way. The retry only runs on
 * an empty answer, so "West End Ave" still finds West End Avenue.
 */
export async function searchParcels(query: string, limit = 10, signal?: AbortSignal): Promise<ParcelHit[]> {
  const term = query.replace(/[,()"\\*%_]/g, ' ').replace(/\s+/g, ' ').trim();
  if (term.length < 2) return [];
  if (/^\d{4,8}$/.test(term)) {
    // These are independent indexed reads. The numeric ID must not stall the
    // APN search or lose a confirmed hit if the other search fails.
    const [id, other] = await Promise.allSettled([parcelById(Number(term), signal), searchTerm(term, limit, signal)]);
    signal?.throwIfAborted();
    const hit = id.status === 'fulfilled' ? id.value : null;
    if (other.status === 'rejected') {
      if (hit) return withAcres([hit].slice(0, limit), signal, { sortSameAddress: true, preserveFirst: true });
      throw other.reason;
    }
    if (hit) {
      return withAcres(
        [hit, ...other.value.filter(row => row.ogcFid !== hit.ogcFid)].slice(0, limit),
        signal,
        { sortSameAddress: true, preserveFirst: true },
      );
    }
    if (!other.value.length && id.status === 'rejected') throw id.reason;
    return withAcres(other.value, signal, { sortSameAddress: true });
  }
  let rows = await searchTerm(term, limit, signal);
  if (!rows.length) {
    const alt = assessorStyle(term);
    if (alt !== term.toUpperCase()) rows = await searchTerm(alt, limit, signal);
  }
  return withAcres(rows, signal, { sortSameAddress: true });
}

/**
 * When a street number has no parcel ("2500 W Heiman St": the assessor's record runs 2415, 2501, …), the parcels on the
 * same street with the nearest numbers, closest first (audit 51faeab: a project's marketing address is often not a
 * parcel's). Empty when the query is not a number and a street, or the street has no parcels.
 */
export async function nearestOnStreet(query: string, limit = 4, signal?: AbortSignal): Promise<ParcelHit[]> {
  const m = /^(\d{1,6})\s+(.{2,})$/.exec(query.replace(/[,()"\\*%_]/g, ' ').replace(/\s+/g, ' ').trim());
  if (!m) return [];
  const wanted = Number(m[1]);
  const street = assessorStyle(m[2]!);
  const rows = await searchTerm(street, 50, signal);
  const onStreet = rows.flatMap(r => {
    const a = /^(\d+)\s+(.*)$/.exec(r.address.toUpperCase());
    // whole street words only: "W HEIMAN" is not "W HEIMANN ST" or "W HEIMANSVILLE RD" (audit 22f25e7, P2)
    return a && sameStreet(a[2]!, street) ? [{ hit: r, n: Number(a[1]) }] : [];
  });
  // Attach acres only — nearest house number order must stay (LIVE-10 review).
  return withAcres(
    onStreet.sort((x, y) => Math.abs(x.n - wanted) - Math.abs(y.n - wanted) || x.n - y.n).slice(0, limit).map(x => x.hit),
    signal,
  );
}

/** True when an assessor address's street part is the wanted street, matched on whole words (suffix and unit may follow). */
export function sameStreet(addressStreet: string, street: string): boolean {
  const a = addressStreet.toUpperCase().replace(/\s+/g, ' ').trim();
  return a === street || a.startsWith(`${street} `);
}

/** The parcel with this app ID (ogc_fid), or null. */
async function parcelById(id: number, signal?: AbortSignal): Promise<ParcelHit | null> {
  if (!supabase || !Number.isFinite(id)) return null;
  const client = supabase;
  const { data, error } = await withRpcDeadline(async requestSignal => {
    const response = await client.from('parcels').select('ogc_fid, parcelnumb, address, zoning').eq('ogc_fid', id).limit(1).abortSignal(requestSignal);
    return { data: response.data as ParcelSearchRow[] | null, error: response.error };
  }, SEARCH_TIMEOUT_MS, `no ID answer after ${SEARCH_TIMEOUT_MS / 1000} seconds`, signal);
  if (error) throw new Error(error.message ?? 'The parcel ID lookup failed');
  if (!data?.length) return null;
  const p = data[0] as ParcelSearchRow;
  mark('search-by-id', { ogcFid: p.ogc_fid });
  return { ogcFid: p.ogc_fid, address: p.address || 'Unknown Address', parcelNumber: p.parcelnumb, zoning: p.zoning };
}

async function searchTerm(term: string, limit: number, signal?: AbortSignal): Promise<ParcelHit[]> {
  if (!supabase) throw new Error('the database client is not configured');
  const client = supabase;
  const started = typeof performance !== 'undefined' ? performance.now() : 0;
  const { data, error } = await withRpcDeadline(async requestSignal => {
      // The exact-first lookup is designed for the address and APN expression
      // indexes. The old raw-column ILIKE OR cannot use those indexes.
      const result = await withRpcRetry(async () => {
        const response = await client.rpc('find_planner_parcels', { p_query: term, p_limit: limit })
          .abortSignal(requestSignal);
        return { data: response.data, error: response.error && { ...response.error, status: response.status } };
      }, { signal: requestSignal, waitMs: 250 });
      if (result.error?.code !== 'PGRST202') return result;

      // Older development databases may not expose the RPC. Do not issue a
      // second, expensive query for real production errors or cancellations.
      requestSignal.throwIfAborted();
      const legacyTerm = term.replace(/'/g, '_');
      const apn = legacyTerm.replace(/[^0-9a-z]/gi, '');
      const filters = [`address.ilike.%${legacyTerm}%`, `parcelnumb.ilike.%${legacyTerm}%`];
      if (apn.length >= 3) filters.push(`parcelnumb_no_formatting.ilike.%${apn}%`);
      return client.from('parcels').select('ogc_fid, parcelnumb, address, zoning')
        .or(filters.join(',')).limit(limit).abortSignal(requestSignal);
  }, SEARCH_TIMEOUT_MS, `no answer after ${SEARCH_TIMEOUT_MS / 1000} seconds`, signal);
  if (error) { mark('search-failed', { error: error.message ?? String(error) }); throw new Error(error.message ?? String(error)); }
  mark('search-results', { rows: (data ?? []).length, ms: Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - started) });
  return ((data ?? []) as ParcelSearchRow[]).map(p => ({
    ogcFid: p.ogc_fid,
    address: p.address || 'Unknown Address',
    parcelNumber: p.parcelnumb,
    zoning: p.zoning,
  }));
}

/**
 * LIVE-10: attach deeded acres (read-only select on `parcels`). Signed-out visitors keep the RPC order
 * with no acres (no new grant). A refused or late select leaves acres unset rather than failing the search.
 *
 * When `sortSameAddress` is set (address search only), reorder *within* each same-address group largest
 * first — "0 Martingale Dr" leads with 70.73 ac — without moving a pinned ID/APN hit or scrambling
 * nearest-number order. `nearestOnStreet` calls this without that flag.
 */
export async function withAcres(
  hits: ParcelHit[],
  signal?: AbortSignal,
  opts?: { sortSameAddress?: boolean; preserveFirst?: boolean },
): Promise<ParcelHit[]> {
  if (!hits.length || !supabase) return hits;
  if (!(await hasSession())) return hits;
  const ids = hits.map(h => h.ogcFid);
  try {
    const client = supabase;
    const { data, error } = await withRpcDeadline(async requestSignal => {
      const response = await client.from('parcels').select('ogc_fid, deeded_acres').in('ogc_fid', ids).abortSignal(requestSignal);
      return { data: response.data as Array<{ ogc_fid: number; deeded_acres: number | null }> | null, error: response.error };
    }, ACRES_TIMEOUT_MS, `no acres answer after ${ACRES_TIMEOUT_MS / 1000} seconds`, signal);
    if (error || !data?.length) return hits;
    const acres = new Map(data.map(r => [r.ogc_fid, typeof r.deeded_acres === 'number' && Number.isFinite(r.deeded_acres) ? r.deeded_acres : null]));
    const enriched = hits.map(h => ({ ...h, acres: acres.has(h.ogcFid) ? acres.get(h.ogcFid)! : h.acres ?? null }));
    if (!opts?.sortSameAddress) return enriched;
    if (opts.preserveFirst && enriched.length > 1) {
      return [enriched[0]!, ...sortSameAddressByAcres(enriched.slice(1))];
    }
    return sortSameAddressByAcres(enriched);
  } catch {
    return hits;
  }
}

/** Normalize for same-address grouping: case and spacing only. */
function addressKey(address: string): string {
  return address.toUpperCase().replace(/\s+/g, ' ').trim();
}

/**
 * Keep first-seen address order; within each shared address, largest acres first.
 * Different addresses are not reordered against each other by size.
 */
export function sortSameAddressByAcres(hits: ParcelHit[]): ParcelHit[] {
  if (hits.length < 2) return hits;
  const order: string[] = [];
  const groups = new Map<string, ParcelHit[]>();
  for (const h of hits) {
    const key = addressKey(h.address);
    let group = groups.get(key);
    if (!group) {
      order.push(key);
      group = [];
      groups.set(key, group);
    }
    group.push(h);
  }
  const out: ParcelHit[] = [];
  for (const key of order) {
    const group = groups.get(key)!;
    if (group.length > 1 && group.some(h => h.acres != null && h.acres > 0)) {
      group.sort((a, b) => (b.acres ?? -1) - (a.acres ?? -1) || a.ogcFid - b.ogcFid);
    }
    out.push(...group);
  }
  return out;
}

/** Acres as people read them: "70.73 ac", or null when unknown. */
export function acresLabel(acres: number | null | undefined): string | null {
  if (acres == null || !Number.isFinite(acres) || acres < 0) return null;
  const n = acres >= 10 ? Math.round(acres * 100) / 100 : Math.round(acres * 1000) / 1000;
  return `${n} ac`;
}

/** Open a parcel the way a map click does. `planner` goes straight to its plan. */
export function openParcel(hit: { ogcFid: number | string; address?: string | null; zoning?: string | null }, planner = false): void {
  mark(planner ? 'planner-requested' : 'parcel-opened', { ogcFid: String(hit.ogcFid) });
  document.dispatchEvent(new CustomEvent('openParcelDrawer', {
    detail: { ogc_fid: String(hit.ogcFid), address: hit.address ?? undefined, zoning: hit.zoning ?? undefined, openPlanner: planner },
  }));
}
