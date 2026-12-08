-- Snapshot 2026-12-08, release sf_finish_drives_and_front_dir_20261208 (live in Supabase; applied there, not from this file)

CREATE OR REPLACE FUNCTION public.fn_sf_v1_finish(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Finishing pass on a drawn subdivision plan (owner 2026-12-07, general design feedback): every house square to the street it
-- faces, every driveway running from the house across the right-of-way to the paving (down the pole on a flag lot), and no
-- leftover piece outside a lot. Tolerances from training.layout_check_params, widths from fn_sf_v1_params.
declare
  P jsonb := public.fn_sf_v1_params(); dw float8; ss float8; ftol float8; freach float8;
  pave geometry; rowg geometry; front geometry; target geometry; streetish geometry;
  pieces geometry[]; owner int[]; pads geometry[]; npad int; lots geometry[]; drives geometry[];
  i int; j int; k int; fseg geometry; lot geometry; pad geometry; rp geometry; buildable geometry;
  az_f float8; az_p float8; dlt float8; st_pt geometry; en_pt geometry; nx float8; ny float8; ln geometry; dv geometry; pole geometry;
  odrv geometry[]; resized int[] := '{}'; n_kept int := 0; n_turn int := 0; n_turn_blocked int := 0; n_drive int := 0; n_merge int := 0; n_ext int := 0; open_extra geometry := null;
begin
  if p_plan->>'status' <> 'done' or nullif(p_plan->>'pads_wkt','') is null or nullif(p_plan->>'lots_wkt','') is null then return p_plan; end if;
  dw := coalesce((P->>'driveway_w_ft')::float8, 12);
  ss := coalesce((p_plan->'setbacks'->>'side')::float8, 5);
  ftol := (select value from training.layout_check_params where key = 'face_tol_deg');
  freach := (select value from training.layout_check_params where key = 'frontage_reach_ft');
  pave := st_geomfromtext(nullif(p_plan->>'pave_wkt',''), 2274);
  rowg := st_geomfromtext(nullif(p_plan->>'row_wkt',''), 2274);
  select st_union(st_setsrid(st_geomfromtext(e->>'wkt_2274'), 2274)) into front
  from jsonb_array_elements(to_jsonb(public.fn_site_inputs(p_ogc_fid))->'edges') e where e->>'class' in ('street','street_frontage');
  streetish := st_union(array_remove(array[pave, rowg, front], null));
  if streetish is null then return p_plan; end if;
  pieces := array(select d.geom from st_dump(st_geomfromtext(p_plan->>'lots_wkt', 2274)) d order by d.path[1]);
  pads := array(select d.geom from st_dump(st_collectionextract(st_geomfromtext(p_plan->>'pads_wkt', 2274), 3)) d order by d.path[1]);
  npad := coalesce(array_length(pads, 1), 0);
  -- each piece belongs to the pad standing in it, or to the house lot it touches (flag pole); else it is leftover
  owner := array(select coalesce(
      (select q.o from unnest(pads) with ordinality q(g, o) where st_intersects(q.g, pc) order by st_area(st_intersection(q.g, pc)) desc limit 1), 0)
    from unnest(pieces) pc);
  for i in 1..coalesce(array_length(pieces,1),0) loop
    if owner[i] = 0 then
      select o into k from (select owner[j2] o, st_length(st_intersection(st_boundary(pieces[j2]), st_buffer(pieces[i], 0.5))) shared
                            from generate_series(1, array_length(pieces,1)) j2 where owner[j2] > 0 and st_dwithin(pieces[j2], pieces[i], 0.5)) z order by shared desc limit 1;
      if k is not null then owner[i] := -k; end if;   -- negative: an attached piece (pole or leftover) of lot k
    end if;
  end loop;
  lots := array_fill(null::geometry, array[npad]);
  for i in 1..coalesce(array_length(pieces,1),0) loop
    if owner[i] <> 0 then lots[abs(owner[i])] := coalesce(st_union(lots[abs(owner[i])], pieces[i]), pieces[i]);
      if owner[i] < 0 and st_area(pieces[i]) > 0 then n_merge := n_merge + case when not st_dwithin(pieces[i], streetish, freach) then 1 else 0 end; end if;
    else open_extra := coalesce(st_union(open_extra, pieces[i]), pieces[i]); end if;
  end loop;
  odrv := case when nullif(p_plan->>'drives_wkt','') is null then '{}'::geometry[] else array(select d.geom from st_dump(st_collectionextract(st_geomfromtext(p_plan->>'drives_wkt', 2274), 3)) d) end;
  drives := '{}';
  for i in 1..npad loop
    lot := lots[i]; pad := pads[i];
    if lot is null then drives := drives || null::geometry; continue; end if;
    lot := st_buffer(st_buffer(lot, 0.01), -0.01);
    -- the street edge this house faces: the lot boundary piece next to the street, nearest the house
    select sg into fseg from (select (st_dump(st_exteriorring(st_geometryn(st_multi(lot),1)))).geom lr) b0,
           lateral (select st_makeline(st_pointn(lr, kk), st_pointn(lr, kk+1)) sg from generate_series(1, st_npoints(lr)-1) kk) s
    where st_length(sg) > 5 and st_length(st_intersection(sg, st_buffer(streetish, freach))) >= 0.8 * st_length(sg) order by st_distance(sg, pad) limit 1;
    if fseg is null then drives := drives || (select o from unnest(odrv) o where st_dwithin(o, pads[i], 2) order by st_area(o) desc limit 1); continue; end if;
    -- 1. turn the house square to that edge, about its centre, if it still fits between the setbacks
    rp := coalesce(training.fn_lot_front_dir(lot, pad, streetish, freach), fseg);  -- the frontage as one direction (curves read whole)
    az_f := degrees(st_azimuth(st_startpoint(rp), st_endpoint(rp)));
    az_p := degrees(st_azimuth(st_pointn(st_exteriorring(st_orientedenvelope(pad)), 1), st_pointn(st_exteriorring(st_orientedenvelope(pad)), 2)));
    dlt := ((az_f - az_p)::numeric % 90)::float8; if dlt > 45 then dlt := dlt - 90; elsif dlt < -45 then dlt := dlt + 90; end if;
    if abs(dlt) > ftol then
      rp := st_rotate(pad, -radians(dlt), st_centroid(pad));
      buildable := st_buffer(lot, -least(ss, 5));
      if st_within(rp, st_buffer(lot, 0.5)) and st_area(st_intersection(rp, buildable)) >= 0.97 * st_area(rp) then pads[i] := rp; pad := rp; n_turn := n_turn + 1;
      else
        -- slide toward the lot centre and retry once
        rp := st_translate(rp, (st_x(st_centroid(buildable)) - st_x(st_centroid(rp))) * 0.5, (st_y(st_centroid(buildable)) - st_y(st_centroid(rp))) * 0.5);
        if st_within(rp, st_buffer(lot, 0.5)) and st_area(st_intersection(rp, buildable)) >= 0.97 * st_area(rp) then pads[i] := rp; pad := rp; n_turn := n_turn + 1;
        else
          -- the plan is too big to stand square on this lot: keep it square and shrink the footprint until it fits between the setbacks
          rp := null;
          for k in 1..5 loop
            rp := st_rotate(pad, -radians(dlt), st_centroid(pad));
            rp := st_scale(rp, st_makepoint(1 - 0.1 * k, 1 - 0.1 * k), st_centroid(rp));
            rp := st_translate(rp, st_x(st_centroid(buildable)) - st_x(st_centroid(rp)), st_y(st_centroid(buildable)) - st_y(st_centroid(rp)));
            exit when st_within(rp, st_buffer(lot, 0.5)) and st_area(st_intersection(rp, buildable)) >= 0.97 * st_area(rp);
            rp := null;
          end loop;
          if rp is not null then pads[i] := rp; pad := rp; n_turn := n_turn + 1; resized := resized || i;
          else n_turn_blocked := n_turn_blocked + 1; end if;
        end if;
      end if;
    end if;
    -- 2. the driveway: from the house face nearest the street, square to the street edge, across the right-of-way to the paving
    target := case when pave is not null and st_dwithin(fseg, coalesce(rowg, pave), freach) then st_boundary(pave) else coalesce(front, st_boundary(pave)) end;
    st_pt := st_closestpoint(pad, fseg);
    nx := -(st_y(st_endpoint(fseg)) - st_y(st_startpoint(fseg))); ny := st_x(st_endpoint(fseg)) - st_x(st_startpoint(fseg));
    if sqrt(nx*nx + ny*ny) = 0 then drives := drives || null::geometry; continue; end if;
    dlt := sqrt(nx*nx + ny*ny); nx := nx / dlt; ny := ny / dlt;
    if st_distance(st_translate(st_pt, nx * 5, ny * 5), fseg) > st_distance(st_pt, fseg) then nx := -nx; ny := -ny; end if;
    en_pt := st_closestpoint(target, st_translate(st_pt, nx * (st_distance(st_pt, fseg) + 40), ny * (st_distance(st_pt, fseg) + 40)));
    pole := null;
    -- first choice: the shortest run from the house to the paving (or the existing street line) that stays on its own lot and the right-of-way
    ln := st_shortestline(pad, case when pave is not null and st_dwithin(lot, coalesce(rowg, pave), freach) then pave else coalesce(front, pave) end);
    if ln is not null and st_length(ln) > 0 and st_within(ln, st_buffer(st_union(lot, coalesce(rowg, lot)), 2)) then
      dv := st_intersection(st_difference(st_buffer(ln, dw / 2, 'endcap=flat join=mitre'), pad), st_union(array_remove(array[st_buffer(lot, 2), st_buffer(rowg, 1), st_buffer(front, dw)], null)));
      select (dd).geom into dv from (select st_dump(st_collectionextract(dv, 3)) dd) q order by st_dwithin((dd).geom, pad, 1) desc, st_area((dd).geom) desc limit 1;
      if dv is not null and st_dwithin(dv, pad, 1) then drives := drives || dv; n_drive := n_drive + 1; continue; end if;
    end if;
    if st_numgeometries(st_multi(lot)) >= 1 and st_length(st_intersection(st_boundary(lot), st_buffer(streetish, freach))) / 2 < 0.5 * st_length(fseg) + 1
       and st_distance(pad, fseg) > 60 then
      -- a flag lot: the drive follows the pole
      pole := st_intersection(lot, st_buffer(fseg, st_distance(pad, fseg)));
      ln := st_makeline(array[st_closestpoint(pad, st_centroid(fseg)), st_centroid(fseg), st_closestpoint(target, st_centroid(fseg))]);
    else
      ln := st_makeline(st_pt, en_pt);
    end if;
    dv := st_difference(st_buffer(ln, dw / 2, 'endcap=flat join=mitre'), pad);
    dv := st_intersection(dv, st_union(array_remove(array[st_buffer(lot, 2), st_buffer(rowg, 1), case when front is null then null else st_intersection(st_buffer(front, dw), st_buffer(lot, dw)) end], null)));
    select (dd).geom into dv from (select st_dump(st_collectionextract(dv, 3)) dd) q order by st_dwithin((dd).geom, pad, 1) desc, st_area((dd).geom) desc limit 1;
    if dv is not null and not st_dwithin(dv, pad, 1) then dv := null; end if;
    if dv is null then dv := (select o from unnest(odrv) o where st_dwithin(o, pads[i], 2) order by st_area(o) desc limit 1); if dv is not null then n_kept := n_kept + 1; end if; end if;
    drives := drives || dv; if dv is not null then n_drive := n_drive + 1; end if;
  end loop;
  -- last pass, every branch: a drive that stops short of the paving (or the street line) is carried the rest of the way when the gap
  -- stays on its own lot (any length) or is short (at most 4 driveway widths) and crosses no other lot; never through another house
  for i in 1..coalesce(array_length(drives,1),0) loop
    dv := drives[i];
    continue when dv is null;
    continue when (pave is not null and st_dwithin(dv, pave, 2)) or (front is not null and st_dwithin(dv, front, 2));
    -- try the paving and the street line; a run of any length is fine on the drive's own lot, a short one (4 widths) may cross a common strip
    select c.l into ln from (select st_shortestline(dv, t) l from unnest(array_remove(array[pave, front], null)) t) c
     where not exists (select 1 from generate_series(1, npad) q where q <> i and st_intersects(st_buffer(c.l, dw / 2, 'endcap=flat'), pads[q]))
       and ((lots[i] is not null and st_within(c.l, st_buffer(lots[i], 1)))
            or (st_length(c.l) <= 4 * dw and not exists (select 1 from generate_series(1, array_length(lots,1)) q where q <> i and lots[q] is not null and st_intersects(c.l, st_buffer(lots[q], -0.5)))))
     order by st_length(c.l) limit 1;
    if ln is null and lots[i] is not null then
      -- the straight run leaves the lot (a concave lot): run from the drive to the nearest point of the lot's own frontage that it
      -- can reach in a straight line on the lot, then across the right-of-way when that is short; points every rear_pt_step_ft
      select c.l into ln from (
        select st_makeline(st_closestpoint(pads[i], pt.geom), pt.geom) l
        from st_dumppoints(st_segmentize(st_collectionextract(st_intersection(st_boundary(lots[i]), st_buffer(streetish, freach)), 2),
                           coalesce((select value from training.layout_check_params where key = 'rear_pt_step_ft'), 5))) pt) c
       where st_length(c.l) > 0 and st_within(c.l, st_buffer(lots[i], 1)) and st_length(st_intersection(c.l, st_buffer(pads[i], -0.5))) = 0
         and not exists (select 1 from generate_series(1, npad) q where q <> i and st_intersects(st_buffer(c.l, dw / 2, 'endcap=flat'), pads[q]))
       order by st_length(c.l) limit 1;
      if ln is null then
        -- no straight run on the lot (a hole or a bend in the way): one turn, at a corner of the lot drawn half a drive in from its edge
        select c.l into ln from (
          select st_makeline(array[st_closestpoint(pads[i], v.geom), v.geom, pt.geom]) l
          from st_dumppoints(st_simplify(st_buffer(lots[i], -dw / 2), 2)) v,
               st_dumppoints(st_segmentize(st_collectionextract(st_intersection(st_boundary(lots[i]), st_buffer(streetish, freach)), 2),
                             coalesce((select value from training.layout_check_params where key = 'rear_pt_step_ft'), 5))) pt) c
         where st_within(c.l, st_buffer(lots[i], 1)) and st_length(st_intersection(c.l, st_buffer(pads[i], -0.5))) = 0
           and not exists (select 1 from generate_series(1, npad) q where q <> i and st_intersects(st_buffer(c.l, dw / 2, 'endcap=flat'), pads[q]))
         order by st_length(c.l) limit 1;
      end if;
      if ln is not null and not ((pave is not null and not st_isempty(pave) and st_dwithin(st_endpoint(ln), pave, 2)) or (front is not null and st_dwithin(st_endpoint(ln), front, 2))) then
        select st_makeline(array[st_startpoint(ln), st_endpoint(ln), st_endpoint(x.l)]) into ln
        from (select st_shortestline(st_endpoint(ln), t) l from unnest(array_remove(array[pave, front], null)) t where not st_isempty(t)) x
        where st_length(x.l) <= 4 * dw order by st_length(x.l) limit 1;
        if ln is not null and st_npoints(ln) < 3 then ln := null; end if;
      end if;
    end if;
    continue when ln is null or st_length(ln) = 0;
    -- a run that starts at the house replaces the old drive; one that starts at the drive extends it
    if st_dwithin(st_startpoint(ln), pads[i], 0.5) and not st_dwithin(st_startpoint(ln), dv, 0.5) then
      dv := st_difference(st_buffer(ln, dw / 2, 'endcap=flat join=mitre'), pads[i]);
    else
      dv := st_union(dv, st_buffer(ln, dw / 2, 'endcap=flat join=mitre'));
    end if;
    if st_geometrytype(dv) = 'ST_MultiPolygon' then dv := st_buffer(st_buffer(dv, 0.5), -0.5); end if;
    drives[i] := dv; n_ext := n_ext + 1;
  end loop;
  return p_plan || jsonb_build_object(
    'pads_wkt', st_astext(st_collect(pads)),
    'drives_wkt', (select st_astext(st_collect(d)) from unnest(drives) d where d is not null),
    'lots_wkt', (select st_astext(st_multi(st_collect(l))) from unnest(lots) l where l is not null),
    'open_wkt', case when open_extra is null then p_plan->>'open_wkt' else st_astext(st_union(open_extra, st_geomfromtext(nullif(p_plan->>'open_wkt',''), 2274))) end,
    'finish', jsonb_build_object('houses_turned', n_turn, 'houses_could_not_turn', n_turn_blocked, 'houses_resized_to_stand_square', to_jsonb(resized), 'drives_redrawn', n_drive, 'drives_kept_from_engine', n_kept, 'leftover_pieces_joined_to_lots', n_merge, 'drives_carried_to_paving', n_ext,
       'source', 'fn_sf_v1_finish (owner 2026-12-07): houses square to their street, drives to the paving, no leftover pieces'));
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_lot_front_dir(p_lot geometry, p_pad geometry, p_streetish geometry, p_reach double precision)
 RETURNS geometry
 LANGUAGE plpgsql
 STABLE
AS $function$
-- The direction a house on this lot should stand square to (owner 2026-12-07: houses square to the street they face):
-- the lot's frontage within front_dir_window_ft either side of the point nearest the house, read as one chord (the local
-- tangent on a curve). If that window still bends past front_chord_bend_max (a corner), fall back to the nearest straight piece.
declare fl geometry; ch geometry; sub geometry; f float8; w float8; L float8; sg geometry;
  bend float8 := (select value from training.layout_check_params where key = 'front_chord_bend_max');
  win float8 := (select value from training.layout_check_params where key = 'front_dir_window_ft');
