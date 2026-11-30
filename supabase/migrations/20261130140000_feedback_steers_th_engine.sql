-- Feedback reaches the townhome engine (owner, 2026-11-30: "The entire point is for it to reach the engine and drive
-- change for other parcels"). The parcel's own notes set its townhome settings; lessons from other parcels run as a second
-- plan, kept only with as many homes and no more failures. planner.plan_feedback holds 0 rows at release: answers unchanged.
-- 1. fn_generate_th_site_plan_v3_app_core: the app wrapper's body as it was.
-- 2. fn_generate_th_site_plan_v3_app_opt falls back to the core (not the wrapper), so the wrapper can call it safely.
-- 3. fn_generate_th_site_plan_v3_app: reads planner.fn_feedback_steer(fid, 'townhome') and reports 'feedback'.
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.fn_generate_th_site_plan_v3_app(integer, integer)'::regprocedure);
  if position('CREATE OR REPLACE FUNCTION public.fn_generate_th_site_plan_v3_app(' in src) = 0 then raise exception 'anchor app'; end if;
  src := replace(src, 'CREATE OR REPLACE FUNCTION public.fn_generate_th_site_plan_v3_app(', 'CREATE OR REPLACE FUNCTION public.fn_generate_th_site_plan_v3_app_core(');
  execute src;
  src := pg_get_functiondef('public.fn_generate_th_site_plan_v3_app_opt(integer, integer, jsonb)'::regprocedure);
  if position('return public.fn_generate_th_site_plan_v3_app(p_ogc_fid, p_budget_ms);' in src) = 0 then raise exception 'anchor opt'; end if;
  src := replace(src, 'return public.fn_generate_th_site_plan_v3_app(p_ogc_fid, p_budget_ms);', 'return public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, p_budget_ms);');
  execute src;
end $do$;

create or replace function public.fn_generate_th_site_plan_v3_app(p_ogc_fid integer, p_budget_ms integer default 12000)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
-- The app's townhome call, with feedback (2026-11-30): the parcel's own notes set its settings; the lessons that reach it
-- from other parcels are drawn too, each run on half the budget, and kept only with at least as many homes and no more
-- failures. Without notes: fn_generate_th_site_plan_v3_app_core, unchanged.
declare st jsonb; own jsonb; gd jsonb; op jsonb; gp jsonb; b int; r jsonb; g jsonb; rh int; gh int; rf int; gf int; verdict text;
begin
  st := planner.fn_feedback_steer(p_ogc_fid, 'townhome');
  own := st->'own'; gd := st->'guidance';
  if own is null and gd is null then return public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, p_budget_ms); end if;
  op := coalesce(own->'params', '{}'::jsonb);
  b := least(greatest(coalesce(p_budget_ms, 12000), 1000), 15000);
  if gd is not null and coalesce(gd->'params', '{}'::jsonb) <> '{}'::jsonb then
    gp := (gd->'params') || op;
    r := case when op = '{}'::jsonb then public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, greatest(b / 2, 4000))
              else public.fn_generate_th_site_plan_v3_app_opt(p_ogc_fid, greatest(b / 2, 4000), op) end;
    g := public.fn_generate_th_site_plan_v3_app_opt(p_ogc_fid, greatest(b / 2, 4000), gp);
    rh := coalesce((r->'metrics'->>'homes')::int, jsonb_array_length(coalesce(r->'buildings', '[]'::jsonb)));
    gh := coalesce((g->'metrics'->>'homes')::int, jsonb_array_length(coalesce(g->'buildings', '[]'::jsonb)));
    rf := case when jsonb_typeof(r->'fails') = 'array' then jsonb_array_length(r->'fails') else 0 end;
    gf := case when jsonb_typeof(g->'fails') = 'array' then jsonb_array_length(g->'fails') else 0 end;
    if gh >= rh and gf <= rf and gh > 0 then r := g; verdict := 'won'; else verdict := 'lost'; end if;
  else
    r := case when op = '{}'::jsonb then public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, b) else public.fn_generate_th_site_plan_v3_app_opt(p_ogc_fid, b, op) end;
  end if;
  return r || jsonb_build_object('feedback', jsonb_strip_nulls(jsonb_build_object(
    'own_ids', own->'ids', 'own_params', case when op <> '{}'::jsonb then op end,
    'guidance_ids', gd->'ids', 'lessons', gd->'lessons', 'guidance', verdict)));
end $function$;
