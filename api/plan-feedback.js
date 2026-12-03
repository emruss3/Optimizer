// Site planner feedback (owner, 2026-11-27: "a site planner feedback box that connects to claude to help update
// plans ... that feedback should help change the layout and go into the engine context so we don't keep seeing the
// same issues").
//
// The app sends the owner's note, a summary of the plan on screen, the settings the engine accepts (with their
// limits), the notes already made on this parcel and the lessons raised before for its district and product, and
// optionally a picture of the view. Claude reads the note and answers with structured JSON: what is being asked,
// the kind of issue, how widely it applies, one general lesson, and the engine settings that would address it.
// Claude never draws: the engine draws the plan from those settings and checks it. Every setting is checked here
// against the engine's limits before it goes back to the app.
//
// - Only a session of the app may call it (the Supabase session is checked on every call), and only an account on
//   PLAN_FEEDBACK_ALLOWED_EMAILS (or, when that is unset, PHOTOREAL_ALLOWED_EMAILS). `*` allows every session,
//   guests included; `guests` in the list allows guest sessions beside the named accounts. With no list nobody may:
//   each call costs money.
// - Guests (owner, 11-30: "I shouldn't have to sign in to be able to provide feedback"): the app starts an anonymous
//   Supabase session when no one is signed in, so a note never asks for an account. The session is still checked
//   here, and the auth service rate-limits anonymous sign-ins, so the model call is not open to the world.
// - Claude is reached through the Vercel AI Gateway with the project's own identity (OIDC) or AI_GATEWAY_API_KEY;
//   with ANTHROPIC_API_KEY (or CLAUDE_API_KEY) set, directly. No key reaches the browser.
import Anthropic from '@anthropic-ai/sdk';
import { trustedInDatabase } from './_trusted.js';

export { trustedInDatabase };

export const MODEL = 'claude-opus-5-5';
const GATEWAY = 'https://ai-gateway.vercel.sh';
export const MAX_NOTE = 4000;
export const MAX_IMAGE_BYTES = 3_300_000;

export const CATEGORIES = ['street_layout', 'lot_layout', 'building_placement', 'unit_mix', 'parking', 'open_space', 'access', 'grading_drainage', 'numbers_or_labels', 'rendering_or_view', 'other'];
export const SCOPES = ['parcel', 'district', 'product', 'all'];
/** The pattern value that means "keep the pattern as it is". */
export const KEEP = 'keep';

export const SYSTEM = `You help a real estate developer improve site plans drawn by a rule-based planning engine.
The developer looks at a plan and writes a note about what is wrong or what they want. You read the note, the plan summary, the picture when one is attached, and what has been said before, and answer with one JSON object.

How the engine works: for single-family subdivisions it chooses a street pattern and lays out lots by right under the zoning district's standards; for townhomes it lays out rows of attached homes along streets and alleys. Lot sizes, density and the district's setbacks come from zoning and are not yours to change. You can change only the street pattern (subdivisions) and the settings listed in the request, each within its min and max. For subdivisions the settings include the house the engine picks for each lot (house_prefer_two_story_garage, house_footprint_share, house_footprint_min_sf, house_footprint_max_sf, house_beds_min) and how driveways are drawn (driveway_own_frontage, driveway_square), so a note about house size, stories, garages or a driveway coming from the wrong side is one you can act on: for townhomes these are the home's width and depth, how many homes a row holds, yards, row breaks, green space, guest parking and the amenity. For apartments the pattern is the parti (a building along the street with parking behind, an L with a wing deep into the site, bars perpendicular to the street around a court, or surface parking around the buildings) and the settings are the number of buildings and their depth and length. You never draw geometry; the engine redraws the plan from your settings and checks it against zoning and engineering rules.

What to answer:
- reading: what the developer is asking for, in one or two plain sentences.
- category and scope. Scope is "parcel" when the note is about this site's particulars, "district" when it is about how plans in this zoning district should be laid out, "product" when it is about this kind of housing anywhere, and "all" when it applies to every plan.
- lesson: one sentence a planning engine could follow on other sites. No addresses or parcel numbers.
- engine_can_change: true only when a listed pattern or setting plausibly addresses the note. If the note is about something no listed setting changes (facades and materials, how the 3D view or the sheet draws something, labels, numbers on the sheet), set it false, leave the changes empty, and say why in why_not; when it is a drawing problem in the app rather than a design choice, say plainly in the reply that it is logged as an app bug to fix, not something a later engine run will change.
- changes: pattern is "keep" or one listed pattern; settings lists only the keys you would change, with a value inside the limits (for a yes/no setting use 1 or 0). Change as little as addresses the note. Prefer changes that keep or raise the number of homes; if a change is likely to cost homes, say so in the reply.
- reply: two or three plain sentences to the developer saying what you changed (the change is applied to the plan at once, so say it in the present or past tense, never "I would") and what to check on the redrawn plan. Do not promise a result: the engine decides what fits.
- maximize_units: true when the note asks for more homes, the most homes, the full by-right count, or using the whole site. The app then tries your change and every listed pattern with one to three buildings, and keeps the plan with the most homes that the engine can build; say so in the reply.
- If the note repeats a lesson raised before, say so in the reply.
Write for a developer, not an engineer: no setting keys or jargon in reading or reply.`;

