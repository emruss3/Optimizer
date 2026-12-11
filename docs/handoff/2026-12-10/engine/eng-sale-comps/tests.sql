-- =====================================================================================================================
-- tests.sql - LIVE-3, for-sale homes priced by product and size. All statements are SELECTs (section B3 names one
-- UPDATE of the switch, written as a comment). Values in "got" were measured on 2026-12-10. The search window rolls
-- with current_date (12 months back), so a later day can move a count or a median slightly.
-- Run one statement per call: a multi-statement call returns only the last result.
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------------------------------
-- A. BEFORE (nothing applied)
-- ---------------------------------------------------------------------------------------------------------------------

-- A1. Sources the patch was written against, and nothing of it present yet.
--     got: 3b6840c967f246ca318f49170d8ebd0c | e0a62437650cc499e20f30f8ae868ae2 | abb5af617282b2127db4361ad6c75065 | already = null | cfg_row = 0
select md5(pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure)) proforma,
       md5(pg_get_functiondef('public.fn_plan_financials(integer,jsonb,jsonb)'::regprocedure)) financials,
       md5(pg_get_functiondef('public.fn_new_home_comps(integer,jsonb)'::regprocedure)) comps,
       (select jsonb_agg(p.oid::regprocedure::text) from pg_proc p where p.proname in ('fn_new_home_product','fn_new_home_price_by_product') or p.prosrc like '%sale_price_by_product%') already,
       (select count(*) from training.ai_config where key = 'sale_price_by_product') cfg_row;

-- A2. Engine drift. got: no rows.
select * from training.fn_engine_drift();

-- A3. The price the engine gives today (two engine calls, 0.08 s each when re-run in review; per-lot site work, land forced to 0 so no land search).
--     got Bowfield: price_psf 214, n_sales 42, sellable_sf 103680, gdv 22187434
--                   flag "price_from_new_home_sales: 42 recorded new-home sales, 2 mi, 12 months (less dense area), latest 2026-10-29. Untrended"
--     got Ponder:   price_psf 267, n_sales 18, sellable_sf 82560, gdv 22043520
--                   flag "price_from_new_home_sales: 18 recorded new-home sales, 1 mi, 12 months (dense area), latest 2026-10-28. Untrended"
select public.fn_plan_proforma(682644, '{"product":"sfd","lots":34,"home_sf":3049.4}'::jsonb, '{"land_price":0}'::jsonb) -> 'revenue' bowfield,
       public.fn_plan_proforma(659461, '{"product":"th","n_homes":40,"home_sf":2064}'::jsonb, '{"land_price":0}'::jsonb) -> 'revenue' ponder;

-- A4. What the sales near 4701 Bowfield Dr are, by product, radius and window (the diagnosis).
--     got (radius mi, months, product: n, median sq ft, median $/sq ft, n within 25% of 3,049 sq ft, their median $/sq ft)
--       2, 12, attached: 42, 1740, 214, 0, -          <- what the engine uses today; detached: none
--       3, 12, detached: 10, 1947, 248, 0, -          3, 12, attached: 48, 1740, 222, 1, 235
--       4, 12, detached: 107, 2195, 216, 39, 179      4, 12, attached: 85, 1787, 235, 11, 332
--       1 or 2, 18 or 24, detached: 3                 4, 24, detached: 182, 2067, 216, 54, 183
--     largest detached sale in 4 mi / 12 months: 3,417 sq ft; highest price $749,000
with s as (select v.*, 3958.8 * 2 * asin(sqrt(power(sin(radians(v.lat::float8 - 36.067024) / 2), 2) + cos(radians(36.067024)) * cos(radians(v.lat::float8)) * power(sin(radians(v.lon::float8 + 86.670005) / 2), 2))) dist,
             case when structure_type = 'SINGLE FAMILY' and feature_type in ('Lot','Acreage Tract','Other') then 'detached'
                  when feature_type = 'Multistory Cond' then 'other'
                  when structure_type in ('TOWNHOME','DUPLEX','R1 DUPLEX') or feature_type = 'Condo' then 'attached' else 'other' end prod
             from cost.mv_new_home_sale v where v.price_psf between 50 and 2000 and v.lat between 35.9 and 36.25 and v.lon between -86.9 and -86.45)
