-- tests.sql : MAX-1, parcel 553450 and the CI solver-floors gate. READ-ONLY calls.
-- Run before and after applying proposal.sql. "Got" values were measured on live 2026-12-10 (about 15:40 to 16:30 UTC)
-- through the owner channel (not through PostgREST as anon; this session reads no keys).
-- Heavy = a plan solve. Run heavy calls one at a time. Nothing here saves (p_persist = false everywhere).
-- Context ids: use the parcel's current stored context. fn_compile_planner_context WRITES a snapshot row; these tests do not call it.
--   553450 -> 375ab1a6-4e8e-453b-ba89-2b02ceaafa88     488278 -> 6e74922b-aca7-4a2b-9de9-a9d6bdc10b74
--   If a context has been replaced:  select id from planner.context_snapshot
--     where parcel_ogc_fid = 553450 and typology = 'multifamily' and is_current order by created_at desc limit 1;

-- ============================================================================================================
-- A. BEFORE AND AFTER: must not change (proposal.sql replaces no engine function)
-- ============================================================================================================

-- A1. Nothing changed outside a recorded release.            Got: 0 rows.
select * from training.fn_engine_drift();

-- A2. Engine source hashes.  Got: search 8f85ff7d379d8fdf6329e010ce7c4fef, core b9758ba06e71e3099cb80f388e4ba92b,
--     fn_mf_engine_md5 702d2ce2e2fd4391d19ec0dd5e22f9a1.  All three must be identical after applying.
select md5(pg_get_functiondef('public.fn_generate_mf_site_plan_v2_search(integer,text,integer,jsonb,uuid,boolean,uuid)'::regprocedure)) search_md5,
       md5(pg_get_functiondef('public.fn_mf_solve_core(integer,text,integer,jsonb,uuid,boolean,uuid,text)'::regprocedure)) core_md5,
       public.fn_mf_engine_md5() engine_md5;

-- A3. What the gate divides by today (light).
--     Got 553450: max_gsf 134850, at_stories 5, units_at_max 87, at_unit_gsf 1550, stalls_required_at_max 151,
--                 binding impervious_coverage; most-homes corner 110 homes x 950 = 104500 sq ft, 155 stalls; by-right 110.
--     Got 488278: max_gsf 54250, 35 homes both corners, by-right 35.
select fid, mb->>'max_gsf' max_gsf, mb->>'at_stories' stories, mb->>'units_at_max' units, mb->>'at_unit_gsf' unit_gsf,
       mb->>'stalls_required_at_max' stalls, mb->>'binding_constraint' binding,
       mb#>'{program_frontier,units_max_option}' homes_corner, mb#>>'{entitlement_capacity,max_units}' by_right
from (select fid, public.fn_max_buildout(fid, 'multifamily') mb from unnest(array[553450, 488278]) fid) t;

