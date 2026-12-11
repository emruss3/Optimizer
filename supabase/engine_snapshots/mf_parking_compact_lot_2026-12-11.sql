-- Apartment parking: one compact lot, and the redraw on every surface plan (2026-12-11)
--
-- Owner, 12-11, on 1011 21st Ave N (487850): "I thought we cleaned up the parking generator not to design stuff like this
-- anymore?" and then "This is wildly inneficient parking".
--
-- Causes found:
--   1. The site's design brief says "structured" parking, so fn_mf_parking_field_v7 and fn_mf_parking_field returned
--      'not surface parking' and the app kept the drafter's raw pockets (106 stalls, 16 unreachable, a drive 12 ft short
--      of the street), though the plan itself drew surface lots and no garage.
--   2. Once the redraw ran, it filled the site: the trim target was the market ratio raised over the final home count
--      (127 homes x 1.5 = 190), larger than the land holds, so every pocket around the buildings was kept (145 stalls in
--      12 runs on four north-south aisles). In the Urban Zoning Overlay the code requires no parking.
--
-- Changes (live in Supabase; md5 of pg_get_functiondef after the change in brackets). These are anchored replacements on
-- the definitions recorded in mf_parking_efficiency_v7_2026-12-09.sql and mf_parking_code_uzo*_2026-12-10.sql.
--
-- fn_mf_parking_field_v7 [fcf769051a22fabe92fdc8e83fbc7058] and fn_mf_parking_field [d4ab47d543978f05de08450ba4f095e6]
--   was:  if coalesce(pk->>'strategy','surface') <> 'surface' then return jsonb_build_object('error','not surface parking'); end if;
--   now:  -- the brief's strategy can say structured while the drafter drew surface lots (a street bar with parking behind, no
--         -- garage): the plan's own parking decides; only a plan with a garage (parking.strategy, e.g. wrap_garage;
--         -- surface_behind_building is surface) is left alone
--         if coalesce(p_plan#>>'{parking,strategy}', case when jsonb_array_length(coalesce(p_plan#>'{parking,bays}', '[]'::jsonb)) > 0 then 'surface' end,
--                     pk->>'strategy', 'surface') not like 'surface%' then return jsonb_build_object('error','not surface parking'); end if;
-- fn_mf_parking_field_v7, candidates: each carries 'hull' = st_area(st_convexhull(st_collect(cells, net))); the pick orders by
--   paved / n * power(greatest(hull / paved, 1), coalesce(guc mf.compact_weight, 0.5))
--   (pavement per stall, weighed by how compact the lot is: one lot of long rows beats the same pavement in pockets)
--
-- fn_mf_apply_parking_field_core_v7 [d51cbe95381cfa8eff285c99d3882045], where fn_parcel_parking_free(fid) (UZO):
--   - the first search aims at the plan's own metrics.stalls_required (after a code-maximum cap, when that applies)
--   - req := least(req, metrics.stalls_required) after the code cap
--   - the "fewer stalls than required and than drawn before" guard allows up to 15% (min 3) under that target
--
-- fn_mf_apply_parking_field_two [f9206bda954d2efec1b3b86ca3ef9e29] (the chooser under fn_mf_apply_parking_field):
--   - where fn_parcel_parking_free(fid): pick7 := e7 <= e6 * 1.1 (long bays unless the earlier field paves 10% less per stall)
--   - elsewhere, both meeting the requirement: long bays when e7 <= e6, or e7 <= e6 * 1.1 with less pavement in all
--
-- Results, fresh app plans with the parcel's context (training.mf_parking_code_trial, tag cmp3_1211; rule parking_code off):
--   487850 1011 21st Ave N  127 homes   95 stalls @357 sf, one lot of east-west double-loaded rows south of the buildings
--                                       (was 106 stalls, 16 unreachable; then 145 in 12 runs on four north-south aisles)
--   488278                   35 homes   63 @405 (long bays, was the earlier field)
--   659461 468 Ponder Pl    117 homes  161 @350
--   659512 451 Ponder Pl    156 homes  165 @336
-- 669448 (outside the UZO) refuses both redraws for layout rules with and without the compact weighing (not this change).

