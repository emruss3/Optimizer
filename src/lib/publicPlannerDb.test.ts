// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createPublicPlannerDb, plannerGatewayFetch } from './publicPlannerDb';
import { handle } from '../../api/public-planner.js';

describe('public planner transport', () => {
  it('sends lookup, parcel and pricing reads without initializing or waiting for account Auth', async () => {
    const request = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    const publicKey = 'mock-public-project-key';
    const client = createPublicPlannerDb('https://public-planner.invalid', publicKey, request);
    const ctl = new AbortController();

    await Promise.all([
      client.rpc('find_planner_parcels', { p_query: '3004 Brightwood Ave', p_limit: 10 }).abortSignal(ctl.signal),
      client.rpc('get_parcel_by_id', { p_ogc_fid: 594571 }).abortSignal(ctl.signal),
      client.rpc('fn_plan_financials_app', { p_ogc_fid: 594571, p_plan: { product: 'sfd', n_homes: 1 }, p_opt: {} }).abortSignal(ctl.signal),
      client.rpc('fn_proforma_sources_app', { p_ogc_fid: 594571 }).abortSignal(ctl.signal),
      client.parcels().eq('ogc_fid', 594571).limit(1).abortSignal(ctl.signal),
    ]);

    expect(request.mock.calls.map(([url]) => new URL(String(url)).pathname).sort()).toEqual([
      '/rest/v1/parcels',
      '/rest/v1/rpc/find_planner_parcels',
      '/rest/v1/rpc/fn_plan_financials_app',
      '/rest/v1/rpc/fn_proforma_sources_app',
      '/rest/v1/rpc/get_parcel_by_id',
    ]);
    for (const [, init] of request.mock.calls) {
      const headers = new Headers(init?.headers);
      expect(headers.get('apikey')).toBe(publicKey);
      expect(headers.get('authorization')).toBe(`Bearer ${publicKey}`);
      expect(init?.signal).toBe(ctl.signal);
    }
    expect(client).not.toHaveProperty('auth');
  });
});

describe('same-origin public planner gateway', () => {
  const db = 'https://public-planner.invalid';
  const env = { VITE_SUPABASE_URL: db, VITE_SUPABASE_ANON_KEY: 'sb_publishable_test' };
  const result = () => new Response('[]', { headers: { 'content-type': 'application/json' } });
  const post = (call: string, args: object) => new Request('https://app.invalid/api/public-planner', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer caller-token' },
    body: JSON.stringify({ call, args }),
  });

  it('routes actual SDK lookup, exact ID and pricing requests through the application origin', async () => {
    const upstream = vi.fn<typeof fetch>().mockImplementation(async () => result());
    const browser = vi.fn<typeof fetch>().mockImplementation(async (url, init) =>
      handle(new Request(new URL(String(url), 'https://app.invalid'), init), env, upstream));
    const client = createPublicPlannerDb(db, env.VITE_SUPABASE_ANON_KEY, plannerGatewayFetch(db, browser));
    const ctl = new AbortController();
    const plan = { product: 'sfd', n_homes: 1 };
    const answers = await Promise.all([
      client.rpc('find_planner_parcels', { p_query: '3004 Brightwood Ave', p_limit: 10 }).abortSignal(ctl.signal),
      client.parcels().eq('ogc_fid', 594571).limit(1).abortSignal(ctl.signal),
      client.rpc('fn_plan_financials_app', { p_ogc_fid: 594571, p_plan: plan, p_opt: {} }).abortSignal(ctl.signal),
    ]);
    expect(answers.map(answer => answer.error)).toEqual([null, null, null]);
    expect(browser.mock.calls.map(([url]) => url)).toEqual(Array(3).fill('/api/public-planner'));
    expect(browser.mock.calls.every(([, init]) => init?.signal === ctl.signal && init.credentials === 'omit')).toBe(true);
    expect(upstream.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      '/rest/v1/rpc/find_planner_parcels', '/rest/v1/parcels', '/rest/v1/rpc/fn_plan_financials_app',
    ]);
    expect(new URL(String(upstream.mock.calls[1]?.[0])).searchParams.get('ogc_fid')).toBe('eq.594571');
    expect(JSON.parse(String(upstream.mock.calls[2]?.[1]?.body))).toEqual({ p_ogc_fid: 594571, p_plan: plan, p_opt: {} });
    expect(upstream.mock.calls.every(([, init]) => new Headers(init?.headers).get('authorization') === null)).toBe(true);
  });

  it('rejects unknown operations, invalid inputs and nonpublic server credentials without making a request', async () => {
    const upstream = vi.fn<typeof fetch>();
    expect((await handle(post('fn_delete_plan', { p_ogc_fid: 594571 }), env, upstream)).status).toBe(400);
    expect((await handle(post('parcel_by_id', { p_ogc_fid: '1&select=*' }), env, upstream)).status).toBe(400);
    expect((await handle(post('fn_plan_financials_app', { p_ogc_fid: 594571, p_plan: [] }), env, upstream)).status).toBe(400);
    expect((await handle(post('get_parcel_by_id', { p_ogc_fid: 594571 }), { ...env, VITE_SUPABASE_ANON_KEY: 'sb_secret_server' }, upstream)).status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('drops the caller token, ignores extra arguments and preserves retryable database codes', async () => {
    const upstream = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response('{"code":"57014","message":"raw internal hint"}', { status: 500 }));
    const r = await handle(post('get_parcel_by_id', { p_ogc_fid: 594571, p_private: true }), env, upstream);
    const init = upstream.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('authorization')).toBeNull();
    expect(JSON.parse(String(init?.body))).toEqual({ p_ogc_fid: 594571 });
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ code: '57014', message: 'The database reached its statement timeout' });
  });
});
