-- tests.sql for proforma_garage_levels. Read-only. Run each statement on its own (a multi-statement call returns only
-- the last result), EXCEPT C3, C4, C5 and C8: there the set_config line and the query after it go in ONE call, or the
-- switch (transaction-local) is gone before the query runs and the test silently measures the flag-off path.
-- Reviewed 2026-12-10: A1 re-run (same fingerprints, anchors 1/1/1); A5 added; C3 expectations corrected; C8, C9 added. Sections A and B were run on 2026-12-10 before any change; the values are beside each.
-- Section C is to be run after proposal.sql is applied. Heavy calls (fn_plan_financials) are marked [heavy]: one at a time.

-- ---------------------------------------------------------------------------------------------------------------------
-- A. state before (free reads)
-- ---------------------------------------------------------------------------------------------------------------------

-- A1. source fingerprints, anchors, drift
--     got: pf_md5 3b6840c967f246ca318f49170d8ebd0c, pf_len 21131, fin_md5 e0a62437650cc499e20f30f8ae868ae2, fin_len 21745,
--          a1 1, a2 1, a3 1, already 0, cfg_rows 0, drift 0
with s as (select pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure) pf,
                  pg_get_functiondef('public.fn_plan_financials(integer,jsonb,jsonb)'::regprocedure) fin)
