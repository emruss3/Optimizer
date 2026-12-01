// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ token: 'user-token' as string | null, guests: true, guestStarts: 0 }));
vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: session.token ? { access_token: session.token } : null } }),
      signInAnonymously: async () => {
        session.guestStarts++;
        return session.guests ? { data: { session: { access_token: 'guest-token' } }, error: null } : { data: { session: null }, error: { message: 'Anonymous sign-ins are disabled' } };
      },
    },
    rpc: async () => ({ data: null, error: null }),
  },
}));

import { describeChanges, engineFeedbackLine, guidedVerdict, leversProductOf, keptChanges, mergeChanges, planForFeedback, productOf, requestPlanFeedback, startingChanges, type FeedbackLevers } from './planFeedback';

// the server function is plain JavaScript outside the app's sources
interface Fn {
  handle(request: Request, env?: Record<string, string | undefined>, fetchImpl?: typeof fetch, ask?: (conn: unknown, req: Record<string, unknown>) => Promise<{ answer: unknown; model: string }>): Promise<Response>;
  feedbackSchema(levers: unknown): { properties: Record<string, { enum?: string[]; properties?: Record<string, { enum?: string[]; items?: { properties?: Record<string, { enum?: string[] }> } }> }>; required: string[] };
  checkChanges(changes: unknown, levers: unknown): { pattern: string | null; params: Record<string, number | boolean> };
  buildUserText(o: Record<string, unknown>): string;
  imageBlock(s: unknown): { type: string; source: { media_type: string } } | null;
  allowedAccounts(env: Record<string, string | undefined>): string[];
  clientFor(request: Request, env: Record<string, string | undefined>): { model: string; direct: boolean } | null;
  KEEP: string;
}
const path = '../../../../api/plan-feedback.js';
const load = async (): Promise<Fn> => (await import(/* @vite-ignore */ path)) as Fn;

