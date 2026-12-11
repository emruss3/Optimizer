// engine-long v10 (2026-12-10). Runs a plan engine whose answer can take longer than the 20 s statement limit the
// app's database role has (0 Knight Dr, RS7.5, 57 ac: fn_sf_v1_plan_app took 34-41 s and the app showed no plan).
// Any caller with the app's key, signed in or not (owner, 2026-11-27: "Don't make anything for signed in users only").
// v6: the plan optimizer is open to every visitor too, as the proforma is (owner, 2026-12-01: "Don't have them behind
// a sign in right now"). The signedIn flag stays available for any function that needs it later.
// v7: the options reach the engine as an object. postgres.js serializes a parameter the server types as jsonb with
// JSON.stringify, so `${JSON.stringify(opt)}::jsonb` arrived as a JSON *string* and every option was dropped: on large
// parcels the AI editor's street pattern never reached the engine (1025 28th Ave N, 12-04: grid asked, two loops drawn).
// The text is now sent as text and cast in SQL (::text::jsonb).
// The platform still verifies the JWT (the app's publishable key or a user session). Only the functions listed below,
// with their argument shapes checked, run here; each gets up to 140 s. The caller gets the function's JSON back unchanged.
// v4: fn_mf_ai_design takes the context id the app is showing, so the pick is saved under the context the app redraws with.
// v5: fn_plan_optimize (alternatives generated and priced, the homes / yield-on-cost frontier).
// v8: fn_sf_ai_design_app (subdivisions: the street-layout model's layouts run through the engine; a model pick is cached
// and fn_sf_v1_plan_app returns it on the redraw).
// v9 (2026-12-09): fn_generate_mf_site_plan_v2_app, the apartment plan, when the direct call passes the 20 s limit
// (451 Ponder Pl: 16-23 s and the sheet said "the solve failed"). It never saves here (p_persist is forced false): this
// connection is not the caller's role, so a saved plan would bypass row security. The app saves through its own role.
// v10 (2026-12-10): every run here takes an engine slot first (public.fn_engine_gate, capacity strategy: ten sessions
// generating plans at once filled the database and sign-in and the map failed). With every slot taken the answer is
// {"engine_gate":"busy","retry_after_s":n} at once and nothing is computed; the app waits and asks again. The slot is an
// advisory lock held for the run's transaction. A caller that does not send queue:true (a copy of the app from before
// v10, which would read the busy answer as a plan) waits here for the slot instead, up to 90 s.
// v11 (2026-12-11, MAX-6 / MF-3): fn_mf_rework_to_fit_app, the apartment plan drawn again with the time to rework its
// buildings until their floors hold the planned homes, when the plan came back with rework_to_fit.pending (switch
// training.ai_config mf_rework_pending; off, it answers that the switch is off and computes nothing). Never saves.
// Deployed copy: Supabase edge function `engine-long` (this file is its source; deploy it from here).
import postgres from "https://deno.land/x/postgresjs@v3.4.5/mod.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 4, connection: { statement_timeout: 140000 } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

function role(req: Request): string | null {
  try {
    const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const p = tok.split(".")[1];
    const s = atob(p.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((p.length + 3) % 4));
    return JSON.parse(s).role ?? null;
  } catch (_) { return null; }
}

const isObj = (v: unknown) => v != null && typeof v === "object" && !Array.isArray(v);
const isInt = (v: unknown) => Number.isInteger(v) && Math.abs(v as number) < 2 ** 31;
const isUuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const OBJECTIVES = new Set(["yield_on_cost", "profit", "irr", "margin_on_cost"]);
const MF_TYPOLOGIES = new Set(["multifamily", "apartment", "townhome", "townhomes"]);
const ALTS = new Set(["mf_garden", "mf_garden_fewer_stories", "mf_seed", "mf_podium", "mf_wrap", "townhomes", "single_family"]);
// the optimizer's options: the objective, a subset of the alternatives and the hold; nothing else reaches the engine
function optimizeOpt(o: unknown): Record<string, unknown> | null {
  if (o == null) return {};
  if (!isObj(o)) return null;
  const x = o as Record<string, unknown>; const out: Record<string, unknown> = {};
  if (x.objective != null) { if (!OBJECTIVES.has(String(x.objective))) return null; out.objective = String(x.objective); }
  if (x.alternatives != null) {
    if (!Array.isArray(x.alternatives) || !x.alternatives.every(a => ALTS.has(String(a)))) return null;
    out.alternatives = x.alternatives.map(String);
  }
  if (x.hold_years != null) {
    if (!isInt(x.hold_years) || (x.hold_years as number) < 1 || (x.hold_years as number) > 15) return null;
    out.financials = { hold_years: x.hold_years };
  }
  return out;
}