/** The JSON the model must answer with. Enums are built from the engine's own lists, so no other key or pattern can come back. */
export function feedbackSchema(levers) {
  const patterns = (levers?.patterns ?? []).filter(p => typeof p === 'string');
  const keys = (levers?.settings ?? []).map(s => s?.key).filter(k => typeof k === 'string');
  const properties = {
    reading: { type: 'string' },
    category: { type: 'string', enum: CATEGORIES },
    scope: { type: 'string', enum: SCOPES },
    lesson: { type: 'string' },
    engine_can_change: { type: 'boolean' },
    why_not: { type: 'string', description: 'Empty when the engine can change it.' },
    reply: { type: 'string' },
    maximize_units: { type: 'boolean', description: 'The note asks for more homes or the whole site: the app searches the patterns and building counts for the most homes.' },
  };
  const required = ['reading', 'category', 'scope', 'lesson', 'engine_can_change', 'why_not', 'reply', 'maximize_units'];
  if (patterns.length || keys.length) {
    properties.changes = {
      type: 'object',
      additionalProperties: false,
      required: ['pattern', 'settings'],
      properties: {
        pattern: { type: 'string', enum: [KEEP, ...patterns] },
        settings: keys.length
          ? { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'value'], properties: { key: { type: 'string', enum: keys }, value: { type: 'number' } } } }
          : { type: 'array', items: { type: 'string', enum: ['none'] } },
      },
    };
    required.push('changes');
  }
  return { type: 'object', additionalProperties: false, required, properties };
}

/** The model's changes, checked against the engine's limits: unknown keys dropped, values clamped and snapped to the step. */
export function checkChanges(changes, levers) {
  const out = { pattern: null, params: {} };
  if (!changes || typeof changes !== 'object') return out;
  const patterns = new Set((levers?.patterns ?? []).filter(p => typeof p === 'string'));
  if (typeof changes.pattern === 'string' && changes.pattern !== KEEP && patterns.has(changes.pattern)) out.pattern = changes.pattern;
  const byKey = new Map((levers?.settings ?? []).filter(s => s && typeof s.key === 'string').map(s => [s.key, s]));
  for (const item of Array.isArray(changes.settings) ? changes.settings : []) {
    const s = item && byKey.get(item.key);
    const v = Number(item?.value);
    if (!s || !Number.isFinite(v)) continue;
    if (s.kind === 'bool') { out.params[s.key] = v >= 0.5; continue; }
    const lo = Number.isFinite(Number(s.min)) ? Number(s.min) : -Infinity, hi = Number.isFinite(Number(s.max)) ? Number(s.max) : Infinity;
    let x = Math.min(hi, Math.max(lo, v));
    const step = Number(s.step);
    if (Number.isFinite(step) && step > 0 && Number.isFinite(lo)) x = Math.min(hi, lo + Math.round((x - lo) / step) * step);
    x = Math.round(x * 10000) / 10000;
    if (s.current != null && Number(s.current) === x) continue; // no change
    out.params[s.key] = x;
  }
  return out;
}

const clip = (s, n) => String(s ?? '').slice(0, n);

