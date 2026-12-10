-- MAX-2 tests: read-only calls to run before and after proposal.sql, with the values measured on 2026-12-10 (before).
-- Project okxrvetbzpoazrybhcqj. Every statement is a SELECT. Run one section per call (a multi-statement call returns
-- only the last result). fn_mf_unit_mix took 0.078 s on 553602; section B calls it 104 times (about 8 s, estimated).
--
-- Reviewed 2026-12-10: sections A, C, E and the "before" values of B were re-run and matched (B by reading the 52 stored
-- unit programs and calling the function without stalls on the 16 parking-bound plans). Added in review: B2 (the cohort
-- with the switch on for the call, as one query), G (the entry the browser calls), H (the new function on its own).
-- proposal.sql now also checks itself while it applies; these sections are the check after it has applied.
-- Source of fn_mf_unit_mix before applying: md5(pg_get_functiondef(...)) = 720cd2adecddaa6b33e0a86068a0a22c
--   select md5(pg_get_functiondef('public.fn_mf_unit_mix(integer,jsonb,jsonb)'::regprocedure));

-- ---------------------------------------------------------------------------------------------------------------
-- A. 1023 21st Ave N (fid 553602): the stored podium plan's inputs, today and with the stalls left out
--    BEFORE (measured):  before.units 310, before.binding "parking", before.parking_stalls_basis 389,
--                        before.unit_mix {"studio":65,"1br":180,"2br":62,"3br":3}, before.noi_before_taxes 6692941
--                        no_stalls.units 349, no_stalls.binding "building area",
--                        no_stalls.unit_mix {"studio":73,"1br":207,"2br":66,"3br":3}, no_stalls.noi_before_taxes 7493677
--    AFTER applying, parameter still off: identical to BEFORE, and "before" has no "limits" key.
-- ---------------------------------------------------------------------------------------------------------------
select public.fn_mf_unit_mix(553602, '{"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stalls":353,"stories":6}}'::jsonb, '{}'::jsonb) - 'rent_comps' - 'flags' as before,
       public.fn_mf_unit_mix(553602, '{"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stories":6}}'::jsonb, '{}'::jsonb) - 'rent_comps' - 'flags' as no_stalls;

-- A2. AFTER applying only: the new behaviour for one transaction, parameter still off in training.ai_config.
--     EXPECTED (from the local scratch run of the patched live source with the live inputs):
--       units 349, binding "building area", no parking_stalls_basis key,
--       limits.parking.limits_homes false, limits.parking.code_requires_parking false, limits.parking.stalls_drawn 353,
--       limits.parking.stalls_basis 389, limits.parking.homes_if_parking_limited 310, limits.parking.homes_kept_by_not_limiting 39
with s as materialized (select set_config('mf.parking_binds', 'required_only', true) x)
select s.x, public.fn_mf_unit_mix(553602, '{"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stalls":353,"stories":6}}'::jsonb, '{}'::jsonb) - 'rent_comps' - 'flags' as on_for_this_call
from s;

-- A3. AFTER applying only: the report alone, the count unchanged.
--     EXPECTED: units 310, binding "parking", limits.binding_limit_costs_homes 39, limits.homes_without_parking_limit 349,
--       limits.parking.basis "market parking target; the code requires no parking here"
with s as materialized (select set_config('mf.parking_binds_report', 'on', true) x)
select s.x, public.fn_mf_unit_mix(553602, '{"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stalls":353,"stories":6}}'::jsonb, '{}'::jsonb) - 'rent_comps' - 'flags' as report_only
from s;

