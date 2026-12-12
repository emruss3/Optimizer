-- tests.sql for the engine change "the building code reads the stories the plan draws" (mf_building_code_floors).
-- Project okxrvetbzpoazrybhcqj. Run each statement on its own (a multi-statement call returns only the last result),
-- EXCEPT where a set_config line is inside the query (C2): the switch is transaction-local, so it must be in the same
-- statement as the call, or the test silently measures the switch-off path.
-- Calls marked [heavy] run the plan engine: one at a time, never several agents at once (the live database is shared
-- with the owner's own use). fn_mf_building_code itself is light (no engine run, no table reads but the config).
--
-- Sections A and B were run on 2026-12-11 before any change (owner channel, read-only); the values are beside each.
-- Sections C, D, E are for after proposal.sql is applied (nothing was applied).
-- Sections D and E go through PostgREST as anon, the browser's path (skill optimizer-engine-work section 7).
-- <project url> and <anon key> are placeholders: take them from the Supabase tools at run time and do not write them
-- into any file or log.
--
-- Fixture F (used throughout): the 487850 plan as live returned it on 2026-12-11 through fn_engine_call
-- (fn_generate_mf_site_plan_v2_app, seed 1, persist true), reduced to what fn_mf_building_code reads: homes, floors,
-- structure groups, footprints (EPSG:2274, rounded to 0.01 ft), metrics.units and metrics.floors.
-- Fixture S: F with `stories` = `floors` on each bar (what a frontage or seed plan carries).

-- ---------------------------------------------------------------------------------------------------------------------
-- A. state before (free reads)
-- ---------------------------------------------------------------------------------------------------------------------

-- A1. fingerprint, anchors, switch, drift, grants.
--     got 2026-12-11: bc_md5 c54d5aacd5781576126e6738930bf992, bc_len 8273, a0 1, a1 1, a2 1, use_fl 0, key 0, guc 0,
--     cfg_has false, app_md5 32d079220da35074dc0ccb31313ff825, cfg_fn_md5 91687c76d9ecd783e587ddeef4dec077, drift 0,
--     watched 0 (fn_engine_drift does not cover fn_mf_building_code or the _app wrapper), anon_bc true, anon_call true.
with s as (select pg_get_functiondef('public.fn_mf_building_code(jsonb)'::regprocedure) src)
select md5(src) bc_md5, length(src) bc_len,
 (length(src) - length(replace(src, $a$all_issues jsonb := '[]'::jsonb; out jsonb := '[]'::jsonb; summ jsonb := '[]'::jsonb; k int := 0;$a$, '')))
   / length($a$all_issues jsonb := '[]'::jsonb; out jsonb := '[]'::jsonb; summ jsonb := '[]'::jsonb; k int := 0;$a$) a0,
 (length(src) - length(replace(src, $a$  plan_u := coalesce(nullif(p_plan #>> '{metrics,units}', '')::numeric, 0);$a$, '')))
   / length($a$  plan_u := coalesce(nullif(p_plan #>> '{metrics,units}', '')::numeric, 0);$a$) a1,
 (length(src) - length(replace(src, $a$greatest(1, coalesce(nullif(x->>'residential_levels', '')::numeric, nullif(x->>'stories', '')::numeric, nullif(p_plan #>> '{metrics,stories}', '')::numeric, 1)::int) bfl,$a$, '')))
   / length($a$greatest(1, coalesce(nullif(x->>'residential_levels', '')::numeric, nullif(x->>'stories', '')::numeric, nullif(p_plan #>> '{metrics,stories}', '')::numeric, 1)::int) bfl,$a$) a2,
 position('use_fl' in src) use_fl, position('stories_from_floors' in src) key, position('mf.bc_floors' in src) guc,
 (select value ? 'stories_from_floors' from training.ai_config where key = 'mf_building_program') cfg_has,
 md5(pg_get_functiondef('public.fn_generate_mf_site_plan_v2_app(integer,text,integer,jsonb,uuid,boolean,uuid)'::regprocedure)) app_md5,
 md5(pg_get_functiondef('public.fn_mf_building_program_cfg()'::regprocedure)) cfg_fn_md5,
 (select count(*) from training.fn_engine_drift()) drift,
 (select count(*) from training.engine_function_hash where fn ~ 'fn_mf_building_code|fn_generate_mf_site_plan_v2_app') watched,
 has_function_privilege('anon', 'public.fn_mf_building_code(jsonb)', 'execute') anon_bc,
 has_function_privilege('anon', 'public.fn_engine_call(text,jsonb)', 'execute') anon_call
from s;

-- A2. who calls fn_mf_building_code and who reads its output (got): callers fn_generate_mf_site_plan_v2_app (final plan,
--     both branches), fn_mf_frontage_plan_by_program and fn_mf_frontage_plan_fitted (frontage drafts, which carry
--     `stories`, so unchanged). Readers of building_code / elevator_cars: fn_plan_proforma (an "Elevators" line only
--     for product mf_garden, from building_code.elevator_cars), fn_plan_financials (files that line under building).
--     The app's financials request for 487850 carried no building_code (captured 017_POST_fn_plan_financials_app),
--     so no price moves on that path.
select n.nspname || '.' || p.proname fn, p.prosrc ~ 'fn_mf_building_code' calls_bc, p.prosrc ~ 'building_code' reads_bc,
       p.prosrc ~ 'elevator_cars' reads_cars
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ~ '(fn_mf_building_code|building_code|elevator_cars)' order by 1;

-- ---------------------------------------------------------------------------------------------------------------------
-- B. before, and the fix emulated (owner channel, read-only; fn_mf_building_code is STABLE)
-- ---------------------------------------------------------------------------------------------------------------------

-- B1. fixture F as it is today, and emulated with `stories` copied from `floors` (= what the switch does).
--     got: before, each building: stories 1, exit_stairs 0, elevator false, elevator_cars 0, homes_per_floor 64 / 63,
--          "1 stories: walk-up, no elevator ...", "one story: exits are doors at grade"; building_code md5
--          8da9e2538985dcdfa3f691408ce99b3e (identical to live's answer for 487850).
--     emulated after, each building: stories 6, exit_stairs 2 (separation 128 ft, 52 ft required), elevator true,
--          elevator_cars 1, homes_per_floor 11, construction "elevator, Type III or over a podium", ok true, no issues.
with f as (select '{"parcel_ogc_fid":487850,"generator_version":"mf_max_gsf_v1","metrics":{"units":127,"floors":6},"buildings":[{"i":1,"units":64,"floors":6,"structure_id":1,"structure_group":0,"footprint_sf":9405,"geom_2274":{"type":"Polygon","coordinates":[[[1729640.88,668233.24],[1729574.43,668222.6],[1729552.27,668360.94],[1729559.7,668362.13],[1729618.85,668370.8],[1729640.88,668233.24]]]}},{"i":2,"units":63,"floors":6,"structure_id":2,"structure_group":1,"footprint_sf":9405,"geom_2274":{"type":"Polygon","coordinates":[[[1729510.96,668214.2],[1729444.51,668203.56],[1729422.35,668341.9],[1729429.77,668343.09],[1729488.93,668351.76],[1729510.96,668214.2]]]}}]}'::jsonb p)
select public.fn_mf_building_code(p)->'building_code' before_bc,
       md5((public.fn_mf_building_code(p)->'building_code')::text) before_md5,
       (select jsonb_agg(x->'building_code') from jsonb_array_elements(public.fn_mf_building_code(p || jsonb_build_object('buildings',
          (select jsonb_agg(x || jsonb_build_object('stories', x->'floors')) from jsonb_array_elements(p->'buildings') x)))->'buildings') x) emulated_after
  from f;

-- B2. how many stored plans carry a wrong story count (building_code.stories differs from the stories the bar draws),
--     by table and generator. Only bars that have a building_code; "drawn" reads residential_levels, stories, floors,
--     metrics.stories, metrics.floors in that order; a wrap's legs are one building at its tallest leg by design, so
--     multi-bar structures are compared at the structure's tallest bar.
--     got 2026-12-11 (every mismatch is a floors-only bar, generator mf_max_gsf_v1; no other generator is affected
--     once wraps are compared at their tallest leg):
--       training.mf_bldg_scale_run   stored codes: mf_max_gsf_v1 42 of 42 plans wrong, 14 parcels, 152 structures,
--                                    25 plans draw 4+ stories with no elevator; mf_frontage_v2 91, seed_v2 61,
--                                    wrap_v1 18 plans: 0 wrong. Recomputed with today's function (B3): 55 of 55
--                                    mf_max_gsf_v1 plans, 199 structures all read as 1 story
--                                    (drawn: 2 st 104, 3 st 30, 4 st 9, 5 st 32, 6 st 24)
--       training.mf_parking_fresh_out mf_max_gsf_v1  4 of 4 plans (6 stories drawn, 1 read)
--       training.mf_ai_design_cache  4 plans with building_code (frontage drafts, carry stories): 0 wrong
--     The app's own answers are not stored with buildings: public.siteplanner_candidate keeps metrics only. Engine
--     plans there (generator mf_max_gsf_v1, the kind this defect hits whenever it is the plan the app shows):
--       404 multifamily candidates, 391 at 2+ floors (no exit stairs drawn), 284 at 4+ floors (no elevator);
--       since the building code went on (2026-12-09): 23, 23 and 22. Last one 2026-12-11 22:59 UTC.
with p as (select row_number() over () id, ogc_fid, plan from training.mf_bldg_scale_run where plan ? 'building_code'),
b as (select p.id, p.ogc_fid, p.plan->>'generator_version' gen, coalesce(x->>'structure_group', 'b' || o) sk,
        (x #>> '{building_code,stories}')::int bc,
        coalesce(nullif(x->>'residential_levels','')::numeric, nullif(x->>'stories','')::numeric, nullif(x->>'floors','')::numeric,
                 nullif(p.plan #>> '{metrics,stories}','')::numeric, nullif(p.plan #>> '{metrics,floors}','')::numeric)::int drawn
        from p, jsonb_array_elements(p.plan->'buildings') with ordinality t(x, o) where (x #>> '{building_code,stories}') is not null),
st as (select id, ogc_fid, gen, sk, max(bc) bc, max(drawn) drawn from b group by 1, 2, 3, 4)
select gen, count(distinct id) plans, count(distinct id) filter (where bc <> drawn) plans_wrong,
       count(distinct ogc_fid) filter (where bc <> drawn) parcels_wrong, count(*) filter (where bc <> drawn) structures_wrong,
       count(distinct id) filter (where bc = 1 and drawn >= 4) plans_no_elevator
  from st group by 1 order by 1;

select generator_version, count(*) n, count(*) filter (where (metrics->>'floors')::numeric >= 2) floors_2p,
       count(*) filter (where (metrics->>'floors')::numeric >= 4) floors_4p,
       count(*) filter (where created_at >= '2026-12-09' and (metrics->>'floors')::numeric >= 2) since_1209_2p,
       count(*) filter (where created_at >= '2026-12-09' and (metrics->>'floors')::numeric >= 4) since_1209_4p
  from public.siteplanner_candidate where typology = 'multifamily' group by 1 order by 2 desc;

-- B3. the fix emulated over every stored mf_max_gsf_v1 plan (55 plans, 14 parcels, training.mf_bldg_scale_run).
--     got: structures 199; read as 1 story 199 -> 0; exit stairs 0 -> 398; elevator buildings 0 -> 65, cars 0 -> 69;
--          plans with building_code.ok 35 -> 35; issues before {bar_shorter_than_its_proportion 22, small_walkup_building 2},
--          after {bar_shorter_than_its_proportion 22, small_elevator_building 16, stairs_and_elevator_do_not_fit 4};
--          everything outside buildings and building_code identical; homes per bar identical.
with p as (select ogc_fid, plan from training.mf_bldg_scale_run where plan->>'generator_version' = 'mf_max_gsf_v1' and plan ? 'building_code'),
e as (select ogc_fid, public.fn_mf_building_code(plan) b,
        public.fn_mf_building_code(plan || jsonb_build_object('buildings', (select jsonb_agg(case when x ? 'floors' and not (x ? 'stories') and not (x ? 'residential_levels')
          then x || jsonb_build_object('stories', x->'floors') else x end order by o) from jsonb_array_elements(plan->'buildings') with ordinality t(x, o)))) a
        from p)
select count(*) plans, count(distinct ogc_fid) parcels,
 sum(jsonb_array_length(b #> '{building_code,buildings}')) structures,
 sum((select count(*) from jsonb_array_elements(b #> '{building_code,buildings}') s where (s->>'stories')::int = 1)) before_1_story,
 sum((select count(*) from jsonb_array_elements(a #> '{building_code,buildings}') s where (s->>'stories')::int = 1)) after_1_story,
 sum((select coalesce(sum((s->>'exit_stairs')::int), 0) from jsonb_array_elements(b #> '{building_code,buildings}') s)) before_stairs,
 sum((select coalesce(sum((s->>'exit_stairs')::int), 0) from jsonb_array_elements(a #> '{building_code,buildings}') s)) after_stairs,
 sum((b #>> '{building_code,elevator_cars}')::int) before_cars, sum((a #>> '{building_code,elevator_cars}')::int) after_cars,
 count(*) filter (where (b #>> '{building_code,ok}')::boolean) before_ok, count(*) filter (where (a #>> '{building_code,ok}')::boolean) after_ok,
 bool_and((a - 'buildings' - 'building_code') = (b - 'buildings' - 'building_code')) rest_same
from e;

-- ---------------------------------------------------------------------------------------------------------------------
-- C. after proposal.sql is applied, switch still off (owner channel)
-- ---------------------------------------------------------------------------------------------------------------------

-- C1. A1 again. expect: bc_md5 f6476c34cb2d226c85aaa629b615a0ef (compiled from the live source on a local copy, reviewer
--     2026-12-12), a0 1 and a1 1 (each kept inside its replacement), a2 0, use_fl > 0,
--     key > 0, guc > 0, cfg_has true (false value), app_md5 and cfg_fn_md5 unchanged, drift 0.

-- C2. B1 with the switch forced off, then on, inside one statement.
--     expect off: building_code md5 8da9e2538985dcdfa3f691408ce99b3e (unchanged); on: the B1 emulated values
--     (6 stories, 2 stairs, elevator, 1 car, 11 homes a floor, each building).
with f as (select '<fixture F from B1>'::jsonb p)
select (select md5((public.fn_mf_building_code(p)->'building_code')::text) from (select set_config('mf.bc_floors', 'off', true)) z) off_md5,
       (select public.fn_mf_building_code(p) #> '{building_code,buildings}' from (select set_config('mf.bc_floors', 'on', true)) z) on_buildings
  from f;

-- C3. B3 with the switch on in the same statement, replacing the emulated plan by the plain plan:
--     expect exactly the B3 "after" values.

-- ---------------------------------------------------------------------------------------------------------------------
-- D. PostgREST as anon, switch still off (the browser's path: authenticator, safeupdate, anon grants). Light:
--    fn_mf_building_code only. The guc cannot be set over PostgREST, so the switch-on case through the API is section E.
--    The calls are commented out so the placeholders are never sent; fill them at run time.
-- ---------------------------------------------------------------------------------------------------------------------
-- D1. expect status 200 and building_code md5 8da9e2538985dcdfa3f691408ce99b3e (stories 1, as today).
-- select extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '100000');
-- with r as (select (extensions.http(('POST', '<project url>/rest/v1/rpc/fn_mf_building_code',
--           array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--           'application/json', jsonb_build_object('p_plan', '<fixture F from B1>'::jsonb)::text)::extensions.http_request)).* )
-- select status, md5(((content::jsonb)->'building_code')::text) bc_md5, (content::jsonb) #> '{building_code,buildings}' buildings from r;

-- ---------------------------------------------------------------------------------------------------------------------
-- E. after the flip (mf_building_code_floors_on_2026_12_11), PostgREST as anon
-- ---------------------------------------------------------------------------------------------------------------------
-- E1. D1 again. expect status 200; each building stories 6, exit_stairs 2, elevator true, elevator_cars 1,
--     homes_per_floor 11; building_code.elevator_cars 2, ok true.

-- E2 [heavy]. The full browser path for 487850, through the gate (fn_engine_call). One call, alone.
--     expect status 200; 127 homes (unchanged, metrics.units); each building floors 6, building_code.stories 6,
--     exit_stairs 2, elevator true, elevator_cars 1 on each building's first bar; top-level building_code.elevator_cars 2.
--     If the engine draws a different plan that day, the check is: building_code.stories = floors on every bar.
-- with r as (select (extensions.http(('POST', '<project url>/rest/v1/rpc/fn_engine_call',
--           array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--           'application/json', '{"p_fn":"fn_generate_mf_site_plan_v2_app","p_args":{"p_ogc_fid":487850,"p_typology":"multifamily","p_seed":1,"p_pins":null,"p_parent":null,"p_persist":false,"p_context_id":null}}')::extensions.http_request)).* ),
-- j as (select status, content::jsonb c from r)
-- select status, c->>'generator_version' gen, c #> '{metrics,units}' homes, c #> '{building_code,elevator_cars}' cars,
--        (select jsonb_agg(jsonb_build_object('floors', x->'floors', 'stories', x #> '{building_code,stories}', 'stairs', x->'exit_stairs',
--           'elevator', x->'elevator', 'cars', x->'elevator_cars', 'hpf', x->'homes_per_floor')) from jsonb_array_elements(c->'buildings') x) bars,
--        (select count(*) from jsonb_array_elements(c->'buildings') x
--          where coalesce(nullif(x->>'residential_levels','')::int, nullif(x->>'stories','')::int, nullif(x->>'floors','')::int) is distinct from (x #>> '{building_code,stories}')::int) wrong_bars
--   from j;
--     (If the gate answers "Queued", wait and call again; do not run in parallel with anything else.)

-- E3 [heavy]. The cold path: a parcel with nothing cached. 1000 21st Ave N (659626, MUG, 2.1 ac): no row in
--     training.mf_ai_design_cache, mf_bldg_scale_run or mf_parking_fresh_out on 2026-12-11. E2 with p_ogc_fid 659626.
--     expect status 200 and wrong_bars 0 whatever generator wins (frontage and podium plans carry stories already).

-- E4. The live site: open 1011 21st Ave N, Building stack, Building A, floor R2: two exit stairs at the corridor ends
--     and one elevator; the note no longer says the stairs and elevator are concept reservations. Say what was seen.
