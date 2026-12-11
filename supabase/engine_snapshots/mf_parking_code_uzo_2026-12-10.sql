-- Parking code: Metro Nashville UZO parking maximum on apartment plans (2026-12-10)
--
-- Owner decision (2026-12-10): apply the parking code only inside the Urban Zoning Overlay for now. Inside the UZO no parking
-- is required (17.20.040.G) and the UZO column of Table 17.20.030 is a maximum: 1 stall per studio or 1-bedroom, 1.5 per
-- 2-bedroom or larger. Plans there hold the market parking ratio under that maximum; outside the UZO they keep the market
-- ratios (unit_spec) as before.
--
-- Switch: training.ai_config key 'parking_code', value->'live' (false at the time of this snapshot). Per request the code
-- is carried in guc mf.parking_code, set by fn_parking_code_set at the start of each entry point.
--
-- Changed live objects (Supabase project okxrvetbzpoazrybhcqj):
--   new      fn_parking_code, fn_parking_code_type_ratio, fn_parking_code_set, fn_parking_code_cap, fn_mf_parking_code_fit
--   rewritten fn_parking_ratio_for_unit_gsf (code-adjusted ratios while mf.parking_code is set)
--   patched  fn_mf_unit_mix: pcode := fn_parking_code(fid); default and per-type ratios use
--            coalesce(fn_parking_code_type_ratio(pcode, unit_type, parking_ratio), parking_ratio)
--   patched  fn_mf_apply_parking_field_core_v7: requirement floor on code-adjusted ratios; search for the code maximum from the
--            start (cap0, settled again at the capped stall count); requirement and trims held under it; up to 15% (min 12)
--            extra stalls dropped farthest from the buildings; refused if still over; metrics stalls_code_max,
--            stalls_required and stalls_market_target held under it
--   patched  fn_mf_apply_parking_field (chooser): the earlier field is dropped when it draws more than the code maximum;
--            neither redraw taken when it holds fewer stalls than the plan drew and than required
--   patched  entry points: "perform public.fn_parking_code_set(p_ogc_fid);" after BEGIN in fn_generate_mf_site_plan_v2_app,
--            fn_generate_mf_site_plan_v2_engine, fn_mf_level_site, fn_mf_level_site_app, fn_plan_financials_app;
--            fn_generate_mf_site_plan_v2_app and fn_mf_level_site_app end with fn_mf_parking_code_fit
--
-- Trial (training.mf_parking_code_trial, tag c7_1210, fresh app plans, code off vs on), stalls / cap / sf per stall:
--   488068  off 100 homes 194 @321   on 100 homes 110 / 112 @489
--   554431  off  46 homes  85 @311   on  46 homes  54 /  54 @459
--   659461  off 101 homes 177 @308   on 116 homes 130 / 130 @401   (468 Ponder Pl)
--   659512  off 130 homes 258 @316   on 134 homes 150 / 150 @494   (451 Ponder Pl)
--   660004  off  56 homes 116 @391   on  56 homes  63 /  65 @366
--   667574  off 129 homes 208 @322   on 129 homes 144 / 144 @366
-- Every plan is within the maximum with no fewer homes, but the smaller lots pave more per stall, so the switch stays off
-- until that is reworked.

-- config (training.ai_config key 'parking_code')
-- {"live": false,
--  "rule": "inside an overlay with code entries (UZO): market ratio held under the code maximum, code minimum none; elsewhere market ratios (owner 2026-12-10)",
--  "jurisdictions": {"Nashville": {
--    "source": "Metro Nashville Code of Ordinances, Title 17 (zoning), Table 17.20.030 and section 17.20.040",
--    "overlays": {"Urban Zoning Overlay": {"source": "17.20.040.G: no parking required within the UZO; the UZO column of Table 17.20.030 is a maximum (studio or 1 bedroom 1 per unit, 2 bedrooms or more 1.5 per unit)",
--                 "max_by_type": {"studio": 1, "1br": 1, "2br": 1.5, "3br": 1.5}, "min_by_type": {"studio": 0, "1br": 0, "2br": 0, "3br": 0}}},
--    "multifamily": {"min_source": "Table 17.20.030 multi-family: 1 space per bedroom up to 2 bedrooms, 0.5 per additional bedroom (a studio counted as one)",
--                    "base_off_source": "2026-12-10 owner: apply the parking code only inside the UZO for now; outside it plans keep the market ratios",
--                    "base_min_by_type_off": {"studio": 1, "1br": 1, "2br": 2, "3br": 2.5}},
--    "districts_none_required": ["DTC"], "districts_source": "17.20.040.A: no parking required in the DTC district",
--    "transit_reduction_pct": 10, "transit_note": "17.20.040 adjustments: 10% within 660 ft of a public transit route; not applied yet (no transit route layer loaded)"}}}

