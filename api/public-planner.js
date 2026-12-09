// The browser can reach the app even when its direct trip to the Data API fails.
// Relay only the existing public planner reads. No caller token, arbitrary URL,
// table filter or RPC name outside this list is forwarded.
const CALLS = new Set([
  'find_planner_parcels', 'get_parcel_by_id', 'fn_plan_financials_app',
  'fn_plan_land_value_app', 'fn_proforma_sources_app', 'parcel_by_id',
]);
const PARCEL_COLUMNS = 'ogc_fid,parcelnumb,address,zoning';
const MAX_BODY = 96_000;
const object = value => value != null && typeof value === 'object' && !Array.isArray(value);
const validId = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

function publicKey(value) {
  if (typeof value !== 'string') return null;
  if (/^sb_publishable_[\w-]+$/.test(value)) return { key: value, legacy: false };
  try {
    const parts = value.split('.');
    if (parts.length === 3 && JSON.parse(Buffer.from(parts[1], 'base64url').toString()).role === 'anon') {
      return { key: value, legacy: true };
    }
  } catch { /* invalid configured key */ }
  return null;
}

async function boundedJson(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  let size = 0, input = '';
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return JSON.parse(input + decoder.decode());
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel(); return null; }
    input += decoder.decode(value, { stream: true });
  }
}

export async function handle(request, env = process.env, fetchImpl = fetch) {
  if (request.method !== 'POST') return json(405, { message: 'Use POST for planner reads' });
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) return json(415, { message: 'Expected JSON' });
  if (Number(request.headers.get('content-length')) > MAX_BODY) return json(413, { message: 'The planner read is too large' });
  let body;
  try { body = await boundedJson(request); } catch { return json(400, { message: 'Invalid planner read' }); }
  if (!object(body) || !CALLS.has(body.call) || !object(body.args)) return json(400, { message: 'Invalid planner read' });
  const { call, args } = body;
  let safe;
  if (call === 'find_planner_parcels') {
    if (typeof args.p_query !== 'string' || args.p_query.trim().length < 2 || args.p_query.length > 256 ||
      !Number.isSafeInteger(args.p_limit) || args.p_limit < 0 || args.p_limit > 50) return json(400, { message: 'Invalid parcel search' });
    safe = { p_query: args.p_query, p_limit: args.p_limit };
  } else {
    if (!validId(args.p_ogc_fid)) return json(400, { message: 'Invalid parcel ID' });
    safe = { p_ogc_fid: args.p_ogc_fid };
    if (call === 'fn_plan_financials_app' || call === 'fn_plan_land_value_app') {
      if (!object(args.p_plan) || !object(args.p_opt)) return json(400, { message: 'Pricing needs a plan and options' });
      safe = { ...safe, p_plan: args.p_plan, p_opt: args.p_opt };
    }
  }
  const auth = publicKey(env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY);
  let target;
  try { target = new URL(env.VITE_SUPABASE_URL || env.SUPABASE_URL); } catch { /* stop below */ }
  if (!auth || target?.protocol !== 'https:') return json(503, { message: 'Public planner service is not configured' });
  // Ignore every request header except the protocol checks above. In particular,
  // a user token can neither turn this into a private read nor be sent upstream.
  const headers = { apikey: auth.key, ...(auth.legacy ? { authorization: `Bearer ${auth.key}` } : {}), 'content-type': 'application/json' };
  const byId = call === 'parcel_by_id';
  const path = byId ? '/rest/v1/parcels' : `/rest/v1/rpc/${call}`;
  const url = new URL(path, target.origin);
  if (byId) {
    url.searchParams.set('select', PARCEL_COLUMNS);
    url.searchParams.set('ogc_fid', `eq.${safe.p_ogc_fid}`);
    url.searchParams.set('limit', '1');
  }
  const short = byId || call === 'find_planner_parcels' || call === 'get_parcel_by_id';
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(short ? 8_000 : 20_000)]);
    const r = await fetchImpl(url, { method: byId ? 'GET' : 'POST', headers, signal, redirect: 'error',
      ...(byId ? {} : { body: JSON.stringify(safe) }) });
    const result = await r.json();
    if (r.ok) return json(200, result);
    const code = typeof result?.code === 'string' && /^[A-Z0-9]{5,12}$/.test(result.code) ? result.code : undefined;
    const status = [400, 401, 403, 404, 422, 429, 503, 504].includes(r.status) ? r.status : 502;
    return json(status, { code, message: code === '57014' ? 'The database reached its statement timeout' : 'The database could not complete this planner read' });
  } catch (error) {
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return json(timeout ? 504 : 503, { message: timeout ? 'The planner service took too long' : 'The planner service is unreachable' });
  }
}

export default { fetch: request => handle(request) };