const LEVERS: FeedbackLevers = {
  product: 'single_family',
  patterns: ['loop', 'single', 'grid'],
  settings: [
    { key: 'block_len_max_ft', kind: 'num', min: 800, max: 1600, step: 100, current: 1200 },
    { key: 'cul_de_sac_min_lots', kind: 'num', min: 2, max: 5, step: 1, current: 3 },
    { key: 'ring_depth_adaptive', kind: 'bool', min: null, max: null, step: null, current: null },
  ],
};
const ENV = { VITE_SUPABASE_URL: 'https://db.example', VITE_SUPABASE_ANON_KEY: 'anon', AI_GATEWAY_API_KEY: 'gateway-key', PLAN_FEEDBACK_ALLOWED_EMAILS: 'owner@example.com' };
const post = (body: unknown, headers: Record<string, string> = { authorization: 'Bearer user-token' }) =>
  new Request('https://app.example/api/plan-feedback', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const supabaseUser = (email = 'Owner@Example.com', ok = true, guest = false) => (async (input: RequestInfo | URL) =>
  String(input).includes('/auth/v1/user') ? (ok ? Response.json({ id: 'u1', email: guest ? '' : email, is_anonymous: guest }) : new Response('{}', { status: 401 })) : new Response('{}', { status: 404 })) as typeof fetch;
const ANSWER = {
  reading: 'The street serves too few lots.', category: 'street_layout', scope: 'district', lesson: 'Put lots on both sides of every street.',
  engine_can_change: true, why_not: '', reply: 'Try a grid with shorter blocks.',
  changes: { pattern: 'grid', settings: [{ key: 'block_len_max_ft', value: 940 }, { key: 'made_up_key', value: 3 }] },
};

describe('the plan feedback function', () => {
  it('serves a signed-in user on the list only, and nobody without a list or a model service', async () => {
    const fn = await load();
    const ask = vi.fn(async (_conn: unknown, _req: Record<string, unknown>) => ({ answer: ANSWER, model: 'claude' }));
    expect((await fn.handle(new Request('https://app.example/api/plan-feedback'), ENV, supabaseUser(), ask)).status).toBe(405);
    expect((await fn.handle(post({ note: 'too few lots' }, {}), ENV, supabaseUser(), ask)).status).toBe(401);
    expect((await fn.handle(post({ note: 'too few lots' }), ENV, supabaseUser('Owner@Example.com', false), ask)).status).toBe(401);
    expect((await fn.handle(post({ note: 'too few lots' }), ENV, supabaseUser('someone@elsewhere.example'), ask)).status).toBe(403);
    // no deployment list and not trusted in the database: refused for the account, not for the deployment
    expect((await fn.handle(post({ note: 'too few lots' }), { ...ENV, PLAN_FEEDBACK_ALLOWED_EMAILS: undefined }, supabaseUser(), ask)).status).toBe(403);
    expect((await fn.handle(post({ note: 'too few lots' }), { ...ENV, AI_GATEWAY_API_KEY: undefined }, supabaseUser(), ask)).status).toBe(503);
    expect((await fn.handle(post({ note: 'no' }), ENV, supabaseUser(), ask)).status).toBe(400);
    expect(ask).not.toHaveBeenCalled();
    // guests: admitted by `*` or by `guests` beside the named accounts, refused with their own sentence otherwise
    const guest = await fn.handle(post({ note: 'too few lots' }), ENV, supabaseUser('', true, true), ask);
    expect(guest.status).toBe(403);
    expect((await guest.json()).error).toBe('The AI editor needs an account on this deployment.');
    expect(ask).not.toHaveBeenCalled();
    expect((await fn.handle(post({ note: 'too few lots' }), { ...ENV, PLAN_FEEDBACK_ALLOWED_EMAILS: 'owner@example.com, guests' }, supabaseUser('', true, true), ask)).status).toBe(200);
    expect((await fn.handle(post({ note: 'too few lots' }), { ...ENV, PLAN_FEEDBACK_ALLOWED_EMAILS: '*' }, supabaseUser('', true, true), ask)).status).toBe(200);
    // `guests` admits guests only, not every account
    expect((await fn.handle(post({ note: 'too few lots' }), { ...ENV, PLAN_FEEDBACK_ALLOWED_EMAILS: 'guests' }, supabaseUser('someone@elsewhere.example'), ask)).status).toBe(403);
    ask.mockClear();
    // the photoreal list stands in when the feedback list is unset
    expect(fn.allowedAccounts({ PHOTOREAL_ALLOWED_EMAILS: 'A@b.c, *' })).toEqual(['a@b.c', '*']);
  });

  it('admits an account on the database trusted list without any deployment list', async () => {
    const fn = await load();
    const ask = vi.fn(async (_conn: unknown, _req: Record<string, unknown>) => ({ answer: ANSWER, model: 'claude' }));
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const db = (trusted: unknown, status = 200) => (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes('/auth/v1/user')) return Response.json({ id: 'u1', email: 'owner@example.com', is_anonymous: false });
      if (url.endsWith('/rest/v1/rpc/fn_plan_feedback_allowed')) return Response.json(trusted, { status });
      return new Response('{}', { status: 404 });
    }) as typeof fetch;
    const env = { ...ENV, PLAN_FEEDBACK_ALLOWED_EMAILS: undefined };
    expect((await fn.handle(post({ note: 'too few lots' }), env, db(true), ask)).status).toBe(200);
    // asked as the user: their bearer and the public key, never a service key
    const rpc = calls.find(c => c.url.endsWith('/rpc/fn_plan_feedback_allowed'));
    expect(rpc?.init?.method).toBe('POST');
    expect((rpc?.init?.headers as Record<string, string>).authorization).toBe('Bearer user-token');
    expect((rpc?.init?.headers as Record<string, string>).apikey).toBe('anon');
    expect((await fn.handle(post({ note: 'too few lots' }), env, db(false), ask)).status).toBe(403);
    expect((await fn.handle(post({ note: 'too few lots' }), env, db({ message: 'nope' }, 400), ask)).status).toBe(403);
    // a deployment list that names someone else still lets the trusted account in
    expect((await fn.handle(post({ note: 'too few lots' }), { ...ENV, PLAN_FEEDBACK_ALLOWED_EMAILS: 'someone@elsewhere.example' }, db(true), ask)).status).toBe(200);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('names why the model call failed: a rejected key, a model the key cannot use, a busy service', async () => {
    const fn = (await load()) as Fn & { modelFailure(err: unknown, conn: unknown): [number, { error: string; reason: string }] };
    const fail = (status: number) => vi.fn(async () => { throw Object.assign(new Error(`status ${status}`), { status }); });
    const r401 = await fn.handle(post({ note: 'too few lots' }), ENV, supabaseUser(), fail(401));
    expect(r401.status).toBe(503);
    const b401 = await r401.json();
    expect(b401.reason).toBe('credentials');
    expect(b401.error).toContain('AI_GATEWAY_API_KEY');
    expect(b401.error).not.toContain('gateway-key');
    expect(fn.modelFailure({ status: 403 }, { direct: true, model: 'claude-opus-5-5' })[1].error).toContain('ANTHROPIC_API_KEY');
    expect(fn.modelFailure({ status: 404 }, { direct: true, model: 'claude-opus-5-5' })).toEqual([503, expect.objectContaining({ reason: 'model' })]);
    expect(fn.modelFailure({ status: 429 }, {})[1].reason).toBe('busy');
    expect(fn.modelFailure(new Error('socket hang up'), {})).toEqual([502, expect.objectContaining({ reason: 'model_error' })]);
    // anything else carries the model service's own words, so the next try names the cause; never a key
    const said = fn.modelFailure({ status: 400, message: 'raw', error: { error: { type: 'invalid_request_error', message: 'Your credit balance is too low (key sk-ant-api03-abcdefghijklmnop)' } } }, {})[1].error;
    expect(said).toBe('Claude could not read the note: 400 invalid_request_error — Your credit balance is too low (key sk-…)');
    expect(fn.modelFailure({}, {})[1].error).toBe('Claude could not read the note just now. Try again in a minute.');
  });

  it('returns the reading with only the settings the engine accepts, inside their limits', async () => {
    const fn = await load();
    const ask = vi.fn(async (_conn: unknown, _req: Record<string, unknown>) => ({ answer: ANSWER, model: 'anthropic/claude-opus-5-5' }));
    const res = await fn.handle(post({ note: 'The street serves too few lots', levers: LEVERS, plan: { lots: 5 } }), ENV, supabaseUser(), ask);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ category: 'street_layout', scope: 'district', engineCanChange: true, lesson: 'Put lots on both sides of every street.' });
    expect(body.changes).toEqual({ pattern: 'grid', params: { block_len_max_ft: 900 } });
    expect(body.whyNot).toBeNull();
    // the note and the levers reached the model call; the key never left the server
    const req = ask.mock.calls[0]![1] as unknown as { note: string; levers: unknown };
    expect(req.note).toBe('The street serves too few lots');
    expect(JSON.stringify(body)).not.toContain('gateway-key');
  });

  it('says it failed, without the model service\'s words, when the call fails', async () => {
    const fn = await load();
    const res = await fn.handle(post({ note: 'make it nicer' }), ENV, supabaseUser(), async () => { throw new Error('upstream secret detail'); });
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });

  it('builds its answer format from the engine\'s own lists', async () => {
    const fn = await load();
    const schema = fn.feedbackSchema(LEVERS);
    expect(schema.properties.changes!.properties!.pattern!.enum).toEqual([fn.KEEP, 'loop', 'single', 'grid']);
    expect(schema.properties.changes!.properties!.settings!.items!.properties!.key!.enum).toEqual(['block_len_max_ft', 'cul_de_sac_min_lots', 'ring_depth_adaptive']);
    expect(schema.required).toContain('changes');
    // an engine that takes no settings: no changes in the answer at all
    expect(fn.feedbackSchema({ patterns: [], settings: [] }).properties.changes).toBeUndefined();
  });

  it('checks every proposed setting: unknown keys and patterns dropped, values clamped and snapped, no-ops removed', async () => {
    const fn = await load();
    expect(fn.checkChanges({ pattern: 'spiral', settings: [{ key: 'block_len_max_ft', value: 5000 }, { key: 'cul_de_sac_min_lots', value: 3 }, { key: 'ring_depth_adaptive', value: 1 }] }, LEVERS))
      .toEqual({ pattern: null, params: { block_len_max_ft: 1600, ring_depth_adaptive: true } });
    expect(fn.checkChanges({ pattern: fn.KEEP, settings: [{ key: 'block_len_max_ft', value: 100 }] }, LEVERS)).toEqual({ pattern: null, params: { block_len_max_ft: 800 } });
    expect(fn.checkChanges(null, LEVERS)).toEqual({ pattern: null, params: {} });
  });

  it('puts the note last, after the plan, the settings and what was said before', async () => {
    const fn = await load();
    const text = fn.buildUserText({ note: 'NOTE', plan: { lots: 5 }, levers: LEVERS, prior: { parcel_notes: [{ note: 'earlier' }], lessons: [{ lesson: 'L', times: 3 }] } });
    expect(text.indexOf('Plan on screen')).toBeLessThan(text.indexOf('Settings the engine accepts'));
    expect(text.indexOf('Notes already made')).toBeLessThan(text.indexOf('NOTE'));
    expect(text.trim().endsWith('NOTE')).toBe(true);
  });

  it('takes a PNG or JPEG picture only, of a sensible size', async () => {
    const fn = await load();
    const big = `data:image/jpeg;base64,${Buffer.from(new Uint8Array(4000).fill(7)).toString('base64')}`;
    expect(fn.imageBlock(big)?.source.media_type).toBe('image/jpeg');
    expect(fn.imageBlock('data:image/gif;base64,AAAA')).toBeNull();
    expect(fn.imageBlock('data:image/png;base64,AAAA')).toBeNull();
  });

  it('reaches Claude directly with an Anthropic key, else through the gateway', async () => {
    const fn = await load();
    const r = post({});
    expect(fn.clientFor(r, { ANTHROPIC_API_KEY: 'k' })).toMatchObject({ model: 'claude-opus-5-5', direct: true });
    expect(fn.clientFor(r, { AI_GATEWAY_API_KEY: 'g' })).toMatchObject({ model: 'anthropic/claude-opus-5-5', direct: false });
    expect(fn.clientFor(r, { CLAUDE_API_KEY: 'k' })).toMatchObject({ direct: true });
    expect(fn.clientFor(r, {})).toBeNull();
  });
});

