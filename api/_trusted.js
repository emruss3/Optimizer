// Shared by the app's server functions (plan feedback, photoreal). Files starting with `_` are not served as routes.

/**
 * Is the signed-in account on the database's trusted list (training.ai_config feedback_trusted)?
 * The same list decides whose notes steer the engine, so one list controls both. Asked as the
 * user, through PostgREST; false on any failure.
 */
export async function trustedInDatabase(request, env, fetchImpl) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  const auth = request.headers.get('authorization') ?? '';
  if (!url || !anon || !/^Bearer \S+$/.test(auth)) return false;
  try {
    const r = await fetchImpl(`${url.replace(/\/$/, '')}/rest/v1/rpc/fn_plan_feedback_allowed`, {
      method: 'POST',
      headers: { authorization: auth, apikey: anon, 'content-type': 'application/json' },
      body: '{}',
    });
    if (!r.ok) return false;
    return (await r.json()) === true;
  } catch {
    return false;
  }
}
