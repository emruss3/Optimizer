-- Engine release mf_level_site_2026-12-09 (Supabase okxrvetbzpoazrybhcqj), recorded with training.fn_engine_record_release.
-- Parking at the level of the buildings it serves (owner 12-09): when a building's entrance climbs more than
-- entry_climb_max_ft (3 ft) from its parking, fn_mf_level_site keeps that ground free of buildings and lays the site out
-- again (fn_generate_mf_site_plan_v2 with guc mf.no_build_2274). Kept when it fixes climbs, fails no more layout rules and
-- keeps level_homes_keep_min (90%) of the homes. Requests stay inside the 20 s API limit: leveling.pending + fn_mf_level_site_app.
-- Grading made faster (same results on the 58 test parcels): arrival points prefiltered per building; court shifts only in
-- the direction that helps, none when no shift within court_shift_max_ft can help.
--
-- fn_mf_solve_core (200 KB, not reproduced) gained two hunks, both inert while mf.no_build_2274 is empty:
--   after "flags := flags || to_jsonb('directional_setbacks_oriented_frame'::text);":
--     if coalesce(current_setting('mf.no_build_2274', true), '') <> '' then
--       rot := largest part of ST_Difference(rot, ST_Rotate(no_build, -theta, anchor)); flag level_site_no_build_v1
--   before "-- Rotated-frame union of every pinned footprint":
--     avoid := ST_Union(avoid, ST_Rotate(no_build, -theta, anchor))
-- training.ai_config mf_entry_grading: level_site true, level_max_passes 2, level_buffer_ft 10, level_time_budget_s 6,
-- level_homes_keep_min 0.9.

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
     or lower(coalesce(p_typology, 'multifamily')) <> 'multifamily' then
    base := public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_entry_grading(p_ogc_fid, case when p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0 then base else public.fn_mf_apply_parking_field(p_ogc_fid, base) end));
    -- buildings over the entrance climb limit: the site laid out again without them (fn_mf_level_site); never on a plan the user is shaping
    if p_parent is null and not (p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0) then
      base := public.fn_mf_level_site(p_ogc_fid, base, p_typology, p_seed, p_persist, p_context_id);
    end if;
    return base;
  end if;
  -- the market's unit program on every apartment plan (owner 2026-11-30; training.ai_config mf_unit_program): homes and mix sized to the rent comps
  -- building floors graded to the paving; buried first-floor wall holds no homes (owner 2026-12-09; training.ai_config mf_entry_grading.enabled)
  -- surface parking redrawn as a field of whole stalls on double-loaded aisles (owner 2026-12-08; training.ai_config mf_parking_field.live)
  return public.fn_mf_level_site(p_ogc_fid, public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_entry_grading(p_ogc_fid, public.fn_mf_apply_parking_field(p_ogc_fid, public.fn_mf_units_first_pick(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id),
           public.fn_mf_feedback_steer_plan(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id), base))))), p_typology, p_seed, p_persist, p_context_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_generate_mf_site_plan_v2(p_ogc_fid integer, p_typology text, p_seed integer, p_pins jsonb, p_parent uuid, p_persist boolean, p_context_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
-- g59: engine plan, then the frontage drafter's plan when, counted on one basis (homes the plan's floor area and stalls carry at the code parking ratio),
-- it is at least as many homes, breaks no more layout rules, and is better on homes or on failed checks. mf.frontage_gate = 'off' returns the engine plan.
-- g63: then the podium plan on overlay parcels whose brief calls for structured parking, under the approved pick rule.
declare base jsonb; alt jsonb; cur jsonb; pod jsonb; rules text[]; bchk jsonb; achk jsonb; cchk jsonb; pchk jsonb; bu numeric; bur numeric; au numeric; cu numeric; pu numeric;
  br int; ar int; pers jsonb; fair jsonb; ctx uuid; kind text := 'engine'; tol numeric; bal boolean := false; nomore boolean := coalesce((public.fn_mf_site_balance_cfg()->>'enabled')::boolean, false) and coalesce((public.fn_mf_site_balance_cfg()->>'no_more_failed_checks')::boolean, false);