CREATE OR REPLACE FUNCTION public.fn_parking_code(p_ogc_fid integer, p_typology text DEFAULT 'multifamily'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- The parking code that applies to a parcel (training.ai_config parking_code): per home type, the code minimum and maximum
-- stalls per unit, from the jurisdiction's base table, its overlays (by parcel geometry) and districts with none required.
-- Null when the jurisdiction or typology has no code entry.
declare cfg jsonb := (select value from training.ai_config where key = 'parking_code'); muni text; base text; g geometry; j jsonb; t jsonb;
  ov text; o jsonb; mins jsonb; maxs jsonb; src text[];
begin
  if cfg is null or not coalesce((cfg->>'live')::boolean, false) then return null; end if;
  select coalesce(pz.municipality_name, 'Nashville'), upper(pz.base), st_setsrid(pa.geom_2274, 2274) into muni, base, g
    from public.parcels pa left join public.planner_zoning pz on pz.zoning_id = pa.zoning_id where pa.ogc_fid = p_ogc_fid;
  j := cfg#>array['jurisdictions', muni]; t := j->p_typology;
  if j is null or t is null then return null; end if;
  mins := t->'min_by_type'; src := array[t->>'min_source'];
  if base = any(array(select jsonb_array_elements_text(coalesce(j->'districts_none_required', '[]')))) then
    mins := (select jsonb_object_agg(k, 0) from jsonb_object_keys(mins) k); src := array[j->>'districts_source'];
  end if;
  for ov, o in select key, value from jsonb_each(coalesce(j->'overlays', '{}')) loop
    if exists (select 1 from public.jurisdiction_overlay x where x.overlay_type = ov and st_intersects(st_transform(x.geom, 2274), st_pointonsurface(g))) then
      if o ? 'min_by_type' then mins := o->'min_by_type'; end if;
      if o ? 'max_by_type' then maxs := o->'max_by_type'; end if;
      src := src || (o->>'source');
      return jsonb_strip_nulls(jsonb_build_object('jurisdiction', muni, 'district', base, 'overlay', ov, 'min_by_type', mins, 'max_by_type', maxs,
               'source', array_to_string(src, '; '), 'transit_note', j->>'transit_note'));
    end if;
  end loop;
  if mins is null and maxs is null then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object('jurisdiction', muni, 'district', base, 'min_by_type', mins, 'max_by_type', maxs,
           'source', array_to_string(src, '; '), 'transit_note', j->>'transit_note'));
end $function$;

