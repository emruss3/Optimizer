-- Snapshot 2026-12-08: apartments most-homes-first and the surface parking field (live in Supabase; applied there, not from this file)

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
  bl := (select st_union(st_makevalid(st_setsrid(st_geomfromgeojson(b->'geom_2274'), 2274))) from jsonb_array_elements(p_plan->'buildings') b where b ? 'geom_2274');
  amen := (select st_union(st_makevalid(st_setsrid(st_geomfromgeojson(a->'geom_2274'), 2274))) from jsonb_array_elements(coalesce(p_plan->'amenity','[]'::jsonb)) a where a ? 'geom_2274');
  drv_old := (select st_union(st_makevalid(st_setsrid(st_geomfromgeojson(d->'geom_2274'), 2274))) from jsonb_array_elements(p_plan->'drives') d where d ? 'geom_2274');
  if site is null or bl is null or drv_old is null then return jsonb_build_object('error','plan geometry missing'); end if;
  bl := st_setsrid(bl, 2274); amen := st_setsrid(amen, 2274); drv_old := st_setsrid(drv_old, 2274);
  area := st_difference(st_buffer(site, -side), st_setsrid(st_union(array_remove(array[st_buffer(bl, walk), st_buffer(amen, walk)], null)), 2274));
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
    ar := st_rotate(area, -th, c);
    arc := case when shd is null or st_isempty(shd) then ar else st_rotate(st_difference(area, shd), -th, c) end;
    ix := st_x(st_rotate(inner_pt, -th, c)); iy := st_y(st_rotate(inner_pt, -th, c));
    xmin := st_xmin(ar); xmax := st_xmax(ar); ymin := st_ymin(ar); ymax := st_ymax(ar);
    spine := st_intersection(st_makeenvelope(ix - aw/2, ymin - 1, ix + aw/2, ymax + 1, 2274), ar);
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

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Never lets a geometry failure in the parking redraw break the plan: on any error the plan comes back unchanged, with the reason.
begin
  return public.fn_mf_apply_parking_field_core(p_ogc_fid, p_plan, p_force);
