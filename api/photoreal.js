// Photoreal pass. The app sends a picture of its own 3D view; this function
// asks an OpenAI image model to repaint it as a photograph,
// keeping the layout, and returns the result.
//
// - Only a signed-in user of the app may call it (their Supabase session is
//   checked on every call), and only if their account is on the list in
//   PHOTOREAL_ALLOWED_EMAILS or on the database's trusted list
//   (training.ai_config feedback_trusted, the same list whose plan notes steer
//   the engine). With neither nobody may: reaching the image service costs
//   money, and turning it on must not open that spend to anyone who can sign
//   up. `*` in the list allows every signed-in user, for a deployment whose
//   sign-ups are closed.
// - The prompt is written here, not by the caller: the caller chooses a view,
//   a kind of building and the picture's proportions from short fixed lists
//   and nothing else.
// - Only the picture is sent to the model. No address, parcel id or owner.
// - OpenAI is called directly with a restricted, server-only OPENAI_API_KEY.
//
// The result is an impression: the model invents materials, planting, sky and
// surroundings, and may shift a detail. The app labels it so.

import { trustedInDatabase } from './_trusted.js';

const OPENAI_EDITS = 'https://api.openai.com/v1/images/edits';
const UPSTREAM_TIMEOUT_MS = 165_000;
export const DEFAULT_MODEL = 'gpt-image-2';
/** The largest picture accepted, in bytes: the platform's request limit is 4.5 MB. */
export const MAX_IMAGE_BYTES = 3_300_000;

const PRODUCTS = {
  houses: 'detached single-family homes',
  townhomes: 'rows of attached townhomes',
  apartments: 'apartment buildings with surface parking',
};

const VIEWS = {
  aerial: 'an aerial drone photograph',
  street: 'a photograph taken from a low drone at street level',
};

// What each architectural style of the app is built of, in a photographer's words.
const STYLES = {
  infill: 'contemporary Nashville infill in clay brick and fiber-cement lap and panel siding, shingled gables and standing-seam porch roofs on homes, and low-slope roofs and punched windows on apartments',
  'urban-brick': 'brick-led urban infill with deep punched openings, restrained stone sills, simple metal coping and slender dark metal guards',
  mansard: 'brick ground floors, lap siding and board-and-batten above in tan, blue-grey, sage green and cream, steep shingled mansard top floors with boxed dormers, black-framed windows with grids, black metal balcony railings and window boxes',
  farmhouse: 'white and dark board-and-batten siding, steep gabled roofs in dark shingles and standing-seam metal, black-framed windows, metal porch roofs on timber posts and cedar accents',
  modern: 'flat roofs, white stucco over charcoal panels, cedar accent walls, large black-framed windows without grids, glass railings and roof decks',
  heritage: 'craftsman houses in earth-tone lap siding with deep eaves, shingled gables and porches on brick piers, and brick buildings with stone trim and black steel windows',
};

/**
 * The proportions a picture may be asked for, by name. Each is a size GPT Image 2 accepts: both sides multiples of
 * 16, no more than 3:1, between 655,360 and 8,294,400 pixels. The caller sends the view already at these proportions,
 * so the model has nothing to crop or to add at the edges.
 */
export const SHAPES = {
  landscape: '1536x1024',
  widescreen: '1536x864',
  panorama: '1760x800',
  portrait: '1024x1632',
  tall: '816x1696',
};

/** The size to ask an OpenAI image model for: the named one from GPT Image 2 on, the nearest standard size before it. */
export function sizeFor(model, shape) {
  const name = Object.hasOwn(SHAPES, shape) ? shape : 'landscape';
  if (/^gpt-image-([2-9]|\d\d)/.test(model)) return SHAPES[name];
  return name === 'portrait' || name === 'tall' ? '1024x1536' : '1536x1024';
}

/** The instruction to the model. `view`, `product`, `stories` and `style` come from fixed lists. */
export function buildPrompt({ view = 'aerial', product = 'houses', stories = 2, style = 'infill' } = {}) {
  const v = VIEWS[view] ?? VIEWS.aerial;
  const p = PRODUCTS[product] ?? PRODUCTS.houses;
  const s = STYLES[style] ?? STYLES.infill;
  const n = Math.max(1, Math.min(12, Math.round(Number(stories) || 2)));
  return [
    `Turn this computer render of a proposed residential development into ${v}, photorealistic, the kind a real estate developer uses in marketing. The development is ${p}, ${n} ${n === 1 ? 'story' : 'stories'} tall.`,
    'Keep the layout exactly as shown. Every building stays in the same place with the same footprint, height, orientation and roof direction. Streets, sidewalks, driveways and parking stay exactly where they are. The camera position, angle and framing do not change. Do not add, remove or move any building in the development.',
    `Keep the architecture exactly as the render shows it: ${s}. Every building keeps its own wall materials and colours, its roof shape, the positions of its windows and doors, its balconies, porches and garage doors. Do not redesign any building. Only make it real: finished new construction photographed on site, with real brick, wood, metal and glass, reflections in the windows and crisp shadows. Asphalt streets with concrete curbs and sidewalks. Healthy mown lawns, planting beds with shrubs and mulch. Mature trees with full natural crowns, a few turning orange and red.`,
    'Replace the simplified surroundings with a real, leafy, established neighbourhood: older houses among a dense tree canopy running out to the horizon, soft haze in the distance, a real sky with scattered clouds.',
    'Late afternoon golden-hour sunlight, warm, with long soft shadows. Natural colours, fine detail, sharp focus, shot on a full-frame camera. No text, no labels, no logos, no watermark.',
  ].join('\n\n');
}

