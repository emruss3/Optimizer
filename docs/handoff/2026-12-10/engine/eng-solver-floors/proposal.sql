-- PROPOSAL ONLY. NOT APPLIED. The main session applies engine changes itself, one at a time.
-- Item MAX-1 (site audit 2026-12-10): CI solver-floors, parcel 553450, capture 76.3% against a 96% floor.
--
-- WHAT THIS CHANGES
--   Adds one read-only function, public.fn_mf_capture_basis(p_ogc_fid, p_typology), and one parameter row,
--   training.ai_config 'mf_capture_basis' = {"objective_aware": false}  (OFF).
--   The function answers one question for the CI gate: "what floor area is the engine trying to build on this
--   parcel?" It reads fn_max_buildout and fn_mf_objective and applies the same rule fn_mf_solve_core applies to
--   pick its target (units objective and the most-homes corner holds more homes than the floor-area corner ->
--   the most-homes corner; otherwise the floor-area corner).
--     OFF (as shipped): target_gsf = fn_max_buildout.max_gsf, the number the gate divides by today. Nothing changes.
--     ON              : target_gsf = the corner the engine is building. 553450: 104,500 sq ft (110 homes x 950 sq ft)
--                       instead of 134,850 sq ft (87 homes x 1,550 sq ft).
--
-- WHAT THIS DOES NOT CHANGE
--   No existing function is replaced. fn_mf_solve_core, fn_generate_mf_site_plan_v2_search, fn_max_buildout and
--   fn_max_buildout_base are read for anchors only. Every plan the engine draws is byte-for-byte what it draws now.
--   Reason for not patching them: fn_mf_engine_md5() hashes fn_mf_solve_core and fn_generate_mf_site_plan_v2_search,
--   and training.mf_ai_design_cache is keyed on that hash, so any edit to either one drops the stored default picks;
--   fn_max_buildout's output is stored inside every compiled planner context.
--   The DO block therefore has no replace step. The anchors are there so the block fails loudly if the engine's
--   target rule has moved since this was written (the new function would then be mirroring a rule that is gone).
--
-- WHY (measured 2026-12-10, read-only; queries in tests.sql)
--   The engine did not lose floor area it should get back. Two deliberate releases changed what it builds:
--     2026-09-13 16:07 UTC  migration search_court_pattern_lean_path_20260913 (+ ..._require_capture_floor, 16:08):
--                           court-pattern parcels stop at the free-pack scheme when it reaches 55% of target and no
--                           longer run the rest of the ladder, so the tuck-under scheme is never tried.
--                           553450: 96.5% (130,190 sq ft, measured 09-04 per floors.json) -> 79.2% (106,776 sq ft, 4 buildings).
--     2026-12-08 18:33 UTC  release mf_units_objective_live_20261208 (owner: "Turn it on"): the engine builds the
--                           most-homes corner. 553450: 79.2% -> 76.3% (102,911 sq ft, 3 buildings).
--   Today on 553450: the app's plan holds 110 homes, the by-right maximum (110), in 102,911 sq ft with 158 stalls.
--   The only scheme that reaches the 96% floor is tuck-under with the floor-area objective: 131,161 sq ft (97.3%),
--   87 homes, 157 stalls of which 87 are counted under the buildings with no drawn aisle (rejected for release on
--   12-09). That is 23 fewer homes than the plan drawn today.
--   With the function ON, the gate's 96% floor stays 96% and reads 102,911 / 104,500 = 98.5% on 553450;
--   488278 is unchanged (both corners are 35 homes, 54,250 sq ft; 52,726 / 54,250 = 97.2%).
--   The function body was run as a plain SELECT for 553450, 488278, 667574 and 480089 with the parameter off and on.
--
-- AFTER APPLYING (main session)
--   1. tests.sql section C, parameter OFF: target_gsf must equal fn_max_buildout.max_gsf on every parcel tried.
--   2. tests.sql C5a (the same call with the role set to anon, in SQL), then through PostgREST with the anon key
--      (the gate's route). The PostgREST call was not done here: this session reads no keys. The project has the
--      pgrst_ddl_watch event trigger, so the new function should be visible to PostgREST without a manual reload.
--   3. Point scripts/db-battery/run.mjs at it and add a homes floor (see proposal.md section 6). Repo change, not in this file.
--      Turning the parameter on moves the bar on 553450 from 129,456 sq ft (96% of 134,850) to 100,320 sq ft
--      (96% of 104,500). That is a gate decision for the owner or the main session; the homes floor goes in first.
--   4. Only then: update training.ai_config set value = '{"objective_aware": true}' where key = 'mf_capture_basis';
--   5. fn_engine_record_release does not hash this function (its list is fixed); record the release anyway and
--      keep the source in the migration file.

-- REVIEWED 2026-12-10 (read-only): anchors 1 each, no function or parameter of this name on live, body re-run as a
-- SELECT off and on with the values above, anon sees the same fn_max_buildout result. The only write is the one
-- insert below (on conflict do nothing); no existing function, row or table is replaced, updated or deleted.

do $do$
declare
  src_core text := pg_get_functiondef('public.fn_mf_solve_core(integer,text,integer,jsonb,uuid,boolean,uuid,text)'::regprocedure);
  src_base text := pg_get_functiondef('public.fn_max_buildout_base(integer,text)'::regprocedure);
  src_mb   text := pg_get_functiondef('public.fn_max_buildout(integer,text)'::regprocedure);
  src_obj  text := pg_get_functiondef('public.fn_mf_objective()'::regprocedure);
  a record; n int;
begin
  -- every anchor present exactly once (all eight counted 1 on live, 2026-12-10)
  for a in
    select * from (values
      ('fn_mf_solve_core',     src_core, $a$IF public.fn_mf_objective() = 'units'$a$),
      ('fn_mf_solve_core',     src_core, $a$AND (mb#>>'{program_frontier,units_max_option,units}')::integer > target_units THEN$a$),
      ('fn_mf_solve_core',     src_core, $a$target_gsf := coalesce(nullif(mb#>>'{program_frontier,units_max_option,max_gsf}','')::numeric, nullif(mb#>>'{program_frontier,units_max_option,gsf}','')::numeric, target_gsf);$a$),
      ('fn_mf_solve_core',     src_core, $a$nullif(mb->>'units_at_max','')::integer,$a$),
      ('fn_max_buildout_base', src_base, $a$'units_max_option',best_units_pt,$a$),
      ('fn_max_buildout_base', src_base, $a$'gsf_max_option',best,$a$),
      ('fn_max_buildout',      src_mb,   $a$m := public.fn_max_buildout_base(p_ogc_fid, p_typology);$a$),
      ('fn_mf_objective',      src_obj,  $a$(select value->>'objective' from training.ai_config where key = 'mf_objective')$a$)
    ) v(fn, src, anchor)
  loop
    n := (length(a.src) - length(replace(a.src, a.anchor, ''))) / length(a.anchor);
    if n <> 1 then
      raise exception 'mf_capture_basis: anchor found % times in % (expected 1): %', n, a.fn, a.anchor;
    end if;
  end loop;

  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
             where ns.nspname = 'public' and p.proname = 'fn_mf_capture_basis') then
    raise exception 'mf_capture_basis: public.fn_mf_capture_basis already exists; read it before replacing it';
  end if;

  -- the parameter, OFF. An existing row is left as it is.
  insert into training.ai_config (key, value, source)
  values ('mf_capture_basis', '{"objective_aware": false}'::jsonb,
    'MAX-1 (site audit 2026-12-10). The floor area the CI gate divides by (fn_mf_capture_basis). false: fn_max_buildout.max_gsf, '
    || 'the floor-area corner, as before. true: the corner fn_mf_solve_core builds under mf_objective (the most-homes corner '
    || 'when it holds more homes). Off until the gate reads it and it is checked through PostgREST. Measured 2026-12-10 with the '
    || 'body run as a SELECT: 553450 134,850 -> 104,500 sq ft (plan 102,911 = 76.3% -> 98.5%); 488278 54,250 both ways (97.2%); '
    || '667574 158,100 -> 122,550; 480089 10,850 both ways.')
  on conflict (key) do nothing;

  execute $fn$
    create function public.fn_mf_capture_basis(p_ogc_fid integer, p_typology text default 'multifamily')
    returns jsonb
    language sql
    stable security definer
    set search_path to 'public'
    as $body$
      -- The floor area the engine is trying to build on a parcel, for the CI gate (scripts/db-battery).
      -- Same rule as fn_mf_solve_core's target: under mf_objective = units, when the frontier's most-homes corner holds more
      -- homes than its floor-area corner, the target is the most-homes corner; otherwise the floor-area corner.
      -- training.ai_config mf_capture_basis.objective_aware = false returns the floor-area corner always (fn_max_buildout.max_gsf).
      -- Reads only. Security definer so the app's roles can read the two parameters, as fn_mf_objective does.
      with m as (
        select public.fn_max_buildout(p_ogc_fid, p_typology) as mb,
               public.fn_mf_objective() as obj,
               coalesce((select (value->>'objective_aware')::boolean from training.ai_config where key = 'mf_capture_basis'), false) as on_
      ), x as (
        select mb, obj, on_,
               nullif(mb->>'max_gsf','')::numeric as g,
               coalesce(nullif(mb->>'units_at_max','')::integer,
                        nullif(mb#>>'{program_frontier,gsf_max_option,units}','')::integer) as gu,
               nullif(mb#>>'{program_frontier,units_max_option,units}','')::integer as uu,
               coalesce(nullif(mb#>>'{program_frontier,units_max_option,max_gsf}','')::numeric,
                        nullif(mb#>>'{program_frontier,units_max_option,gsf}','')::numeric) as ug
        from m
      ), y as (
        select *, (on_ and obj = 'units' and uu is not null and uu > gu and coalesce(ug, 0) > 0) as use_units from x
      )
      select case
        when mb is null or mb ? 'error' or g is null
          then jsonb_build_object('error', coalesce(mb->>'error', 'planner_max_buildout_required'), 'parcel_ogc_fid', p_ogc_fid)
        else jsonb_build_object(
          'parcel_ogc_fid', p_ogc_fid, 'typology', p_typology,
          'basis', case when use_units then 'most_homes' else 'most_floor_area' end,
          'target_gsf', case when use_units then ug else g end,
          'target_units', case when use_units then uu else gu end,
          'floor_area_corner', jsonb_build_object('gsf', g, 'units', gu),
          'homes_corner', jsonb_build_object('gsf', ug, 'units', uu),
          'by_right_units', mb#>'{entitlement_capacity,max_units}',
          'objective', obj, 'objective_aware', on_,
          'rule', 'units objective and the most-homes corner holds more homes than the floor-area corner: the most-homes corner; otherwise the floor-area corner (the rule fn_mf_solve_core targets by)')
        end
      from y
    $body$
  $fn$;

  -- same callers as fn_max_buildout and fn_mf_objective (the gate calls as anon)
  execute 'revoke all on function public.fn_mf_capture_basis(integer, text) from public';
  execute 'grant execute on function public.fn_mf_capture_basis(integer, text) to anon, authenticated, service_role';
  execute $c$comment on function public.fn_mf_capture_basis(integer, text) is
    'CI gate basis (MAX-1, 2026-12-10): the floor area the engine targets on a parcel under mf_objective. Off (training.ai_config mf_capture_basis.objective_aware = false) it returns fn_max_buildout.max_gsf.'$c$;

  -- checked in the same call that creates it: with the parameter off the target is the old denominator
  if coalesce((select (value->>'objective_aware')::boolean from training.ai_config where key = 'mf_capture_basis'), false) = false
     and (public.fn_mf_capture_basis(553450, 'multifamily')->>'target_gsf')::numeric
         is distinct from (public.fn_max_buildout(553450, 'multifamily')->>'max_gsf')::numeric then
    raise exception 'mf_capture_basis: parameter off but target_gsf differs from fn_max_buildout.max_gsf on 553450';
  end if;
end
$do$;
