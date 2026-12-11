-- ENG-B tests: mapped street lines for the planner (fn_planner_neighbors + fn_planner_street_lines).
-- Project okxrvetbzpoazrybhcqj. Sections A and B are SELECTs on the owner channel; run one statement per call (a
-- multi-statement call returns only the last result). Where a set_config line is part of a query (B3, B4) it is inside
-- the same statement: the switch is transaction-local and is gone in the next call.
-- Section C goes through PostgREST as the browser's role (anon). It needs the project URL and the app's publishable key
-- from the Supabase tools: paste them into the query for the call only; never save, print or commit the filled query.
-- All values beside "got" were measured on 2026-12-11 before any change. Nothing was applied.
--
-- The ten harness parcels: 487850 1011 21st Ave N, 553602 1023 21st Ave N, 550510 2400 W Heiman St, 682644 4701 Bowfield
-- Dr, 660125 5525 Mt View Rd, 672526 0 Hickory Bend Dr, 680001 0 Union Hill Rd, 659512 451 Ponder Pl, 659461 468 Ponder
-- Pl, 667574 2622 W Heiman St. Live rules: one call at a time; these are light (under 0.2 s each).

-- ---------------------------------------------------------------------------------------------------------------------
-- A. state (free reads)
-- ---------------------------------------------------------------------------------------------------------------------

-- A1. source fingerprint, anchors, security, grants, drift.
--     BEFORE got: md5 ce15d406a5b51bf12488a758d9ec6416, len 3372, a1 1, a2 1, a3 1, already 0, secdef false, volatile s,
--       anon true, authenticated true, helper 0, cfg_rows 0, drift 0.
--     AFTER applying expect: md5 61c97eadaadbc40ce41da6a7a114ee3b, len 4154 (computed locally from the live source and
--       the three replacements), a1..a3 0 (replaced), already 1, helper 1, helper_secdef true, anon_helper true,
--       cfg_rows 1, cfg_on false, drift 0.
with s as (select pg_get_functiondef('public.fn_planner_neighbors(integer,numeric)'::regprocedure) src)
select md5(src), length(src) len,
  (length(src) - length(replace(src, $a$  v_building_limit int;
BEGIN
$a$, ''))) / length($a$  v_building_limit int;
BEGIN
$a$) a1,
  (length(src) - length(replace(src, $a$  RETURN jsonb_build_object(
    'parcel_ogc_fid', p_ogc_fid,
$a$, ''))) / length($a$  RETURN jsonb_build_object(
    'parcel_ogc_fid', p_ogc_fid,
$a$) a2,
  (length(src) - length(replace(src, $a$    'roads', v_roads
  );
END
$a$, ''))) / length($a$    'roads', v_roads
  );
END
$a$) a3,
  (position('fn_planner_street_lines' in src) > 0)::int already,
  (select prosecdef from pg_proc where oid = 'public.fn_planner_neighbors(integer,numeric)'::regprocedure) secdef,
  (select provolatile from pg_proc where oid = 'public.fn_planner_neighbors(integer,numeric)'::regprocedure) volatile,
  has_function_privilege('anon', 'public.fn_planner_neighbors(integer,numeric)', 'execute') anon,
  has_function_privilege('authenticated', 'public.fn_planner_neighbors(integer,numeric)', 'execute') authenticated,
  (select count(*) from pg_proc where proname = 'fn_planner_street_lines') helper,
  (select bool_and(prosecdef) from pg_proc where proname = 'fn_planner_street_lines') helper_secdef,
  (select bool_and(has_function_privilege('anon', oid, 'execute')) from pg_proc where proname = 'fn_planner_street_lines') anon_helper,
  (select count(*) from training.ai_config where key = 'planner_street_lines') cfg_rows,
  (select value->'on' from training.ai_config where key = 'planner_street_lines') cfg_on,
  (select count(*) from training.fn_engine_drift()) drift
from s;

-- A2. why the browser cannot read the new data itself: fn_planner_neighbors runs as the caller.
--     got: transport_line_2274 anon_select false, rls true, policies 0; training.ai_config anon_select false, rls true,
--     policies 0; public.roads anon_select true, rls false; public.parcels anon_select true (policy optimizer_parcels_read).
select t, has_table_privilege('anon', t, 'select') anon_select, c.relrowsecurity rls,
       (select count(*) from pg_policies p where p.schemaname || '.' || p.tablename = t) policies
