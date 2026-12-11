-- =====================================================================================================================
-- proforma_garage_delux_2026-12-11 (LIVE-4, NUM-4)                                       APPLIED 2026-12-11, ON
-- Migrations: proforma_garage_delux_2026_12_11 (this patch + the rates, enabled false), then mf_garage_cost_on_2026_12_11
-- (enabled true). Release recorded: training.fn_engine_record_release('proforma_garage_delux_2026-12-11') = 84; drift 0
-- after. fn_plan_proforma md5 fc12c90b2c040a1d1ba01915ac4613fe before, 7dbf7bbd8127311b33351b137a74a39a after.
-- fn_plan_financials unchanged (its garage inputs were added by proforma_garage_levels_off_2026-12-10).
-- Grants unchanged: anon may execute fn_plan_financials_app only.
-- Rates and their derivation: rates-delux.md. Measured results: rates-delux.md, "What it does on live".
-- TO UNDO: update training.ai_config set value = value || '{"enabled": false}'::jsonb where key = 'mf_garage_cost';
-- =====================================================================================================================
do $patch$
declare src text; a text[]; r text[]; i int; n int;
begin
  src := pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure);
  if md5(src) <> 'fc12c90b2c040a1d1ba01915ac4613fe' then raise exception 'fn_plan_proforma changed since it was read: %', md5(src); end if;
  if position('basement_dig_cy' in src) > 0 then raise exception 'already patched'; end if;
  a := array[$a0$g_sa jsonb; g_unpriced numeric := 0;$a0$,
$a1$      if g_lv_a + g_lv_b > 0 then
        flags := flags || to_jsonb(format('structured_parking: %s level(s)$a1$,
$a2$          earth_rate := (g_sa #>> '{excavation_cy,value}')::numeric;
          haul_load := (g_sa #>> '{haul_off_load,value}')::numeric;$a2$,
$a3$            lines := lines || jsonb_build_object('line', format('Earthwork excavation (basement: %s garage level(s) below grade, %s SF)', g_lv_b, to_char(round(g_sf_b), 'FM999,999,999')),
              'qty', round(g_cy), 'qty_unit', 'CY', 'rate', round(earth_rate, 2), 'amount', round(g_cy * earth_rate), 'input', 'site:excavation_cy', 'proxy', true,
              'source', g_sa #>> '{excavation_cy,source}', 'basis', g_sa #>> '{excavation_cy,basis}', 'as_of', g_sa #>> '{excavation_cy,as_of}');$a3$,
$a4$            if haul_load is not null and haul_cy > 0 then
              haul_loads := ceil(g_cy / haul_cy);
              lines := lines || jsonb_build_object('line', format('Export surplus (basement spoil$a4$,
$a5$            else
              flags := flags || to_jsonb('basement_export_unpriced$a5$,
$a6$            flags := flags || to_jsonb(format('basement_excavation_from_garage_levels: %s CY, all exported; excludes rock, shoring, dewatering and waterproofing', round(g_cy))::text);$a6$];
  r := array[$r0$g_sa jsonb; g_unpriced numeric := 0; g_dig numeric; g_cr numeric;$r0$,
$r1$      -- the garage the podium rate already built (DELUX WeHo: its garage package per GSF), taken out of the building once
      -- every garage level of this plan is priced by its own area (release proforma_garage_delux_2026-12-11)
      g_cr := nullif(gc->>'building_rate_garage_psf_gsf', '')::numeric;
      if g_cr is not null and v_product = 'mf_podium' and g_in = 0 and g_unpriced = 0 and g_sf_a + g_sf_b > 0 then
        lines := lines || jsonb_build_object('line', 'Garage inside the building rate, taken out (each garage level is priced by its area)',
          'qty', round(gsf), 'qty_unit', 'GSF', 'rate', -round(g_cr, 2), 'amount', -round(gsf * g_cr), 'input', 'garage_in_building_rate', 'source', g_src, 'proxy', true);
        hard := hard - gsf * g_cr;
        flags := flags || to_jsonb(format('structured_parking_out_of_building_rate: %s GSF x %s per GSF of garage taken out of the podium rate; the garage is priced by level', round(gsf), round(g_cr, 2))::text);
      end if;
      if g_lv_a + g_lv_b > 0 then
        flags := flags || to_jsonb(format('structured_parking: %s level(s)$r1$,
$r2$          -- basement dig at the DELUX cost (rock, haul-off and shoring included) when loaded; else the site excavation rate
          g_dig := nullif(gc->>'basement_dig_cy', '')::numeric;
          earth_rate := coalesce(g_dig, (g_sa #>> '{excavation_cy,value}')::numeric);
          haul_load := (g_sa #>> '{haul_off_load,value}')::numeric;$r2$,
$r3$            lines := lines || jsonb_build_object('line', format('Earthwork excavation (basement: %s garage level(s) below grade, %s SF%s)', g_lv_b, to_char(round(g_sf_b), 'FM999,999,999'),
                case when g_dig is not null then '; rock, shoring and haul-off included' else '' end),
              'qty', round(g_cy), 'qty_unit', 'CY', 'rate', round(earth_rate, 2), 'amount', round(g_cy * earth_rate), 'input', 'site:excavation_cy', 'proxy', true,
              'source', case when g_dig is not null then g_src else g_sa #>> '{excavation_cy,source}' end,
              'basis', case when g_dig is not null then 'Actual (DELUX WeHo pay application 23)' else g_sa #>> '{excavation_cy,basis}' end,
              'as_of', case when g_dig is not null then '2024-06-17' else g_sa #>> '{excavation_cy,as_of}' end);$r3$,
$r4$            if g_dig is null and haul_load is not null and haul_cy > 0 then
              haul_loads := ceil(g_cy / haul_cy);
              lines := lines || jsonb_build_object('line', format('Export surplus (basement spoil$r4$,
$r5$            elsif g_dig is null then
              flags := flags || to_jsonb('basement_export_unpriced$r5$,
$r6$            flags := flags || to_jsonb(case when g_dig is not null
              then format('basement_excavation_from_garage_levels: %s CY at %s per CY (DELUX WeHo actual: garage excavation with rock and haul-off, and shoring); dewatering and wall waterproofing not priced', round(g_cy), round(g_dig, 2))
              else format('basement_excavation_from_garage_levels: %s CY, all exported; excludes rock, shoring, dewatering and waterproofing', round(g_cy)) end);$r6$];
  for i in 1..array_length(a,1) loop
    n := (length(src) - length(replace(src, a[i], ''))) / length(a[i]);
    if n <> 1 then raise exception 'anchor % found % times', i, n; end if;
    src := replace(src, a[i], r[i]);
  end loop;
  execute src;
end
$patch$;
-- rates sourced from DELUX WeHo (owner, 2026-12-11: "We went below grade for Delux, so you can get some pricing for
-- earthwork and concrete package, etc. there"). enabled stays false in this migration; switched on after the tests.
update training.ai_config
   set value = value || jsonb_build_object(
         'levels_in_building_rate', 0,
         'above_grade_psf', 95.63,
         'below_grade_psf', 106.50,
         'building_rate_garage_psf_gsf', 45.11,
         'basement_dig_cy', 236.12,
         'level_height_ft', 10),
       source = 'DELUX WeHo (1300 4th Ave S, cost.project DELUX), GC pay application 23 (DELUX-PAYAPP23, price basis 2024-06-17 contract, not escalated; owner: high-side comp, peak prices) '
         || 'and the architect''s area table (The Bradley Projects, 240705 4th Ave TAKE-OFFS, RE 00: garage PG1 + PG2, 51,841 SF of parking, not counted in the 115,803 GSF; 117 garage stalls) '
         || 'and the geotechnical report (Terracon 18225215, 2023-02-21: one story below grade, up to 15 ft of cut, limestone). '
         || 'Garage package (concrete subcontract 3,882,000; masonry parking garage area B 710,970; steel embeds parking garage 75,000; sprinkler insulation garage 35,000; overhead door 21,400; CO 18, 30, 37 12,495) x GC markup 1.046593 / 51,841 SF = above_grade_psf 95.63. '
         || 'Below grade adds rock anchors (Area B parking garage shear foundations) 254,000 x 1.046593 / 24,455 SF (PG1, the level below grade) = below_grade_psf 106.50. '
         || 'The podium rate (MF-01, 277.28 / GSF) contains that package: (4,736,865 + 254,000) x 1.046593 / 115,803 GSF = building_rate_garage_psf_gsf 45.11, taken out when every level is priced. '
         || 'basement_dig_cy 236.12: garage excavation of rock and soils with haul-off (pay app line Site grading 1,796,960, the GMP line Excavation of rock/soils for parking garage) + foundation wall shoring 246,500, x 1.046593, over PG1 24,455 SF x 10 ft / 27 = 9,057 CY (the same 10 ft level height the pro forma applies it at; 87.45 per SF of below-grade level). '
         || 'levels_in_building_rate 0: no level is assumed inside the rate (DELUX had two garage levels, PG1 below grade and PG2 at grade). '
         || 'Not priced: dewatering (none observed), below-grade wall waterproofing and garage MEP (inside DELUX lines that are not split). Derivation: docs/handoff/2026-12-10/engine/eng-garage-cost/rates-delux.md. '
         || 'History: release proforma_garage_levels_off_2026-12-10 (built off, no rate).'
 where key = 'mf_garage_cost';
-- then, after the tests (migration mf_garage_cost_on_2026_12_11):
update training.ai_config set value = value || '{"enabled": true}'::jsonb where key = 'mf_garage_cost';
