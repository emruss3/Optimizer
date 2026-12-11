-- Parking code (UZO maximum), second pass: the plan's own parking as a third choice (2026-12-10)
--
-- Owner choice (2026-12-10): "Merge it off, fix paving first". Under the UZO maximum the redraws (long bays, earlier field)
-- lay a smaller count over drives sized for the whole lot and paved 370-490 sf per stall on 4 of 6 test sites. The drafter's
-- own lot already fits its buildings, so shortening its farthest rows to the maximum often paves less. The chooser now keeps
-- whichever is lower. training.ai_config parking_code.live is still false.
--
-- fn_mf_apply_parking_field_two  = the earlier chooser (snapshot mf_parking_code_uzo_2026-12-10.sql), renamed
-- fn_mf_parking_code_fit_to      = fn_mf_parking_code_fit with an explicit cap; fn_mf_parking_code_fit wraps it
-- fn_mf_apply_parking_field      = _two, then (only under a code maximum) the shortened own lot when it paves less
--
-- Trial (training.mf_parking_code_trial, tag c8_1210, fresh app plans; homes, stalls / cap @ sf per stall):
--   488068  off 100, 194 @321   on 100, 112 / 112 @340
--   554431  off  46,  85 @311   on  46,  54 /  54 @344
--   659461  off 117, 216 @327   on 127, 142 / 142 @344  (468 Ponder Pl; own lot shortened)
--   659512  off 130, 258 @316   on 130, 146 / 146 @367  (451 Ponder Pl)
--   660004  off  56, 116 @391   on  56,  63 /  65 @366
--   667574  off 129, 208 @322   on 129, 140 / 144 @460  (redraw missed its time budget this run; 144 @366 on c7_1210)

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field_two(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$;
-- Draws the parking both ways, the long-bay field (v7) and the earlier field, and keeps the better one: the one that holds the
-- required stalls (or more stalls when neither does), then the one with less pavement per stall.
declare prev_dl text := current_setting('mf.parking_deadline', true);
  budget float8 := coalesce(((select value from training.ai_config where key = 'mf_parking_field')->>'total_budget_ms')::float8, 6000);
  r6 jsonb; r7 jsonb; a6 boolean; a7 boolean; s6 int; s7 int; req int; e6 numeric; e7 numeric; pick7 boolean; cap int;
begin
  -- one time budget for the long-bay search, counted from the start of the parking step (the app's request has a 20 s limit)
  perform set_config('mf.parking_deadline', (clock_timestamp() + make_interval(secs => budget / 1000))::text, true);
  r6 := public.fn_mf_apply_parking_field_v6(p_ogc_fid, p_plan, p_force);
  r7 := public.fn_mf_apply_parking_field_v7(p_ogc_fid, p_plan);
  perform set_config('mf.parking_deadline', coalesce(prev_dl, ''), true);
  a6 := coalesce((r6#>>'{parking_field,applied}')::boolean, false); a7 := coalesce((r7#>>'{parking_field,applied}')::boolean, false);
  -- the earlier field does not know the parking code's maximum: drop it where it draws more stalls than the code allows
  cap := coalesce((r7#>>'{parking_field,stalls_code_max}')::int, public.fn_parking_code_cap(p_ogc_fid, p_plan));
  if a6 and cap is not null and coalesce((r6#>>'{metrics,stalls}')::int, 0) > cap then
    if not a7 then
      return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'both redraws hold more stalls than the parking code allows or fail its checks',
        'stalls_code_max', cap, 'earlier_field_stalls', r6#>'{metrics,stalls}', 'long_bays', r7#>'{parking_field,reason}'));
    end if;
    a6 := false;
  end if;
  -- the earlier field has no stall guard: never take it with fewer stalls than the plan drew and than required
  if not a7 and a6 and coalesce((r6#>>'{metrics,stalls}')::int, 0) < least(coalesce((p_plan#>>'{metrics,stalls}')::int, 0), coalesce((p_plan#>>'{metrics,stalls_required}')::int, 0)) then
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'both redraws hold fewer stalls than the plan drew and than required',
      'earlier_field_stalls', r6#>'{metrics,stalls}', 'long_bays', r7#>'{parking_field,reason}'));
  end if;
  if not a7 then return jsonb_set(r6, '{parking_field,long_bays}', to_jsonb(coalesce(r7#>>'{parking_field,reason}', 'not drawn'))); end if;
  if not a6 then return jsonb_set(r7, '{parking_field,chosen}', '"long bays (the earlier field was not drawn)"'); end if;
  s6 := coalesce((r6#>>'{metrics,stalls}')::int, 0); s7 := coalesce((r7#>>'{metrics,stalls}')::int, 0);
  req := coalesce((r7#>>'{parking_field,stalls_required}')::int, (r6#>>'{parking_field,stalls_required}')::int, 0);
  e6 := public.fn_mf_plan_paved_sf_per_stall(r6); e7 := public.fn_mf_plan_paved_sf_per_stall(r7);
  pick7 := case when (s7 >= req) <> (s6 >= req) then s7 >= req
                when s7 < req then s7 > s6 or (s7 = s6 and e7 <= e6)
                else coalesce(e7 <= e6, true) end;
  if pick7 then
    return jsonb_set(r7, '{parking_field,chosen}', to_jsonb('long bays: ' || e7 || ' sf per stall against ' || e6 || ' for the earlier field'));
  end if;
  return jsonb_set(r6, '{parking_field,chosen}', to_jsonb('earlier field: ' || e6 || ' sf per stall against ' || e7 || ' for long bays'));
exception when query_canceled then raise;
  when others then
    perform set_config('mf.parking_deadline', coalesce(prev_dl, ''), true);
    return coalesce(r6, public.fn_mf_apply_parking_field_v6(p_ogc_fid, p_plan, p_force));
end $function$;

CREATE OR REPLACE FUNCTION public.fn_mf_parking_code_fit_to(p_ogc_fid integer, p_plan jsonb, p_cap integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$;
-- The parking code's maximum (UZO, fn_parking_code) on the final plan: steps after the parking redraw (buried walls, the
-- unit program, leveling, the building code) can leave a few homes fewer than the redraw was capped for. Shorten the runs
-- farthest from the buildings by whole stalls until the plan's stalls are within the maximum for its final homes.
declare cap int; total int; bays jsonb; bl geometry; i int; best int; bd float8; g geometry; env geometry; p1 geometry; p2 geometry; p3 geometry; p4 geometry;
  ux float8; uy float8; ln float8; sl_a geometry; sl_b geometry; rows_ int; n int; removed int := 0; it int := 0; sw float8 := 9; sd float8 := 18; d float8;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_typeof(p_plan#>'{parking,bays}') <> 'array' then return p_plan; end if;
  cap := coalesce(p_cap, public.fn_parking_code_cap(p_ogc_fid, p_plan));
  total := coalesce((select sum((b->>'stalls')::int) from jsonb_array_elements(p_plan#>'{parking,bays}') b), 0);
  if cap is null or total <= cap then return p_plan; end if;
  bays := p_plan#>'{parking,bays}';
  bl := st_setsrid((select st_union(public.fn_try_geojson_2274(b->'geom_2274')) from jsonb_array_elements(p_plan->'buildings') b where b ? 'geom_2274'), 2274);
  while total > cap and it < 80 loop
    it := it + 1;
    best := null; bd := -1;
    for i in 0 .. jsonb_array_length(bays) - 1 loop
      continue when coalesce((bays->i->>'stalls')::int, 0) <= 0;
      d := st_distance(st_centroid(public.fn_try_geojson_2274(bays->i->'geom_2274')), coalesce(bl, st_centroid(public.fn_try_geojson_2274(bays->i->'geom_2274'))));
      if d > bd then bd := d; best := i; end if;
    end loop;
    exit when best is null;
    g := st_setsrid(public.fn_try_geojson_2274(bays->best->'geom_2274'), 2274);
    n := (bays->best->>'stalls')::int;
    env := st_setsrid(st_exteriorring(st_orientedenvelope(st_force2d(g))), 0);
    p1 := st_pointn(env, 1); p2 := st_pointn(env, 2); p3 := st_pointn(env, 3); p4 := st_pointn(env, 4);
    if st_distance(p1, p2) < st_distance(p2, p3) then  -- make p1->p2 the long side
      declare t geometry := p1; begin p1 := p2; p2 := p3; p3 := p4; p4 := t; end;
    end if;
    ln := st_distance(p1, p2); ux := (st_x(p2) - st_x(p1)) / ln; uy := (st_y(p2) - st_y(p1)) / ln;
    rows_ := greatest(1, round(st_distance(p2, p3) / sd)::int);
    if n - rows_ < 3 or ln < 2 * sw then
      removed := removed + n; total := total - n;
      bays := jsonb_set(bays, array[best::text], (bays->best) || jsonb_build_object('stalls', 0));
      continue;
    end if;
    sl_a := st_setsrid(st_makepolygon(st_makeline(array[p1, st_makepoint(st_x(p1) + ux * sw, st_y(p1) + uy * sw), st_makepoint(st_x(p4) + ux * sw, st_y(p4) + uy * sw), p4, p1])), 2274);
    sl_b := st_setsrid(st_makepolygon(st_makeline(array[p2, p3, st_makepoint(st_x(p3) - ux * sw, st_y(p3) - uy * sw), st_makepoint(st_x(p2) - ux * sw, st_y(p2) - uy * sw), p2])), 2274);
    if bl is not null and st_distance(st_setsrid(sl_a, 2274), bl) < st_distance(st_setsrid(sl_b, 2274), bl) then sl_a := sl_b; end if;
    g := st_collectionextract(st_makevalid(st_difference(g, st_buffer(st_setsrid(sl_a, 2274), 0.05, 'join=mitre'))), 3);
    removed := removed + rows_; total := total - rows_;
    bays := jsonb_set(bays, array[best::text], (bays->best) || jsonb_build_object('stalls', n - rows_, 'area_sqft', round(st_area(g)),
              'geom_2274', st_asgeojson(g, 6, 2)::jsonb, 'geom', st_asgeojson(st_transform(g, 4326), 9)::jsonb));
  end loop;
  bays := coalesce((select jsonb_agg(b) from jsonb_array_elements(bays) b where (b->>'stalls')::int > 0), '[]'::jsonb);
  return p_plan || jsonb_build_object(
    'parking', (p_plan->'parking') || jsonb_build_object('bays', bays, 'stalls', total),
    'parking_field', coalesce(p_plan->'parking_field', '{}'::jsonb) || jsonb_build_object('stalls', total, 'stalls_code_max', cap, 'code_fit_removed', removed),
    'metrics', (p_plan->'metrics') || jsonb_build_object('stalls', total, 'stalls_code_max', cap,
        'parking_sqft', (select round(sum((b->>'area_sqft')::numeric)) from jsonb_array_elements(bays) b),
        'stalls_required', least(coalesce((p_plan#>>'{metrics,stalls_required}')::int, cap), cap),
        'stalls_market_target', least(coalesce((p_plan#>>'{metrics,stalls_market_target}')::int, cap), cap),
        'parking_ratio_provided', round(total / nullif(coalesce((p_plan#>>'{metrics,units}')::numeric, (p_plan#>>'{metrics,units_est}')::numeric), 0), 2)));
end $function$;

CREATE OR REPLACE FUNCTION public.fn_mf_parking_code_fit(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  select public.fn_mf_parking_code_fit_to(p_ogc_fid, p_plan, null)
$function$;

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- The parking redraw (fn_mf_apply_parking_field_two: the long-bay field against the earlier field). Under a parking-code
-- maximum (UZO) the plan's own parking, shortened to the maximum by its farthest stalls (fn_mf_parking_code_fit_to), is a
-- third choice: the redraws lay a smaller count over drives sized for the whole lot, while the drafter's lot already fits
-- its buildings, so it often paves less per stall.
declare r jsonb := public.fn_mf_apply_parking_field_two(p_ogc_fid, p_plan, p_force); cap int; rf jsonb; sr int; sf_r numeric; sf_f numeric; ar boolean;
begin
  if public.fn_parking_code(p_ogc_fid, 'multifamily')->'max_by_type' is null then return r; end if;
  cap := coalesce((r#>>'{parking_field,stalls_code_max}')::int, public.fn_parking_code_cap(p_ogc_fid, public.fn_mf_unit_program_feedback(p_ogc_fid, p_plan || jsonb_build_object('typology', 'multifamily'))));
  if cap is null or coalesce((p_plan#>>'{parking,stalls}')::int, (select sum((b->>'stalls')::int) from jsonb_array_elements(p_plan#>'{parking,bays}') b), 0) <= 0 then return r; end if;
  begin
    rf := public.fn_mf_parking_code_fit_to(p_ogc_fid, p_plan, cap);
  exception when query_canceled then raise; when others then return r; end;
  ar := coalesce((r#>>'{parking_field,applied}')::boolean, false);
  sr := coalesce((r#>>'{metrics,stalls}')::int, 0);
  sf_r := public.fn_mf_plan_paved_sf_per_stall(r); sf_f := public.fn_mf_plan_paved_sf_per_stall(rf);
  if (rf#>>'{metrics,stalls}')::int > cap then return r; end if;
  if not ar or sr > cap or (coalesce(sf_f < sf_r, false) and (rf#>>'{metrics,stalls}')::int >= sr - 3) then
    return jsonb_set(rf, '{parking_field}', coalesce(rf->'parking_field', '{}'::jsonb) || jsonb_build_object('applied', false, 'chosen',
      'the plan''s own parking shortened to the code maximum: ' || sf_f || ' sf per stall against ' || coalesce(sf_r::text, 'none') || ' for the redraw',
      'redraw', coalesce(r#>>'{parking_field,chosen}', r#>>'{parking_field,reason}')));
  end if;
  return r;
end $function$;
