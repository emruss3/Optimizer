-- Snapshot 2026-12-09, release mf_parking_efficiency_v7 (live in Supabase; applied there, not from this file)
-- Owner, 451 Ponder Pl (parcel 659512): "This is a very inefficient parking layout. like 60% of it is drive aisles"
-- Owner, 468 Ponder Pl (parcel 659461): "Why would you have drive aisles in the middle of stalls like this?"
-- v7: the parking field keeps only the pavement its stalls use (each aisle from the spine out to its last stall, the spine
-- from the street entry to the farthest aisle it serves, a cross aisle only where two or more aisles run past it), picks the
-- orientation and offset by pavement per stall instead of raw stall count, and trims to the requirement by keeping whole
-- double-loaded runs (most stalls per square foot of new pavement first, nearest the buildings first).
-- Live entry point: fn_mf_apply_parking_field draws both the earlier field (fn_mf_apply_parking_field_v6, unchanged, over
-- fn_mf_apply_parking_field_core / fn_mf_parking_field) and the long-bay field (fn_mf_apply_parking_field_v7), and keeps the
-- one that holds the required stalls with less paving per stall. The long-bay search runs inside a time budget
-- (mf_parking_field.total_budget_ms, budget_ms) so the app's plan request is not slowed.
-- Config applied with this release:
--   update training.ai_config set value = value || '{"v7_phase_steps":12,"stall_tolerance":0.03,"budget_ms":3000,"total_budget_ms":3500}'::jsonb
--    where key = 'mf_parking_field';   -- phase_steps stays 4 for the earlier field
-- Cohort (53 parcels, cached plans, against the earlier field): 10 more efficient, none worse, no homes lost, no new layout
-- rule failures; 352 -> 333 sf of paving per stall and 53.8% -> 51.1% aisle where parking is drawn; about 2.8 s average.
-- Fresh app plans: 468 Ponder 188 stalls at 398 sf -> 177 at 308; 451 Ponder 243 at 347 -> 258 at 316.

