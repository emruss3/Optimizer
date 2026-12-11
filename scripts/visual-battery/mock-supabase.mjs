// Local stand-in for the Supabase REST surface: serves pre-fetched REAL
// responses (pulled via the MCP SQL channel) so the visual battery renders
// genuine solver output in a sandbox whose egress blocks supabase.co.
// Unknown requests are logged to misses.log and answered 404 — the recorder.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Default store = the committed fixtures, so `node mock-supabase.mjs` works
// out of the box (CI gate). MOCK_STORE overrides for a local refresh cycle.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = process.env.MOCK_STORE || path.join(HERE, 'fixtures', 'mock_store.json');
const LOG_DIR = process.env.MOCK_LOG_DIR || HERE;
const MISS_LOG = path.join(LOG_DIR, 'mock_misses.log');
const log = (file, line) => { try { fs.appendFileSync(file, line); } catch { /* logging is never fatal */ } };
let store = {};
try { store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')); } catch { store = {}; }
console.log(`mock store: ${STORE_PATH} (${Object.keys(store).length} keys)`);

const seqAt = new Map();
const MOCK_USER = { id: '00000000-0000-0000-0000-0000000000aa', aud: 'authenticated', role: 'authenticated', email: 'owner@mock.test', is_anonymous: false, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
const ALIAS = { fn_generate_mf_site_plan_v2_app: 'fn_generate_mf_site_plan_v2' };

const keyFor = (path, body) => {
  // RPC calls key on fn name + the discriminating args; table reads key on path.
  const m = path.match(/\/rest\/v1\/rpc\/(\w+)/);
  if (!m) return `GET ${path.split('?')[0]}`;
  // fn_generate_mf_site_plan_v2_app (release feedback-steer-mf-1) answers exactly as fn_generate_mf_site_plan_v2 while no
  // notes are stored, which is what the recorded answers are: it reads them.
  const fn = ALIAS[m[1]] ?? m[1];
  let args = {};
  try { args = JSON.parse(body || '{}'); } catch { /* noop */ }
  const fid = args.p_ogc_fid ?? args.ogc_fid ?? '';
  const use = args.p_use ?? args.p_typology ?? '';
  // 2026-11-03 by-right subdivision: an override (p_opt) and the flood hold
  // (p_flood) are different answers from the same function — they key apart.
  const opt = args.p_opt && typeof args.p_opt === 'object' && Object.keys(args.p_opt).length > 0 ? `:${JSON.stringify(args.p_opt)}` : '';
  const flood = typeof args.p_flood === 'string' && args.p_flood ? `:${args.p_flood}` : '';
  // a rezoning scenario compiles to its own answer (p_user_intent.rezone_district), and a plan drawn on a given context
  // is that context's answer when the store holds one for it (rezoned plans), else the parcel's
  const intent = args.p_user_intent && typeof args.p_user_intent === 'object' && args.p_user_intent.rezone_district ? `:rezone=${String(args.p_user_intent.rezone_district).toUpperCase()}` : '';
  const base = `rpc:${fn}:${fid}:${use}${opt}${flood}${intent}`;
  const product = fn === 'fn_plan_financials_app' ? args.p_plan?.product ?? 'mf' : null;
  if (product && `${base}:product=${product}` in store) return `${base}:product=${product}`;
  if (args.p_context_id && `${base}:ctx=${args.p_context_id}` in store) return `${base}:ctx=${args.p_context_id}`;
  return base;
};

http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    // the gated entry (fn_engine_call, 2026-12-10) answers as the engine function it names, with that function's arguments
    if (/\/rest\/v1\/rpc\/fn_engine_call(\?|$)/.test(req.url)) {
      try {
        const call = JSON.parse(body || '{}');
        if (typeof call.p_fn === 'string' && /^\w+$/.test(call.p_fn)) { req.url = `/rest/v1/rpc/${call.p_fn}`; body = JSON.stringify(call.p_args ?? {}); }
      } catch { /* noop */ }
    }
    // supabase-js auth endpoints: no session, cleanly.
    if (req.url.startsWith('/auth/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      // MOCK_SESSION=1: a guest session for the signed-in-only calls (financials, feedback). The token is a
      // placeholder; the recorded answers were taken live through the signed-in wrapper.
      if (process.env.MOCK_SESSION && req.method === 'POST' && req.url.startsWith('/auth/v1/signup')) {
        const now = Math.floor(Date.now() / 1000);
        const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
        res.end(JSON.stringify({ access_token: 'mock-guest', refresh_token: 'mock-guest', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user }));
        return;
      }
      // MOCK_SESSION=1: a password sign-in and the user behind it, so the signed-in screens can be driven locally
      if (process.env.MOCK_SESSION && req.method === 'POST' && req.url.startsWith('/auth/v1/token')) {
        const now = Math.floor(Date.now() / 1000);
        res.end(JSON.stringify({ access_token: 'mock-user', refresh_token: 'mock-user', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: MOCK_USER }));
        return;
      }
      // a mock token names the mock user whatever the mode: the battery's SIGNED_IN=1 stores one without MOCK_SESSION
      if (req.method === 'GET' && req.url.startsWith('/auth/v1/user') && /Bearer mock-/.test(String(req.headers.authorization ?? ''))) {
        res.end(JSON.stringify(MOCK_USER));
        return;
      }
      res.end(JSON.stringify({ session: null, user: null }));
      return;
    }
    // Opt-in synthetic financing so the artifact audit can exercise real downloads
    // without pricing from production or changing the historical capture.
    if (process.env.AUDIT_MOCK_FINANCE === '1' && !(keyFor(req.url, body) in store)) {
      const rpc = req.url.match(/^\/rest\/v1\/rpc\/(fn_plan_financials_app|fn_proforma_sources_app)$/)?.[1];
      if (rpc) {
        const { p_ogc_fid: fid, p_plan: plan, p_opt: opt } = JSON.parse(body || '{}');
        const send = data => {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(data));
        };
        if (rpc === 'fn_proforma_sources_app') {
          send({ version: 'synthetic-audit-v1',
            parcel: { ogc_fid: fid, county: 'Fixture County' },
            assumptions: [], market: [], tax: [], staffing: [], income: [], comps: [],
            market_rent: [{ market: 'Fixture', area: 'metro', unit_type: '1br', rent_month: 1450, net_sf: 770, source: 'Synthetic export fixture' }],
          });
        } else {
          const sale = ['th', 'sfd'].includes(plan?.product);
          const units = Number(plan?.metrics?.units ?? plan?.n_homes ?? 0);
          if (units <= 0) { send({ available: false, reason: 'plan_required' }); return; }
          const gsf = Number(sale ? (opt?.home_sf ?? plan?.home_sf ?? 1800) * units : plan?.metrics?.gsf ?? units * 1100);
          const vertical = Math.round(gsf * 175), sitework = units * 19000, fees = units * 1100;
          send({
            available: true, version: 'synthetic-audit-v1', model: 'Synthetic audit only', units,
            uses: { land: 0, city_fees: fees, sitework, total_uses: vertical + sitework + fees },
            revenue: sale ? { gross_sales: units * 430000 } : { hold_years: 5 },
            budget: [
              { line: 'Vertical construction', category: 'vertical', qty: gsf, rate: 175, amount: vertical },
              { line: 'Sitework', category: 'sitework', amount: sitework },
              { line: 'Permit and capacity fees', category: 'permit', amount: fees },
            ],
            unit_program: { units, by_type: [{ unit_type: '1br', units, net_sf: 770, rent_month: 1450 }] },
            flags: ['test_fixture_not_the_engine_model'],
          });
        }
        return;
      }
    }
    if (process.env.MOCK_SESSION) {
      // a saved plan comes back as stored, with an id (sitePlanStorage reads the row it inserted)
      if (req.method === 'POST' && req.url.startsWith('/rest/v1/site_plans')) {
        let row = {};
        try { row = JSON.parse(body || '{}'); } catch { /* noop */ }
        const saved = { ...(Array.isArray(row) ? row[0] : row), id: `mock-plan-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        const single = String(req.headers.accept ?? '').includes('vnd.pgrst.object');
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify(single ? saved : [saved]));
        return;
      }
      // A test proforma, labelled as one: figures follow from the plan's own units and floor area, so a change
      // to the plan moves them. Not the engine's model; it exists to drive the screens locally.
      if (req.url.startsWith('/rest/v1/rpc/fn_plan_financials_app') && !(keyFor(req.url, body) in store)) {
        let a = {};
        try { a = JSON.parse(body || '{}'); } catch { /* noop */ }
        const m = a.p_plan?.metrics ?? {};
        const units = Number(m.units ?? a.p_plan?.n_homes ?? 0), gsf = Number(m.gsf ?? units * 1000);
        const cost = Math.round(gsf * 245 + units * 18000 + 2_500_000);
        const noi = Math.round(units * 13200 * (a.p_opt?.use_market_stats === false ? 0.97 : 1));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(units > 0 ? {
          available: true, version: 'mock_v1', model: 'Test proforma (mock)', units,
          uses: { total_uses: cost, per_unit: Math.round(cost / units), land: 2_500_000 },
          revenue: { stabilized_noi: noi, hold_years: a.p_opt?.hold_years ?? 5 },
          returns: { profit: Math.round(noi / 0.055 - cost), margin_on_cost: (noi / 0.055 - cost) / cost },
          yield_and_coverage: { stabilized_yield_on_cost: noi / cost },
          flags: ['test_fixture_not_the_engine_model'],
        } : { available: false, reason: 'plan_required' }));
        return;
      }
    }
    // A multi-call search (fn_sf_v1_deep_search): the store holds the calls in order under
    // seq:<fn>:<fid>. The first call carries no search id and starts at the top; each later
    // call gets the next reply, and the last reply repeats once the search is done.
    const seqM = req.url.match(/\/rest\/v1\/rpc\/(\w+)/);
    if (seqM) {
      let a = {};
      try { a = JSON.parse(body || '{}'); } catch { /* noop */ }
      const seqKey = `seq:${seqM[1]}:${a.p_ogc_fid ?? ''}`;
      const calls = store[seqKey];
      if (Array.isArray(calls) && calls.length > 0) {
        const at = a.p_search_id == null ? 0 : Math.min((seqAt.get(seqKey) ?? 0) + 1, calls.length - 1);
        seqAt.set(seqKey, at);
        log(MISS_LOG.replace('misses', 'hits'), `${Date.now()} HIT ${seqKey} #${at}\n`);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(calls[at]));
        return;
      }
    }
    const key = keyFor(req.url, body);
    if (key in store) {
      log(MISS_LOG.replace('misses', 'hits'), `${Date.now()} HIT ${key}\n`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(store[key]));
      return;
    }
    // Table reads default to empty sets rather than errors (site_plans etc.)
    if (!req.url.includes('/rpc/')) {
      log(MISS_LOG, `TABLE ${req.method} ${req.url}\n`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('[]');
      return;
    }
    log(MISS_LOG, `${key}\t${req.url}\t${body.slice(0, 300)}\n`);
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ message: `mock miss: ${key}` }));
  });
}).listen(Number(process.env.MOCK_PORT ?? 54321), () => console.log(`mock supabase on :${process.env.MOCK_PORT ?? 54321}`));