CREATE OR REPLACE FUNCTION public.fn_parking_code_type_ratio(p_code jsonb, p_unit_type text, p_market numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
AS $function$
  -- market ratio raised to the code minimum and held under the code maximum for one home type
  select least(coalesce((p_code#>>array['max_by_type', p_unit_type])::numeric, 1e9),
               greatest(coalesce((p_code#>>array['min_by_type', p_unit_type])::numeric, 0), p_market))
$function$;

CREATE OR REPLACE FUNCTION public.fn_parking_code_set(p_ogc_fid integer, p_typology text DEFAULT 'multifamily'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare c jsonb := public.fn_parking_code(p_ogc_fid, p_typology);
begin
  perform set_config('mf.parking_code', coalesce(c::text, ''), true);
  return c;
end $function$;

CREATE OR REPLACE FUNCTION public.fn_parking_code_cap(p_ogc_fid integer, p_plan jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Most stalls the parking code allows for the plan's homes (sum over home types of homes x code maximum), or null when the
-- parcel's code sets no maximum. Uses the plan's unit program by type, else its home count at the default mix.
declare c jsonb := public.fn_parking_code(p_ogc_fid, 'multifamily'); u numeric;
begin
  if c is null or c->'max_by_type' is null then return null; end if;
  if jsonb_typeof(p_plan#>'{metrics,unit_program,by_type}') = 'array' and jsonb_array_length(p_plan#>'{metrics,unit_program,by_type}') > 0 then
    return floor((select sum((t->>'units')::numeric * coalesce((c#>>array['max_by_type', t->>'unit_type'])::numeric, 1e6))
                    from jsonb_array_elements(p_plan#>'{metrics,unit_program,by_type}') t))::int;
  end if;
  u := coalesce((p_plan#>>'{metrics,units}')::numeric, (p_plan#>>'{metrics,units_est}')::numeric);
  if u is null then return null; end if;
  return floor(u * (select sum(s.default_mix_pct / 100.0 * coalesce((c#>>array['max_by_type', s.unit_type])::numeric, s.parking_ratio)) from public.unit_spec s where s.typology = 'multifamily'))::int;
end $function$;

CREATE OR REPLACE FUNCTION public.fn_parking_ratio_for_unit_gsf(p_typology text, p_gsf numeric)
 RETURNS numeric
 LANGUAGE sql
 STABLE
AS $function$
  -- linear interpolation between the two nearest unit_spec rows by gsf; clamps at ends. While a request plans a parcel whose
  -- parking code is known (guc mf.parking_code, set by fn_parking_code_set), each row's market ratio is first raised to the
  -- code minimum and held under the code maximum for that home type.
  WITH c AS (SELECT case when p_typology = 'multifamily' then nullif(current_setting('mf.parking_code', true), '')::jsonb end code),
  s AS (SELECT u.gsf, coalesce(public.fn_parking_code_type_ratio(c.code, u.unit_type, u.parking_ratio), u.parking_ratio) parking_ratio
          FROM public.unit_spec u, c WHERE u.typology=p_typology ORDER BY u.gsf),
  lo AS (SELECT * FROM s WHERE gsf <= p_gsf ORDER BY gsf DESC LIMIT 1),
  hi AS (SELECT * FROM s WHERE gsf >= p_gsf ORDER BY gsf ASC LIMIT 1)
  SELECT CASE
    WHEN (SELECT count(*) FROM lo)=0 THEN (SELECT parking_ratio FROM hi)
    WHEN (SELECT count(*) FROM hi)=0 THEN (SELECT parking_ratio FROM lo)
    WHEN (SELECT gsf FROM lo)=(SELECT gsf FROM hi) THEN (SELECT parking_ratio FROM lo)
    ELSE (SELECT parking_ratio FROM lo) +
         ((SELECT parking_ratio FROM hi)-(SELECT parking_ratio FROM lo)) *
         (p_gsf-(SELECT gsf FROM lo)) / ((SELECT gsf FROM hi)-(SELECT gsf FROM lo)) END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_mf_parking_code_fit(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- The parking code's maximum (UZO, fn_parking_code) on the final plan: steps after the parking redraw (buried walls, the
-- unit program, leveling, the building code) can leave a few homes fewer than the redraw was capped for. Shorten the runs
-- farthest from the buildings by whole stalls until the plan's stalls are within the maximum for its final homes.
declare cap int; total int; bays jsonb; bl geometry; i int; best int; bd float8; g geometry; env geometry; p1 geometry; p2 geometry; p3 geometry; p4 geometry;
  ux float8; uy float8; ln float8; sl_a geometry; sl_b geometry; rows_ int; n int; removed int := 0; it int := 0; sw float8 := 9; sd float8 := 18; d float8;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_typeof(p_plan#>'{parking,bays}') <> 'array' then return p_plan; end if;
  cap := public.fn_parking_code_cap(p_ogc_fid, p_plan);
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

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field_core_v7(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare cfg jsonb := (select value from training.ai_config where key = 'mf_parking_field'); f jsonb; f2 jsonb; cells geometry; net geometry;
  runs jsonb := '[]'::jsonb; total int := 0; minb int; dr jsonb; old_total int; pk_sf float8; dv_sf float8; bl_sf float8; req int;
  outp jsonb; cap int; cap0v int; upj jsonb; rules text[]; f_old int; f_new int; ch_old jsonb; ch_new jsonb;
begin
  if p_plan is null or p_plan ? 'error' or not (p_force or coalesce(nullif(current_setting('mf.parking_field', true), ''), case when coalesce((cfg->>'live')::boolean, false) then 'on' else 'off' end) = 'on') then return p_plan; end if;
  -- under a parking-code maximum (UZO) that the plan's requirement reaches, search for the capped count from the start, so the
  -- whole time budget goes to laying that many stalls efficiently
  declare cap0 int;
  begin
    if public.fn_parking_code(p_ogc_fid, 'multifamily')->'max_by_type' is not null then
      cap0 := public.fn_parking_code_cap(p_ogc_fid, public.fn_mf_unit_program_feedback(p_ogc_fid, p_plan || jsonb_build_object('typology', 'multifamily')));
      -- the home count is settled again with the capped stalls, and can come out a home or two lower: cap at that count too
      if cap0 is not null then
        cap0 := least(cap0, coalesce(public.fn_parking_code_cap(p_ogc_fid, public.fn_mf_unit_program_feedback(p_ogc_fid, p_plan || jsonb_build_object('typology', 'multifamily',
                  'metrics', (p_plan->'metrics') || jsonb_build_object('stalls', cap0)))), cap0));
      end if;
    end if;
    cap0v := cap0;
    f := public.fn_mf_parking_field_v7(p_ogc_fid, p_plan, null,
           case when cap0 is not null and coalesce((p_plan#>>'{metrics,stalls_required}')::int, (p_plan#>>'{metrics,stalls}')::int, 0) >= cap0 then cap0 end);
  exception when query_canceled then raise; when others then
    f := public.fn_mf_parking_field_v7(p_ogc_fid, p_plan);
  end;
  if f ? 'error' or coalesce((f->>'stalls')::int, 0) <= 0 then
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', coalesce(f->>'error', 'no stalls fit')));
  end if;
  minb := coalesce((cfg->>'min_bay_stalls')::int, 3);
  declare up jsonb; h numeric; pr numeric; dem numeric;
  begin
    up := public.fn_mf_unit_program_feedback(p_ogc_fid, p_plan || jsonb_build_object('typology', 'multifamily',
            'metrics', (p_plan->'metrics') || jsonb_build_object('stalls', (f->>'stalls')::int)));
    upj := up;
    h := coalesce((up#>>'{metrics,units}')::numeric, (p_plan#>>'{metrics,units_est}')::numeric, 0);
    pr := coalesce((p_plan#>>'{metrics,stalls_required}')::numeric / nullif((p_plan#>>'{metrics,units_est}')::numeric, 0), 0);
    dem := (select sum((t->>'units')::numeric * (t->>'parking_ratio')::numeric) from jsonb_array_elements(up#>'{metrics,unit_program,by_type}') t);
    req := ceil(greatest(coalesce((p_plan#>>'{metrics,stalls_required}')::numeric, 0), h * pr, coalesce(dem, 0)) * (1 + coalesce((cfg->>'reserve_pct')::numeric, 0)))::int;
  exception when others then
    req := ceil(coalesce((p_plan#>>'{metrics,stalls_required}')::numeric, 0) * (1 + coalesce((cfg->>'reserve_pct')::numeric, 0)))::int;
  end;
  -- the pro forma counts at least the plan's homes at the default parking ratio (fn_mf_unit_mix), so the trim never draws fewer
  req := greatest(coalesce(req, 0), ceil(coalesce((p_plan#>>'{metrics,units}')::numeric, (p_plan#>>'{metrics,units_est}')::numeric, 0)
           * coalesce((select sum(u.default_mix_pct / 100.0 * coalesce(public.fn_parking_code_type_ratio(public.fn_parking_code(p_ogc_fid, 'multifamily'), u.unit_type, u.parking_ratio), u.parking_ratio)) from public.unit_spec u where u.typology = 'multifamily'), 0) - 0.001)::int);
  -- never more than the parking code allows (the UZO caps stalls per home): the requirement and the trim stay under it
  -- one cap for the whole redraw: the code maximum for the homes by type the plan holds before the redraw (in the UZO the
  -- per-type ratios equal the maximums, so the unit program's parking demand lands on this same count)
  cap := coalesce(cap0v, public.fn_parking_code_cap(p_ogc_fid, coalesce(upj, p_plan)));
  if cap is not null then req := least(req, cap); end if;
  if coalesce((cfg->>'trim_to_required')::boolean, false) and req > 0 and (f->>'stalls')::int > req then
    declare prev text := current_setting('mf.parking_angle', true);
    begin
      perform set_config('mf.parking_angle', f->>'angle', true); perform set_config('mf.parking_phase', f->>'phase', true);
      -- the trim aims a little over the requirement, since whole runs too short to keep fall away after it; and steps up if it lands short
      declare m float8;
      begin
        foreach m in array array[1.03, 1.08, 1.15, 1.0] loop
          f2 := public.fn_mf_parking_field_v7(p_ogc_fid, p_plan, null, least(ceil(req * m)::int, (f->>'stalls')::int, coalesce(cap, 1000000)));
          exit when not (f2 ? 'error') and coalesce((f2->>'stalls')::int, 0) >= req and coalesce((f2->>'stalls')::int <= cap, true);
        end loop;
        -- the chosen offset cannot be trimmed to the requirement (or under the code maximum): search every orientation and
        -- offset again for that target, on its own short budget past the shared deadline
        if f2 ? 'error' or coalesce((f2->>'stalls')::int, 0) < req or coalesce((f2->>'stalls')::int > cap, false) then
          declare dl text := current_setting('mf.parking_deadline', true); bm text := current_setting('mf.parking_budget_ms', true);
          begin
            perform set_config('mf.parking_phase', '', true); perform set_config('mf.parking_angle', '', true);
            perform set_config('mf.parking_deadline', '', true); perform set_config('mf.parking_budget_ms', '1600', true);
            f2 := public.fn_mf_parking_field_v7(p_ogc_fid, p_plan, null, least(ceil(req * 1.03)::int, coalesce(cap, 1000000)));
            perform set_config('mf.parking_deadline', coalesce(dl, ''), true); perform set_config('mf.parking_budget_ms', coalesce(bm, ''), true);
          end;
        end if;
      end;
      perform set_config('mf.parking_angle', coalesce(prev, ''), true); perform set_config('mf.parking_phase', '', true);
    exception when query_canceled then raise;
      when others then perform set_config('mf.parking_angle', coalesce(prev, ''), true); perform set_config('mf.parking_phase', '', true); f2 := jsonb_build_object('error', sqlerrm);
    end;
    if not (f2 ? 'error') and coalesce((f2->>'stalls')::int, 0) >= req and (coalesce((f2->>'stalls')::int <= cap, true) or (f->>'stalls')::int > cap) then f := f2; end if;
  end if;
  cells := st_setsrid(st_geomfromtext(f->>'cells'), 2274);
  net := st_makevalid(st_snaptogrid(st_setsrid(st_geomfromtext(f->>'net'), 2274), 0.01));
  declare net_o geometry := st_buffer(st_buffer(net, -4, 'join=mitre'), 4, 'join=mitre'); site geometry := (select st_setsrid(geom_2274, 2274) from public.parcels where ogc_fid = p_ogc_fid);
  begin
    if (select count(*) from st_dump(st_collectionextract(st_makevalid(net_o), 3)) d where st_area(d.geom) > 100) = 1 then net := net_o;
    else
      -- at least strip the hairline slivers (under 2 ft wide) left where pieces of aisle meet
      net_o := st_buffer(st_buffer(net, -1, 'join=mitre'), 1, 'join=mitre');
      if (select count(*) from st_dump(st_collectionextract(st_makevalid(net_o), 3)) d where st_area(d.geom) > 100) = 1 then net := net_o; end if;
    end if;
    select d.geom into net from st_dump(st_collectionextract(st_makevalid(net), 3)) d order by st_dwithin(d.geom, st_boundary(site), 1) desc, st_area(d.geom) desc limit 1;
    cells := (select st_collect(c.geom) from st_dump(cells) c where st_dwithin(c.geom, net, 1));
    -- a trim lands on whole double-loaded slots, so it can pass the code maximum by a few stalls: leave out the ones farthest
    -- from the buildings (they become planting at the row ends)
    if cap is not null and st_numgeometries(cells) > cap and st_numgeometries(cells) - cap <= greatest(12, ceil(cap * 0.15)) then
      cells := (select st_collect(z.g) from (select c.geom g from st_dump(cells) c
                  order by st_distance(c.geom, (select st_setsrid(st_union(public.fn_try_geojson_2274(b->'geom_2274')), 2274) from jsonb_array_elements(p_plan->'buildings') b where b ? 'geom_2274')) desc
                  offset st_numgeometries(cells) - cap) z);
    end if;
  end;
  select coalesce(jsonb_agg(jsonb_build_object('geom', st_asgeojson(st_transform(b.g, 4326), 9)::jsonb, 'geom_2274', st_asgeojson(b.g, 6, 2)::jsonb, 'stalls', b.n, 'area_sqft', round(st_area(b.g)))), '[]'::jsonb),
         coalesce(sum(b.n), 0)::int, coalesce(sum(st_area(b.g)), 0)
    into runs, total, pk_sf
  from (select d.geom g, (select count(*) from st_dump(cells) c where st_within(st_pointonsurface(c.geom), d.geom))::int n
        from st_dump(st_unaryunion(st_buffer(cells, 0.05, 'join=mitre'))) d) b where b.n >= minb;
  select jsonb_agg(jsonb_build_object('geom', st_asgeojson(st_transform(d.geom, 4326), 9)::jsonb, 'geom_2274', st_asgeojson(d.geom, 6, 2)::jsonb)), sum(st_area(d.geom))
    into dr, dv_sf from st_dump(st_collectionextract(st_makevalid(net), 3)) d where st_area(d.geom) > 100;
  old_total := (select sum((b->>'stalls')::int) from jsonb_array_elements(p_plan->'parking'->'bays') b);
  bl_sf := coalesce((p_plan#>>'{metrics,footprint_sqft}')::float8, 0);
  outp := p_plan || jsonb_build_object('parking', jsonb_build_object('bays', runs, 'stalls', total), 'drives', coalesce(dr, p_plan->'drives'),
      'parking_field', jsonb_build_object('applied', true, 'stalls', total, 'stalls_before', old_total, 'stalls_required', req, 'stalls_fit', f->'stalls_max',
        'angle', f->>'angle', 'phase', f->'phase', 'trimmed_to', f->'trimmed_to',
        'paved_sf_per_stall', round((pk_sf + coalesce(dv_sf, 0)) / nullif(total, 0)), 'aisle_share', round((coalesce(dv_sf, 0) / nullif(pk_sf + coalesce(dv_sf, 0), 0))::numeric, 3),
        'basis', 'double-loaded modules of whole stalls opening onto a drive aisle, one spine from the street entry; only the pavement the stalls use; the orientation and offset with the least pavement per stall; trimmed to the requirement by whole runs nearest the buildings; off buildings plus a walk, the amenity and the side setback'),
      'metrics', (p_plan->'metrics') || jsonb_build_object('stalls', total, 'parking_sqft', round(pk_sf), 'drives_sqft', round(coalesce(dv_sf,0)),
         'impervious_sqft', round(bl_sf + pk_sf + coalesce(dv_sf, 0)), 'parking_ratio_provided', round(total / nullif((p_plan#>>'{metrics,units_est}')::numeric, 0), 2)));
  if total = 0 or total < least(req, coalesce(old_total, req)) then
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'the redrawn parking holds fewer stalls than required and than drawn before',
      'stalls', total, 'stalls_required', req, 'stalls_before', old_total));
  end if;
  if cap is not null and total > cap then
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'the redrawn parking holds more stalls than the parking code allows',
      'stalls', total, 'stalls_code_max', cap));
  end if;
  outp := jsonb_set(outp, '{parking_field,stalls_code_max}', coalesce(to_jsonb(cap), 'null'::jsonb));
  if cap is not null then
    -- the plan's parking targets follow the code maximum too, so every view shows the same requirement
    outp := jsonb_set(outp, '{metrics}', (outp->'metrics') || jsonb_build_object('stalls_code_max', cap,
              'stalls_required', least(coalesce((outp#>>'{metrics,stalls_required}')::int, cap), cap),
              'stalls_market_target', least(coalesce((outp#>>'{metrics,stalls_market_target}')::int, cap), cap)));
  end if;
  rules := public.fn_mf_layout_rules();
  begin
    ch_old := public.fn_mf_design_checks(p_ogc_fid, p_plan); ch_new := public.fn_mf_design_checks(p_ogc_fid, outp);
    f_old := (select count(*) from jsonb_array_elements_text(coalesce(ch_old->'fails', '[]'::jsonb)) x where x = any(rules));
    f_new := (select count(*) from jsonb_array_elements_text(coalesce(ch_new->'fails', '[]'::jsonb)) x where x = any(rules));
  exception when others then f_old := 0; f_new := 1; end;
  if f_new > f_old then
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'the redrawn parking fails more layout rules',
      'fails_before', ch_old->'fails', 'fails_after', ch_new->'fails', 'stalls', total));
  end if;
  return outp;
end $function$;