CREATE OR REPLACE FUNCTION public.fn_parcel_parking_free(p_ogc_fid integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  -- true where the zoning code requires no parking: Metro's Urban Zoning Overlay (17.20.040.G)
  select exists (select 1 from public.parcels pa join public.jurisdiction_overlay x on x.overlay_type = 'Urban Zoning Overlay'
                  and st_intersects(st_transform(x.geom, 2274), st_pointonsurface(st_setsrid(pa.geom_2274, 2274)))
                  where pa.ogc_fid = p_ogc_fid)
$function$;
REVOKE EXECUTE ON FUNCTION public.fn_parcel_parking_free(integer) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_mf_plan_parking_score(p_plan jsonb)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  -- pavement per stall weighed by compactness: sqrt(convex outline of stalls and drives / their pavement), at least 1
  with g as (select st_setsrid(public.fn_try_geojson_2274(x->'geom_2274'), 2274) g
               from jsonb_array_elements(coalesce(p_plan#>'{parking,bays}', '[]'::jsonb) || coalesce(p_plan->'drives', '[]'::jsonb)) x where x ? 'geom_2274')
  select round(public.fn_mf_plan_paved_sf_per_stall(p_plan)
               * sqrt(greatest(coalesce(st_area(st_convexhull(st_collect(g))) / nullif(sum(st_area(g)), 0), 1), 1))::numeric) from g
$function$;
REVOKE EXECUTE ON FUNCTION public.fn_mf_plan_parking_score(jsonb) FROM public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Follow-up 2026-12-11 (PR 546 review: rerun the parking battery)
--
-- Battery: training.pr_tmp_parking_eval over training.mf_parking_eff_input (53 cached plans, the #449 set), one call at a
-- time, against tag v7j_1209 (what PR 483 shipped).
--
-- bat_1211 (this PR as first applied): no parcel lost homes and none errored, but 4 parcels that the redraw used to
-- reach now refused it ("not surface parking"): 408769, 428668, 571134, 668808. Their plans say parking.strategy
-- 'aisle_first', which is surface; the new check refused anything not starting 'surface'. Fixed in both fields:
--   coalesce(<plan strategy>, <'surface' when the plan has bays>, <brief strategy>, 'surface') ~* '(garage|podium|structur|deck|tuck|under)'
--   fn_mf_parking_field_v7 [a7bb177d45c903dd6119186b8aa3c914], fn_mf_parking_field [903f3e6a552b18931ab523ee3b31341b]
--
-- bat2_1211: 43 applied (33 before). The 10 new ones are surface plans the old brief-strategy check skipped. Two of them
-- paved far more per stall than the drafter's own lot (487945 303 -> 455 sf, 691065 302 -> 478 sf). New guard,
-- fn_mf_parking_keep_drawn, on every return of the chooser fn_mf_apply_parking_field_two [734e54eb64a5fbd36777b57e88181b44]:
-- keep the drawn lot where it holds what the code requires (anything in the UZO) and the redraw paves more than
-- ai_config mf_parking_field.keep_drawn_margin (default 1.4; 0 switches it off) times its sf per stall.
-- A first try at 1.1, compactness-weighted (bat3_1211), kept the drawn lot on 11 parcels including 468 Ponder Pl (659461),
-- whose drawn lot is the one the owner rejected on 12-09; 1.4 on plain sf per stall changes none of the redraws PR 483 kept.
--
-- bat4_1211 (final): 53 parcels, 0 errors, 0 lose homes (5,613 homes in all), redraw kept on 39, drawn lot kept on 4
-- (487945 303 sf, 691065 302 sf, and 488888 / 701867 where this run's redraw paved 404 / 426 against 284 / 303; the time-boxed
-- redraw varies run to run, PR 483 kept 369 / 393 there). Stalls 8,502 -> 8,557; mean sf per stall over all 53 lots 379 -> 337.
-- 410796 (UZO, no requirement) now redraws 33 stalls to 6 at 516 sf: under the margin, left as is and noted.
-- Rule failures differ from PR 483 only on newly redrawn plans: 668663 loses no_pavement_in_front, 691527 trades
-- parking_attached for pavement_per_stall. Mean 3.5 s, slowest 9.1 s per parcel (redraw, unit feedback and checks).
-- 487850 1011 21st Ave N, fresh app plan after all of this (chk4_1211): 127 homes, 95 stalls @357, runs 12,5,25,10,28,10,5.

CREATE OR REPLACE FUNCTION public.fn_mf_parking_keep_drawn(p_ogc_fid integer, p_plan jsonb, r jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- A redraw replaces the drafter's own lot only when it is not clearly worse: where the drawn lot holds what the code requires
-- (anything in the UZO) and paves less per stall by more than the margin (the redraw paves 40% more), keep the drawn lot.
-- ai_config mf_parking_field.keep_drawn_margin (default 1.4); 0 switches the check off.
declare m numeric := coalesce(((select value from training.ai_config where key = 'mf_parking_field')->>'keep_drawn_margin')::numeric, 1.4);
  e0 numeric; e1 numeric; s0 int; req int;
begin
  if m <= 0 or not coalesce((r#>>'{parking_field,applied}')::boolean, false) then return r; end if;
  e0 := public.fn_mf_plan_paved_sf_per_stall(p_plan); e1 := public.fn_mf_plan_paved_sf_per_stall(r);
  s0 := coalesce((p_plan#>>'{metrics,stalls}')::int, 0);
  req := coalesce((r#>>'{parking_field,stalls_required}')::int, (p_plan#>>'{metrics,stalls_required}')::int, 0);
  if e0 is null or e1 is null or s0 <= 0 or e1 <= e0 * m then return r; end if;
  if s0 < req and not public.fn_parcel_parking_free(p_ogc_fid) then return r; end if;
  return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false,
    'reason', 'kept the drawn lot: ' || round(e0) || ' sf per stall against ' || round(e1) || ' for the redraw',
    'redraw_stalls', r#>'{metrics,stalls}', 'redraw_score', round(e1), 'drawn_score', round(e0), 'redraw_chosen', r#>'{parking_field,chosen}'));
end $function$;
REVOKE EXECUTE ON FUNCTION public.fn_mf_parking_keep_drawn(integer, jsonb, jsonb) FROM public, anon, authenticated;