select md5(pf) pf_md5, length(pf) pf_len, md5(fin) fin_md5, length(fin) fin_len,
 (length(pf) - length(replace(pf, 'borrow_rate numeric; haul_load numeric; haul_cy numeric; haul_loads numeric;', ''))) / length('borrow_rate numeric; haul_load numeric; haul_cy numeric; haul_loads numeric;') a1,
 (length(pf) - length(replace(pf, $a$    lines := lines || jsonb_build_object('line','Developer fee','qty',round(hard),$a$, ''))) / length($a$    lines := lines || jsonb_build_object('line','Developer fee','qty',round(hard),$a$) a2,
 (length(fin) - length(replace(fin, $a$(where inp in ('hard_cost_psf','hard_cost_psf x vertical_share','elevator_cars'))$a$, ''))) / length($a$(where inp in ('hard_cost_psf','hard_cost_psf x vertical_share','elevator_cars'))$a$) a3,
 position('mf_garage_cost' in pf) already, (select count(*) from training.ai_config where key = 'mf_garage_cost') cfg_rows,
 (select count(*) from training.fn_engine_drift()) drift from s;

-- A2. is there a structured-parking rate in the cost set?  got: no rows for parking / garage / stall / podium in
--     cost.v_uw_input; the mf_podium product has 6 keys only (dev_fee_pct, efficiency, financing_pct, hard_cost_psf
--     277.28 from MF-01, soft_pct, vertical_share 0.8725); site has excavation_cy 32.25 (TDOT 203-01 statewide, proxy),
--     borrow_cy 14.70, haul_off_load 500 (owner placeholder), rule_haul_cy_per_load 12.
select input_id, label, unit, value from cost.v_uw_input
 where input_id ~* 'park|garage' or label ~* 'park|garage|podium|structur|stall';
select a.product, a.key, a.value_source, a.input_id, a.override_value, v.value, a.proxy
  from cost.assumption a left join cost.v_uw_input v on v.input_id = a.input_id
 where a.set_id = (select set_id from cost.assumption_set where is_default order by created_on desc limit 1)
   and (a.product = 'mf_podium' or (a.product = 'site' and a.key in ('excavation_cy','borrow_cy','haul_off_load','rule_haul_cy_per_load')))
 order by 1, 2;

-- A3. what the podium rate was built from: the garage is inside it.  got (DELUX, pay application 23, 115,803 GSF,
--     134 homes): concrete subcontract 3,882,000; micropiles and pile caps 318,000; rock anchors 254,000; grade beams
--     150,000; masonry, parking garage area B 710,970; deck coating 272,560; structural steel embeds, parking garage
--     75,000; fire sprinkler insulation, garage 35,000; overhead door 21,400; sitework: site grading 1,796,960,
--     foundation wall shoring 246,500. No garage area, level count or stall count is recorded for the project.
select scope, uw_code, description, round(amount) amount from cost.line
 where project_id = 'DELUX' and level = 'Summary'
   and description ~* 'garage|concrete subcontract|micropile|rock anchor|grade beam|deck coating|overhead door|site grading|shoring'
 order by amount desc;

-- A4. the garage levels the engine's own plans carry (latest stored plan per parcel, training.mf_ai_design_cache).
--     got: 14 podium_v1 plans, every one with 1 level above grade and 1 below; 1 wrap_v1 plan with 2 levels above.
--     553602: above 151 stalls / 55,870 SF, below 202 stalls / 74,740 SF, basement 27,681 CY.
--     558613 (2700 Charlotte Ave): above 162 / 59,940 SF, below 216 / 79,920 SF, basement 29,600 CY.
--     487945 (wrap): 2 levels, 278 stalls, 197,682 SF.
--     Basement excavation + export across the 14, at 32.25 $/CY and 500 $/12 CY: 425,617 (411573) to 3,697,597 (488614).
with latest as (select distinct on (fid) fid, plan from training.mf_ai_design_cache order by fid, created_at desc)
select fid, plan->>'generator_version' gen, (plan #>> '{metrics,gsf}')::numeric gsf,
       (select max((b->>'podium_levels')::numeric) from jsonb_array_elements(plan->'buildings') b) podium_levels,
       plan #>> '{parking,ground_level_stalls}' ground_stalls, plan #>> '{parking,levels_below_grade}' below,
       plan #>> '{parking,stalls_per_level}' stalls_per_level, plan #>> '{parking,garage,levels}' wrap_levels,
       plan #>> '{parking,garage,area_sqft}' wrap_plate_sf, plan #>> '{parking,garage,stalls}' wrap_stalls
  from latest where plan->>'generator_version' in ('podium_v1', 'wrap_v1') order by 2, 1;

-- A5 (review). The patch's quantity expressions as a plain query, on the stored podium plan, the stored wrap plan, a
--     garden plan and the app plan of C3 (free read; this is the only part of the plpgsql block that has been executed).
--     got: 553602 podium_v1  levels 1 above / 1 below, 151 / 202 stalls, 55,870 / 74,740 SF, 27,681 CY
--          487945 wrap_v1    2 above / 0 below, 278 stalls, 197,682 SF (2 x the 98,841 SF plate; 278 x 370 would be 102,860)
--          408061 mf_frontage_v2 (product mf_garden)  0 / 0, nothing: a garden plan gets no line
--          app plan of C3    1 / 1, 151 / 202, 56,099 / 74,798 SF, 27,703 CY, excavation 893,421, 2,309 loads
--          app plan with no garage metrics: 0 / 0, nothing (so turning the flag on before the app sends them is inert)
--     none of the 61 latest stored plans carries site_takeoff = 'plan', so no stored plan gets a basement line.

-- ---------------------------------------------------------------------------------------------------------------------
-- B. prices before  [heavy: 4 calls were made]
-- ---------------------------------------------------------------------------------------------------------------------

-- B1 [heavy]. 1023 21st Ave N (553602), the plan as the live app sent it on 2026-12-10 (audit live_fin 1b).
--     got: product mf_podium, units 349, budget_sum 124,879,103, site_sum 4,540,739, uses.total_uses 131,537,902,
--          uses.building 74,037,505, hard (qty of the Developer fee line) 78,578,244.
--          Surface-lot lines: asphalt 166,137 + stone base 103,559 + storm pipe 116,443 + inlets 51,268
--          + light poles 31,621 + foundations 19,800 + luminaires 9,963 = 498,791. No garage line. Earthwork 801,832 + 1,005,500.
with f as (select public.fn_plan_financials(553602, '{"metrics":{"units":310,"gsf":306033,"stories":6,"site_units":310,"retaining_wall_sf":5677.6,"earthwork_cy":24863,"earthwork_cut_cy":24863,"earthwork_fill_cy":731,"pave_sf":75649,"curb_lf":0,"sidewalk_sf":30453,"water_main_lf":32,"water_service_lf":0,"hydrants":0,"sewer_main_lf":16,"sewer_lateral_lf":0,"manholes":0,"conduit_lf":0,"storm_pipe_lf":837,"inlets":9,"light_poles":11,"disturbed_sf":202554,"sod_sy":3716,"silt_fence_lf":1458,"bioretention_cy":626,"pools":1},"earthwork_pricing":"cut_and_borrow","site_takeoff":"plan","generator_version":"podium_v1"}'::jsonb, '{}'::jsonb) r)
select r->'uses' uses, r->'product' product, r->'units' units,
       (select jsonb_agg(jsonb_build_array(l->>'line', l->'qty', l->>'qty_unit', l->'rate', l->'amount', l->>'input')) from jsonb_array_elements(r->'budget') l) budget,
       (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l) budget_sum,
       (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l where l->>'input' like 'site:%') site_sum from f;

-- B2 [heavy]. the same plan with the surface-lot quantities the app should send once the garage plate is neither paving
--     nor a parking lot to drain and light (pave 842 SF is the s1-paving-takeoff result in the audit ledger; inlets,
--     storm pipe and light poles 0; sod 10,718 SY and bioretention 393 CY recomputed by the branch's formulas with a
--     74,798 SF covered plate: those two are my arithmetic, not read from the app).
--     got: budget_sum 124,246,834, site_sum 4,026,583, uses.total_uses 130,891,186, hard 78,064,087.
with f as (select public.fn_plan_financials(553602, '{"metrics":{"units":310,"gsf":306033,"stories":6,"site_units":310,"retaining_wall_sf":5677.6,"earthwork_cy":24863,"earthwork_cut_cy":24863,"earthwork_fill_cy":731,"pave_sf":842,"curb_lf":0,"sidewalk_sf":30453,"water_main_lf":32,"water_service_lf":0,"hydrants":0,"sewer_main_lf":16,"sewer_lateral_lf":0,"manholes":0,"conduit_lf":0,"storm_pipe_lf":0,"inlets":0,"light_poles":0,"disturbed_sf":202554,"sod_sy":10718,"silt_fence_lf":1458,"bioretention_cy":393,"pools":1},"earthwork_pricing":"cut_and_borrow","site_takeoff":"plan","generator_version":"podium_v1"}'::jsonb, '{}'::jsonb) r)
select r->'uses' uses, (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l) budget_sum,
       (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l where l->>'input' like 'site:%') site_sum from f;

-- B3 [heavy]. B2 plus the B1 level's excavation, emulated with today's engine by adding 27,703 CY
--     (74,798 SF x 10 ft / 27) to the cut the plan sends (24,863 -> 52,566).
--     got: excavation 52,566 CY 1,695,254 (+893,422); export 4,320 loads 2,160,000 (+2,309 loads, +1,154,500);
--          hard 80,112,009; budget_sum 126,765,210 (+2,518,376 on B2); site_sum 6,074,505; uses.total_uses 133,467,104 (+2,575,918).
--          So $1 of added hard cost is $1.2297 of budget and $1.2578 of uses on this plan.
with f as (select public.fn_plan_financials(553602, '{"metrics":{"units":310,"gsf":306033,"stories":6,"site_units":310,"retaining_wall_sf":5677.6,"earthwork_cy":52566,"earthwork_cut_cy":52566,"earthwork_fill_cy":731,"pave_sf":842,"curb_lf":0,"sidewalk_sf":30453,"water_main_lf":32,"water_service_lf":0,"hydrants":0,"sewer_main_lf":16,"sewer_lateral_lf":0,"manholes":0,"conduit_lf":0,"storm_pipe_lf":0,"inlets":0,"light_poles":0,"disturbed_sf":202554,"sod_sy":10718,"silt_fence_lf":1458,"bioretention_cy":393,"pools":1},"earthwork_pricing":"cut_and_borrow","site_takeoff":"plan","generator_version":"podium_v1"}'::jsonb, '{}'::jsonb) r)
select r->'uses' uses, (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l) budget_sum,
       (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l where l->>'input' like 'site:%') site_sum from f;

-- B4 [heavy]. 553602, the engine's own stored plan (no site quantities, so priced all-in): what fn_plan_optimize and
--     the drafters' plan pickers see.  got: units 310, one line "Hard cost (GC contract, all in)" 306,033 GSF x 277.28
--     = 84,856,739; budget_sum 132,485,806; uses.total_uses 138,186,736.
with p as (select plan from training.mf_ai_design_cache where fid = 553602 order by created_at desc limit 1),
     f as (select public.fn_plan_financials(553602, p.plan, '{}'::jsonb) r from p)
select r->'uses' uses, r->'units' units, (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l) budget_sum from f;

-- ---------------------------------------------------------------------------------------------------------------------
-- C. after proposal.sql is applied (not run: nothing was applied)
-- ---------------------------------------------------------------------------------------------------------------------

-- C1. A1 again. expect: a1 1 (the anchor is kept inside its replacement), a2 1, a3 0, already > 0, cfg_rows 1.
--     drift lists fn_plan_proforma and fn_plan_financials until the release is recorded.

-- C2 [heavy]. flag OFF: B1 and B4 again. expect every figure identical to B1 and B4
--     (124,879,103 / 4,540,739 / 131,537,902 and 132,485,806 / 138,186,736), and no line whose input starts 'garage_'.

-- C3 [heavy]. flag ON for this call only, the app plan of B2 plus the garage quantities the app is to send.
--     expect: a line "Structured parking, level P1, above grade (151 stalls): inside the building rate" 56,099 SF garage, 0;
--             a line "Structured parking, level B1, below grade (202 stalls): no rate loaded" 74,798 SF garage, 0;
--             "Earthwork excavation (basement: 1 garage level(s) below grade, 74,798 SF)" 27,703 CY x 32.25 = 893,421
--             (not 893,422: the patch prices 27,702.96 CY unrounded; B3 added a whole 27,703 to the cut);
--             "Export surplus (basement spoil, haul off, 27,703 CY)" 2,309 loads x 500 = 1,154,500;
--             flags structured_parking, structured_parking_unpriced (74,798 SF), basement_excavation_from_garage_levels;
--             hard 80,112,008; budget_sum, site_sum and uses within $3 of B3 (126,765,210 / 6,074,505 / 133,467,104).
--             A difference of more than $3 is a wrong patch, not rounding.
--     FAILS IF the lines array has no 'garage_' line: the switch did not reach the query (sent as two calls).
select set_config('mf.garage_cost', 'on', true);
with f as (select public.fn_plan_financials(553602, '{"metrics":{"units":310,"gsf":306033,"stories":6,"site_units":310,"retaining_wall_sf":5677.6,"earthwork_cy":24863,"earthwork_cut_cy":24863,"earthwork_fill_cy":731,"pave_sf":842,"curb_lf":0,"sidewalk_sf":30453,"water_main_lf":32,"water_service_lf":0,"hydrants":0,"sewer_main_lf":16,"sewer_lateral_lf":0,"manholes":0,"conduit_lf":0,"storm_pipe_lf":0,"inlets":0,"light_poles":0,"disturbed_sf":202554,"sod_sy":10718,"silt_fence_lf":1458,"bioretention_cy":393,"pools":1,"garage_levels_above":1,"garage_levels_below":1,"garage_sf_above":56099,"garage_sf_below":74798,"garage_stalls_above":151,"garage_stalls_below":202},"earthwork_pricing":"cut_and_borrow","site_takeoff":"plan","generator_version":"podium_v1"}'::jsonb, '{}'::jsonb) r)
select r->'uses' uses,
       (select jsonb_agg(jsonb_build_array(l->>'line', l->'qty', l->>'qty_unit', l->'rate', l->'amount', l->>'input')) from jsonb_array_elements(r->'budget') l where l->>'input' like 'garage_%' or l->>'input' in ('site:excavation_cy', 'site:haul_off_load', 'dev_fee_pct')) lines,
       (select jsonb_agg(x) from jsonb_array_elements(r->'flags') x where x #>> '{}' ~ 'structured_parking|basement') flags,
       (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l) budget_sum,
       (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l where l->>'input' like 'site:%') site_sum from f;

-- C4 [heavy]. C3 with a trial rate passed by the caller, to see a priced level reach the cash flow (the rate here is a
--     test value, not a proposal): add  "overrides": {"garage_below_psf": 100}  to the options of C3.
--     expect: B1 line 74,798 SF x 100.00 = 7,479,800, input garage_below_psf, source 'caller override';
--             hard 87,591,809; uses.building 81,517,305 (74,037,505 + 7,479,800: this is the check that
--             fn_plan_financials spends the new line); budget_sum about 135.96M and uses about 142.88M
--             (estimates: 126,765,210 + 7,479,800 x 1.2297 and 133,467,104 + 7,479,800 x 1.2578).

-- C5 [heavy]. flag ON for this call only, the engine's stored plan (B4's plan).
--     expect: P1 55,870 SF "inside the building rate" 0; B1 74,740 SF "no rate loaded" 0; flag
--             basement_excavation_inside_all_in_rate; no excavation line; budget_sum 132,485,806 and uses 138,186,736 unchanged.
select set_config('mf.garage_cost', 'on', true);
with p as (select plan from training.mf_ai_design_cache where fid = 553602 order by created_at desc limit 1),
     f as (select public.fn_plan_financials(553602, p.plan, '{}'::jsonb) r from p)
select r->'uses' uses,
       (select jsonb_agg(jsonb_build_array(l->>'line', l->'qty', l->'amount', l->>'input')) from jsonb_array_elements(r->'budget') l where l->>'input' like 'garage_%' or l->>'input' like 'site:%') lines,
       (select jsonb_agg(x) from jsonb_array_elements(r->'flags') x where x #>> '{}' ~ 'structured_parking|basement') flags,
       (select sum((l->>'amount')::numeric) from jsonb_array_elements(r->'budget') l) budget_sum from f;

-- C6 [heavy]. flag ON, a plan with no garage (any garden plan, e.g. the stored plan of a mf_frontage_v2 parcel):
--     expect no garage line, no structured_parking flag, totals identical to the same call with the flag off.

-- C8 [heavy] (review). flag ON for this call only, a garden-rate plan that sends a garage (4 stories, no generator, so
--     fn_plan_takeoff says mf_garden). expect: product mf_garden; the level line reads "no rate loaded", NOT "inside the
--     building rate" (the garden rate built no garage); flag structured_parking ends "the building rate carries the first 0".
select set_config('mf.garage_cost', 'on', true);
with f as (select public.fn_plan_financials(553602, '{"metrics":{"units":100,"gsf":100000,"stories":4,"garage_levels_above":1,"garage_levels_below":0,"garage_sf_above":30000,"garage_sf_below":0,"garage_stalls_above":80,"garage_stalls_below":0}}'::jsonb, '{}'::jsonb) r)
select r->'product' product,
       (select jsonb_agg(jsonb_build_array(l->>'line', l->'qty', l->'amount', l->>'input')) from jsonb_array_elements(r->'budget') l where l->>'input' like 'garage_%') lines,
       (select jsonb_agg(x) from jsonb_array_elements(r->'flags') x where x #>> '{}' ~ 'structured_parking|basement') flags from f;

-- C9 (review, free). after the release is recorded: A1 again, note the two new md5s in the release record, and
--     select count(*) from training.fn_engine_drift();  expect 0.
--     Also confirm the grants did not move:
--     select has_function_privilege('anon', 'public.fn_plan_financials_app(integer,jsonb,jsonb)', 'execute') app_anon,      -- true
--            has_function_privilege('anon', 'public.fn_plan_proforma(integer,jsonb,jsonb)', 'execute') pf_anon,             -- false
--            has_function_privilege('anon', 'public.fn_plan_financials(integer,jsonb,jsonb)', 'execute') fin_anon;          -- false

-- C7. through PostgREST as the browser does (skill section 7), flag off then on for a session is not possible over
--     PostgREST (the guc is per transaction), so: anon POST /rest/v1/rpc/fn_plan_financials_app with the B1 plan,
--     expect HTTP 200 and uses.total_uses 131,537,902. Repeat after the row is enabled, with the C3 plan.
--     The browser reaches only fn_plan_financials_app (anon execute: true; fn_plan_proforma and fn_plan_financials:
--     false, checked 2026-12-10). That wrapper passes no overrides, so a browser cannot set a garage rate, and it
--     returns only line, qty, qty_unit, rate, amount, input for each budget line (the long source text does not ship).
--     The trial switch mf.garage_cost cannot be set over PostgREST.
