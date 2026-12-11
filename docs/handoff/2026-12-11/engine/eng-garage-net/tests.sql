-- tests.sql for engine change A, the garage budget without a negative line (proforma_garage_fold). Read-only.
-- Project okxrvetbzpoazrybhcqj. Run each statement on its own (a multi-statement call returns only the last result),
-- EXCEPT where a set_config line is inside the query (C2-C4): the switch is transaction-local, so it must be in the
-- same statement as the call, or the test silently measures the switch-off path.
-- Heavy calls (fn_plan_financials_app, fn_plan_financials, fn_plan_proforma) are marked [heavy]: one at a time, never
-- several agents at once (the live database is shared with the owner's own use).
--
-- Sections A and B were run on 2026-12-11 before any change (owner channel, read-only); the values are beside each.
-- Sections C, D, E are for after proposal.sql is applied (nothing was applied).
-- Section D and E go through PostgREST as anon, the browser's path (skill section 7). <project url> and <anon key> are
-- placeholders: take them from the Supabase tools at run time and do not write them into any file or log.

-- ---------------------------------------------------------------------------------------------------------------------
-- A. state before (free reads)
-- ---------------------------------------------------------------------------------------------------------------------

-- A1. fingerprint, anchors, switch, drift.
--     got 2026-12-11: pf_md5 7dbf7bbd8127311b33351b137a74a39a, pf_len 35193, a0 1, a1 1, fold 0, guc 0, drift 0,
--     cfg {"enabled":true,"excavate":true,"above_grade_psf":95.63,"basement_dig_cy":236.12,"below_grade_psf":106.5,
--          "level_height_ft":10,"levels_in_building_rate":0,"building_rate_garage_psf_gsf":45.11}   (no fold_credit key)
--     fn_plan_financials c5668d8d8fc1b57374c93cf54b296e84, fn_plan_financials_app c3a398f9a3b06262814766aa5255d668
with s as (select pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure) pf)
select md5(pf) pf_md5, length(pf) pf_len,
 (length(pf) - length(replace(pf, 'g_dig numeric; g_cr numeric;', ''))) / length('g_dig numeric; g_cr numeric;') a0,
 (length(pf) - length(replace(pf, $a$'rate', -round(g_cr, 2), 'amount', -round(gsf * g_cr), 'input', 'garage_in_building_rate'$a$, '')))
   / length($a$'rate', -round(g_cr, 2), 'amount', -round(gsf * g_cr), 'input', 'garage_in_building_rate'$a$) a1,
 position('fold_credit' in pf) fold, position('garage_fold' in pf) guc,
 (select value from training.ai_config where key = 'mf_garage_cost') cfg,
 md5(pg_get_functiondef('public.fn_plan_financials(integer,jsonb,jsonb)'::regprocedure)) fin_md5,
 md5(pg_get_functiondef('public.fn_plan_financials_app(integer,jsonb,jsonb)'::regprocedure)) app_md5,
 (select count(*) from training.fn_engine_drift()) drift from s;

-- A2. fn_engine_drift does not watch the pro forma. got: last release proforma_garage_delux_2026-12-11, 0 rows for
--     fn_plan_proforma in training.engine_function_hash. The md5 in A1 is the only guard on this function.
select (select release from training.engine_function_hash order by recorded_at desc limit 1) last_release,
       (select count(*) from training.engine_function_hash h where h.fn like '%fn_plan_proforma%') pf_rows;

-- A3. grants. expect (and got 2026-12-11): app_anon true, pf_anon false, fin_anon false.
select has_function_privilege('anon', 'public.fn_plan_financials_app(integer,jsonb,jsonb)', 'execute') app_anon,
       has_function_privilege('anon', 'public.fn_plan_proforma(integer,jsonb,jsonb)', 'execute') pf_anon,
       has_function_privilege('anon', 'public.fn_plan_financials(integer,jsonb,jsonb)', 'execute') fin_anon;

