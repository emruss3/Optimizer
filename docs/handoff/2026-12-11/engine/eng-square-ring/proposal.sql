-- MF-1 engine half: square a podium ring before it is returned. Walls within tol_deg of the block's two axes are
-- snapped to the axis on the outer end of the wall, so the ring loses no floor (squaring inward cost 7 of 280 homes on
-- 1023 21st Ave N); the result is clipped to the podium, so where the podium's own edge is skewed that wall keeps it.
-- Edges shorter than min_edge_ft are dropped first. Walls further off the axes keep their direction.
create or replace function public.fn_mf_square_ring_pass(p_ring geometry, p_ref geometry, p_tol_deg numeric default 12, p_min_edge_ft numeric default 1)
 returns geometry
 language plpgsql
 immutable
 set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $fn$
declare
  env geometry; th double precision; cx double precision; cy double precision; rot geometry; poly geometry; ring geometry;
  rings geometry[]; outp geometry[] := array[]::geometry[]; polys geometry[] := array[]::geometry[];
  xs double precision[]; ys double precision[]; n int; i int; j int; dx double precision; dy double precision; ang double precision;
  kind text[]; cc double precision[]; px double precision[]; py double precision[]; qx double precision[]; qy double precision[];
  nx double precision[]; ny double precision[]; a int; b int; det double precision; t double precision; tol double precision := radians(p_tol_deg);
  r int; res geometry; pt geometry;
