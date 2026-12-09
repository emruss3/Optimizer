-- Engine snapshot 2026-12-09 (afternoon): fn_mf_entry_grading with joined bars on one floor, buried wall on every
-- building, accessible entry per structure, and the buried wall line (buried_wall_geom_2274). Live (mf_entry_grading.enabled).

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
  gs geometry[] := '{}'; idx int[] := '{}'; zms float8[] := '{}'; zhs float8[] := '{}'; zls float8[] := '{}'; zts float8[] := '{}'; cl int[]; fl float8[]; bline geometry; nn int; j int; k0 int; nb int; c geometry; probe geometry; tr raster;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_array_length(coalesce(p_plan->'buildings','[]'::jsonb)) = 0 then return p_plan; end if;
  rise := (cfg->>'entry_rise_ft')::float8; walk := (cfg->>'entry_walk_ft')::float8; story := (cfg->>'ground_story_ft')::float8;
  bur := (cfg->>'unit_wall_buried_ft')::float8; step := (cfg->>'sample_ft')::float8; dl := (cfg->>'double_loaded_min_depth_ft')::float8;
  gmax := (cfg->>'paving_grade_max')::float8; ramp := coalesce((cfg->>'entry_ramp_max')::float8, 1.0/12);
  cut := coalesce((cfg->>'cut_slope_h_per_v')::float8, 3);
  join_ft := coalesce((cfg->>'structure_join_ft')::float8, 1.5 / 0.3048);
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
    blds := blds || (bj || jsonb_build_object('pad_elevation_ft', round(zfloor::numeric, 1), 'entry_tied', tied,
      'entry_step_ft', case when st_distance(bg, pav) <= walk then round((zfloor - zcourt)::numeric, 1) end, 'entry_dist_ft', round(st_distance(bg, pav)::numeric, 1), 'entry_gap_ft', round((zfloor - zcourt - rise)::numeric, 1),
      'entry_reachable', abs(zfloor - zcourt - rise) <= greatest(st_distance(bg, pav), 1) * ramp, 'structure_group', cl[k0],
      'ground_low_ft', round(zlo::numeric, 1), 'ground_high_ft', round(zhi::numeric, 1),
      'buried_wall_ft', round(coalesce(bw, 0)::numeric), 'buried_wall_share', round((coalesce(bw, 0) / nullif(per, 0))::numeric, 2), 'nonunit_sf', round(nonunit::numeric))
      || case when bline is not null and not st_isempty(bline) then jsonb_build_object('buried_wall_geom_2274', st_asgeojson(st_setsrid(bline, 2274), 1)::jsonb) else '{}'::jsonb end);
  end loop;
  -- a structure (a wrap, an L) is one building inside: it needs an accessible entrance, not one on every side. Each bar's
  -- door is kept as door_reachable; entry_reachable is the structure's (at least one door; IBC 1105.1 asks 60% of public
  -- entrances, so this is the minimum, not the full test)
  select coalesce(jsonb_agg(case when x ? 'structure_group' then x || jsonb_build_object('door_reachable', x->'entry_reachable', 'entry_reachable', s.ok) else x end order by t.o), '[]'::jsonb)
    into blds
    from jsonb_array_elements(blds) with ordinality t(x, o)
    left join (select y->>'structure_group' sgk, bool_or((y->>'entry_reachable')::boolean) ok from jsonb_array_elements(blds) y where y ? 'structure_group' group by 1) s on s.sgk = t.x->>'structure_group';
  unreach := (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x ? 'structure_group' and (x->>'entry_reachable')::boolean = false);
  return p_plan || jsonb_build_object('buildings', blds,
    'metrics', coalesce(p_plan->'metrics', '{}'::jsonb) || jsonb_build_object('nonunit_gsf', round(tot_nonunit::numeric)),
    'entry_grading', jsonb_build_object('status', 'graded', 'court_slope_pct', round((least(g, gmax) * 100)::numeric, 1),
      'court_plane', jsonb_build_object('x0', round(mx::numeric, 2), 'y0', round(my::numeric, 2), 'z0_ft', round(mz::numeric, 2), 'dzdx', a, 'dzdy', b),
      'unreachable_entries', unreach, 'ramp_max', ramp, 'nonunit_gsf', round(tot_nonunit::numeric), 'source', 'fn_mf_entry_grading (owner 2026-12-09)'));
end $function$
;
