-- Engine gate (capacity strategy, Phase 1.1; docs/operations/capacity-strategy-2026-12-10.md).
-- 2026-12-10: ten sessions generating plans at once filled the database (2 cores); sign-in returned 504, the planner
-- context timed out and the map lost tiles. Heavy plan runs now take one of N slots; with none free the call answers at
-- once with {"engine_gate":"busy","retry_after_s":n} and computes nothing, so light requests keep a core. The app waits
-- and asks again ("Queued" in the working bar).
-- Parameter: training.ai_config 'engine_gate' {"on": bool, "slots": int, "retry_after_s": int}. Slots = cores minus one.
-- The gated entry is fn_engine_call; the engine functions themselves are unchanged, and a caller that still calls them
-- directly (an older copy of the app, research batches) is not gated.

insert into training.ai_config(key, value, source)
select 'engine_gate', '{"on": false, "slots": 1, "retry_after_s": 4}'::jsonb,
       'capacity strategy 2026-12-10: heavy plan runs at once (slots = database cores minus one); owner incident 12-10'
where not exists (select 1 from training.ai_config where key = 'engine_gate');

create or replace function public.fn_engine_gate(p_fn text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
-- null: a slot is held until this transaction ends, run the engine. Otherwise the busy answer to return unchanged.
declare cfg jsonb; n int; i int;
begin
  select value into cfg from training.ai_config where key = 'engine_gate';
  if not coalesce((cfg->>'on')::boolean, false) then return null; end if;
  n := least(greatest(coalesce((cfg->>'slots')::int, 1), 1), 64);
  for i in 1..n loop
    if pg_try_advisory_xact_lock(hashtext('engine_gate'), i) then return null; end if;
  end loop;
  return jsonb_build_object('engine_gate', 'busy', 'retry_after_s', greatest(coalesce((cfg->>'retry_after_s')::int, 4), 1), 'slots', n, 'fn', p_fn);
end $function$;

create or replace function public.fn_engine_call(p_fn text, p_args jsonb)
returns jsonb language plpgsql set search_path to 'public', 'extensions' as $function$
-- The app's gated entry to the heavy plan engines. Runs as the caller, so each engine keeps its own grants and row security.
declare a jsonb := coalesce(p_args, '{}'::jsonb); gate jsonb;
  j_pins jsonb := nullif(a->'p_pins', 'null'::jsonb);
  j_opt jsonb := coalesce(nullif(a->'p_opt', 'null'::jsonb), '{}'::jsonb);
begin
  if p_fn is null or p_fn not in ('fn_generate_mf_site_plan_v2_app', 'fn_mf_level_site_app', 'fn_generate_th_site_plan_v3_app',
      'fn_generate_th_site_plan_v3_app_opt', 'fn_sf_v1_plan_app', 'fn_sf_v1_candidates_app', 'fn_sf_v1_deep_search') then
    raise exception 'fn_engine_call: % is not a gated engine', coalesce(p_fn, 'null') using errcode = '22023';
  end if;
  if (a->>'p_ogc_fid') is null then raise exception 'fn_engine_call: p_ogc_fid is required' using errcode = '22023'; end if;
  gate := public.fn_engine_gate(p_fn);
  if gate is not null then return gate; end if;
  if p_fn = 'fn_generate_mf_site_plan_v2_app' then
    return public.fn_generate_mf_site_plan_v2_app((a->>'p_ogc_fid')::int, coalesce(a->>'p_typology', 'multifamily'), coalesce((a->>'p_seed')::int, 1),
      j_pins, nullif(a->>'p_parent', '')::uuid, coalesce((a->>'p_persist')::boolean, false), nullif(a->>'p_context_id', '')::uuid);
  elsif p_fn = 'fn_mf_level_site_app' then
    return public.fn_mf_level_site_app((a->>'p_ogc_fid')::int, a->'p_plan', coalesce(a->>'p_typology', 'multifamily'), coalesce((a->>'p_seed')::int, 1),
      coalesce((a->>'p_persist')::boolean, false), nullif(a->>'p_context_id', '')::uuid);
  elsif p_fn = 'fn_generate_th_site_plan_v3_app' then
    return public.fn_generate_th_site_plan_v3_app((a->>'p_ogc_fid')::int, coalesce((a->>'p_budget_ms')::int, 12000));
  elsif p_fn = 'fn_generate_th_site_plan_v3_app_opt' then
    return public.fn_generate_th_site_plan_v3_app_opt((a->>'p_ogc_fid')::int, coalesce((a->>'p_budget_ms')::int, 12000),
      coalesce(nullif(a->'p_params', 'null'::jsonb), '{}'::jsonb));
  elsif p_fn = 'fn_sf_v1_plan_app' then
    return public.fn_sf_v1_plan_app((a->>'p_ogc_fid')::int, j_opt);
  elsif p_fn = 'fn_sf_v1_candidates_app' then
    return public.fn_sf_v1_candidates_app((a->>'p_ogc_fid')::int, j_opt);
  else
    return public.fn_sf_v1_deep_search((a->>'p_ogc_fid')::int, j_opt, nullif(a->>'p_search_id', '')::uuid);
  end if;
end $function$;

grant execute on function public.fn_engine_gate(text) to anon, authenticated, service_role;
grant execute on function public.fn_engine_call(text, jsonb) to anon, authenticated, service_role;
comment on function public.fn_engine_call(text, jsonb) is 'Gated entry to the heavy plan engines (capacity strategy 2026-12-10). Busy answer: {"engine_gate":"busy","retry_after_s":n}.';
