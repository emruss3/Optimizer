import { createClient } from '@supabase/supabase-js';
import { withRpcDeadline, withRpcRetry } from './rpcRetry';

type PricingInput = { p_ogc_fid: number; p_plan: Record<string, unknown>; p_opt: object };
type PublicPlannerArgs = {
  find_planner_parcels: { p_query: string; p_limit: number };
  get_parcel_by_id: { p_ogc_fid: number };
  fn_plan_financials_app: PricingInput;
  fn_plan_land_value_app: PricingInput;
  fn_proforma_sources_app: { p_ogc_fid: number };
};

/** Build an app-origin request for RPCs and the exact-ID table read only. The
 * older development databases' legacy search path stays direct. */
export function plannerGatewayFetch(databaseUrl: string, send: typeof fetch = fetch): typeof fetch {
  const db = new URL(databaseUrl);
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.origin !== db.origin) return send(input, init);
    let call: string, args: unknown;
    const rpc = method === 'POST' ? /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname) : null;
    const id = method === 'GET' && url.pathname === '/rest/v1/parcels' && url.searchParams.get('limit') === '1'
      ? /^eq\.(\d+)$/.exec(url.searchParams.get('ogc_fid') ?? '') : null;
    if (rpc) {
      call = rpc[1]!;
      const serialized = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}');
      args = typeof serialized === 'string' ? JSON.parse(serialized) : {};
    } else if (id) {
      call = 'parcel_by_id';
      args = { p_ogc_fid: Number(id[1]) };
    } else {
      return send(input, init);
    }
    return send('/api/public-planner', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ call, args }),
      signal: init?.signal ?? (input instanceof Request ? input.signal : null),
    });
  };
}

/** Only existing public reads. Private projects, scenarios and writes still use the signed-in client. */
export function createPublicPlannerDb(url: string, publishableKey: string, clientFetch?: typeof fetch) {
  // Explicitly use the public project key, not a user token. This never initializes
  // Auth or waits for the account client's session refresh/storage lock.
  const client = createClient(url, publishableKey, {
    accessToken: async () => null,
    ...(clientFetch ? { global: { fetch: clientFetch } } : {}),
  });
  return {
    rpc: <Name extends keyof PublicPlannerArgs>(name: Name, args: PublicPlannerArgs[Name]) => client.rpc(name, args),
    parcels: () => client.from('parcels').select('ogc_fid, parcelnumb, address, zoning'),
  };
}

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const publicPlannerDb = url && key
  ? createPublicPlannerDb(url, key, import.meta.env.VITE_PUBLIC_PLANNER_GATEWAY === '1' ? plannerGatewayFetch(url) : undefined)
  : null;

/** The drawer and command palette should open the same public record and share the same deadline. */
export async function fetchPlannerParcelRecord(ogcFid: number, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  const client = publicPlannerDb;
  if (!client) throw new Error('the database client is not configured');
  if (!Number.isSafeInteger(ogcFid) || ogcFid <= 0) throw new Error('invalid parcel ID');
  const { data, error } = await withRpcDeadline(requestSignal => withRpcRetry(async () => {
    const r = await client.rpc('get_parcel_by_id', { p_ogc_fid: ogcFid }).abortSignal(requestSignal);
    return { data: r.data, error: r.error && { ...r.error, status: r.status } };
  }, { signal: requestSignal, waitMs: 250 }), 12_000, 'the parcel record did not respond in 12 seconds', signal);
  if (error) throw new Error(error.message ?? 'parcel record unavailable');
  const row = Array.isArray(data) ? data[0] : data;
  return row && typeof row === 'object' ? row as Record<string, unknown> : null;
}