from unnest(array['public.transport_line_2274', 'training.ai_config', 'public.roads', 'public.parcels']) t
join pg_class c on c.oid = t::regclass;

-- A3. the data. got: public.roads 68 OSM lines (EPSG:3857 LineStrings, highway residential / secondary / tertiary, loaded
--     2025-10-10) inside one box of about 1.7 by 1.0 miles round Meharry Blvd and 21st Ave N; that is all the OSM the
--     planner has. transport_line_2274 23,436 rows (EPSG:2274 MultiLineStrings, Census TIGERweb, fetched 2026-10-13 to
--     11-03): S1400 18,836 (+1 OSM-sourced "road missing from TIGER"), S1730 1,547, S1630 778, S1740 521, R1011 885,
--     S1200 357, S1640 242, S1780 172, S1750 65, S1100 55, S1500 9, S1710 4.
select st_srid(geom) srid, count(*), string_agg(distinct highway, ', ') highway, min(created_at)::date, st_astext(st_extent(geom)) extent_3857 from public.roads group by 1;
select kind, mtfcc, source, count(*) n, round(sum(st_length(geom_2274))::numeric / 5280, 1) miles from public.transport_line_2274 group by 1, 2, 3 order by 1, 2;

-- A4. indexes that keep the new search fast. got: transport_line_2274_gix gist (geom_2274), transport_line_2274_pkey,
--     transport_line_2274_geom_hash_key; parcels idx_parcels_geom_2274 gist (geom_2274) and idx_parcels_ogc_fid.
--     public.roads has idx_roads_geom gist (geom) in 3857, which the OSM query does not use (it transforms every row;
--     harmless at 68 rows; not changed).
select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' and tablename in ('transport_line_2274', 'roads')
union all select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' and indexname in ('idx_parcels_geom_2274', 'idx_parcels_ogc_fid');

-- A5. the plan of the new candidate search on one parcel (4701 Bowfield). got: Index Scan using transport_line_2274_gix,
--     16 rows kept, 19 removed by the distance filter, 106 shared buffers, 12.5 ms execution, 34.8 ms planning.
explain (analyze, buffers, costs off)
select l.id, round(st_distance(l.geom_2274, p.geom_2274)),
 (st_dump(st_linemerge(st_collectionextract(st_clipbybox2d(l.geom_2274, st_expand(st_envelope(p.geom_2274), 700)::box2d), 2)))).geom
from public.parcels p join public.transport_line_2274 l on l.geom_2274 && st_expand(st_envelope(p.geom_2274), 700) and st_dwithin(l.geom_2274, p.geom_2274, 700)
where p.ogc_fid = 682644;

-- ---------------------------------------------------------------------------------------------------------------------
-- B. before and after on the owner channel
-- ---------------------------------------------------------------------------------------------------------------------

-- B1. today's output on the ten parcels: counts, size, md5 of the whole text, time per call (first pass of the session /
--     second pass, owner channel).
--     BEFORE got:
--       fid      roads parcels bldgs   bytes  md5                               ms
--       487850     34     60    104   47,503  60c9f4abf315d4b4c9de035502a29570   78 / 12
--       553602     37     60    112   49,632  b1a7abc43f57c0255b8b377ba820ac3d   18 / 14
--       550510      3     90    150   60,129  51c8d834885e84f1b00de3473398fc23   23 / 18
--       682644      0     73    150   53,192  ddfe636a17efc43cfb28cdbd9a3b90f8   26 / 21
--       660125      0      7     66   24,027  3bc56d1c4d5ab985be456e7e60676a75   10 / 7
--       672526      0     60    150   59,322  1b75244ff2f0b79450d77bbe2c943f2f   22 / 18
--       680001      0     50     84   33,563  681a1021216f8e7881e72f902286d8a8   10 / 9
--       659512      0     12     34   18,365  1c551309be08febaeeaeafc8fc138d27    6 / 6
--       659461      0     15     32   16,786  fc34344d902f8d7ff50702a37815c37b    6 / 6
--       667574      2     60     63   36,632  2db7ae5d0d6593c462486e93042ade4e   10 / 10
--     The OSM roads at 550510 (3) and 667574 (2) are all 1,083 ft or more away: in effect no OSM street at 8 of the 10.
--     AFTER applying, parameter off: every md5 and byte count identical; no new key. Times within noise (the added work
--     is one read of the parameter row and a call that returns null).
with f(fid, o) as (select * from unnest(array[487850,553602,550510,682644,660125,672526,680001,659512,659461,667574]) with ordinality),
r as (select fid, o, clock_timestamp() t0, public.fn_planner_neighbors(fid, 500) j, clock_timestamp() t1 from f order by o)
select fid, jsonb_array_length(j->'roads') roads, jsonb_array_length(j->'parcels') parcels, jsonb_array_length(j->'buildings') bldgs,
       length(j::text) bytes, md5(j::text) md5, round(extract(epoch from t1 - t0) * 1000) ms,
       (select string_agg(k, ',') from jsonb_object_keys(j) k where k not in ('parcel_ogc_fid', 'radius_ft', 'basis', 'parcels', 'buildings', 'roads')) new_keys
