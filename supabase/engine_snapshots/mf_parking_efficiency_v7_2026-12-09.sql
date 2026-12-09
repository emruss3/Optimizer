-- Snapshot 2026-12-09, release mf_parking_efficiency_v7 (live in Supabase; applied there, not from this file)
-- Owner, 451 Ponder Pl (parcel 659512): "This is a very inefficient parking layout. like 60% of it is drive aisles"
-- v7: the parking field keeps only the pavement its stalls use (each aisle from the spine out to its last stall, the spine
-- from the street entry to the farthest aisle it serves, a cross aisle only where two or more aisles run past it), picks the
-- orientation and offset by pavement per stall instead of raw stall count, and trims to the requirement by keeping whole
-- double-loaded runs (most stalls per square foot of new pavement first, nearest the buildings first).

CREATE OR REPLACE FUNCTION public.fn_mf_parking_field_pick(
  p_cells geometry[], p_ar geometry, p_arc geometry, p_spine0 geometry, p_xs float8[], p_throat geometry, p_bl geometry,
  p_ix float8, p_iy float8, p_aw float8, p_sw float8, p_sd float8, p_mod float8, p_y0 float8,
  p_req int DEFAULT NULL, p_minb int DEFAULT 3, p_caps float8[] DEFAULT ARRAY[60, 120, 180, 250, 1e9]::float8[],
  p_netc geometry DEFAULT NULL, p_spine geometry DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'extensions'
AS $function$
#variable_conflict use_column
-- One candidate of the parking field, in its rotated frame (aisles run along x, the spine along y at x = p_ix). Every stall
-- belongs to an "arm": one side of the spine along one aisle, with slot j counted outward from the spine. Without p_req, or
-- when the candidate holds no more than p_req, every stall is kept. Otherwise stalls are added arm by arm, each step the
-- extension with the most stalls per square foot of new pavement (aisle, spine and stalls), within a widening walk distance
-- of the buildings (p_caps), until p_req is met. Runs shorter than p_minb stalls are dropped. The pavement is then drawn
-- for the kept stalls only: each aisle from the spine to its last stall, the spine from the entry to the farthest aisle, and
-- a cross aisle only where two or more aisles run past it. Returns {cells, net, stalls, paved_sf}.
declare
  a_ya float8[]; a_s int[]; a_cur int[]; a_cum int[];
  s_arm int[]; s_j int[]; s_cum int[]; s_d float8[];
  total int := 0; lo float8 := p_iy; hi float8 := p_iy; cap float8; i int; a int; best_i int; best_sc float8; sc float8;
  add_n int; nlo float8; nhi float8; kept geometry; net geometry; parts geometry[]; x float8; s int; ymn float8; ymx float8; cnt int;
begin
  if p_cells is null or coalesce(array_length(p_cells, 1), 0) = 0 then return jsonb_build_object('stalls', 0); end if;
  -- slots
  with c as (select g, st_xmin(g) x0, st_ymin(g) ya0, st_ymax(g) ya1, coalesce(st_distance(g, p_bl), 0) d from unnest(p_cells) g),
  k as (select g, x0, d, case when abs(m1 - round(m1)) < 0.02 then ya1 + p_aw / 2 else ya0 - p_aw / 2 end ya, case when x0 >= p_ix then 1 else -1 end s
        from (select *, ((ya1 + p_aw / 2) - (p_y0 + p_sd + p_aw / 2)) / p_mod m1 from c) q),
  jj as (select round(ya::numeric, 1)::float8 ya, s, case when s = 1 then round((x0 - (p_ix + p_aw / 2)) / p_sw)::int else round(((p_ix - p_aw / 2) - (x0 + p_sw)) / p_sw)::int end j, d from k),
  arms as (select ya, s, row_number() over (order by ya, s)::int arm from jj group by ya, s),
  sl as (select arms.arm, jj.j, count(*)::int n, min(jj.d) d from jj join arms using (ya, s) group by arms.arm, jj.j)
  select (select array_agg(ya order by arm) from arms), (select array_agg(s order by arm) from arms),
         array_agg(arm order by arm, j), array_agg(j order by arm, j), array_agg(cum order by arm, j), array_agg(d order by arm, j)
    into a_ya, a_s, s_arm, s_j, s_cum, s_d
    from (select arm, j, d, sum(n) over (partition by arm order by j)::int cum from sl) z;
  a_cur := array_fill(-1, array[array_length(a_ya, 1)]); a_cum := array_fill(0, array[array_length(a_ya, 1)]);
  if p_req is null or s_cum is null or (select sum(m) from (select max(c_) m from unnest(s_arm, s_cum) t(a_, c_) group by a_) z) <= p_req then
    -- keep all
    for i in 1 .. array_length(s_arm, 1) loop
      if s_j[i] > a_cur[s_arm[i]] then a_cur[s_arm[i]] := s_j[i]; end if;
    end loop;
  else
    foreach cap in array p_caps loop
      exit when total >= p_req;
      loop
        exit when total >= p_req;
        best_i := null; best_sc := -1;
        for i in 1 .. array_length(s_arm, 1) loop
          a := s_arm[i];
          continue when s_j[i] <= a_cur[a] or s_d[i] > cap;
          add_n := s_cum[i] - a_cum[a];
          continue when add_n <= 0;
          nlo := least(lo, a_ya[a] - p_aw / 2); nhi := greatest(hi, a_ya[a] + p_aw / 2);
          sc := add_n / (p_aw * p_sw * (s_j[i] - a_cur[a]) + p_aw * ((nhi - nlo) - (hi - lo)) + p_sw * p_sd * add_n);
          if sc > best_sc + 1e-9 then best_sc := sc; best_i := i; end if;
        end loop;
        exit when best_i is null;
        a := s_arm[best_i];
        total := total + s_cum[best_i] - a_cum[a];
        a_cum[a] := s_cum[best_i]; a_cur[a] := s_j[best_i];
        lo := least(lo, a_ya[a] - p_aw / 2); hi := greatest(hi, a_ya[a] + p_aw / 2);
      end loop;
    end loop;
  end if;
  -- the kept stalls, whole runs only
  select st_collect(g) into kept from (
    select g from unnest(p_cells) g
     where exists (select 1 from generate_subscripts(a_ya, 1) a_
                    where a_cur[a_] >= 0
                      and case when a_s[a_] = 1 then st_xmin(g) >= p_ix - 0.01 and st_xmax(g) <= p_ix + p_aw / 2 + (a_cur[a_] + 1) * p_sw + 0.01
                               else st_xmax(g) <= p_ix + 0.01 and st_xmin(g) >= p_ix - p_aw / 2 - (a_cur[a_] + 1) * p_sw - 0.01 end
                      and (abs(st_ymax(g) + p_aw / 2 - a_ya[a_]) < 0.2 or abs(st_ymin(g) - p_aw / 2 - a_ya[a_]) < 0.2))) z;
  if kept is null then return jsonb_build_object('stalls', 0); end if;
  kept := (select st_collect(c.geom) from st_dump(kept) c
            join (select d.geom r from st_dump(st_unaryunion(st_buffer(kept, 0.05, 'join=mitre'))) d) rr on st_within(st_pointonsurface(c.geom), rr.r)
           where (select count(*) from st_dump(kept) c2 where st_within(st_pointonsurface(c2.geom), rr.r)) >= p_minb);
  if kept is null then return jsonb_build_object('stalls', 0); end if;
  -- the pavement those stalls use
  lo := p_iy; hi := p_iy; parts := array[st_buffer(p_throat, 0.5)];
  for a in 1 .. array_length(a_ya, 1) loop
    select max(case when a_s[a] = 1 then st_xmax(c.geom) - (p_ix + p_aw / 2) else (p_ix - p_aw / 2) - st_xmin(c.geom) end) into x
      from st_dump(kept) c
     where (case when a_s[a] = 1 then st_xmin(c.geom) >= p_ix - 0.01 else st_xmax(c.geom) <= p_ix + 0.01 end)
       and (abs(st_ymax(c.geom) + p_aw / 2 - a_ya[a]) < 0.2 or abs(st_ymin(c.geom) - p_aw / 2 - a_ya[a]) < 0.2);
    a_cur[a] := case when x is null then -1 else round(x / p_sw)::int - 1 end;
    continue when x is null;
    parts := parts || st_intersection(case when a_s[a] = 1 then st_makeenvelope(p_ix, a_ya[a] - p_aw / 2, p_ix + p_aw / 2 + x, a_ya[a] + p_aw / 2, 2274)
                                            else st_makeenvelope(p_ix - p_aw / 2 - x, a_ya[a] - p_aw / 2, p_ix, a_ya[a] + p_aw / 2, 2274) end, p_ar);
    lo := least(lo, a_ya[a] - p_aw / 2); hi := greatest(hi, a_ya[a] + p_aw / 2);
  end loop;
  parts := parts || st_intersection(p_spine0, st_makeenvelope(p_ix - p_aw, lo, p_ix + p_aw, hi, 2274));
  -- cross aisles: only where two or more kept aisles run past them, between the outermost of those aisles
  if p_xs is not null then
    foreach x in array p_xs loop
      s := case when x > p_ix then 1 else -1 end;
      select count(*), min(a_ya[a_]), max(a_ya[a_]) into cnt, ymn, ymx from generate_subscripts(a_ya, 1) a_
       where a_s[a_] = s and a_cur[a_] >= 0 and abs(x - p_ix) + p_aw / 2 < p_aw / 2 + (a_cur[a_] + 1) * p_sw;
      if cnt >= 2 then parts := parts || st_intersection(st_makeenvelope(x - p_aw / 2, ymn - p_aw / 2, x + p_aw / 2, ymx + p_aw / 2, 2274), p_arc); end if;
    end loop;
  end if;
  net := st_unaryunion(st_collectionextract(st_makevalid(st_collect(array_remove(parts, null))), 3));
  select d.geom into net from st_dump(net) d order by st_intersects(d.geom, p_throat) desc, st_area(d.geom) desc limit 1;
  -- where the trimmed aisles do not join up (the spine is broken by the front zone, so aisles connect elsewhere), fall back
  -- to the connected drive network around the stalls, as v6 drew it
  if p_netc is not null and exists (select 1 from st_dump(kept) c where not st_dwithin(c.geom, net, 1)) then
    net := st_intersection(p_netc, st_union(array_remove(array[st_buffer(kept, p_sd + 1), p_spine, st_buffer(p_throat, 0.5)], null)));
    select d.geom into net from st_dump(st_collectionextract(st_makevalid(net), 3)) d order by st_intersects(d.geom, p_throat) desc, st_area(d.geom) desc limit 1;
  end if;
  kept := (select st_collect(c.geom) from st_dump(kept) c where st_dwithin(c.geom, net, 1));
  if kept is null then return jsonb_build_object('stalls', 0); end if;
  return jsonb_build_object('cells', st_astext(kept), 'net', st_astext(net), 'stalls', st_numgeometries(kept), 'paved_sf', st_area(net) + st_area(kept));
end $function$;

DROP FUNCTION IF EXISTS public.fn_mf_parking_field(integer, jsonb, uuid);
CREATE OR REPLACE FUNCTION public.fn_mf_parking_field(p_ogc_fid integer, p_plan jsonb, p_context_id uuid DEFAULT NULL::uuid, p_req integer DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Surface parking as a civil lays it out: parallel double-loaded modules (stall | aisle | stall) across the parking area, one
-- spine aisle from the street entry tying every aisle together, stalls as whole 9 x 18 rectangles that open onto an aisle,
-- off the buildings (plus a walk), the amenity and the setbacks. Tries a few orientations and module offsets.
-- v7 (owner 2026-12-09, 451 Ponder Pl: "like 60% of it is drive aisles"): each candidate is drawn with only the pavement its
-- stalls use (fn_mf_parking_field_pick), trimmed to p_req stalls when given. The candidate kept is the one with the least
-- pavement per stall among those within mf_parking_field.stall_tolerance of the most stalls (or of p_req when that is met).
-- Returns {cells, net, stalls, paved_sf, ...} or {error}. Dimensions from the solver brief; tuning in mf_parking_field.
declare
  cfg jsonb := (select value from training.ai_config where key = 'mf_parking_field');
  ctx uuid := coalesce(p_context_id, nullif(p_plan->>'context_id','')::uuid,
    (select cs.id from planner.context_snapshot cs where cs.parcel_ogc_fid = p_ogc_fid and cs.is_current and cs.typology ilike 'multi%' order by cs.created_at desc limit 1));
  brief jsonb; pk jsonb; hc jsonb; sw float8; sd float8; aw float8; walk float8; side float8; nph int; minb int; tol float8;
  site geometry; bl geometry; blr geometry; shd geometry; arc geometry; amen geometry; drv_old geometry; area geometry; throat geometry; thr geometry; fe geometry; inner_pt geometry;
  fbear float8; bbear float8; ang text; th float8; c geometry; ar geometry; ix float8; iy float8; ph int; y0 float8; ymin float8; ymax float8; xmin float8; xmax float8;
  yb float8; k int; aisle geometry; aisles geometry[]; spine geometry; spine0 geometry; xs float8[]; net geometry; netc geometry; cells geometry[]; rowcells geometry[]; x float8; cell geometry; front geometry;
  n int; i int; tried jsonb := '[]'::jsonb; mod float8; pick jsonb; cands jsonb := '[]'::jsonb; best jsonb; nmax int; target int;
begin
  if p_plan is null or p_plan ? 'error' or ctx is null then return jsonb_build_object('error','no plan'); end if;
  brief := public.fn_get_planner_solver_brief(ctx, p_ogc_fid)->'solver_brief';
  pk := brief->'parking'; hc := brief->'hard_constraints';
  if coalesce(pk->>'strategy','surface') <> 'surface' then return jsonb_build_object('error','not surface parking'); end if;
  sw := coalesce((pk->>'stall_width_ft')::float8, 9); sd := coalesce((pk->>'stall_depth_ft')::float8, 18); aw := coalesce((pk->>'aisle_width_ft')::float8, 24);
  walk := coalesce((cfg->>'walk_ft')::float8, 6); side := coalesce((hc->>'side_setback_ft')::float8, 0); nph := coalesce(nullif(current_setting('mf.phase_steps', true), '')::int, (cfg->>'phase_steps')::int, 4);
  minb := coalesce((cfg->>'min_bay_stalls')::int, 3); tol := coalesce(nullif(current_setting('mf.stall_tol', true), '')::float8, (cfg->>'stall_tolerance')::float8, 0.03);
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
    blr := st_rotate(bl, -th, c); thr := st_rotate(throat, -th, c);
    ix := st_x(st_rotate(inner_pt, -th, c)); iy := st_y(st_rotate(inner_pt, -th, c));
    xmin := st_xmin(ar); xmax := st_xmax(ar); ymin := st_ymin(ar); ymax := st_ymax(ar);
    spine := st_intersection(st_makeenvelope(ix - aw/2, ymin - 1, ix + aw/2, ymax + 1, 2274), ar);
    -- the spine stays out of the front zone except where it is the entry itself
    spine := st_union(st_intersection(spine, arc), st_intersection(spine, st_buffer(thr, aw)));
    spine0 := spine; xs := '{}';
    -- cross aisles every max_dead_end_ft either side of the spine, so no aisle dead-ends farther than that from a cross aisle
    declare dmax float8 := coalesce(nullif(current_setting('mf.dead_end_ft', true), '')::float8, (cfg->>'max_dead_end_ft')::float8, 0); kx int := 1;
    begin
      if dmax > aw then
        while ix + kx * dmax - aw/2 < xmax or ix - kx * dmax + aw/2 > xmin loop
          spine := st_union(spine, st_intersection(st_makeenvelope(ix + kx * dmax - aw/2, ymin - 1, ix + kx * dmax + aw/2, ymax + 1, 2274), arc));
          spine := st_union(spine, st_intersection(st_makeenvelope(ix - kx * dmax - aw/2, ymin - 1, ix - kx * dmax + aw/2, ymax + 1, 2274), arc));
          xs := xs || (ix + kx * dmax) || (ix - kx * dmax);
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
      net := st_setsrid(st_union(array_cat(array[st_buffer(thr, 0.5), spine], aisles)), 2274);
      select d.geom into netc from st_dump(st_collectionextract(st_makevalid(net), 3)) d order by st_intersects(d.geom, thr) desc, st_area(d.geom) desc limit 1;
      k := 0;
      while y0 + k * mod < ymax loop
        yb := y0 + k * mod;
        foreach i in array array[0, 1] loop
          rowcells := '{}';
          x := ix + aw/2;
          while x + sw <= xmax + 0.01 loop
            cell := st_makeenvelope(x, yb + i * (sd + aw), x + sw, yb + i * (sd + aw) + sd, 2274);
            front := case when i = 0 then st_makeline(st_makepoint(x + 1, yb + sd + 2), st_makepoint(x + sw - 1, yb + sd + 2))
                          else st_makeline(st_makepoint(x + 1, yb + sd + aw - 2), st_makepoint(x + sw - 1, yb + sd + aw - 2)) end;
            if st_within(cell, arc) and st_within(st_setsrid(front, 2274), netc) and not st_intersects(st_buffer(cell, -0.2), spine) then rowcells := rowcells || cell; end if;
            x := x + sw;
          end loop;
          x := ix - aw/2 - sw;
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
      -- the pavement these stalls use, trimmed to p_req when given
      pick := public.fn_mf_parking_field_pick(cells, ar, arc, spine0, xs, thr, blr, ix, iy, aw, sw, sd, mod, y0, p_req, minb, ARRAY[60, 120, 180, 250, 1e9]::float8[], netc, spine);
      n := coalesce((pick->>'stalls')::int, 0);
      tried := tried || jsonb_build_object('angle', ang, 'phase', ph, 'stalls_fit', coalesce(array_length(cells, 1), 0), 'stalls', n,
                                           'sf_per_stall', round(((pick->>'paved_sf')::numeric / nullif(n, 0))));
      if n > 0 then
        cands := cands || jsonb_build_object('th', th, 'angle', ang, 'phase', ph, 'n', n, 'paved', (pick->>'paved_sf')::float8,
          'cells', st_astext(st_rotate(st_geomfromtext(pick->>'cells', 2274), th, c)),
          'net', st_astext(st_rotate(st_geomfromtext(pick->>'net', 2274), th, c)),
          'spine', st_astext(st_rotate(spine, th, c)));
      end if;
    end loop;
  end loop;
  if jsonb_array_length(cands) = 0 then
    return jsonb_build_object('stalls', 0, 'tried', tried, 'error', 'no stalls fit');
  end if;
  -- least pavement per stall among the candidates within the tolerance of the most stalls (or that meet p_req)
  nmax := (select max((e_->>'n')::int) from jsonb_array_elements(cands) e_);
  target := case when p_req is not null and nmax >= p_req then p_req else ceil(nmax * (1 - tol))::int end;
  best := (select e_ from jsonb_array_elements(cands) e_ where (e_->>'n')::int >= target
            order by (e_->>'paved')::float8 / (e_->>'n')::int, (e_->>'n')::int desc limit 1);
  return jsonb_build_object('th', best->'th', 'angle', best->'angle', 'phase', best->'phase', 'cx', st_x(c), 'cy', st_y(c),
           'spine', best->'spine', 'throat', st_astext(throat), 'aisles', best->'net', 'net', best->'net', 'cells', best->'cells',
           'stalls', (best->>'n')::int, 'stalls_max', nmax, 'paved_sf', round((best->>'paved')::numeric), 'sf_per_stall', round((best->>'paved')::numeric / (best->>'n')::int),
           'trimmed_to', p_req, 'tried', tried, 'aisle_ft', aw, 'stall_depth_ft', sd, 'stall_width_ft', sw);
end $function$;