/** A `data:image/png|jpeg;base64,…` URL as its type and bytes, or null. */
export function parseImage(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length < 1000 || bytes.length > MAX_IMAGE_BYTES) return null;
  return { mime: `image/${m[1]}`, ext: m[1] === 'jpeg' ? 'jpg' : 'png', bytes };
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** The signed-in user (id and email), or null. */
async function userOf(request, env, fetchImpl) {
  const auth = request.headers.get('authorization') ?? '';
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (!/^Bearer \S+$/.test(auth) || !url || !anon) return null;
  try {
    const r = await fetchImpl(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { authorization: auth, apikey: anon } });
    if (!r.ok) return null;
    const u = await r.json();
    return typeof u?.id === 'string' ? { id: u.id, email: typeof u.email === 'string' ? u.email : '' } : null;
  } catch {
    return null;
  }
}

/** The accounts that may use the image service: lower-case emails, or `*` for every signed-in user. */
export function allowedAccounts(env) {
  return String(env.PHOTOREAL_ALLOWED_EMAILS ?? '').split(',').map(a => a.trim().toLowerCase()).filter(Boolean);
}

const asDataUrl = b64 => `data:image/${b64.startsWith('/9j/') ? 'jpeg' : b64.startsWith('UklGR') ? 'webp' : 'png'};base64,${b64}`;

/** Send only the reference picture and our fixed editing instruction to OpenAI. */
async function repaint({ model, prompt, image, shape, token, fetchImpl }) {
  const form = new FormData();
  form.set('model', model);
  form.set('prompt', prompt);
  form.set('image', new Blob([image.bytes], { type: image.mime }), `view.${image.ext}`);
  form.set('size', sizeFor(model, shape));
  form.set('quality', 'high');
  form.set('output_format', 'jpeg');
  form.set('output_compression', '85');
  const signal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  const r = await fetchImpl(OPENAI_EDITS, {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form, signal,
  });
  const body = await r.json().catch(() => null);
  signal.throwIfAborted();
  const b64 = body?.data?.[0]?.b64_json;
  if (!r.ok || typeof b64 !== 'string' || !b64) {
    const err = new Error('OpenAI image edit failed');
    err.status = r.status;
    err.code = body?.error?.code;
    err.requestId = r.headers.get('x-request-id');
    throw err;
  }
  return asDataUrl(b64);
}

// Log safe diagnostics only. Upstream messages sometimes include credential fragments.
const safeIdentifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : null;

/** The whole request, with its dependencies passed in so it can be tested. */
export async function handle(request, env = process.env, fetchImpl = fetch) {
  if (request.method !== 'POST') return json(405, { error: 'POST only' });
  const user = await userOf(request, env, fetchImpl);
  if (!user) return json(401, { error: 'Sign in to make a photoreal picture.' });
  const allowed = allowedAccounts(env);
  const listed = allowed.includes('*') || allowed.includes(user.email.toLowerCase());
  if (!listed && !(await trustedInDatabase(request, env, fetchImpl))) return json(403, { error: 'Photoreal pictures are not turned on for this account.' });
  const token = env.OPENAI_API_KEY?.trim();
  if (!token) return json(503, { error: 'The image service is not set up for this deployment.' });
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'The request was not readable.' });
  }
  const image = parseImage(body?.image);
  if (!image) return json(400, { error: 'Send one PNG or JPEG picture of the view, under 3 MB.' });
  const model = env.PHOTOREAL_MODEL?.trim().replace(/^openai\//, '') || DEFAULT_MODEL;
  try {
    const picture = await repaint({ model, prompt: buildPrompt(body), image, shape: body?.shape, token, fetchImpl });
    return json(200, { image: picture, model });
  } catch (err) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    console.error('[photoreal] OpenAI image edit failed', {
      status: Number.isInteger(err?.status) ? err.status : null,
      code: safeIdentifier(err?.code), requestId: safeIdentifier(err?.requestId), timeout,
    });
    if (timeout) return json(504, { error: 'The image service took too long. No more views were started.' });
    if (err?.code === 'insufficient_quota' || [401, 402, 403, 404].includes(err?.status)) {
      return json(503, { error: 'The image service is unavailable. An administrator should check OpenAI access and billing.' });
    }
    if (err?.status === 429) return json(429, { error: 'The image service is busy. Try again in a few minutes.' });
    if (err?.code === 'content_policy_violation') return json(422, { error: 'The image service declined this view.' });
    return json(502, { error: 'The image service could not finish this request. Try one view again later.' });
  }
}

export default { fetch: request => handle(request) };