begin
  if p_lot is null or p_pad is null or p_streetish is null then return null; end if;
  select d.geom into fl from st_dump(st_linemerge(st_collectionextract(st_intersection(st_boundary(st_geometryn(st_multi(p_lot),1)), st_buffer(p_streetish, p_reach)), 2))) d
   where st_length(d.geom) > 5 order by st_distance(d.geom, p_pad), st_length(d.geom) desc limit 1;
  if fl is not null then
    L := st_length(fl); f := st_linelocatepoint(fl, st_closestpoint(fl, p_pad)); w := win / L;
    sub := st_linesubstring(fl, greatest(0, least(f - w, 1 - 2 * w)), least(1, greatest(f + w, 2 * w)));
    if st_geometrytype(sub) = 'ST_LineString' then
      ch := st_makeline(st_startpoint(sub), st_endpoint(sub));
      if st_length(ch) > 5 and st_hausdorffdistance(sub, ch) <= bend * st_length(ch) then return ch; end if;
    end if;
  end if;
  select s.sg into sg from (select (st_dump(st_exteriorring(st_geometryn(st_multi(p_lot),1)))).geom lr) b0,
         lateral (select st_makeline(st_pointn(lr, kk), st_pointn(lr, kk+1)) sg from generate_series(1, st_npoints(lr)-1) kk) s
   where st_length(s.sg) > 5 and st_length(st_intersection(s.sg, st_buffer(p_streetish, p_reach))) >= 0.8 * st_length(s.sg)
   order by round(st_distance(s.sg, p_pad)::numeric, 0), st_length(s.sg) desc limit 1;
  return sg;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_layout_checks(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  tol float8 := (select value from training.layout_check_params where key='drive_reach_tol_ft');
  ftol float8 := (select value from training.layout_check_params where key='face_tol_deg');
  freach float8 := (select value from training.layout_check_params where key='frontage_reach_ft');
  fmin float8 := (select value from training.layout_check_params where key='flag_min_frontage_ft');
  sshare float8 := (select value from training.layout_check_params where key='sliver_share_of_min_lot');
  minlot float8 := nullif(p_plan->>'min_lot_sf','')::float8;
  pave geometry; rowg geometry; front geometry; streetish geometry; r jsonb;
begin
  -- v2 (2026-12-07): a flag lot's pole is drawn as its own shape; it belongs to the lot it touches and its street touch is that lot's frontage
  pave := st_geomfromtext(nullif(p_plan->>'pave_wkt',''), 2274);
  rowg := st_geomfromtext(nullif(p_plan->>'row_wkt',''), 2274);
  select st_union(st_setsrid(st_geomfromtext(e->>'wkt_2274'), 2274)) into front
  from jsonb_array_elements(to_jsonb(public.fn_site_inputs(p_ogc_fid))->'edges') e where e->>'class' in ('street','street_frontage');
  streetish := st_union(array_remove(array[pave, rowg, front], null));
  with pieces as (select d.path[1] i, d.geom g from st_dump(st_geomfromtext(nullif(p_plan->>'lots_wkt',''), 2274)) d),
  pads as (select d.path[1] i, d.geom g from st_dump(st_collectionextract(st_geomfromtext(nullif(p_plan->>'pads_wkt',''), 2274), 3)) d),
  drv as (select d.path[1] i, d.geom g from st_dump(st_collectionextract(st_geomfromtext(nullif(p_plan->>'drives_wkt',''), 2274), 3)) d),
  owner as (select pc.i, (select p.i from pads p where st_intersects(p.g, pc.g) order by st_area(st_intersection(p.g, pc.g)) desc limit 1) pad_i from pieces pc),
  attach as (select o.i, coalesce(o.pad_i, (select o2.pad_i from owner o2 join pieces p2 on p2.i = o2.i where o2.pad_i is not null and st_dwithin(p2.g, pc.g, 0.5)
                                              order by st_length(st_intersection(st_boundary(p2.g), st_buffer(pc.g, 0.5))) desc limit 1)) pad_i, pc.g
             from owner o join pieces pc using (i)),
  lots as (select pad_i, st_union(g) g from attach where pad_i is not null group by pad_i),
  orphans as (select i, g from attach where pad_i is null),
  dchk as (select d.i, (st_dwithin(d.g, coalesce(pave, st_setsrid('POINT EMPTY'::geometry, 2274)), tol) or st_dwithin(d.g, coalesce(front, st_setsrid('POINT EMPTY'::geometry, 2274)), tol)) reach,
                  exists (select 1 from pads p where st_dwithin(p.g, d.g, tol)) to_house from drv d),
  pf as (select l.pad_i, p.g,
           training.fn_lot_front_dir(l.g, p.g, streetish, freach) fseg
         from lots l join pads p on p.i = l.pad_i),
  fa as (select pad_i, case when fseg is null then null else
             (select least(abs(dd), 90 - abs(dd)) from (
               select ((degrees(st_azimuth(st_startpoint(fseg), st_endpoint(fseg))) - degrees(st_azimuth(st_pointn(st_exteriorring(st_orientedenvelope(g)), 1), st_pointn(st_exteriorring(st_orientedenvelope(g)), 2))))::numeric % 90)::float8 dd) z) end ang
         from pf),
  lf as (select pad_i, st_area(g) a, st_length(st_intersection(st_boundary(g), st_buffer(streetish, freach))) front_ft from lots)
  select jsonb_build_object(
    'drives', (select count(*) from dchk), 'drives_not_reaching_street', (select count(*) from dchk where not reach),
    'drives_not_reaching_house', (select count(*) from dchk where not to_house),
    'houses', (select count(*) from pads), 'houses_without_drive', (select count(*) from pads p where not exists (select 1 from drv d where st_dwithin(d.g, p.g, tol))),
    'houses_not_square_to_street', (select count(*) from fa where ang > ftol), 'house_angle_max_deg', (select round(max(ang)::numeric,1) from fa),
    'lots', (select count(*) from lots), 'lots_without_frontage', (select count(*) from lf where front_ft < fmin),
    'orphan_pieces', (select count(*) from orphans where exists (select 1 from lots)), 'orphan_sf', (select round(sum(st_area(g))) from orphans where exists (select 1 from lots)),  -- a plan with no lots has no leftover pieces, only an empty parcel
    'lots_under_min', case when minlot is null then null else (select count(*) from lf where a < sshare * minlot) end,
    'pass', (select count(*) from dchk where not reach) = 0 and (select count(*) from dchk where not to_house) = 0
            and (select count(*) from pads p where not exists (select 1 from drv d where st_dwithin(d.g, p.g, tol))) = 0
            and coalesce((select count(*) from fa where ang > ftol), 0) = 0 and (select count(*) from lf where front_ft < fmin) = 0
            and (select count(*) from orphans) = 0 and (minlot is null or (select count(*) from lf where a < sshare * minlot) = 0)
  ) into r;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_layout_checks_v1(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  tol float8 := (select value from training.layout_check_params where key='drive_reach_tol_ft');
  ftol float8 := (select value from training.layout_check_params where key='face_tol_deg');
  freach float8 := (select value from training.layout_check_params where key='frontage_reach_ft');
  fmin float8 := (select value from training.layout_check_params where key='flag_min_frontage_ft');
  sshare float8 := (select value from training.layout_check_params where key='sliver_share_of_min_lot');
  minlot float8 := nullif(p_plan->>'min_lot_sf','')::float8;
  pave geometry; rowg geometry; front geometry; streetish geometry; r jsonb;
begin
  -- v2 (2026-12-07): a flag lot's pole is drawn as its own shape; it belongs to the lot it touches and its street touch is that lot's frontage
  pave := st_geomfromtext(nullif(p_plan->>'pave_wkt',''), 2274);
  rowg := st_geomfromtext(nullif(p_plan->>'row_wkt',''), 2274);
  select st_union(st_setsrid(st_geomfromtext(e->>'wkt_2274'), 2274)) into front
  from jsonb_array_elements(to_jsonb(public.fn_site_inputs(p_ogc_fid))->'edges') e where e->>'class' in ('street','street_frontage');
  streetish := st_union(array_remove(array[pave, rowg, front], null));
  with pieces as (select d.path[1] i, d.geom g from st_dump(st_geomfromtext(nullif(p_plan->>'lots_wkt',''), 2274)) d),
  pads as (select d.path[1] i, d.geom g from st_dump(st_collectionextract(st_geomfromtext(nullif(p_plan->>'pads_wkt',''), 2274), 3)) d),
  drv as (select d.path[1] i, d.geom g from st_dump(st_collectionextract(st_geomfromtext(nullif(p_plan->>'drives_wkt',''), 2274), 3)) d),
  owner as (select pc.i, (select p.i from pads p where st_intersects(p.g, pc.g) order by st_area(st_intersection(p.g, pc.g)) desc limit 1) pad_i from pieces pc),
  attach as (select o.i, coalesce(o.pad_i, (select o2.pad_i from owner o2 join pieces p2 on p2.i = o2.i where o2.pad_i is not null and st_dwithin(p2.g, pc.g, 0.5)
                                              order by st_length(st_intersection(st_boundary(p2.g), st_buffer(pc.g, 0.5))) desc limit 1)) pad_i, pc.g
             from owner o join pieces pc using (i)),
  lots as (select pad_i, st_union(g) g from attach where pad_i is not null group by pad_i),
  orphans as (select i, g from attach where pad_i is null),
  dchk as (select d.i, (st_dwithin(d.g, coalesce(pave, st_setsrid('POINT EMPTY'::geometry, 2274)), tol) or st_dwithin(d.g, coalesce(front, st_setsrid('POINT EMPTY'::geometry, 2274)), tol)) reach,
                  exists (select 1 from pads p where st_dwithin(p.g, d.g, tol)) to_house from drv d),
  pf as (select l.pad_i, p.g,
           (select sg from (select (st_dump(st_exteriorring(st_geometryn(st_multi(l.g),1)))).geom ln) b0,
                   lateral (select st_makeline(st_pointn(ln, k), st_pointn(ln, k+1)) sg from generate_series(1, st_npoints(ln)-1) k) s
            where st_length(sg) > 5 and st_length(st_intersection(sg, st_buffer(streetish, freach))) >= 0.8 * st_length(sg) order by st_distance(sg, p.g) limit 1) fseg
         from lots l join pads p on p.i = l.pad_i),
  fa as (select pad_i, case when fseg is null then null else
             (select least(abs(dd), 90 - abs(dd)) from (
               select ((degrees(st_azimuth(st_startpoint(fseg), st_endpoint(fseg))) - degrees(st_azimuth(st_pointn(st_exteriorring(st_orientedenvelope(g)), 1), st_pointn(st_exteriorring(st_orientedenvelope(g)), 2))))::numeric % 90)::float8 dd) z) end ang
         from pf),
  lf as (select pad_i, st_area(g) a, st_length(st_intersection(st_boundary(g), st_buffer(streetish, freach))) front_ft from lots)
  select jsonb_build_object(
    'drives', (select count(*) from dchk), 'drives_not_reaching_street', (select count(*) from dchk where not reach),
    'drives_not_reaching_house', (select count(*) from dchk where not to_house),
    'houses', (select count(*) from pads), 'houses_without_drive', (select count(*) from pads p where not exists (select 1 from drv d where st_dwithin(d.g, p.g, tol))),
    'houses_not_square_to_street', (select count(*) from fa where ang > ftol), 'house_angle_max_deg', (select round(max(ang)::numeric,1) from fa),
    'lots', (select count(*) from lots), 'lots_without_frontage', (select count(*) from lf where front_ft < fmin),
    'orphan_pieces', (select count(*) from orphans where exists (select 1 from lots)), 'orphan_sf', (select round(sum(st_area(g))) from orphans where exists (select 1 from lots)),  -- a plan with no lots has no leftover pieces, only an empty parcel
    'lots_under_min', case when minlot is null then null else (select count(*) from lf where a < sshare * minlot) end,
    'pass', (select count(*) from dchk where not reach) = 0 and (select count(*) from dchk where not to_house) = 0
            and (select count(*) from pads p where not exists (select 1 from drv d where st_dwithin(d.g, p.g, tol))) = 0
            and coalesce((select count(*) from fa where ang > ftol), 0) = 0 and (select count(*) from lf where front_ft < fmin) = 0
            and (select count(*) from orphans) = 0 and (minlot is null or (select count(*) from lf where a < sshare * minlot) = 0)
  ) into r;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_layout_check_batch(p_tag text, p_n integer DEFAULT 12, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
declare f int; k int := 0; pl jsonb;
begin
  for f in select distinct c.ogc_fid from training.sf_v1_cohort_run c
           where not exists (select 1 from training.layout_check_run r where r.tag = p_tag and r.ogc_fid = c.ogc_fid)
             and (current_setting('lc.mod', true) is null or current_setting('lc.mod', true) = '' or c.ogc_fid % current_setting('lc.mod')::int = current_setting('lc.part')::int)
           order by 1 limit p_n loop
    begin
      pl := to_jsonb(public.fn_sf_v1_plan(f, p_opt));
      insert into training.layout_check_run values (p_tag, f, coalesce((pl->>'lots')::int, 0),
        case when pl->>'status' = 'done' and coalesce((pl->>'lots')::int,0) > 0 then training.fn_layout_checks(f, pl) || jsonb_build_object('finish', pl->'finish', 'houses_not_square_v1', training.fn_layout_checks_v1(f, pl)->'houses_not_square_to_street') else jsonb_build_object('status', pl->>'status') end) on conflict do nothing;
    exception when query_canceled then raise; when others then
      insert into training.layout_check_run values (p_tag, f, 0, jsonb_build_object('error', left(sqlerrm, 200))) on conflict do nothing;
    end;
    k := k + 1;
  end loop;
  return k;
end $function$
;