-- A4. HEAVY (about 3 s). What the gate calls on 553450, with the gate's arguments.
--     Got: 3 buildings, 5 floors each, footprints 7469 / 7470 / 5943 sq ft (20882); gfa 102911; units_est 86; avg 1197 sq ft;
--          target_max_gsf 104500; gsf_capture_pct 98.5; stalls_required 129; yield_clamp_reason parking_land;
--          chosen free_pack; receipts target_gsf 134850; flags include objective_units_first_frontier_units_corner_v1
--          and plan_pattern_court_lean_free_pack_fallback_v1.   Gate arithmetic: 102911 / 134850 = 76.3%.
--     Re-run in review 2026-12-10: the same values; also metrics.stalls 20 and optimization_status feasible.
select j->>'error' err, jsonb_array_length(j->'buildings') buildings,
       (select jsonb_agg(jsonb_build_object('floors', b->'floors', 'footprint_sqft', b->'footprint_sqft')) from jsonb_array_elements(j->'buildings') b) bl,
       j#>'{metrics,gfa_sqft}' gfa, j#>'{metrics,units_est}' units_est, j#>'{metrics,avg_unit_gsf}' avg_unit,
       j#>'{metrics,target_max_gsf}' engine_target, j#>'{metrics,gsf_capture_pct}' engine_capture,
       j#>'{metrics,stalls_required}' stalls_required, j#>'{metrics,yield_clamp_reason}' clamp,
       j#>'{metrics,regime_comparison}' receipts,
       round(100 * (j#>>'{metrics,gfa_sqft}')::numeric / (public.fn_max_buildout(553450, 'multifamily')->>'max_gsf')::numeric, 1) gate_capture_pct
from (select public.fn_generate_mf_site_plan_v2_search(553450, 'multifamily', 1, null, null, false,
             '375ab1a6-4e8e-453b-ba89-2b02ceaafa88'::uuid) j) r;

-- A5. HEAVY (about 17 s). What the app draws on 553450 (the plan people see).
--     Got: 110 homes (37 + 37 + 36) in 3 buildings of 5 floors; gfa 102911; 158 stalls; regime surface:free_pack;
--          units_first: replaced a 68-home steered plan; other schemes tried: perpendicular, l_scheme, street_bar exact
--          all planner_parking_infeasible.   By-right maximum is 110.
select j->>'error' err, j->>'regime' regime, j#>'{metrics,units}' homes, j#>'{metrics,gfa_sqft}' gfa, j#>'{metrics,stalls}' stalls,
       (select jsonb_agg(jsonb_build_object('floors', b->'floors', 'footprint_sqft', b->'footprint_sqft', 'homes', b->'units')) from jsonb_array_elements(j->'buildings') b) bl,
       j->'units_first' units_first
from (select public.fn_generate_mf_site_plan_v2_app(553450, 'multifamily', 1, null, null, false,
             '375ab1a6-4e8e-453b-ba89-2b02ceaafa88'::uuid) j) r;

-- A6. HEAVY (about 1 s). The passing parcel, same call as the gate.
--     Got: 2 buildings, 4 floors, footprints 11508 / 2048 sq ft; gfa 52726; units_est 35; target_max_gsf 54250; capture 97.2;
--          chosen free_pack; exact (street_bar) 52706; full ladder ran (pattern bar_on_frontage_rear_field, not a court pattern).
--          CI logs to 2026-12-08 printed 52746; today 52726. Both round to 97.2%.
select j->>'error' err, jsonb_array_length(j->'buildings') buildings, j#>'{metrics,gfa_sqft}' gfa, j#>'{metrics,units_est}' units_est,
       j#>'{metrics,target_max_gsf}' engine_target, j#>'{metrics,gsf_capture_pct}' engine_capture, j#>'{metrics,regime_comparison}' receipts
from (select public.fn_generate_mf_site_plan_v2_search(488278, 'multifamily', 1, null, null, false,
             '6e74922b-aca7-4a2b-9de9-a9d6bdc10b74'::uuid) j) r;

-- ============================================================================================================
-- B. DIAGNOSIS: the numbers behind proposal.md (run once; not needed again after applying)
-- ============================================================================================================

-- B1. HEAVY (about 3 s). The same search with the old floor-area objective for this transaction only.
--     Two statements in one call; the tool returns the second.
--     Got: 4 buildings of 5 floors (6448 / 6449 / 6449 / 2354 sq ft); gfa 106776 (79.2%); units_est 70; avg 1525 sq ft;
--          stalls_required 122; status feasible_optimization_incomplete; clamp parking_land.
--          This is the figure CI printed from 2026-09-16 to 2026-12-08 17:58 UTC.
select set_config('mf.objective', 'gsf', true);
select public.fn_mf_objective() obj, jsonb_array_length(j->'buildings') buildings, j#>'{metrics,gfa_sqft}' gfa,
       j#>'{metrics,units_est}' units_est, j#>'{metrics,avg_unit_gsf}' avg_unit, j#>'{metrics,stalls_required}' stalls_required,
       j#>'{metrics,optimization_status}' status, j#>'{metrics,regime_comparison}' receipts
from (select public.fn_generate_mf_site_plan_v2_search(553450, 'multifamily', 1, null, null, false,
             '375ab1a6-4e8e-453b-ba89-2b02ceaafa88'::uuid) j) r;

-- B2. HEAVY (under 1 s). The scheme the lean path skips, floor-area objective: the only one that clears 96%.
--     Got: 5 buildings of 5 floors (footprint 33246 sq ft); gfa 131161 (97.3%); 87 homes; 157 stalls of which
--          tuck_under_stalls 87 (under the buildings, no drawn aisle); surface parking 12894 sq ft.
select set_config('mf.objective', 'gsf', true);
select jsonb_array_length(j->'buildings') buildings, j#>'{metrics,footprint_sqft}' footprint, j#>'{metrics,gfa_sqft}' gfa,
       j#>'{metrics,gsf_capture_pct}' capture, j#>'{metrics,units_est}' units_est, j#>'{metrics,stalls}' stalls,
       j#>'{metrics,tuck_under_stalls}' under_building_stalls, j#>'{metrics,parking_sqft}' surface_parking_sqft
from (select public.fn_mf_solve_core(553450, 'multifamily', 1, null, null, false,
             '375ab1a6-4e8e-453b-ba89-2b02ceaafa88'::uuid, 'tuck_under:free_pack') j) r;

-- B3. HEAVY (under 1 s). The same scheme under today's units objective: no gain in floor area.
--     Got: 4 buildings of 5 floors (footprint 25672 sq ft); gfa 101189 (below the 102911 already drawn); units_est 110;
--          178 stalls of which 67 under the buildings; target 104500.
select jsonb_array_length(j->'buildings') buildings, j#>'{metrics,footprint_sqft}' footprint, j#>'{metrics,gfa_sqft}' gfa,
       j#>'{metrics,units_est}' units_est, j#>'{metrics,stalls}' stalls, j#>'{metrics,tuck_under_stalls}' under_building_stalls,
       j#>'{metrics,target_max_gsf}' engine_target
from (select public.fn_mf_solve_core(553450, 'multifamily', 1, null, null, false,
             '375ab1a6-4e8e-453b-ba89-2b02ceaafa88'::uuid, 'tuck_under:free_pack') j) r;

-- B4. When "max 134850" appeared (stored contexts; free).
--     Got: 137688 (07-17), 136400 (07-20), 125987 then 125550 at 4 stories (07-21 to 09-03), 134850 at 5 stories from 2026-09-03.
select created_at::date d, count(*) n, min((solver_brief#>>'{max_buildout,max_gsf}')::numeric) lo, max((solver_brief#>>'{max_buildout,max_gsf}')::numeric) hi,
       max(solver_brief#>>'{max_buildout,at_stories}') stories
from planner.context_snapshot where parcel_ogc_fid = 553450 and typology = 'multifamily' group by 1 order by 1;

-- B5. The releases (free).
--     Got: 20260913160757 search_court_pattern_lean_path_20260913; 20260913160837 search_court_lean_require_capture_floor_20260913;
--          mf_units_objective_flag_20261208 at 18:26:18 UTC and mf_units_objective_live_20261208 at 18:33:02 UTC.
--     training.engine_function_hash does not hash fn_generate_mf_site_plan_v2_search or fn_mf_solve_core, so the
--     September change shows only in supabase_migrations.schema_migrations.
select version, name from supabase_migrations.schema_migrations
where version between '20260913150000' and '20260913180000' and array_to_string(statements, ' ') like '%fn_generate_mf_site_plan_v2_search%' order by 1;
select release, min(recorded_at) at from training.engine_function_hash where release like 'mf_units_objective%' group by 1 order by 2;
select key, value, source from training.ai_config where key = 'mf_objective';

-- B6. The objective trial on the app path (stored; free).
--     Got, tag mo1_1208, 52 parcels drawn both ways: homes 4384 (floor-area objective) -> 4759 (units objective);
--          30 parcels more homes, 0 fewer; floor area 4,877,307 -> 5,208,436 sq ft, 10 parcels more, 0 less.
--          553450: 64 homes / 63617 sq ft -> 93 homes / 102911 sq ft; with the parking field (later tags) 110 homes.
with a as (select ogc_fid, max(homes) filter (where objective = 'gsf') hg, max(homes) filter (where objective = 'units') hu,
                  max(gsf::numeric) filter (where objective = 'gsf') gg, max(gsf::numeric) filter (where objective = 'units') gu
           from training.mf_objective_run where tag = 'mo1_1208' and err is null group by 1)
select count(*) parcels, sum(hg) homes_floor_area_objective, sum(hu) homes_units_objective, count(*) filter (where hu > hg) more_homes,
       count(*) filter (where hu < hg) fewer_homes, round(sum(gg)) area_floor_area_objective, round(sum(gu)) area_units_objective,
       count(*) filter (where gu < gg) less_area
from a where hg is not null and hu is not null;

-- B7. How many parcels have two different corners (stored contexts; free).
--     Got: 10723 parcels with a stored multifamily frontier; 620 where the most-homes corner holds more homes; on those the
--          most-homes corner's floor area averages 80.8% of the floor-area corner (lowest 58.3%); 556 are under 96%, 398 under 83%.
with c as (select distinct on (parcel_ogc_fid) parcel_ogc_fid fid, solver_brief->'max_buildout' mb from planner.context_snapshot
           where typology = 'multifamily' and solver_brief#>>'{max_buildout,max_gsf}' is not null order by parcel_ogc_fid, created_at desc),
     d as (select fid, (mb->>'max_gsf')::numeric g, (mb#>>'{program_frontier,gsf_max_option,units}')::int gu, (mb#>>'{program_frontier,units_max_option,units}')::int uu,
                  coalesce((mb#>>'{program_frontier,units_max_option,max_gsf}')::numeric, (mb#>>'{program_frontier,units_max_option,gsf}')::numeric) ug from c)
select count(*) parcels, count(*) filter (where uu > gu) corners_differ, round(avg(ug / nullif(g, 0)) filter (where uu > gu), 3) avg_ratio,
       round(min(ug / nullif(g, 0)) filter (where uu > gu), 3) min_ratio, count(*) filter (where uu > gu and ug / nullif(g, 0) < 0.96) under_96,
       count(*) filter (where uu > gu and ug / nullif(g, 0) < 0.83) under_83 from d;

-- B8. Parking ratio by average home size, used for the arithmetic in proposal.md section 4 (light).
--     Got: 750 1.28125, 950 1.40625, 1000 1.4375, 1043 1.464375, 1100 1.50, 1177 1.5385, 1200 1.55, 1400 1.65, 1550 1.725.
select s, public.fn_parking_ratio_for_unit_gsf('multifamily', s::numeric) from unnest(array[750, 950, 1000, 1043, 1100, 1177, 1200, 1400, 1550]) s;

-- ============================================================================================================
-- C. THE PROPOSED FUNCTION
-- ============================================================================================================

-- C0. BEFORE applying: the anchors, counted the way the DO block counts them, and that nothing of this name exists.
--     Got: all eight anchors 1; fn_mf_capture_basis 0 functions; ai_config row mf_capture_basis 0.
with s as (select pg_get_functiondef('public.fn_mf_solve_core(integer,text,integer,jsonb,uuid,boolean,uuid,text)'::regprocedure) core,
                  pg_get_functiondef('public.fn_max_buildout_base(integer,text)'::regprocedure) base,
                  pg_get_functiondef('public.fn_max_buildout(integer,text)'::regprocedure) mb,
                  pg_get_functiondef('public.fn_mf_objective()'::regprocedure) obj),
a(src, anchor) as (values
 ('core', $a$IF public.fn_mf_objective() = 'units'$a$),
 ('core', $a$AND (mb#>>'{program_frontier,units_max_option,units}')::integer > target_units THEN$a$),
 ('core', $a$target_gsf := coalesce(nullif(mb#>>'{program_frontier,units_max_option,max_gsf}','')::numeric, nullif(mb#>>'{program_frontier,units_max_option,gsf}','')::numeric, target_gsf);$a$),
 ('core', $a$nullif(mb->>'units_at_max','')::integer,$a$),
 ('base', $a$'units_max_option',best_units_pt,$a$),
 ('base', $a$'gsf_max_option',best,$a$),
 ('mb',   $a$m := public.fn_max_buildout_base(p_ogc_fid, p_typology);$a$),
 ('obj',  $a$(select value->>'objective' from training.ai_config where key = 'mf_objective')$a$))
select a.src, a.anchor, (length(t.txt) - length(replace(t.txt, a.anchor, ''))) / length(a.anchor) n
from a join lateral (select case a.src when 'core' then s.core when 'base' then s.base when 'mb' then s.mb else s.obj end txt from s) t on true
union all select 'exists', 'fn_mf_capture_basis', (select count(*) from pg_proc where proname = 'fn_mf_capture_basis')
union all select 'cfg', 'mf_capture_basis', (select count(*) from training.ai_config where key = 'mf_capture_basis');

-- C1. BEFORE applying: the function body as a plain SELECT, parameter off and on (light; four fn_max_buildout reads each way).
--     Got (target_gsf / target_units / basis):
--       553450  off 134850 / 87  most_floor_area     on 104500 / 110 most_homes       by-right 110
--       488278  off  54250 / 35  most_floor_area     on  54250 / 35  most_floor_area  by-right 35
--       667574  off 158100 / 102 most_floor_area     on 122550 / 129 most_homes       by-right 129
--       480089  off  10850 / 7   most_floor_area     on  10850 / 7   most_floor_area  by-right 7
with args as (select fid, on_ from unnest(array[553450, 488278, 667574, 480089]) fid cross join (values (false), (true)) v(on_)),
m as (select a.fid, a.on_, public.fn_max_buildout(a.fid, 'multifamily') mb, public.fn_mf_objective() obj from args a),
x as (select fid, on_, obj, mb, nullif(mb->>'max_gsf','')::numeric g,
        coalesce(nullif(mb->>'units_at_max','')::integer, nullif(mb#>>'{program_frontier,gsf_max_option,units}','')::integer) gu,
        nullif(mb#>>'{program_frontier,units_max_option,units}','')::integer uu,
        coalesce(nullif(mb#>>'{program_frontier,units_max_option,max_gsf}','')::numeric, nullif(mb#>>'{program_frontier,units_max_option,gsf}','')::numeric) ug from m),
y as (select *, (on_ and obj = 'units' and uu is not null and uu > gu and coalesce(ug, 0) > 0) use_units from x)
select fid, on_, case when use_units then 'most_homes' else 'most_floor_area' end basis,
       case when use_units then ug else g end target_gsf, case when use_units then uu else gu end target_units,
       mb#>'{entitlement_capacity,max_units}' by_right_units
from y order by fid, on_;

-- C2. AFTER applying, parameter OFF (light). Expect target_gsf = max_gsf on every row (same as C1 "off"); not yet run, the function does not exist.
select fid, b->>'basis' basis, b->>'target_gsf' target_gsf, public.fn_max_buildout(fid, 'multifamily')->>'max_gsf' max_gsf, b->>'objective_aware' aware
from (select fid, public.fn_mf_capture_basis(fid, 'multifamily') b from unnest(array[553450, 488278, 667574, 480089]) fid) t;

-- C3. AFTER applying, repeat A1, A2, A4, A5, A6. Expect every value unchanged (A2 hashes identical).

-- C4. AFTER the parameter is turned on (light). Expect the C1 "on" column.
--     Gate arithmetic then: 553450  102911 / 104500 = 98.5% (floor 96, unchanged);  488278  52726 / 54250 = 97.2% (floor 83, unchanged).
select fid, b->>'basis' basis, b->>'target_gsf' target_gsf, b->>'target_units' target_units, b->>'by_right_units' by_right
from (select fid, public.fn_mf_capture_basis(fid, 'multifamily') b from unnest(array[553450, 488278, 667574, 480089]) fid) t;

-- C5a. AFTER applying: the same call with the role set to anon for this transaction (light; two statements in one call,
--      the tool returns the second). This checks the grant and that the parameter can be read by the gate's role. It does
--      not check PostgREST's routing; C5b does.
--      Expect: cu anon; can_run true; target_gsf as C2 (parameter off) or C4 (on); no error key.
--      Before applying, measured in review with fn_max_buildout in place of the new function: cu anon, objective units,
--      553450 134850 / 87 / 110 / 104500; 488278 54250 / 35 / 35 / 54250; 667574 158100 / 102 / 129 / 122550; 480089 10850 / 7 / 7 / 10850
--      (max_gsf / homes at the floor-area corner / homes at the most-homes corner / its floor area): the same as the owner channel.
select set_config('role', 'anon', true);
select current_user cu, has_function_privilege('anon', 'public.fn_mf_capture_basis(integer,text)', 'execute') can_run,
       fid, b->>'error' err, b->>'basis' basis, b->>'target_gsf' target_gsf, b->>'target_units' target_units, b->>'objective_aware' aware
from (select fid, public.fn_mf_capture_basis(fid, 'multifamily') b from unnest(array[553450, 488278, 667574, 480089]) fid) t;

-- C5b. AFTER applying, through PostgREST as anon (the gate's route), per the engine-work rules, section 7. Not run here.
--     POST <project url>/rest/v1/rpc/fn_mf_capture_basis  {"p_ogc_fid": 553450, "p_typology": "multifamily"}
--     Expect the same object as C5a for 553450. A 404 means PostgREST has not reloaded its schema.

-- C6. AFTER the parameter is turned on: the copied rule agrees with the engine (light; uses the A4 and A6 results).
--     The function's target_gsf must equal the plan's own metrics.target_max_gsf: 553450 104500 (A4), 488278 54250 (A6).
--     If they differ, the target rule in fn_mf_solve_core has moved and the function is out of date; turn the parameter off.
--     Keep this check in the gate script as well (compare the two numbers on every run).

-- C7. AFTER applying: a parcel with no frontier returns an error object, not a number (light).
--     Before: fn_max_buildout(-1) returns {"error": "planner_lot_area_required", "parcel_ogc_fid": -1}.
--     Expect: err planner_lot_area_required, target_gsf null.
select b->>'error' err, b->>'target_gsf' target_gsf from (select public.fn_mf_capture_basis(-1, 'multifamily') b) t;

-- C8. AFTER applying: only one function and one row were added (free).
--     Expect: 1 function, security definer true, volatility s; 1 row with value {"objective_aware": false}; mf_objective still {"objective": "units"}.
select (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'fn_mf_capture_basis') fns,
       (select prosecdef::text || ' ' || provolatile::text from pg_proc where proname = 'fn_mf_capture_basis') definer_volatility,
       (select value from training.ai_config where key = 'mf_capture_basis') basis_param,
       (select value from training.ai_config where key = 'mf_objective') objective_param;