// name -> who may call it, argument check and call
type Tag = typeof sql;
const FNS: Record<string, { signedIn?: boolean; run: (a: Record<string, unknown>, sql: Tag) => Promise<unknown> | null }> = {
  fn_sf_v1_plan_app: { run: (a, sql) => isInt(a.p_ogc_fid) && (a.p_opt == null || isObj(a.p_opt))
    ? sql`select public.fn_sf_v1_plan_app(${a.p_ogc_fid as number}, ${JSON.stringify(a.p_opt ?? {})}::text::jsonb) r` : null },
  fn_sf_v1_candidates_app: { run: (a, sql) => isInt(a.p_ogc_fid) && (a.p_opt == null || isObj(a.p_opt))
    ? sql`select public.fn_sf_v1_candidates_app(${a.p_ogc_fid as number}, ${JSON.stringify(a.p_opt ?? {})}::text::jsonb) r` : null },
  fn_mf_ai_design: { run: (a, sql) => isInt(a.p_ogc_fid) && (a.p_n == null || (isInt(a.p_n) && (a.p_n as number) <= 8)) && (a.p_context_id == null || isUuid(a.p_context_id))
    ? sql`select public.fn_mf_ai_design_ctx(${a.p_ogc_fid as number}, ${(a.p_context_id as string) ?? null}::uuid, ${(a.p_n as number) ?? null}::int) r` : null },
  fn_th_ai_design: { run: (a, sql) => isInt(a.p_ogc_fid)
    ? sql`select (public.fn_th_ai_design(${a.p_ogc_fid as number}, 'aor'))->'ai_pick' r` : null },
  fn_sf_ai_design_app: { run: (a, sql) => isInt(a.p_ogc_fid) && (a.p_opt == null || isObj(a.p_opt))
    ? sql`select public.fn_sf_ai_design_app(${a.p_ogc_fid as number}, ${JSON.stringify(a.p_opt ?? {})}::text::jsonb) r` : null },
  fn_generate_mf_site_plan_v2_app: { run: (a, sql) => isInt(a.p_ogc_fid) && MF_TYPOLOGIES.has(String(a.p_typology ?? "multifamily"))
      && (a.p_seed == null || isInt(a.p_seed)) && (a.p_pins == null || (Array.isArray(a.p_pins) && a.p_pins.length <= 200 && a.p_pins.every(isObj)))
      && (a.p_parent == null || isUuid(a.p_parent)) && (a.p_context_id == null || isUuid(a.p_context_id))
    ? sql`select public.fn_generate_mf_site_plan_v2_app(${a.p_ogc_fid as number}, ${String(a.p_typology ?? "multifamily")}, ${(a.p_seed as number) ?? 1}::int,
        ${a.p_pins == null ? null : JSON.stringify(a.p_pins)}::text::jsonb, ${(a.p_parent as string) ?? null}::uuid, false, ${(a.p_context_id as string) ?? null}::uuid) r` : null },
  fn_mf_rework_to_fit_app: { run: (a, sql) => isInt(a.p_ogc_fid) && isObj(a.p_rework) && MF_TYPOLOGIES.has(String(a.p_typology ?? "multifamily"))
      && (a.p_seed == null || isInt(a.p_seed)) && (a.p_pins == null || (Array.isArray(a.p_pins) && a.p_pins.length <= 200 && a.p_pins.every(isObj)))
      && (a.p_parent == null || isUuid(a.p_parent)) && (a.p_context_id == null || isUuid(a.p_context_id))
    ? sql`select public.fn_mf_rework_to_fit_app(${a.p_ogc_fid as number}, ${JSON.stringify(a.p_rework)}::text::jsonb, ${String(a.p_typology ?? "multifamily")}, ${(a.p_seed as number) ?? 1}::int,
        ${a.p_pins == null ? null : JSON.stringify(a.p_pins)}::text::jsonb, ${(a.p_parent as string) ?? null}::uuid, ${(a.p_context_id as string) ?? null}::uuid) r` : null },
  fn_plan_optimize: { run: (a, sql) => {
    const o = optimizeOpt(a.p_opt);
    return isInt(a.p_ogc_fid) && o ? sql`select public.fn_plan_optimize(${a.p_ogc_fid as number}, ${JSON.stringify(o)}::text::jsonb) r` : null;
  } },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const who = role(req);
  if (who !== "authenticated" && who !== "anon") return json({ error: "the app's key is required" }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch (_) { return json({ error: "bad request" }, 400); }
  const fn = String(body.fn ?? "");
  const args = isObj(body.args) ? body.args as Record<string, unknown> : {};
  const entry = FNS[fn];
  if (!entry) return json({ error: "function not allowed" }, 400);
  if (entry.signedIn && who !== "authenticated") return json({ error: { code: "sign_in_required", message: "sign_in_required" } }, 200);
  // the argument check alone: a tag that builds no query
  const dry = ((..._x: unknown[]) => true) as unknown as Tag;
  if (!entry.run(args, dry)) return json({ error: "bad arguments" }, 400);
  const t0 = Date.now();
  try {
    const rows = await sql.begin(async (tx) => {
      if (body.queue === true) {
        const gate = await tx`select public.fn_engine_gate(${fn}) g` as unknown as Array<{ g: unknown }>;
        if (gate[0]?.g != null) return [{ r: gate[0].g }];
      } else {
        await tx`select set_config('lock_timeout', '90s', true)`;
        await tx`select pg_advisory_xact_lock(hashtext('engine_gate'), 1)
                 where coalesce((select (value->>'on')::boolean from training.ai_config where key = 'engine_gate'), false)`;
        await tx`select set_config('lock_timeout', '0', true)`;
      }
      return await entry.run(args, tx as unknown as Tag) as Array<{ r: unknown }>;
    }) as Array<{ r: unknown }>;
    return json({ data: rows[0]?.r ?? null, ms: Date.now() - t0 });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return json({ error: { code: err.code ?? null, message: String(err.message ?? e).slice(0, 500) }, ms: Date.now() - t0 }, 200);
  }
});