/** The request's text: the note last, after what it is about. */
export function buildUserText({ note, plan, levers, prior }) {
  const parts = [
    `Plan on screen:\n${JSON.stringify(plan ?? {}, null, 1).slice(0, 12000)}`,
    `Settings the engine accepts for this plan (change only these, within min and max):\n${JSON.stringify({ patterns: levers?.patterns ?? [], settings: levers?.settings ?? [] }).slice(0, 6000)}`,
  ];
  const notes = Array.isArray(prior?.parcel_notes) ? prior.parcel_notes.slice(0, 10) : [];
  const lessons = Array.isArray(prior?.lessons) ? prior.lessons.slice(0, 12) : [];
  if (notes.length) parts.push(`Notes already made on this parcel, newest first:\n${JSON.stringify(notes).slice(0, 5000)}`);
  if (lessons.length) parts.push(`Lessons raised before for this district, product or every plan, most repeated first:\n${JSON.stringify(lessons).slice(0, 5000)}`);
  parts.push(`The developer's note:\n${clip(note, MAX_NOTE)}`);
  return parts.join('\n\n');
}

/** A `data:image/png|jpeg;base64,…` URL as a Claude image block, or null. */
export function imageBlock(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes < 1000 || bytes > MAX_IMAGE_BYTES) return null;
  return { type: 'image', source: { type: 'base64', media_type: `image/${m[1]}`, data: m[2] } };
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function userOf(request, env, fetchImpl) {
  const auth = request.headers.get('authorization') ?? '';
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (!/^Bearer \S+$/.test(auth) || !url || !anon) return null;
  try {
    const r = await fetchImpl(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { authorization: auth, apikey: anon } });
    if (!r.ok) return null;
    const u = await r.json();
    return typeof u?.id === 'string' ? { id: u.id, email: typeof u.email === 'string' ? u.email : '', guest: u.is_anonymous === true } : null;
  } catch {
    return null;
  }
}


export function allowedAccounts(env) {
  return String(env.PLAN_FEEDBACK_ALLOWED_EMAILS ?? env.PHOTOREAL_ALLOWED_EMAILS ?? '').split(',').map(a => a.trim().toLowerCase()).filter(Boolean);
}

/** The Anthropic client: direct with ANTHROPIC_API_KEY, else through the AI Gateway. Null when neither is set up. */
export function clientFor(request, env) {
  // the project's Anthropic key under its usual name, or CLAUDE_API_KEY
  const key = env.ANTHROPIC_API_KEY || env.CLAUDE_API_KEY;
  if (key) return { client: new Anthropic({ apiKey: key }), model: env.PLAN_FEEDBACK_MODEL || MODEL, direct: true };
  const token = env.AI_GATEWAY_API_KEY || request.headers.get('x-vercel-oidc-token') || env.VERCEL_OIDC_TOKEN;
  if (!token) return null;
  return { client: new Anthropic({ apiKey: token, baseURL: GATEWAY }), model: env.PLAN_FEEDBACK_MODEL || `anthropic/${MODEL}`, direct: false };
}

/**
 * A failed model call in words the owner can act on. The credential is named by its setting, never shown:
 * a rejected key, a model the key cannot use and a busy service each need a different fix.
 */
export function modelFailure(err, conn) {
  const setting = conn?.direct ? 'ANTHROPIC_API_KEY' : 'AI_GATEWAY_API_KEY (or the project\'s AI Gateway access)';
  const status = Number(err?.status);
  if (status === 401 || status === 403) {
    return [503, { error: `The model service turned down this deployment's credentials. Check ${setting} in Vercel, then redeploy.`, reason: 'credentials' }];
  }
  if (status === 404) return [503, { error: `This deployment's credentials cannot use the model ${conn?.model ?? ''}. Check ${setting} in Vercel.`, reason: 'model' }];
  if (status === 429 || status === 529) return [503, { error: 'The model service is busy. Try again in a minute.', reason: 'busy' }];
  // anything else: the model service's own words, so the owner can act on them (only trusted accounts reach this point).
  // Nothing that looks like a key is passed on.
  // only an answer from the model service itself (an API error with its own message); an internal error stays generic
  const apiSaid = err?.error?.error?.message;
  const said = typeof apiSaid === 'string' ? apiSaid.replace(/sk-[A-Za-z0-9_-]+/g, 'sk-…').replace(/\s+/g, ' ').trim().slice(0, 280) : '';
  const kind = err?.error?.error?.type ?? null;
  return [502, { error: `Claude could not read the note${said ? `: ${Number.isFinite(status) ? `${status} ` : ''}${kind ? `${kind} — ` : ''}${said}` : ' just now. Try again in a minute.'}`, reason: 'model_error' }];
}

