-- MAX-2: parking limits homes only where the code requires parking, and the unit program says what limits the count and
-- what it costs (owner 2026-12-10: "The goal is to max out units on the site." A preference never caps homes; required
-- parking may, a market parking target where the code requires none may not).
--
-- NOT APPLIED. Proposal only, written 2026-12-10 from read-only work on the live project. Apply as one migration.
--
-- WHAT CHANGES
--   1. training.ai_config row mf_parking_binds = {"only_where_required": false, "report": false}. Both OFF: with the row
--      as inserted the patched function returns exactly what it returns today; the only added work is one read of that
--      row by its key on each call.
--   2. New function public.fn_parking_required(ogc_fid, typology): does the parking code require parking on this parcel?
--      Reads the same table of code entries as fn_parking_code (training.ai_config parking_code) but does not depend on
--      its "live" switch, which is false today, so fn_parking_code returns null for every parcel.
--      required = false : an overlay whose code minimum is 0 for every home type (the Urban Zoning Overlay, 17.20.040.G),
--                         or a district listed in districts_none_required (DTC, 17.20.040.A)
--      required = true  : the jurisdiction's base table sets a minimum (Table 17.20.030)
--      required = null  : no code entry for the jurisdiction. Treated as today: parking limits homes.
--   3. public.fn_mf_unit_mix patched at four anchors:
--      - with only_where_required on (or session setting mf.parking_binds = 'required_only'), required = false and the
--        units objective (fn_mf_objective() = 'units', the live setting), the stall basis no longer enters the
--        least(building area, legal unit cap, parking) that sizes the homes. Under the units objective the count can
--        only stay or rise: every mix holds at least as many homes with one limit fewer, and the most homes wins.
--        Under any other objective the function keeps today's behaviour (review 2026-12-10: a highest-income pick with
--        the limit lifted could choose larger homes and end with fewer of them);
--      - with report on (or session setting mf.parking_binds_report = 'on'), or whenever parking was set aside, the
--        result carries "limits": what binds, the homes each limit alone would allow, the homes the binding limit costs,
--        and for parking whether the code requires it and what the count would have been.
--      Nothing else is edited. fn_mf_unit_program_feedback, fn_mf_floor_fit_program and fn_plan_financials reach the
--      change through fn_mf_apply_unit_mix and carry "limits" in metrics.unit_program. fn_mf_apply_parking_field is not
--      touched (another session is editing it).
--
-- WHAT WAS MEASURED (2026-12-10, read-only; queries and values in tests.sql and proposal.md)
--   1023 21st Ave N (fid 553602, MUG, Urban Zoning Overlay), the stored podium plan's inputs (306,033 gross sq ft, 598
--   non-unit sq ft, 280 generator homes, 353 stalls, 6 stories):
--     today                      310 homes, binding "parking", parking_stalls_basis 389
--     same call without stalls   349 homes, binding "building area" (the count the patched function returns when on)
--   The 389 is not the 353 stalls drawn. It is greatest(353, 280 generator homes x 1.3875 market stalls per home) = 388.5.
--   Multifamily cohort (58 parcels, stored run bp3_1209 in training.mf_bldg_scale_run; 52 have a plan with a unit program; 6 stored an error):
--     "today" reproduced the stored home count on 52 of 52.
--     14 parcels change, all in the Urban Zoning Overlay: 1,349 -> 2,029 homes (+680). 38 do not change.
--     2 parcels outside the overlay are parking-bound (659493, 659499) and stay as they are: the code requires parking there.
--   Townhome cohort (training.th_v3_cohort, 50 parcels): no change; the townhome engine does not call this function.
--   Patched function run on a local scratch database with the live source and the live inputs for 553602:
--     switch off, report off: 310, output identical to live. Switch on: 349, limits.parking.homes_if_parking_limited 310.
--
-- REVIEWED 2026-12-10 against the live source of fn_mf_unit_mix with md5(pg_get_functiondef(...)) =
--   720cd2adecddaa6b33e0a86068a0a22c: each of the four anchors occurs exactly once, mf_parking_binds does not occur, and
--   no function named fn_parking_required exists. If the md5 differs when this is applied, another change has landed in
--   between: the anchor check below still protects the apply, but read the new source first.
-- THE DO BLOCK CHECKS ITSELF (added in review): it calls the function on 553602 before and after the patch and raises,
--   undoing the whole migration, unless (a) with the parameter off the result is identical to before, (b) with the
--   switch on for that one call the function answers, the homes are not fewer, and parking is reported as set aside.
--   This matters because fn_mf_unit_program_feedback swallows any error from this function and returns the plan with
--   the generator's homes and the flag unit_program_feedback_error; a runtime fault here would not show as an error.
--
-- TO TURN ON after the cohort is re-run (tests.sql section D):
--   update training.ai_config set value = value || '{"only_where_required": true, "report": true}'::jsonb,
--     source = source || ' | live <date>: <what was measured>' where key = 'mf_parking_binds';
-- TO UNDO: set both values back to false. The function then behaves as before the patch.