CREATE OR REPLACE FUNCTION public.fn_mf_parking_pick(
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
  a_ya float8[]; a_s int[]; a_cur int[]; a_cum int[]; a_reach float8[];
  s_arm int[]; s_j int[]; s_cum int[]; s_d float8[]; c_g geometry[]; c_arm int[]; c_j int[]; k_arm int[]; k_j int[];
  total int := 0; lo float8 := p_iy; hi float8 := p_iy; cap float8; i int; a int; best_i int; best_sc float8; sc float8;
  add_n int; nlo float8; nhi float8; kept geometry; net geometry; parts geometry[]; x float8; s int; ymn float8; ymx float8; cnt int;
begin
  if p_cells is null or coalesce(array_length(p_cells, 1), 0) = 0 then return jsonb_build_object('stalls', 0); end if;
  -- slots: each stall's arm and its slot along the arm
  with c as (select g, st_xmin(g) x0, st_ymin(g) ya0, st_ymax(g) ya1, coalesce(st_distance(g, p_bl), 0) d from unnest(p_cells) g),
  k as (select g, x0, d, case when abs(m1 - round(m1)) < 0.02 then ya1 + p_aw / 2 else ya0 - p_aw / 2 end ya, case when x0 >= p_ix then 1 else -1 end s
        from (select *, ((ya1 + p_aw / 2) - (p_y0 + p_sd + p_aw / 2)) / p_mod m1 from c) q),
  jj as (select g, round(ya::numeric, 1)::float8 ya, s, case when s = 1 then round((x0 - (p_ix + p_aw / 2)) / p_sw)::int else round(((p_ix - p_aw / 2) - (x0 + p_sw)) / p_sw)::int end j, d from k),
  arms as (select ya, s, row_number() over (order by ya, s)::int arm from jj group by ya, s),
  cl as (select jj.g, arms.arm, jj.j, jj.d from jj join arms using (ya, s)),
  sl as (select arm, j, count(*)::int n, min(d) d from cl group by arm, j)
  select (select array_agg(ya order by arm) from arms), (select array_agg(s order by arm) from arms),
         (select array_agg(arm order by arm, j) from sl), (select array_agg(j order by arm, j) from sl),
         (select array_agg(cum order by arm, j) from (select arm, j, sum(n) over (partition by arm order by j)::int cum from sl) z),
         (select array_agg(d order by arm, j) from sl),
         (select array_agg(g) from cl), (select array_agg(arm) from cl), (select array_agg(j) from cl)
    into a_ya, a_s, s_arm, s_j, s_cum, s_d, c_g, c_arm, c_j;
  a_cur := array_fill(-1, array[array_length(a_ya, 1)]); a_cum := array_fill(0, array[array_length(a_ya, 1)]);
  if p_req is null or s_cum is null or (select sum(m) from (select max(c_) m from unnest(s_arm, s_cum) t(a_, c_) group by a_) z) <= p_req then
    -- keep all
    for i in 1 .. array_length(s_arm, 1) loop
      if s_j[i] > a_cur[s_arm[i]] then a_cur[s_arm[i]] := s_j[i]; end if;
    end loop;
  else
    -- how far out each arm's aisle runs unbroken from the spine or a cross aisle; stalls past a break are reached some
    -- other way, so the trim leaves them out
    a_reach := array_fill(-1e9::float8, array[array_length(a_ya, 1)]);
    for a in 1 .. array_length(a_ya, 1) loop
      x := (select max(s_j[i_]) from generate_subscripts(s_arm, 1) i_ where s_arm[i_] = a);
      select max(case when a_s[a] = 1 then st_xmax(d.geom) - (p_ix + p_aw / 2) else (p_ix - p_aw / 2) - st_xmin(d.geom) end) into x
        from st_dump(st_buffer(st_intersection(case when a_s[a] = 1 then st_makeenvelope(p_ix, a_ya[a] - p_aw / 2 + 0.5, p_ix + p_aw / 2 + (x + 1) * p_sw + 0.5, a_ya[a] + p_aw / 2 - 0.5, 2274)
                                          else st_makeenvelope(p_ix - p_aw / 2 - (x + 1) * p_sw - 0.5, a_ya[a] - p_aw / 2 + 0.5, p_ix, a_ya[a] + p_aw / 2 - 0.5, 2274) end, p_ar), 0.3)) d
       where st_intersects(d.geom, coalesce(p_spine, p_spine0));
      a_reach[a] := coalesce(x, -1e9);
    end loop;
    foreach cap in array p_caps loop
      exit when total >= p_req;
      loop
        exit when total >= p_req;
        best_i := null; best_sc := -1;
        for i in 1 .. array_length(s_arm, 1) loop
          a := s_arm[i];
          continue when s_j[i] <= a_cur[a] or s_d[i] > cap or (s_j[i] + 1) * p_sw > a_reach[a] + 0.5;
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
    -- the requirement cannot be met along unbroken aisles: keep every stall
    if total < p_req then return public.fn_mf_parking_pick(p_cells, p_ar, p_arc, p_spine0, p_xs, p_throat, p_bl, p_ix, p_iy, p_aw, p_sw, p_sd, p_mod, p_y0, null, p_minb, p_caps, p_netc, p_spine); end if;
  end if;
  -- the kept stalls, whole runs only
  select st_collect(g_), array_agg(ar_), array_agg(j_) into kept, k_arm, k_j from (
    select g_, ar_, j_, count(*) over (partition by cid) nrun
      from (select g_, ar_, j_, st_clusterdbscan(g_, 0.1, 1) over () cid
              from unnest(c_g, c_arm, c_j) t(g_, ar_, j_) where j_ <= a_cur[ar_]) q) z
   where nrun >= p_minb;
  if kept is null then return jsonb_build_object('stalls', 0); end if;
  -- the pavement those stalls use
  lo := p_iy; hi := p_iy; parts := array[st_buffer(p_throat, 0.5)];
  for a in 1 .. array_length(a_ya, 1) loop
    x := (select (max(j_) + 1) * p_sw from unnest(k_arm, k_j) t(ar_, j_) where ar_ = a);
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
  -- where the trimmed aisles do not join up (the spine is broken by the front zone, so aisles connect elsewhere), add back the
  -- pieces of the connected drive network: the cross aisles and spine over the kept rows, and the whole aisle of a cut-off arm
  if p_netc is not null and exists (select 1 from st_dump(kept) c where not st_dwithin(c.geom, net, 1)) then
    parts := parts || st_intersection(coalesce(p_spine, p_spine0), st_makeenvelope(st_xmin(p_ar) - 1, lo, st_xmax(p_ar) + 1, hi, 2274))
                   || array(select st_intersection(p_netc, st_makeenvelope(st_xmin(p_ar) - 1, a_ya[ar_] - p_aw / 2, st_xmax(p_ar) + 1, a_ya[ar_] + p_aw / 2, 2274))
                              from (select distinct k_arm[(c.path)[1]] ar_ from st_dump(kept) c where not st_dwithin(c.geom, net, 1)) z);
    net := st_unaryunion(st_collectionextract(st_makevalid(st_collect(array_remove(parts, null))), 3));
    select d.geom into net from st_dump(net) d order by st_intersects(d.geom, p_throat) desc, st_area(d.geom) desc limit 1;
    -- still cut off: the drive network where it meets the street entry
    if exists (select 1 from st_dump(kept) c where not st_dwithin(c.geom, net, 1)) then
      parts := parts || st_intersection(p_netc, st_buffer(p_throat, p_aw));
      net := st_unaryunion(st_collectionextract(st_makevalid(st_collect(array_remove(parts, null))), 3));
      select d.geom into net from st_dump(net) d order by st_intersects(d.geom, p_throat) desc, st_area(d.geom) desc limit 1;
    end if;
    -- and then the connected network around the stalls, as v6 drew it
    if exists (select 1 from st_dump(kept) c where not st_dwithin(c.geom, net, 1)) then
      net := st_intersection(p_netc, st_union(array_remove(array[st_buffer(kept, p_sd + 1), p_spine, st_buffer(p_throat, 0.5)], null)));
      select d.geom into net from st_dump(st_collectionextract(st_makevalid(net), 3)) d order by st_intersects(d.geom, p_throat) desc, st_area(d.geom) desc limit 1;
    end if;
  end if;
  kept := (select st_collect(c.geom) from st_dump(kept) c where st_dwithin(c.geom, net, 1));
  if kept is null and p_req is not null then return public.fn_mf_parking_pick(p_cells, p_ar, p_arc, p_spine0, p_xs, p_throat, p_bl, p_ix, p_iy, p_aw, p_sw, p_sd, p_mod, p_y0, null, p_minb, p_caps, p_netc, p_spine); end if;
  if kept is null then return jsonb_build_object('stalls', 0); end if;
  return jsonb_build_object('cells', st_astext(kept), 'net', st_astext(net), 'stalls', st_numgeometries(kept), 'paved_sf', st_area(net) + st_area(kept));
end $function$;



CREATE OR REPLACE FUNCTION public.fn_mf_parking_field_v7(p_ogc_fid integer, p_plan jsonb, p_context_id uuid DEFAULT NULL::uuid, p_req integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  cfg jsonb := (select value from training.ai_config where key = 'mf_parking_field');
  ctx uuid := coalesce(p_context_id, nullif(p_plan->>'context_id','')::uuid,
    (select cs.id from planner.context_snapshot cs where cs.parcel_ogc_fid = p_ogc_fid and cs.is_current and cs.typology ilike 'multi%' order by cs.created_at desc limit 1));
  brief jsonb; pk jsonb; hc jsonb; sw float8; sd float8; aw float8; walk float8; side float8; nph int; minb int; tol float8;
  site geometry; bl geometry; blr geometry; shd geometry; arc geometry; amen geometry; drv_old geometry; area geometry; throat geometry; thr geometry; fe geometry; inner_pt geometry;
  fbear float8; bbear float8; ang text; th float8; c geometry; ar geometry; ix float8; iy float8; ph int; y0 float8; ymin float8; ymax float8; xmin float8; xmax float8;
  yb float8; k int; aisle geometry; aisles geometry[]; spine geometry; spine0 geometry; xs float8[]; net geometry; netc geometry; cells geometry[]; rowcells geometry[]; x float8; cell geometry; front geometry;
  n int; i int; tried jsonb := '[]'::jsonb; mod float8; pick jsonb; cands jsonb := '[]'::jsonb; best jsonb; nmax int; target int; ths float8[] := '{}';
  t_start timestamptz := clock_timestamp(); t_ang timestamptz; budget float8; nang int; phs int[];
begin
  if p_plan is null or p_plan ? 'error' or ctx is null then return jsonb_build_object('error','no plan'); end if;
  brief := public.fn_get_planner_solver_brief(ctx, p_ogc_fid)->'solver_brief';
  pk := brief->'parking'; hc := brief->'hard_constraints';
  if coalesce(pk->>'strategy','surface') <> 'surface' then return jsonb_build_object('error','not surface parking'); end if;
  sw := coalesce((pk->>'stall_width_ft')::float8, 9); sd := coalesce((pk->>'stall_depth_ft')::float8, 18); aw := coalesce((pk->>'aisle_width_ft')::float8, 24);
  walk := coalesce((cfg->>'walk_ft')::float8, 6); side := coalesce((hc->>'side_setback_ft')::float8, 0); nph := coalesce(nullif(current_setting('mf.phase_steps', true), '')::int, (cfg->>'v7_phase_steps')::int, (cfg->>'phase_steps')::int, 4);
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
  -- a time budget so the app's request stays inside its statement limit: each orientation gets an equal share, and the offsets
  -- are tried coarse to fine (0, 1/2, 1/4, 3/4, ...) so a cut-short search still spans the module
  budget := coalesce(nullif(current_setting('mf.parking_budget_ms', true), '')::float8, (cfg->>'budget_ms')::float8, 4000);
  nang := greatest(1, case when nullif(current_setting('mf.parking_angle', true), '') is not null then 1 else jsonb_array_length(cfg->'angles') end);
  phs := array(select p_ from generate_series(0, nph - 1) p_
               order by (select coalesce(min(l_), 99) from generate_series(0, 6) l_ where (p_ * (1 << l_)) % nph = 0), p_);
  foreach ang in array array(select jsonb_array_elements_text(cfg->'angles')) loop
    continue when coalesce(nullif(current_setting('mf.parking_angle', true), ''), ang) <> ang;
    th := case ang when 'frontage' then fbear when 'frontage+90' then fbear + 90 when 'building' then coalesce(bbear, fbear) else coalesce(bbear, fbear) + 90 end;
    continue when exists (select 1 from unnest(ths) t_ where abs(((th - t_)::numeric % 360 + 360) % 360) < 0.5 or abs(((th - t_)::numeric % 360 + 360) % 360) > 359.5);
    ths := ths || th;
    th := radians(90 - th);
    ar := st_makevalid(st_snaptogrid(st_rotate(area, -th, c), 0.01));
    arc := case when shd is null or st_isempty(shd) then ar else st_makevalid(st_snaptogrid(st_rotate(st_difference(area, shd), -th, c), 0.01)) end;
    blr := st_rotate(bl, -th, c); thr := st_rotate(throat, -th, c);
    ix := st_x(st_rotate(inner_pt, -th, c)); iy := st_y(st_rotate(inner_pt, -th, c));
    xmin := st_xmin(ar); xmax := st_xmax(ar); ymin := st_ymin(ar); ymax := st_ymax(ar);
    spine := st_intersection(st_makeenvelope(ix - aw/2, ymin - 1, ix + aw/2, ymax + 1, 2274), ar);
    spine := st_union(st_intersection(spine, arc), st_intersection(spine, st_buffer(thr, aw)));
    spine0 := spine; xs := '{}';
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
    t_ang := clock_timestamp();
    foreach ph in array phs loop
      -- the trimmed redraw also keeps the offset the full field chose (guc mf.parking_phase)
      continue when nullif(current_setting('mf.parking_phase', true), '') is not null and ph <> current_setting('mf.parking_phase', true)::int;
      exit when jsonb_array_length(cands) > 0 and (extract(epoch from clock_timestamp() - t_ang) * 1000 > budget / nang
                or clock_timestamp() > coalesce(nullif(current_setting('mf.parking_deadline', true), '')::timestamptz, 'infinity'));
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
      select coalesce(array_agg(st_makeenvelope(q.x, q.yr, q.x + sw, q.yr + sd, 2274)), '{}') into cells
        from (select xx.x, rr.yr, rr.yf
                from generate_series(0, ceil((ymax - y0) / mod)::int) kk,
                     lateral (select y0 + kk * mod + i_ * (sd + aw) yr, case when i_ = 0 then y0 + kk * mod + sd + 2 else y0 + kk * mod + sd + aw - 2 end yf
                                from (values (0), (1)) v(i_)) rr,
                     lateral (select ix + aw / 2 + n_ * sw x from generate_series(0, greatest(-1, floor((xmax + 0.01 - ix - aw / 2) / sw)::int - 1)) n_
                              union all
                              select ix - aw / 2 - sw - n_ * sw from generate_series(0, greatest(-1, floor((ix - aw / 2 - xmin + 0.01) / sw)::int - 1)) n_) xx
               where y0 + kk * mod < ymax) q
       where st_within(st_makeenvelope(q.x, q.yr, q.x + sw, q.yr + sd, 2274), arc)
         and st_within(st_setsrid(st_makeline(st_makepoint(q.x + 1, q.yf), st_makepoint(q.x + sw - 1, q.yf)), 2274), netc)
         and not st_intersects(st_makeenvelope(q.x + 0.2, q.yr + 0.2, q.x + sw - 0.2, q.yr + sd - 0.2, 2274), spine);
      pick := public.fn_mf_parking_pick(cells, ar, arc, spine0, xs, thr, blr, ix, iy, aw, sw, sd, mod, y0, p_req, minb, coalesce(nullif(current_setting('mf.caps', true), '')::float8[], ARRAY[60, 120, 180, 250, 1e9]::float8[]), netc, spine);
      n := coalesce((pick->>'stalls')::int, 0);
      tried := tried || jsonb_build_object('angle', ang, 'phase', ph, 'stalls_fit', coalesce(array_length(cells, 1), 0), 'stalls', n, 'why', pick->'why', 'tot', pick->'total',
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
  nmax := (select max((e_->>'n')::int) from jsonb_array_elements(cands) e_);
  target := case when p_req is not null and nmax >= p_req then p_req else ceil(nmax * (1 - tol))::int end;
  best := (select e_ from jsonb_array_elements(cands) e_ where (e_->>'n')::int >= target
            order by (e_->>'paved')::float8 / (e_->>'n')::int, (e_->>'n')::int desc limit 1);
  return jsonb_build_object('th', best->'th', 'angle', best->'angle', 'phase', best->'phase', 'cx', st_x(c), 'cy', st_y(c),
           'spine', best->'spine', 'throat', st_astext(throat), 'aisles', best->'net', 'net', best->'net', 'cells', best->'cells',
           'stalls', (best->>'n')::int, 'stalls_max', nmax, 'paved_sf', round((best->>'paved')::numeric), 'sf_per_stall', round((best->>'paved')::numeric / (best->>'n')::int),
           'trimmed_to', p_req, 'tried', tried, 'ms', round(extract(epoch from clock_timestamp() - t_start) * 1000), 'aisle_ft', aw, 'stall_depth_ft', sd, 'stall_width_ft', sw);
end $function$;

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field_core_v7(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare cfg jsonb := (select value from training.ai_config where key = 'mf_parking_field'); f jsonb; f2 jsonb; cells geometry; net geometry;
  runs jsonb := '[]'::jsonb; total int := 0; minb int; dr jsonb; old_total int; pk_sf float8; dv_sf float8; bl_sf float8; req int;
  outp jsonb; rules text[]; f_old int; f_new int; ch_old jsonb; ch_new jsonb;
begin
  if p_plan is null or p_plan ? 'error' or not (p_force or coalesce(nullif(current_setting('mf.parking_field', true), ''), case when coalesce((cfg->>'live')::boolean, false) then 'on' else 'off' end) = 'on') then return p_plan; end if;
  f := public.fn_mf_parking_field_v7(p_ogc_fid, p_plan);
  if f ? 'error' or coalesce((f->>'stalls')::int, 0) <= 0 then
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', coalesce(f->>'error', 'no stalls fit')));
  end if;
  minb := coalesce((cfg->>'min_bay_stalls')::int, 3);
  declare up jsonb; h numeric; pr numeric; dem numeric;
  begin
    up := public.fn_mf_unit_program_feedback(p_ogc_fid, p_plan || jsonb_build_object('typology', 'multifamily',
            'metrics', (p_plan->'metrics') || jsonb_build_object('stalls', (f->>'stalls')::int)));
    h := coalesce((up#>>'{metrics,units}')::numeric, (p_plan#>>'{metrics,units_est}')::numeric, 0);
    pr := coalesce((p_plan#>>'{metrics,stalls_required}')::numeric / nullif((p_plan#>>'{metrics,units_est}')::numeric, 0), 0);
    dem := (select sum((t->>'units')::numeric * (t->>'parking_ratio')::numeric) from jsonb_array_elements(up#>'{metrics,unit_program,by_type}') t);
    req := ceil(greatest(coalesce((p_plan#>>'{metrics,stalls_required}')::numeric, 0), h * pr, coalesce(dem, 0)) * (1 + coalesce((cfg->>'reserve_pct')::numeric, 0)))::int;
  exception when others then
    req := ceil(coalesce((p_plan#>>'{metrics,stalls_required}')::numeric, 0) * (1 + coalesce((cfg->>'reserve_pct')::numeric, 0)))::int;
  end;
  -- the pro forma counts at least the plan's homes at the default parking ratio (fn_mf_unit_mix), so the trim never draws fewer
  req := greatest(coalesce(req, 0), ceil(coalesce((p_plan#>>'{metrics,units}')::numeric, (p_plan#>>'{metrics,units_est}')::numeric, 0)
           * coalesce((select sum(u.default_mix_pct / 100.0 * u.parking_ratio) from public.unit_spec u where u.typology = 'multifamily'), 0) - 0.001)::int);
  if coalesce((cfg->>'trim_to_required')::boolean, false) and req > 0 and (f->>'stalls')::int > req then
    declare prev text := current_setting('mf.parking_angle', true);
    begin
      perform set_config('mf.parking_angle', f->>'angle', true); perform set_config('mf.parking_phase', f->>'phase', true);
      -- the trim aims a little over the requirement, since whole runs too short to keep fall away after it; and steps up if it lands short
      declare m float8;
      begin
        foreach m in array array[1.03, 1.08, 1.15] loop
          f2 := public.fn_mf_parking_field_v7(p_ogc_fid, p_plan, null, least(ceil(req * m)::int, (f->>'stalls')::int));
          exit when not (f2 ? 'error') and coalesce((f2->>'stalls')::int, 0) >= req;
        end loop;
      end;
      perform set_config('mf.parking_angle', coalesce(prev, ''), true); perform set_config('mf.parking_phase', '', true);
    exception when query_canceled then raise;
      when others then perform set_config('mf.parking_angle', coalesce(prev, ''), true); perform set_config('mf.parking_phase', '', true); f2 := jsonb_build_object('error', sqlerrm);
    end;
    if not (f2 ? 'error') and coalesce((f2->>'stalls')::int, 0) >= req then f := f2; end if;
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

CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field_v7(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
declare r jsonb; prev text := current_setting('mf.dead_end_ft', true);
  dmax float8 := coalesce(nullif(current_setting('mf.dead_end_ft', true), '')::float8, ((select value from training.ai_config where key = 'mf_parking_field')->>'max_dead_end_ft')::float8, 0);
begin
  r := public.fn_mf_apply_parking_field_core_v7(p_ogc_fid, p_plan, false);
  if dmax > 0 and not coalesce((r#>>'{parking_field,applied}')::boolean, false) and r#>>'{parking_field,reason}' = 'the redrawn parking fails more layout rules'
     and clock_timestamp() < coalesce(nullif(current_setting('mf.parking_deadline', true), '')::timestamptz, 'infinity') then
    perform set_config('mf.dead_end_ft', '0', true);
    r := public.fn_mf_apply_parking_field_core_v7(p_ogc_fid, p_plan, false);
    perform set_config('mf.dead_end_ft', coalesce(prev, ''), true);
    if coalesce((r#>>'{parking_field,applied}')::boolean, false) then r := jsonb_set(r, '{parking_field,cross_aisles}', '"left out"'::jsonb); end if;
  end if;
  return r;
exception when query_canceled then raise; when others then
  perform set_config('mf.dead_end_ft', coalesce(prev, ''), true);
  perform set_config('mf.parking_angle', '', true); perform set_config('mf.parking_phase', '', true);
  return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'redraw failed: ' || left(sqlerrm, 160)));
end $function$;

-- The earlier wrapper, unchanged except for its name (it was fn_mf_apply_parking_field).
CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field_v6(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Never lets a geometry failure in the parking redraw break the plan: on any error the plan comes back unchanged, with the reason.
-- With cross aisles configured (mf_parking_field.max_dead_end_ft), a layout the gate refuses is retried without them, so a
-- parcel gets the dead-end-limited field where it passes and the plain field otherwise, before it falls back to the old parking.
declare r jsonb; prev text := current_setting('mf.dead_end_ft', true);
  dmax float8 := coalesce(nullif(current_setting('mf.dead_end_ft', true), '')::float8, ((select value from training.ai_config where key = 'mf_parking_field')->>'max_dead_end_ft')::float8, 0);
begin
  r := public.fn_mf_apply_parking_field_core(p_ogc_fid, p_plan, p_force);
  if dmax > 0 and not coalesce((r#>>'{parking_field,applied}')::boolean, false) and r#>>'{parking_field,reason}' = 'the redrawn parking fails more layout rules' then
    perform set_config('mf.dead_end_ft', '0', true);
    r := public.fn_mf_apply_parking_field_core(p_ogc_fid, p_plan, p_force);
    perform set_config('mf.dead_end_ft', coalesce(prev, ''), true);
    if coalesce((r#>>'{parking_field,applied}')::boolean, false) then
      r := jsonb_set(r, '{parking_field,cross_aisles}', '"left out: with them the layout failed more layout rules"'::jsonb);
    end if;
  elsif dmax > 0 and coalesce((r#>>'{parking_field,applied}')::boolean, false) then
    r := jsonb_set(r, '{parking_field,cross_aisles}', to_jsonb('every ' || dmax || ' ft'));
  end if;
  return r;
exception when query_canceled then raise;
  when others then
    perform set_config('mf.dead_end_ft', coalesce(prev, ''), true);
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'redraw failed: ' || left(sqlerrm, 160)));
end $function$;

CREATE OR REPLACE FUNCTION public.fn_mf_plan_paved_sf_per_stall(p_plan jsonb)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select round((pk + dr) / nullif((p_plan#>>'{metrics,stalls}')::numeric, 0))
  from (select coalesce(st_area(pg), 0)::numeric pk, coalesce(st_area(st_difference(dg, coalesce(pg, st_setsrid('POLYGON EMPTY'::geometry, 2274)))), 0)::numeric dr
          from (select (select st_setsrid(st_union(public.fn_try_geojson_2274(b->'geom_2274')), 2274) from jsonb_array_elements(coalesce(p_plan#>'{parking,bays}','[]')) b) pg,
                       (select st_setsrid(st_union(public.fn_try_geojson_2274(b->'geom_2274')), 2274) from jsonb_array_elements(coalesce(p_plan->'drives','[]')) b) dg) q) g
$function$;

-- Live entry point (called by fn_generate_mf_site_plan_v2_app and fn_mf_level_site).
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
  r6 jsonb; r7 jsonb; a6 boolean; a7 boolean; s6 int; s7 int; req int; e6 numeric; e7 numeric; pick7 boolean;
begin
  -- one time budget for the long-bay search, counted from the start of the parking step (the app's request has a 20 s limit)
  perform set_config('mf.parking_deadline', (clock_timestamp() + make_interval(secs => budget / 1000))::text, true);
  r6 := public.fn_mf_apply_parking_field_v6(p_ogc_fid, p_plan, p_force);
  r7 := public.fn_mf_apply_parking_field_v7(p_ogc_fid, p_plan);
  perform set_config('mf.parking_deadline', coalesce(prev_dl, ''), true);
  a6 := coalesce((r6#>>'{parking_field,applied}')::boolean, false); a7 := coalesce((r7#>>'{parking_field,applied}')::boolean, false);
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