/** Ask Claude. Returns the parsed JSON answer, or throws with a reason for the log. */
export async function askClaude({ client, model, direct }, { note, plan, levers, prior, image }) {
  const content = [];
  const img = imageBlock(image);
  if (img) content.push(img);
  content.push({ type: 'text', text: buildUserText({ note, plan, levers, prior }) });
  const params = {
    model,
    max_tokens: 16000,
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: feedbackSchema(levers) } },
    messages: [{ role: 'user', content }],
  };
  // A refused request is retried in steps, each dropping one thing an account or route may not take: first the
  // server-side fallback beta (direct calls only), then the answer format (the JSON is asked for in words instead).
  // Only a 400 moves to the next step; anything else is the real failure and is reported as it is.
  const schema = JSON.stringify(params.output_config.format.schema);
  const inWords = {
    ...params,
    output_config: { effort: 'medium' },
    messages: [{ role: 'user', content: [...content, { type: 'text', text: `Answer with only one JSON object, no other text, matching this JSON schema:\n${schema}` }] }],
  };
  const steps = [
    ...(direct ? [() => client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })] : []),
    () => client.messages.create(params),
    () => client.messages.create(inWords),
  ];
  let msg, last;
  for (const step of steps) {
    try { msg = await step(); break; } catch (err) {
      if (!(err instanceof Anthropic.BadRequestError)) throw err;
      last = err;
      console.warn('[plan-feedback] the request was refused, trying the next form:', String(err.message).slice(0, 200));
    }
  }
  if (!msg) throw last;
  if (msg.stop_reason === 'refusal') throw new Error(`the model declined (${msg.stop_details?.category ?? 'no category'})`);
  if (msg.stop_reason === 'max_tokens') throw new Error('the answer was cut off');
  const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return { answer: parseAnswer(text), model: msg.model ?? model, usage: msg.usage };
}

/** The JSON object in the model's text (the whole text under the answer format; the outermost braces otherwise). */
export function parseAnswer(text) {
  try {
    return JSON.parse(text);
  } catch {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('the answer was not JSON');
    return JSON.parse(text.slice(a, b + 1));
  }
}

/** The whole request, with its dependencies passed in so it can be tested. */
export async function handle(request, env = process.env, fetchImpl = fetch, ask = askClaude) {
  if (request.method !== 'POST') return json(405, { error: 'POST only' });
  const user = await userOf(request, env, fetchImpl);
  if (!user) return json(401, { error: 'Sign in to use the AI editor.' });
  // admitted by the deployment's list (PLAN_FEEDBACK_ALLOWED_EMAILS) or by the database's trusted list
  const allowed = allowedAccounts(env);
  const listed = allowed.includes('*') || (user.guest ? allowed.includes('guests') : allowed.includes(user.email.toLowerCase()));
  const admitted = listed || (!user.guest && (await trustedInDatabase(request, env, fetchImpl)));
  if (!admitted) return json(403, { error: user.guest ? 'The AI editor needs an account on this deployment.' : 'The AI editor is not turned on for this account.' });
  const conn = clientFor(request, env);
  if (!conn) return json(503, { error: 'The model service is not set up for this deployment.' });
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'The request was not readable.' });
  }
  const note = String(body?.note ?? '').trim();
  if (note.length < 3 || note.length > MAX_NOTE) return json(400, { error: `Write a note of 3 to ${MAX_NOTE} characters.` });
  const levers = body?.levers && typeof body.levers === 'object' ? body.levers : { patterns: [], settings: [] };
  try {
    const { answer, model } = await ask(conn, { note, plan: body?.plan ?? {}, levers, prior: body?.prior ?? {}, image: body?.image });
    const changes = checkChanges(answer?.changes, levers);
    const hasChanges = !!changes.pattern || Object.keys(changes.params).length > 0;
    return json(200, {
      reading: clip(answer?.reading, 1200),
      category: CATEGORIES.includes(answer?.category) ? answer.category : 'other',
      scope: SCOPES.includes(answer?.scope) ? answer.scope : 'parcel',
      lesson: clip(answer?.lesson, 600),
      engineCanChange: !!answer?.engine_can_change && hasChanges,
      changes: hasChanges ? changes : null,
      whyNot: clip(answer?.why_not, 600) || null,
      reply: clip(answer?.reply, 1500),
      maximizeUnits: !!answer?.maximize_units,
      model,
    });
  } catch (err) {
    console.error('[plan-feedback] the model call failed:', err?.status ?? '', String(err?.message ?? err).slice(0, 500));
    return json(...modelFailure(err, conn));
  }
}

export default { fetch: request => handle(request) };
