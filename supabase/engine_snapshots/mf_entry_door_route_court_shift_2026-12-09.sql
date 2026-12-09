-- Engine snapshot 2026-12-09: apartment entrances. The door goes anywhere along a bar's outside wall; each structure's
-- primary entrance carries its route (walk / ramp / stairs) for the 2D, sheet and 3D; the court plane points travel to the
-- 3D; the court shifts up to court_shift_max_ft when a structure has no accessible entrance. Live.

CREATE OR REPLACE FUNCTION public.fn_mf_entry_grading(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Apartment entry grading (fn_mf_entry_grading_core) with the court set where the entrances work: a civil engineer sets the
-- parking elevation to meet the building floors, not only to the best fit of the ground. When a structure has no
-- accessible entrance at the best-fit court, shifts of 1 ft up to court_shift_max_ft either way are tried, nearest first;
-- the first that leaves fewer structures without an accessible entrance is kept (entry_grading.court_shift_ft).
declare cfg jsonb := (select value from training.ai_config where key = 'mf_entry_grading');
  r jsonb; r2 jsonb; best int; u int; smax int; d int; sgn int;
begin
  r := public.fn_mf_entry_grading_core(p_ogc_fid, p_plan, 0);
  best := coalesce((r#>>'{entry_grading,unreachable_entries}')::int, 0);
  smax := coalesce((cfg->>'court_shift_max_ft')::int, 0);
  if best = 0 or smax <= 0 then return r; end if;
  for d in 1 .. smax loop
    foreach sgn in array array[-1, 1] loop
      r2 := public.fn_mf_entry_grading_core(p_ogc_fid, p_plan, (sgn * d)::float8);
      u := coalesce((r2#>>'{entry_grading,unreachable_entries}')::int, best);
      if u < best then
        return r2 || jsonb_build_object('entry_grading', (r2->'entry_grading') || jsonb_build_object('court_shift_reason',
          'court moved ' || (sgn * d) || ' ft from its best fit so ' || (best - u) || ' more structure(s) get an accessible entrance'));
      end if;
    end loop;
  end loop;
  return r;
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
  gs geometry[] := '{}'; idx int[] := '{}'; zms float8[] := '{}'; zhs float8[] := '{}'; zls float8[] := '{}'; zts float8[] := '{}'; cl int[]; fl float8[]; bline geometry; nn int; door geometry; zdg float8; fslope float8; uslope float8; elev boolean; acc text; arr_ft float8; imp float8; elev_min float8; flat_share float8; site_need float8; site_have float8; n_ne int; pgeom geometry; j int; arrive geometry; zarr float8; zarr_g float8; rlen float8; wmax float8; k0 int; nb int; c geometry; probe geometry; tr raster;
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
                 unnest(xs, ys, zs) u(ux, uy, uz)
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
  return p_plan || jsonb_build_object('buildings', blds,
    'metrics', coalesce(p_plan->'metrics', '{}'::jsonb) || jsonb_build_object('nonunit_gsf', round(tot_nonunit::numeric)),
    'entry_grading', jsonb_build_object('status', 'graded', 'court_slope_pct', round((least(g, gmax) * 100)::numeric, 1),
      'court_plane', jsonb_build_object('x0', round(mx::numeric, 2), 'y0', round(my::numeric, 2), 'z0_ft', round(mz::numeric, 2), 'dzdx', a, 'dzdy', b),
      'court_shift_ft', coalesce(p_shift, 0),
      'court_plane_pts_2274', (select jsonb_agg(jsonb_build_array(round(px::numeric, 2), round(py::numeric, 2), round((mz + a * (px - mx) + b * (py - my))::numeric, 3)))
                               from (values (st_xmin(pav::box2d), st_ymin(pav::box2d)), (st_xmax(pav::box2d), st_ymin(pav::box2d)), (st_xmin(pav::box2d), st_ymax(pav::box2d))) v(px, py)),
      'unreachable_entries', unreach, 'exempt_terrain_structures', (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x->>'entry_access' = 'exempt_terrain'), 'access_rule', 'IBC 2024 1107.7.4 / FHAG Req. 1', 'site_flat_share', round(flat_share::numeric, 2), 'site_accessible_share_required', round(site_need::numeric, 2), 'site_accessible_share', round(site_have::numeric, 2), 'structures_without_elevator', n_ne, 'ramp_max', ramp, 'nonunit_gsf', round(tot_nonunit::numeric), 'source', 'fn_mf_entry_grading (owner 2026-12-09)'));
end $function$
;