select r, m, prod, count(*) n, round(min(finished_sf)) sf_min, round(percentile_cont(0.5) within group (order by finished_sf)) sf_median, round(max(finished_sf)) sf_max,
       round(percentile_cont(0.5) within group (order by price_psf)) psf_median, round(percentile_cont(0.5) within group (order by sale_price)) price_median, round(max(sale_price)) price_max,
       count(*) filter (where finished_sf between 3049 * 0.75 and 3049 * 1.25) n_in_band,
       round((percentile_cont(0.5) within group (order by price_psf) filter (where finished_sf between 3049 * 0.75 and 3049 * 1.25))::numeric) psf_median_in_band
from s, (values (1),(2),(3),(4)) rr(r), (values (12),(18),(24)) mm(m)
where dist <= r and sale_date >= current_date - make_interval(months => m) group by 1, 2, 3 order by 2, 1, 3;

-- A5. Size elasticity of the sale price (ln price on ln heated sq ft, within zip code, last 24 months, shared deeds out).
--     got: detached n 1447, slope 0.749, r2 0.396 | attached n 1083, slope 0.873, r2 0.497
--     (pooled across zip codes the slopes read 1.395 and 1.344: dearer areas build larger homes; not used.)
--     (detached within 4 mi of Bowfield only: slope 0.349, n 174: bigger homes there sell for little more.)
with b as (select v.*, case when structure_type = 'SINGLE FAMILY' and feature_type in ('Lot','Acreage Tract','Other') then 'detached'
                            when feature_type = 'Multistory Cond' then 'other'
                            when structure_type in ('TOWNHOME','DUPLEX','R1 DUPLEX') or feature_type = 'Condo' then 'attached' else 'other' end prod,
                  count(*) over (partition by jurisdiction, sale_date, sale_price) same_deed
             from cost.mv_new_home_sale v where price_psf between 50 and 2000 and finished_sf > 0),
d as (select prod, ln(sale_price) - avg(ln(sale_price)) over (partition by prod, zip) ly, ln(finished_sf) - avg(ln(finished_sf)) over (partition by prod, zip) lx
        from b where sale_date >= current_date - interval '24 months' and same_deed < 3)
select prod, count(*) n, round(regr_slope(ly, lx)::numeric, 3) slope, round(regr_r2(ly, lx)::numeric, 3) r2 from d where prod <> 'other' group by 1;

-- A6. Shared-deed sales in the last 12 months (same price, same day, 3 or more parcels).
--     got: detached 40 of 727 | attached 54 of 690. At Bowfield 11 of the 42 attached comps: six at $600,000 on 2026-10-01
--     and five at $500,000 on 2026-09-18, all on Poplar Loop.
with b as (select case when structure_type = 'SINGLE FAMILY' and feature_type in ('Lot','Acreage Tract','Other') then 'detached'
                       when feature_type = 'Multistory Cond' then 'other'
                       when structure_type in ('TOWNHOME','DUPLEX','R1 DUPLEX') or feature_type = 'Condo' then 'attached' else 'other' end prod,
                  sale_date, count(*) over (partition by jurisdiction, sale_date, sale_price) same_deed
             from cost.mv_new_home_sale where price_psf between 50 and 2000)
select prod, count(*) n, count(*) filter (where same_deed >= 3) shared_deed from b where sale_date >= current_date - interval '12 months' group by 1;