-- A4. who reads budget[0] or the take-out line (got): fn_plan_financials (sums inputs, takes 'hard_cost_psf',
--     'hard_cost_psf x vertical_share' and 'garage_in_building_rate' into uses.building alike); fn_mf_money_v2 reads
--     budget[0].rate as hard_cost_psf, but sends a plan with gsf and units only, so no garage and no fold reaches it.
select n.nspname || '.' || p.proname fn, p.prosrc ~ 'fn_plan_proforma' calls_pf, p.prosrc ~ 'garage_in_building_rate' reads_takeout,
       p.prosrc ~ $q${budget,0$q$ reads_budget0
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ~ 'fn_plan_proforma|garage_in_building_rate' order by 1;

-- ---------------------------------------------------------------------------------------------------------------------
-- B. prices before [heavy: 3 calls, owner channel, fn_plan_financials_app; the browser's function, without PostgREST]
--    For each: units, total uses, budget sum, hard cost, building, negative lines, md5 of uses and budget.
-- ---------------------------------------------------------------------------------------------------------------------

-- B1 [heavy]. 553602, the app's pricing request: the tie-out fixture's request (financialsPlan(sheet), replayed by
--     src/features/site-plan/tieout/replay; answer in tieout/__fixtures__/pricedAnswer553602.ts).
--     got: units 349, total_uses 140,299,393, budget_sum 133,444,877, hard 85,543,864, building 75,351,074,
--          sitework 10,192,788, 39 lines, one negative: line 23 "Garage inside the building rate, taken out (each garage
--          level is priced by its area)" 306,033 GSF x -45.11 = -13,805,149, input garage_in_building_rate.
--          line 1 "Building hard cost (vertical; sitework priced separately)" 306,033 GSF x 241.93 = 74,037,505.
--          uses_md5 1f5dc31595da711ad8415db5d9bdcd42, budget_md5 e1ee112a175ab8f4629fdb9d6705fe80,
--          returns_md5 85383e99f4a60d2b1413bc5356f28609.
with f as materialized (select public.fn_plan_financials_app(553602, '{"metrics":{"earthwork_cy":24212,"earthwork_cut_cy":24212,"earthwork_fill_cy":1189,"pave_sf":842,"curb_lf":49,"sidewalk_sf":30453,"water_main_lf":32,"water_service_lf":0,"hydrants":0,"sewer_main_lf":16,"sewer_lateral_lf":0,"manholes":0,"conduit_lf":0,"storm_pipe_lf":837,"inlets":9,"light_poles":11,"bioretention_cy":400,"disturbed_sf":123010,"sod_sy":1680,"silt_fence_lf":1458,"pools":1,"impervious_sf":107893,"units":310,"gsf":306033,"stories":6,"garage_levels_above":1,"garage_levels_below":1,"garage_stalls_above":157,"garage_stalls_below":196,"garage_sf_above":74797,"garage_sf_below":74797,"garage_level_height_ft":10,"site_units":310},"earthwork_pricing":"cut_and_borrow","site_takeoff":"plan","generator_version":"podium_v1"}'::jsonb, '{}'::jsonb) r),
b as (select o, l from f, jsonb_array_elements(f.r->'budget') with ordinality t(l, o))
select r->'units' units, r #> '{uses,total_uses}' total_uses, r #> '{uses,building}' building, r #> '{uses,sitework}' sitework,
 (select sum((l->>'amount')::numeric) from b) budget_sum, (select l->'qty' from b where l->>'input' = 'dev_fee_pct') hard,
 (select count(*) from b) n_lines,
 (select jsonb_agg(jsonb_build_array(o, l->>'line', l->'qty', l->'rate', l->'amount', l->>'input')) from b where (l->>'amount')::numeric < 0 or o = 1) first_and_negative,
 md5((r->'uses')::text) uses_md5, md5((r->'budget')::text) budget_md5, md5((r->'returns')::text) returns_md5 from f;

-- B2 [heavy]. 553602, the engine's stored plan (training.mf_ai_design_cache, latest, made 2026-12-10 04:43 UTC; no site
--     quantities, so priced all in).
--     got: units 349, total_uses 138,798,849, budget_sum 131,978,134, hard 84,354,249, building 84,354,248, 18 lines,
--          line 1 "Hard cost (GC contract, all in)" 306,033 x 277.28 = 84,856,739; P1 55,870 SF 5,342,848;
--          B1 74,740 SF 7,959,810; one negative: line 4, 306,033 x -45.11 = -13,805,149.
--          uses_md5 eaa2d52763bb901293dccc557aea21e2, budget_md5 63d2d2f4f9973a2c0dc013abc9ecb42d,
--          returns_md5 ca04420046c870d14ccb6274ed6e466e.
with p as (select plan from training.mf_ai_design_cache where fid = 553602 order by created_at desc limit 1),
f as materialized (select public.fn_plan_financials_app(553602, p.plan, '{}'::jsonb) r from p),
b as (select o, l from f, jsonb_array_elements(f.r->'budget') with ordinality t(l, o))
select r->'units' units, r #> '{uses,total_uses}' total_uses, r #> '{uses,building}' building,
 (select sum((l->>'amount')::numeric) from b) budget_sum, (select l->'qty' from b where l->>'input' = 'dev_fee_pct') hard,
 (select count(*) from b) n_lines,
 (select jsonb_agg(jsonb_build_array(o, l->>'line', l->'qty', l->'rate', l->'amount', l->>'input')) from b where (l->>'amount')::numeric < 0 or o = 1 or l->>'input' like 'garage%') lines,
 md5((r->'uses')::text) uses_md5, md5((r->'budget')::text) budget_md5, md5((r->'returns')::text) returns_md5 from f;