-- 1. the parameter, OFF
insert into training.ai_config (key, value, source)
select 'mf_parking_binds',
       '{"only_where_required": false, "report": false}'::jsonb,
       'owner 2026-12-10 ("The goal is to max out units on the site"; a preference never caps homes; required parking may, a market parking target where the code requires none may not). only_where_required: fn_mf_unit_mix lets the stall basis limit homes only where fn_parking_required says the code requires parking or has no entry; where the code requires none (Urban Zoning Overlay 17.20.040.G, DTC 17.20.040.A) stalls do not cap homes. report: the unit program carries "limits" (what binds and the homes it costs). Session overrides mf.parking_binds = required_only | always and mf.parking_binds_report = on | off. Off until measured. Measured before applying (2026-12-10, stored run bp3_1209, 52 plans): 14 Urban Zoning Overlay parcels 1,349 -> 2,029 homes, none fewer; 553602 310 -> 349.'
where not exists (select 1 from training.ai_config where key = 'mf_parking_binds');

-- 2. does the parking code require parking on this parcel
create or replace function public.fn_parking_required(p_ogc_fid integer, p_typology text default 'multifamily'::text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'extensions'
as $fn$
  -- Whether the parking code requires parking on a parcel, from the code entries in training.ai_config parking_code
  -- (the same entries fn_parking_code reads), whether or not that key is live. required: false where an overlay sets a
  -- minimum of 0 for every home type or the district is listed as none required; true where the jurisdiction's base
  -- table sets a minimum; null where there is no entry (callers then keep parking as a limit). Null for an unknown parcel.
  with c as (select value cfg from training.ai_config where key = 'parking_code'),
  p as (select coalesce(pz.municipality_name, 'Nashville') muni, upper(pz.base) base, st_pointonsurface(st_setsrid(pa.geom_2274, 2274)) pt
          from public.parcels pa left join public.planner_zoning pz on pz.zoning_id = pa.zoning_id where pa.ogc_fid = p_ogc_fid),
  j as (select p.muni, p.base, p.pt, c.cfg #> array['jurisdictions', p.muni] j from p, c),
  ov as (select e.key ov, e.value o from j, jsonb_each(coalesce(j.j->'overlays', '{}'::jsonb)) e
          where exists (select 1 from public.jurisdiction_overlay x where x.overlay_type = e.key and st_intersects(st_transform(x.geom, 2274), j.pt))
          order by e.key limit 1)
  select case
    when j.j is null or j.j->p_typology is null then jsonb_build_object('required', null, 'basis', 'no parking code entry for ' || j.muni)
    when ov.o ? 'min_by_type' then jsonb_build_object('required', exists (select 1 from jsonb_each_text(ov.o->'min_by_type') m where m.value::numeric > 0),
           'overlay', ov.ov, 'district', j.base, 'source', ov.o->>'source')
    when j.base = any (array(select jsonb_array_elements_text(coalesce(j.j->'districts_none_required', '[]'::jsonb)))) then
      jsonb_build_object('required', false, 'district', j.base, 'source', j.j->>'districts_source')
    else jsonb_build_object('required', case when exists (select 1 from jsonb_each_text(coalesce(j.j #> array[p_typology, 'min_by_type'], j.j #> array[p_typology, 'base_min_by_type_off'], '{}'::jsonb)) m
                                                           where m.value::numeric > 0) then true end,
           'district', j.base, 'source', j.j #>> array[p_typology, 'min_source'])
  end
  from j left join ov on true
$fn$;
-- called only from inside fn_mf_unit_mix (security definer); not a browser endpoint
revoke all on function public.fn_parking_required(integer, text) from public, anon, authenticated;

-- 3. fn_mf_unit_mix: four anchors, each must be present exactly once
do $do$
declare
  src text := pg_get_functiondef('public.fn_mf_unit_mix(integer,jsonb,jsonb)'::regprocedure);
  a text[] := array[
    -- A1 declarations
    $a$best record; cnt numeric[];$a$,
    -- A2 the stall basis
    $a$  park := case when stalls > 0 and def_pr > 0 then greatest(stalls, coalesce(plan_units, 0) * def_pr) end;$a$,
    -- A3 last statement before the per-type output loop
    $a$  comp_n := floor(least(net / comp_sf, coalesce(maxu, 1e9), coalesce(park / nullif(comp_pr, 0), 1e9)));$a$,
    -- A4 the sized-mix return (the drawn-mix return above it has round(dnoi) and is left alone)
    $a$'noi_before_taxes', round(best.n * best.per_unit),$a$];
  b text[] := array[
    $b$best record; lim jsonb; lm record; preq jsonb; park_off numeric; pbc jsonb := (select value from training.ai_config where key = 'mf_parking_binds'); cnt numeric[];$b$,
    $b$  park := case when stalls > 0 and def_pr > 0 then greatest(stalls, coalesce(plan_units, 0) * def_pr) end;
  -- parking limits homes only where the code requires parking (owner 2026-12-10: "The goal is to max out units on the site";
  -- training.ai_config mf_parking_binds.only_where_required, session override mf.parking_binds = required_only | always).
  -- Where the code is known to require none (fn_parking_required) the stall basis is kept for the report and does not cap homes.
  -- Units objective only: there the count can only stay or rise when a limit is lifted.
  if park is not null and public.fn_mf_objective() = 'units' and coalesce(nullif(current_setting('mf.parking_binds', true), ''),
       case when coalesce((pbc->>'only_where_required')::boolean, false) then 'required_only' else 'always' end) = 'required_only' then
    preq := public.fn_parking_required(p_ogc_fid, 'multifamily');
    if (preq->>'required')::boolean is false then park_off := park; park := null; end if;
  end if;$b$,
    $b$  comp_n := floor(least(net / comp_sf, coalesce(maxu, 1e9), coalesce(park / nullif(comp_pr, 0), 1e9)));
  -- what limits the count and what it costs: the most homes with each limit lifted, over the same mixes
  -- (mf_parking_binds.report, session override mf.parking_binds_report = on | off; always when parking was set aside)
  if park_off is not null or coalesce(nullif(current_setting('mf.parking_binds_report', true), ''),
       case when coalesce((pbc->>'report')::boolean, false) then 'on' else 'off' end) = 'on' then
    preq := coalesce(preq, public.fn_parking_required(p_ogc_fid, 'multifamily'));
    select max(floor(net / g.avg_sf)) n_area,
           max(floor(least(net / g.avg_sf, coalesce(maxu, 1e9)))) n_no_parking,
           max(floor(least(net / g.avg_sf, coalesce(coalesce(park, park_off) / nullif(g.avg_pr, 0), 1e9)))) n_no_cap,
           max(floor(least(net / g.avg_sf, coalesce(maxu, 1e9), coalesce(coalesce(park, park_off) / nullif(g.avg_pr, 0), 1e9)))) n_all
      into lm
    from (select h.a * sf[1] + h.b * sf[2] + h.c * sf[3] + h.d * sf[4] avg_sf, h.a * pr[1] + h.b * pr[2] + h.c * pr[3] + h.d * pr[4] avg_pr
          from (select ga / 100.0 a, gb / 100.0 b, gc / 100.0 c, 1 - (ga + gb + gc) / 100.0 d
                from generate_series(ceil(lo[1] * 100)::int, floor(hi[1] * 100)::int) ga,
                     generate_series(ceil(lo[2] * 100)::int, floor(hi[2] * 100)::int) gb,
                     generate_series(ceil(lo[3] * 100)::int, floor(hi[3] * 100)::int) gc) h
          where h.d >= greatest(lo[4] - 0.005, 0) and h.d <= hi[4]) g;
    lim := jsonb_build_object(
      'binding', case when maxu is not null and best.n >= floor(maxu) then 'legal unit cap'
                      when park is not null and park / nullif(best.avg_pr, 0) < net / best.avg_sf then 'parking' else 'building area' end,
      'homes', best.n,
      'homes_on_building_area_alone', lm.n_area,
      'homes_legal_unit_cap', floor(maxu),
      'homes_without_parking_limit', lm.n_no_parking,
      'homes_without_legal_unit_cap', case when maxu is not null then case when park is not null then lm.n_no_cap else lm.n_area end end,
      'binding_limit_costs_homes', case when maxu is not null and best.n >= floor(maxu) then (case when park is not null then lm.n_no_cap else lm.n_area end) - best.n
                                        when park is not null and park / nullif(best.avg_pr, 0) < net / best.avg_sf then lm.n_no_parking - best.n end,
      'parking', case when coalesce(park, park_off) is not null then jsonb_build_object(
        'limits_homes', park is not null,
        'code_requires_parking', preq->'required',
        'basis', case when park is null then 'the code requires no parking here; stalls do not limit homes'
                      when (preq->>'required')::boolean is false then 'market parking target; the code requires no parking here'
                      when (preq->>'required')::boolean then 'the code requires parking; counted at the market ratio by home type'
                      else 'market ratio by home type; no parking code entry for this parcel' end,
        'code', preq - 'required',
        'stalls_drawn', stalls, 'stalls_basis', round(coalesce(park, park_off)),
        'homes_if_parking_limited', case when park_off is not null then lm.n_all end,
        'homes_kept_by_not_limiting', case when park_off is not null then best.n - lm.n_all end) end);
  end if;$b$,
    $b$'limits', lim, 'noi_before_taxes', round(best.n * best.per_unit),$b$];
  i int; n int;
  -- the audit parcel's stored podium plan (1023 21st Ave N, Urban Zoning Overlay): today 310 homes, parking binding
  smoke jsonb := '{"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stalls":353,"stories":6}}';
  r0 jsonb; r1 jsonb; r2 jsonb;
begin
  if position('mf_parking_binds' in src) > 0 then raise exception 'fn_mf_unit_mix already carries mf_parking_binds: not patched twice'; end if;
  for i in 1 .. array_length(a, 1) loop
    n := (length(src) - length(replace(src, a[i], ''))) / length(a[i]);
    if n <> 1 then raise exception 'fn_mf_unit_mix anchor % found % times, expected 1: %', i, n, left(a[i], 60); end if;
  end loop;
  for i in 1 .. array_length(a, 1) loop src := replace(src, a[i], b[i]); end loop;
  r0 := public.fn_mf_unit_mix(553602, smoke, '{}'::jsonb);
  execute src;
  if position('mf_parking_binds' in pg_get_functiondef('public.fn_mf_unit_mix(integer,jsonb,jsonb)'::regprocedure)) = 0 then
    raise exception 'fn_mf_unit_mix patch did not take';
  end if;
  -- (a) parameter off: the patched function must return exactly what it returned before the patch
  r1 := public.fn_mf_unit_mix(553602, smoke, '{}'::jsonb);
  if r1 is distinct from r0 then
    raise exception 'patched fn_mf_unit_mix with the parameter off differs from before on 553602: % homes before, % after', r0->>'units', r1->>'units';
  end if;
  -- (b) switch on for this one call: it must answer (this is the first real run of fn_parking_required), never with fewer
  --     homes, and where parking was the limit on this overlay parcel it must now be reported as set aside
  perform set_config('mf.parking_binds', 'required_only', true);
  r2 := public.fn_mf_unit_mix(553602, smoke, '{}'::jsonb);
  perform set_config('mf.parking_binds', '', true);
  if coalesce((r0->>'available')::boolean, false) then
    if not coalesce((r2->>'available')::boolean, false) or (r2->>'units')::numeric < (r0->>'units')::numeric then
      raise exception 'patched fn_mf_unit_mix with the switch on gives fewer homes on 553602: % before, % with the switch', r0->>'units', r2->>'units';
    end if;
    if r0->>'binding' = 'parking' and public.fn_mf_objective() = 'units' and (r2 #>> '{limits,parking,limits_homes}') is distinct from 'false' then
      raise exception 'patched fn_mf_unit_mix with the switch on did not set parking aside on 553602 (Urban Zoning Overlay): %', r2->'limits';
    end if;
  end if;
  raise notice 'fn_mf_unit_mix patched. 553602: % homes with the parameter off (as before), % with the switch on for one call', r1->>'units', r2->>'units';
end $do$;

-- After applying (the main session, in separate calls): tests.sql sections A to C, then
--   select training.fn_engine_record_release('mf_parking_binds_only_where_required');
--   select * from training.fn_engine_drift();