-- A7. (added in review) Whole outputs, as md5, to prove "switch off = nothing changes". Measured 2026-12-10; the
--     search window rolls daily, so take these again on the day of applying, BEFORE applying. Each call ran in
--     under 0.25 s. One statement per call.
--     got Bowfield detached:        3ecedab3819ede5c0a02464283175b9a
select md5(public.fn_plan_proforma(682644, '{"product":"sfd","lots":34,"home_sf":3049.4}'::jsonb, '{"land_price":0}'::jsonb)::text);
--     got 335 Carp Ct (fid 307790), 20 townhomes at 1,700 sq ft: 3c5800e7d22f0d798ab21399faaeb372
--         revenue price_psf 175, n_sales 36, gdv 5950000; flag "price_from_new_home_sales: 36 recorded new-home sales, 1 mi, 12 months (less dense area) ..."
--         This is the FALLBACK parcel: 36 new-home sales within 1 mi, but only 6 attached within 4 mi in 18 months.
select md5(public.fn_plan_proforma(307790, '{"product":"th","n_homes":20,"home_sf":1700}'::jsonb, '{"land_price":0}'::jsonb)::text);
--     got apartments on 468 Ponder Pl (must never change): 92921fa2a297860e6cb543a176608849 (price_psf 94, n_sales 2, gdv 9588000)
select md5(public.fn_plan_proforma(659461, '{"product":"mf_garden","metrics":{"gsf":120000,"units":120}}'::jsonb, '{"land_price":0}'::jsonb)::text);
--     got comps list for Bowfield, no options: head 39fe7e270cc8f6f7cab9220382edb80f | comps c897a8d032728b8888526db2713d8ed9 | n 42, radius 2, 42 listed
--     (the new keys are stripped so the same statement gives the same two md5s after applying with the switch off)
select md5(((j - 'comps') - 'product' - 'price_by_size' - 'price_basis' - 'price_fallback' - 'shared_deed_left_out')::text) head,
       md5((select jsonb_agg((c - 'product') order by c->>'address', c->>'sale_date') from jsonb_array_elements(j->'comps') c)::text) comps
from (select public.fn_new_home_comps(682644) j) q;

-- ---------------------------------------------------------------------------------------------------------------------
-- B. AFTER proposal.sql is applied
-- ---------------------------------------------------------------------------------------------------------------------

-- B0. (added in review) The three functions are exactly the reviewed text. Simulated read-only on 2026-12-10 by applying
--     the 12 replacements to the live source (every anchor counted once, in order):
--     expected proforma d6e62a2c20bda1fce7b8b4e3ebc3b8dd | financials 433d07424be77908f57a9c10cb919498 | comps 844956e559d097989a0dad96912c5722
--     expected anon_can_run both false; dense_then_widen false; on false
select md5(pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure)) proforma,
       md5(pg_get_functiondef('public.fn_plan_financials(integer,jsonb,jsonb)'::regprocedure)) financials,
       md5(pg_get_functiondef('public.fn_new_home_comps(integer,jsonb)'::regprocedure)) comps,
       has_function_privilege('anon', 'cost.fn_new_home_price_by_product(numeric,numeric,text,jsonb,text)', 'execute') anon_can_run_price,
       has_function_privilege('anon', 'cost.fn_new_home_product(text,text)', 'execute') anon_can_run_product,
       (select value - 'size_elasticity' from training.ai_config where key = 'sale_price_by_product') cfg;

-- B0b. Switch off: the four A7 statements must return the same md5s as they did before applying. This is the test
--      that a wrong patch cannot pass; B1 alone compares four numbers.

-- B1. Switch still off: A3 must return the same four numbers (214 / 42 / 22187434 and 267 / 18 / 22043520) with no
--     price_by_plan key. Re-run A3.

-- B2. The new function on its own (it reads the parameters, not the switch, so it can be read before turning on).
--     got, from the same body run as an anonymous block on 2026-12-10:
--       n 99, search "4 mi, 12 months, new detached homes only (less dense area)", price_psf p25/p50/p75 187/211/242,
--       finished_sf min/p50/max 1440/2195/3417, price p50 450975, max 749000, latest_sale 2026-10-29
--       prices: 1364 -> 340452 ($250, nearest sizes, 10 used, outside_comp_sizes true)
--               1670 -> 402555 ($241, size band, 45)      2291 -> 469058 ($205, size band, 86)
--               2884 -> 516094 ($179, size band, 51)      3309 -> 549758 ($166, size band, 31)
--               4683 -> 738291 ($158, nearest sizes, 10 used 2,710 to 3,417 sq ft, outside_comp_sizes true)
--               3049.4 -> 518708 ($170, size band, 36)
select cost.fn_new_home_price_by_product(36.067024, -86.670005, 'sfd', '[1364,1670,2291,2884,3309,4683,3049.4]'::jsonb);
--     got: n 31 at 2 mi / 12 months (11 shared-deed sales left out of 42), price_psf p50 195; 1740 -> 287190, 2064 -> 327309
select cost.fn_new_home_price_by_product(36.067024, -86.670005, 'th', '[1740,2064]'::jsonb);
--     468 Ponder Pl. got attached: n 14 at 1 mi / 12 months, price_psf p50 267; 2064 -> 544832 (size band, 10), 1600 -> 436566, 2400 -> 619486
--     expected detached, as inserted (dense_then_widen false): available false, "4 recorded sales of new detached
--     homes within 1 mi in 18 months; 10 are needed".
--     (with dense_then_widen true the author got: n 18 at 2 mi / 18 months, step dense_area_longer_window_wider_radius; 2300 -> 632621, nearest sizes)
select cost.fn_new_home_price_by_product(p.lat::numeric, p.lon::numeric, 'th', '[2064,1600,2400]'::jsonb) attached,
       cost.fn_new_home_price_by_product(p.lat::numeric, p.lon::numeric, 'sfd', '[2300]'::jsonb) detached
