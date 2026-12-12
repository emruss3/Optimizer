-- =====================================================================================================================
-- Engine change: the building code reads the stories the plan draws (vertical circulation on engine plans)
-- Owner, 2026-12-11, on the Building stack of 1011 21st Ave N (487850, two 6-story bars, 127 homes) on live:
-- "You have to have vertical circulation. Is this you or the engine?"
--
-- NOT APPLIED. Proposal only, written 2026-12-11 from read-only work on the live project (okxrvetbzpoazrybhcqj).
-- Apply as ONE migration, name: mf_building_code_floors_off_2026_12_11. Then record the release (bottom of this file).
--
-- THE DEFECT
--   public.fn_mf_building_code(jsonb) takes each bar's stories from
--     coalesce(residential_levels, stories, metrics.stories, 1)
--   The engine's own generator (generator_version mf_max_gsf_v1, the plan fn_generate_mf_site_plan_v2_app returns when
--   neither the frontage drafter nor the podium drafter wins) writes the count as `floors` on each bar and in metrics,
--   never `stories` or `residential_levels`. Every such bar falls through to 1 story: 0 exit stairs ("one story: exits
--   are doors at grade"), no elevator, 0 cars, homes_per_floor = all the building's homes. The app's floor plates draw
--   exactly the engine's stairs and elevator (generateMfPlan.ts engineEntryProps), so a 6-story plate draws no core.
--   fn_mf_unit_program_feedback already reads `floors` as the last fallback; fn_mf_building_code does not.
--
-- WHAT CHANGES
--   1. public.fn_mf_building_code(jsonb), patched at 3 anchors: when the switch is on, the bar's `floors` is read after
--      residential_levels and stories, and the plan's metrics.floors after metrics.stories. Order:
--        residential_levels, stories, floors, metrics.stories, metrics.floors, 1
--      Plans that carry residential_levels or stories (frontage, seed, podium, wrap drafters) are unchanged either way.
--   2. training.ai_config mf_building_program gains "stories_from_floors": false. Session switch for one transaction:
--      set_config('mf.bc_floors', 'on' | 'off', true).
--   Nothing else is edited. fn_generate_mf_site_plan_v2_app, the generators, grants: unchanged. Homes, unit mix,
--   geometry and metrics are not touched by this function (it only annotates buildings and adds building_code).
--
-- READ 2026-12-11 against the live source: md5(pg_get_functiondef('public.fn_mf_building_code(jsonb)'))
--   = c54d5aacd5781576126e6738930bf992 (8,273 chars). Each anchor occurs exactly once; 'use_fl', 'stories_from_floors'
--   and 'mf.bc_floors' occur 0 times; fn_engine_drift() empty. fn_engine_drift does NOT cover fn_mf_building_code
--   (training.engine_function_hash has no row for it), so the md5 check below is the only guard.
--
-- THE DO BLOCK CHECKS ITSELF on the 487850 plan as live returned it (bars, homes, floors, structure groups and
-- footprints from the captured fn_engine_call answer; fixture F below) and on the same plan with `stories` set
-- (fixture S), before and after the patch in one transaction, and raises (undoing the migration) unless:
--   (a) switch off: F and S give exactly what they gave before;
--   (b) switch on: S is unchanged; F gives stories 6, two exit stairs, an elevator with 1 car, 11 homes a floor in each
--       of the two buildings, building_code.ok true, and the same homes per bar.
--
-- TO TURN ON after tests.sql sections C and D pass (migration mf_building_code_floors_on_2026_12_11):
--   update training.ai_config set value = value || '{"stories_from_floors": true}'::jsonb where key = 'mf_building_program';
-- TO UNDO: the same with false. The function then returns exactly what it returns today.
-- =====================================================================================================================
do $patch$
declare
  src text; a text[]; r text[]; i int; n int;
  f jsonb := '{"parcel_ogc_fid":487850,"generator_version":"mf_max_gsf_v1","metrics":{"units":127,"floors":6},"buildings":[{"i":1,"units":64,"floors":6,"structure_id":1,"structure_group":0,"footprint_sf":9405,"geom_2274":{"type":"Polygon","coordinates":[[[1729640.88,668233.24],[1729574.43,668222.6],[1729552.27,668360.94],[1729559.7,668362.13],[1729618.85,668370.8],[1729640.88,668233.24]]]}},{"i":2,"units":63,"floors":6,"structure_id":2,"structure_group":1,"footprint_sf":9405,"geom_2274":{"type":"Polygon","coordinates":[[[1729510.96,668214.2],[1729444.51,668203.56],[1729422.35,668341.9],[1729429.77,668343.09],[1729488.93,668351.76],[1729510.96,668214.2]]]}}]}'::jsonb;
  s jsonb; f_before jsonb; s_before jsonb; f_off jsonb; s_off jsonb; f_on jsonb; s_on jsonb; bc jsonb;
begin
  src := pg_get_functiondef('public.fn_mf_building_code(jsonb)'::regprocedure);
  if md5(src) <> 'c54d5aacd5781576126e6738930bf992' then raise exception 'fn_mf_building_code changed since it was read: %', md5(src); end if;
  if position('use_fl' in src) > 0 or position('stories_from_floors' in src) > 0 or position('mf.bc_floors' in src) > 0 then
    raise exception 'already patched'; end if;
  s := f || jsonb_build_object('buildings', (select jsonb_agg(x || jsonb_build_object('stories', x->'floors') order by o)
                                               from jsonb_array_elements(f->'buildings') with ordinality t(x, o)));

  perform set_config('mf.bc_floors', '', true);
  f_before := public.fn_mf_building_code(f);
  s_before := public.fn_mf_building_code(s);
  if (f_before #>> '{building_code,buildings,0,stories}')::int <> 1 then
    raise exception 'self-check: the 487850 plan no longer reads as 1 story before the change (fixed elsewhere?): %', f_before #> '{building_code,buildings}';
  end if;

  a := array[
-- a0: declarations
$a0$all_issues jsonb := '[]'::jsonb; out jsonb := '[]'::jsonb; summ jsonb := '[]'::jsonb; k int := 0;$a0$,
-- a1: first statement after the guard
$a1$  plan_u := coalesce(nullif(p_plan #>> '{metrics,units}', '')::numeric, 0);$a1$,
-- a2: the stories of each bar
$a2$greatest(1, coalesce(nullif(x->>'residential_levels', '')::numeric, nullif(x->>'stories', '')::numeric, nullif(p_plan #>> '{metrics,stories}', '')::numeric, 1)::int) bfl,$a2$];
  r := array[
$r0$all_issues jsonb := '[]'::jsonb; out jsonb := '[]'::jsonb; summ jsonb := '[]'::jsonb; k int := 0; use_fl boolean;$r0$,
$r1$  plan_u := coalesce(nullif(p_plan #>> '{metrics,units}', '')::numeric, 0);
  -- the engine's own generator (mf_max_gsf_v1) writes the story count as `floors`; read it after residential_levels and
  -- stories, so a 6-story bar gets its stairs and elevator (owner 2026-12-11: "You have to have vertical circulation").
  -- Off unless mf_building_program.stories_from_floors, or guc mf.bc_floors = 'on' / 'off' for one transaction
  -- (release mf_building_code_floors_off_2026-12-11)
  use_fl := case nullif(current_setting('mf.bc_floors', true), '') when 'on' then true when 'off' then false
                 else coalesce((bp->>'stories_from_floors')::boolean, false) end;$r1$,
$r2$greatest(1, coalesce(nullif(x->>'residential_levels', '')::numeric, nullif(x->>'stories', '')::numeric, case when use_fl then nullif(x->>'floors', '')::numeric end, nullif(p_plan #>> '{metrics,stories}', '')::numeric, case when use_fl then nullif(p_plan #>> '{metrics,floors}', '')::numeric end, 1)::int) bfl,$r2$];

  for i in 1..array_length(a, 1) loop
    n := (length(src) - length(replace(src, a[i], ''))) / length(a[i]);
    if n <> 1 then raise exception 'anchor % found % times', i - 1, n; end if;
    src := replace(src, a[i], r[i]);
  end loop;
  execute src;

  -- (a) switch off: identical to before
  perform set_config('mf.bc_floors', 'off', true);
  f_off := public.fn_mf_building_code(f); s_off := public.fn_mf_building_code(s);
  if f_off is distinct from f_before then raise exception 'self-check: switch off changed the floors-only plan'; end if;
  if s_off is distinct from s_before then raise exception 'self-check: switch off changed the plan that carries stories'; end if;

  -- (b) switch on: the stories plan unchanged; the floors-only plan gets 6 stories, 2 stairs, an elevator, 1 car each
  perform set_config('mf.bc_floors', 'on', true);
  f_on := public.fn_mf_building_code(f); s_on := public.fn_mf_building_code(s);
  perform set_config('mf.bc_floors', '', true);
  if s_on is distinct from s_before then raise exception 'self-check: switch on changed the plan that carries stories'; end if;
  if jsonb_array_length(f_on #> '{building_code,buildings}') <> 2 then raise exception 'self-check: expected 2 buildings, got %', f_on #> '{building_code,buildings}'; end if;
  for bc in select x from jsonb_array_elements(f_on #> '{building_code,buildings}') x loop
    if (bc->>'stories')::int <> 6 or (bc->>'exit_stairs')::int <> 2 or not (bc->>'elevator')::boolean
       or (bc->>'elevator_cars')::int <> 1 or (bc->>'homes_per_floor')::int <> 11 or not (bc->>'ok')::boolean then
      raise exception 'self-check: switch on, building %: %', bc->>'building', bc;
    end if;
  end loop;
  if (f_on #>> '{building_code,elevator_cars}')::int <> 2 or not (f_on #>> '{building_code,ok}')::boolean then
    raise exception 'self-check: switch on, plan code %', f_on->'building_code';
  end if;
  if (select jsonb_agg(x->'units' order by o) from jsonb_array_elements(f_on->'buildings') with ordinality t(x, o))
     is distinct from (select jsonb_agg(x->'units' order by o) from jsonb_array_elements(f_before->'buildings') with ordinality t(x, o)) then
    raise exception 'self-check: homes per bar moved';
  end if;
  if (f_on - 'buildings' - 'building_code') is distinct from (f_before - 'buildings' - 'building_code') then
    raise exception 'self-check: something other than buildings and building_code moved';
  end if;
  raise notice 'fn_mf_building_code patched: md5 %; 487850 stories % -> %, exit stairs % -> %, elevator cars % -> %',
    md5(pg_get_functiondef('public.fn_mf_building_code(jsonb)'::regprocedure)),
    f_before #>> '{building_code,buildings,0,stories}', f_on #>> '{building_code,buildings,0,stories}',
    f_before #>> '{building_code,buildings,0,exit_stairs}', f_on #>> '{building_code,buildings,0,exit_stairs}',
    f_before #>> '{building_code,elevator_cars}', f_on #>> '{building_code,elevator_cars}';
end
$patch$;

-- the switch, off ("source" keeps its history; nothing else in the row changes). source is a jsonb object here.
update training.ai_config
   set value = jsonb_set(value || '{"stories_from_floors": false}'::jsonb, '{source,stories_from_floors}',
         to_jsonb('release mf_building_code_floors_off_2026-12-11: the engine generator mf_max_gsf_v1 writes the story count as floors; when true the building code reads it after residential_levels and stories, so its bars get exit stairs and an elevator by their real height (owner 2026-12-11: "You have to have vertical circulation")'::text), true)
 where key = 'mf_building_program';

-- =====================================================================================================================
-- AFTER the migration (separate calls):
--   select training.fn_engine_record_release('mf_building_code_floors_off_2026-12-11');
--   select count(*) from training.fn_engine_drift();                        -- expect 0
--   select md5(pg_get_functiondef('public.fn_mf_building_code(jsonb)'::regprocedure));   -- expect f6476c34cb2d226c85aaa629b615a0ef; note it in RELEASES.md
--   tests.sql sections C (owner channel, switch per call) and D (PostgREST as anon, switch still off).
-- Then, if C and D pass, migration mf_building_code_floors_on_2026_12_11:
--   update training.ai_config set value = value || '{"stories_from_floors": true}'::jsonb where key = 'mf_building_program';
--   select training.fn_engine_record_release('mf_building_code_floors_on_2026-12-11');
--   tests.sql section E (PostgREST as anon, switch on, 487850 and the cold path), then the live site, Building stack of
--   1011 21st Ave N; export the source next to this file as fn_mf_building_code_<md5>.sql plus a row in RELEASES.md.
-- =====================================================================================================================
