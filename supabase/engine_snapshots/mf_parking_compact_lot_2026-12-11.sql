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
