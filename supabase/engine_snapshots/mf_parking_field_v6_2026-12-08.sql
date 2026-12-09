-- Snapshot 2026-12-08, release mf_parking_field_geometry_hardening_20261208 (live in Supabase; applied there, not from this file)

CREATE OR REPLACE FUNCTION public.fn_try_geojson_2274(p jsonb)
 RETURNS geometry
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
-- a plan element's EPSG:2274 GeoJSON as a valid geometry, or null when it does not parse
begin
  if p is null or jsonb_typeof(p) <> 'object' then return null; end if;
  return st_makevalid(st_setsrid(st_geomfromgeojson(p::text), 2274));
exception when others then return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_parking_field(p_ogc_fid integer, p_plan jsonb, p_context_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Surface parking as a civil lays it out: parallel double-loaded modules (stall | aisle | stall) across the parking area, one
-- spine aisle from the street entry tying every aisle together, stalls as whole 9 x 18 rectangles that open onto an aisle,
-- off the buildings (plus a walk), the amenity and the setbacks. Tries a few orientations and module offsets, keeps the
-- one with the most stalls. Returns {plan, field} or {error}. Dimensions from the solver brief; tuning in mf_parking_field.
declare
  cfg jsonb := (select value from training.ai_config where key = 'mf_parking_field');
  ctx uuid := coalesce(p_context_id, nullif(p_plan->>'context_id','')::uuid,
    (select cs.id from planner.context_snapshot cs where cs.parcel_ogc_fid = p_ogc_fid and cs.is_current and cs.typology ilike 'multi%' order by cs.created_at desc limit 1));
  brief jsonb; pk jsonb; hc jsonb; sw float8; sd float8; aw float8; walk float8; side float8; nph int;
  site geometry; bl geometry; shd geometry; arc geometry; amen geometry; drv_old geometry; area geometry; throat geometry; fe geometry; inner_pt geometry;
  fbear float8; bbear float8; ang text; th float8; c geometry; ar geometry; ix float8; iy float8; ph int; y0 float8; ymin float8; ymax float8; xmin float8; xmax float8;
  yb float8; k int; aisle geometry; aisles geometry[]; spine geometry; net geometry; netc geometry; cells geometry[]; rowcells geometry[]; x float8; cell geometry; front geometry;
  best_n int := -1; best jsonb; n int; bays geometry[]; bay_n int[]; i int; g geometry; tried jsonb := '[]'::jsonb; mod float8;
begin
  if p_plan is null or p_plan ? 'error' or ctx is null then return jsonb_build_object('error','no plan'); end if;
  brief := public.fn_get_planner_solver_brief(ctx, p_ogc_fid)->'solver_brief';
  pk := brief->'parking'; hc := brief->'hard_constraints';
  if coalesce(pk->>'strategy','surface') <> 'surface' then return jsonb_build_object('error','not surface parking'); end if;
  sw := coalesce((pk->>'stall_width_ft')::float8, 9); sd := coalesce((pk->>'stall_depth_ft')::float8, 18); aw := coalesce((pk->>'aisle_width_ft')::float8, 24);
  walk := coalesce((cfg->>'walk_ft')::float8, 6); side := coalesce((hc->>'side_setback_ft')::float8, 0); nph := coalesce((cfg->>'phase_steps')::int, 4);
  mod := 2 * sd + aw;
  site := (select st_setsrid(st_makevalid(geom_2274), 2274) from public.parcels where ogc_fid = p_ogc_fid);
  bl := (select st_union(public.fn_try_geojson_2274(b->'geom_2274')) from jsonb_array_elements(p_plan->'buildings') b where b ? 'geom_2274');
  amen := (select st_union(public.fn_try_geojson_2274(a->'geom_2274')) from jsonb_array_elements(coalesce(p_plan->'amenity','[]'::jsonb)) a where a ? 'geom_2274');
  drv_old := (select st_union(public.fn_try_geojson_2274(d->'geom_2274')) from jsonb_array_elements(p_plan->'drives') d where d ? 'geom_2274');
  if site is null or bl is null or drv_old is null then return jsonb_build_object('error','plan geometry missing'); end if;
  bl := st_setsrid(bl, 2274); amen := st_setsrid(amen, 2274); drv_old := st_setsrid(drv_old, 2274);
  area := st_difference(st_buffer(site, -side), st_setsrid(st_union(array_remove(array[st_buffer(bl, walk), st_buffer(amen, walk)], null)), 2274));
  area := st_makevalid(st_snaptogrid(area, 0.01)); bl := st_makevalid(st_snaptogrid(bl, 0.01)); drv_old := st_makevalid(st_snaptogrid(drv_old, 0.01));
  -- no stalls between a building and its street (the design check's front zone, same thresholds); the spine may cross it
  declare t jsonb := (select value from training.ai_config where key = 'mf_design_check_thresholds'); sts geometry; fz numeric; fr jsonb;
  begin
    fr := public.fn_parcel_frontage(p_ogc_fid);
    if jsonb_typeof(fr->'streets_geom_2274') = 'object' then sts := st_setsrid(st_geomfromgeojson((fr->'streets_geom_2274')::text), 2274); end if;
    fz := coalesce((hc->>'front_setback_ft')::numeric, (t->>'default_front_setback_ft')::numeric) + coalesce((t->>'front_zone_ft')::numeric, 0);
    if sts is not null then
      select st_union(st_intersection(st_buffer(b_.geom, st_distance(b_.geom, sts) + 1), st_buffer(sts, st_distance(b_.geom, sts) + 1, 'endcap=flat'))) into shd
        from st_dump(bl) b_ where st_distance(b_.geom, sts) <= fz;
      shd := st_setsrid(st_difference(st_intersection(shd, site), bl), 2274);
    end if;
  exception when others then shd := null; end;
  -- the street entry: the old drive where it crosses the setback strip to the parcel edge
  select st_union(d.geom) into throat from st_dump(st_intersection(drv_old, st_difference(site, st_buffer(site, -side - 0.5)))) d
   where st_dwithin(d.geom, st_boundary(site), 1) and st_area(d.geom) > 50;
  if throat is null then
    -- the old drive stops short of the street: a new entry, one aisle wide, square from the frontage to the nearest point of
    -- the old drive (or of the parking area), crossing the setback strip
    declare fe0 geometry := st_setsrid(st_geomfromgeojson(brief#>'{geometry,front_edge_2274}'), 2274); ln geometry;
    begin
      if fe0 is not null then
        ln := st_shortestline(st_intersection(fe0, st_buffer(site, 1)), coalesce(nullif(st_intersection(drv_old, st_buffer(site, -side)), 'POLYGON EMPTY'::geometry), area));
        if ln is not null and st_length(ln) > 0 then
          throat := st_intersection(st_buffer(ln, aw / 2, 'endcap=flat'), st_difference(site, st_buffer(site, -side - 0.5)));
          if throat is not null and st_isempty(throat) then throat := null; end if;
        end if;
      end if;
    end;
    if throat is null then return jsonb_build_object('error','no street entry on the old drive'); end if;
  end if;
  fe := st_setsrid(st_geomfromgeojson(brief#>'{geometry,front_edge_2274}'), 2274);
  fbear := coalesce((brief#>>'{geometry,front_edge,bearing_deg}')::float8, degrees(st_azimuth(st_startpoint(fe), st_endpoint(fe))));
  bbear := (select degrees(st_azimuth(st_pointn(st_exteriorring(st_orientedenvelope(b.geom)),1), st_pointn(st_exteriorring(st_orientedenvelope(b.geom)),2)))
            from st_dump(bl) b order by st_area(b.geom) desc limit 1);
  c := st_centroid(site);
  inner_pt := st_closestpoint(throat, st_centroid(area));
  foreach ang in array array(select jsonb_array_elements_text(cfg->'angles')) loop
    th := case ang when 'frontage' then fbear when 'frontage+90' then fbear + 90 when 'building' then coalesce(bbear, fbear) else coalesce(bbear, fbear) + 90 end;
    th := radians(90 - th);  -- rotate by -th so that bearing runs along +x
    ar := st_makevalid(st_snaptogrid(st_rotate(area, -th, c), 0.01));
    arc := case when shd is null or st_isempty(shd) then ar else st_makevalid(st_snaptogrid(st_rotate(st_difference(area, shd), -th, c), 0.01)) end;
    ix := st_x(st_rotate(inner_pt, -th, c)); iy := st_y(st_rotate(inner_pt, -th, c));
    xmin := st_xmin(ar); xmax := st_xmax(ar); ymin := st_ymin(ar); ymax := st_ymax(ar);
    spine := st_intersection(st_makeenvelope(ix - aw/2, ymin - 1, ix + aw/2, ymax + 1, 2274), ar);
    -- the spine stays out of the front zone except where it is the entry itself
    spine := st_union(st_intersection(spine, arc), st_intersection(spine, st_buffer(st_rotate(throat, -th, c), aw)));
    -- cross aisles every max_dead_end_ft either side of the spine, so no aisle dead-ends farther than that from a cross aisle
    declare dmax float8 := coalesce(nullif(current_setting('mf.dead_end_ft', true), '')::float8, (cfg->>'max_dead_end_ft')::float8, 0); kx int := 1;
    begin
      if dmax > aw then
        while ix + kx * dmax - aw/2 < xmax or ix - kx * dmax + aw/2 > xmin loop
          spine := st_union(spine, st_intersection(st_makeenvelope(ix + kx * dmax - aw/2, ymin - 1, ix + kx * dmax + aw/2, ymax + 1, 2274), arc));  -- cross aisles stay out of the front zone
          spine := st_union(spine, st_intersection(st_makeenvelope(ix - kx * dmax - aw/2, ymin - 1, ix - kx * dmax + aw/2, ymax + 1, 2274), arc));  -- cross aisles stay out of the front zone
          kx := kx + 1;
        end loop;
      end if;
    end;
    for ph in 0 .. nph - 1 loop
      y0 := ymin + ph * mod / nph - mod;
      aisles := '{}'; cells := '{}';
      k := 0;
      while y0 + k * mod < ymax loop
        yb := y0 + k * mod;
        aisle := st_intersection(st_makeenvelope(xmin - 1, yb + sd, xmax + 1, yb + sd + aw, 2274), ar);
        if aisle is not null and not st_isempty(aisle) then aisles := aisles || aisle; end if;
        k := k + 1;
      end loop;
      -- the drive network: entry, spine and the aisles joined to them
      net := st_setsrid(st_union(array_cat(array[st_rotate(st_buffer(throat, 0.5), -th, c), spine], aisles)), 2274);
      select d.geom into netc from st_dump(st_collectionextract(st_makevalid(net), 3)) d order by st_intersects(d.geom, st_rotate(throat, -th, c)) desc, st_area(d.geom) desc limit 1;
      -- stalls: whole cells in each row that open onto the connected network
      k := 0;
      while y0 + k * mod < ymax loop
        yb := y0 + k * mod;
        foreach i in array array[0, 1] loop
          rowcells := '{}';
          x := ix + aw/2; -- right of the spine
          while x + sw <= xmax + 0.01 loop
            cell := st_makeenvelope(x, yb + i * (sd + aw), x + sw, yb + i * (sd + aw) + sd, 2274);
            front := case when i = 0 then st_makeline(st_makepoint(x + 1, yb + sd + 2), st_makepoint(x + sw - 1, yb + sd + 2))
                          else st_makeline(st_makepoint(x + 1, yb + sd + aw - 2), st_makepoint(x + sw - 1, yb + sd + aw - 2)) end;
            if st_within(cell, arc) and st_within(st_setsrid(front, 2274), netc) and not st_intersects(st_buffer(cell, -0.2), spine) then rowcells := rowcells || cell; end if;
            x := x + sw;
          end loop;
          x := ix - aw/2 - sw; -- left of the spine
          while x >= xmin - 0.01 loop
            cell := st_makeenvelope(x, yb + i * (sd + aw), x + sw, yb + i * (sd + aw) + sd, 2274);
            front := case when i = 0 then st_makeline(st_makepoint(x + 1, yb + sd + 2), st_makepoint(x + sw - 1, yb + sd + 2))
                          else st_makeline(st_makepoint(x + 1, yb + sd + aw - 2), st_makepoint(x + sw - 1, yb + sd + aw - 2)) end;
            if st_within(cell, arc) and st_within(st_setsrid(front, 2274), netc) and not st_intersects(st_buffer(cell, -0.2), spine) then rowcells := rowcells || cell; end if;
            x := x - sw;
          end loop;
          cells := cells || rowcells;
        end loop;
        k := k + 1;
      end loop;
      n := coalesce(array_length(cells, 1), 0);
      tried := tried || jsonb_build_object('angle', ang, 'phase', ph, 'stalls', n);
      if n > best_n then
        best_n := n;
        best := jsonb_build_object('th', th, 'angle', ang, 'phase', ph, 'cx', st_x(c), 'cy', st_y(c),
          'spine', st_astext(st_rotate(spine, th, c)), 'throat', st_astext(throat),
          'aisles', st_astext(st_rotate(st_intersection(netc, st_buffer(st_collect(cells), sd + 1)), th, c)),
          'cells', st_astext(st_rotate(st_collect(cells), th, c)),
          'net', st_astext(st_rotate(st_intersection(netc, st_buffer(st_union(array_cat(array[spine, st_rotate(throat, -th, c)], array(select st_buffer(cc, sd + 1) from unnest(cells) cc)) ), 0)), th, c)));
      end if;
    end loop;
  end loop;
  return best || jsonb_build_object('stalls', best_n, 'tried', tried, 'aisle_ft', aw, 'stall_depth_ft', sd, 'stall_width_ft', sw);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field_core(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Swaps the plan's surface parking and drives for the field drawn by fn_mf_parking_field (live via training.ai_config
-- mf_parking_field.live, guc mf.parking_field, or p_force). Only the stalls nearest the buildings needed for the requirement
-- (plus reserve_pct) are kept, with the aisles that serve them and the spine from the street entry as far as they reach.
-- Bays are runs of whole stalls in one row (at least min_bay_stalls), each with its own count; the plan's stall totals are
-- the sum of the bays. Gate: the swap is kept only when it fails no more layout rules than the plan it replaces.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_parking_field'); f jsonb; cells geometry; kc geometry; net geometry; net2 geometry;
  runs jsonb := '[]'::jsonb; total int := 0; minb int; dr jsonb; old_total int; pk_sf float8; dv_sf float8; bl_sf float8; req int; nk int;
  bl geometry; site geometry; th float8; c geometry; sp geometry; tr geometry; kr geometry; trr geometry; y0 float8; y1 float8; aw float8; outp jsonb;
  rules text[]; f_old int; f_new int; ch_old jsonb; ch_new jsonb;
begin
  if p_plan is null or p_plan ? 'error' or not (p_force or coalesce(nullif(current_setting('mf.parking_field', true), ''), case when coalesce((cfg->>'live')::boolean, false) then 'on' else 'off' end) = 'on') then return p_plan; end if;
  f := public.fn_mf_parking_field(p_ogc_fid, p_plan);
  if f ? 'error' or coalesce((f->>'stalls')::int, 0) <= 0 then
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', coalesce(f->>'error', 'no stalls fit')));
  end if;
  minb := coalesce((cfg->>'min_bay_stalls')::int, 3); aw := (f->>'aisle_ft')::float8;
  cells := st_setsrid(st_geomfromtext(f->>'cells'), 2274);
  net := st_makevalid(st_snaptogrid(st_setsrid(st_geomfromtext(f->>'net'), 2274), 0.01));
  site := (select st_setsrid(geom_2274, 2274) from public.parcels where ogc_fid = p_ogc_fid);
  bl := (select st_setsrid(st_union(public.fn_try_geojson_2274(x->'geom_2274')), 2274) from jsonb_array_elements(p_plan->'buildings') x where x ? 'geom_2274');
  -- the stalls the homes need: the homes the app will show on this building when parking does not bind (market unit program),
  -- at the plan's own ratio or the per-type demand, whichever is higher, plus the reserve
  declare up jsonb; h numeric; pr numeric; dem numeric;
  begin
    up := public.fn_mf_unit_program_feedback(p_ogc_fid, p_plan || jsonb_build_object('typology', 'multifamily',
            'metrics', (p_plan->'metrics') || jsonb_build_object('stalls', st_numgeometries(cells))));
    h := coalesce((up#>>'{metrics,units}')::numeric, (p_plan#>>'{metrics,units_est}')::numeric, 0);
    pr := coalesce((p_plan#>>'{metrics,stalls_required}')::numeric / nullif((p_plan#>>'{metrics,units_est}')::numeric, 0), 0);
    dem := (select sum((t->>'units')::numeric * (t->>'parking_ratio')::numeric) from jsonb_array_elements(up#>'{metrics,unit_program,by_type}') t);
    req := ceil(greatest(coalesce((p_plan#>>'{metrics,stalls_required}')::numeric, 0), h * pr, coalesce(dem, 0)) * (1 + coalesce((cfg->>'reserve_pct')::numeric, 0)))::int;
  exception when others then
    req := ceil(coalesce((p_plan#>>'{metrics,stalls_required}')::numeric, 0) * (1 + coalesce((cfg->>'reserve_pct')::numeric, 0)))::int;
  end;
  -- pave only what is needed
  if coalesce((cfg->>'trim_to_required')::boolean, false) and req > 0 and st_numgeometries(cells) > req and bl is not null then
    kc := (select st_collect(g) from (select d.geom g from st_dump(cells) d order by st_distance(d.geom, bl), st_distance(d.geom, st_makevalid(st_snaptogrid(st_setsrid(st_geomfromtext(f->>'throat'), 2274), 0.01))) limit req + 2 * minb) z);
    th := (f->>'th')::float8; c := st_setsrid(st_makepoint((f->>'cx')::float8, (f->>'cy')::float8), 2274);
    sp := st_rotate(st_makevalid(st_snaptogrid(st_setsrid(st_geomfromtext(f->>'spine'), 2274), 0.01)), -th, c); kr := st_rotate(kc, -th, c);
    tr := st_makevalid(st_snaptogrid(st_setsrid(st_geomfromtext(f->>'throat'), 2274), 0.01)); trr := st_rotate(tr, -th, c);
    y0 := least(st_ymin(kr), st_ymin(trr)) - aw; y1 := greatest(st_ymax(kr), st_ymax(trr)) + aw;
    sp := st_rotate(st_intersection(sp, st_makeenvelope(least(st_xmin(kr), st_xmin(trr)) - aw, y0, greatest(st_xmax(kr), st_xmax(trr)) + aw, y1, 2274)), th, c);
    net2 := st_setsrid(st_union(array_remove(array[st_buffer(tr, 0.5), sp, (select st_union(st_intersection(a.geom, st_buffer(st_convexhull(st_collect((select st_collect(k.geom) from st_dump(kc) k where st_dwithin(k.geom, a.geom, 1)), sp)), 1)))
                 from st_dump(st_collectionextract(st_makevalid(st_snaptogrid(st_setsrid(st_geomfromtext(f->>'aisles'), 2274), 0.01)), 3)) a
                 where exists (select 1 from st_dump(kc) k where st_dwithin(k.geom, a.geom, 1)))], null)), 2274);
    select d.geom into net2 from st_dump(st_collectionextract(st_makevalid(net2), 3)) d order by st_dwithin(d.geom, st_boundary(site), 1) desc, st_area(d.geom) desc limit 1;
    kc := (select st_collect(d.geom) from st_dump(kc) d where st_dwithin(d.geom, net2, 1));
    nk := coalesce(st_numgeometries(kc), 0);
    -- whole bays only: runs shorter than min_bay_stalls are dropped, so keep the trim only when the runs still meet the requirement
    if nk >= req and (select coalesce(sum(n), 0) from (select (select count(*) from st_dump(kc) c where st_within(st_pointonsurface(c.geom), d.geom)) n
                       from st_dump(st_unaryunion(st_buffer(kc, 0.05, 'join=mitre'))) d) z where n >= minb) >= req then cells := kc; net := net2; end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('geom', st_asgeojson(st_transform(b.g, 4326), 9)::jsonb, 'geom_2274', st_asgeojson(b.g, 6, 2)::jsonb, 'stalls', b.n, 'area_sqft', round(st_area(b.g)))), '[]'::jsonb),
         coalesce(sum(b.n), 0)::int, coalesce(sum(st_area(b.g)), 0)
    into runs, total, pk_sf
  from (select d.geom g, (select count(*) from st_dump(cells) c where st_within(st_pointonsurface(c.geom), d.geom))::int n
        from st_dump(st_unaryunion(st_buffer(cells, 0.05, 'join=mitre'))) d) b where b.n >= minb;
  net := st_buffer(st_buffer(net, -4, 'join=mitre'), 4, 'join=mitre');
  select jsonb_agg(jsonb_build_object('geom', st_asgeojson(st_transform(d.geom, 4326), 9)::jsonb, 'geom_2274', st_asgeojson(d.geom, 6, 2)::jsonb)), sum(st_area(d.geom))
    into dr, dv_sf from st_dump(st_collectionextract(st_makevalid(net), 3)) d where st_area(d.geom) > 100;
  old_total := (select sum((b->>'stalls')::int) from jsonb_array_elements(p_plan->'parking'->'bays') b);
  bl_sf := coalesce((p_plan#>>'{metrics,footprint_sqft}')::float8, 0);
  outp := p_plan || jsonb_build_object('parking', jsonb_build_object('bays', runs, 'stalls', total), 'drives', coalesce(dr, p_plan->'drives'),
      'parking_field', jsonb_build_object('applied', true, 'stalls', total, 'stalls_before', old_total, 'angle', f->>'angle', 'phase', f->'phase',
        'basis', 'double-loaded modules of whole stalls opening onto a drive aisle, one spine from the street entry; the stalls nearest the buildings needed for the requirement; off buildings plus a walk, the amenity and the side setback'),
      'metrics', (p_plan->'metrics') || jsonb_build_object('stalls', total, 'parking_sqft', round(pk_sf), 'drives_sqft', round(coalesce(dv_sf,0)),
         'impervious_sqft', round(bl_sf + pk_sf + coalesce(dv_sf, 0)), 'parking_ratio_provided', round(total / nullif((p_plan#>>'{metrics,units_est}')::numeric, 0), 2)));
  -- gate: no more failed layout rules than the plan it replaces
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
end $function$
;