from public.parcels p where p.ogc_fid = 659461;

-- B3. Turn the switch on (the main session's own statement, not part of this file's reads):
--       update training.ai_config set value = jsonb_set(value, '{on}', 'true'::jsonb) where key = 'sale_price_by_product';
--     then:
--     expected Bowfield, one blended size: price_psf 170.101659, n_sales 99, gdv 17636072,
--              price_by_plan = [{design "All homes", homes 34, heated_sf 3049.4, price 518708, price_psf 170, basis "size band"}]
--     expected Ponder: price 544832 a home, n_sales 14, gdv 21793280 (price_psf 263.97)
select public.fn_plan_proforma(682644, '{"product":"sfd","lots":34,"home_sf":3049.4}'::jsonb, '{"land_price":0}'::jsonb) -> 'revenue' bowfield,
       public.fn_plan_proforma(659461, '{"product":"th","n_homes":40,"home_sf":2064}'::jsonb, '{"land_price":0}'::jsonb) -> 'revenue' ponder;

--     expected Bowfield with the house plans the app drew (audit: 8 + 2 + 6 + 8 + 9 homes and 1 lot on an allowance):
--       gdv 18342243, price_psf 176.912749, six price_by_plan rows (340452, 402555, 469058, 516094, 549758, 738291),
--       flags "price_from_new_home_sales: 99 recorded sales, 4 mi, 12 months, new detached homes only (less dense area),
--       latest 2026-10-29. Untrended. Priced by product and home size" and home_size_outside_the_sales (1440 to 3417 sq ft)
select j -> 'revenue' revenue, (select jsonb_agg(x) from jsonb_array_elements(j -> 'flags') x where x #>> '{}' ~ 'price_from|home_size|home_mix|too_few') flags
from (select public.fn_plan_proforma(682644, '{"product":"sfd","lots":34,"home_sf":3049.4,"home_mix":[
  {"design":"Compact Terrace","heated_sf":1364,"homes":2},{"design":"Allowance","heated_sf":1670,"homes":1},
  {"design":"Station Creek","heated_sf":2291,"homes":8},{"design":"Dogwood Craftsman","heated_sf":2884,"homes":8},
  {"design":"Gladeview Colonial","heated_sf":3309,"homes":9},{"design":"Belmont Terrace","heated_sf":4683,"homes":6}]}'::jsonb, '{"land_price":0}'::jsonb) j) q;

--     a mix that does not add up (33 homes) must fall back to one size with the flag home_mix_not_used: expected gdv 17636072
select j #> '{revenue,gdv}' gdv, (select jsonb_agg(x) from jsonb_array_elements(j -> 'flags') x where x #>> '{}' ~ 'home_mix') flags
from (select public.fn_plan_proforma(682644, '{"product":"sfd","lots":34,"home_sf":3049.4,"home_mix":[{"design":"Station Creek","heated_sf":2291,"homes":33}]}'::jsonb, '{"land_price":0}'::jsonb) j) q;

--     a caller price still wins: expected price_psf 250, gdv 25919900, no price_by_plan
select public.fn_plan_proforma(682644, '{"product":"sfd","lots":34,"home_sf":3049.4}'::jsonb, '{"land_price":0,"price_psf":250}'::jsonb) -> 'revenue';

--     (added in review) text where a number belongs must not raise: expected gdv 17636072 and the flag home_mix_not_used
select j #> '{revenue,gdv}' gdv, (select jsonb_agg(x) from jsonb_array_elements(j -> 'flags') x where x #>> '{}' ~ 'home_mix') flags
from (select public.fn_plan_proforma(682644, '{"product":"sfd","lots":34,"home_sf":3049.4,"home_mix":[{"design":"Station Creek","heated_sf":"2,291","homes":34}]}'::jsonb, '{"land_price":0}'::jsonb) j) q;

--     (added in review) THE FALLBACK. 335 Carp Ct (fid 307790) has too few attached sales: the price must be today's.
--     expected: price_psf 175, n_sales 36, gdv 5950000 (the A7 values), no price_by_plan, and BOTH flags
--       "too_few_new_home_sales_of_this_product: 6 recorded sales of new attached homes within 4 mi in 12 months; 10 are needed. Price falls back ..."
--       (6 measured in review at both 12 and 18 months) and "price_from_new_home_sales: 36 recorded new-home sales, 1 mi, 12 months (less dense area) ..."
select j -> 'revenue' revenue, (select jsonb_agg(x) from jsonb_array_elements(j -> 'flags') x where x #>> '{}' ~ 'price_from|too_few') flags
from (select public.fn_plan_proforma(307790, '{"product":"th","n_homes":20,"home_sf":1700}'::jsonb, '{"land_price":0}'::jsonb) j) q;

--     apartments are untouched, switch on: the A7 apartment statement must still return 92921fa2a297860e6cb543a176608849
--     (same day; fn_mf_money_v2 is the other reader of fn_plan_proforma and passes a multifamily product only).

-- B4. The comps the screen lists. expected with product: n 99 (a shared deed at the edge of the search can move it by one or two), radius_mi 4, every comp product "sfd", price_by_size as B2.
--     expected without options: n 42, radius_mi 2, the same 42 rows as today, each with product "th".
select j - 'comps' head, jsonb_array_length(j -> 'comps') listed, (select jsonb_agg(distinct c ->> 'product') from jsonb_array_elements(j -> 'comps') c) products
from (select public.fn_new_home_comps(682644, '{"product":"sfd","sizes":[2291,3309]}'::jsonb) j) q;
select j - 'comps' head, jsonb_array_length(j -> 'comps') listed, (select jsonb_agg(distinct c ->> 'product') from jsonb_array_elements(j -> 'comps') c) products
from (select public.fn_new_home_comps(682644) j) q;
--     (added in review) the list follows the price when it falls back: expected product null, price_fallback
--     "... recorded sales of new attached homes within 4 mi in 12 months; 10 are needed", n 36, radius_mi 1, products of both kinds
select j - 'comps' head, jsonb_array_length(j -> 'comps') listed, (select jsonb_agg(distinct c ->> 'product') from jsonb_array_elements(j -> 'comps') c) products
from (select public.fn_new_home_comps(307790, '{"product":"th","sizes":[1700]}'::jsonb) j) q;

-- ---------------------------------------------------------------------------------------------------------------------
-- C. As the browser calls it (skill section 7): through PostgREST with the anon key, before recording the release.
--    fn_plan_financials_app with a home_mix in p_plan must return revenue.price_by_plan; fn_new_home_comps with
--    p_opt {"product":"sfd"} must return 200. Take the URL and anon key from the Supabase tools; do not print the key.
-- ---------------------------------------------------------------------------------------------------------------------
-- select status, left(content, 400) from extensions.http(('POST', '<project url>/rest/v1/rpc/fn_new_home_comps',
--   array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--   'application/json', '{"p_ogc_fid":682644,"p_opt":{"product":"sfd","sizes":[2291,3309]}}')::extensions.http_request);
-- select status, left(content, 400) from extensions.http(('POST', '<project url>/rest/v1/rpc/fn_plan_financials_app',
--   array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--   'application/json', '{"p_ogc_fid":682644,"p_plan":{"product":"sfd","lots":34,"home_sf":3049.4,"home_mix":[{"design":"Station Creek","heated_sf":2291,"homes":34}]},"p_opt":{}}')::extensions.http_request);

-- D. After turning on: select training.fn_engine_record_release('sale_price_by_product_2026-12-10');
--    then, in a separate call: select * from training.fn_engine_drift();   -- expected: no rows
