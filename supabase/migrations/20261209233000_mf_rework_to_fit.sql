-- Re-work the site when the floors hold fewer homes than planned (owner 2026-12-09: "I don't want the site generator to
-- create a building for 125 units, but then the floorplate engine can only fit 100 units, so the project adjusts to the 100
-- units without trying to re-work the site or make the building larger"). Applied live as mf_frontage_plan_gsf_scale_setting,
-- mf_rework_to_fit, mf_rework_to_fit_session_switch, mf_rework_to_fit_budgeted_search, mf_rework_to_fit_site_limit,
-- mf_rework_to_fit_security_definer; release mf_rework_to_fit.
--
-- The floor-fit cap (mf_unit_program.floor_fit) is off: a shortfall never cuts homes. Instead the frontage drafter redraws
-- with more building floor area for the same homes until the floors (fn_mf_floor_fit, the shared rulebook) hold the plan, or
-- the drafter can draw no more floor area on the site. 5525 Mt View Rd: 32 homes, floors held 22 at 34,560 SF; redrawn at
-- 42,509 SF they hold 34 (2.9 s through PostgREST). 553450: the site is at its buildable limit, 73 of 77 held, said so.

-- fn_generate_mf_frontage_plan: mf.gsf_scale enlarges the floor area aimed for, after the homes are counted
do $$
declare src text := pg_get_functiondef('public.fn_generate_mf_frontage_plan'::regproc);
  a text := $a$  covcap := lot * coalesce(nullif(hc->>'max_building_coverage_pct','')::numeric, nullif(hc->>'max_coverage_pct','')::numeric, 100) / 100.0;$a$;
begin
  if position('mf.gsf_scale' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'anchor missing'; end if;
  execute replace(src, a, $r$  if nullif(current_setting('mf.gsf_scale', true), '') is not null and current_setting('mf.gsf_scale', true)::numeric between 1 and 3 then
    tgt := tgt * current_setting('mf.gsf_scale', true)::numeric; end if;
$r$ || a);
end $$;

CREATE OR REPLACE FUNCTION public.fn_mf_floor_fit_program(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare um jsonb;
begin
  if p_plan is null or p_plan ? 'error' then return null; end if;
  begin um := public.fn_mf_apply_unit_mix(p_ogc_fid, p_plan, '{}'::jsonb)#>'{metrics,unit_program}'; exception when others then um := null; end;
  if um is null then return public.fn_mf_floor_fit(p_plan); end if;
  return public.fn_mf_floor_fit(jsonb_build_object(
    'buildings', (select coalesce(jsonb_agg(x - 'unit_mix' order by o), '[]'::jsonb) from jsonb_array_elements(p_plan->'buildings') with ordinality e(x, o)),
    'metrics', jsonb_build_object('unit_program', jsonb_build_object('unit_mix', um->'unit_mix')),
    'unit_program_feedback', jsonb_build_object('by_type', (select coalesce(jsonb_object_agg(x->>'unit_type', jsonb_build_object('net_sf', x->'net_sf')), '{}'::jsonb) from jsonb_array_elements(coalesce(um->'by_type', '[]'::jsonb)) x))))
    || jsonb_build_object('planned', coalesce((um->>'units')::numeric, (p_plan#>>'{metrics,units}')::numeric));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_frontage_plan_fitted(p_ogc_fid integer, p_ctx uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare base jsonb; best jsonb; cur jsonb; fit0 jsonb; fit jsonb; bestfit jsonb; planned numeric; s numeric; lo numeric := 1; hi numeric := null;
  tried jsonb := '[]'::jsonb; prev text := current_setting('mf.gsf_scale', true); held boolean := false; sitecap boolean := false; bestscale numeric := 1;
  t0 timestamptz := clock_timestamp(); budget numeric := coalesce((public.fn_mf_unit_program_cfg()->>'rework_budget_s')::numeric, 8); n int := 0; h numeric;
begin
  base := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, p_ctx, false);
  -- on when training.ai_config mf_unit_program.rework_to_fit is true, or for one session with mf.rework_to_fit = 'on'; 'off' compares
  if base is null or base ? 'error' or coalesce(current_setting('mf.rework_to_fit', true), '') = 'off'
     or not (coalesce((public.fn_mf_unit_program_cfg()->>'rework_to_fit')::boolean, false) or coalesce(current_setting('mf.rework_to_fit', true), '') = 'on') then return base; end if;
  fit0 := public.fn_mf_floor_fit_program(p_ogc_fid, base);
  planned := coalesce((fit0->>'planned')::numeric, (base#>>'{metrics,units}')::numeric, 0);
  if fit0 is null or (fit0->>'homes')::numeric >= planned then return base; end if;
  best := base; bestfit := fit0;
  s := least(2.0, greatest(1.05, round(planned / greatest((fit0->>'homes')::numeric, 1), 2)));
  while n < 5 and extract(epoch from clock_timestamp() - t0) < budget loop
    n := n + 1;
    perform set_config('mf.gsf_scale', s::text, true);
    cur := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, p_ctx, false);
    if cur is null or cur ? 'error' or coalesce((cur#>>'{metrics,units}')::numeric, 0) < coalesce((base#>>'{metrics,units}')::numeric, 0) then
      tried := tried || jsonb_build_object('scale', s, 'result', coalesce(cur->>'error', 'fewer homes drawn'));
      hi := s;  -- the site gives no more than this
    else
      if coalesce((cur#>>'{metrics,gsf}')::numeric, 0) <= 1.01 * coalesce((base#>>'{metrics,gsf}')::numeric, 0) then
        tried := tried || jsonb_build_object('scale', s, 'gsf', cur#>'{metrics,gsf}', 'result', 'no more floor area: the site is at its buildable limit');
        sitecap := true; exit;
      end if;
      fit := public.fn_mf_floor_fit_program(p_ogc_fid, cur); h := (fit->>'homes')::numeric;
      tried := tried || jsonb_build_object('scale', s, 'gsf', cur#>'{metrics,gsf}', 'floor_fit', h);
      if h >= planned then
        if not held or s < bestscale then best := cur; bestfit := fit; bestscale := s; end if;
        held := true; hi := s;
      else
        if not held and h > (bestfit->>'homes')::numeric then best := cur; bestfit := fit; bestscale := s; end if;
        lo := s;
      end if;
    end if;
    -- next size: halve toward the smallest that holds; grow by the remaining shortfall while none holds yet
    if hi is null then
      exit when s >= 2.0;
      s := least(2.0, greatest(s + 0.05, round(s * planned / greatest(h, 1), 2)));
    else
      exit when hi - lo <= 0.08;
      s := round((lo + hi) / 2, 2);
    end if;
  end loop;
  perform set_config('mf.gsf_scale', coalesce(prev, ''), true);
  return best || jsonb_build_object(
    'flags', coalesce(best->'flags', '[]'::jsonb) || jsonb_build_array(case when held then 'reworked_to_fit_v1' else 'rework_to_fit_short_v1' end),
    'rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v2', 'homes_planned', planned,
      'floor_fit_first_draw', fit0->'homes', 'floor_fit', bestfit->'homes', 'gsf_scale', bestscale, 'held', held, 'site_at_limit', sitecap, 'tried', tried,
      'gsf_first_draw', base#>'{metrics,gsf}', 'gsf', best#>'{metrics,gsf}', 'seconds', round(extract(epoch from clock_timestamp() - t0)::numeric, 1),
      'note', case when held then 'the buildings were redrawn larger until their floors hold the planned homes'
                   when sitecap then 'the site is at its buildable limit at these stories: the floors hold ' || (bestfit->>'homes') || ' of ' || planned || ' planned homes'
                   else 'not held: the floors hold ' || (bestfit->>'homes') || ' of ' || planned || ' planned homes at the largest building drawn within the time budget or the site' end));
exception when others then
  perform set_config('mf.gsf_scale', coalesce(prev, ''), true);
  return coalesce(base, jsonb_build_object('error', 'frontage_plan_fitted_failed'));
end $function$
;

revoke all on function public.fn_mf_floor_fit_program(integer, jsonb) from public;
revoke all on function public.fn_mf_frontage_plan_fitted(integer, uuid) from public;
grant execute on function public.fn_mf_floor_fit_program(integer, jsonb) to anon, authenticated, service_role;
grant execute on function public.fn_mf_frontage_plan_fitted(integer, uuid) to anon, authenticated, service_role;

-- fn_generate_mf_site_plan_v2 draws the frontage plan through the re-work step
do $$
declare src text := pg_get_functiondef('public.fn_generate_mf_site_plan_v2(integer, text, integer, jsonb, uuid, boolean, uuid)'::regprocedure);
  a text := $a$alt := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, ctx, false);$a$;
begin
  if position(a in src) = 0 then return; end if;
  execute replace(src, a, $r$alt := public.fn_mf_frontage_plan_fitted(p_ogc_fid, ctx);$r$);
end $$;

update training.ai_config set value = value || jsonb_build_object('floor_fit', false, 'rework_to_fit', true, 'rework_budget_s', 8)
where key = 'mf_unit_program';