begin
  if p_ring is null or st_isempty(p_ring) then return p_ring; end if;
  -- the block's axes: the long side of the reference's oriented envelope
  env := st_orientedenvelope(coalesce(p_ref, p_ring));
  select atan2(st_y(st_pointn(e, 2)) - st_y(st_pointn(e, 1)), st_x(st_pointn(e, 2)) - st_x(st_pointn(e, 1))) into th
    from (select st_exteriorring(env) e) z
   where st_distance(st_pointn(e, 1), st_pointn(e, 2)) >= st_distance(st_pointn(e, 2), st_pointn(e, 3))
  union all
  select atan2(st_y(st_pointn(e, 3)) - st_y(st_pointn(e, 2)), st_x(st_pointn(e, 3)) - st_x(st_pointn(e, 2)))
    from (select st_exteriorring(env) e) z
   where st_distance(st_pointn(e, 1), st_pointn(e, 2)) < st_distance(st_pointn(e, 2), st_pointn(e, 3))
  limit 1;
  cx := st_x(st_centroid(env)); cy := st_y(st_centroid(env));
  rot := st_rotate(st_forcepolygonccw(st_collectionextract(st_makevalid(p_ring), 3)), -th, cx, cy);
  for poly in select (st_dump(rot)).geom loop
    rings := array[]::geometry[];
    for r in 0 .. st_numinteriorrings(poly) loop
      ring := case when r = 0 then st_exteriorring(poly) else st_interiorringn(poly, r) end;
      ring := st_exteriorring(st_simplifypreservetopology(st_makepolygon(ring), p_min_edge_ft / 2.0));
      -- drop edges shorter than min_edge
      xs := array[]::double precision[]; ys := array[]::double precision[];
      for i in 1 .. st_npoints(ring) - 1 loop
        pt := st_pointn(ring, i);
        if array_length(xs, 1) is null or sqrt((st_x(pt) - xs[array_length(xs, 1)]) ^ 2 + (st_y(pt) - ys[array_length(ys, 1)]) ^ 2) >= p_min_edge_ft then
          xs := xs || st_x(pt); ys := ys || st_y(pt);
        end if;
      end loop;
      n := coalesce(array_length(xs, 1), 0);
      if n < 3 then continue; end if;
      -- each edge's line: H (y = c), V (x = c) or kept (through its ends)
      kind := array_fill(''::text, array[n]); cc := array_fill(0::double precision, array[n]);
      px := array_fill(0::double precision, array[n]); py := px; qx := px; qy := px;
      for i in 1 .. n loop
        j := case when i = n then 1 else i + 1 end;
        dx := xs[j] - xs[i]; dy := ys[j] - ys[i]; ang := atan2(dy, dx);
        px[i] := xs[i]; py[i] := ys[i]; qx[i] := xs[j]; qy[i] := ys[j];
        if abs(sin(ang)) <= sin(tol) then
          kind[i] := 'H'; cc[i] := case when dx > 0 then least(ys[i], ys[j]) else greatest(ys[i], ys[j]) end;   -- inside is to the left: take the outer end, so no floor is lost
        elsif abs(cos(ang)) <= sin(tol) then
          kind[i] := 'V'; cc[i] := case when dy > 0 then greatest(xs[i], xs[j]) else least(xs[i], xs[j]) end;
        else
          kind[i] := 'K';
        end if;
      end loop;
      -- new corners: where each edge's line meets the next one's
      nx := array[]::double precision[]; ny := array[]::double precision[];
      for i in 1 .. n loop
        a := case when i = 1 then n else i - 1 end; b := i;   -- the corner at vertex i joins edge a and edge b
        if kind[a] = 'H' and kind[b] = 'V' then nx := nx || cc[b]; ny := ny || cc[a];
        elsif kind[a] = 'V' and kind[b] = 'H' then nx := nx || cc[a]; ny := ny || cc[b];
        elsif kind[a] = 'H' and kind[b] = 'H' then nx := nx || xs[i] || xs[i]; ny := ny || cc[a] || cc[b];
        elsif kind[a] = 'V' and kind[b] = 'V' then nx := nx || cc[a] || cc[b]; ny := ny || ys[i] || ys[i];
        else
          -- at least one kept line: intersect the two lines; parallel lines keep the vertex
          declare ax double precision; ay double precision; adx double precision; ady double precision;
                  bx double precision; by_ double precision; bdx double precision; bdy double precision;
          begin
            if kind[a] = 'H' then ax := xs[i]; ay := cc[a]; adx := 1; ady := 0;
            elsif kind[a] = 'V' then ax := cc[a]; ay := ys[i]; adx := 0; ady := 1;
            else ax := px[a]; ay := py[a]; adx := qx[a] - px[a]; ady := qy[a] - py[a]; end if;
            if kind[b] = 'H' then bx := xs[i]; by_ := cc[b]; bdx := 1; bdy := 0;
            elsif kind[b] = 'V' then bx := cc[b]; by_ := ys[i]; bdx := 0; bdy := 1;
            else bx := px[b]; by_ := py[b]; bdx := qx[b] - px[b]; bdy := qy[b] - py[b]; end if;
            det := adx * bdy - ady * bdx;
            if abs(det) < 1e-9 then nx := nx || xs[i]; ny := ny || ys[i];
            else t := ((bx - ax) * bdy - (by_ - ay) * bdx) / det; nx := nx || (ax + t * adx); ny := ny || (ay + t * ady);
            end if;
          end;
        end if;
      end loop;
      ring := st_makeline(array(select st_makepoint(nx[k], ny[k]) from generate_series(1, array_length(nx, 1)) k) || st_makepoint(nx[1], ny[1]));
      rings := rings || st_setsrid(ring, st_srid(p_ring));
    end loop;
    if array_length(rings, 1) is null then continue; end if;
    res := st_makevalid(st_makepolygon(rings[1]));
    for r in 2 .. coalesce(array_length(rings, 1), 1) loop
      res := st_difference(res, st_makevalid(st_makepolygon(rings[r])));
    end loop;
    polys := polys || res;
  end loop;
  if array_length(polys, 1) is null then return p_ring; end if;
  res := st_rotate(st_collectionextract(st_makevalid(st_unaryunion(st_collect(polys))), 3), th, cx, cy);
  res := st_collectionextract(st_makevalid(st_intersection(res, coalesce(p_ref, res))), 3);
  return st_setsrid(res, st_srid(p_ring));