-- B3 [heavy]. 2700 Charlotte Ave (558613), the engine's stored plan (made 2026-12-10 13:19 UTC), the cold path: no
--     cached plan request from the app for this parcel; priced all in.
--     got: units 515, total_uses 189,703,929, budget_sum 175,573,321, hard 118,013,184, building 118,013,184, 18 lines,
--          line 1 "Hard cost (GC contract, all in)" 446,956 x 277.28 = 123,931,827; P1 59,940 SF 5,732,062;
--          B1 79,920 SF 8,511,480; one negative: line 4, 446,956 x -45.11 = -20,162,185.
--          uses_md5 8d81648de9245d1819ef4b28bd77d29e, budget_md5 224661a9efd0391c3dcaaea9025e3645,
--          returns_md5 62bcbabf46aed38aea4991e088c54ccc.
--     (B2 with 558613 in both places.)

-- B4 [heavy]. The fold, emulated on today's output with the patch's own expressions (no change made): 553602 app
--     request through fn_plan_proforma directly (310 homes, so its totals differ from B1, which prices 349).
--     got: hard 85,543,864, cost_ex_land 106,081,628, total 133,334,628; budget sum 133,334,627 before and after;
--          39 -> 38 lines; 0 negative after; budget[0] "Building hard cost, garage priced by level below (vertical;
--          sitework priced separately)" 306,033 GSF x 196.82 = 60,232,356 (gross 241.93 / 74,037,505); flag
--          "structured_parking_credit_folded: the building line is at 196.82 per GSF, the podium building rate 241.93
--          less 45.11 per GSF of DELUX's garage (13,805,149 taken out); ..."
--     The query is the B1 request with fn_plan_proforma in place of fn_plan_financials_app, the take-out line removed
--     and budget[0] rebuilt with the r1 block's jsonb_build_object; kept in the review notes, not repeated here.

-- ---------------------------------------------------------------------------------------------------------------------
-- C. after proposal.sql is applied, switch still off (owner channel)
-- ---------------------------------------------------------------------------------------------------------------------

