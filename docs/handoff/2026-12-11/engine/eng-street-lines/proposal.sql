-- ENG-B: mapped street lines for the planner. fn_planner_neighbors returns Census TIGER street centre lines and rail
-- lines beside OSM's roads, so the 3D can pave outside the parcel only inside a mapped right-of-way and never on a rail
-- corridor (owner 2026-12-11: "a street that's not part of the parcel w/ a huge hill in the middle", "This is just an
-- example of something I have seen a bunch of").
--
-- NOT APPLIED. Proposal only, written 2026-12-11 from read-only work on the live project (okxrvetbzpoazrybhcqj): SELECTs,
-- pg_get_functiondef, information_schema, and the new function's query run as a plain SELECT. Apply as ONE migration.
--
-- WHAT CHANGES
--   1. training.ai_config row planner_street_lines, "on": false. Off, fn_planner_neighbors returns exactly what it returns
--      today (the DO block below checks this on three parcels and raises if not). The only added work off is one call of
--      the new function, which reads that row by its key and returns null.
--      Session override for one transaction (owner channel only; PostgREST cannot set it): planner.street_lines = on | off.
--   2. New function public.fn_planner_street_lines(p_ogc_fid, p_radius_ft, p_osm_roads): SECURITY DEFINER, because
--      fn_planner_neighbors is SECURITY INVOKER and the browser calls it as anon, and anon has no SELECT on
--      public.transport_line_2274 (RLS on, no policy) or on training.ai_config. Executable by anon and authenticated (it
--      must be: an invoker function calls it as them). It returns only public Census TIGER lines, or null when off.
--   3. public.fn_planner_neighbors(integer, numeric) patched at three anchors (each checked to occur exactly once):
--      a declaration; the call of the new function just before the RETURN (inside its own BEGIN ... EXCEPTION block, so
--      a fault there never takes away parcels, buildings or roads); and "|| coalesce(v_extra - 'merge_into_roads', '{}')"
--      on the returned object. New keys only, when on:
--        mapped_streets      TIGER street centre lines not already in roads: [{geom (GeoJSON LineString, EPSG:4326, 6
--                            decimals), name, highway, class, mtfcc, source "tiger", distance_ft}]
--        rails               TIGER rail lines (kind rail, MTFCC R1011 today): [{geom, name, mtfcc, source, distance_ft}]
--        street_lines_counts {osm_roads, tiger_pieces, tiger_kept, tiger_dropped_on_osm, tiger_dropped_duplicate, rails}
--        street_lines_basis  the rule in words
--        street_lines_error  only if the new function raised (SQLSTATE: message)
--      roads is unchanged unless merge_into_roads is set true in the parameter; then the mapped_streets are also appended
--      to roads (same three keys the app reads today, plus class, mtfcc, source, distance_ft). Default false: the app
--      reads mapped_streets and rails itself (see proposal.md section 7).
--
-- WHICH LINES (MTFCC, Census TIGER/Line feature class codes) AND WHY
--   Streets, default street_mtfcc ["S1100","S1200","S1400","S1630","S1640","S1730"]:
--     S1100 primary road (limited access), S1200 secondary road, S1400 local street, S1630 ramp, S1640 service drive
--     along a limited-access highway, S1730 alley. These are public right-of-way that is paved and has a centre-line
--     profile. Alleys are kept (Nashville alleys are public right-of-way; at 1011 and 1023 21st Ave N they are the
--     only lines TIGER adds) with class "alley" so the app can use an alley's narrower right-of-way.
--   Left out: S1500 vehicular trail (unpaved), S1710 walkway, S1720 stairway, S1740 private road for service vehicles,
--     S1750 internal Census use, S1780 parking lot road, S1820 bike path, S1830 bridle path. None is a public street
--     right-of-way that a gap between parcels should be paved for. The list is in the parameter and can be changed
--     without a release.
--   Rails: every line of kind rail (R-class) within the same distance, in their own list, never in roads.
--
-- DE-DUPLICATION (the rule)
--   Each TIGER line is clipped to the box round the parcel (its envelope grown by the search distance) and split into
--   LineStrings (the app's neighbors.ts keeps LineStrings only; TIGER stores MultiLineStrings). A piece shorter than
--   min_piece_ft (10 ft) is dropped. A piece COINCIDES with a line when its two ends and its points at a quarter, half
--   and three quarters of its length all lie within dedup_ft (30 ft) of that line. A piece is left out when it coincides
--   with the OSM lines this call returns in roads (OSM wins: the app already draws those), or with one TIGER street
--   piece ranked above it (rank: S1400, S1200, S1100, S1640, S1630, S1730; then named before unnamed; then a local
--   name before a route number such as "US Hwy" or "State Hwy"; then id). That collapses TIGER's concurrent routes
--   (Rosa L Parks Blvd = Metrocenter Blvd = US Hwy 41 Alt = US Hwy 41 (Alt) Scn = State Hwy 12, five coincident lines
--   at 451 Ponder Pl) and a misspelled copy (Bowlfield Dr over Bowfield Ct at 4701 Bowfield). A piece that only
--   partly runs along OSM is kept whole; the app unions right-of-way bands, so an overlap costs nothing.
--
-- SEARCH DISTANCE
--   radius_ft (parameter, unset by default) or else p_radius_ft + 200 ft, at least 700 ft, at most 2,000 ft. The app
--   calls with 500, so 700 ft: neighbour parcels come from 500 ft and the app lays inferred streets across gaps up to
--   105 ft beyond them. OSM roads keep their own 1,500 ft search, unchanged. At most max_lines (120) of each list,
--   nearest first.
--
-- WHAT WAS MEASURED (2026-12-11, read-only; values and queries in tests.sql and proposal.md)
--   fn_planner_neighbors(integer,numeric) md5 ce15d406a5b51bf12488a758d9ec6416, 3,372 characters, SECURITY INVOKER,
--   STABLE, search_path pg_catalog, public, extensions; EXECUTE: anon, authenticated, service_role, postgres. No other
--   function calls it (searched pg_proc.prosrc). fn_planner_street_lines does not exist; key planner_street_lines does
--   not exist; fn_engine_drift() returned no rows.
--   Call time today, owner channel, ten harness parcels: 6 to 26 ms warm, 78 ms on the first call of the session.
--   The new function's query run as a plain SELECT on the ten parcels: 2 to 16 street pieces kept and 0 to 9 rail pieces
--   per parcel, 1.4 to 7.0 KB added, 29 to 102 ms (execution) plus about 35 ms of planning on a first call.
--
-- AFTER APPLYING, the source of fn_planner_neighbors should read md5 61c97eadaadbc40ce41da6a7a114ee3b, 4,154 characters
--   (computed locally from the live source with the three replacements below; confirm with tests.sql A1).
-- RECORDING: training.fn_engine_record_release() and fn_engine_drift() cover a fixed list of engine functions and NOT
--   these two, so recording a release records nothing about this change and drift cannot see it. Record the md5s above
--   by hand in RELEASES.md and export both sources (tests.sql A1, E1).
--
-- TO TURN ON (after tests.sql B and C pass): it changes nothing the app shows until the app reads the new keys, because
--   roads is untouched while merge_into_roads is false.
--   update training.ai_config set value = value || '{"on": true}'::jsonb,
--     source = source || ' | on <date>: <what was measured>' where key = 'planner_street_lines';
-- TO UNDO: set "on" back to false. fn_planner_neighbors then returns exactly what it returned before the patch.

-- 1. the parameter, OFF
insert into training.ai_config (key, value, source)
select 'planner_street_lines',
       '{"on": false, "merge_into_roads": false, "street_mtfcc": ["S1100","S1200","S1400","S1630","S1640","S1730"], "dedup_ft": 30, "min_piece_ft": 10, "max_lines": 120}'::jsonb,
       'owner 2026-12-11 (the 3D paves "a street that''s not part of the parcel w/ a huge hill in the middle"; seen at 1011 and 1023 21st Ave N and 2400 W Heiman, where the gap is the Nashville & Eastern rail corridor). on: fn_planner_neighbors adds mapped_streets (Census TIGER street centre lines, MTFCC street_mtfcc, clipped to the box round the parcel, minus those that coincide with OSM roads or with a higher-ranked TIGER line: 5 probe points within dedup_ft) and rails (TIGER R-class lines). merge_into_roads: also append mapped_streets to roads. radius_ft (unset): p_radius_ft + 200 ft, at least 700. Session override planner.street_lines = on | off. Off until measured; off, the output is byte-identical to before.'
where not exists (select 1 from training.ai_config where key = 'planner_street_lines');

-- 2. mapped street centre lines and rail lines round a parcel
create or replace function public.fn_planner_street_lines(p_ogc_fid integer, p_radius_ft numeric default 500, p_osm_roads jsonb default '[]'::jsonb)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $fn$
declare
  v_cfg jsonb;
  v_out jsonb;
begin
  -- Mapped street centre lines and rail lines round a parcel, for fn_planner_neighbors (owner 2026-12-11: the 3D paves
  -- "a street that's not part of the parcel w/ a huge hill in the middle"; the app may pave outside the parcel only
  -- inside a mapped right-of-way, and OSM public.roads alone maps almost none of the harness sites).
  -- Off (training.ai_config planner_street_lines.on is not true and no session setting planner.street_lines = on): null,
  -- and fn_planner_neighbors returns exactly what it returned before. Security definer because the browser calls
  -- fn_planner_neighbors as anon (security invoker), and anon cannot read transport_line_2274 or training.ai_config.
  select value into v_cfg from training.ai_config where key = 'planner_street_lines';
  if coalesce(nullif(current_setting('planner.street_lines', true), ''),
              case when coalesce(v_cfg->'on' = 'true'::jsonb, false) then 'on' else 'off' end) <> 'on' then
    return null;
  end if;
  v_cfg := coalesce(v_cfg, '{}'::jsonb);
  if p_ogc_fid is null or p_ogc_fid <= 0 then return null; end if;

  with k as (
    select least(2000, greatest(100, coalesce((v_cfg->>'radius_ft')::numeric, greatest(coalesce(p_radius_ft, 500) + 200, 700)))) as rad,
           coalesce((v_cfg->>'dedup_ft')::numeric, 30) as dedup_ft,
           coalesce((v_cfg->>'min_piece_ft')::numeric, 10) as min_piece_ft,
           least(200, coalesce((v_cfg->>'max_lines')::int, 120)) as max_lines,
           array(select jsonb_array_elements_text(coalesce(v_cfg->'street_mtfcc', '["S1100","S1200","S1400","S1630","S1640","S1730"]'::jsonb))) as street_mtfcc,
           coalesce(v_cfg->'merge_into_roads' = 'true'::jsonb, false) as merge_into_roads,
           pa.geom_2274 as g
    from public.parcels pa
    where pa.ogc_fid = p_ogc_fid and pa.geom_2274 is not null),
  osm as materialized (
    select st_collect(st_transform(st_setsrid(st_geomfromgeojson(r.e->>'geom'), 4326), 2274)) as lines
    from k, jsonb_array_elements(case when jsonb_typeof(p_osm_roads) = 'array' then p_osm_roads else '[]'::jsonb end) with ordinality r(e, n)
    where r.n <= 60 and jsonb_typeof(r.e->'geom') = 'object'),
  cand as materialized (
    select l.id, l.kind, l.mtfcc, l.name, l.source, round(st_distance(l.geom_2274, k.g)) as d,
           (st_dump(st_linemerge(st_collectionextract(st_clipbybox2d(l.geom_2274, st_expand(st_envelope(k.g), k.rad)::box2d), 2)))).geom as pg
    from k join public.transport_line_2274 l
      on l.geom_2274 && st_expand(st_envelope(k.g), k.rad) and st_dwithin(l.geom_2274, k.g, k.rad)
    where l.kind = 'rail' or l.mtfcc = any (k.street_mtfcc)),
  pc as materialized (
    select c.*, st_length(c.pg) as len,
           array(select st_lineinterpolatepoint(c.pg, f / 4.0) from generate_series(0, 4) f) as probe,
           row_number() over (order by case c.mtfcc when 'S1400' then 1 when 'S1200' then 2 when 'S1100' then 3 when 'S1640' then 4 when 'S1630' then 5 when 'S1730' then 6 else 7 end,
                                       (c.name is null), (c.name ~* '^(US Hwy|State Hwy|State Rte|I- ?[0-9])'), c.id, st_length(c.pg) desc) as rk
    from cand c where st_length(c.pg) >= (select min_piece_ft from k)),
  st as materialized (
    select pc.*,
           coalesce(st_dwithin(pc.pg, osm.lines, k.dedup_ft)
                    and (select bool_and(st_dwithin(q, osm.lines, k.dedup_ft)) from unnest(pc.probe) q), false) as in_osm,
           exists (select 1 from pc o where o.kind <> 'rail' and o.rk < pc.rk and st_dwithin(o.pg, pc.pg, k.dedup_ft)
                     and (select bool_and(st_dwithin(q, o.pg, k.dedup_ft)) from unnest(pc.probe) q)) as dup
    from pc cross join k left join osm on osm.lines is not null
    where pc.kind <> 'rail'),
  kept as (select * from st where not in_osm and not dup order by d, rk limit (select max_lines from k)),
  rl as (select * from pc where kind = 'rail' order by d, rk limit (select max_lines from k))
  select jsonb_build_object(
    'mapped_streets', coalesce((select jsonb_agg(jsonb_build_object(
        'geom', st_asgeojson(st_transform(st_simplifypreservetopology(kept.pg, 3), 4326), 6)::jsonb,
        'name', kept.name,
        'highway', case kept.mtfcc when 'S1100' then 'motorway' when 'S1200' then 'primary' when 'S1400' then 'residential'
                                   when 'S1630' then 'motorway_link' when 'S1640' then 'tertiary' when 'S1730' then 'service' else 'road' end,
        'class', case kept.mtfcc when 'S1100' then 'primary' when 'S1200' then 'secondary' when 'S1400' then 'local'
                                 when 'S1630' then 'ramp' when 'S1640' then 'service_drive' when 'S1730' then 'alley' else 'other' end,
        'mtfcc', kept.mtfcc, 'source', 'tiger', 'distance_ft', kept.d) order by kept.d, kept.rk) from kept), '[]'::jsonb),
    'rails', coalesce((select jsonb_agg(jsonb_build_object(
        'geom', st_asgeojson(st_transform(st_simplifypreservetopology(rl.pg, 3), 4326), 6)::jsonb,
        'name', rl.name, 'mtfcc', rl.mtfcc, 'source', 'tiger', 'distance_ft', rl.d) order by rl.d, rl.rk) from rl), '[]'::jsonb),
    'street_lines_counts', jsonb_build_object(
        'osm_roads', coalesce(jsonb_array_length(case when jsonb_typeof(p_osm_roads) = 'array' then p_osm_roads end), 0),
        'tiger_pieces', (select count(*) from st),
        'tiger_kept', (select count(*) from kept),
        'tiger_dropped_on_osm', (select count(*) from st where in_osm),
        'tiger_dropped_duplicate', (select count(*) from st where dup and not in_osm),
        'rails', (select count(*) from rl)),
    'street_lines_basis', 'Census TIGER street centre lines (MTFCC ' || array_to_string(k.street_mtfcc, ', ') || ') within ' || k.rad
        || ' ft of the parcel, clipped to that box, as LineStrings; a piece is left out when its two ends and its quarter, half and three-quarter points all lie within '
        || k.dedup_ft || ' ft of the OSM lines in roads, or of one higher-ranked TIGER piece. rails: TIGER R-class lines, never paved (2026-12-11)',
    'merge_into_roads', k.merge_into_roads)
  into v_out
  from k;
  return v_out;
end
$fn$;

-- the browser reaches this through fn_planner_neighbors, which runs as the caller (anon): anon must be able to execute it
revoke all on function public.fn_planner_street_lines(integer, numeric, jsonb) from public;
grant execute on function public.fn_planner_street_lines(integer, numeric, jsonb) to anon, authenticated, service_role;
comment on function public.fn_planner_street_lines(integer, numeric, jsonb) is
  'Census TIGER street centre lines and rail lines round a parcel for fn_planner_neighbors (mapped_streets, rails). Null unless training.ai_config planner_street_lines.on is true or the session sets planner.street_lines = on. 2026-12-11.';

-- 3. fn_planner_neighbors: three anchors, each must be present exactly once
do $do$
declare
  src text := pg_get_functiondef('public.fn_planner_neighbors(integer,numeric)'::regprocedure);
  a text[] := array[
    -- A1 the last declaration
    $a$  v_building_limit int;
BEGIN
$a$,
    -- A2 the start of the RETURN
    $a$  RETURN jsonb_build_object(
    'parcel_ogc_fid', p_ogc_fid,
$a$,
    -- A3 the end of the returned object
    $a$    'roads', v_roads
  );
END
$a$];
  b text[] := array[
    $b$  v_building_limit int;
  v_extra jsonb;
BEGIN
$b$,
    $b$  -- Mapped street centre lines and rail lines (fn_planner_street_lines; training.ai_config planner_street_lines, default
  -- off). Off it returns null and this function returns exactly what it returned before (2026-12-11). A fault in it never
  -- takes away the parcels, buildings or roads: it is caught and reported under street_lines_error.
  BEGIN
    v_extra := public.fn_planner_street_lines(p_ogc_fid, p_radius_ft, v_roads);
  EXCEPTION WHEN others THEN
    v_extra := jsonb_build_object('street_lines_error', SQLSTATE || ': ' || SQLERRM);
  END;
  IF coalesce((v_extra->>'merge_into_roads')::boolean, false) THEN
    v_roads := v_roads || coalesce(v_extra->'mapped_streets', '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'parcel_ogc_fid', p_ogc_fid,
$b$,
    $b$    'roads', v_roads
  ) || coalesce(v_extra - 'merge_into_roads', '{}'::jsonb);
END
$b$];
  i int; n int;
  -- the rail case (1011 21st Ave N), a street subdivision with no OSM road (4701 Bowfield), and a small site (5525 Mt View)
  fids int[] := array[487850, 682644, 660125];
  r0 jsonb[] := '{}'; r1 jsonb; r2 jsonb;
begin
  if md5(src) <> 'ce15d406a5b51bf12488a758d9ec6416' then
    raise exception 'fn_planner_neighbors changed since it was read: md5 % (reviewed against ce15d406a5b51bf12488a758d9ec6416); read the new source before changing the md5', md5(src);
  end if;
  if position('fn_planner_street_lines' in src) > 0 then raise exception 'fn_planner_neighbors already calls fn_planner_street_lines: not patched twice'; end if;
  for i in 1 .. array_length(a, 1) loop
    n := (length(src) - length(replace(src, a[i], ''))) / length(a[i]);
    if n <> 1 then raise exception 'fn_planner_neighbors anchor % found % times, expected 1: %', i, n, left(a[i], 60); end if;
  end loop;
  for i in 1 .. array_length(a, 1) loop src := replace(src, a[i], b[i]); end loop;

  -- before the patch (the parameter row above is off)
  for i in 1 .. array_length(fids, 1) loop r0 := array_append(r0, public.fn_planner_neighbors(fids[i], 500)); end loop;
  execute src;
  if position('fn_planner_street_lines' in pg_get_functiondef('public.fn_planner_neighbors(integer,numeric)'::regprocedure)) = 0 then
    raise exception 'fn_planner_neighbors patch did not take';
  end if;

  -- (a) parameter off: the patched function must return exactly what it returned before, as text too
  for i in 1 .. array_length(fids, 1) loop
    r1 := public.fn_planner_neighbors(fids[i], 500);
    if r1::text is distinct from r0[i]::text then
      raise exception 'patched fn_planner_neighbors with the parameter off differs from before on %: % characters before, % after', fids[i], length(r0[i]::text), length(r1::text);
    end if;
  end loop;

  -- (b) on for this transaction only: it must answer with the new keys, no error, roads unchanged, and the rest unchanged
  perform set_config('planner.street_lines', 'on', true);
  for i in 1 .. array_length(fids, 1) loop
    r2 := public.fn_planner_neighbors(fids[i], 500);
    if r2 ? 'street_lines_error' then raise exception 'fn_planner_street_lines failed on %: %', fids[i], r2->>'street_lines_error'; end if;
    if jsonb_typeof(r2->'mapped_streets') is distinct from 'array' or jsonb_typeof(r2->'rails') is distinct from 'array' then
      raise exception 'switch on: no mapped_streets or rails on %', fids[i];
    end if;
    if (r2 - 'mapped_streets' - 'rails' - 'street_lines_counts' - 'street_lines_basis') is distinct from r0[i] then
      raise exception 'switch on: the existing keys changed on % (roads must be unchanged while merge_into_roads is false)', fids[i];
    end if;
  end loop;
  -- measured before applying (tests.sql B2): 1011 21st Ave N has the Nashville & Eastern RR 49 ft off its line; Bowfield
  -- has 16 TIGER streets and no OSM road; Mt View has Mount View Rd 33 ft off
  n := jsonb_array_length(public.fn_planner_neighbors(487850, 500)->'rails');
  if n < 1 then raise exception 'switch on: no rail line at 487850 (expected the Nashville & Eastern RR at 49 ft)'; end if;
  i := jsonb_array_length(public.fn_planner_neighbors(682644, 500)->'mapped_streets');
  if i < 10 then raise exception 'switch on: % mapped streets at 682644 (expected 16)', i; end if;
  perform set_config('planner.street_lines', '', true);
  raise notice 'fn_planner_neighbors patched. Off: identical on 3 parcels. On for one transaction: 487850 % rail lines, 682644 % mapped streets', n, i;
end $do$;

-- After applying (the main session, in separate calls): tests.sql A1 (md5 61c97eadaadbc40ce41da6a7a114ee3b expected),
--   B1 (off: md5 of every output equal to the BEFORE column), B3 (on for one transaction), C (as anon through PostgREST,
--   including a parcel never called before), then
--   select training.fn_engine_record_release('planner_street_lines_off_2026-12-11');   -- records the engine list only;
--   select * from training.fn_engine_drift();                                           -- must be empty
--   and add a row to RELEASES.md with both md5s (drift does not cover these two functions).