from r order by o;

-- B1b. what OSM gives where it gives anything: names and distance. got: 550510 Heiman Street 1,083 ft, Underwood Street
--      1,091, 22nd Avenue North 1,393; 667574 Heiman Street 1,151, Meharry Boulevard 1,264.
select f, e->>'name' name, e->>'highway' highway,
       round(st_distance(st_transform(st_setsrid(st_geomfromgeojson(e->>'geom'), 4326), 2274), p.geom_2274)) d_ft
from unnest(array[550510, 667574]) f, jsonb_array_elements(public.fn_planner_neighbors(f, 500)->'roads') e, public.parcels p
where p.ogc_fid = f order by 1, 4;

-- B2. BEFORE applying: the new function's query exactly as written in proposal.sql (v_cfg read as '{}', so every default
--     applies), run as a plain SELECT on the ten parcels twice. This is the only part of the new code that has run.
--     got (each row the same on both passes; ms first / second pass, execution only, plus about 35 ms planning once):
--       fid     kept by class                         on OSM  dup  rails                                   bytes   ms
--       487850  14: alley 11, local 3                   6     0   Nashville & Eastern RR 49 ft               4,206  102 / 54
--       553602  12: alley 7, local 4, primary 1         7     0   Nashville & Eastern RR 44 ft               3,829   71 / 65
--       550510  16: local 13, alley 3                   0     0   9: unnamed 20 ft, N&E RR 49 ft, 7 more     7,014   81 / 76
--       682644  16: local 16                            0     2   none                                      6,399   96 / 92
--       660125   2: local 2                             0     0   Csx Transportation 110 ft                  1,416   32 / 29
--       672526  14: local 14                            0     0   none                                      4,997   79 / 76
--       680001   9: local 8, secondary 1                0     2   none                                      3,218   42 / 39
--       659512   6: local 5, secondary 1                0     4   none                                      2,842   35 / 35
--       659461   7: local 6, secondary 1                0     4   none                                      2,791   33 / 33
--       667574  11: local 7, alley 4                    0     1   none                                      3,393   42 / 41
--     md5 of the function's object (before fn_planner_neighbors drops merge_into_roads): 487850 22737a6452b14c6b794e35b437b2a61c,
--       553602 f124a5dfd01cd120c1530ffb99abc9f0, 550510 a73825f25808cbbad282ec51eea0d444, 682644 75b78681440066f1ed1488572eee41b0,
--       660125 396971924dc3c00553a46479536f398f, 672526 aeed5ebcc21ad0752511cd2ee2ea2890, 680001 d8eb21487b9daa8c0a74bd676a102798,
--       659512 83829084b9084387ceabc3d74baf74a8, 659461 ac14fc84b8a45b3a215bdbbcb0c27024, 667574 16ca859eadcb164d32e9b66cdcefd35a.
--     Mapped streets nearest each parcel: Bowfield Dr, Bowfield Rd and Richards Rd 16 ft, Dowdy Dr 42, Bowfield Ct 57
--     (682644); Athens Way 16, Ponder Pl 21 (659512); Ponder Pl (659461); Mount View Rd 33 (660125); Lakeland Dr 45
--     (672526); Chase Point Pl 25 (680001); W Heiman St (667574). At 487850 the near streets (21st Ave N, Albion St,
--     Alameda St at 20 to 23 ft) are already in OSM and are dropped as duplicates; TIGER adds the alleys from 121 ft.
--     550510's nearest street is Burch St at 138 ft (its address street, W Heiman St, is 820 ft away).
with a as (select fid as p_ogc_fid, 500::numeric as p_radius_ft, (public.fn_planner_neighbors(fid, 500))->'roads' as p_osm_roads, o
           from unnest(array[487850,553602,550510,682644,660125,672526,680001,659512,659461,667574,487850,553602,550510,682644,660125,672526,680001,659512,659461,667574]) with ordinality u(fid, o)),
