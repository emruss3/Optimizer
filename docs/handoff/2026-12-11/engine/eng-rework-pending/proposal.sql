-- MAX-6 / MF-3 engine half: a rework-to-fit that has no time left in the request is asked for, not skipped.
-- Owner yes 2026-12-11 (queue MF-2, MAX-6/MF-3, MF-1, NUM-10(c)). Off by default (training.ai_config
-- mf_rework_pending.on false; session override mf.rework_pending = on | off). Off, fn_mf_frontage_plan_fitted behaves
-- exactly as before (the only other change, the mf.rework_force session setting, is unset in every existing call).
-- On: where the redraw would be skipped for time and the floors hold fewer homes than planned, the plan carries
-- rework_to_fit {version rework_to_fit_v3, pending true, target_homes N, floor_fit_first_draw M}; the app then calls
-- fn_mf_rework_to_fit_app through engine-long, which draws the plan again with the time to rework it.
-- Max-units rule: nothing here lowers a count. A pending rework keeps the planned homes; the rework only enlarges
-- buildings until their floors hold them (fn_mf_frontage_plan_fitted, unchanged in what it does).

insert into training.ai_config (key, value, source)
select 'mf_rework_pending', '{"on": false, "force_stop_after_s": 100, "force_budget_s": 40}'::jsonb,
       'MAX-6 / MF-3 (owner yes 2026-12-11): when fn_mf_frontage_plan_fitted has no time left in the request for its redraw and the floors hold fewer homes than planned, it returns rework_to_fit.pending with target_homes in place of skipped; fn_mf_rework_to_fit_app (engine-long) draws the plan again with mf.rework_force on: the time check becomes force_stop_after_s and the redraw budget force_budget_s. Session override mf.rework_pending.'
where not exists (select 1 from training.ai_config where key = 'mf_rework_pending');

do $do$
declare
  src text := pg_get_functiondef('public.fn_mf_frontage_plan_fitted(integer,uuid)'::regprocedure);
  a1 text := $a$budget numeric := coalesce((public.fn_mf_unit_program_cfg()->>'rework_budget_s')::numeric, 8);$a$;
  b1 text := $b$budget numeric := case when coalesce(current_setting('mf.rework_force', true), '') = 'on'
    then greatest(coalesce((public.fn_mf_unit_program_cfg()->>'rework_budget_s')::numeric, 8), coalesce((select (value->>'force_budget_s')::numeric from training.ai_config where key = 'mf_rework_pending'), 40))
    else coalesce((public.fn_mf_unit_program_cfg()->>'rework_budget_s')::numeric, 8) end;$b$;
  a2 text := $a$coalesce((public.fn_mf_unit_program_cfg()->>'rework_stop_after_s')::numeric, 7)$a$;
  b2 text := $b$(case when coalesce(current_setting('mf.rework_force', true), '') = 'on' then coalesce((select (value->>'force_stop_after_s')::numeric from training.ai_config where key = 'mf_rework_pending'), 100) else coalesce((public.fn_mf_unit_program_cfg()->>'rework_stop_after_s')::numeric, 7) end)$b$;
  a3 text := $a$    return base || jsonb_build_object('rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v2', 'skipped', 'no time left in this call for a redraw'));$a$;
  b3 text := $b$    -- MAX-6 / MF-3 (training.ai_config mf_rework_pending, default off): ask for the redraw in another request instead of skipping it
    if coalesce(nullif(current_setting('mf.rework_pending', true), ''),
                case when coalesce((select value->'on' = 'true'::jsonb from training.ai_config where key = 'mf_rework_pending'), false) then 'on' else 'off' end) = 'on' then
      fit0 := public.fn_mf_floor_fit_program(p_ogc_fid, base);
      planned := coalesce((fit0->>'planned')::numeric, (base#>>'{metrics,units}')::numeric, 0);
      if fit0 is null or (fit0->>'homes')::numeric >= planned then return base; end if;
      return base || jsonb_build_object('rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v3', 'pending', true,
        'target_homes', planned, 'floor_fit_first_draw', fit0->'homes',
        'reason', 'no time left in this call for a redraw; the app asks for it on the long path (fn_mf_rework_to_fit_app)'));
    end if;
    return base || jsonb_build_object('rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v2', 'skipped', 'no time left in this call for a redraw'));$b$;
  n int;
begin
  if md5(src) <> 'c5c856aefba2c8e009970b2e12cb5d6f' then raise exception 'fn_mf_frontage_plan_fitted changed since read: %', md5(src); end if;
  if position('mf_rework_pending' in src) > 0 then raise exception 'already patched'; end if;
  n := (length(src) - length(replace(src, a1, ''))) / length(a1); if n <> 1 then raise exception 'anchor 1 found % times', n; end if;
  n := (length(src) - length(replace(src, a2, ''))) / length(a2); if n <> 2 then raise exception 'anchor 2 found % times, expected 2', n; end if;
  n := (length(src) - length(replace(src, a3, ''))) / length(a3); if n <> 1 then raise exception 'anchor 3 found % times', n; end if;
  src := replace(src, a3, b3);   -- before a2: b3 must keep its own copy of a2's text untouched (it has none)
  src := replace(src, a1, b1);
  src := replace(src, a2, b2);
  execute src;
end $do$;

-- The redraw on the long path: the same apartment request again, with the time to rework it. engine-long only (the
-- direct call has a 20 s limit). Returns the plan unchanged when the switch is off or no rework is pending.
create or replace function public.fn_mf_rework_to_fit_app(p_ogc_fid integer, p_rework jsonb, p_typology text default 'multifamily',
  p_seed integer default 1, p_pins jsonb default null, p_parent uuid default null, p_context_id uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions', 'pg_temp'
as $fn$
-- security definer: it reads training.ai_config; it never saves (p_persist false), as engine-long never does
declare v_on boolean;
begin
  select coalesce(value->'on' = 'true'::jsonb, false) into v_on from training.ai_config where key = 'mf_rework_pending';
  if not coalesce(nullif(current_setting('mf.rework_pending', true), '') = 'on', coalesce(v_on, false)) then
    return jsonb_build_object('rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v3', 'skipped', 'the rework switch is off'));
  end if;
  if p_rework is null or coalesce((p_rework->>'pending')::boolean, false) is not true then
    return jsonb_build_object('rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v3', 'skipped', 'no rework is pending on this plan'));
  end if;
  perform set_config('mf.rework_force', 'on', true);
  return public.fn_generate_mf_site_plan_v2_app(p_ogc_fid, p_typology, p_seed, p_pins, p_parent, false, p_context_id);
end
$fn$;
revoke all on function public.fn_mf_rework_to_fit_app(integer, jsonb, text, integer, jsonb, uuid, uuid) from public;
grant execute on function public.fn_mf_rework_to_fit_app(integer, jsonb, text, integer, jsonb, uuid, uuid) to anon, authenticated, service_role;
