-- ENG-C tests: a court and its floors set so the drive meets the street (fn_mf_apply_entry_grading ->
-- fn_mf_court_drive_tie, fn_mf_entry_grading_core patched; parameter training.ai_config mf_court_drive_tie).
-- Project okxrvetbzpoazrybhcqj. Sections A and B are read-only SELECTs on the owner channel; run ONE statement per call (a
-- multi-statement call returns only the last result). Where a set_config line is part of a query (B2) it is inside the same
-- statement: the switch is transaction-local and is gone in the next call.
-- Section C goes through PostgREST as the browser's role (anon). It needs the project URL and the app's publishable key
-- from the Supabase tools: paste them into the query for the call only; never save, print or commit the filled query.
-- All values beside "got" were measured on 2026-12-11 before any change. Nothing was applied on live.
-- Revised 2026-12-11 after the first review (time). Values marked "local" were measured on a local PostgreSQL 16 + PostGIS
-- 3.4 copy with the live sources byte for byte and the three stored plans (660125, 659461, 667574) with their parcels,
-- terrain and TIGER streets, jit off as on live; proposal.sql applied there as one migration and its DO block passed.
--
-- The five parcels: 660125 5525 Mt View Rd (the case), 659461 468 Ponder Pl (court tie met by the app in #544: must not get
-- worse), 659512 451 Ponder Pl, 667574 2622 W Heiman St, 553602 1023 21st Ave N (no stored plan: cold path only).
-- Stored plans used (read-only rows of earlier engine work; the 660125 one carries the same floors the live 3D showed on
-- 12-10, 620.5 and 641.6 ft):
--   660125  training.mf_entry_plan_scratch  fid 660125, tag 'regrade_1209'                     (2026-12-09 22:30)
--   659461  training.mf_parking_fresh_out   fid 659461, which 'app', latest                      (2026-12-09 23:38)
--   659512  training.mf_parking_fresh       fid 659512, tag 'cmp3_1211'                          (2026-12-11 17:15)
--   667574  training.mf_entry_plan_scratch  fid 667574, tag 'regrade_1209'                     (2026-12-09 22:31)
-- Live rules: one call at a time. One core call is about 0.2 s on live; the B calls are 1 to 3 s owner side; a full plan
-- through PostgREST takes 10 to 60 s. Never run them in parallel with another agent's plan runs.

-- ---------------------------------------------------------------------------------------------------------------------
-- A. state (free reads)
-- ---------------------------------------------------------------------------------------------------------------------

-- A1. fingerprints, anchors, grants, parameter, drift.
--   BEFORE got: core def md5 fa4b8ef389efcb74e8b1a77de1dc2171 len 23529 (prosrc 455c1e00f5713dc0072993516f1ae8ca, 23286);
--     apply def md5 66ae20592fa6351c6a16ffee7c3f3e09 len 1021 (prosrc 67ab1b150ae7373322dc69eeba3f0458, 810);
--     fn_mf_entry_grading def md5 43f5aca2bcf2ffdcf64e4509068544d2 (prosrc b5ffa0b29c94b8b8fdbceb3211c8fad8);
--     fn_mf_terrace_z def md5 dc0f6784e73ce467ac3479e980bdf51a; anchors c1 1, c2 1, c3 2, c4 1, p1 1; already 0;
--     new_fns 0; cfg_rows 0; all four SECURITY DEFINER but terrace_z; anon and authenticated may execute all four; drift 0.
--   AFTER applying expect: core ff89248ccec4adb36002f4c14a9dc764 len 25349; apply c39a29930d00efe16222c532dd9efbfd
--     len 1023; fn_mf_entry_grading unchanged; c1 0, c2 1, c3 0, c4 1 (the C2 and C4 inserts keep their anchor line, so
--     those two still count 1), p1 0; already 1; new_fns 5, local (PostgreSQL 16) def md5s: fn_mf_court_drive_tie
--     fb83e6787a34c31b2bc8e1c956f1cd20 (27,025), fn_mf_drive_ramp_grade e8392f4d65a4a2067abb4377fe55c1fa (2,862),
--     fn_mf_grading_cost_prep f8e5920b86285001b134aad99ab86b78 (9,184), fn_mf_grading_cost_eval
--     9a279524020ec2fefbd0d8ab7a18eec4 (4,621), fn_mf_court_drive_keeps a56a784d089bafb19ed55bc095c3644a (2,740); live is
--     PostgreSQL 15.8, so record the md5s it reads here and in RELEASES.md; anon and authenticated false for all five;
--     cfg_rows 1, cfg_on false; drift 0.
with f as (select p.oid, p.proname, pg_get_functiondef(p.oid) src, md5(p.prosrc) src_md5, length(p.prosrc) src_len
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('fn_mf_entry_grading_core', 'fn_mf_apply_entry_grading', 'fn_mf_entry_grading',
             'fn_mf_terrace_z', 'fn_mf_court_drive_tie', 'fn_mf_drive_ramp_grade', 'fn_mf_grading_cost_prep', 'fn_mf_grading_cost_eval',
             'fn_mf_court_drive_keeps'))