exception when query_canceled then raise;
  when others then return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'redraw failed: ' || left(sqlerrm, 160)));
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
  net := st_setsrid(st_geomfromtext(f->>'net'), 2274);
  site := (select st_setsrid(geom_2274, 2274) from public.parcels where ogc_fid = p_ogc_fid);
  bl := (select st_setsrid(st_union(st_makevalid(st_setsrid(st_geomfromgeojson(x->'geom_2274'), 2274))), 2274) from jsonb_array_elements(p_plan->'buildings') x where x ? 'geom_2274');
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
    kc := (select st_collect(g) from (select d.geom g from st_dump(cells) d order by st_distance(d.geom, bl), st_distance(d.geom, st_setsrid(st_geomfromtext(f->>'throat'), 2274)) limit req + 2 * minb) z);
    th := (f->>'th')::float8; c := st_setsrid(st_makepoint((f->>'cx')::float8, (f->>'cy')::float8), 2274);
    sp := st_rotate(st_setsrid(st_geomfromtext(f->>'spine'), 2274), -th, c); kr := st_rotate(kc, -th, c);
    tr := st_setsrid(st_geomfromtext(f->>'throat'), 2274); trr := st_rotate(tr, -th, c);
    y0 := least(st_ymin(kr), st_ymin(trr)) - aw; y1 := greatest(st_ymax(kr), st_ymax(trr)) + aw;
    sp := st_rotate(st_intersection(sp, st_makeenvelope(st_xmin(sp) - 1, y0, st_xmax(sp) + 1, y1, 2274)), th, c);
    net2 := st_setsrid(st_union(array_remove(array[st_buffer(tr, 0.5), sp, (select st_union(st_intersection(a.geom, st_buffer(st_convexhull(st_collect((select st_collect(k.geom) from st_dump(kc) k where st_dwithin(k.geom, a.geom, 1)), sp)), 1)))
                 from st_dump(st_collectionextract(st_setsrid(st_geomfromtext(f->>'aisles'), 2274), 3)) a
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

CREATE OR REPLACE FUNCTION public.fn_mf_units_first_pick(p_ogc_fid integer, p_context_id uuid, p_cur jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Units objective only (training.ai_config mf_objective, or guc mf.objective): compare the plan in hand with the engine's
-- schemes in mf_units_regimes on the homes the app will show (fn_mf_unit_program_feedback), never accepting more failed
-- layout rules (fn_mf_layout_rules). A steered plan (notes applied) stays when within units_within of the best.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_units_regimes'); rg text; r jsonb; best jsonb; bu numeric; cu numeric; u numeric;
  rules text[] := public.fn_mf_layout_rules(); cr int; rr int; tried jsonb := '[]'::jsonb; within numeric; steered boolean;
begin
  if public.fn_mf_objective() <> 'units'
     or p_cur is null or p_cur ? 'error' or p_context_id is null or cfg is null then return p_cur; end if;
  within := coalesce((cfg->>'units_within')::numeric, 1);
  steered := coalesce(p_cur#>>'{feedback,own}', '') = 'applied';
  cu := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, p_cur || '{"typology":"multifamily"}'::jsonb))#>>'{metrics,units}', p_cur#>>'{metrics,units}', '0')::numeric;
  cr := (select count(*) from jsonb_array_elements_text(coalesce(public.fn_mf_design_checks(p_ogc_fid, p_cur)->'fails', '[]'::jsonb)) f where f = any(rules));
  bu := cu;
  for rg in select jsonb_array_elements_text(cfg->'regimes') loop
    begin
      r := public.fn_mf_solve_core(p_ogc_fid, 'multifamily', 1, null, null, false, p_context_id, rg);
      if r ? 'error' then tried := tried || jsonb_build_object('regime', rg, 'error', r->>'error'); continue; end if;
      r := public.fn_normalize_tip_site_layers(r || jsonb_build_object('regime', rg, 'design_source', 'engine scheme, most homes (units objective)'));
      u := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, r || '{"typology":"multifamily"}'::jsonb))#>>'{metrics,units}', '0')::numeric;
      rr := (select count(*) from jsonb_array_elements_text(coalesce(public.fn_mf_design_checks(p_ogc_fid, r)->'fails', '[]'::jsonb)) f where f = any(rules));
      tried := tried || jsonb_build_object('regime', rg, 'homes', u, 'layout_rule_fails', rr);
      if rr <= cr and u > bu then best := r; bu := u; end if;
    exception when query_canceled then raise; when others then tried := tried || jsonb_build_object('regime', rg, 'error', left(sqlerrm, 120)); end;
  end loop;
  if best is null or (steered and cu >= within * bu) then
    return p_cur || jsonb_build_object('units_first', jsonb_build_object('kept', true, 'homes', cu, 'best_other', bu, 'tried', tried));
  end if;
  return best || jsonb_build_object('feedback', p_cur->'feedback', 'context_id', coalesce(best->>'context_id', p_cur->>'context_id'),
    'units_first', jsonb_build_object('kept', false, 'homes', bu, 'replaced_homes', cu, 'replaced_regime', p_cur->>'regime', 'tried', tried,
      'rule', 'units objective: most homes the app shows, no more failed layout rules; a steered plan is kept within ' || within || ' of the best',
      'note', case when steered then 'your notes gave ' || cu || ' homes; this scheme gives ' || bu else null end));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_objective()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- the apartment objective (owner: gates, then most homes, then ROI): guc mf.objective, else training.ai_config mf_objective; readable by the app's roles
  select coalesce(nullif(current_setting('mf.objective', true), ''), (select value->>'objective' from training.ai_config where key = 'mf_objective'), 'gsf')
$function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_ai_realize(p_ogc_fid integer, p_context_id uuid, p_massing jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare r jsonb; reg text; step text; mp jsonb; dmax numeric; d numeric; m jsonb := p_massing;
begin
  if jsonb_typeof(m) <> 'object' or length(m::text) > 8000 then return jsonb_build_object('error', 'bad design'); end if;
  mp := fn_get_planner_solver_brief(p_context_id, p_ogc_fid)#>'{solver_brief,massing_program}';
  dmax := coalesce(nullif(mp->>'per_leg_depth_ft','')::numeric, nullif(mp#>>'{solver_seed,bar_depth_ft}','')::numeric);
  d := nullif(m#>>'{solver_seed,bar_depth_ft}','')::numeric;
  if dmax is not null and d is not null and d > dmax then
    m := jsonb_set(jsonb_set(m, '{solver_seed,bar_depth_ft}', to_jsonb(dmax)), '{per_building,bar_depth_ft}', to_jsonb(dmax), true);
  end if;
  reg := case m->>'parti'
           when 'street_bar_parking_behind' then 'street_bar'
           when 'L_scheme_bar_on_frontage_wing_deep' then 'l_scheme'
           when 'perpendicular_bars_court_to_street' then 'perpendicular'
           else 'surface' end;
  if public.fn_mf_objective() = 'units' then
    -- units objective (owner: most homes first): try every step, with the design as given and, when the parcel's own massing
    -- program is the same scheme (parti, bar count, bar depth), with that program too; keep the plan with the most homes
    declare best jsonb; bstep text; ov text; same boolean;
    begin
      same := coalesce(mp#>>'{solver_seed,parti}', '') = coalesce(m#>>'{solver_seed,parti}', m->>'parti', '')
              and coalesce(mp#>>'{solver_seed,bar_count}', '') = coalesce(m#>>'{solver_seed,bar_count}', '')
              and coalesce((mp#>>'{solver_seed,bar_depth_ft}')::numeric, -1) = coalesce((m#>>'{solver_seed,bar_depth_ft}')::numeric, -2);
      foreach ov in array case when same then array['design', 'program'] else array['design'] end loop
        perform set_config('mf.massing_override', case when ov = 'design' then m::text else '' end, true);
        foreach step in array array['exact','split_one','plus_one'] loop
          begin r := fn_mf_solve_core(p_ogc_fid, 'multifamily', 1, null, null, false, p_context_id, reg || ':' || step);
          exception when others then r := jsonb_build_object('error', sqlerrm); end;
          -- homes counted the way the app shows them: the market unit program on the plan's floor area, parking and legal cap
          if not (r ? 'error') then
            begin r := r || jsonb_build_object('units_program', (public.fn_mf_unit_program_feedback(p_ogc_fid, r || '{"typology":"multifamily"}'::jsonb))#>'{metrics,units}');
            exception when others then null; end;
          end if;
          if not (r ? 'error') and (best is null or coalesce((r->>'units_program')::numeric, (r#>>'{metrics,units_est}')::numeric, 0) > coalesce((best->>'units_program')::numeric, (best#>>'{metrics,units_est}')::numeric, 0)) then
            best := r || jsonb_build_object('realized_from', case when ov = 'design' then 'the design as given' else 'the parcel massing program (same scheme)' end); bstep := step;
          end if;
        end loop;
      end loop;
      perform set_config('mf.massing_override', '', true);
      if best is not null then r := best; step := bstep; end if;
    end;
  else
  perform set_config('mf.massing_override', m::text, true);
  foreach step in array array['exact','split_one','plus_one'] loop
    begin
      r := fn_mf_solve_core(p_ogc_fid, 'multifamily', 1, null, null, false, p_context_id, reg || ':' || step);
    exception when others then r := jsonb_build_object('error', sqlerrm);
    end;
    exit when not (r ? 'error');
  end loop;
  perform set_config('mf.massing_override', '', true);
  end if;
  if r ? 'error' then return jsonb_build_object('error', r->>'error', 'regime', reg); end if;
  r := fn_normalize_tip_site_layers(r || jsonb_build_object('massing_relaxation', step, 'regime', reg || ':' || step,
         'design_source', 'generative model proposal', 'model_massing', m));
  return jsonb_build_object('plan', r, 'checks', fn_mf_design_checks(p_ogc_fid, r));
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
  net := (tk->>'gsf')::numeric * eff;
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
     or lower(coalesce(p_typology, 'multifamily')) <> 'multifamily' then return public.fn_mf_unit_program_feedback(p_ogc_fid, case when p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0 then base else public.fn_mf_apply_parking_field(p_ogc_fid, base) end); end if;
  -- the market's unit program on every apartment plan (owner 2026-11-30; training.ai_config mf_unit_program): homes and mix sized to the rent comps
  -- surface parking redrawn as a field of whole stalls on double-loaded aisles (owner 2026-12-08; training.ai_config mf_parking_field.live)
  return public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_parking_field(p_ogc_fid, public.fn_mf_units_first_pick(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id),
           public.fn_mf_feedback_steer_plan(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id), base))));
end $function$
;