describe('the app side of plan feedback', () => {
  it('merges changes into the plan options: a pattern replaces, settings join the params, the loop is no pattern', () => {
    expect(mergeChanges({ params: { a: 1 }, lot_w_ft: 50 }, { pattern: 'grid', params: { b: 2 } })).toEqual({ params: { a: 1, b: 2 }, lot_w_ft: 50, pattern: 'grid' });
    expect(mergeChanges({ pattern: 'grid' }, { pattern: 'loop', params: {} })).toEqual({});
    expect(mergeChanges({ pattern: 'grid' }, null)).toEqual({ pattern: 'grid' });
  });

  it('combines a parcel\'s kept adjustments, a later one winning on the same setting', () => {
    const k = (id: string, changes: { pattern: string | null; params: Record<string, number> }) => ({ id, note: '', reading: null, created_at: '', changes });
    expect(keptChanges([k('1', { pattern: 'grid', params: { a: 1, b: 1 } }), k('2', { pattern: null, params: { b: 2 } })])).toEqual({ pattern: 'grid', params: { a: 1, b: 2 } });
    expect(keptChanges([])).toBeNull();
  });

  it('names apartment layouts and settings in a developer\'s words', () => {
    const mf: FeedbackLevers = { product: 'multifamily', patterns: ['street_bar_parking_behind'], settings: [] };
    expect(describeChanges({ pattern: 'L_scheme_bar_on_frontage_wing_deep', params: { bar_count: 3, bar_length_ft: 100 } }, mf))
      .toEqual(['Layout: an L, with a wing deep into the site', 'Number of buildings: 3', 'Building length: 100 ft']);
  });

  it('names townhome settings in a developer\'s words too', () => {
    const th: FeedbackLevers = { product: 'townhome', patterns: [], settings: [{ key: 'unit_w_ft', kind: 'num', min: 18, max: 28, step: 2, current: 20 }] };
    expect(describeChanges({ pattern: null, params: { unit_w_ft: 24, max_row_homes: 6 } }, th)).toEqual(['Home width: 24 ft (was 20 ft)', 'Most homes in a row: 6']);
  });

  it('says the changes in a developer\'s words, with the engine\'s value before', () => {
    expect(describeChanges({ pattern: 'grid', params: { block_len_max_ft: 900, ring_depth_adaptive: true } }, LEVERS))
      .toEqual(['Street pattern: a street grid', 'Longest block: 900 ft (was 1,200 ft)', 'Fit loop depth to the site: on']);
  });

  it('names the product by its engine and describes the plan without geometry', () => {
    expect(productOf('sf_v1')).toBe('single_family');
    expect(productOf('th_v3')).toBe('townhome');
    expect(productOf('mf_max_gsf_v1')).toBe('multifamily');
    const plan = planForFeedback({ address: '0 Delk Ave', zoning: 'RS5', generator: 'sf_v1', revision: 'abc', view: '3d', summary: null, options: {}, buildings: [{ use: 'house', label: null }, { use: 'house', label: null }], selected: null });
    expect(plan).toMatchObject({ zoning: 'RS5', buildings: { count: 2, by_use: { house: 2 } } });
    expect(JSON.stringify(plan)).not.toMatch(/POLYGON|coordinates/);
  });

  it('goes with the signed-in account and never starts a guest session (owner, 11-30: anonymous sign-in stays off)', async () => {
    const sent: string[] = [];
    const ok = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => { sent.push(String((init?.headers as Record<string, string>).authorization)); return Response.json({ reading: 'r', category: 'other', scope: 'parcel', lesson: '', engineCanChange: false, whyNot: null, reply: 'ok', changes: { pattern: null, params: {} } }); }) as unknown as typeof fetch;
    // no one signed in: no guest session is tried, and the note asks for sign-in
    session.token = null; session.guests = true; session.guestStarts = 0;
    await expect(requestPlanFeedback({ note: 'x y z', plan: {}, levers: LEVERS, prior: {} }, ok)).rejects.toThrow('Sign in to use the AI editor.');
    expect(session.guestStarts).toBe(0);
    expect(sent).toEqual([]);
    // signed in: the account's own session carries the note
    session.token = 'user-token';
    await requestPlanFeedback({ note: 'x y z', plan: {}, levers: LEVERS, prior: {} }, ok);
    expect(sent).toEqual(['Bearer user-token']);
    expect(session.guestStarts).toBe(0);
    const fetchImpl = vi.fn(async () => Response.json({ error: 'The AI editor is not turned on for this account.' }, { status: 403 })) as unknown as typeof fetch;
    await expect(requestPlanFeedback({ note: 'x y z', plan: {}, levers: LEVERS, prior: {} }, fetchImpl)).rejects.toThrow('not turned on for this account');
  });
});