r as (select a.p_ogc_fid, a.o, clock_timestamp() t0, (
  with k as (
    select least(2000, greatest(100, coalesce(('{}'::jsonb->>'radius_ft')::numeric, greatest(coalesce(p_radius_ft, 500) + 200, 700)))) as rad,
           coalesce(('{}'::jsonb->>'dedup_ft')::numeric, 30) as dedup_ft,
           coalesce(('{}'::jsonb->>'min_piece_ft')::numeric, 10) as min_piece_ft,
           least(200, coalesce(('{}'::jsonb->>'max_lines')::int, 120)) as max_lines,
           array(select jsonb_array_elements_text(coalesce('{}'::jsonb->'street_mtfcc', '["S1100","S1200","S1400","S1630","S1640","S1730"]'::jsonb))) as street_mtfcc,
           coalesce('{}'::jsonb->'merge_into_roads' = 'true'::jsonb, false) as merge_into_roads,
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
  from k
) j, clock_timestamp() t1 from a order by a.o)
select p_ogc_fid fid, round(extract(epoch from t1 - t0) * 1000) ms, length(j::text) bytes, j->'street_lines_counts' counts,
  (select jsonb_object_agg(m, n) from (select e->>'class' m, count(*) n from jsonb_array_elements(j->'mapped_streets') e group by 1) z) by_class,
  (select string_agg(coalesce(e->>'name', 'unnamed') || ' ' || (e->>'distance_ft') || ' ft', '; ' order by (e->>'distance_ft')::numeric) from jsonb_array_elements(j->'rails') e) rails,
  md5(j::text) md5
from r order by o;

-- B3. AFTER applying only: on for this statement's transaction, parameter still off in training.ai_config.
--     EXPECT per parcel: mapped_streets, rails and street_lines_counts equal to B2 (tiger_kept, rails, by class);
--       same_rest true (every key of B1 unchanged, roads included, md5 of the rest equal to the B1 md5);
--       no street_lines_error; ms at most about 150 more than B1.
with s as materialized (select set_config('planner.street_lines', 'on', true) x),
f(fid, o) as (select * from unnest(array[487850,553602,550510,682644,660125,672526,680001,659512,659461,667574]) with ordinality),
r as (select fid, o, clock_timestamp() t0, public.fn_planner_neighbors(fid, 500) j, clock_timestamp() t1 from s, f order by o)
select fid, round(extract(epoch from t1 - t0) * 1000) ms, length(j::text) bytes,
       jsonb_array_length(j->'roads') osm_roads, jsonb_array_length(j->'mapped_streets') tiger_streets, jsonb_array_length(j->'rails') rails,
       j->'street_lines_counts' counts, j->>'street_lines_error' err,
       md5((j - 'mapped_streets' - 'rails' - 'street_lines_counts' - 'street_lines_basis')::text) md5_rest,
       (select jsonb_object_agg(src, n) from (select coalesce(e->>'source', 'osm') src, count(*) n
          from jsonb_array_elements(j->'roads') e group by 1) z) roads_by_source
from r order by o;

-- B4. AFTER applying only: the error paths are unchanged, on or off.
--     EXPECT: 0 -> {"error": "valid p_ogc_fid is required"}; radius 50 -> {"error": "p_radius_ft must be between 100 and
--     2000"}; a parcel with no geometry -> {"error": "parcel has no geometry"} (pick one with
--     select ogc_fid from public.parcels where geom_2274 is null limit 1); same with the switch on.
with s as materialized (select set_config('planner.street_lines', 'on', true) x)
select public.fn_planner_neighbors(0, 500) zero, public.fn_planner_neighbors(487850, 50) radius,
       public.fn_planner_neighbors((select ogc_fid from public.parcels where geom_2274 is null limit 1), 500) no_geom from s;

-- B5. AFTER applying only: merge_into_roads for one transaction is not possible by session setting (it is read from the
--     parameter row). To see it, the owner sets it in the row on a quiet moment and reads 682644: roads 0 -> 16, every
--     added element with source "tiger"; then sets it back. Not needed for the app work, which reads mapped_streets.

-- ---------------------------------------------------------------------------------------------------------------------
-- C. through PostgREST as anon (the browser's path). Needs '<project url>' and '<anon key>' pasted in for the call only.
--    Run C1 BEFORE applying and again AFTER applying (parameter off): the md5 of every body must be identical.
-- ---------------------------------------------------------------------------------------------------------------------

-- C1. off, the ten parcels. EXPECT status 200 each; md5 equal before and after (and, if PostgREST passes the jsonb
--     text through unchanged, equal to B1's md5); ms per call recorded (budget below).
-- select extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '100000');
-- with f(fid, o) as (select * from unnest(array[487850,553602,550510,682644,660125,672526,680001,659512,659461,667574]) with ordinality)
-- select fid, (h).status, md5((h).content) md5, length((h).content) bytes, ms from (
--   select fid, o, clock_timestamp() t0,
--     extensions.http(('POST', '<project url>/rest/v1/rpc/fn_planner_neighbors',
--       array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--       'application/json', json_build_object('p_ogc_fid', fid, 'p_radius_ft', 500)::text)::extensions.http_request) h,
--     clock_timestamp() t1
--   from f order by o) z, lateral (select round(extract(epoch from z.t1 - z.t0) * 1000) ms) m
-- order by o;

-- C2. the cold path: parcels this function has not been called for in this session, as the first calls on a fresh
--     connection (the plpgsql plans of both functions are not cached yet). Off: 200 and the same keys as before. On:
--     200, mapped_streets and rails present, no street_lines_error. Suggested: 558613 (2700 Charlotte Ave), 469303,
--     659493, and one parcel far from any rail, e.g. 408219. Same call as C1 with these fids.

-- C3. AFTER the parameter is turned on (the app reads nothing new until it is changed, so this is safe to do before the
--     app work lands): C1 again. EXPECT per parcel the B3 numbers: roads by source all "osm" (merge_into_roads false),
--     mapped_streets = B2 tiger_kept, rails = B2 rails, status 200; ms within the budget.
-- select fid, (h).status, jsonb_array_length((h).content::jsonb->'roads') osm_roads,
--        jsonb_array_length((h).content::jsonb->'mapped_streets') tiger_streets, jsonb_array_length((h).content::jsonb->'rails') rails,
--        (h).content::jsonb->>'street_lines_error' err, ms
-- from <the C1 query's z and m> order by o;

-- C4. what anon may reach. EXPECT: the new function callable (it must be: fn_planner_neighbors runs as anon) and null
--     while off; the TIGER table and the parameter table still not readable through the API.
--   POST <project url>/rest/v1/rpc/fn_planner_street_lines {"p_ogc_fid": 487850}        -> 200, body null (off)
--   GET  <project url>/rest/v1/transport_line_2274?select=id&limit=1                   -> 401 or 403 (no grant), as before
--   training is not an exposed API schema; training.ai_config is not reachable at all.

-- ---------------------------------------------------------------------------------------------------------------------
-- D. budget (owner channel numbers above; C gives the API numbers)
--    Today: 6 to 26 ms warm, 78 ms first call; 16.8 to 60.1 KB.
--    Off after applying: the same within noise (one keyed read of training.ai_config and a function call returning null).
--    On: the new query took 29 to 102 ms of execution on the ten parcels, plus about 35 ms of planning on each of the
--    first five calls of a connection (plpgsql custom plans). Budget: no more than 150 ms added and no more than 250 ms
--    per call in all, and no more than 10 KB added, on these ten parcels. A parcel over budget is a reason to lower
--    radius_ft or max_lines in the parameter, not to drop rails.
-- ---------------------------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------------------------
-- E. release record and export
-- ---------------------------------------------------------------------------------------------------------------------
-- E1. export both sources after applying (save to code/planner_neighbors_functions_<date>.sql in the Project):
--   select pg_get_functiondef('public.fn_planner_neighbors(integer,numeric)'::regprocedure);
--   select pg_get_functiondef('public.fn_planner_street_lines(integer,numeric,jsonb)'::regprocedure);
-- E2. drift. BEFORE got: no rows. fn_engine_drift() does not list either function (it covers the sf_v1 / th_v3 engine
--   list), so it stays empty whatever happens here; A1's md5 is the check for this change.
select * from training.fn_engine_drift();
