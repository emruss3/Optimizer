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
  return `rpc:${fn}:${fid}:${use}${opt}${flood}`;
};

http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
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
      res.end(JSON.stringify({ session: null, user: null }));
      return;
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
}).listen(54321, () => console.log('mock supabase on :54321'));