begin
  base := public.fn_generate_mf_site_plan_v2_engine(p_ogc_fid, p_typology, p_seed, p_pins, p_parent, p_persist, p_context_id);
  if coalesce(nullif(current_setting('mf.frontage_gate', true), ''), 'on') <> 'on' or base is null or base ? 'error' or base ? 'ai_pick'
     or (p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0) or p_parent is not null or coalesce(p_seed, 1) <> 1
     or lower(coalesce(p_typology, 'multifamily')) <> 'multifamily' then return base; end if;
  cur := base; ctx := coalesce(nullif(base->>'context_id', '')::uuid, p_context_id);
  begin
    bchk := public.fn_mf_design_checks(p_ogc_fid, base); cchk := bchk;
    bur := coalesce((base#>>'{metrics,units_est}')::numeric, (base#>>'{metrics,units}')::numeric, 0); cu := bur;
    alt := public.fn_mf_frontage_plan_fitted(p_ogc_fid, ctx);
    -- the leveling pass (fn_mf_level_site) keeps buildings off ground too high above the parking: an alternative on it is not offered
    if public.fn_mf_plan_hits_no_build(alt) then alt := null; end if;
    if alt is not null and not (alt ? 'error') then
      rules := public.fn_mf_layout_rules();
      achk := public.fn_mf_design_checks(p_ogc_fid, alt); au := (alt#>>'{metrics,units}')::numeric;
      fair := public.fn_mf_plan_parked_program(p_ogc_fid, ctx, coalesce((base#>>'{metrics,gfa_sqft}')::numeric, (base#>>'{metrics,gsf}')::numeric),
                coalesce((base#>>'{metrics,stalls}')::numeric, (base#>>'{parking,stalls}')::numeric)::int);
      bu := case when coalesce((fair->>'uzo')::boolean, false) then greatest(coalesce((fair->>'u')::numeric, bur), bur) else coalesce((fair->>'u')::numeric, bur) end;
      br := (select count(*) from jsonb_array_elements_text(coalesce(bchk->'fails', '[]'::jsonb)) f where f = any(rules));
      ar := (select count(*) from jsonb_array_elements_text(coalesce(achk->'fails', '[]'::jsonb)) f where f = any(rules));
      bal := nomore and (achk->>'n_fail')::int < (bchk->>'n_fail')::int
        and exists(select 1 from jsonb_array_elements_text(coalesce(bchk->'fails', '[]'::jsonb)) f where public.fn_mf_site_balance_cfg()->'balance_rules' ? f)
        and not exists(select 1 from jsonb_array_elements_text(coalesce(achk->'fails', '[]'::jsonb)) f where public.fn_mf_site_balance_cfg()->'balance_rules' ? f)
        and (not (coalesce((public.fn_mf_site_balance_cfg()->>'tiebreak_only')::boolean, false) or coalesce(current_setting('mf.balance_tiebreak', true), '') = 'on')
             or au >= coalesce((public.fn_mf_ai_default_cfg()->>'units_within')::numeric, 0.98) * bu);
      if bal or (au >= bu and ar <= br and (au > bu or (achk->>'n_fail')::int < (bchk->>'n_fail')::int) and (not nomore or (achk->>'n_fail')::int <= (bchk->>'n_fail')::int)) then
        kind := 'frontage'; cchk := achk; cu := au;
        cur := alt || jsonb_build_object('plan_pattern', base->'plan_pattern', 'buildability', base->'buildability',
          'flags', coalesce(alt->'flags', '[]'::jsonb) || jsonb_build_array('engine_default_replaced_by_frontage_plan_v1'),
          'default_replaced', jsonb_build_object('site_balance_swap', bal and not (au >= bu), 'rule', case when bal and not (au >= bu) then 'the engine plan paves or builds over more of the site than approved plans do; this plan stays within those shares and fails fewer checks, with fewer homes. Otherwise: ' else '' end || 'homes counted as the plan''s floor area and stalls carry them at the code parking ratio: at least as many homes, no more layout-rule breaks, and more homes or fewer failed checks',
            'engine_generator', base->>'generator_version', 'engine_units_reported', bur, 'engine_units_parked', fair->'u', 'urban_zoning_overlay_no_parking_minimum', fair->'uzo', 'engine_fails', bchk->'fails', 'plan_fails', achk->'fails'));
      end if;
    end if;
  exception when others then cur := base; kind := 'engine'; end;
  begin
    if coalesce((public.fn_mf_ai_default_cfg()->>'enabled')::boolean, false)
       and (public.fn_get_planner_solver_brief(ctx, p_ogc_fid)#>>'{solver_brief,parking,strategy}') = 'structured' then
      pod := public.fn_generate_podium_site_plan(p_ogc_fid, 'multifamily', 1, ctx);
      if public.fn_mf_plan_hits_no_build(pod) then pod := null; end if;
      if pod is not null and not (pod ? 'error') and (coalesce((pod#>>'{metrics,uzo}')::boolean, false)
             or ((coalesce((public.fn_mf_ai_default_cfg()->>'podium_outside_uzo')::boolean, false) or coalesce(current_setting('mf.podium_outside_uzo', true), '') = 'on')
                 and coalesce((pod#>>'{metrics,stalls}')::numeric, 0) >= coalesce((pod#>>'{metrics,stalls_required}')::numeric, 1e9))) then
        tol := coalesce((public.fn_mf_ai_default_cfg()->>'units_within')::numeric, 1);
        pchk := public.fn_mf_design_checks(p_ogc_fid, pod); pu := coalesce((pod#>>'{metrics,units}')::numeric, 0);
        if (coalesce((public.fn_mf_ai_default_cfg()->>'podium_outside_uzo')::boolean, false) or coalesce(current_setting('mf.podium_outside_uzo', true), '') = 'on')
           and coalesce((public.fn_mf_unit_program_cfg()->>'enabled')::boolean, false) then
          pu := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, pod || jsonb_build_object('typology','multifamily'))#>>'{metrics,units}')::numeric, pu);
          cu := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, cur || jsonb_build_object('typology','multifamily'))#>>'{metrics,units}')::numeric, cu);
        end if;
        if pu >= tol * greatest(pu, cu) and (cu < tol * greatest(pu, cu) or (pchk->>'n_fail')::int < (cchk->>'n_fail')::int) and (not nomore or (pchk->>'n_fail')::int <= (cchk->>'n_fail')::int) then
          kind := 'podium';
          cur := pod || jsonb_build_object('plan_pattern', base->'plan_pattern', 'buildability', base->'buildability',
            'design_source', 'podium drafter v1 (structured parking), picked over the ' || case when cur ? 'default_replaced' then 'frontage plan' else 'engine default' end,
            'flags', coalesce(pod->'flags', '[]'::jsonb) || jsonb_build_array('first_plan_podium_pick_v1'),
            'default_replaced', jsonb_build_object('rule', 'overlay parcel whose brief calls for structured parking: within ' || tol || ' of most homes, then fewest failed checks; ties to the plan already chosen',
              'engine_generator', base->>'generator_version', 'engine_units_reported', bur, 'other_plan_units', cu, 'other_plan_fails', cchk->'fails', 'plan_fails', pchk->'fails'));
        end if;
      end if;
    end if;
  exception when others then null; end;
  if kind <> 'engine' and p_persist then
    begin pers := public.fn_mf_persist_plan(p_ogc_fid, ctx, cur, case kind when 'podium' then 'podium_v1' else 'mf_frontage_v2' end); cur := cur || coalesce(pers, '{}'::jsonb);
    exception when others then null; end;
  end if;
  return cur;
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_entry_grading_core(p_ogc_fid integer, p_plan jsonb, p_shift double precision)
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
-- no homes along it, so a strip one home deep along it is non-residential space. Ground that a 3:1 cut back to sill
-- height can clear inside the parcel is cut, not buried. Bars within structure_join_ft share one floor (as the 3D does);
-- a structure needs one accessible entrance (entry_reachable), each bar's door is door_reachable.
-- Writes per building: pad_elevation_ft, entry_tied, entry_step_ft, entry_dist_ft, entry_gap_ft, entry_reachable,
-- door_reachable, structure_group, buried_wall_ft, buried_wall_share, buried_wall_geom_2274, nonunit_sf; and
-- metrics.nonunit_gsf, the floor area the homes cannot use. The unit program and the pro forma read these.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_entry_grading');
  pav geometry; pts geometry; zs float8[]; xs float8[]; ys float8[]; n int; mx float8; my float8; mz float8;
  sxx float8; sxy float8; syy float8; sxz float8; syz float8; det float8; a float8 := 0; b float8 := 0; g float8; gmax float8;
  rise float8; walk float8; story float8; bur float8; step float8; dl float8; blds jsonb := '[]'::jsonb; bj jsonb; bg geometry;
  near geometry; zcourt float8; zfloor float8; zmean float8; zhi float8; zlo float8; tied boolean; ring geometry; per float8; bw float8; dep float8;
  nonunit float8; tot_nonunit float8 := 0; ramp float8; dist float8; gap float8; unreach int := 0; reach boolean; pbound geometry; cut float8; udep float8; join_ft float8;
  gs geometry[] := '{}'; idx int[] := '{}'; zms float8[] := '{}'; zhs float8[] := '{}'; zls float8[] := '{}'; zts float8[] := '{}'; cl int[]; fl float8[]; bline geometry; nn int; door geometry; zdg float8; fslope float8; uslope float8; elev boolean; acc text; arr_ft float8; imp float8; elev_min float8; flat_share float8; site_need float8; site_have float8; n_ne int; pgeom geometry; j int; arrive geometry; zarr float8; zarr_g float8; rlen float8; wmax float8; climb_max float8; climb_fails int; k0 int; nb int; c geometry; probe geometry; tr raster;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_array_length(coalesce(p_plan->'buildings','[]'::jsonb)) = 0 then return p_plan; end if;
  rise := (cfg->>'entry_rise_ft')::float8; walk := (cfg->>'entry_walk_ft')::float8; story := (cfg->>'ground_story_ft')::float8;
  bur := (cfg->>'unit_wall_buried_ft')::float8; step := (cfg->>'sample_ft')::float8; dl := (cfg->>'double_loaded_min_depth_ft')::float8;
  gmax := (cfg->>'paving_grade_max')::float8; ramp := coalesce((cfg->>'entry_ramp_max')::float8, 1.0/12);
  cut := coalesce((cfg->>'cut_slope_h_per_v')::float8, 3);
  join_ft := coalesce((cfg->>'structure_join_ft')::float8, 1.5 / 0.3048);
  arr_ft := coalesce((cfg->>'arrival_radius_ft')::float8, 50); imp := coalesce((cfg->>'impracticality_slope')::float8, 0.10);
  elev_min := coalesce((cfg->>'elevator_min_stories')::float8, 4);
  wmax := coalesce((cfg->>'walk_max')::float8, 0.05);
  climb_max := coalesce((cfg->>'entry_climb_max_ft')::float8, 3);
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
  -- the court may be set above or below its best fit (fn_mf_entry_grading tries shifts when an entrance fails)
  mz := mz + coalesce(p_shift, 0);
  -- pass 1: each bar's ground and the floor its walk to the paving would give it
  nb := jsonb_array_length(p_plan->'buildings');
  for j in 1 .. nb loop
    bj := p_plan->'buildings'->(j - 1);
    bg := public.fn_try_geojson_2274(bj->'geom_2274');
    if bg is null then continue; end if;
    bg := st_setsrid(bg, 2274);
    select avg(t.z_ft), max(t.z_ft), min(t.z_ft) into zmean, zhi, zlo
      from st_squaregrid(step, bg) sg, lateral (select st_value(tr, 1, st_centroid(sg.geom), true, 'bilinear') z_ft) t where st_intersects(st_centroid(sg.geom), bg) and t.z_ft is not null;
    if zmean is null then continue; end if;
    near := st_closestpoint(pav, bg);
    zcourt := mz + a * (st_x(near) - mx) + b * (st_y(near) - my);
    zfloor := null;
    if st_distance(bg, pav) <= walk and zhi - (zcourt + rise) <= story and (zcourt + rise) - zlo <= story then zfloor := zcourt + rise; end if;
    gs := gs || bg; idx := idx || j; zms := zms || zmean; zhs := zhs || zhi; zls := zls || zlo; zts := zts || zfloor;
  end loop;
  -- pass 2: bars standing within structure_join_ft of each other are one structure on one floor (same rule as the 3D,
  -- ui/massingData structures): the highest floor a bar's walk gives, else the mean of the bars' ground
  if coalesce(array_length(gs, 1), 0) > 0 then
    select array_agg(z.cid order by z.ord) into cl from (select u.ord, st_clusterdbscan(u.ug, eps := join_ft, minpoints := 1) over () cid from unnest(gs) with ordinality u(ug, ord)) z;
    select array_agg(z.fv order by z.ord) into fl from (
      select u.ord, coalesce(max(u.zt) filter (where u.zt is not null) over (partition by u.cid), avg(u.zm) over (partition by u.cid)) fv
      from unnest(cl, zts, zms) with ordinality u(cid, zt, zm, ord)) z;
  end if;
  -- pass 3: entries, buried wall and the floor area without homes, from the structure's floor
  for j in 1 .. nb loop
    bj := p_plan->'buildings'->(j - 1);
    k0 := array_position(idx, j);
    if k0 is null then blds := blds || bj; continue; end if;
    bg := gs[k0]; zfloor := fl[k0]; zhi := zhs[k0]; zlo := zls[k0];
    near := st_closestpoint(pav, bg);
    zcourt := mz + a * (st_x(near) - mx) + b * (st_y(near) - my);
    tied := st_distance(bg, pav) <= walk and abs(zfloor - (zcourt + rise)) < 0.05;
    per := st_perimeter(bg);
    ring := st_exteriorring(st_geometryn(st_multi(bg), 1)); c := st_centroid(bg);
    nn := greatest(1, floor(per / step)::int);
    -- wall probes 1.5 ft outside the wall; probes inside a joined bar are not outside wall. The buried stretches are kept
    -- as lines (buried_wall_geom_2274) so the ground-floor plan puts no homes along them.
    select coalesce(count(*) filter (where z.buried), 0)::float8 / nullif(count(*), 0) * per,
           st_linemerge(st_collect(st_linesubstring(ring, z.k::float8 / nn, (z.k + 1)::float8 / nn)) filter (where z.buried))
      into bw, bline
      from (select q.k, (t.z_ft - zfloor > bur and (pbound is null or st_distance(q.pt, pbound) < cut * (t.z_ft - zfloor - bur))) buried
            from (select k, st_setsrid(st_translate(pp.p, (st_x(pp.p) - st_x(c)) / nullif(st_distance(pp.p, c), 0) * 1.5, (st_y(pp.p) - st_y(c)) / nullif(st_distance(pp.p, c), 0) * 1.5), 2274) pt
                  from generate_series(0, nn - 1) k, lateral (select st_lineinterpolatepoint(ring, (k + 0.5) / nn) p) pp) q,
                 lateral (select st_value(tr, 1, q.pt, true, 'bilinear') z_ft) t
            where t.z_ft is not null and not exists (select 1 from unnest(gs) o(og) where not st_equals(o.og, bg) and st_intersects(o.og, q.pt))) z;
    dep := (select least(st_distance(st_pointn(e, 1), st_pointn(e, 2)), st_distance(st_pointn(e, 2), st_pointn(e, 3))) from (select st_exteriorring(st_orientedenvelope(bg)) e) z);
    dep := case when dep >= dl then dep / 2 else dep end; dep := least(dep, coalesce(udep, dep));
    nonunit := least(st_area(bg), coalesce(bw, 0) * dep);
    tot_nonunit := tot_nonunit + nonunit;
    -- Fair Housing Accessibility Guidelines (24 CFR 100), Requirement 1: arrival points are the paving within
    -- arrival_radius_ft of the entrance (else the nearest). Accessible where a straight
    -- walk to some arrival point is no steeper than entry_ramp_max (8.33%). A building without an elevator is exempt for
    -- terrain where the undisturbed ground and the finished grade both exceed impracticality_slope (10%) to every
    -- arrival point (individual building test); an elevator building has no terrain exemption.
    -- The entrance goes where the wall meets the court best (owner 12-09: "The 3d, 2D, grading and Proforma always need to
    -- work in tangent"): every sample_ft along the bar's outside wall (not wall shared with a joined bar) is a door
    -- candidate, and the door is the one with the gentlest straight walk to an arrival point within arrival_radius_ft.
    door := null; arrive := null; fslope := null;
    select w.dg, w.ag, w.s, w.uz into door, arrive, fslope, zarr_g
      from (select st_setsrid(st_makepoint(q.dx, q.dy), 2274) dg, st_setsrid(st_makepoint(u.ux, u.uy), 2274) ag, u.uz,
                   abs(zfloor - (mz + a * (u.ux - mx) + b * (u.uy - my))) / greatest(sqrt((u.ux - q.dx)^2 + (u.uy - q.dy)^2), 1) s,
                   (u.ux - q.dx)^2 + (u.uy - q.dy)^2 d2
            from (select st_x(pp.p) dx, st_y(pp.p) dy
                  from generate_series(0, nn - 1) k, lateral (select st_lineinterpolatepoint(ring, (k + 0.5) / nn) p) pp
                  where not exists (select 1 from unnest(gs) o(og) where not st_equals(o.og, bg) and st_dwithin(o.og, pp.p, 1.0))) q,
                 (select * from unnest(xs, ys, zs) u0(ux, uy, uz) where u0.ux between st_xmin(bg) - arr_ft and st_xmax(bg) + arr_ft
                   and u0.uy between st_ymin(bg) - arr_ft and st_ymax(bg) + arr_ft) u
            where (u.ux - q.dx)^2 + (u.uy - q.dy)^2 <= arr_ft * arr_ft) w
      -- the shortest walk that stays a walk (5%, IBC 1012.1), else the shortest ramp (entry_ramp_max), else the gentlest
      order by case when w.s <= wmax then 0 when w.s <= ramp then 1 else 2 end, case when w.s <= ramp then w.d2 else w.s end limit 1;
    if door is null then
      -- no paving within arrival_radius_ft of any wall: the nearest paving is the arrival point
      door := st_closestpoint(bg, pav);
      select st_setsrid(st_makepoint(u.ux, u.uy), 2274), abs(zfloor - (mz + a * (u.ux - mx) + b * (u.uy - my))) / greatest(sqrt((u.ux - st_x(door))^2 + (u.uy - st_y(door))^2), 1), u.uz
        into arrive, fslope, zarr_g
        from unnest(xs, ys, zs) u(ux, uy, uz) order by (u.ux - st_x(door))^2 + (u.uy - st_y(door))^2 limit 1;
    end if;
    zdg := st_value(tr, 1, door, true, 'bilinear');
    zarr := mz + a * (st_x(arrive) - mx) + b * (st_y(arrive) - my);
    rlen := st_distance(door, arrive);
    uslope := abs(coalesce(zdg, zfloor) - zarr_g) / greatest(rlen, 1);
    -- an elevator where the floor plate draws one (ui unitLayout ELEVATOR_MIN_STORIES, owner 12-09: three-story walk-ups have none)
    elev := coalesce(nullif(bj->>'residential_levels', '')::numeric, nullif(bj->>'stories', '')::numeric, nullif(bj->>'floors', '')::numeric, 1) >= elev_min;
    acc := case when fslope <= ramp then 'accessible' else 'not_accessible' end;
    blds := blds || (bj || jsonb_build_object('pad_elevation_ft', round(zfloor::numeric, 1), 'entry_tied', tied,
      'entry_step_ft', case when st_distance(bg, pav) <= walk then round((zfloor - zcourt)::numeric, 1) end, 'entry_dist_ft', round(st_distance(bg, pav)::numeric, 1), 'entry_gap_ft', round((zfloor - zcourt - rise)::numeric, 1),
      'entry_reachable', acc = 'accessible', 'entry_access', acc, 'elevator', elev, 'footprint_sf', round(st_area(bg)::numeric),
      'entry_finished_slope_pct', round((fslope * 100)::numeric, 1), 'entry_rise_ft', round((zfloor - zarr)::numeric, 1), 'entry_route_ft', round(rlen::numeric, 1),
      'entry_door_geom_2274', st_asgeojson(door, 1)::jsonb, 'entry_route_geom_2274', st_asgeojson(st_makeline(door, arrive), 1)::jsonb, 'entry_existing_slope_pct', round((uslope * 100)::numeric, 1), 'structure_group', cl[k0],
      'ground_low_ft', round(zlo::numeric, 1), 'ground_high_ft', round(zhi::numeric, 1),
      'buried_wall_ft', round(coalesce(bw, 0)::numeric), 'buried_wall_share', round((coalesce(bw, 0) / nullif(per, 0))::numeric, 2), 'nonunit_sf', round(nonunit::numeric))
      || case when bline is not null and not st_isempty(bline) then jsonb_build_object('buried_wall_geom_2274', st_asgeojson(st_setsrid(bline, 2274), 1)::jsonb) else '{}'::jsonb end);
  end loop;
  -- Accessible entrance by structure, IBC 2024 1107.7.4 (Metro: Chapter 11 not amended) and FHAG Req. 1. A structure (a wrap,
  -- an L) is one building inside: it is accessible where some bar's entrance has a walk no steeper than entry_ramp_max to an
  -- arrival point (IBC 1105.1 asks 60% of public entrances, so this is the minimum). Otherwise it may go without one only on a
  -- site with two or more structures without elevators, only where its entrance is at least impracticality_slope (10%) from
  -- every arrival point within arrival_radius_ft, and only while the accessible share of those structures' ground floors
  -- (by footprint) stays at least the share of the site under 10% slope before development, and never under 20%.
  pgeom := (select st_setsrid(pp.geom_2274, 2274) from public.parcels pp where pp.ogc_fid = p_ogc_fid);
  flat_share := (select count(*) filter (where pc.val < imp * 100)::float8 / nullif(count(*), 0)
                 from st_pixelascentroids(st_clip(st_slope(tr, 1, '32BF', 'PERCENT'), pgeom)) pc where pc.val is not null);
  select count(*) filter (where not q.sel), coalesce(sum(q.sfp) filter (where not q.sel and q.sacc), 0) / nullif(sum(q.sfp) filter (where not q.sel), 0)
    into n_ne, site_have
    from (select y->>'structure_group' sg, bool_or(y->>'entry_access' = 'accessible') sacc, bool_or((y->>'elevator')::boolean) sel, sum((y->>'footprint_sf')::numeric) sfp
          from jsonb_array_elements(blds) y where y ? 'structure_group' group by 1) q;
  site_need := greatest(coalesce((cfg->>'site_min_share')::float8, 0.20), coalesce(flat_share, 1));
  select coalesce(jsonb_agg(case when x ? 'structure_group' then x || jsonb_build_object('door_reachable', x->'entry_reachable', 'door_access', x->'entry_access',
           'entry_access', s.sst, 'entry_access_reason', s.why, 'entry_reachable', s.sst <> 'not_accessible') else x end order by t.o), '[]'::jsonb)
    into blds
    from jsonb_array_elements(blds) with ordinality t(x, o)
    left join (select q.sg,
                 case when q.sacc then 'accessible'
                      when q.sel then 'not_accessible'
                      when n_ne < 2 then 'not_accessible'
                      when q.sfs < imp * 100 then 'not_accessible'
                      when coalesce(site_have, 0) >= site_need then 'exempt_terrain'
                      else 'not_accessible' end sst,
                 case when q.sacc then 'walk to the paving within 8.33%'
                      when q.sel then 'elevator building: no terrain exemption'
                      when n_ne < 2 then 'one building without an elevator on the site: the IBC 1107.7.4 reduction does not apply'
                      when q.sfs < imp * 100 then 'entrance under 10% from an arrival point: must be accessible (IBC 1107.7.4 item 2)'
                      when coalesce(site_have, 0) >= site_need then 'steep site: entrance over 10% from every arrival point within 50 ft; the site keeps its accessible share'
                      else 'steep entrance, but the site''s accessible share is under the required ' || round((site_need * 100)::numeric) || '%' end why
               from (select y->>'structure_group' sg, bool_or(y->>'entry_access' = 'accessible') sacc, bool_or((y->>'elevator')::boolean) sel,
                            min((y->>'entry_finished_slope_pct')::numeric) sfs
                     from jsonb_array_elements(blds) y where y ? 'structure_group' group by 1) q) s on s.sg = t.x->>'structure_group';
  -- each structure's primary entrance is the bar door with the gentlest walk; its route is what the 2D, sheet and 3D draw:
  -- a walk up to walk_max (5%, IBC 1012.1), a ramp up to entry_ramp_max (runs of at most 30 in rise, 5 ft landings: IBC
  -- 1012.4, 1012.6.3), otherwise stairs (7 in risers, 11 in treads, a 4 ft landing every 12 ft of rise: IBC 1011.5.2, 1011.8)
  select coalesce(jsonb_agg(case when t.x ? 'structure_group' and t.o = p.po then t.x || jsonb_build_object('entry_primary', true,
           'entry_route_kind', case when (t.x->>'entry_finished_slope_pct')::numeric <= wmax * 100 then 'walk' when (t.x->>'entry_finished_slope_pct')::numeric <= ramp * 100 then 'ramp' else 'stairs' end,
           'entry_risers', case when (t.x->>'entry_finished_slope_pct')::numeric > ramp * 100 then ceil(abs((t.x->>'entry_rise_ft')::numeric) * 12 / 7) end,
           'entry_stair_run_ft', case when (t.x->>'entry_finished_slope_pct')::numeric > ramp * 100 then round(((ceil(abs((t.x->>'entry_rise_ft')::numeric) * 12 / 7) - 1) * 11 / 12 + greatest(ceil(abs((t.x->>'entry_rise_ft')::numeric) / 12) - 1, 0) * 4)::numeric, 1) end,
           'entry_ramp_runs', case when (t.x->>'entry_finished_slope_pct')::numeric > wmax * 100 and (t.x->>'entry_finished_slope_pct')::numeric <= ramp * 100 then ceil(abs((t.x->>'entry_rise_ft')::numeric) * 12 / 30) end)
         when t.x ? 'structure_group' then t.x || jsonb_build_object('entry_primary', false) else t.x end order by t.o), '[]'::jsonb)
    into blds
    from jsonb_array_elements(blds) with ordinality t(x, o)
    left join (select distinct on (y->>'structure_group') y->>'structure_group' sg, o po from jsonb_array_elements(blds) with ordinality z(y, o)
               where y ? 'structure_group' order by y->>'structure_group', (y->>'entry_finished_slope_pct')::numeric, o) p on p.sg = t.x->>'structure_group';
  unreach := (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x ? 'structure_group' and x->>'entry_access' = 'not_accessible');
  -- parking at the level of the building it serves (owner 12-09: "People don't want to park at the bottom of a hill and then
  -- walk up to their apartment building" / "You can have a few steps up to your building, but not 20'"): the primary
  -- entrance's rise between the arrival point and the door may be at most entry_climb_max_ft either way
  select coalesce(jsonb_agg(case when x ? 'structure_group' then x || jsonb_build_object('entry_climb_ft', s.cl, 'entry_climb_ok', s.cl <= climb_max) else x end order by t.o), '[]'::jsonb)
    into blds
    from jsonb_array_elements(blds) with ordinality t(x, o)
    left join (select y->>'structure_group' sg, round(abs((y->>'entry_rise_ft')::numeric), 1) cl from jsonb_array_elements(blds) y where (y->>'entry_primary')::boolean) s
      on s.sg = t.x->>'structure_group';
  climb_fails := (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x ? 'structure_group' and (x->>'entry_climb_ok')::boolean = false);
  return p_plan || jsonb_build_object('buildings', blds,
    'metrics', coalesce(p_plan->'metrics', '{}'::jsonb) || jsonb_build_object('nonunit_gsf', round(tot_nonunit::numeric)),
    'entry_grading', jsonb_build_object('status', 'graded', 'court_slope_pct', round((least(g, gmax) * 100)::numeric, 1),
      'court_plane', jsonb_build_object('x0', round(mx::numeric, 2), 'y0', round(my::numeric, 2), 'z0_ft', round(mz::numeric, 2), 'dzdx', a, 'dzdy', b),
      'court_shift_ft', coalesce(p_shift, 0),
      'court_plane_pts_2274', (select jsonb_agg(jsonb_build_array(round(px::numeric, 2), round(py::numeric, 2), round((mz + a * (px - mx) + b * (py - my))::numeric, 3)))
                               from (values (st_xmin(pav::box2d), st_ymin(pav::box2d)), (st_xmax(pav::box2d), st_ymin(pav::box2d)), (st_xmin(pav::box2d), st_ymax(pav::box2d))) v(px, py)),
      'unreachable_entries', unreach, 'climb_fails', climb_fails, 'entry_climb_max_ft', climb_max, 'exempt_terrain_structures', (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x->>'entry_access' = 'exempt_terrain'), 'access_rule', 'IBC 2024 1107.7.4 / FHAG Req. 1', 'site_flat_share', round(flat_share::numeric, 2), 'site_accessible_share_required', round(site_need::numeric, 2), 'site_accessible_share', round(site_have::numeric, 2), 'structures_without_elevator', n_ne, 'ramp_max', ramp, 'nonunit_gsf', round(tot_nonunit::numeric), 'source', 'fn_mf_entry_grading (owner 2026-12-09)'));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_entry_grading(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Apartment entry grading (fn_mf_entry_grading_core) with the court set where the entrances work: a civil engineer sets the
-- parking elevation to meet the building floors, not only to the best fit of the ground. When a structure has no
-- accessible entrance, or its entrance climbs more than entry_climb_max_ft from the parking (owner 12-09: "You can have a
-- few steps up to your building, but not 20'"), every shift of 1 ft up to court_shift_max_ft either way is tried; the one
-- with the fewest structures without an accessible entrance, then the fewest over the climb, then the smallest shift, is
-- kept (entry_grading.court_shift_ft).
declare cfg jsonb := (select value from training.ai_config where key = 'mf_entry_grading');
  r jsonb; r2 jsonb; up_ boolean; dn_ boolean; bu int; bc int; u int; c int; smax int; d int; bd int := 0;
begin
  r := public.fn_mf_entry_grading_core(p_ogc_fid, p_plan, 0);
  bu := coalesce((r#>>'{entry_grading,unreachable_entries}')::int, 0);
  bc := coalesce((r#>>'{entry_grading,climb_fails}')::int, 0);
  smax := coalesce((cfg->>'court_shift_max_ft')::int, 0);
  if (bu = 0 and bc = 0) or smax <= 0 or r#>>'{entry_grading,status}' is distinct from 'graded' then return r; end if;
  -- a shift of d ft moves a climb by at most d ft: when every entrance is accessible and each climb over the limit is more
  -- than court_shift_max_ft over it, no shift can help, so none is tried (saves the search on steep sites)
  if bu = 0 and not exists (select 1 from jsonb_array_elements(r->'buildings') x where (x->>'entry_climb_ok')::boolean = false
                             and (x->>'entry_climb_ft')::float8 <= coalesce((cfg->>'entry_climb_max_ft')::float8, 3) + smax) then
    return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_shift_reason', 'no shift within ' || smax || ' ft brings the climbs within ' || coalesce(cfg->>'entry_climb_max_ft', '3') || ' ft'));
  end if;
  -- only the direction that helps: raising the court by d lowers an entrance's rise (door minus arrival point) by d
  up_ := exists (select 1 from jsonb_array_elements(r->'buildings') x where (x->>'entry_primary')::boolean and ((x->>'entry_climb_ok')::boolean = false or x->>'entry_access' = 'not_accessible') and (x->>'entry_rise_ft')::float8 > 0);
  dn_ := exists (select 1 from jsonb_array_elements(r->'buildings') x where (x->>'entry_primary')::boolean and ((x->>'entry_climb_ok')::boolean = false or x->>'entry_access' = 'not_accessible') and (x->>'entry_rise_ft')::float8 < 0);
  if not up_ and not dn_ then up_ := true; dn_ := true; end if;
  for d in select g from generate_series(-smax, smax) g where g <> 0 and ((g > 0 and up_) or (g < 0 and dn_)) order by abs(g), g loop
    r2 := public.fn_mf_entry_grading_core(p_ogc_fid, p_plan, d::float8);
    u := coalesce((r2#>>'{entry_grading,unreachable_entries}')::int, bu);
    c := coalesce((r2#>>'{entry_grading,climb_fails}')::int, bc);
    if u < bu or (u = bu and c < bc) then r := r2; bu := u; bc := c; bd := d; end if;
    exit when bu = 0 and bc = 0;
  end loop;
  if bd <> 0 then
    r := r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_shift_reason',
      'court moved ' || bd || ' ft from its best fit so more entrances are accessible or within ' || coalesce(cfg->>'entry_climb_max_ft', '3') || ' ft of the parking'));
  end if;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_level_site_app(p_ogc_fid integer, p_plan jsonb, p_typology text DEFAULT 'multifamily'::text, p_seed integer DEFAULT 1, p_persist boolean DEFAULT false, p_context_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
-- The app's next request for a plan returned with leveling.pending (fn_mf_level_site ran out of time in the request before):
-- the same leveling, carried on from leveling.resume and timed from this request's start.
begin
  if p_plan is null or not coalesce((p_plan#>>'{leveling,pending}')::boolean, false) then return p_plan; end if;
  return public.fn_mf_level_site(p_ogc_fid, p_plan, p_typology, p_seed, p_persist, p_context_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_level_site(p_ogc_fid integer, p_plan jsonb, p_typology text, p_seed integer, p_persist boolean, p_context_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Parking at the level of the buildings it serves (owner 12-09: "People don't want to park at the bottom of a hill and then walk
-- up to their apartment building"; "Or you can just make the building and current parking larger"; "the entire name of the game
-- is optimization of the site"). When a graded plan has buildings whose entrance climbs more than entry_climb_max_ft from the
-- parking, the ground under those buildings (plus level_buffer_ft) is kept free of buildings (guc mf.no_build_2274, read by
-- fn_mf_solve_core and fn_generate_mf_site_plan_v2) and the site is laid out again on what is left, through the same steps the
-- app runs (parking field, grading, market unit program). Up to level_max_passes passes, each adding the buildings still over
-- the limit. A pass is kept when it has fewer buildings over the limit, fails no more layout rules and keeps at least
-- level_homes_keep_min of the homes (a pass that costs more is left for an upper parking court); homes are reported.
-- A pass starts only while the request is under level_time_budget_s (guc mf.level_budget_s), so each app request stays inside
-- its time limit. When time runs out with passes left, leveling.pending is set and leveling.resume carries the ground kept
-- free so far and the starting figures: the app sends the plan back through fn_mf_level_site_app, which carries on.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_entry_grading');
  rs jsonb := p_plan#>'{leveling,resume}'; base jsonb := p_plan - 'leveling';
  best jsonb; cur jsonb; c jsonb; nb geometry; add geometry; bcf int; ccf int; brf int; crf int; pass int; p0 int;
  maxp int; buf float8; budget float8; keep numeric; tried jsonb; rules text[] := public.fn_mf_layout_rules(); ctx uuid; h0 numeric; cf0 int; kept int;
begin
  if p_plan is null or p_plan ? 'error' or not coalesce((cfg->>'level_site')::boolean, false)
     or coalesce(current_setting('mf.level_site', true), '') = 'off' then return p_plan; end if;
  best := base; cur := base;
  bcf := coalesce((base#>>'{entry_grading,climb_fails}')::int, 0);
  if bcf = 0 then return p_plan; end if;
  maxp := coalesce((cfg->>'level_max_passes')::int, 2); buf := coalesce((cfg->>'level_buffer_ft')::float8, 10);
  budget := coalesce(nullif(current_setting('mf.level_budget_s', true), '')::float8, (cfg->>'level_time_budget_s')::float8, 6);
  keep := coalesce((cfg->>'level_homes_keep_min')::numeric, 0.9);
  ctx := coalesce(nullif(base->>'context_id', '')::uuid, p_context_id);
  brf := (select count(*) from jsonb_array_elements_text(coalesce(public.fn_mf_design_checks(p_ogc_fid, base)->'fails', '[]'::jsonb)) f where f = any(rules));
  h0 := coalesce((rs->>'homes_before')::numeric, (base#>>'{metrics,units}')::numeric);
  cf0 := coalesce((rs->>'climb_fails_before')::int, bcf);
  p0 := coalesce((rs->>'next_pass')::int, 1);
  tried := coalesce(rs->'tried', '[]'::jsonb);
  kept := coalesce((rs->>'pass_kept')::int, 0);
  if rs ? 'no_build' then nb := st_setsrid(st_geomfromewkt(rs->>'no_build'), 2274); end if;
  pass := p0;
  while pass <= maxp loop
    if extract(epoch from clock_timestamp() - statement_timestamp()) > budget then exit; end if;
    add := (select st_buffer(st_union(st_setsrid(public.fn_try_geojson_2274(x->'geom_2274'), 2274)), buf)
            from jsonb_array_elements(cur->'buildings') x where (x->>'entry_climb_ok')::boolean = false);
    if add is null then pass := maxp + 1; exit; end if;
    nb := case when nb is null then add else st_union(nb, add) end;
    begin
      perform set_config('mf.no_build_2274', st_asewkt(nb), true);
      c := public.fn_generate_mf_site_plan_v2(p_ogc_fid, p_typology, p_seed, null, null, p_persist, ctx);
      perform set_config('mf.no_build_2274', '', true);
      if c is null or c ? 'error' then tried := tried || jsonb_build_object('pass', pass, 'error', coalesce(c->>'error', 'no plan')); pass := maxp + 1; exit; end if;
      c := public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_entry_grading(p_ogc_fid, public.fn_mf_apply_parking_field(p_ogc_fid,
             public.fn_mf_feedback_steer_plan(p_ogc_fid, coalesce(nullif(c->>'context_id', '')::uuid, ctx), c))));
    exception when query_canceled then raise; when others then
      perform set_config('mf.no_build_2274', '', true);
      tried := tried || jsonb_build_object('pass', pass, 'error', left(sqlerrm, 160)); pass := maxp + 1; exit;
    end;
    ccf := coalesce((c#>>'{entry_grading,climb_fails}')::int, bcf);
    crf := (select count(*) from jsonb_array_elements_text(coalesce(public.fn_mf_design_checks(p_ogc_fid, c)->'fails', '[]'::jsonb)) f where f = any(rules));
    tried := tried || jsonb_build_object('pass', pass, 'climb_fails', ccf, 'homes', c#>'{metrics,units}', 'buildings', jsonb_array_length(coalesce(c->'buildings', '[]'::jsonb)),
      'layout_rule_fails', crf, 'kept_off_sf', round(st_area(nb)::numeric));
    if ccf < bcf and crf <= brf and coalesce((c#>>'{metrics,units}')::numeric, 0) >= keep * coalesce(h0, 0) then best := c; bcf := ccf; brf := crf; kept := pass; end if;
    cur := c;
    pass := pass + 1;
    exit when ccf = 0;
  end loop;
  -- passes left and climbs still over the limit: hand the ground kept free so far to the next request
  if pass <= maxp and bcf > 0 and coalesce((cur#>>'{entry_grading,climb_fails}')::int, 0) > 0 then
    add := (select st_buffer(st_union(st_setsrid(public.fn_try_geojson_2274(x->'geom_2274'), 2274)), buf)
            from jsonb_array_elements(cur->'buildings') x where (x->>'entry_climb_ok')::boolean = false);
    if pass > p0 and add is not null then nb := case when nb is null then add else st_union(nb, add) end; end if;
    return best || jsonb_build_object('leveling', jsonb_build_object('applied', kept > 0, 'pending', true, 'pass_kept', kept,
      'climb_fails_before', cf0, 'climb_fails_after', bcf, 'homes_before', h0, 'homes_after', best#>'{metrics,units}', 'tried', tried,
      'resume', jsonb_build_object('next_pass', pass, 'no_build', case when nb is not null then st_asewkt(nb) end, 'homes_before', h0, 'climb_fails_before', cf0, 'tried', tried, 'pass_kept', kept)));
  end if;
  return best || jsonb_build_object('leveling', jsonb_build_object('applied', kept > 0, 'pending', false, 'pass_kept', kept, 'climb_fails_before', cf0,
    'climb_fails_after', bcf, 'homes_before', h0, 'homes_after', best#>'{metrics,units}', 'tried', tried, 'homes_keep_min', keep,
    'rule', 'buildings kept off ground more than ' || coalesce(cfg->>'entry_climb_max_ft', '3') || ' ft above or below the parking; the site laid out again on the rest'));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_plan_hits_no_build(p_plan jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
-- true when the leveling pass has ground kept free of buildings (guc mf.no_build_2274) and a building of p_plan stands on it
select coalesce(current_setting('mf.no_build_2274', true), '') <> '' and exists (
  select 1 from jsonb_array_elements(coalesce(p_plan->'buildings', '[]'::jsonb)) x
  where st_area(st_intersection(st_setsrid(public.fn_try_geojson_2274(x->'geom_2274'), 2274), st_setsrid(st_geomfromewkt(current_setting('mf.no_build_2274', true)), 2274))) > 1)
$function$
;