select proname, md5(src) def_md5, length(src) def_len, src_md5, src_len,
  (length(src) - length(replace(src, $c1$tr raster; terr jsonb; zps float8[];
begin
$c1$, ''))) / length($c1$tr raster; terr jsonb; zps float8[];
begin
$c1$) c1,
  (length(src) - length(replace(src, $c2$  select array_agg(public.fn_mf_terrace_z(u.x, u.y, mz + a * (u.x - mx) + b * (u.y - my), terr) order by u.o) into zps from unnest(xs, ys) with ordinality u(x, y, o);
$c2$, ''))) / length($c2$  select array_agg(public.fn_mf_terrace_z(u.x, u.y, mz + a * (u.x - mx) + b * (u.y - my), terr) order by u.o) into zps from unnest(xs, ys) with ordinality u(x, y, o);
$c2$) c2,
  (length(src) - length(replace(src, $c3$near := st_closestpoint(pav, bg);$c3$, ''))) / length($c3$near := st_closestpoint(pav, bg);$c3$) c3,
  (length(src) - length(replace(src, $c4$      from unnest(cl, zts, zms) with ordinality u(cid, zt, zm, ord)) z;
  end if;
$c4$, ''))) / length($c4$      from unnest(cl, zts, zms) with ordinality u(cid, zt, zm, ord)) z;
  end if;
$c4$) c4,
  (length(src) - length(replace(src, $p1$  return public.fn_mf_entry_grading(p_ogc_fid, p_plan);
$p1$, ''))) / length($p1$  return public.fn_mf_entry_grading(p_ogc_fid, p_plan);
$p1$) p1,
  (position('court_floor_offsets' in src) > 0 or position('fn_mf_court_drive_tie' in src) > 0)::int already,
  (select prosecdef from pg_proc where oid = f.oid) secdef,
  has_function_privilege('anon', f.oid, 'execute') anon,
  has_function_privilege('authenticated', f.oid, 'execute') authenticated,
  (select count(*) from training.ai_config where key = 'mf_court_drive_tie') cfg_rows,
  (select value->'on' from training.ai_config where key = 'mf_court_drive_tie') cfg_on,
  (select count(*) from training.fn_engine_drift()) drift
from f order by proname;

-- A2. the terrain the engine has at each drive mouth, and the step between today's court and the street.
--   got (stored plans): parcel_topo raster 20 ft cells, box 110 ft past the parcel's box on every side (660125: raster
--   POLYGON 1779758..1780258 x 622578..623258, parcel 1779868..1780143 x 622688..623133).
--     660125 drive 1 (kind access) mouth 28.1 ft at (1779912.14, 622731.86); ground on the parcel line 603.31 ft; court plane
--            there 616.06 ft (step +12.75 ft); first other paving 102.6 ft (stall bay; next drive 120.5 ft); Mount View Rd
--            (S1400) 35.5 ft out, its centre line at 598.87 ft.
--     659461 drive 1 mouth 31.4 ft at (1730711.78, 677101.02); line 406.07; court 409.97 (+3.90); bay 59.7 ft; Ponder Pl 31.9 ft.
--     659512 drive 1 mouth 30.0 ft at (1731301.52, 677428.88); line 416.11; court 416.31 (+0.20); bay 27.5 ft; Ponder Pl 26.9 ft.
--     667574 drive 1 mouth 30.0 ft at (1727050.15, 669593.20); line 435.81; court 434.70 (-1.11); bay 196.7 ft; W Heiman St 23.8 ft.
with plans as (
  select 660125 fid, plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'
  union all select 667574, plan from training.mf_entry_plan_scratch where fid = 667574 and tag = 'regrade_1209'
  union all (select 659461, plan from training.mf_parking_fresh_out where fid = 659461 and which = 'app' order by made_at desc limit 1)
  union all (select 659512, plan from training.mf_parking_fresh where fid = 659512 and tag = 'cmp3_1211' limit 1)),
pp as (select p.fid, p.plan, st_setsrid(pa.geom_2274, 2274) pg, t.rast from plans p join public.parcels pa on pa.ogc_fid = p.fid
       left join public.parcel_topo t on t.ogc_fid = p.fid),