-- ---------------------------------------------------------------------------------------------------------------
-- B. Multifamily cohort: the 58 parcels of stored run bp3_1209 (training.mf_bldg_scale_run, made 2026-12-09 through
--    fn_generate_mf_site_plan_v2_app). Each stored plan is put back to what the unit program saw (generator homes, no
--    stored mix) and sized twice: as today, and with the stalls left out.
--    BEFORE (measured): 52 rows (6 of the 58 stored an error, "planner_context_required").
--      "before" equals "stored" on 52 of 52.
--      In the Urban Zoning Overlay, 41 parcels (37 with a plan); 14 change:
--        fid      before  after   stalls
--        408219     56     105      19
--        408769     16      25      20
--        409518     41      77      37
--        410796     32      59      33
--        411573     24      44      23
--        469303    188     268     231
--        487850    109     155     137
--        488614    297     418     369
--        558613    222     310     277
--        664082     26      48      25
--        668663     55      81      68
--        669046     77      94      99   (then the legal unit cap of 94 binds)
--        691527    123     220      98
--        696187     83     125     102
--        total   1,349   2,029   (+680)
--      Outside the overlay, 15 with a plan; 2 are parking-bound and must NOT change when the switch is on:
--        659493    459 (476 without stalls), 659499  46 (49 without stalls)
--    AFTER applying, parameter off: the same table. With mf.parking_binds = required_only set in the same call, "before"
--    must equal the "after" column above for the 14 and stay 459 and 46 for the two outside the overlay.
-- ---------------------------------------------------------------------------------------------------------------
with s as (
  select r.ogc_fid fid, r.plan, pz.base,
    exists (select 1 from public.jurisdiction_overlay x where x.overlay_type = 'Urban Zoning Overlay'
              and st_intersects(st_transform(x.geom, 2274), st_pointonsurface(pa.geom_2274))) uzo,
    (r.plan - 'unit_mix') || jsonb_build_object('metrics', ((r.plan->'metrics') - 'unit_mix' - 'unit_program' - 'units_engine')
       || jsonb_build_object('units', coalesce(r.plan#>'{metrics,unit_program,units_plan}', r.plan#>'{metrics,units_engine}', r.plan#>'{metrics,units}'))) pin
  from training.mf_bldg_scale_run r join public.parcels pa on pa.ogc_fid = r.ogc_fid left join public.planner_zoning pz on pz.zoning_id = pa.zoning_id
  where r.tag = 'bp3_1209' and r.plan->>'error' is null and r.plan#>'{metrics,unit_program}' is not null),
c as (select s.*,
    public.fn_mf_unit_mix(fid, jsonb_build_object('generator_version', pin->'generator_version', 'plan_pattern', pin->'plan_pattern', 'parking', (pin->'parking') - 'bays', 'metrics', pin->'metrics'), '{}'::jsonb) b,
    public.fn_mf_unit_mix(fid, jsonb_build_object('generator_version', pin->'generator_version', 'plan_pattern', pin->'plan_pattern', 'parking', (pin->'parking') - 'bays', 'metrics', (pin->'metrics') - 'stalls'), '{}'::jsonb) a
  from s)
select fid, base, uzo, plan->>'generator_version' gen, (plan#>>'{metrics,units}')::int stored, (plan#>>'{metrics,stalls}')::int stalls,
       (b->>'units')::int before, b->>'binding' binding_before, b->>'parking_stalls_basis' stalls_basis, b->>'max_units_legal' legal_cap,
       (a->>'units')::int without_stalls, a->>'binding' binding_without_stalls, (a->>'units')::int - (b->>'units')::int gain,
       b->'limits' limits
from c order by uzo desc, fid;

-- B2. AFTER applying only: the cohort with the switch on for this one call (parameter still off in training.ai_config).
--     Before applying, this query runs and returns today's counts (the session setting is not read yet): checked in
--     review on 408219 (56) and 659493 (459).
--     EXPECTED after applying: 52 rows. with_switch equals the "after" column of section B on the 14 parcels (total
--     2,029 on those 14, gain +680), 659493 stays 459 and 659499 stays 46 with code_requires "true", every other row has
--     gain 0. FAIL if any row has gain < 0, or if a parcel outside the overlay (uzo false) has gain > 0.
with g as materialized (select set_config('mf.parking_binds', 'required_only', true) x),
s as (
  select r.ogc_fid fid, r.plan, g.x,
    exists (select 1 from public.jurisdiction_overlay x where x.overlay_type = 'Urban Zoning Overlay'
              and st_intersects(st_transform(x.geom, 2274), st_pointonsurface(pa.geom_2274))) uzo,
    (r.plan - 'unit_mix') || jsonb_build_object('metrics', ((r.plan->'metrics') - 'unit_mix' - 'unit_program' - 'units_engine')
       || jsonb_build_object('units', coalesce(r.plan#>'{metrics,unit_program,units_plan}', r.plan#>'{metrics,units_engine}', r.plan#>'{metrics,units}'))) pin
  from g cross join training.mf_bldg_scale_run r join public.parcels pa on pa.ogc_fid = r.ogc_fid
  where r.tag = 'bp3_1209' and r.plan->>'error' is null and r.plan#>'{metrics,unit_program}' is not null),
c as (select s.*, public.fn_mf_unit_mix(fid, jsonb_build_object('generator_version', pin->'generator_version', 'plan_pattern', pin->'plan_pattern', 'parking', (pin->'parking') - 'bays', 'metrics', pin->'metrics'), '{}'::jsonb) o from s)
select fid, uzo, x switch, (plan#>>'{metrics,units}')::int stored, (o->>'units')::int with_switch, o->>'binding' binding,
       (o->>'units')::int - (plan#>>'{metrics,units}')::int gain, (plan#>>'{metrics,stalls}')::int stalls,
       o#>>'{limits,parking,code_requires_parking}' code_requires, o#>>'{limits,parking,homes_if_parking_limited}' homes_if_parking_limited
from c order by gain desc, fid;

-- ---------------------------------------------------------------------------------------------------------------
-- C. What the code says per parcel. BEFORE applying, this is the body of the proposed fn_parking_required run as a
--    query (measured: 111 parcels in 0.61 s). AFTER applying, replace the lateral with public.fn_parking_required(f.fid).
--    BEFORE (measured): 553602 -> required false, overlay "Urban Zoning Overlay", district MUG, source 17.20.040.G
--      multifamily cohort (58): 41 required false (Urban Zoning Overlay), 17 required true
--      townhome cohort (50):     1 required false, 48 required true, 1 null (no code entry for its municipality)
--      two DTC parcels: required false (they are also inside the overlay)
-- ---------------------------------------------------------------------------------------------------------------
with fids as (select ogc_fid fid, 'mf58' src from training.mf_bldg_scale_run where tag = 'bp3_1209'
              union all select 553602, 'audit'
              union all select ogc_fid, 'th50' from training.th_v3_cohort)
select f.src, q.r->>'required' required, q.r->>'overlay' overlay, count(*) parcels, string_agg(f.fid::text, ',' order by f.fid) fids
from fids f, lateral (
  with c as (select value cfg from training.ai_config where key = 'parking_code'),
  p as (select coalesce(pz.municipality_name, 'Nashville') muni, upper(pz.base) base, st_pointonsurface(st_setsrid(pa.geom_2274, 2274)) pt
          from public.parcels pa left join public.planner_zoning pz on pz.zoning_id = pa.zoning_id where pa.ogc_fid = f.fid),
  j as (select p.muni, p.base, p.pt, c.cfg #> array['jurisdictions', p.muni] j from p, c),
  ov as (select e.key ov, e.value o from j, jsonb_each(coalesce(j.j->'overlays', '{}'::jsonb)) e
          where exists (select 1 from public.jurisdiction_overlay x where x.overlay_type = e.key and st_intersects(st_transform(x.geom, 2274), j.pt))
          order by e.key limit 1)
  select case
    when j.j is null or j.j->'multifamily' is null then jsonb_build_object('required', null, 'basis', 'no parking code entry for ' || j.muni)
    when ov.o ? 'min_by_type' then jsonb_build_object('required', exists (select 1 from jsonb_each_text(ov.o->'min_by_type') m where m.value::numeric > 0), 'overlay', ov.ov, 'district', j.base, 'source', ov.o->>'source')
    when j.base = any (array(select jsonb_array_elements_text(coalesce(j.j->'districts_none_required', '[]'::jsonb)))) then jsonb_build_object('required', false, 'district', j.base, 'source', j.j->>'districts_source')
    else jsonb_build_object('required', case when exists (select 1 from jsonb_each_text(coalesce(j.j #> array['multifamily', 'min_by_type'], j.j #> array['multifamily', 'base_min_by_type_off'], '{}'::jsonb)) m where m.value::numeric > 0) then true end,
           'district', j.base, 'source', j.j #>> array['multifamily', 'min_source'])
  end r
  from j left join ov on true) q
group by 1, 2, 3 order by 1, 2;

-- ---------------------------------------------------------------------------------------------------------------
-- D. The measurement that decides whether to turn it on (HEAVY: one whole plan per call; the main session runs these,
--    a few parcels per call, off hours). NOT run for this proposal. training.fn_bp_run saves to
--    training.mf_bldg_scale_run, so it is a write: it belongs to the main session, not to this read-only proposal.
--      control:  select training.fn_bp_run('pk0_<date>', <fid>, 'on');
--      test:     with s as materialized (select set_config('mf.parking_binds', 'required_only', true) x)
--                select s.x, training.fn_bp_run('pk1_<date>', <fid>, 'on') from s;
--    over the 58 parcels of bp3_1209, then compare homes, stalls and layout-rule fails per parcel:
--      no parcel may lose homes; no parcel may gain a layout-rule fail; list stalls per home on every parcel that gains.
--    The stored plans in section B were drawn on 2026-12-09, before the drafter size floor (2026-12-10), so a fresh
--    control is needed; do not compare a new test run against bp3_1209.
-- ---------------------------------------------------------------------------------------------------------------

-- E. Configuration read back (no secret keys). BEFORE: no row for mf_parking_binds; parking_code.live false.
select key, value - 'jurisdictions' as value from training.ai_config where key in ('mf_parking_binds', 'parking_code', 'mf_objective');

-- F. Drift. BEFORE (measured 2026-12-10): no rows.
select * from training.fn_engine_drift();

-- ---------------------------------------------------------------------------------------------------------------
-- G. The entry the browser calls. fn_mf_unit_mix itself is not reachable from the browser (execute: postgres and
--    service_role only). The browser reaches it through functions the anon role may execute, all SECURITY DEFINER:
--    fn_mf_unit_program_feedback, fn_mf_floor_fit_program, fn_generate_mf_site_plan_v2_app, fn_plan_financials_app.
--    fn_mf_unit_program_feedback catches every error from the unit program and returns the plan with the generator's
--    homes and the flag unit_program_feedback_error, so a fault in the patch shows here as 280 homes and that flag,
--    not as an error.
--    BEFORE (measured in review): feedback {"units": 310, "units_engine": 280, "binding": "parking",
--      "flags": ["unit_program_from_market_v1"], "has_limits": false}; anon_feedback true; anon_unit_mix false.
--    AFTER applying, parameter off: the same, and anon_parking_required false (run the commented line).
-- ---------------------------------------------------------------------------------------------------------------
select (select jsonb_build_object('units', p#>'{metrics,units}', 'units_engine', p#>'{metrics,units_engine}', 'binding', p#>'{unit_program_feedback,binding}', 'flags', p->'flags', 'has_limits', p#>'{metrics,unit_program}' ? 'limits')
        from (select public.fn_mf_unit_program_feedback(553602, '{"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stalls":353,"stories":6}}'::jsonb) p) z) feedback,
       has_function_privilege('anon', 'public.fn_mf_unit_program_feedback(integer,jsonb,boolean)', 'execute') anon_feedback,
       has_function_privilege('anon', 'public.fn_mf_unit_mix(integer,jsonb,jsonb)', 'execute') anon_unit_mix
       -- AFTER applying add: , has_function_privilege('anon', 'public.fn_parking_required(integer,text)', 'execute') anon_parking_required
;

-- G2. AFTER applying only: the same entry with the switch on for the call.
--     EXPECTED: units 349, binding "building area", flags without unit_program_feedback_error, parking_limits_homes "false".
with g as materialized (select set_config('mf.parking_binds', 'required_only', true) x)
select g.x, p#>'{metrics,units}' units, p#>'{unit_program_feedback,binding}' binding, p->'flags' flags,
       p#>>'{metrics,unit_program,limits,parking,limits_homes}' parking_limits_homes
from g, lateral (select public.fn_mf_unit_program_feedback(553602, '{"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stalls":353,"stories":6}}'::jsonb) p) z;

-- G3. AFTER applying, as the browser's role (not run in review: it is not a plain SELECT and needs the app's public key).
--     Through the API, with the parameter off: POST <project url>/rest/v1/rpc/fn_mf_unit_program_feedback with the
--     app's publishable key and the body
--       {"p_ogc_fid": 553602, "p_plan": {"generator_version":"podium_v1","typology":"multifamily","metrics":{"gsf":306033,"nonunit_gsf":598,"units":280,"stalls":353,"stories":6}}}
--     EXPECTED: metrics.units 310 and no unit_program_feedback_error flag (349 once the parameter is on). A session
--     setting cannot be sent through the API, so the "on" case can only be seen there after the parameter is turned on.
--     Or in a SQL session that keeps one transaction open:
--       begin; set local role anon;
--       select p#>'{metrics,units}', p->'flags' from (select public.fn_mf_unit_program_feedback(553602, '<the plan above>'::jsonb) p) z;
--       select public.fn_parking_required(553602);   -- must fail: permission denied
--       rollback;

-- ---------------------------------------------------------------------------------------------------------------
-- H. AFTER applying only: the new function on its own (section C runs its body before applying).
--    EXPECTED: 553602 required false, overlay "Urban Zoning Overlay", district MUG; 659493 required true, district MUG,
--      no overlay; 0 (no such parcel) null.
-- ---------------------------------------------------------------------------------------------------------------
-- select f fid, public.fn_parking_required(f) r from unnest(array[553602, 659493, 0]) f;