-- C1. A1 again. expect: pf_md5 changed (record it), a0 1 (kept inside its replacement), a1 1 (this short fragment
--     is re-emitted in the else branch; the DO block's full anchor, with its indent, no longer matches), fold > 0, guc > 0,
--     cfg has "fold_credit": false, fin_md5 and app_md5 unchanged. A2: still 0 rows (record the md5 in RELEASES.md).
--     A3 unchanged.

-- C2 [heavy]. B1, B2, B3 again with the switch OFF. expect every value of B1-B3 identical, including the three md5s
--     per plan (the output is byte-identical when the switch is off).

-- C3 [heavy]. B1 with the switch ON for this call only.
--     expect: units 349; total_uses 140,299,393; budget_sum 133,444,877; hard 85,543,864; building 75,351,074;
--             sitework 10,192,788 (all identical to B1, to the cent); 38 lines; no negative line;
--             line 1 "Building hard cost, garage priced by level below (vertical; sitework priced separately)",
--             306,033 GSF x 196.82 = 60,232,356, input 'hard_cost_psf x vertical_share';
--             uses_md5 1f5dc31595da711ad8415db5d9bdcd42 and returns_md5 85383e99f4a60d2b1413bc5356f28609 (unchanged);
--             budget_md5 changes (one line fewer, line 1 relabelled); flags include structured_parking_credit_folded.
--     FAILS IF line 23 is still the take-out: the switch did not reach the call (sent as two statements).
with s as materialized (select set_config('mf.garage_fold', 'on', true) x),
f as materialized (select public.fn_plan_financials_app(553602, '{"metrics":{"earthwork_cy":24212,"earthwork_cut_cy":24212,"earthwork_fill_cy":1189,"pave_sf":842,"curb_lf":49,"sidewalk_sf":30453,"water_main_lf":32,"water_service_lf":0,"hydrants":0,"sewer_main_lf":16,"sewer_lateral_lf":0,"manholes":0,"conduit_lf":0,"storm_pipe_lf":837,"inlets":9,"light_poles":11,"bioretention_cy":400,"disturbed_sf":123010,"sod_sy":1680,"silt_fence_lf":1458,"pools":1,"impervious_sf":107893,"units":310,"gsf":306033,"stories":6,"garage_levels_above":1,"garage_levels_below":1,"garage_stalls_above":157,"garage_stalls_below":196,"garage_sf_above":74797,"garage_sf_below":74797,"garage_level_height_ft":10,"site_units":310},"earthwork_pricing":"cut_and_borrow","site_takeoff":"plan","generator_version":"podium_v1"}'::jsonb, '{}'::jsonb) r from s),
b as (select o, l from f, jsonb_array_elements(f.r->'budget') with ordinality t(l, o))
select r->'units' units, r #> '{uses,total_uses}' total_uses, r #> '{uses,building}' building, r #> '{uses,sitework}' sitework,
 (select sum((l->>'amount')::numeric) from b) budget_sum, (select l->'qty' from b where l->>'input' = 'dev_fee_pct') hard,
 (select count(*) from b) n_lines, (select count(*) from b where (l->>'amount')::numeric < 0) n_negative,
 (select jsonb_build_array(l->>'line', l->'qty', l->'rate', l->'amount', l->>'input') from b where o = 1) line1,
 (select jsonb_agg(x) from f, jsonb_array_elements(f.r->'flags') x where x #>> '{}' ~ 'credit_folded|credit_not_folded') fold_flags,
 md5((r->'uses')::text) uses_md5, md5((r->'returns')::text) returns_md5 from f;

-- C4 [heavy]. B2 and B3 with the switch ON for the call (the C3 form with the stored plan):
--     553602 stored: total_uses 138,798,849; budget_sum 131,978,134; hard 84,354,249; building 84,354,248; 17 lines;
--                    no negative; line 1 "Hard cost (GC contract, all in), garage priced by level below" 306,033 x 232.17
--                    = 71,051,590 (84,856,739 - 13,805,149), input 'hard_cost_psf'; uses_md5 and returns_md5 as B2.
--     558613 stored: total_uses 189,703,929; budget_sum 175,573,321; hard 118,013,184; building 118,013,184; 17 lines;
--                    no negative; line 1 446,956 x 232.17 = 103,769,642 (123,931,827 - 20,162,185); md5s as B3.
--     Homes 349 / 515 unchanged.
with s as materialized (select set_config('mf.garage_fold', 'on', true) x),
p as (select plan from training.mf_ai_design_cache where fid = 553602 order by created_at desc limit 1),
f as materialized (select public.fn_plan_financials_app(553602, p.plan, '{}'::jsonb) r from p, s),
b as (select o, l from f, jsonb_array_elements(f.r->'budget') with ordinality t(l, o))
select r->'units' units, r #> '{uses,total_uses}' total_uses, r #> '{uses,building}' building,
 (select sum((l->>'amount')::numeric) from b) budget_sum, (select l->'qty' from b where l->>'input' = 'dev_fee_pct') hard,
 (select count(*) from b) n_lines, (select count(*) from b where (l->>'amount')::numeric < 0) n_negative,
 (select jsonb_build_array(l->>'line', l->'qty', l->'rate', l->'amount', l->>'input') from b where o = 1) line1,
 md5((r->'uses')::text) uses_md5, md5((r->'returns')::text) returns_md5 from f;

-- C5 [heavy]. a plan with no garage (any garden plan, e.g. the stored plan of a mf_frontage_v2 parcel such as 408061)
--     and a garden-rate plan that sends a garage (eng-garage-cost tests.sql C8): switch on for the call. expect no
--     fold flag, output identical to the switch-off call (no take-out exists to fold).

-- C6 [heavy]. the owner-channel detail, switch on: fn_plan_financials(553602, <B1 request>, '{}') ->'budget'->0
--     expect keys gross_rate 241.93, gross_amount 74,037,505, garage_taken_out {qty 306033, rate 45.11,
--     amount 13,805,149}, note "DELUX's garage ($45.11 per GSF) is taken out of the podium building rate ($241.93 per
--     GSF), and each garage level is priced by its area on its own line, so the garage is counted once".
--     fn_plan_financials_app drops these keys (it ships line, qty, qty_unit, rate, amount, input): check that D2 does
--     not carry them.

-- ---------------------------------------------------------------------------------------------------------------------
-- D. through PostgREST as anon, switch still OFF (the browser's path: authenticator, safeupdate, anon grants)
--    The guc cannot be set over PostgREST, so the switch-on case through the API is section E, after the row flips.
-- ---------------------------------------------------------------------------------------------------------------------
-- select extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '100000');
-- D1. B1 through the API. expect HTTP 200, the B1 values (total_uses 140,299,393, budget 133,444,877, hard
--     85,543,864, building 75,351,074, homes 349), the take-out line still present (switch off).
-- with h as (select * from extensions.http(('POST', '<project url>/rest/v1/rpc/fn_plan_financials_app',
--     array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--     'application/json', jsonb_build_object('p_ogc_fid', 553602, 'p_plan', '<B1 request>'::jsonb, 'p_opt', '{}'::jsonb)::text)::extensions.http_request)),
-- r as (select status, content::jsonb j from h)
-- select status, j->'units', j #> '{uses,total_uses}', j #> '{uses,building}',
--        (select sum((l->>'amount')::numeric) from jsonb_array_elements(j->'budget') l) budget_sum,
--        (select count(*) from jsonb_array_elements(j->'budget') l where (l->>'amount')::numeric < 0) n_negative from r;
-- D2. B2 and B3 the same way, with p_plan = the stored plan (select plan from training.mf_ai_design_cache where
--     fid = 553602 / 558613 order by created_at desc limit 1). expect 200 and the B2 / B3 values.

-- ---------------------------------------------------------------------------------------------------------------------
-- E. after the switch is turned on (migration mf_garage_fold_on_2026_12_11), through PostgREST as anon
-- ---------------------------------------------------------------------------------------------------------------------
-- E1. D1 again. expect HTTP 200; total_uses 140,299,393; budget_sum 133,444,877; hard 85,543,864 (qty of the
--     Developer fee line); building 75,351,074; homes 349; n_negative 0; 38 lines; line 1 "Building hard cost, garage
--     priced by level below (vertical; sitework priced separately)" 306,033 GSF x 196.82 = 60,232,356.
-- E2. D2 again (553602 stored, 558613 stored, the cold path). expect 200; 138,798,849 / 131,978,134 / 349 and
--     189,703,929 / 175,573,321 / 515; n_negative 0; 17 lines each; line 1 at 232.17 per GSF.
-- E3. on the live site (optimizer-omega-three.vercel.app), 1023 21st Ave N, Financials tab: the budget shows the
--     building line at $196.82 / GSF, the two garage levels, the basement dig, no negative line, total uses
--     $140,299,393; the same with the app's fold helper (it finds no negative line and returns the budget unchanged).
-- E4. A1, A3 again; select count(*) from training.fn_engine_drift();  expect 0.
--
-- Negative lines across the pro forma's outputs after the flip: none from the garage. The other places a budget line
-- can go negative (proposal.md, section 4) need input a browser sends out of range, and are not changed here.