end
$fn$;

-- two passes: the second drops the sub-foot jogs the first leaves where two snapped walls meet on one axis
create or replace function public.fn_mf_square_ring(p_ring geometry, p_ref geometry, p_tol_deg numeric default 12, p_min_edge_ft numeric default 1)
 returns geometry
 language sql
 immutable
 set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $fn$
  select public.fn_mf_square_ring_pass(public.fn_mf_square_ring_pass(p_ring, p_ref, p_tol_deg, p_min_edge_ft), p_ref, p_tol_deg, p_min_edge_ft);
$fn$;
-- MF-1 engine half, part 2: the podium drafter squares its residential ring before it is returned (switch off).
insert into training.ai_config (key, value, source)
select 'mf_square_ring', '{"on": false, "tol_deg": 12, "min_edge_ft": 1}'::jsonb,
       'MF-1 (owner yes 2026-12-11): fn_generate_podium_site_plan squares the residential ring over the podium (fn_mf_square_ring): walls within tol_deg of the block''s two axes are snapped to the axis on their outer end and clipped to the podium (no floor lost), edges under min_edge_ft are dropped, and the courtyard gives up what the squared walls take; kept only when no floor is lost and the courtyard stays at least court_min across. Session override mf.square_ring = on | off.'
where not exists (select 1 from training.ai_config where key = 'mf_square_ring');

do $do$
declare
  src text := pg_get_functiondef('public.fn_generate_podium_site_plan(integer,text,integer,uuid)'::regprocedure);
  a1 text := $a$  aP := st_area(P)::numeric;
  aP := st_area(P)::numeric; aR := st_area(R)::numeric;$a$;
  b1 text := $b$  -- MF-1 (training.ai_config mf_square_ring, default off): square the ring to the block's two axes before it is returned
  declare sq_cfg jsonb := (select value from training.ai_config where key = 'mf_square_ring'); sq_r geometry; sq_a0 numeric; sq_court geometry;
  begin
    if R is not null and not st_isempty(R)
       and coalesce(nullif(current_setting('mf.square_ring', true), ''), case when coalesce(sq_cfg->'on' = 'true'::jsonb, false) then 'on' else 'off' end) = 'on' then
      sq_a0 := st_area(R);
      sq_r := public.fn_mf_square_ring(R, P, coalesce((sq_cfg->>'tol_deg')::numeric, 12), coalesce((sq_cfg->>'min_edge_ft')::numeric, 1));
      sq_court := case when court is null then null else st_collectionextract(st_makevalid(st_difference(court, sq_r)), 3) end;
      -- kept only when no floor is lost and the courtyard stays at least court_min across where it was
      if sq_r is not null and not st_isempty(sq_r) and st_isvalid(sq_r) and st_area(sq_r) >= sq_a0 - 1
         and (court is null or (sq_court is not null and not st_isempty(sq_court)
              and 2 * (st_maximuminscribedcircle(sq_court)).radius >= least(cmin, 2 * (st_maximuminscribedcircle(court)).radius))) then
        court := sq_court;
        R := sq_r;
        flags := flags || jsonb_build_array('podium_ring_squared_v1');
      else
        flags := flags || jsonb_build_array('podium_ring_squaring_rejected_v1');
      end if;
    end if;
  exception when others then flags := flags || jsonb_build_array('podium_ring_squaring_failed_v1');
  end;
  aP := st_area(P)::numeric;
  aP := st_area(P)::numeric; aR := st_area(R)::numeric;$b$;
  n int;
begin
  if md5(src) <> 'b6c452f06f275fcbb186dfbd83243125' then raise exception 'fn_generate_podium_site_plan changed since read: %', md5(src); end if;
  if position('mf_square_ring' in src) > 0 then raise exception 'already patched'; end if;
  n := (length(src) - length(replace(src, a1, ''))) / length(a1); if n <> 1 then raise exception 'anchor found % times', n; end if;
  execute replace(src, a1, b1);
end $do$;
