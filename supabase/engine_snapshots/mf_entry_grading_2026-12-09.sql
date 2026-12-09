-- Engine snapshot 2026-12-09: apartment entry grading (fn_mf_entry_grading, gate fn_mf_apply_entry_grading), wired into
-- fn_generate_mf_site_plan_v2_app before the unit program; unit mix and per-building allocation use floor area minus the
-- buried first-floor strip (metrics.nonunit_gsf / buildings[].nonunit_sf). Config: training.ai_config mf_entry_grading (enabled=false).

CREATE OR REPLACE FUNCTION public.fn_generate_mf_site_plan_v2_app(p_ogc_fid integer, p_typology text, p_seed integer, p_pins jsonb, p_parent uuid, p_persist boolean, p_context_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
-- The app's apartment call (2026-11-30): fn_generate_mf_site_plan_v2, then, for the parcel's default plan only (seed 1,
-- no pins, no parent, multifamily), the stored notes (fn_mf_feedback_steer_plan). A plan the user is shaping by hand
-- (pins, another option) is theirs and is returned as the engine drew it.
declare base jsonb;
begin
  declare pu jsonb := public.fn_resolve_permitted_uses(p_ogc_fid); begin
    if coalesce((pu->'as_of_right'->>'multi_family')::boolean, true) = false and coalesce((pu->'as_of_right'->>'two_family')::boolean, false) = false
       and coalesce((pu->'as_of_right'->>'single_family')::boolean, false) = true
       and coalesce((public.fn_attached_home_rules(p_ogc_fid)->>'attached_permitted')::boolean, false) = false then
      return public.fn_generate_sf_seed(p_ogc_fid) || jsonb_build_object('redirected_from', 'apartments', 'redirect_reason', 'single-family is the only residential use permitted as of right');
    end if;
  exception when query_canceled then raise; when others then null; end;
  base := public.fn_generate_mf_site_plan_v2(p_ogc_fid, p_typology, p_seed, p_pins, p_parent, p_persist, p_context_id);
  if base is null or base ? 'error' or coalesce(p_seed, 1) <> 1 or p_parent is not null
     or (p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0)
     or lower(coalesce(p_typology, 'multifamily')) <> 'multifamily' then return public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_entry_grading(p_ogc_fid, case when p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0 then base else public.fn_mf_apply_parking_field(p_ogc_fid, base) end)); end if;
  -- the market's unit program on every apartment plan (owner 2026-11-30; training.ai_config mf_unit_program): homes and mix sized to the rent comps
  -- building floors graded to the paving; buried first-floor wall holds no homes (owner 2026-12-09; training.ai_config mf_entry_grading.enabled)
  -- surface parking redrawn as a field of whole stalls on double-loaded aisles (owner 2026-12-08; training.ai_config mf_parking_field.live)
  return public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_entry_grading(p_ogc_fid, public.fn_mf_apply_parking_field(p_ogc_fid, public.fn_mf_units_first_pick(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id),
           public.fn_mf_feedback_steer_plan(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id), base)))));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_apply_entry_grading(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Gate for fn_mf_entry_grading (owner 2026-12-09: 3D, 2D, grading and pro forma work in tandem). On when training.ai_config
-- mf_entry_grading.enabled or guc mf.entry_grading = 'on'; 'off' forces it off. Any error returns the plan unchanged with a reason.
declare on_ boolean := coalesce(nullif(current_setting('mf.entry_grading', true), ''),
  (select case when (value->>'enabled')::boolean then 'on' else 'off' end from training.ai_config where key = 'mf_entry_grading'), 'off') = 'on';
begin
  if not on_ or p_plan is null or p_plan ? 'error' then return p_plan; end if;
  return public.fn_mf_entry_grading(p_ogc_fid, p_plan);
exception when query_canceled then raise; when others then
  return p_plan || jsonb_build_object('entry_grading', jsonb_build_object('status', 'error', 'reason', sqlerrm));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_entry_grading(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Building floors on a sloped apartment site, the same way the 3D view grades them (render3d/terrain gradeSite):
-- the paving is one plane fitted to the ground under it (at most paving_grade_max); a building whose wall is within
-- entry_walk_ft of the paving takes its floor from that plane where the two meet, plus entry_rise_ft. It may sit up to
-- one ground story into the ground (owner, 12-09); deeper, it stays on the mean ground under it and its entry step is
-- reported. First-floor wall where the ground outside stands more than unit_wall_buried_ft above the floor is buried:
-- no homes along it, so that strip of the first floor (half the depth of a double-loaded bar) is non-residential space.
-- Writes per building: pad_elevation_ft, entry_tied, entry_step_ft, buried_wall_ft, buried_wall_share, nonunit_sf; and
-- metrics.nonunit_gsf, the floor area the homes cannot use. The unit program and the pro forma read these.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_entry_grading');
  pav geometry; pts geometry; zs float8[]; xs float8[]; ys float8[]; n int; mx float8; my float8; mz float8;
  sxx float8; sxy float8; syy float8; sxz float8; syz float8; det float8; a float8 := 0; b float8 := 0; g float8; gmax float8;
  rise float8; walk float8; story float8; bur float8; step float8; dl float8; blds jsonb := '[]'::jsonb; bj jsonb; bg geometry;
  near geometry; zcourt float8; zfloor float8; zmean float8; zhi float8; zlo float8; tied boolean; ring geometry; per float8; bw float8; dep float8;
  nonunit float8; tot_nonunit float8 := 0; ramp float8; dist float8; gap float8; unreach int := 0; reach boolean; pbound geometry; cut float8; udep float8; c geometry; probe geometry; tr raster;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_array_length(coalesce(p_plan->'buildings','[]'::jsonb)) = 0 then return p_plan; end if;
  rise := (cfg->>'entry_rise_ft')::float8; walk := (cfg->>'entry_walk_ft')::float8; story := (cfg->>'ground_story_ft')::float8;
  bur := (cfg->>'unit_wall_buried_ft')::float8; step := (cfg->>'sample_ft')::float8; dl := (cfg->>'double_loaded_min_depth_ft')::float8;
  gmax := (cfg->>'paving_grade_max')::float8; ramp := coalesce((cfg->>'entry_ramp_max')::float8, 1.0/12);
  cut := coalesce((cfg->>'cut_slope_h_per_v')::float8, 3);
  udep := coalesce((cfg->>'unit_depth_ft')::float8, (select sum(u.depth_ft * u.default_mix_pct) / nullif(sum(u.default_mix_pct), 0) from public.unit_spec u where u.typology = 'multifamily'));
  pbound := (select st_boundary(st_setsrid(pp.geom_2274, 2274)) from public.parcels pp where pp.ogc_fid = p_ogc_fid);
  select rast into tr from public.parcel_topo where ogc_fid = p_ogc_fid;
  if tr is null then perform public.fn_parcel_topo(p_ogc_fid); select rast into tr from public.parcel_topo where ogc_fid = p_ogc_fid; end if;
  if tr is null then return p_plan || jsonb_build_object('entry_grading', jsonb_build_object('status', 'no terrain')); end if;
  pav := (select st_union(g0) from (select public.fn_try_geojson_2274(x->'geom_2274') g0 from jsonb_array_elements(coalesce(p_plan->'drives','[]'::jsonb)) x
          union all select public.fn_try_geojson_2274(x->'geom_2274') from jsonb_array_elements(coalesce(p_plan#>'{parking,bays}','[]'::jsonb)) x) z where g0 is not null);
  if pav is null or st_isempty(pav) then return p_plan || jsonb_build_object('entry_grading', jsonb_build_object('status', 'no paving')); end if;
  pav := st_setsrid(pav, 2274);
  -- the court plane: least squares on the ground under the paving, gradient held to paving_grade_max
  pts := st_setsrid(st_collect(array(select st_centroid(sg.geom) from st_squaregrid(step, pav) sg where st_intersects(st_centroid(sg.geom), pav))), 2274);
  select array_agg(st_x(d.geom) order by d.ord), array_agg(st_y(d.geom) order by d.ord), array_agg(t.z_ft order by d.ord) into xs, ys, zs
    from st_dumppoints(pts) with ordinality d(path, geom, ord), lateral (select st_value(tr, 1, d.geom, true, 'bilinear') z_ft) t where t.z_ft is not null;
  n := coalesce(array_length(zs, 1), 0);
  if n < 3 then return p_plan || jsonb_build_object('entry_grading', jsonb_build_object('status', 'no terrain under the paving')); end if;
  select avg(x), avg(y), avg(z) into mx, my, mz from unnest(xs, ys, zs) u(x, y, z);
  select sum((x-mx)^2), sum((x-mx)*(y-my)), sum((y-my)^2), sum((x-mx)*(z-mz)), sum((y-my)*(z-mz)) into sxx, sxy, syy, sxz, syz from unnest(xs, ys, zs) u(x, y, z);
  det := sxx * syy - sxy * sxy;
  if abs(det) > 1e-6 then a := (sxz * syy - syz * sxy) / det; b := (syz * sxx - sxz * sxy) / det; end if;
  g := sqrt(a * a + b * b);
  if g > gmax then a := a * gmax / g; b := b * gmax / g; end if;
  for bj in select x from jsonb_array_elements(p_plan->'buildings') x loop
    bg := public.fn_try_geojson_2274(bj->'geom_2274');
    if bg is null then blds := blds || bj; continue; end if;
    bg := st_setsrid(bg, 2274);
    select avg(t.z_ft), max(t.z_ft), min(t.z_ft) into zmean, zhi, zlo
      from st_squaregrid(step, bg) sg, lateral (select st_value(tr, 1, st_centroid(sg.geom), true, 'bilinear') z_ft) t where st_intersects(st_centroid(sg.geom), bg) and t.z_ft is not null;
    if zmean is null then blds := blds || bj; continue; end if;
    near := st_closestpoint(pav, bg);
    zcourt := mz + a * (st_x(near) - mx) + b * (st_y(near) - my);
    tied := false; zfloor := zmean;
    if st_distance(bg, pav) <= walk then
      if zhi - (zcourt + rise) <= story and (zcourt + rise) - zlo <= story then tied := true; zfloor := zcourt + rise; end if;
    end if;
    bw := 0; per := st_perimeter(bg);
    if tied then
      ring := st_exteriorring(st_geometryn(st_multi(bg), 1)); c := st_centroid(bg);
      probe := st_setsrid(st_collect(array(
        select st_translate(p, (st_x(p) - st_x(c)) / nullif(st_distance(p, c), 0) * 1.5, (st_y(p) - st_y(c)) / nullif(st_distance(p, c), 0) * 1.5)
        from generate_series(0, greatest(1, floor(per / step)::int) - 1) k, lateral (select st_lineinterpolatepoint(ring, (k + 0.5) / greatest(1, floor(per / step))) p) pp)), 2274);
      select coalesce(sum(case when t.z_ft - zfloor > bur and (pbound is null or st_distance(d.geom, pbound) < cut * (t.z_ft - zfloor - bur)) then 1 else 0 end), 0)::float8 / nullif(count(*), 0) * per into bw
        from st_dump(probe) d, lateral (select st_value(tr, 1, d.geom, true, 'bilinear') z_ft) t where t.z_ft is not null;
    end if;
    dep := (select least(st_distance(st_pointn(e, 1), st_pointn(e, 2)), st_distance(st_pointn(e, 2), st_pointn(e, 3))) from (select st_exteriorring(st_orientedenvelope(bg)) e) z);
    dep := case when dep >= dl then dep / 2 else dep end; dep := least(dep, coalesce(udep, dep));
    nonunit := least(st_area(bg), coalesce(bw, 0) * dep);
    if abs(zfloor - zcourt - rise) > greatest(st_distance(bg, pav), 1) * ramp then unreach := unreach + 1; end if;
    tot_nonunit := tot_nonunit + nonunit;
    blds := blds || (bj || jsonb_build_object('pad_elevation_ft', round(zfloor::numeric, 1), 'entry_tied', tied,
      'entry_step_ft', case when st_distance(bg, pav) <= walk then round((zfloor - zcourt)::numeric, 1) end, 'entry_dist_ft', round(st_distance(bg, pav)::numeric, 1), 'entry_gap_ft', round((zfloor - zcourt - rise)::numeric, 1),
      'entry_reachable', abs(zfloor - zcourt - rise) <= greatest(st_distance(bg, pav), 1) * ramp,
      'ground_low_ft', round(zlo::numeric, 1), 'ground_high_ft', round(zhi::numeric, 1),
      'buried_wall_ft', round(coalesce(bw, 0)::numeric), 'buried_wall_share', round((coalesce(bw, 0) / nullif(per, 0))::numeric, 2), 'nonunit_sf', round(nonunit::numeric)));
  end loop;
  return p_plan || jsonb_build_object('buildings', blds,
    'metrics', coalesce(p_plan->'metrics', '{}'::jsonb) || jsonb_build_object('nonunit_gsf', round(tot_nonunit::numeric)),
    'entry_grading', jsonb_build_object('status', 'graded', 'court_slope_pct', round((least(g, gmax) * 100)::numeric, 1),
      'court_plane', jsonb_build_object('x0', round(mx::numeric, 2), 'y0', round(my::numeric, 2), 'z0_ft', round(mz::numeric, 2), 'dzdx', a, 'dzdy', b),
      'unreachable_entries', unreach, 'ramp_max', ramp, 'nonunit_gsf', round(tot_nonunit::numeric), 'source', 'fn_mf_entry_grading (owner 2026-12-09)'));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_unit_mix(p_ogc_fid integer, p_plan jsonb, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_set text := coalesce(p_opt->>'assumption_set', (select set_id from cost.assumption_set where is_default order by created_on desc limit 1));
  tk jsonb := public.fn_plan_takeoff(p_plan);
  v_product text := coalesce(p_opt->>'product', tk->>'product');
  v_jur text := coalesce(p_opt->>'jurisdiction', cost.fn_parcel_jurisdiction(p_ogc_fid));
  v_market text; cp jsonb; op jsonb; fin jsonb; mx jsonb; pa jsonb;
  eff numeric; net numeric; occ numeric; fixed numeric; other numeric; bad numeric; mgmt numeric;
  plan_units numeric := (tk->>'units')::numeric; stalls numeric := (tk->>'stalls')::numeric; maxu numeric; park numeric; def_pr numeric;
  lo_p numeric; hi_p numeric; ty text[] := array['studio','1br','2br','3br'];
  sf numeric[] := '{}'; m numeric[] := '{}'; lo numeric[] := '{}'; hi numeric[] := '{}'; pr numeric[] := '{}'; rent numeric[] := '{}'; x jsonb; i int;
  best record; cnt numeric[]; comp_val numeric; comp_n numeric; comp_sf numeric; comp_pr numeric; mixj jsonb := '{}'::jsonb; bj jsonb := '[]'::jsonb;
begin
  if v_product is null or v_product not like 'mf%' then return null; end if;
  if jsonb_typeof(coalesce(p_plan->'unit_mix', p_plan #> '{metrics,unit_mix}')) = 'object' then return null; end if;
  select mc.market into v_market from public.market_county mc join public.jurisdictions j on j.county_fips = mc.county_fips where j.jurisdiction_key = v_jur;
  cp := cost.fn_mf_comp_program(v_market, coalesce((select jsonb_build_object('lat', pp.lat, 'lon', pp.lon) from public.parcels pp where pp.ogc_fid = p_ogc_fid), '{}'::jsonb) || p_opt);
  if cp is null then return jsonb_build_object('available', false, 'reason', 'no rent comps loaded for ' || coalesce(v_market, v_jur, 'this parcel')); end if;
  pa := cost.fn_assumptions(v_set, v_product); op := cost.fn_assumptions(v_set, 'op_mf'); fin := cost.fn_assumptions(v_set, 'fin_mf'); mx := cost.fn_assumptions(v_set, 'mix_mf');
  eff := coalesce((p_opt #>> '{overrides,efficiency}')::numeric, (pa #>> '{efficiency,value}')::numeric);
  occ := coalesce((p_opt #>> '{fin_overrides,stabilized_occupancy}')::numeric, (fin #>> '{stabilized_occupancy,value}')::numeric);
  lo_p := coalesce((p_opt->>'mix_share_floor_pctile')::numeric, (mx #>> '{share_floor_pctile,value}')::numeric);
  hi_p := coalesce((p_opt->>'mix_share_cap_pctile')::numeric, (mx #>> '{share_cap_pctile,value}')::numeric);
  -- floor area along buried first-floor wall holds no homes (fn_mf_entry_grading, owner 2026-12-09); cost stays on full GSF
  net := ((tk->>'gsf')::numeric - coalesce(nullif(p_plan #>> '{metrics,nonunit_gsf}', '')::numeric, 0)) * eff;
  if net is null or net <= 0 or occ is null or lo_p is null or hi_p is null then
    return jsonb_build_object('available', false, 'reason', 'missing input: building area, efficiency, stabilized occupancy or mix share percentiles');
  end if;
  select sum((a.value->>'value')::numeric) into fixed from jsonb_each(op) a
    where a.key in ('payroll_per_unit','utilities_per_unit','repairs_per_unit','contract_services_per_unit','marketing_per_unit','ga_per_unit','insurance_per_unit','replacement_reserve_per_unit');
  other := coalesce((op #>> '{other_income_per_occupied_unit,value}')::numeric, 0);
  bad := coalesce((op #>> '{bad_debt_pct,value}')::numeric, 0); mgmt := coalesce((op #>> '{mgmt_fee_pct,value}')::numeric, 0); fixed := coalesce(fixed, 0);
  select sum(u.default_mix_pct / 100.0 * u.parking_ratio) into def_pr from public.unit_spec u where u.typology = 'multifamily';
  maxu := coalesce((p_opt->>'max_units')::numeric, (p_plan #>> '{metrics,max_units}')::numeric,
    (select nullif(cs.compiled_context #>> '{legal,entitlement_capacity,max_units}', '')::numeric from planner.context_snapshot cs
      where cs.parcel_ogc_fid = p_ogc_fid and cs.is_current and cs.typology ilike 'multi%' order by cs.created_at desc limit 1));
  park := case when stalls > 0 and def_pr > 0 then greatest(stalls, coalesce(plan_units, 0) * def_pr) end;
  for i in 1 .. 4 loop
    select t into x from jsonb_array_elements(cp->'types') t where t->>'unit_type' = ty[i];
    if x is null then sf := sf || 1::numeric; m := m || 0::numeric; lo := lo || 0::numeric; hi := hi || 0::numeric; pr := pr || def_pr; rent := rent || null::numeric;
    else
      sf := sf || (x->>'net_sf')::numeric; rent := rent || (x->>'rent_month')::numeric;
      m := m || ((x->>'rent_month')::numeric * 12 * occ * (1 - bad) * (1 - mgmt) + other * occ * (1 - mgmt) - fixed);
      lo := lo || (select percentile_cont(lo_p) within group (order by s::numeric) from jsonb_array_elements_text(x->'shares') s)::numeric;
      hi := hi || (select percentile_cont(hi_p) within group (order by s::numeric) from jsonb_array_elements_text(x->'shares') s)::numeric;
      pr := pr || coalesce((select u.parking_ratio from public.unit_spec u where u.typology = 'multifamily' and u.unit_type = ty[i]), def_pr);
    end if;
  end loop;
  select q.* into best from (
    select g.a, g.b, g.c, g.d, g.avg_sf, g.avg_pr, floor(least(net / g.avg_sf, coalesce(maxu, 1e9), coalesce(park / nullif(g.avg_pr, 0), 1e9))) n,
           g.a * m[1] + g.b * m[2] + g.c * m[3] + g.d * m[4] per_unit
    from (select h.a, h.b, h.c, h.d, h.a * sf[1] + h.b * sf[2] + h.c * sf[3] + h.d * sf[4] avg_sf, h.a * pr[1] + h.b * pr[2] + h.c * pr[3] + h.d * pr[4] avg_pr
          from (select ga / 100.0 a, gb / 100.0 b, gc / 100.0 c, 1 - (ga + gb + gc) / 100.0 d
                from generate_series(ceil(lo[1] * 100)::int, floor(hi[1] * 100)::int) ga,
                     generate_series(ceil(lo[2] * 100)::int, floor(hi[2] * 100)::int) gb,
                     generate_series(ceil(lo[3] * 100)::int, floor(hi[3] * 100)::int) gc) h
          where h.d >= greatest(lo[4] - 0.005, 0) and h.d <= hi[4]) g) q
  order by case when public.fn_mf_objective() = 'units' then q.n end desc nulls last,
           q.n * q.per_unit desc, q.n desc limit 1;  -- units objective (owner: most homes, then return): most homes the area, parking and cap allow, then highest NOI
  if best.n is null or best.n < 1 then return jsonb_build_object('available', false, 'reason', 'no unit mix satisfies the comp share range on this building'); end if;
  cnt := array[round(best.n * best.a), 0, round(best.n * best.c), round(best.n * best.d)];
  cnt[2] := best.n - cnt[1] - cnt[3] - cnt[4];
  select sum((t->>'mix_pct')::numeric * sf[k]), sum((t->>'mix_pct')::numeric * pr[k]), sum((t->>'mix_pct')::numeric * m[k]) into comp_sf, comp_pr, comp_val
    from jsonb_array_elements(cp->'types') t join unnest(ty) with ordinality o(u, k) on o.u = t->>'unit_type';
  comp_n := floor(least(net / comp_sf, coalesce(maxu, 1e9), coalesce(park / nullif(comp_pr, 0), 1e9)));
  for i in 1 .. 4 loop
    if cnt[i] > 0 then mixj := mixj || jsonb_build_object(ty[i], cnt[i]); end if;
    bj := bj || jsonb_build_object('unit_type', ty[i], 'units', cnt[i], 'share', round(cnt[i] / best.n, 3), 'share_floor', round(lo[i], 3), 'share_cap', round(hi[i], 3),
      'net_sf', sf[i], 'rent_month', rent[i], 'noi_per_net_sf', round(m[i] / sf[i], 2), 'parking_ratio', pr[i]);
  end loop;
  return jsonb_strip_nulls(jsonb_build_object('available', true, 'basis', case when public.fn_mf_objective() = 'units' then 'most homes, then highest stabilized NOI, on the plan net area within the comp share range, the plan parking and the legal unit cap' else 'highest stabilized NOI on the plan net area within the comp share range, the plan parking and the legal unit cap' end,
    'units', best.n, 'units_plan', plan_units, 'unit_mix', mixj, 'avg_net_sf', round(best.avg_sf), 'net_sf', round(net), 'efficiency', eff,
    'binding', case when maxu is not null and best.n >= floor(maxu) then 'legal unit cap'
                    when park is not null and park / nullif(best.avg_pr, 0) < net / best.avg_sf then 'parking' else 'building area' end,
    'parking_stalls_basis', round(park), 'max_units_legal', maxu, 'by_type', bj,
    'noi_before_taxes', round(best.n * best.per_unit), 'noi_before_taxes_at_comp_average_mix', round(comp_n * comp_val), 'units_at_comp_average_mix', comp_n,
    'rent_comps', jsonb_strip_nulls(jsonb_build_object('n_properties', cp->'n_properties', 'as_of', cp->'as_of', 'local', cp->'local', 'radius_mi', cp->'radius_mi', 'nearest_mi', cp->'nearest_mi', 'properties', cp->'properties')),
    'share_range_percentiles', jsonb_build_array(lo_p, hi_p),
    'flags', case when coalesce((cp->>'local')::boolean, false) then '[]'::jsonb else jsonb_build_array('no_local_rent_comps: fewer than ' || coalesce(mx #>> '{comp_min_n,value}', 'the minimum') || ' comps within ' || coalesce(cp->>'radius_mi', 'the radius') || ' miles of the parcel, nearest ' || coalesce(cp->>'nearest_mi', 'unknown') || ' miles. Mix and rents come from the whole market set and may not fit this location') end || jsonb_build_array('mix_share_range_is_a_proxy_for_demand: no absorption or vacancy by unit type is loaded',
      'mix_objective_excludes_cost_differences_by_unit_type: kitchens, baths and capacity fees per unit are not in the objective')));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_unit_program_feedback(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare cfg jsonb := public.fn_mf_unit_program_cfg(); out jsonb; um jsonb; n int; seq text[]; blds jsonb := '[]'::jsonb; b jsonb;
  tot numeric; alloc int[]; rem numeric[]; i int; k int; pos int := 1; nb int; mix jsonb; t text; byt jsonb; wf boolean; cap_i numeric[]; wavg numeric; lvl numeric; gg geometry; over int := 0; hi int; dropped int := 0; wfinfo jsonb := '{"applied": false}'::jsonb; mixall jsonb := '{}'::jsonb; u_before int; cap_sum numeric := 0;
begin
  if p_plan is null or p_plan ? 'error' or not (p_force or coalesce((cfg->>'enabled')::boolean, false)) then return p_plan; end if;
  if lower(coalesce(p_plan->>'typology', 'multifamily')) not in ('multifamily', 'apartment') then return p_plan; end if;
  out := public.fn_mf_apply_unit_mix(p_ogc_fid, p_plan, '{}'::jsonb);
  um := out#>'{metrics,unit_program}';
  if um is null then
    return p_plan || jsonb_build_object('flags', coalesce(p_plan->'flags', '[]'::jsonb) || jsonb_build_array('unit_program_not_available'));
  end if;
  n := (um->>'units')::int;
  -- the homes in an interleaved order: the k-th home of a type sits at (k - 0.5) / count along the sequence
  select array_agg(ty order by (kk - 0.5) / cnt, ty) into seq
  from (select e.key ty, e.value::int cnt from jsonb_each_text(um->'unit_mix') e where e.value::int > 0) m, generate_series(1, m.cnt) kk;
  nb := coalesce(jsonb_array_length(p_plan->'buildings'), 0);
  if nb > 0 and seq is not null then
    select sum(greatest(coalesce((x->>'gsf')::numeric, 0) - coalesce((x->>'nonunit_sf')::numeric, 0), 0)) into tot from jsonb_array_elements(p_plan->'buildings') x;
    alloc := array_fill(0, array[nb]); rem := array_fill(0::numeric, array[nb]);
    for i in 1..nb loop
      b := p_plan->'buildings'->(i - 1);
      rem[i] := case when tot > 0 then n * greatest(coalesce((b->>'gsf')::numeric, 0) - coalesce((b->>'nonunit_sf')::numeric, 0), 0) / tot else n::numeric / nb end;
      alloc[i] := floor(rem[i]); rem[i] := rem[i] - alloc[i];
    end loop;
    k := n - (select sum(a) from unnest(alloc) a);
    for i in (select ord from unnest(rem) with ordinality r(v, ord) order by v desc, ord limit greatest(k, 0)) loop alloc[i] := alloc[i] + 1; end loop;
    wf := coalesce((cfg->>'window_fit')::boolean, false) or coalesce(current_setting('mf.window_fit', true), '') = 'on';
    if wf then
      select sum(e.value::numeric * s.width_ft) / nullif(sum(e.value::numeric), 0) into wavg
      from jsonb_each_text(um->'unit_mix') e join public.unit_spec s on s.typology = 'multifamily' and s.unit_type = e.key;
      cap_i := array_fill(1000000::numeric, array[nb]); u_before := n;
      if wavg is not null then
        for i in 1..nb loop
          b := p_plan->'buildings'->(i - 1);
          gg := case when b ? 'geom_2274' then st_setsrid(st_geomfromgeojson(b->'geom_2274'), 2274) end;
          lvl := coalesce(nullif(b->>'residential_levels', '')::numeric, nullif(b->>'stories', '')::numeric, nullif(b->>'floors', '')::numeric, 1);
          if gg is not null and not st_isempty(gg) then cap_i[i] := floor(greatest(st_perimeter(gg) * greatest(lvl, 1) - coalesce((b->>'buried_wall_ft')::numeric, 0), 0) / wavg); end if;
          if alloc[i] > cap_i[i] then over := over + (alloc[i] - cap_i[i]::int); alloc[i] := cap_i[i]::int; end if;
        end loop;
        while over > 0 loop
          select ord into hi from unnest(cap_i) with ordinality c(v, ord) where c.v - alloc[ord] >= 1 order by c.v - alloc[ord] desc, ord limit 1;
          exit when hi is null;
          alloc[hi] := alloc[hi] + 1; over := over - 1; hi := null;
        end loop;
        dropped := over;
        wfinfo := jsonb_build_object('applied', true, 'version', 'window_fit_v1', 'weighted_unit_width_ft', round(wavg, 1), 'homes_before', u_before, 'homes_dropped', dropped, 'source', 'building perimeter / unit_spec widths x levels');
      end if;
    end if;
    for i in 1..nb loop
      mix := '{}'::jsonb;
      for k in pos .. pos + alloc[i] - 1 loop t := seq[k]; mix := mix || jsonb_build_object(t, coalesce((mix->>t)::int, 0) + 1); end loop;
      pos := pos + alloc[i];
      blds := blds || ((p_plan->'buildings'->(i - 1)) || jsonb_build_object('units', alloc[i], 'unit_mix', mix));
    end loop;
    out := out || jsonb_build_object('buildings', blds);
  if dropped > 0 then
    select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into mixall from (select e.key k, sum(e.value::int) v from jsonb_array_elements(blds) x, jsonb_each_text(x->'unit_mix') e group by e.key) q;
    n := n - dropped;
    out := jsonb_set(jsonb_set(jsonb_set(out, '{metrics,units}', to_jsonb(n)), '{metrics,unit_program,units}', to_jsonb(n)), '{metrics,unit_program,unit_mix}', mixall);
    um := jsonb_set(jsonb_set(um, '{units}', to_jsonb(n)), '{unit_mix}', mixall);
  end if;
  end if;
  select coalesce(jsonb_object_agg(x->>'unit_type', jsonb_build_object('net_sf', x->'net_sf', 'rent_month', x->'rent_month')), '{}'::jsonb) into byt
  from jsonb_array_elements(coalesce(um->'by_type', '[]'::jsonb)) x;
  return out || jsonb_build_object(
    'flags', coalesce(p_plan->'flags', '[]'::jsonb) || jsonb_build_array('unit_program_from_market_v1'),
    'unit_program_feedback', jsonb_build_object('version', 'unit_program_feedback_v2', 'units_generator', p_plan#>'{metrics,units}',
      'units', um->'units', 'binding', um->'binding', 'unit_mix', um->'unit_mix', 'by_type', byt, 'avg_net_sf', um->'avg_net_sf',
      'rent_comps', um->'rent_comps', 'home_size', p_plan->'home_size', 'window_fit', wfinfo));
exception when others then
  return p_plan || jsonb_build_object('flags', coalesce(p_plan->'flags', '[]'::jsonb) || jsonb_build_array('unit_program_feedback_error'));
end $function$
;