describe('reading the model\'s answer', () => {
  it('parses the JSON whole, or from the outermost braces when words surround it', async () => {
    const fn = (await load()) as Fn & { parseAnswer(t: string): unknown };
    expect(fn.parseAnswer('{"a":1}')).toEqual({ a: 1 });
    expect(fn.parseAnswer('Here it is: {"a":{"b":2}} done')).toEqual({ a: { b: 2 } });
    expect(() => fn.parseAnswer('no json')).toThrow();
  });
});

describe('the request to Claude', () => {
  type Ask = (conn: unknown, req: Record<string, unknown>) => Promise<{ answer: unknown; model: string }>;
  const loadAsk = async () => (await load()) as Fn & { askClaude: Ask; MODEL: string };
  const reply = (text: string) => ({ stop_reason: 'end_turn', model: 'claude-opus-5-5', content: [{ type: 'text', text }], usage: {} });

  it('sends the cached instructions, the answer format from the levers, the picture first and the note last', async () => {
    const fn = await loadAsk();
    const create = vi.fn(async (_p: Record<string, unknown>) => reply(JSON.stringify(ANSWER)));
    const picture = `data:image/png;base64,${Buffer.from(new Uint8Array(4000).fill(9)).toString('base64')}`;
    const out = await fn.askClaude({ client: { messages: { create } }, model: 'anthropic/claude-opus-5-5', direct: false }, { note: 'NOTE', plan: {}, levers: LEVERS, prior: {}, image: picture });
    expect(out.answer).toEqual(ANSWER);
    const p = create.mock.calls[0]![0] as { model: string; system: Array<{ cache_control?: unknown }>; output_config: { effort: string; format: { type: string; schema: { required: string[] } } }; messages: Array<{ content: Array<{ type: string; text?: string }> }> };
    expect(p.model).toBe('anthropic/claude-opus-5-5');
    expect(p.system[0]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(p.output_config.effort).toBe('medium');
    expect(p.output_config.format.type).toBe('json_schema');
    expect(p.output_config.format.schema.required).toContain('changes');
    expect(p.messages[0]!.content[0]!.type).toBe('image');
    expect(p.messages[0]!.content[p.messages[0]!.content.length - 1]!.text!.trim().endsWith('NOTE')).toBe(true);
    expect(p).not.toHaveProperty('temperature');
    expect(p).not.toHaveProperty('thinking');
  });

  it('asks again without the answer format when a route refuses it, and treats a decline as a failure', async () => {
    const fn = await loadAsk();
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const create = vi.fn()
      .mockRejectedValueOnce(new Anthropic.BadRequestError(400, { error: { message: 'output_config not supported' } }, 'output_config not supported', new Headers()))
      .mockResolvedValueOnce(reply(`Sure: ${JSON.stringify(ANSWER)}`));
    const out = await fn.askClaude({ client: { messages: { create } }, model: 'm', direct: false }, { note: 'NOTE', plan: {}, levers: LEVERS, prior: {} });
    expect(out.answer).toEqual(ANSWER);
    const second = create.mock.calls[1]![0] as { output_config: Record<string, unknown>; messages: Array<{ content: Array<{ text?: string }> }> };
    expect(second.output_config).toEqual({ effort: 'medium' });
    expect(second.messages[0]!.content[second.messages[0]!.content.length - 1]!.text).toMatch(/JSON schema/);
    const declined = vi.fn(async () => ({ stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [], usage: {} }));
    await expect(fn.askClaude({ client: { messages: { create: declined } }, model: 'm', direct: false }, { note: 'NOTE', plan: {}, levers: LEVERS, prior: {} })).rejects.toThrow('declined');
  });

  it('directly, opts into server-side fallbacks', async () => {
    const fn = await loadAsk();
    const create = vi.fn(async (_p: Record<string, unknown>) => reply(JSON.stringify(ANSWER)));
    await fn.askClaude({ client: { beta: { messages: { create } } }, model: 'claude-opus-5-5', direct: true }, { note: 'NOTE', plan: {}, levers: LEVERS, prior: {} });
    expect(create.mock.calls[0]![0]).toMatchObject({ model: 'claude-opus-5-5', betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  });
  it('directly, drops the fallback beta and then the answer format when the account refuses them', async () => {
    const fn = await loadAsk();
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const bad = (m: string) => new Anthropic.BadRequestError(400, { error: { message: m } }, m, new Headers());
    const beta = vi.fn(async (_p: Record<string, unknown>) => { throw bad('fallbacks: not available for this account'); });
    const plain = vi.fn(async (_p: Record<string, unknown>) => reply(JSON.stringify(ANSWER)));
    const out = await fn.askClaude({ client: { beta: { messages: { create: beta } }, messages: { create: plain } }, model: 'claude-opus-5-5', direct: true }, { note: 'NOTE', plan: {}, levers: LEVERS, prior: {} });
    expect(beta).toHaveBeenCalledTimes(1);
    // the second try is the plain request, with the answer format and without the beta
    expect(plain.mock.calls[0]![0]).not.toHaveProperty('betas');
    expect(plain.mock.calls[0]![0]).toHaveProperty('output_config.format');
    expect(out.answer).toBeTruthy();
    // a non-400 failure is the real one: no further tries
    const down = vi.fn(async () => { throw new Anthropic.AuthenticationError(401, { error: { message: 'invalid x-api-key' } }, 'invalid x-api-key', new Headers()); });
    const plain2 = vi.fn();
    await expect(fn.askClaude({ client: { beta: { messages: { create: down } }, messages: { create: plain2 } }, model: 'm', direct: true }, { note: 'NOTE', plan: {}, levers: LEVERS, prior: {} })).rejects.toThrow('invalid x-api-key');
    expect(plain2).not.toHaveBeenCalled();
  });
});

describe('guidance on later sites', () => {
  const g = (id: string, scope: string, changes: { pattern: string | null; params: Record<string, number> }, lesson: string | null = null) => ({ id, scope, lesson, changes, from_parcel: 1, created_at: id });
  const k = (id: string, changes: { pattern: string | null; params: Record<string, number> }) => ({ id, note: '', reading: null, created_at: id, changes });

  it('starts a site from the guidance that reaches it, then its own kept settings, the more specific winning', () => {
    const start = startingChanges({
      guidance: [g('1', 'all', { pattern: 'loop', params: { block_len_max_ft: 1000 } }, 'Shorter blocks.'), g('2', 'district', { pattern: 'grid', params: {} }, 'Use a grid here.')],
      kept: [k('3', { pattern: null, params: { block_len_max_ft: 900 } })],
    });
    expect(start.changes).toEqual({ pattern: 'grid', params: { block_len_max_ft: 900 } });
    expect(start.ids).toEqual(['1', '2', '3']);
    expect(start.lessons).toEqual(['Shorter blocks.', 'Use a grid here.']);
    expect(startingChanges({ guidance: [], kept: [] }).changes).toBeNull();
  });

  it('keeps a guided plan only when it keeps every home and fails no more checks', () => {
    expect(guidedVerdict({ lots: 10, fails: [] }, { lots: 11, fails: [], status: 'done' })).toEqual({ keep: true, why: '1 more home than the default plan' });
    expect(guidedVerdict({ lots: 10, fails: [] }, { lots: 10, fails: [] })).toEqual({ keep: true, why: 'the same 10 homes as the default plan' });
    expect(guidedVerdict({ lots: 10, fails: [] }, { lots: 8, fails: [] })).toEqual({ keep: false, why: 'the guided plan has 2 fewer homes (8 against 10)' });
    expect(guidedVerdict({ lots: 10, fails: [] }, { lots: 12, fails: ['dead end'] }).keep).toBe(false);
    expect(guidedVerdict({ lots: 10, fails: [] }, { lots: 12, fails: [], status: 'skip' }).keep).toBe(false);
  });
});

describe('what the engine applied from feedback (release feedback-steer-sf-1)', () => {
  it('names the parcel\'s own notes and whether the lessons from elsewhere drew the plan', () => {
    expect(engineFeedbackLine(null)).toBeNull();
    expect(engineFeedbackLine({ own_ids: ['a'], own_pattern: 'grid', pinned: true })).toEqual({ state: 'on', text: "In the engine's plan: your 1 note on this parcel (the grid pattern is on the sheet)" });
    expect(engineFeedbackLine({ guidance_ids: ['b', 'c'], guidance: 'won' })?.state).toBe('on');
    const lost = engineFeedbackLine({ guidance_ids: ['b'], guidance: 'lost' })!;
    expect(lost.state).toBe('skipped');
    expect(lost.text).toMatch(/tried and not used/);
  });
  it('apartments (feedback-steer-mf-1): says why a lesson lost, and when the parcel\'s own note could not be built', () => {
    // the live answer at fid 561936 in a rolled-back test: the note built 99 homes with 6 failed checks, the lesson 193 with 7
    const live = engineFeedbackLine({ own: 'applied', own_ids: ['a'], own_pattern: 'street_bar_parking_behind', guidance_ids: ['b'], guidance: 'lost',
      units: { notes: 99, lessons: 193 }, fails: { notes: 6, lessons: 7 } })!;
    expect(live).toEqual({ state: 'on', text: "In the engine's plan: your 1 note on this parcel (the street bar parking behind pattern is on the sheet); 1 lesson from other parcels tried and not used (7 failed checks against 6)" });
    expect(engineFeedbackLine({ guidance_ids: ['b'], guidance: 'lost', units: { notes: 99, lessons: 96 }, fails: { notes: 6, lessons: 6 } })!.text).toMatch(/96 homes against 99/);
    const failed = engineFeedbackLine({ own: 'failed', own_ids: ['a'] })!;
    expect(failed.state).toBe('skipped');
    expect(failed.text).toMatch(/could not be built/);
  });
});

describe('podium plans (owner 12-01: the AI editor must change them live)', () => {
  it('count as apartment plans and read the podium drafter\'s own settings', () => {
    expect(productOf('podium_v1')).toBe('multifamily');
    expect(leversProductOf('podium_v1')).toBe('multifamily_podium');
    expect(leversProductOf('mf_frontage_v2')).toBe('multifamily');
    expect(leversProductOf('subdivision_v1.2')).toBe('single_family');
  });
});
