-- =====================================================================================================================
-- proforma_garage_levels  (site audit 2026-12-10, items LIVE-4 and NUM-4)            PROPOSAL - NOT APPLIED
--
-- WHAT CHANGES
--   1. training.ai_config gets one row, key 'mf_garage_cost', enabled = false. Nothing changes until it is turned on
--      (or until one transaction sets  set_config('mf.garage_cost', 'on', true)  to try it).
--   2. public.fn_plan_proforma (apartment branch only), when the parameter is on and the plan has garage levels:
--        a. one budget line per garage level, above-grade levels first (P1, P2 ...) then below grade (B1 ...):
--           qty = that level's garage floor area in SF, rate = $ / SF of garage from the parameter
--           (above_grade_psf, below_grade_psf; a caller may pass overrides.garage_above_psf / garage_below_psf).
--           The first `levels_in_building_rate` levels are shown with amount 0 and the words "inside the building
--           rate": the podium $ / GSF is an all-in contract that already built its own garage.
--           A level outside the rate with no rate loaded is shown with amount 0 and flagged
--           structured_parking_unpriced, so it is seen and not silently free.
--        b. when the site is priced from the plan (site_takeoff = 'plan'; the building then carries only the vertical
--           share of the rate, so the contract's excavation is no longer in it): the below-grade levels' volume
--           (SF x level height / 27) as its own excavation line at the cost set's excavation rate, and its export by
--           the truckload at the cost set's haul rate. When the plan is priced all-in, no line: flagged as inside the
--           all-in rate.
--      Quantities come from the plan the caller sends:
--        app plans      metrics.garage_levels_above / garage_levels_below / garage_sf_above / garage_sf_below /
--                       garage_stalls_above / garage_stalls_below (optional: garage_level_height_ft, basement_cut_cy)
--        engine plans   buildings[].podium_levels, parking.ground_level_stalls, parking.levels_below_grade,
--                       parking.stalls_per_level (podium_v1); parking.garage.levels / area_sqft / stalls (wrap_v1);
--                       area = stalls x mf_podium.garage_sf_per_stall where no area is sent
--   3. public.fn_plan_financials: the three new line inputs (garage_above_psf, garage_below_psf,
--      garage_in_building_rate) join the building bucket of the cash flow. Without this a new garage line would be in
--      the budget and missing from uses, debt and returns (the cash flow only spends lines whose input it knows).
--      Inert while no such line exists. The excavation and haul lines use the existing 'site:' inputs and need nothing.
--
-- WHAT WAS MEASURED (read-only, 2026-12-10; the queries are in tests.sql)
--   fn_plan_proforma md5 3b6840c967f246ca318f49170d8ebd0c (21,131 chars), fn_plan_financials md5
--   e0a62437650cc499e20f30f8ae868ae2 (21,745 chars); each anchor below found exactly once; fn_engine_drift() empty.
--   1023 21st Ave N (fid 553602), the plan as the live app sent it: budget lines $124,879,103, uses $131,537,902,
--   sitework $4,540,739 (matches the audit to the dollar). Surface-lot lines in it: $498,791.
--   Same plan with the surface-lot quantities the app should send (app fix, not this patch): budget $124,246,834,
--   uses $130,891,186, sitework $4,026,583.
--   Same again with the B1 level's excavation (74,798 SF x 10 ft = 27,703 CY), emulated by adding it to the cut the
--   plan sends: + $893,422 excavation + $1,154,500 export (2,309 loads); budget $126,765,210, uses $133,467,104.
--   With this patch on and no garage rate loaded, 553602 comes to those two totals within about $2 (the patch prices
--   27,702.96 CY unrounded, so its excavation line reads $893,421; it shows the amounts on their own lines). NOT measured: the patched functions themselves (nothing was
--   created); a garage structure rate (the cost set has none).
--
-- REVIEWED 2026-12-10 (independent review, read-only; nothing applied). Live fingerprints and the three anchors
--   re-checked: same md5s, each anchor exactly once, no mf_garage_cost row, no carriage returns in either source.
--   Changed in review: (1) levels_in_building_rate applies only to the podium product (a garden-rate plan that sends a
--   garage would otherwise have read "inside the building rate" for a garage the garden rate never built);
--   (2) level counts, stalls and areas are clamped at zero; (3) the basement lines carry the cost set's source;
--   (4) the all-in flag no longer asserts the source project had a basement. The plpgsql block is STILL UNCOMPILED:
--   plpgsql does not parse the expressions inside "if g_on" until they run, so the flag-off tests (C2) cannot find an
--   error in them. C3 and C5 (guc on) must pass before the release is recorded.
--
-- APPLY ORDER: this file as one migration; then tests.sql section C. Flag stays off.
-- =====================================================================================================================

-- 1. the parameter, OFF
insert into training.ai_config (key, value, source)
select 'mf_garage_cost',
       jsonb_build_object(
         'enabled', false,
         'levels_in_building_rate', 1,
         'above_grade_psf', null,
         'below_grade_psf', null,
         'level_height_ft', 10,
         'excavate', true),
       'Site audit 2026-12-10, LIVE-4 (owner: "They should all tie out together"). enabled false until measured. '
       || 'levels_in_building_rate 1: the podium rate (cost input MF-01, an all-in GC contract for wood frame over a podium garage) already built one garage; '
       || 'ASSUMED to be one level, to be confirmed from that project''s drawings (its garage levels, area and stall count are not in the cost set). '
       || 'above_grade_psf / below_grade_psf: $ per SF of garage floor for levels beyond those; NO SOURCE in the cost set yet, left null (a level without a rate is shown at $0 and flagged). '
       || 'level_height_ft 10: floor-to-floor of a garage level as the app draws it (parkingFacility.ts LEVEL_H_FT) and as the audit measured (55,874 SF x 10 ft = about 20,700 CY). '
       || 'excavate true: below-grade levels add SF x height / 27 CY at site:excavation_cy and export at site:haul_off_load when sitework is priced from the plan. '
       || 'Excludes rock, shoring, dewatering and waterproofing (no price source).'
where not exists (select 1 from training.ai_config where key = 'mf_garage_cost');

-- 2. the two functions
do $patch$
declare
  src text; a text; n int;
  -- ---- fn_plan_proforma -------------------------------------------------------------------------------------------
  a_decl text := 'borrow_rate numeric; haul_load numeric; haul_cy numeric; haul_loads numeric;';
  r_decl text := 'borrow_rate numeric; haul_load numeric; haul_cy numeric; haul_loads numeric;
  -- structured parking (proforma_garage_levels): the garage levels the plan carries, as budget lines
  gc jsonb; g_src text; g_on boolean; g_sfps numeric; g_lv_a int; g_lv_b int; g_st_a numeric; g_st_b numeric; g_sf_a numeric; g_sf_b numeric;
  g_in int; g_i int; g_qty numeric; g_stl numeric; g_lbl text; g_key text; g_rate numeric; g_h numeric; g_cy numeric; g_sa jsonb; g_unpriced numeric := 0;';
  a_fee text := $x$    lines := lines || jsonb_build_object('line','Developer fee','qty',round(hard),$x$;
  r_fee text := $x$    -- structured parking (site audit 2026-12-10, LIVE-4; release proforma_garage_levels). Off unless training.ai_config
    -- mf_garage_cost.enabled, or guc mf.garage_cost = 'on' for one transaction. A garage level is a line (SF of garage x
    -- $ / SF); the levels the all-in podium contract already built are shown inside the building rate; a below-grade
    -- level adds its excavation and export when the site is priced from the plan.
    select c.value, c.source into gc, g_src from training.ai_config c where c.key = 'mf_garage_cost';
    gc := coalesce(gc, '{}'::jsonb);
    g_on := case nullif(current_setting('mf.garage_cost', true), '') when 'on' then true when 'off' then false
                 else coalesce((gc->>'enabled')::boolean, false) end;
    if g_on then
      g_sfps := coalesce(nullif(p_plan #>> '{parking,garage,sf_per_stall}', '')::numeric,
                         ((select c.value from training.ai_config c where c.key = 'mf_podium')->>'garage_sf_per_stall')::numeric);
      g_lv_b := greatest(coalesce(nullif(p_plan #>> '{metrics,garage_levels_below}', '')::numeric, nullif(p_plan #>> '{parking,levels_below_grade}', '')::numeric, 0), 0)::int;
      g_lv_a := greatest(coalesce(nullif(p_plan #>> '{metrics,garage_levels_above}', '')::numeric,
                         (select max(nullif(b->>'podium_levels', '')::numeric)
                            from jsonb_array_elements(case when jsonb_typeof(p_plan->'buildings') = 'array' then p_plan->'buildings' else '[]'::jsonb end) b),
                         nullif(p_plan #>> '{parking,garage,levels}', '')::numeric,
                         case when coalesce(nullif(p_plan #>> '{parking,ground_level_stalls}', '')::numeric, 0) > 0 then 1 end, 0), 0)::int;
      g_st_a := coalesce(nullif(p_plan #>> '{metrics,garage_stalls_above}', '')::numeric, nullif(p_plan #>> '{parking,ground_level_stalls}', '')::numeric,
                         nullif(p_plan #>> '{parking,garage,stalls}', '')::numeric, 0);
      g_st_b := coalesce(nullif(p_plan #>> '{metrics,garage_stalls_below}', '')::numeric, g_lv_b * nullif(p_plan #>> '{parking,stalls_per_level}', '')::numeric, 0);
      g_sf_a := coalesce(nullif(p_plan #>> '{metrics,garage_sf_above}', '')::numeric,
                         nullif(p_plan #>> '{parking,garage,levels}', '')::numeric * nullif(p_plan #>> '{parking,garage,area_sqft}', '')::numeric,
                         g_st_a * g_sfps, 0);
      g_sf_b := coalesce(nullif(p_plan #>> '{metrics,garage_sf_below}', '')::numeric, g_st_b * g_sfps, 0);
      -- a browser can send anything: no negative level, stall or area reaches the lines (review 2026-12-10)
      g_st_a := greatest(g_st_a, 0); g_st_b := greatest(g_st_b, 0); g_sf_a := greatest(g_sf_a, 0); g_sf_b := greatest(g_sf_b, 0);
      if g_lv_a = 0 and g_sf_a > 0 then g_lv_a := 1; end if;
      if g_lv_b = 0 and g_sf_b > 0 then g_lv_b := 1; end if;
      -- only the podium contract rate built a garage; the garden rate has none, so on a garden-rate plan no level is
      -- "inside the building rate" (review 2026-12-10)
      g_in := case when v_product = 'mf_podium' then greatest(coalesce((gc->>'levels_in_building_rate')::numeric, 0), 0)::int else 0 end;
      for g_i in 1..(g_lv_a + g_lv_b) loop
        if g_i <= g_lv_a then
          g_qty := g_sf_a / g_lv_a; g_stl := g_st_a / g_lv_a; g_lbl := 'P' || g_i || ', above grade'; g_key := 'garage_above_psf';
          g_rate := coalesce(nullif(p_opt #>> '{overrides,garage_above_psf}', '')::numeric, nullif(gc->>'above_grade_psf', '')::numeric);
        else
          g_qty := g_sf_b / g_lv_b; g_stl := g_st_b / g_lv_b; g_lbl := 'B' || (g_i - g_lv_a) || ', below grade'; g_key := 'garage_below_psf';
          g_rate := coalesce(nullif(p_opt #>> '{overrides,garage_below_psf}', '')::numeric, nullif(gc->>'below_grade_psf', '')::numeric);
        end if;
        if g_qty <= 0 then continue; end if;
        if g_i <= g_in then
          lines := lines || jsonb_build_object('line', format('Structured parking, level %s (%s stalls): inside the building rate', g_lbl, round(g_stl)),
            'qty', round(g_qty), 'qty_unit', 'SF garage', 'amount', 0, 'input', 'garage_in_building_rate', 'source', g_src);
        elsif g_rate is null then
          lines := lines || jsonb_build_object('line', format('Structured parking, level %s (%s stalls): no rate loaded', g_lbl, round(g_stl)),
            'qty', round(g_qty), 'qty_unit', 'SF garage', 'amount', 0, 'input', g_key, 'source', g_src);
          g_unpriced := g_unpriced + g_qty;
        else
          lines := lines || jsonb_build_object('line', format('Structured parking, level %s (%s stalls)', g_lbl, round(g_stl)),
            'qty', round(g_qty), 'qty_unit', 'SF garage', 'rate', round(g_rate, 2), 'amount', round(g_qty * g_rate), 'input', g_key,
            'source', case when p_opt #>> array['overrides', g_key] is not null then 'caller override' else g_src end, 'proxy', true);
          hard := hard + g_qty * g_rate;
        end if;
      end loop;
      if g_lv_a + g_lv_b > 0 then
        flags := flags || to_jsonb(format('structured_parking: %s level(s) above grade (%s SF, %s stalls), %s below (%s SF, %s stalls); the building rate carries the first %s',
          g_lv_a, round(g_sf_a), round(g_st_a), g_lv_b, round(g_sf_b), round(g_st_b), g_in)::text);
      end if;
      if g_unpriced > 0 then
        flags := flags || to_jsonb(format('structured_parking_unpriced: %s SF of garage beyond the building rate has no rate in mf_garage_cost', round(g_unpriced))::text);
      end if;
      -- the basement: its volume leaves the site. Only when the site is priced from the plan: the all-in rate is a
      -- contract that carried its own excavation and shoring
      if g_sf_b > 0 and coalesce((gc->>'excavate')::boolean, true) then
        if sc is not null and (sc->>'available')::boolean then
          g_h := coalesce(nullif(p_plan #>> '{metrics,garage_level_height_ft}', '')::numeric, nullif(gc->>'level_height_ft', '')::numeric);
          g_cy := coalesce(nullif(p_plan #>> '{metrics,basement_cut_cy}', '')::numeric, g_sf_b * g_h / 27);
          g_sa := cost.fn_assumptions(v_set, 'site');
          earth_rate := (g_sa #>> '{excavation_cy,value}')::numeric;
          haul_load := (g_sa #>> '{haul_off_load,value}')::numeric;
          haul_cy := (g_sa #>> '{rule_haul_cy_per_load,value}')::numeric;
          if g_cy > 0 and earth_rate is not null then
            lines := lines || jsonb_build_object('line', format('Earthwork excavation (basement: %s garage level(s) below grade, %s SF)', g_lv_b, to_char(round(g_sf_b), 'FM999,999,999')),
              'qty', round(g_cy), 'qty_unit', 'CY', 'rate', round(earth_rate, 2), 'amount', round(g_cy * earth_rate), 'input', 'site:excavation_cy', 'proxy', true,
              'source', g_sa #>> '{excavation_cy,source}', 'basis', g_sa #>> '{excavation_cy,basis}', 'as_of', g_sa #>> '{excavation_cy,as_of}');
            hard := hard + g_cy * earth_rate; site_amt := coalesce(site_amt, 0) + g_cy * earth_rate;
            if haul_load is not null and haul_cy > 0 then
              haul_loads := ceil(g_cy / haul_cy);
              lines := lines || jsonb_build_object('line', format('Export surplus (basement spoil, haul off, %s CY)', to_char(round(g_cy), 'FM999,999,999')),
                'qty', haul_loads, 'qty_unit', 'load', 'rate', round(haul_load, 2), 'amount', round(haul_loads * haul_load), 'input', 'site:haul_off_load', 'proxy', true,
                'source', g_sa #>> '{haul_off_load,source}', 'basis', g_sa #>> '{haul_off_load,basis}');
              hard := hard + haul_loads * haul_load; site_amt := site_amt + haul_loads * haul_load;
            else
              flags := flags || to_jsonb('basement_export_unpriced: no haul-off rate in the cost set'::text);
            end if;
            flags := flags || to_jsonb(format('basement_excavation_from_garage_levels: %s CY, all exported; excludes rock, shoring, dewatering and waterproofing', round(g_cy))::text);
          else
            flags := flags || to_jsonb('basement_excavation_unpriced: no level height, volume or excavation rate'::text);
          end if;
        else
          flags := flags || to_jsonb('basement_excavation_inside_all_in_rate: the plan sends no site quantities, so no basement line is added; the all-in contract rate is taken to carry its own excavation (that project''s basement depth is not on record)'::text);
        end if;
      end if;
    end if;
    lines := lines || jsonb_build_object('line','Developer fee','qty',round(hard),$x$;
  -- ---- fn_plan_financials -----------------------------------------------------------------------------------------
  a_fin text := $x$(where inp in ('hard_cost_psf','hard_cost_psf x vertical_share','elevator_cars'))$x$;
  r_fin text := $x$(where inp in ('hard_cost_psf','hard_cost_psf x vertical_share','elevator_cars','garage_above_psf','garage_below_psf','garage_in_building_rate'))$x$;
begin
  -- fn_plan_proforma
  src := pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure);
  if position('mf_garage_cost' in src) > 0 then raise exception 'fn_plan_proforma already carries mf_garage_cost'; end if;
  foreach a in array array[a_decl, a_fee] loop
    n := (length(src) - length(replace(src, a, ''))) / length(a);
    if n <> 1 then raise exception 'fn_plan_proforma: anchor found % times, expected 1: %', n, left(a, 70); end if;
  end loop;
  src := replace(src, a_decl, r_decl);
  src := replace(src, a_fee, r_fee);
  execute src;

  -- fn_plan_financials
  src := pg_get_functiondef('public.fn_plan_financials(integer,jsonb,jsonb)'::regprocedure);
  if position('garage_above_psf' in src) > 0 then raise exception 'fn_plan_financials already buckets the garage lines'; end if;
  n := (length(src) - length(replace(src, a_fin, ''))) / length(a_fin);
  if n <> 1 then raise exception 'fn_plan_financials: anchor found % times, expected 1', n; end if;
  src := replace(src, a_fin, r_fin);
  execute src;
end
$patch$;

-- 3. after tests.sql section C passes with the flag off, record the release (main session):
--    select training.fn_engine_record_release('proforma_garage_levels');
--    select * from training.fn_engine_drift();     -- separate call, expect no rows

-- TO TURN ON (later, after the app sends the garage quantities and the owner has ruled on the rate):
--    update training.ai_config set value = value || '{"enabled": true}'::jsonb where key = 'mf_garage_cost';
-- TO LOAD A RATE (with its source appended to the source column):
--    update training.ai_config set value = value || '{"below_grade_psf": <n>, "above_grade_psf": <n>}'::jsonb,
--           source = source || ' Rates: <document, date>.' where key = 'mf_garage_cost';
-- TO UNDO: update ... '{"enabled": false}'; the functions then behave exactly as before.