d as (select pp.fid, x.o, x.d->>'kind' kind, st_setsrid(public.fn_try_geojson_2274(x.d->'geom_2274'), 2274) g, pp.pg, pp.rast, pp.plan
      from pp, jsonb_array_elements(pp.plan->'drives') with ordinality x(d, o)),
m as (select d.*, st_intersection(st_boundary(d.g), st_buffer(st_boundary(d.pg), 2)) mouth from d where st_dwithin(d.g, st_boundary(d.pg), 2))
select m.fid, m.o, m.kind, round(st_length(m.mouth)::numeric, 1) mouth_len, st_astext(st_centroid(m.mouth)) mc,
  round(st_value(m.rast, 1, st_closestpoint(st_boundary(m.pg), st_centroid(m.mouth)), true, 'bilinear')::numeric, 2) z_line,
  round((((m.plan#>>'{entry_grading,court_plane,z0_ft}')::float8 + (m.plan#>>'{entry_grading,court_plane,dzdx}')::float8 * (st_x(st_centroid(m.mouth)) - (m.plan#>>'{entry_grading,court_plane,x0}')::float8)
    + (m.plan#>>'{entry_grading,court_plane,dzdy}')::float8 * (st_y(st_centroid(m.mouth)) - (m.plan#>>'{entry_grading,court_plane,y0}')::float8)))::numeric, 2) z_court,
  (select round(min(st_distance(st_centroid(m.mouth), o.g))::numeric, 1) from d o where o.fid = m.fid and o.o <> m.o) to_other_drive,
  (select round(min(st_distance(st_centroid(m.mouth), st_setsrid(public.fn_try_geojson_2274(b->'geom_2274'), 2274)))::numeric, 1) from jsonb_array_elements(m.plan#>'{parking,bays}') b) to_bay,
  (select jsonb_agg(jsonb_build_object('n', s.name, 'c', s.mtfcc, 'd', round(st_distance(st_setsrid(s.geom_2274, 2274), st_centroid(m.mouth))::numeric, 1)))
     from public.transport_line_2274 s where s.mtfcc like 'S1%' and st_dwithin(st_setsrid(s.geom_2274, 2274), st_centroid(m.mouth), 150)) streets,
  st_astext(st_envelope(m.rast::geometry)) raster_box, st_astext(st_envelope(m.pg)) parcel_box
from m order by 1, 2;

-- ---------------------------------------------------------------------------------------------------------------------
-- B. owner channel, the gate the browser's plan goes through (fn_mf_apply_entry_grading), on the stored plans
-- ---------------------------------------------------------------------------------------------------------------------

-- B1 [heavy, about 8 s]. OFF (today, and after applying with the row as inserted). Expect every md5 equal before and after.
--   BEFORE got:
--     (local, the same rows less unread keys and with trailing zeros of numbers dropped in transfer: 660125
--      fde1d66158dcbbf95629ee2849c78582, 659461 2ea17b5f8ba37c1e4c650215ca64010f, 667574 d01c0e537dd6d9e807d0ac0bd0c6ee0f,
--      the same after applying proposal.sql with the row off)
--     660125 out_md5 5bd3506f9f5ac5389fc9df2e5d653255 len 17330; homes 32; nonunit 0; floors [620.5, 641.6]; court points
--            [[1779900.71,622727.99,615.849],[1780107.63,622727.99,616.853],[1779900.71,622932.37,623.964]]; climb_fails 1
--     659461 826fc90ef6f01448a82dfaacf524c87d len 57001; 101 homes; nonunit 0; floors [409.7, 407.9]; court
--            [[1730584.34,677098.5,410.363],[1730977.02,677098.5,409.199],[1730584.34,677461.11,407.458]]
--     659512 12f371a10787291ef7df1de2e6f25aa2 len 73950; 156 homes; nonunit 2014; floors [418, 417.9, 419.1]; court
--            [[1731147.96,677110.81,417.19],[1731628.37,677110.81,422.223],[1731147.96,677431.55,414.686]]
--     667574 9393cb687e37b5f11b11fb664a5ed9d2 len 50592; 129 homes; nonunit 0; floors [432.6]; court
--            [[1726734.2,669591.12,434.094],[1727062.54,669591.12,434.751],[1726734.2,670133.52,427.682]]
with p as (
  select 1 ord, 660125 fid, (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209') plan
  union all select 2, 659461, (select plan from training.mf_parking_fresh_out where fid = 659461 and which = 'app' order by made_at desc limit 1)
  union all select 3, 659512, (select plan from training.mf_parking_fresh where fid = 659512 and tag = 'cmp3_1211' limit 1)
  union all select 4, 667574, (select plan from training.mf_entry_plan_scratch where fid = 667574 and tag = 'regrade_1209')),
c as materialized (select ord, fid, public.fn_mf_apply_entry_grading(fid, plan) r from p order by ord)
select fid, md5(r::text) out_md5, length(r::text) len, r#>'{metrics,units}' units, r#>'{metrics,nonunit_gsf}' nonunit,
  (select jsonb_agg(b->'pad_elevation_ft') from jsonb_array_elements(r->'buildings') b) pads,
  r#>'{entry_grading,court_plane_pts_2274}' court_pts, r#>'{entry_grading,climb_fails}' cf, r#>'{entry_grading,court_shift_ft}' shift,
  r#>'{entry_grading,court_drive_tie}' tie
from c order by ord;

-- B2 [about 2 to 3 s; AFTER applying only]. ON for this transaction (the guc), the same four plans.
--   expect:
--     660125 tie.status 'set'; court_moved_ft -8.5; grade_pct_before 20.1 (20.15%, which the engine rounds to 20.1; the drive ramped on today's court over the
--            102.6 ft to the first stall bay); grade_pct_after 11.9; floors Building 1 620.5 -> 612.0 ft (entry climb 0.4 ft
--            kept), Building 2 641.6 -> 641.6 ft (untied_floor_share 0; its stair climb 17.6 -> 26.1 ft, 31 -> 45 risers);
--            court points each 8.5 ft lower ([..615.849] -> 607.349 etc.); homes 32; nonunit 0; one parking terrace of kind
--            'drive_ramp' (x 1779912.14, y 622731.86, z_ft 603.31, r_ft 0, ramp_ft 102.6, street 'Mount View Rd');
--            cost_est_before $110,680 (cut 1,237 cu yd, fill 3,970 cu yd, wall face 1,071 sq ft) and cost_est_after
--            $115,658 (6,892 / 424 cu yd, 619 sq ft), measured read-only on live with the same estimate (B6) and locally;
--            tried [{-8.5 ft, share 0, kept}]; candidates 9; core_calls 1; ms about 1,000 to 1,500 on live (local 300 to
--            390); stopped_by null.
--     659461 tie.status 'met_by_drive', grade_pct_before 6.4; everything else identical to B1 (same floors, court points,
--            homes), only entry_grading.court_drive_tie added.
--     659512 tie.status 'met' (step 0.20 ft, under a curb face); otherwise identical to B1.
--     667574 tie.status 'met_by_drive', grade_pct_before 2.9; otherwise identical to B1.
with s as materialized (select set_config('mf.court_drive_tie', 'on', true) x, set_config('mf.court_drive_tie_cache', '', true) y),
p as (
  select 1 ord, 660125 fid, (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209') plan
  union all select 2, 659461, (select plan from training.mf_parking_fresh_out where fid = 659461 and which = 'app' order by made_at desc limit 1)
  union all select 3, 659512, (select plan from training.mf_parking_fresh where fid = 659512 and tag = 'cmp3_1211' limit 1)
  union all select 4, 667574, (select plan from training.mf_entry_plan_scratch where fid = 667574 and tag = 'regrade_1209')),
c as materialized (select ord, fid, public.fn_mf_apply_entry_grading(fid, plan) r from p, s order by ord)
select fid, r#>>'{entry_grading,court_drive_tie,status}' status, r#>'{entry_grading,court_drive_tie,grade_pct_before}' g_before,
  r#>'{entry_grading,court_drive_tie,grade_pct_after}' g_after, r#>'{entry_grading,court_drive_tie,court_moved_ft}' moved,
  r#>'{metrics,units}' units, r#>'{metrics,nonunit_gsf}' nonunit,
  (select jsonb_agg(b->'pad_elevation_ft') from jsonb_array_elements(r->'buildings') b) pads,
  (select jsonb_agg(b->'entry_climb_ft') from jsonb_array_elements(r->'buildings') b) climbs,
  r#>'{entry_grading,court_plane_pts_2274}' court_pts,
  (select jsonb_agg(t - 'ramp_ewkt' - 'ramp_geom_2274') from jsonb_array_elements(case when jsonb_typeof(r#>'{entry_grading,parking_terraces}') = 'array' then r#>'{entry_grading,parking_terraces}' else '[]'::jsonb end) t) terraces,
  r#>'{entry_grading,court_drive_tie,cost_est_before}' cost_before, r#>'{entry_grading,court_drive_tie,cost_est_after}' cost_after,
  r#>'{entry_grading,court_drive_tie,core_calls}' core_calls, r#>'{entry_grading,court_drive_tie,ms}' ms
from c order by ord;

-- B3 [read-only, before applying; the measurement behind B2's 660125 numbers]. The drive ramped on today's court and on
--   the court moved s ft, 3 ft samples along the drive (the same rule as fn_mf_drive_ramp_grade).
--   got: s 0 -> max 20.15%, p95 19.74%; -4 -> 16.25%; -8 -> 12.37%; -8.5 -> 11.89%; -9 -> 11.40% (263 samples; run
--   direction 0.248, 0.969, north-north-east, along which the court plane itself rises 4.0%).
--   A drive at one steady grade (not what the app's terracedPlane draws: it blends linearly in distance from the mouth, so
--   the court's own 4% rise doubles at the top) would need 16.4% on today's court and meet 12% with the court 4.5 ft lower.
with p as (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'),
g as (select st_setsrid(public.fn_try_geojson_2274(p.plan->'drives'->0->'geom_2274'), 2274) drv, st_setsrid(st_makepoint(1779912.1441703897, 622731.8582576108), 2274) mc,
             p.plan->'entry_grading'->'court_plane' cp from p),
r as (select g.*, st_intersection(drv, st_buffer(mc, 102.6)) ramp from g),
u as (select r.*, (st_x(st_centroid(ramp)) - st_x(mc)) / st_distance(st_centroid(ramp), mc) ux, (st_y(st_centroid(ramp)) - st_y(mc)) / st_distance(st_centroid(ramp), mc) uy,
             jsonb_build_array(jsonb_build_object('x', st_x(mc), 'y', st_y(mc), 'z_ft', 603.31, 'r_ft', 0, 'ramp_ft', 102.6, 'ramp_ewkt', st_asewkt(ramp))) terr from r),
s as (select u.*, sh, st_x(c) px, st_y(c) py from u, unnest(array[0, -4, -8, -8.5, -9]::float8[]) sh, lateral (select st_centroid(q.geom) c from st_squaregrid(3, u.ramp) q) cc
      where st_contains(u.ramp, st_setsrid(st_makepoint(st_x(c) + 1.5 * ux, st_y(c) + 1.5 * uy), 2274)) and st_contains(u.ramp, st_setsrid(st_makepoint(st_x(c) - 1.5 * ux, st_y(c) - 1.5 * uy), 2274))),
z as (select sh, (public.fn_mf_terrace_z(px + 1.5 * ux, py + 1.5 * uy, (cp->>'z0_ft')::float8 + sh + (cp->>'dzdx')::float8 * (px + 1.5 * ux - (cp->>'x0')::float8) + (cp->>'dzdy')::float8 * (py + 1.5 * uy - (cp->>'y0')::float8), terr)
              - public.fn_mf_terrace_z(px - 1.5 * ux, py - 1.5 * uy, (cp->>'z0_ft')::float8 + sh + (cp->>'dzdx')::float8 * (px - 1.5 * ux - (cp->>'x0')::float8) + (cp->>'dzdy')::float8 * (py - 1.5 * uy - (cp->>'y0')::float8), terr)) / 3 gr from s)
select sh, count(*) n, round(max(gr)::numeric * 100, 2) max_pct, round(percentile_cont(0.95) within group (order by gr)::numeric * 100, 2) p95 from z group by sh order by sh desc;

-- B4 [read-only, before applying]. Today's floors and court with the court moved, graded for real by the live core
--   (fn_mf_entry_grading_core, STABLE) with the drive ramp as a parking terrace: the rule the patch keeps.
--   got: s null (no ramp) and 0: floors 620.5 / 641.6, climbs 0.4 / 17.6, nonunit 0, climb_fails 1, unreachable 0;
--   -8.5: 612.0 / 641.6, climbs 0.4 / 26.1; -9: 611.5 / 641.6 (26.6); -10: 610.5 / 641.6 (27.6); nonunit 0 throughout.
--   One core call about 0.2 s on live (B6; the draft's 1.5 s was wrong). Building 1's nearest paving is a stall bay 103.5 ft
--   from the mouth, off the ramp.
--   Building 2 lowered with the court instead (read-only probe of the core's buried-wall rule): floor 637.6 ft buries none
--   of its wall; 633.1 ft (8.5 ft lower) buries 32.5 ft of first-floor wall, which the unit program turns into non-unit
--   area (homes at risk), so the full move is not a feasible setting.
with p as (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'),
g as (select st_setsrid(public.fn_try_geojson_2274(p.plan->'drives'->0->'geom_2274'), 2274) drv, st_setsrid(st_makepoint(1779912.1441703897, 622731.8582576108), 2274) mc, p.plan from p),
t as (select plan, jsonb_build_array(jsonb_build_object('x', 1779912.14, 'y', 622731.86, 'z_ft', 603.31, 'r_ft', 0, 'ramp_ft', 102.6, 'kind', 'drive_ramp',
        'ramp_ewkt', st_asewkt(st_snaptogrid(st_intersection(drv, st_buffer(mc, 102.6)), 0.1)))) terr from g),
c as (select s, case when s is null then public.fn_mf_entry_grading_core(660125, t.plan - 'parking_terraces', 0)
                     else public.fn_mf_entry_grading_core(660125, t.plan || jsonb_build_object('parking_terraces', t.terr), s) end r
      from t, unnest(array[null, 0, -8.5, -9, -10]::float8[]) s)
select s, (select jsonb_agg(jsonb_build_object('pad', b->'pad_elevation_ft', 'tied', b->'entry_tied', 'climb', b->'entry_climb_ft', 'access', b->'entry_access', 'nonunit', b->'nonunit_sf'))
           from jsonb_array_elements(r->'buildings') b) bl,
  r#>'{entry_grading,court_plane,z0_ft}' z0, r#>'{metrics,nonunit_gsf}' nonunit, r#>'{entry_grading,climb_fails}' cf, r#>'{entry_grading,unreachable_entries}' ur
from c;

-- B6 [read-only, before or after applying]. Time on live, one call each (EXPLAIN ANALYZE ... summary on).
--   got 2026-12-11: today's grading at Mt View (fn_mf_entry_grading, no shift tried) 197 ms; the core alone 202 ms; the core
--   with the drive ramp at -8.5 ft 216 ms; the estimate's geometry and all ten settings priced (fn_mf_grading_cost_prep's
--   and fn_mf_grading_cost_eval's bodies inlined as one SELECT with this plan, the ramp below and the nine candidates plus
--   today) 231 ms, 738 cells, 128 wall stations, 1,024 probes, the same counts and costs as locally; the drive ramp's grade
--   at 0, -8.5 and -12 ft about 100 ms each inlined (20.1%, 11.9%, 8.5%; local as a function 14 ms each).
--   local (jit off): 60 / 64 / 100 / 125 ms and 14 ms. Live is about two to three times the local copy.
--   The whole gate at Mt View, on: local 305 to 390 ms over six runs; on live, from the steps above, about 1 to 1.5 s (one
--   today's grading, four ramp gradings, one estimate, one core call, the checks).
-- explain (analyze, costs off, timing off, summary on) select public.fn_mf_entry_grading(660125, (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'));
-- explain (analyze, costs off, timing off, summary on) select public.fn_mf_entry_grading_core(660125, (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209')
--   || jsonb_build_object('parking_terraces', '[{"x": 1779912.14, "y": 622731.86, "kind": "drive_ramp", "r_ft": 0, "z_ft": 603.31, "street": "Mount View Rd", "ramp_ft": 102.6, "ramp_ewkt": "SRID=2274;POLYGON((1779923.5 622728,1779905.6 622733.8,1779900.7000000002 622735.6,1779925.6 622833.1,1779932.2000000002 622832.5,1779948.9000000001 622827.4,1779923.5 622728))"}]'::jsonb), -8.5);
--   After applying, the estimate as functions (owner channel; expect the ten costs of proposal.md section 4):
-- explain (analyze, costs off, timing off, summary on)
-- with r as (select plan r from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'),
-- pp as materialized (select public.fn_mf_grading_cost_prep(660125, r.r, '[{"x": 1779912.14, "y": 622731.86, "kind": "drive_ramp", "r_ft": 0, "z_ft": 603.31, "ramp_ft": 102.6, "ramp_ewkt": "SRID=2274;POLYGON((1779923.5 622728,1779905.6 622733.8,1779900.7000000002 622735.6,1779925.6 622833.1,1779932.2000000002 622832.5,1779948.9000000001 622827.4,1779923.5 622728))"}]'::jsonb,
--                       (select value from training.ai_config where key = 'mf_court_drive_tie')) p from r)
-- select c.s, c.k, public.fn_mf_grading_cost_eval(pp.p, r.r#>'{entry_grading,court_plane}', c.s, jsonb_build_object('1', 620.5 + c.s, '2', 641.6 + c.k * c.s), '{}'::jsonb, c.wr)
-- from pp, r, (values (0::float8, 0::float8, false), (-8.5, 0, true), (-8.5, 0.5, true), (-8.5, 1, true), (-9.5, 0, true), (-9.5, 0.5, true), (-9.5, 1, true),
--   (-10.5, 0, true), (-10.5, 0.5, true), (-10.5, 1, true)) c(s, k, wr);

-- B7 [after applying, owner channel]. A second pass of the same layout in the request reuses the setting: one core call,
--   the same plan. expect: reused true; same_rest true; same_eg true; ms2 under 0.3 s on live (local 70 to 90 ms).
--   A layout with other stories does not reuse (the key holds stories): status set, no reused key (local: core_calls 1).
--   A second pass whose buildings[].units changed (the unit program runs between passes, fn_mf_unit_program_feedback) is
--   still reused: replace a2's input with jsonb_set(a1.r, '{buildings,0,units}', '24'); expect reused true, floors 612.0 /
--   641.6 (local, after the second review's fix: reused, 74 ms; before it, the check failed on "units placed changed" and
--   the layout was searched afresh, 375 ms).
-- with s as materialized (select set_config('mf.court_drive_tie', 'on', true) x, set_config('mf.court_drive_tie_cache', '', true) y),
-- a1 as materialized (select public.fn_mf_apply_entry_grading(660125, (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209')) r from s),
-- a2 as materialized (select public.fn_mf_apply_entry_grading(660125, a1.r) r from a1),
-- a3 as materialized (select public.fn_mf_apply_entry_grading(660125, jsonb_set(a1.r, '{buildings,0,stories}', '4')) r from a1, a2)
-- select (a1.r - 'entry_grading')::text = (a2.r - 'entry_grading')::text same_rest,
--   ((a1.r->'entry_grading') - 'court_drive_tie')::text = ((a2.r->'entry_grading') - 'court_drive_tie')::text same_eg,
--   a2.r#>'{entry_grading,court_drive_tie,reused}' reused, a2.r#>'{entry_grading,court_drive_tie,ms}' ms2,
--   a3.r#>'{entry_grading,court_drive_tie,reused}' reused3, a3.r#>>'{entry_grading,court_drive_tie,status}' st3 from a1, a2, a3;

-- B8 [local copy only: it needs a session setting]. The time guards. With the parameter on (set mf.court_drive_tie = 'on'):
--   set statement_timeout = '400ms'  -> status 'out_of_time', stopped_by 'statement_timeout_share', floors 620.5 / 641.6
--                                       (today's grading), about 110 ms.
--   set statement_timeout = '150ms'  -> the timeout fires inside the search: status 'timeout', today's grading returned,
--                                       the call does not fail.
--   statement_share 50 (guard off, in a rolled-back transaction) and statement_timeout '200ms' -> status 'timeout', core_calls 0,
--                                       entry_grading.status 'graded', floors 620.5 / 641.6.
--   set statement_timeout = '1s'     -> status 'set', 612.0 / 641.6, about 330 ms.
-- select r#>>'{entry_grading,court_drive_tie,status}', r#>'{entry_grading,court_drive_tie,stopped_by}', r#>'{buildings,0,pad_elevation_ft}'
-- from (select public.fn_mf_apply_entry_grading(660125, (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209')) r) z;

-- B5 [after applying]. The error path: a plan with no paving and a plan with no terrain return what they return today,
--   switch on or off (status 'no paving' / 'no terrain' from the core; no court_drive_tie key, since the search starts
--   only on a graded plan).
-- select public.fn_mf_apply_entry_grading(660125, (select plan - 'drives' - 'parking' from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'))#>'{entry_grading}';

-- ---------------------------------------------------------------------------------------------------------------------
-- C. through PostgREST as anon (the browser's path: authenticator, safeupdate, anon grants). One call at a time.
--    The guc cannot be set over PostgREST: before the row flips these calls test OFF; after, ON.
--    select extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '100000');   (same session as the calls)
-- ---------------------------------------------------------------------------------------------------------------------

-- C0 [BEFORE applying, and the first thing to run]. Does today's live plan for 5525 Mt View Rd carry the engine's court?
--   The harness capture of 12-10 (plans/mf660125.json) has floors (padElevationFt 620.5 / 641.6) but no courtPlanePts2274,
--   and the app round 3 notes say the app fitted its own court there. The app only follows an engine court, and the
--   drive ramp only reaches the 3D through the engine court (render3d terrain: terracedPlane applies when courtPlane is
--   present). expect: entry_grading.court_plane_pts_2274 present. If it is absent on a fresh plan, this change cannot
--   reach the 3D at Mt View until that is found (proposal.md section 7, item 1).
--   The browser's call is fn_generate_mf_site_plan_v2_app with the parcel's current context (planner.context_snapshot
--   is_current) and p_persist true; for a test call use p_persist false (the app's own long path does the same; nothing
--   is saved).
-- with ctx as (select id from planner.context_snapshot where parcel_ogc_fid = 660125 and is_current order by created_at desc limit 1),
-- h as (select * from extensions.http(('POST', '<project url>/rest/v1/rpc/fn_generate_mf_site_plan_v2_app',
--     array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--     'application/json', jsonb_build_object('p_ogc_fid', 660125, 'p_typology', 'multifamily', 'p_seed', 1, 'p_pins', null, 'p_parent', null,
--       'p_persist', false, 'p_context_id', (select id from ctx))::text)::extensions.http_request)),
-- r as (select status, content::jsonb j from h)
-- select status, md5(j::text) body_md5, j#>'{metrics,units}' units, (select jsonb_agg(b->'pad_elevation_ft') from jsonb_array_elements(j->'buildings') b) pads,
--        j#>'{entry_grading,court_plane_pts_2274}' court_pts, j#>'{entry_grading,climb_fails}' cf, j#>'{entry_grading,court_drive_tie}' tie,
--        j#>'{leveling,pending}' leveling_pending from r;

-- C1 [before and after applying, row still off]. C0 for each of 660125, 659461, 659512, 667574, 553602 (553602 has no
--   stored plan: this is its cold path; a second call of any parcel is the warm path). Record body_md5, units, pads,
--   court_pts and the time of each call before applying; after applying expect the same body_md5 on each (if two calls
--   before applying already differ, compare buildings, metrics and entry_grading instead, and say which keys moved).
--   A leveling.pending true means the app would send the plan to fn_mf_level_site_app: repeat with that call as the app does.

-- C2 [before and after applying]. The gate alone, as anon, on the four stored plans (the B1 values through the API).
--   expect HTTP 200 and the B1 out_md5 for each, before and after.
-- with h as (select * from extensions.http(('POST', '<project url>/rest/v1/rpc/fn_mf_apply_entry_grading',
--     array[extensions.http_header('apikey', '<anon key>'), extensions.http_header('Authorization', 'Bearer <anon key>')],
--     'application/json', jsonb_build_object('p_ogc_fid', 660125, 'p_plan', (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'))::text)::extensions.http_request))
-- select status, md5(content::jsonb::text) from h;

-- C3 [after the row is turned on]. C0/C1 again for the five parcels as anon. expect, per parcel:
--   660125 court_drive_tie.status 'set', grade_pct_after at most 12, Building 1's floor about 8.5 ft under C1's, homes as
--          C1, call time no more than C1's plus 2 s (expected about 1 to 1.5 s more; record both; the app limit is 20 s per
--          request, 140 s on the long path). A status 'out_of_time' or 'timeout' means the request had spent its time before
--          the gate: record the call time, today's plan is returned;
--          entry_grading.parking_terraces has the drive ramp; court_plane_pts_2274 about 8.5 ft lower.
--   659461 'met_by_drive' (or 'met'); floors, court points and homes as C1. This is the plan the app tie of #544 already
--          serves: the engine must not move it.
--   659512 'met'; as C1.  667574 'met_by_drive'; as C1.
--   553602 any status but 'error'; homes as C1. If 'set' or 'shortfall', record the numbers in proposal.md section 4.
--   C2 again: 660125 as B2; the other three bodies differ from C2 only by entry_grading.court_drive_tie.

-- C4 [after applying]. Grants: anon must not call the five new functions directly.
--   expect has_function_privilege('anon', ..., 'execute') false for fn_mf_court_drive_tie, fn_mf_drive_ramp_grade,
--   fn_mf_grading_cost_prep, fn_mf_grading_cost_eval, fn_mf_court_drive_keeps (A1 anon column; local: false for all five),
--   and a direct PostgREST call of /rpc/fn_mf_court_drive_tie returns 401/403/404.

-- ---------------------------------------------------------------------------------------------------------------------
-- E. record
-- ---------------------------------------------------------------------------------------------------------------------
-- E1. export the seven sources to the repo (docs/handoff/2026-12-11/engine/eng-court-floors/after/*.sql.txt, eslint reads
--     docs/) and to the Project's code/ folder:
-- select p.proname, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public' and p.proname in ('fn_mf_entry_grading_core', 'fn_mf_apply_entry_grading', 'fn_mf_court_drive_tie',
--   'fn_mf_drive_ramp_grade', 'fn_mf_grading_cost_prep', 'fn_mf_grading_cost_eval', 'fn_mf_court_drive_keeps') order by 1;
-- E2. A1 again; select count(*) from training.fn_engine_drift();  expect 0 (drift does not cover these functions: the
--     RELEASES.md row with the md5s is the record).
