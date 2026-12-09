-- Building program for apartment plans (owner 2026-12-09, 468 Ponder Pl #100-121: "You wouldn't build a small one-off
-- building like this; you would just make the original larger or do a couple of 3-story buildings to avoid the elevator
-- costs. The second building has like 15 units, an elevator and no stairs."). Applied live as mf_building_program_min_size,
-- mf_building_code_v1, mf_proforma_elevator_cars, mf_building_code_homes_by_area, mf_frontage_plan_by_program,
-- mf_fitted_uses_building_program, mf_building_program_min_bar_shape, mf_building_program_on (plus SQL-editor patches
-- recorded by that last one); release mf_building_program_2026-12-09.
--
-- The in-place patches to fn_generate_mf_frontage_plan (bar trim keeps the minimum building; stub rear bars dropped),
-- fn_mf_frontage_plan_fitted, fn_generate_mf_site_plan_v2_app, fn_plan_proforma and fn_plan_financials are in
-- supabase/engine_snapshots/mf_building_program_2026-12-09.sql. The new functions follow.

insert into training.ai_config(key, value) values ('mf_building_program', jsonb_build_object(
 'enabled', true, 'min_homes_elevator_building', 40, 'min_homes_walkup_building', 12, 'walkup_max_stories', 3,
 'single_exit_max_stories', 3, 'single_exit_max_homes_per_story', 4, 'exit_separation_share_of_diagonal', 0.333,
 'elevator_car_cost', 170400, 'compare_stories', true, 'homes_tolerance_share', 0.03, 'compare_budget_s', 6,
 'min_bar_length_share_of_depth', 1.5)) on conflict (key) do nothing;
-- (the live row also carries a source for every value)

CREATE OR REPLACE FUNCTION public.fn_mf_building_code(p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Code program for each apartment building (owner 2026-12-09: every building must meet code; two exit stairs where
-- required; an elevator only where height and homes justify it; no small one-off buildings). A building is a structure:
-- bars that touch (structure_group, the grouping the entry grading and the 3D use) are one building, so a wrap's legs share
-- its stairs, elevator and home count. Rules and sources: training.ai_config mf_building_program; elevator threshold and
-- cars from the interior rulebook (fn_unit_program).
declare bp jsonb := public.fn_mf_building_program_cfg(); up jsonb := public.fn_unit_program('multifamily');
  core_w numeric := coalesce((up#>>'{core,width_ft}')::numeric, 12); hw numeric := coalesce((up#>>'{elevator,hoistway_ft}')::numeric, 8.5);
  emin int := (bp->>'elevator_min_stories')::int; dpc int := (bp->>'dwellings_per_car')::int;
  minw numeric; tot_gsf numeric; plan_u numeric; nstruct int; s record; b jsonb; i int;
  fl int; homes numeric; hpf int; elev boolean; cars int; exits int; len numeric; dep numeric; diag numeric; span numeric;
  sep_need numeric; len_need numeric; minh numeric; issues jsonb; code jsonb; codes jsonb := '{}'::jsonb;
  all_issues jsonb := '[]'::jsonb; out jsonb := '[]'::jsonb; summ jsonb := '[]'::jsonb; k int := 0;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_typeof(p_plan->'buildings') <> 'array' then return p_plan; end if;
  select min(coalesce((u->>'template_min_width_ft')::numeric, (u->>'min_frontage_ft')::numeric)) into minw from jsonb_array_elements(up->'units') u;
  select coalesce(sum((x->>'gsf')::numeric), 0) into tot_gsf from jsonb_array_elements(p_plan->'buildings') x where nullif(x->>'gsf', '') is not null;
  plan_u := coalesce(nullif(p_plan #>> '{metrics,units}', '')::numeric, 0);
  -- one row per structure: homes summed, stories the tallest, geometry the union (drafted plans carry no units yet: homes by floor-area share)
  with bars as (
    select o - 1 o, coalesce(x->>'structure_group', 'b' || o) sk,
           coalesce(nullif(x->>'units', '')::numeric, case when tot_gsf > 0 then round(plan_u * coalesce((x->>'gsf')::numeric, 0) / tot_gsf) end, 0) bh
      from jsonb_array_elements(p_plan->'buildings') with ordinality e(x, o))
  select count(distinct sk) into nstruct from bars where bh > 0;
  for s in with bars as (
    select o - 1 o, coalesce(x->>'structure_group', 'b' || o) sk,
           coalesce(nullif(x->>'units', '')::numeric, case when tot_gsf > 0 then round(plan_u * coalesce((x->>'gsf')::numeric, 0) / tot_gsf) end, 0) bh,
           greatest(1, coalesce(nullif(x->>'residential_levels', '')::numeric, nullif(x->>'stories', '')::numeric, nullif(p_plan #>> '{metrics,stories}', '')::numeric, 1)::int) bfl,
           nullif(x->>'length_ft', '')::numeric blen, nullif(x->>'depth_ft', '')::numeric bdep,
           case when x ? 'geom_2274' then st_setsrid(st_geomfromgeojson(x->'geom_2274'), 2274) end g
      from jsonb_array_elements(p_plan->'buildings') with ordinality e(x, o))
           select sk, sum(bh) bh, max(bfl) bfl, count(*) nbars, min(o) first_o, st_union(g) g, max(blen) blen, max(bdep) bdep
             from bars where bh > 0 and g is not null group by sk order by min(o) loop
    k := k + 1; issues := '[]'::jsonb; homes := s.bh; fl := s.bfl; hpf := ceil(homes / fl)::int;
    elev := fl >= emin; cars := case when elev then greatest(1, ceil(homes / dpc::numeric)::int) else 0 end;
    -- exit stairs: none in a one-story building (doors at grade); one only up to 3 stories and 4 homes a story (IBC 1006.3.4); else two
    exits := case when fl = 1 then 0 when fl <= (bp->>'single_exit_max_stories')::int and hpf <= (bp->>'single_exit_max_homes_per_story')::int then 1 else 2 end;
    if s.nbars = 1 then
      dep := coalesce(s.bdep, ((st_perimeter(s.g) / 2) - sqrt(greatest((st_perimeter(s.g) / 2) ^ 2 - 4 * st_area(s.g), 0))) / 2);
      len := coalesce(s.blen, st_area(s.g) / nullif(dep, 0));
      diag := sqrt(len ^ 2 + dep ^ 2); span := len - core_w;   -- stairs at the two ends of the corridor
    else
      diag := st_maxdistance(s.g, s.g); span := diag - 2 * core_w; len := null; dep := null;   -- legs: stairs at the far ends
    end if;
    sep_need := case when exits = 2 then (bp->>'exit_separation_share_of_diagonal')::numeric * diag else 0 end;
    if exits = 2 and span < sep_need then issues := issues || '"exit_stairs_too_close"'::jsonb; end if;
    if s.nbars = 1 and exits > 0 then
      -- the corridor holds the stairs, the elevator bank and at least one home each side of the core
      len_need := exits * core_w + case when elev then hw * cars else 0 end + 2 * coalesce(minw, 14);
      if len < len_need then issues := issues || '"stairs_and_elevator_do_not_fit"'::jsonb; end if;
    end if;
    if nstruct > 1 and s.nbars = 1 and len < coalesce((bp->>'min_bar_length_share_of_depth')::numeric, 0) * dep - 0.5 then
      issues := issues || '"bar_shorter_than_its_proportion"'::jsonb; end if;
    minh := case when elev then (bp->>'min_homes_elevator_building')::numeric else (bp->>'min_homes_walkup_building')::numeric end;
    if nstruct > 1 and homes < minh then issues := issues || to_jsonb(case when elev then 'small_elevator_building' else 'small_walkup_building' end); end if;
    code := jsonb_build_object('building', k, 'bars', s.nbars, 'stories', fl, 'homes', homes, 'homes_per_floor', hpf,
      'construction', case when fl <= 3 then 'walk-up' when fl = 4 then 'elevator, wood frame' else 'elevator, Type III or over a podium' end,
      'exit_stairs', exits,
      'exit_stairs_basis', case exits when 0 then 'one story: exits are doors at grade'
                                     when 1 then 'single exit: at most 3 stories and 4 homes a story (IBC 1006.3.4)'
                                     else 'two exit stairs: more than 3 stories or more than 4 homes a story (IBC 1006.3.3)' end,
      'stair_separation_ft', case when exits = 2 then round(span) end, 'stair_separation_required_ft', case when exits = 2 then round(sep_need) end,
      'elevator', elev, 'elevator_cars', cars,
      'elevator_basis', case when elev then fl || ' stories: elevator at ' || emin || '+ stories, ' || cars || ' car(s) at up to ' || dpc || ' homes a car'
                             else fl || ' stories: walk-up, no elevator (ground-floor homes accessible, FHA)' end,
      'min_homes', minh, 'issues', issues, 'ok', jsonb_array_length(issues) = 0);
    codes := codes || jsonb_build_object(s.sk, code || jsonb_build_object('_first', s.first_o));
    all_issues := all_issues || (select coalesce(jsonb_agg(jsonb_build_object('building', k, 'issue', x)), '[]'::jsonb) from jsonb_array_elements_text(issues) x);
    summ := summ || jsonb_strip_nulls(code - 'exit_stairs_basis' - 'elevator_basis' - 'construction' - 'issues');
  end loop;
  -- each bar carries its building's program; the building's cars are counted once, on its first bar
  for i in 0 .. jsonb_array_length(p_plan->'buildings') - 1 loop
    b := p_plan->'buildings'->i;
    code := codes -> coalesce(b->>'structure_group', 'b' || (i + 1));
    if code is not null then
      b := b || jsonb_build_object('elevator', (code->>'elevator')::boolean, 'exit_stairs', (code->>'exit_stairs')::int, 'homes_per_floor', (code->>'homes_per_floor')::int,
        'elevator_cars', case when i = (code->>'_first')::int then (code->>'elevator_cars')::int else 0 end,
        'building_code', jsonb_strip_nulls(code - '_first'));
    end if;
    out := out || jsonb_build_array(b);
  end loop;
  return p_plan || jsonb_build_object('buildings', out, 'building_code', jsonb_build_object('version', 'mf_building_code_v2', 'ok', jsonb_array_length(all_issues) = 0,
    'issues', all_issues, 'buildings', summ, 'elevator_cars', (select coalesce(sum((x->>'elevator_cars')::int), 0) from jsonb_array_elements(summ) x),
    'basis', 'one building per structure (touching bars); IBC 2024 1006.3.3/1006.3.4 exits, 1007.1.1 separation; elevator by the interior rulebook; minimum homes per building from training.ai_config mf_building_program'));
end $function$;

CREATE OR REPLACE FUNCTION public.fn_mf_building_program_cfg()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select value from training.ai_config where key = 'mf_building_program'), '{}'::jsonb)
    || jsonb_build_object('on', case nullif(current_setting('mf.building_program', true), '') when 'on' then true when 'off' then false
         else coalesce(((select value from training.ai_config where key = 'mf_building_program')->>'enabled')::boolean, false) end,
       'elevator_min_stories', coalesce((public.fn_unit_program('multifamily')#>>'{elevator,min_stories}')::int, 4),
       'dwellings_per_car', coalesce((public.fn_unit_program('multifamily')#>>'{elevator,dwellings_per_car}')::int, 120))
$function$;

CREATE OR REPLACE FUNCTION public.fn_mf_frontage_draft_at(p_ogc_fid integer, p_ctx uuid, p_stories text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare prev text := current_setting('mf.stories_max', true); r jsonb;
begin
  if nullif(p_stories, '') is not null then perform set_config('mf.stories_max', p_stories, true); end if;
  r := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, p_ctx, false);
  perform set_config('mf.stories_max', coalesce(prev, ''), true);
  return r;
exception when query_canceled then raise;
when others then
  perform set_config('mf.stories_max', coalesce(prev, ''), true);
  return jsonb_build_object('error', sqlerrm);
end $function$;

CREATE OR REPLACE FUNCTION public.fn_mf_frontage_plan_by_program(p_ogc_fid integer, p_ctx uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare bp jsonb := public.fn_mf_building_program_cfg(); base jsonb; plan jsonb; f jsonb; s int; st int; sts int[]; emin int; w int;
  opts jsonb := '[]'::jsonb; o jsonb; plans jsonb := '{}'::jsonb; maxu numeric; tol numeric; pick jsonb; t0 timestamptz := clock_timestamp();
  budget numeric; skipped jsonb := '[]'::jsonb;
begin
  base := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, p_ctx, false);
  if base is null or base ? 'error' or not coalesce((bp->>'on')::boolean, false) then return base; end if;
  base := public.fn_mf_building_code(base);
  s := nullif(base #>> '{metrics,stories}', '')::int; emin := (bp->>'elevator_min_stories')::int; w := least((bp->>'walkup_max_stories')::int, emin - 1);
  if s is null or s < emin or not coalesce((bp->>'compare_stories')::boolean, false) then
    return base || jsonb_build_object('building_program', jsonb_build_object('version', 'mf_building_program_v1', 'stories', s, 'compared', false,
      'note', case when s < emin then 'walk-up at the brief''s stories: no elevator to compare' else 'comparison off' end));
  end if;
  budget := coalesce((bp->>'compare_budget_s')::numeric, 6); tol := coalesce((bp->>'homes_tolerance_share')::numeric, 0.03);
  -- the walk-up first, so it is always drawn within the time budget; the elevator threshold next
  sts := array[s] || case when s > w then array[w] else '{}'::int[] end || case when s > emin then array[emin] else '{}'::int[] end;
  foreach st in array sts loop
    if st <> s and extract(epoch from clock_timestamp() - t0) >= budget then skipped := skipped || to_jsonb(st); continue; end if;
    plan := case when st = s then base else public.fn_mf_building_code(public.fn_mf_frontage_draft_at(p_ogc_fid, p_ctx, st::text)) end;
    if plan is null or plan ? 'error' then
      opts := opts || jsonb_build_object('stories', st, 'error', coalesce(plan->>'error', 'no plan')); continue;
    end if;
    -- the drafter caps stories but may draw fewer: one option per stories drawn
    if exists (select 1 from jsonb_array_elements(opts) x where (x->>'stories_drawn')::int = (plan #>> '{metrics,stories}')::int) then continue; end if;
    begin f := public.fn_plan_financials(p_ogc_fid, plan, '{}'::jsonb); exception when query_canceled then raise; when others then f := jsonb_build_object('available', false, 'reason', sqlerrm); end;
    o := jsonb_strip_nulls(jsonb_build_object('stories', st, 'stories_drawn', (plan #>> '{metrics,stories}')::int,
      'homes', coalesce((f #>> '{unit_program,units}')::numeric, (plan #>> '{metrics,units}')::numeric), 'homes_drawn', (plan #>> '{metrics,units}')::numeric,
      'gsf', (plan #>> '{metrics,gsf}')::numeric, 'buildings', jsonb_array_length(plan->'buildings'),
      'building_homes', (select jsonb_agg(x->'homes') from jsonb_array_elements(plan #> '{building_code,buildings}') x),
      'elevator_cars', (plan #>> '{building_code,elevator_cars}')::int, 'code_ok', coalesce((plan #>> '{building_code,ok}')::boolean, false),
      'code_issues', plan #> '{building_code,issues}', 'stalls', (plan #>> '{metrics,stalls}')::numeric,
      'priced', coalesce((f->>'available')::boolean, false), 'price_reason', case when not coalesce((f->>'available')::boolean, false) then f->>'reason' end,
      'product', f->>'product', 'total_cost', round((f #>> '{uses,total_uses}')::numeric), 'stabilized_noi', round((f #>> '{revenue,stabilized_noi}')::numeric),
      'value', round((f #>> '{revenue,sale_value}')::numeric), 'profit', round((f #>> '{returns,profit}')::numeric),
      'yield_on_cost', (f #>> '{yield_and_coverage,stabilized_yield_on_cost}')::numeric));
    opts := opts || o; plans := plans || jsonb_build_object(st::text, plan);
  end loop;
  -- code-passing plans first; then most homes within the tolerance; then profit
  select coalesce(max((x->>'homes')::numeric), 0) into maxu from jsonb_array_elements(opts) x
   where x ? 'homes' and ((x->>'code_ok')::boolean or not exists (select 1 from jsonb_array_elements(opts) y where (y->>'code_ok')::boolean));
  select x into pick from jsonb_array_elements(opts) x
   where x ? 'homes' and ((x->>'code_ok')::boolean or not exists (select 1 from jsonb_array_elements(opts) y where (y->>'code_ok')::boolean))
     and (x->>'homes')::numeric >= maxu * (1 - tol)
   order by (x->>'priced')::boolean desc, (x->>'profit')::numeric desc nulls last, (x->>'homes')::numeric desc, (x->>'stories')::int desc limit 1;
  if pick is null then return base; end if;
  plan := plans -> (pick->>'stories');
  return plan || jsonb_build_object('flags', coalesce(plan->'flags', '[]'::jsonb) || to_jsonb('building_program_' || (pick->>'stories_drawn') || '_story_v1'),
    'building_program', jsonb_build_object('version', 'mf_building_program_v1', 'compared', true, 'stories', (pick->>'stories')::int, 'stories_brief', s,
      'chosen', pick, 'options', opts, 'skipped_for_time', case when jsonb_array_length(skipped) > 0 then skipped end,
      'seconds', round(extract(epoch from clock_timestamp() - t0)::numeric, 1),
      'basis', format('kept the best profit among plans that meet the building code and carry at least %s%% of the most homes (%s); walk-ups at %s stories or fewer, elevators from %s stories',
        round(100 * (1 - tol)), maxu, w, emin)));
end $function$;
