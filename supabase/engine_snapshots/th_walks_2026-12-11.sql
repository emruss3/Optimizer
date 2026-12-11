-- GRD-6 engine half (townhome mews walks), applied to live Supabase 2026-12-11 by the Claude parking thread.
-- Owner approval: "Yes" (engine halves to this side, 2026-12-11 22:51 UTC). Built behind ai_config th_walks.live = false;
-- the owner chose "Switch it on now" and it was switched ON at 23:05 UTC.
--
-- What it does: when th_walks.live is true (or the session sets th_walks.live = on), the townhome app answer
-- (fn_generate_th_site_plan_v3_app and fn_generate_th_site_plan_v3_app_opt) gains
--   walks:        [{kind mews_walk|court_walk|mews_tie|stoop, geom (EPSG:4326 LineString), width_ft, length_ft, ...}]
--   walk_metrics: {doors, doors_reaching_hard, green_walks, green_walks_tied, garages_facing_no_drive, walk_sf, basis}
-- A mews/court walk runs along each green the doors face, each end tied to an alley, street or the street frontage
-- on a line that crosses no home; every door gets a stoop to that walk or to the frontage. The garage side of each
-- home is the short side whose 25 ft probe meets an alley or street; a garage whose probe meets none is counted.
--
-- Release record
--   public.fn_th_v3_walks(integer, jsonb)              new   md5 c245ef77cbc2b7b30a30fc3ca6b7d252
--   public.fn_th_v3_walks_apply(integer, jsonb)        new   md5 6cec91e98ac7081de3857af9bb9462b6
--   training.fn_test_th_walks()                        new   md5 7f353c80b7c0e95572e0104e84da676c
--   public.fn_generate_th_site_plan_v3_app(int, int)   36a7f49f280caaee0bc48db50143a990 -> 28bfcb55c3377d802bd59d6741d16075
--   public.fn_generate_th_site_plan_v3_app_opt(...)    f29ce0cb70d1cdd7d7637d59c8b17fdf -> 57087e1343bf7987a942b4e8e0fb05dd
--   training.ai_config th_walks                        new   {"live": false, "note": ...}
-- The two app functions were patched with anchors (md5 checked before the patch): each early
-- `return public.fn_generate_th_site_plan_v3_app_core(...)` now passes through fn_th_v3_walks_apply, and the final
-- return of each passes r through it. With the switch off the answer is unchanged (tested: 451 Ponder app answer has
-- no walks key, 58 homes).
--
-- Measured 2026-12-11 with the switch on for the session only, one parcel per call (saved as
-- training.mf_parking_fresh tag 'th_walk_on'):
--   parcel                       homes  doors reaching hard  green walks tied  garages facing no drive  walk sf  longest stoop
--   451 Ponder Pl   (659512)        58   58 of 58             3 of 3            0                        8,389    26.2 ft
--   468 Ponder Pl   (659461)        40   40 of 40             3 of 3            0                        6,165    25.7 ft
--   2622 W Heiman   (667574)        44   44 of 44             4 of 4            0                        6,524    20.6 ft
-- No walk crosses another home on any of the three. Homes are unchanged (the walks never move a home).
-- Walks add about 0.25 s to the app plan (451 Ponder: 240 ms).
-- Before (scope GRD-6): 2622 W Heiman 4 of 28 front walks reached the drive, 4 crossed a home; 451 Ponder south row
-- 0 of 9 doors reached a walk. The engine answer had no walks at all.
--
-- Tests: select * from training.fn_test_th_walks();  -- 21 of 21 pass (7 per parcel):
--   every door reaches a hard surface; each green the doors face has a tied walk; no walk crosses another home;
--   stoops at most 30 ft; no garage faces a missing drive; a plan with its alleys removed is caught (every garage
--   flagged); switch off leaves the answer unchanged.
--
-- Not done here: the app reading `walks` (MassingData.walks / town court-walk module, #559) is the app half.

CREATE OR REPLACE FUNCTION public.fn_th_v3_walks(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- GRD-6 engine half (2026-12-11): the walks of a townhome plan, so every door reaches a hard surface.
--  * Each home's two short sides: the garage side is the one whose 25 ft probe straight out meets an alley or street
--    (else the nearer one); the door is the other side.
--  * Each green that doors face gets one walk: down its long axis where rows face each other across it (a mews), or
--    along the door fronts 4 ft out where one row faces it. Each end ties to the nearest alley, street or the street
--    frontage, straight or around the end of the row, on lines that cross no home.
--  * A stoop walk runs from each door to that walk, or, for a home facing the street, to the street frontage.
--  * Garages whose probe meets no alley or street are counted (a garage facing no drive).
-- Geometry in EPSG:4326 GeoJSON like the rest of the answer; lengths in feet.
declare hard geometry; front geometry; tgt geometry; bl geometry; blk geometry; nothing geometry := 'GEOMETRYCOLLECTION EMPTY'::geometry;
  out jsonb := '[]'::jsonb; x jsonb; hg geometry; r geometry; segs geometry[]; ml float8; c geometry; m geometry;
  homes geometry[] := '{}'; doors geometry[] := '{}'; dout geometry[] := '{}'; garages geometry[] := '{}'; gok boolean[] := '{}';
  greens geometry[] := '{}'; walks geometry[] := '{}'; tied boolean[] := '{}';
  wl geometry; tie geometry; tie2 geometry; p geometry; v geometry; dpt geometry; others geometry; i int; k int; best int; ties int;
  ux float8; uy float8; nx float8; ny float8; tmin float8; tmax float8; ox float8; oy float8; sgn float8;
  n_doors int := 0; n_reached int := 0; n_bad_garage int := 0; gw float8 := 5; sw float8 := 4; reach_ft float8 := 120; two_sided boolean;
  e1 geometry; e2 geometry; p1 boolean; p2 boolean;
begin
  if coalesce(jsonb_array_length(p_plan->'buildings'), 0) = 0 then return p_plan; end if;
  select st_union(st_transform(st_setsrid(st_geomfromgeojson(a->>'geom'), 4326), 2274)) into hard
    from jsonb_array_elements(coalesce(p_plan->'alleys', '[]'::jsonb) || coalesce(p_plan->'streets', '[]'::jsonb)) a
    where a ? 'geom' and jsonb_typeof(a->'geom') = 'object';
  front := st_setsrid(st_geomfromgeojson(public.fn_parcel_frontage(p_ogc_fid)->>'streets_geom_2274'), 2274);
  tgt := coalesce(st_union(hard, front), hard, front);
  for x in select a from jsonb_array_elements(p_plan->'buildings') a loop
    hg := st_transform(st_setsrid(st_geomfromgeojson(x->>'geom'), 4326), 2274);
    homes := homes || hg; c := st_centroid(hg);
    r := st_exteriorring(st_orientedenvelope(hg));
    segs := array(select st_makeline(st_pointn(r, j), st_pointn(r, j + 1)) from generate_series(1, 4) j);
    ml := (select min(st_length(s)) from unnest(segs) s);
    segs := array(select s from unnest(segs) s where st_length(s) <= ml + 0.5);
    e1 := segs[1]; e2 := coalesce(segs[2], segs[1]);
    p1 := hard is not null and st_intersects(st_makeline(st_lineinterpolatepoint(e1, 0.5), st_translate(st_lineinterpolatepoint(e1, 0.5),
            25 * (st_x(st_lineinterpolatepoint(e1, 0.5)) - st_x(c)) / greatest(st_distance(st_lineinterpolatepoint(e1, 0.5), c), 0.01),
            25 * (st_y(st_lineinterpolatepoint(e1, 0.5)) - st_y(c)) / greatest(st_distance(st_lineinterpolatepoint(e1, 0.5), c), 0.01))), hard);
    p2 := hard is not null and st_intersects(st_makeline(st_lineinterpolatepoint(e2, 0.5), st_translate(st_lineinterpolatepoint(e2, 0.5),
            25 * (st_x(st_lineinterpolatepoint(e2, 0.5)) - st_x(c)) / greatest(st_distance(st_lineinterpolatepoint(e2, 0.5), c), 0.01),
            25 * (st_y(st_lineinterpolatepoint(e2, 0.5)) - st_y(c)) / greatest(st_distance(st_lineinterpolatepoint(e2, 0.5), c), 0.01))), hard);
    if (p2 and not p1) or (p1 = p2 and coalesce(st_distance(e2, hard), 1e9) < coalesce(st_distance(e1, hard), 1e9)) then
      garages := garages || e2; doors := doors || e1; gok := gok || p2;
    else
      garages := garages || e1; doors := doors || e2; gok := gok || p1;
    end if;
    m := st_lineinterpolatepoint(doors[array_length(doors, 1)], 0.5);
    dout := dout || st_translate(m, 3 * (st_x(m) - st_x(c)) / greatest(st_distance(m, c), 0.01), 3 * (st_y(m) - st_y(c)) / greatest(st_distance(m, c), 0.01));
  end loop;
  bl := st_union(homes);
  blk := coalesce(st_buffer(bl, 1.5), nothing);
  for x in select a from jsonb_array_elements(coalesce(p_plan->'greens', '[]'::jsonb)) a where a ? 'geom' loop
    greens := greens || st_transform(st_setsrid(st_geomfromgeojson(x->>'geom'), 4326), 2274);
  end loop;
  for i in 1 .. coalesce(array_length(greens, 1), 0) loop
    walks := walks || null::geometry; tied := tied || false;
    k := (select min(j) from generate_series(1, array_length(homes, 1)) j where st_dwithin(dout[j], greens[i], 4));
    if k is null then continue; end if;
    m := st_lineinterpolatepoint(doors[k], 0.5); c := st_centroid(homes[k]);
    ux := (st_x(st_endpoint(doors[k])) - st_x(st_startpoint(doors[k]))) / st_length(doors[k]);
    uy := (st_y(st_endpoint(doors[k])) - st_y(st_startpoint(doors[k]))) / st_length(doors[k]);
    nx := (st_x(m) - st_x(c)) / greatest(st_distance(m, c), 0.01); ny := (st_y(m) - st_y(c)) / greatest(st_distance(m, c), 0.01);
    two_sided := exists (select 1 from generate_series(1, array_length(homes, 1)) j
      where st_dwithin(dout[j], greens[i], 4)
        and ((st_x(st_lineinterpolatepoint(doors[j], 0.5)) - st_x(st_centroid(homes[j]))) * nx + (st_y(st_lineinterpolatepoint(doors[j], 0.5)) - st_y(st_centroid(homes[j]))) * ny) < 0);
    -- the walk follows the doors: for each door facing the green, a point partway across the green along that door's
    -- own facing direction (half way across, at most 15 ft out), ordered along the row; extended half a home past each end.
    wl := (select st_makeline(q.pt order by q.t) from (
      select (st_x(pp) - st_x(m)) * ux + (st_y(pp) - st_y(m)) * uy t, pp pt from (
        select st_translate(dout[j], dnx * least(coalesce(fd, 0) / 2, 15), dny * least(coalesce(fd, 0) / 2, 15)) pp from (
          select j, dnx, dny, (select max(st_distance(dout[j], st_endpoint(dd.geom))) from st_dump(st_intersection(
                 st_setsrid(st_makeline(dout[j], st_translate(dout[j], dnx * 200, dny * 200)), 2274), greens[i])) dd
                 where st_dwithin(dout[j], dd.geom, 4)) fd
          from (select j, (st_x(dout[j]) - st_x(st_centroid(homes[j]))) / greatest(st_distance(dout[j], st_centroid(homes[j])), 0.01) dnx,
                          (st_y(dout[j]) - st_y(st_centroid(homes[j]))) / greatest(st_distance(dout[j], st_centroid(homes[j])), 0.01) dny
                from generate_series(1, array_length(homes, 1)) j where st_dwithin(dout[j], greens[i], 4)) z0) z1) z2) q);
    if wl is null or st_npoints(wl) < 2 then
      wl := st_makeline(st_translate(st_startpoint(doors[k]), nx * 4, ny * 4), st_translate(st_endpoint(doors[k]), nx * 4, ny * 4));
    end if;
    wl := st_setsrid(st_makeline(array[st_translate(st_startpoint(wl), -ux * (ml / 2 + 3), -uy * (ml / 2 + 3))] || array(select (st_dumppoints(wl)).geom)
                                 || st_translate(st_endpoint(wl), ux * (ml / 2 + 3), uy * (ml / 2 + 3))), 2274);
    wl := st_linemerge(st_intersection(wl, st_difference(st_buffer(greens[i], 6), blk)));
    if wl is null or st_isempty(wl) then continue; end if;
    if st_geometrytype(wl) <> 'ST_LineString' then wl := (select d.geom from st_dump(wl) d order by st_length(d.geom) desc limit 1); end if;
    if st_length(wl) < 10 then continue; end if;
    ties := 0;
    foreach p in array array[st_startpoint(wl), st_endpoint(wl)] loop
      tie := null; tie2 := null;
      select l into tie from (select st_shortestline(p, t) l from unnest(array[hard, front]) t where t is not null) z
        where st_length(l) <= reach_ft and not st_intersects(l, blk) order by st_length(l) limit 1;
      if tie is null then
        v := st_setsrid(st_makeline(p, st_translate(p, -nx * reach_ft, -ny * reach_ft)), 2274);
        if st_intersects(v, tgt) then
          tie := st_makeline(p, st_closestpoint(st_intersection(v, tgt), p));
          if st_intersects(tie, blk) then tie := null; end if;
        end if;
        if tie is null then
          v := st_setsrid(st_makeline(p, st_translate(p, nx * reach_ft, ny * reach_ft)), 2274);
          if st_intersects(v, tgt) then
            tie := st_makeline(p, st_closestpoint(st_intersection(v, tgt), p));
            if st_intersects(tie, blk) then tie := null; end if;
          end if;
        end if;
      end if;
      if tie is not null then
        ties := ties + 1;
        if st_length(tie) > 0.5 then
          out := out || jsonb_build_object('kind', 'mews_tie', 'green', i - 1, 'width_ft', gw, 'length_ft', round(st_length(tie)::numeric, 1),
                                           'geom', st_asgeojson(st_transform(tie, 4326), 7)::jsonb);
        end if;
      end if;
    end loop;
    walks[i] := wl; tied[i] := ties > 0;
    out := out || jsonb_build_object('kind', case when two_sided then 'mews_walk' else 'court_walk' end, 'green', i - 1, 'width_ft', gw, 'tied_ends', ties,
                                     'length_ft', round(st_length(wl)::numeric, 1), 'geom', st_asgeojson(st_transform(wl, 4326), 7)::jsonb);
  end loop;
  for k in 1 .. coalesce(array_length(homes, 1), 0) loop
    n_doors := n_doors + 1;
    if not gok[k] then n_bad_garage := n_bad_garage + 1; end if;
    dpt := st_lineinterpolatepoint(doors[k], 0.5);
    others := coalesce(st_buffer(st_difference(bl, st_buffer(homes[k], 0.1)), 1), nothing);
    tie := null; best := null;
    select st_makeline(dpt, st_closestpoint(walks[j], dout[k])), j into tie, best from generate_series(1, coalesce(array_length(greens, 1), 0)) j
      where walks[j] is not null and tied[j] and st_dwithin(dout[k], greens[j], 4)
      order by st_distance(dout[k], walks[j]) limit 1;
    if tie is not null and (st_intersects(tie, others) or st_length(tie) > reach_ft) then tie := null; best := null; end if;
    if tie is null then
      select st_makeline(dpt, st_closestpoint(t, dout[k])) into tie from unnest(array[front, hard]) t
        where t is not null and st_distance(dout[k], t) <= reach_ft
          and not st_intersects(st_makeline(dpt, st_closestpoint(t, dout[k])), others)
          and not st_intersects(st_makeline(dout[k], st_closestpoint(t, dout[k])), st_buffer(homes[k], -0.5))
        order by st_distance(dout[k], t) limit 1;
    end if;
    if tie is not null then
      n_reached := n_reached + 1;
      out := out || jsonb_build_object('kind', 'stoop', 'home', k - 1, 'to', case when best is not null then 'green_walk' else 'frontage_or_alley' end,
        'green', best - 1, 'width_ft', sw, 'length_ft', round(st_length(tie)::numeric, 1), 'geom', st_asgeojson(st_transform(tie, 4326), 7)::jsonb);
    end if;
  end loop;
  return p_plan || jsonb_build_object('walks', out, 'walk_metrics', jsonb_build_object(
    'doors', n_doors, 'doors_reaching_hard', n_reached,
    'green_walks', (select count(*) from unnest(walks) s where s is not null), 'green_walks_tied', (select count(*) from unnest(tied) t where t),
    'garages_facing_no_drive', n_bad_garage,
    'walk_sf', round((select coalesce(sum((w->>'length_ft')::numeric * (w->>'width_ft')::numeric), 0) from jsonb_array_elements(out) w)),
    'basis', 'fn_th_v3_walks (GRD-6 engine half)'));
end $function$
;

revoke execute on function public.fn_th_v3_walks(integer, jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_th_v3_walks_apply(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- GRD-6 switch (2026-12-11): adds fn_th_v3_walks to a townhome app answer when ai_config th_walks.live is true, or the
-- session setting th_walks.live is on. Off, or already applied: the answer unchanged. A failure never loses the plan.
declare g text := nullif(current_setting('th_walks.live', true), ''); on_ boolean;
begin
  if p_plan is null or p_plan ? 'walk_metrics' then return p_plan; end if;
  on_ := case when g is not null then g in ('on', 'true', '1')
              else coalesce((select (value->>'live')::boolean from training.ai_config where key = 'th_walks'), false) end;
  if not on_ then return p_plan; end if;
  begin
    return public.fn_th_v3_walks(p_ogc_fid, p_plan);
  exception when others then
    return p_plan || jsonb_build_object('walk_metrics', jsonb_build_object('error', sqlerrm, 'basis', 'fn_th_v3_walks (GRD-6 engine half)'));
  end;
end $function$
;

revoke execute on function public.fn_th_v3_walks_apply(integer, jsonb) from public, anon, authenticated;

insert into training.ai_config(key, value) values ('th_walks', jsonb_build_object('live', false,
 'note', 'GRD-6 engine half (2026-12-11): when live, the townhome app plan (fn_generate_th_site_plan_v3_app, _opt) carries walks (mews/court walks, their ties to an alley, street or the frontage, and a stoop to every door) and walk_metrics from fn_th_v3_walks. Session override: set th_walks.live = on|off. Owner approval needed before live=true.'))
on conflict (key) do nothing;

-- Anchored patch of the two app functions (as run on live):
do $$ declare d text; n text; begin
 d := pg_get_functiondef('public.fn_generate_th_site_plan_v3_app(integer,integer)'::regprocedure);
 if md5(d) <> '36a7f49f280caaee0bc48db50143a990' then raise exception 'app drifted'; end if;
 n := replace(d, 'if own is null and gd is null then return public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, p_budget_ms); end if;',
                 'if own is null and gd is null then return public.fn_th_v3_walks_apply(p_ogc_fid, public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, p_budget_ms)); end if;');
 n := replace(n, E'  return r || jsonb_build_object(''feedback''', E'  -- GRD-6 (2026-12-11): walks to every door, behind ai_config th_walks.live\n  r := public.fn_th_v3_walks_apply(p_ogc_fid, r);\n  return r || jsonb_build_object(''feedback''');
 if (length(n) - length(d)) < 100 then raise exception 'app anchors'; end if;
 execute n;
 d := pg_get_functiondef('public.fn_generate_th_site_plan_v3_app_opt(integer,integer,jsonb)'::regprocedure);
 if md5(d) <> 'f29ce0cb70d1cdd7d7637d59c8b17fdf' then raise exception 'opt drifted'; end if;
 n := replace(d, 'if clean = ''{}''::jsonb then return public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, p_budget_ms); end if;',
                 'if clean = ''{}''::jsonb then return public.fn_th_v3_walks_apply(p_ogc_fid, public.fn_generate_th_site_plan_v3_app_core(p_ogc_fid, p_budget_ms)); end if;');
 n := replace(n, '  return r || jsonb_build_object(''applied_settings'', clean);', '  return public.fn_th_v3_walks_apply(p_ogc_fid, r) || jsonb_build_object(''applied_settings'', clean);');
 if (length(n) - length(d)) < 80 then raise exception 'opt anchors'; end if;
 execute n;
end $$;

-- To switch on (owner only):  update training.ai_config set value = jsonb_set(value, '{live}', 'true') where key = 'th_walks';
-- To switch off again:        update training.ai_config set value = jsonb_set(value, '{live}', 'false') where key = 'th_walks';

-- The test function (md5 7f353c80b7c0e95572e0104e84da676c on live):
create or replace function training.fn_test_th_walks()
returns table(fid integer, test text, pass boolean, detail text) language plpgsql security definer set search_path to 'public' as $f$
-- GRD-6 tests (2026-12-11) over the saved townhome app answers training.mf_parking_fresh tag 'th_walk_on'
-- (451 Ponder 659512, 468 Ponder 659461, 2622 W Heiman 667574).
declare r record; j jsonb; m jsonb; n_cross int; n_mews int; n_tied int;
begin
  for r in select f.fid, f.plan from training.mf_parking_fresh f where f.tag = 'th_walk_on' order by f.fid loop
    j := public.fn_th_v3_walks(r.fid, r.plan - 'walks' - 'walk_metrics'); m := j->'walk_metrics';
    fid := r.fid;
    test := 'every door reaches a hard surface'; pass := (m->>'doors_reaching_hard')::int = (m->>'doors')::int and (m->>'doors')::int = jsonb_array_length(r.plan->'buildings');
    detail := format('%s of %s doors', m->>'doors_reaching_hard', m->>'doors'); return next;
    select count(*) filter (where w->>'kind' in ('mews_walk', 'court_walk')), count(*) filter (where w->>'kind' in ('mews_walk', 'court_walk') and (w->>'tied_ends')::int > 0)
      into n_mews, n_tied from jsonb_array_elements(j->'walks') w;
    test := 'each green the doors face has a walk tied to a hard surface'; pass := n_mews > 0 and n_tied = n_mews;
    detail := format('%s walks, %s tied', n_mews, n_tied); return next;
    select count(*) into n_cross from jsonb_array_elements(j->'walks') w, jsonb_array_elements(r.plan->'buildings') with ordinality b(b, o)
      where (w->>'home') is distinct from (o - 1)::text
        and st_intersects(st_setsrid(st_geomfromgeojson(w->>'geom'), 4326), st_transform(st_buffer(st_transform(st_setsrid(st_geomfromgeojson(b->>'geom'), 4326), 2274), -0.5), 4326));
    test := 'no walk crosses another home'; pass := n_cross = 0; detail := format('%s crossings', n_cross); return next;
    test := 'stoops are short (at most 30 ft)';
    pass := (select max((w->>'length_ft')::numeric) <= 30 from jsonb_array_elements(j->'walks') w where w->>'kind' = 'stoop');
    detail := (select format('longest %s ft', max((w->>'length_ft')::numeric)) from jsonb_array_elements(j->'walks') w where w->>'kind' = 'stoop'); return next;
    test := 'no garage faces a missing drive'; pass := (m->>'garages_facing_no_drive')::int = 0; detail := format('%s garages facing no drive', m->>'garages_facing_no_drive'); return next;
    m := public.fn_th_v3_walks(r.fid, r.plan - 'walks' - 'walk_metrics' || '{"alleys":[],"streets":[]}'::jsonb)->'walk_metrics';
    test := 'a plan with its alleys removed is caught (every garage faces no drive)'; pass := (m->>'garages_facing_no_drive')::int = (m->>'doors')::int;
    detail := format('%s of %s', m->>'garages_facing_no_drive', m->>'doors'); return next;
    perform set_config('th_walks.live', 'off', true);
    test := 'switch off leaves the answer unchanged'; pass := public.fn_th_v3_walks_apply(r.fid, r.plan - 'walks' - 'walk_metrics') = r.plan - 'walks' - 'walk_metrics'; detail := 'th_walks.live off'; return next;
    perform set_config('th_walks.live', '', true);
  end loop;
end $f$;
revoke execute on function training.fn_test_th_walks() from public, anon, authenticated;
