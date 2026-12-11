-- ENG-C: a court and its floors set so the drive meets the street. With the parameter on, the apartment engine's grading
-- (fn_mf_apply_entry_grading, the gate every apartment plan goes through) draws the drive from the parcel line to the court
-- as a ramp no steeper than 12%, and where the court stands too high or too low for that, moves the court plane as a whole
-- and the floors that take their level from it: the least move first, a cheaper setting by the estimate only if it also
-- keeps every home, every accessible entrance and every entrance within the climb limit.
-- Owner 2026-12-11: asked that 5525 Mt View Rd's court be lowered so its drive meets the street at 12% or less ("Yes"); after
-- the app-side attempt (branch gp-mtv) failed review, "write a handoff" (the engine fix).
--
-- NOT APPLIED. Proposal only, written 2026-12-11 from read-only work on the live project (okxrvetbzpoazrybhcqj): SELECTs,
-- pg_get_functiondef, pg_settings, and read-only calls of fn_mf_entry_grading_core (STABLE) on stored plans, one at a time.
-- Revised 2026-12-11 after the first review (NOT READY: the search never graded inside its time limit at Mt View). This
-- version was compiled and run, DO block included, on a local PostgreSQL 16 + PostGIS 3.4 copy holding the live sources
-- byte for byte (md5s below) and the three stored plans with their parcels, terrain and TIGER streets (proposal.md, "Second
-- revision"). Apply as ONE migration (sections 1 to 4 together).
--
-- WHAT CHANGES
--   1. training.ai_config row mf_court_drive_tie, "on": false. Off, fn_mf_apply_entry_grading returns exactly what it
--      returns today: the new function's first statement, while off, is today's call (fn_mf_entry_grading(p_ogc_fid,
--      p_plan)). The DO block checks this on three stored plans and raises if a byte differs.
--      Session override for one transaction (owner channel only; PostgREST cannot set it): mf.court_drive_tie = on | off.
--   2. New functions (SECURITY DEFINER or plain SQL; EXECUTE revoked from PUBLIC, anon and authenticated: they are called
--      only from inside fn_mf_apply_entry_grading, which is SECURITY DEFINER and runs them as its owner):
--        fn_mf_court_drive_tie(p_ogc_fid, p_plan)                  the search; returns the graded plan
--        fn_mf_drive_ramp_grade(ramp, mouth, court_plane, shift, terraces)  the drive's grade as built, 3 ft samples
--        fn_mf_grading_cost_prep(p_ogc_fid, p_plan, p_ramps, cfg)  the estimate's geometry, found once per search
--        fn_mf_grading_cost_eval(prep, court_plane, shift, floors, cfg, with_ramps)  one setting's estimate, by arithmetic
--        fn_mf_court_drive_keeps(graded, guard)                    the checks: entrances, climbs, floor area for homes
--   3. public.fn_mf_entry_grading_core(integer, jsonb, double precision): four anchors. A parking terrace of kind
--      'drive_ramp' is paving but not the court: no floor is set from it (the nearest paving point for a floor is taken on
--      the court, pav_court) and no entrance arrives on it (its sample points leave the door search). A plan key
--      court_floor_offsets {structure_group: ft} moves the floor of a structure none of whose bars takes its floor from
--      the paving. Neither key exists in any plan while the parameter is off, so the core computes what it does today.
--   4. public.fn_mf_apply_entry_grading(integer, jsonb): one anchor, the call of fn_mf_entry_grading becomes the call of
--      fn_mf_court_drive_tie.
--
-- TIME (the reason the first version was not ready). Measured 2026-12-11 (proposal.md section 4):
--   live, read-only: fn_mf_entry_grading_core at Mt View 202 ms (EXPLAIN ANALYZE; the draft's "1.5 s" was wrong); the new
--   estimate's geometry (fn_mf_grading_cost_prep's query as a plain SELECT) and the ramp grading in proposal.md section 4.
--   local copy (jit off, as on live): the whole gate with the parameter on at Mt View 0.33 to 0.39 s (the first version:
--   18.4 s); 468 Ponder Pl 0.32 s, 2622 W Heiman St 0.26 s; a second pass of the same layout in the request 0.09 s.
--   Guards: the first core call (the least move) is always made unless the statement itself is short of time; later ones
--   stop at time_budget_ms (4 s) after the search began; nothing starts that would end past statement_share (0.6) of the
--   statement's own timeout (anon and authenticated: 20 s on live, so 12 s from the request's start); a statement timeout
--   inside the search returns today's grading with court_drive_tie.status 'timeout' instead of failing the request.
--
-- KEYS THE APP READS (no app change for the elevations): buildings[].pad_elevation_ft (generateMfPlan engineEntryProps ->
--   padElevationFt -> render3d terrain enginePad), entry_grading.court_plane_pts_2274 (-> courtPlanePts2274 -> the court
--   plane), entry_grading.parking_terraces (-> parkingTerraces2274 -> terracedPlane: the drive ramp is a terrace of radius 0
--   at the street's ground on the parcel line, blending to the court over the drive; same rule as fn_mf_terrace_z).
--   New, for reading only: entry_grading.court_drive_tie {status, mouths, grade_pct_before, grade_pct_after, court_moved_ft,
--   untied_floor_share, floors, cost_est_before, cost_est_after, tried, candidates, core_calls, stopped_by, ms, rule, reused}
--   and the terrace's kind 'drive_ramp' and street.
--
-- TERRAIN: the engine has the same ground the app grades on: public.parcel_topo (USGS 3DEP 1 m, sampled every 20 ft,
--   NAVD88 ft, the raster fn_parcel_topo stores), which runs 110 ft past the parcel's box on every side, so the parcel line
--   at every drive mouth and the TIGER street centre line beside it are inside it. At 5525 Mt View Rd: the ground on the
--   parcel line at the drive mouth reads 603.3 ft; Mount View Rd's centre line is 35.5 ft out at 598.9 ft.
--
-- WHAT WAS MEASURED (2026-12-11, read-only; values and queries in tests.sql and proposal.md)
--   fn_mf_entry_grading_core   pg_get_functiondef md5 fa4b8ef389efcb74e8b1a77de1dc2171 (23,529 characters; prosrc md5
--                              455c1e00f5713dc0072993516f1ae8ca, 23,286), SECURITY DEFINER, STABLE.
--   fn_mf_apply_entry_grading  md5 66ae20592fa6351c6a16ffee7c3f3e09 (1,021; prosrc 67ab1b150ae7373322dc69eeba3f0458, 810),
--                              SECURITY DEFINER, VOLATILE. Called by fn_generate_mf_site_plan_v2_app, fn_mf_level_site,
--                              fn_mf_terrace_plan, fn_mf_units_first_pick. It is the only caller of fn_mf_entry_grading.
--   fn_mf_entry_grading        md5 43f5aca2bcf2ffdcf64e4509068544d2 (unchanged by this patch).
--   fn_mf_terrace_z            md5 dc0f6784e73ce467ac3479e980bdf51a (unchanged).
--   fn_engine_drift() returned no rows; it does not cover these functions (section RECORDING).
--   5525 Mt View Rd (stored plan regrade_1209, the same floors the live 3D showed on 12-10: 620.5 and 641.6 ft): court plane
--   4% (its cap), 616.1 ft at the drive mouth, 12.7 ft over the ground on the parcel line there; a drive ramped on that court
--   over the 102.6 ft to the first stall bay would be 20.1%; the court 8.5 ft lower gives 11.9%.
--
-- AFTER APPLYING: fn_mf_entry_grading_core md5 ff89248ccec4adb36002f4c14a9dc764 (25,349 characters) and
--   fn_mf_apply_entry_grading md5 c39a29930d00efe16222c532dd9efbfd (1,023), computed from the live sources with the
--   replacements below and confirmed on the local copy; the DO block checks both.
-- RECORDING: training.fn_engine_record_release() and fn_engine_drift() cover the sf_v1 and th_v3 engines and a few named
--   functions, not these. Recording a release captures nothing here; write the md5s above (and the five new functions'
--   md5s from tests.sql A1) into RELEASES.md by hand and export the seven sources (tests.sql E1).
--
-- TO TURN ON (after tests.sql B and C pass, and only with the app checks in proposal.md section 7 planned):
--   update training.ai_config set value = value || '{"on": true}'::jsonb,
--     source = source || ' | on <date>: <what was measured>' where key = 'mf_court_drive_tie';

-- =====================================================================================================================
-- 1. The parameter (off)
-- =====================================================================================================================
insert into training.ai_config (key, value, source)
values ('mf_court_drive_tie', jsonb_build_object(
  'on', false,
  'drive_grade_max', 0.12,
  'curb_face_ft', 0.5,
  'street_max_ft', 100,
  'street_mtfcc', jsonb_build_array('S1100', 'S1200', 'S1400', 'S1630', 'S1640', 'S1730'),
  'ramp_min_ft', 20,
  'ramp_max_ft', 250,
  'court_move_max_ft', 12,
  'court_move_step_ft', 0.5,
  'extra_move_ft', jsonb_build_array(0, 1, 2),
  'untied_floor_share', jsonb_build_array(0, 0.5, 1),
  'only_when_court_moves', true,
  'max_core_calls', 3,
  'time_budget_ms', 4000,
  'statement_share', 0.6,
  'est_cell_ft', 6.5,
  'est_wall_step_ft', 13,
  'est_probe_ft', jsonb_build_array(1.5, 4, 8, 13, 20, 30, 45, 60),
  'cut_slope_h_per_v', 3,
  'earthwork_per_cy', 12,
  'wall_per_sf', 45,
  'sources', jsonb_build_object(
    'on', 'off until tests.sql B and C pass and the owner turns it on',
    'drive_grade_max', 'app STREET_STANDARDS.driveMaxGrade 12% (render3d parcelLineTie, owner 12-11: "meets the street at 12% or less"); same as mf_entry_grading.terrace_drive_grade_max',
    'curb_face_ft', 'a 6 in curb face: a step at the mouth no more than this is a curb, not a drive to build (app parcelLineTie leaves it as drawn)',
    'street_max_ft', 'a drive mouth counts as on a public street when a TIGER street centre line (public.transport_line_2274) lies within this distance; Mt View 35.5 ft, Ponder Pl 26.9 to 31.9 ft, W Heiman St 23.8 ft',
    'street_mtfcc', 'the TIGER public street classes the planner street lines use (ENG-B): primary, secondary, local, ramp, service drive, alley',
    'ramp_min_ft', 'engineering assumption (adjustable): a drive shorter than this to the first stall or aisle has no room to ramp',
    'ramp_max_ft', 'engineering assumption (adjustable): the longest drive ramp considered',
    'court_move_max_ft', 'engineering assumption (adjustable): the most the court is moved from its fit; mf_entry_grading.court_shift_max_ft (5 ft) is for entrances, this is for the street',
    'court_move_step_ft', 'the step of the court move, 6 in',
    'extra_move_ft', 'moves past the least one that are also priced: lowering a court on fill can cost less than the least move',
    'untied_floor_share', 'a structure that does not open onto the court keeps its floor (0), or moves by this share of the court move',
    'only_when_court_moves', 'true: where a drive from the street to the court as it is already meets the limit, nothing is written (the app ties it, PR #544 at 468 Ponder Pl)',
    'max_core_calls', 'time guard: at most this many settings are graded for real (about 0.2 s each at Mt View on live)',
    'time_budget_ms', 'time guard: no core call after the first starts if it would end later than this after the search began',
    'statement_share', 'time guard: nothing starts that would end past this share of the statement''s own statement_timeout (anon and authenticated 20 s on live: 12 s from the request''s start); a statement timeout inside the search returns today''s grading',
    'est_cell_ft', 'the estimate''s earthwork grid: mf_entry_grading.sample_ft (one third of the 20 ft terrain cell)',
    'est_wall_step_ft', 'the estimate''s wall stations: two earthwork cells apart (ranking only)',
    'est_probe_ft', 'the estimate''s probes outward from each wall station, to the 60 ft tie-in reach (ranking only)',
    'cut_slope_h_per_v', 'render3d terrain tie-in slope 3:1 (mf_entry_grading.cut_slope_h_per_v)',
    'earthwork_per_cy', 'app planTakeoff excavation rate, $12 per cu yd (ledger GRD-1 court tie): ranking only',
    'wall_per_sf', 'app wall rate, $45 per sq ft of face (ledger GRD-1 court tie): ranking only')),
  'ENG-C 2026-12-11 (owner: 5525 Mt View Rd court lowered so its drive meets the street at 12% or less; write a handoff). Off as inserted.')
on conflict (key) do nothing;

-- =====================================================================================================================
-- 2. New functions
-- =====================================================================================================================
create or replace function public.fn_mf_drive_ramp_grade(p_ramp geometry, p_mouth geometry, p_cp jsonb, p_shift double precision, p_terr jsonb)
 returns jsonb
 language sql
 stable
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
-- The grade of a drive ramp (fn_mf_court_drive_tie) along its run, the way the paving is built: the court plane (p_cp,
-- moved p_shift ft) with the ramps p_terr, by fn_mf_terrace_z's rule (nearest terrace wins: level within r_ft, then a
-- linear blend back to the plane over ramp_ft on the terrace's ramp ring). The ramp rings are parsed once per call, not
-- once per point. Points every 3 ft inside the ramp; the run is the direction from the mouth to the ramp's centre; the
-- grade is the fall over 3 ft along it, where both ends are on the ramp. Fractions, not %.
with u as (select (st_x(st_centroid(p_ramp)) - st_x(p_mouth)) / nullif(st_distance(st_centroid(p_ramp), p_mouth), 0) ux,
                  (st_y(st_centroid(p_ramp)) - st_y(p_mouth)) / nullif(st_distance(st_centroid(p_ramp), p_mouth), 0) uy),
pl as (select (p_cp->>'z0_ft')::float8 + coalesce(p_shift, 0) z0, (p_cp->>'dzdx')::float8 a, (p_cp->>'dzdy')::float8 b,
              (p_cp->>'x0')::float8 x0, (p_cp->>'y0')::float8 y0),
t as materialized (select (t->>'x')::float8 tx, (t->>'y')::float8 ty, (t->>'r_ft')::float8 r, greatest((t->>'ramp_ft')::float8, 1) l,
                          (t->>'z_ft')::float8 zt, case when t->>'ramp_ewkt' is not null then st_geomfromewkt(t->>'ramp_ewkt') end rg
                   from jsonb_array_elements(coalesce(p_terr, '[]'::jsonb)) t),
s as (select st_x(c.c) + e.sg * 1.5 * u.ux px, st_y(c.c) + e.sg * 1.5 * u.uy py, e.sg, c.k
      from u, (select st_centroid(q.geom) c, row_number() over () k from st_squaregrid(3, p_ramp) q) c, (values (1), (-1)) e(sg)
      where st_contains(p_ramp, st_setsrid(st_makepoint(st_x(c.c) + 1.5 * u.ux, st_y(c.c) + 1.5 * u.uy), st_srid(p_ramp)))
        and st_contains(p_ramp, st_setsrid(st_makepoint(st_x(c.c) - 1.5 * u.ux, st_y(c.c) - 1.5 * u.uy), st_srid(p_ramp)))),
z as (select s.k, s.sg, coalesce((select case when q.d <= q.r then q.zt else q.zt + (pz.v - q.zt) * (q.d - q.r) / q.l end
                                  from (select sqrt((s.px - t.tx)^2 + (s.py - t.ty)^2) d, t.* from t) q
                                  where q.d <= q.r or (q.d < q.r + q.l and q.rg is not null and st_intersects(q.rg, st_setsrid(st_makepoint(s.px, s.py), 2274)))
                                  order by q.d limit 1), pz.v) zv
      from s, pl, lateral (select pl.z0 + pl.a * (s.px - pl.x0) + pl.b * (s.py - pl.y0) v) pz),
g as (select (max(zv) filter (where sg = 1) - max(zv) filter (where sg = -1)) / 3 gr from z group by k)
select jsonb_build_object('max', max(abs(gr)), 'p95', percentile_cont(0.95) within group (order by abs(gr)), 'n', count(*)) from g
$function$;

create or replace function public.fn_mf_grading_cost_prep(p_ogc_fid integer, p_plan jsonb, p_ramps jsonb, p_cfg jsonb)
 returns jsonb
 language sql
 stable
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
-- The geometry of the cost estimate that ranks court and floor settings in fn_mf_court_drive_tie, found ONCE per search:
-- the footprints, the paving and the drive ramps are the same for every setting; only the court's height and the floors
-- change. Each point is stored with what its finished height depends on, so fn_mf_grading_cost_eval prices a setting by
-- arithmetic alone:
--   cells [region, x, y, ground, A, B]: an est_cell_ft grid under the paving (region 0) and each footprint (region =
--     building ordinal). On the paving the finished height is A + B * (court plane at x, y): A 0, B 1 on the court; on a
--     drive ramp, fn_mf_terrace_z's blend (A = z_ft * (1 - w), B = w, w the share of the ramp run).
--   st [station, region, x, y, A, B, length]: every est_wall_step_ft along each graded edge.
--   pr [station, d, kind, building, x, y, ground, A, B]: probes outward from each station at est_probe_ft; kind 0 open
--     ground, 1 paving, 2 another footprint (building), 3 past the parcel line.
-- Terrain: public.parcel_topo (USGS 3DEP 1 m sampled every 20 ft), bilinear.
with b as materialized (
  select st_setsrid(pa.geom_2274, 2274) pg, t.rast tr, coalesce((p_cfg->>'est_cell_ft')::float8, 6.5) sp,
         coalesce((p_cfg->>'est_wall_step_ft')::float8, 13) ws,
         coalesce((select array_agg(e::float8 order by e::float8) from jsonb_array_elements_text(p_cfg->'est_probe_ft') e), array[1.5, 4, 8, 13, 20, 30, 45, 60]::float8[]) pd
  from public.parcels pa join public.parcel_topo t on t.ogc_fid = pa.ogc_fid where pa.ogc_fid = p_ogc_fid),
pav as materialized (select st_union(g) g from (
  select st_setsrid(public.fn_try_geojson_2274(x->'geom_2274'), 2274) g from jsonb_array_elements(coalesce(p_plan->'drives', '[]'::jsonb)) x
  union all select st_setsrid(public.fn_try_geojson_2274(x->'geom_2274'), 2274) from jsonb_array_elements(coalesce(p_plan#>'{parking,bays}', '[]'::jsonb)) x) z where g is not null),
bl as materialized (select z.o::int o, z.g from (select o, st_setsrid(public.fn_try_geojson_2274(x->'geom_2274'), 2274) g
  from jsonb_array_elements(coalesce(p_plan->'buildings', '[]'::jsonb)) with ordinality y(x, o) where x ? 'pad_elevation_ft') z where z.g is not null),
rp as materialized (select (t->>'x')::float8 tx, (t->>'y')::float8 ty, coalesce((t->>'r_ft')::float8, 0) r, greatest((t->>'ramp_ft')::float8, 1) l,
                           (t->>'z_ft')::float8 zt, case when t->>'ramp_ewkt' is not null then st_geomfromewkt(t->>'ramp_ewkt') end rg
                    from jsonb_array_elements(case when jsonb_typeof(p_ramps) = 'array' then p_ramps else '[]'::jsonb end) t),
reg as materialized (select 0 id, pav.g from pav where pav.g is not null and not st_isempty(pav.g) union all select o, g from bl),
-- the paving height's dependence on the plane at a point: (A, B), fn_mf_terrace_z's rule with the ramps
c0 as (select distinct on (round(st_x(c)::numeric, 1), round(st_y(c)::numeric, 1)) r.id, st_x(c) x, st_y(c) y
       from b, reg r, lateral (select st_centroid(sg.geom) c from st_squaregrid(b.sp, r.g) sg) q
       where st_intersects(q.c, r.g)
       order by round(st_x(c)::numeric, 1), round(st_y(c)::numeric, 1), (r.id = 0)),
cells as (select c0.id, c0.x, c0.y, st_value(b.tr, 1, st_setsrid(st_makepoint(c0.x, c0.y), 2274), true, 'bilinear') zg, ab.a, ab.b
          from c0, b, lateral (select coalesce((select case when q.d <= q.r then q.zt else q.zt * (1 - (q.d - q.r) / q.l) end
                                                from (select sqrt((c0.x - rp.tx)^2 + (c0.y - rp.ty)^2) d, rp.* from rp) q
                                                where c0.id = 0 and (q.d <= q.r or (q.d < q.r + q.l and q.rg is not null and st_intersects(q.rg, st_setsrid(st_makepoint(c0.x, c0.y), 2274))))
                                                order by q.d limit 1), 0) a,
                                       coalesce((select case when q.d <= q.r then 0 else (q.d - q.r) / q.l end
                                                from (select sqrt((c0.x - rp.tx)^2 + (c0.y - rp.ty)^2) d, rp.* from rp) q
                                                where c0.id = 0 and (q.d <= q.r or (q.d < q.r + q.l and q.rg is not null and st_intersects(q.rg, st_setsrid(st_makepoint(c0.x, c0.y), 2274))))
                                                order by q.d limit 1), 1) b) ab),
ring as (select reg.id, (st_dump(st_boundary(reg.g))).geom ln from reg),
smp as (select ring.id, k, n, st_length(ring.ln) / n sw, st_lineinterpolatepoint(ring.ln, (k + 0.5) / n) q,
          st_lineinterpolatepoint(ring.ln, greatest((k + 0.5) / n - 0.125 / n, 0)) qa, st_lineinterpolatepoint(ring.ln, least((k + 0.5) / n + 0.125 / n, 1)) qb
        from ring, b, lateral (select greatest(1, floor(st_length(ring.ln) / b.ws)::int) n) nn, generate_series(0, n - 1) k),
nrm as (select row_number() over () sid, s.id, s.sw, st_x(s.q) x, st_y(s.q) y,
               (st_y(s.qb) - st_y(s.qa)) / nullif(st_distance(s.qa, s.qb), 0) nx, -(st_x(s.qb) - st_x(s.qa)) / nullif(st_distance(s.qa, s.qb), 0) ny from smp s),
st as materialized (select n.sid, n.id, n.sw, n.x, n.y,
                           case when st_intersects(r.g, st_setsrid(st_makepoint(n.x + n.nx, n.y + n.ny), 2274)) then -n.nx else n.nx end nx,
                           case when st_intersects(r.g, st_setsrid(st_makepoint(n.x + n.nx, n.y + n.ny), 2274)) then -n.ny else n.ny end ny
                    from nrm n join reg r on r.id = n.id where n.nx is not null),
sab as (select st.*, ab.a, ab.b from st, lateral (select coalesce((select case when q.d <= q.r then q.zt else q.zt * (1 - (q.d - q.r) / q.l) end
                                                from (select sqrt((st.x - rp.tx)^2 + (st.y - rp.ty)^2) d, rp.* from rp) q
                                                where st.id = 0 and (q.d <= q.r or (q.d < q.r + q.l and q.rg is not null and st_intersects(q.rg, st_setsrid(st_makepoint(st.x, st.y), 2274))))
                                                order by q.d limit 1), 0) a,
                                       coalesce((select case when q.d <= q.r then 0 else (q.d - q.r) / q.l end
                                                from (select sqrt((st.x - rp.tx)^2 + (st.y - rp.ty)^2) d, rp.* from rp) q
                                                where st.id = 0 and (q.d <= q.r or (q.d < q.r + q.l and q.rg is not null and st_intersects(q.rg, st_setsrid(st_makepoint(st.x, st.y), 2274))))
                                                order by q.d limit 1), 1) b) ab),
p0 as (select st.sid, st.id, d, st.x + d * st.nx px, st.y + d * st.ny py from st, b, unnest(b.pd) d),
p1 as (select p0.*, st_setsrid(st_makepoint(p0.px, p0.py), 2274) pt from p0),
p2 as (select p1.sid, p1.d, p1.px, p1.py,
              (select bl.o from bl where bl.o <> p1.id and st_intersects(bl.g, p1.pt) limit 1) ob,
              st_intersects((select g from pav), p1.pt) inpav, not st_intersects(b.pg, p1.pt) outside,
              st_value(b.tr, 1, p1.pt, true, 'bilinear') zg
       from p1, b),
pr as (select p2.sid, p2.d, case when p2.ob is not null then 2 when p2.inpav then 1 when p2.outside then 3 else 0 end kind, p2.ob, p2.px, p2.py, p2.zg, ab.a, ab.b
       from p2, lateral (select coalesce((select case when q.d <= q.r then q.zt else q.zt * (1 - (q.d - q.r) / q.l) end
                                                from (select sqrt((p2.px - rp.tx)^2 + (p2.py - rp.ty)^2) d, rp.* from rp) q
                                                where p2.ob is null and p2.inpav and (q.d <= q.r or (q.d < q.r + q.l and q.rg is not null and st_intersects(q.rg, st_setsrid(st_makepoint(p2.px, p2.py), 2274))))
                                                order by q.d limit 1), 0) a,
                                       coalesce((select case when q.d <= q.r then 0 else (q.d - q.r) / q.l end
                                                from (select sqrt((p2.px - rp.tx)^2 + (p2.py - rp.ty)^2) d, rp.* from rp) q
                                                where p2.ob is null and p2.inpav and (q.d <= q.r or (q.d < q.r + q.l and q.rg is not null and st_intersects(q.rg, st_setsrid(st_makepoint(p2.px, p2.py), 2274))))
                                                order by q.d limit 1), 1) b) ab)
select jsonb_build_object('sp', (select sp from b), 'ws', (select ws from b),
  'cells', (select coalesce(jsonb_agg(jsonb_build_array(id, round(x::numeric, 2), round(y::numeric, 2), round(zg::numeric, 3), round(a::numeric, 4), round(b::numeric, 6))), '[]'::jsonb) from cells where zg is not null),
  'st', (select coalesce(jsonb_agg(jsonb_build_array(sid, id, round(x::numeric, 2), round(y::numeric, 2), round(a::numeric, 4), round(b::numeric, 6), round(sw::numeric, 2))), '[]'::jsonb) from sab),
  'pr', (select coalesce(jsonb_agg(jsonb_build_array(sid, d, kind, ob, round(px::numeric, 2), round(py::numeric, 2), round(zg::numeric, 3), round(a::numeric, 4), round(b::numeric, 6))), '[]'::jsonb) from pr))
$function$;

create or replace function public.fn_mf_grading_cost_eval(p_prep jsonb, p_cp jsonb, p_shift double precision, p_floors jsonb, p_cfg jsonb, p_with_ramps boolean default true)
 returns jsonb
 language sql
 immutable
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
-- Earthwork plus retaining wall cost of one court and floor setting, ESTIMATED to rank settings in fn_mf_court_drive_tie
-- (not a takeoff: the app's grading plan, render3d gradeSite and planTakeoff, draws and prices the real quantities). p_prep
-- from fn_mf_grading_cost_prep; p_cp the court plane, moved p_shift ft; p_floors {building ordinal: floor ft}; p_with_ramps
-- false prices the paving as the plain court (the plan before the drive ramps).
-- Cut and fill on the prep grid. Walls at each station: facing another graded surface (paving, a footprint) at the first
-- probe that reaches it, the step less what a cut_slope_h_per_v:1 slope takes across the gap, half counted (either side
-- may find the other); facing open ground or the parcel line, the least wall that lets that slope meet the ground at a
-- probe. A step within curb_face_ft at the first probe is a curb, not a wall. Rates: earthwork_per_cy ($12 per cu yd, the
-- app's planTakeoff excavation rate) and wall_per_sf ($45 per sq ft of face, the app's wall rate).
with k as (select (p_cp->>'z0_ft')::float8 + coalesce(p_shift, 0) z0, (p_cp->>'dzdx')::float8 a, (p_cp->>'dzdy')::float8 bb,
                  (p_cp->>'x0')::float8 x0, (p_cp->>'y0')::float8 y0, coalesce((p_prep->>'sp')::float8, 6.5) sp,
                  coalesce((p_cfg->>'cut_slope_h_per_v')::float8, 3) hv, coalesce((p_cfg->>'curb_face_ft')::float8, 0.5) curb),
c as (select case when (e->>0)::int = 0 then case when p_with_ramps then (e->>4)::float8 else 0 end + case when p_with_ramps then (e->>5)::float8 else 1 end * (k.z0 + k.a * ((e->>1)::float8 - k.x0) + k.bb * ((e->>2)::float8 - k.y0))
                  else (p_floors->>(e->>0))::float8 end zf, (e->>3)::float8 zg
      from jsonb_array_elements(p_prep->'cells') e, k),
ew as (select coalesce(sum(greatest(zg - zf, 0)), 0) * max(k.sp)^2 / 27 cut_cy, coalesce(sum(greatest(zf - zg, 0)), 0) * max(k.sp)^2 / 27 fill_cy
       from c, k where zg is not null and zf is not null),
st as (select (e->>0)::int sid, (e->>6)::float8 sw,
              case when (e->>1)::int = 0 then case when p_with_ramps then (e->>4)::float8 else 0 end + case when p_with_ramps then (e->>5)::float8 else 1 end * (k.z0 + k.a * ((e->>2)::float8 - k.x0) + k.bb * ((e->>3)::float8 - k.y0))
                   else (p_floors->>(e->>1))::float8 end z_in
       from jsonb_array_elements(p_prep->'st') e, k),
pr as (select (e->>0)::int sid, (e->>1)::float8 d, (e->>2)::int kind,
              case (e->>2)::int when 1 then case when p_with_ramps then (e->>7)::float8 else 0 end + case when p_with_ramps then (e->>8)::float8 else 1 end * (k.z0 + k.a * ((e->>4)::float8 - k.x0) + k.bb * ((e->>5)::float8 - k.y0))
                                when 2 then (p_floors->>(e->>3))::float8
                                else (e->>6)::float8 end zt
       from jsonb_array_elements(p_prep->'pr') e, k),
pz as (select st.sid, st.sw, st.z_in, pr.d, pr.kind, pr.zt, coalesce(min(pr.d) filter (where pr.kind > 0) over (partition by st.sid), 1e9) dstop
       from st join pr on pr.sid = st.sid where st.z_in is not null),
wh as (select pz.sid, max(pz.sw) sw,
              case when bool_or(pz.d = pz.dstop and pz.kind in (1, 2)) then
                     max(case when pz.d = pz.dstop and pz.kind in (1, 2) and pz.zt is not null then
                           case when pz.d <= 1.5 and abs(pz.z_in - pz.zt) <= k.curb then 0
                                else 0.5 * greatest(abs(pz.z_in - pz.zt) - case when pz.d <= 1.5 then 0 else pz.d / k.hv end, 0) end end)
                   else min(greatest(abs(pz.z_in - pz.zt) - case when pz.d <= 1.5 then 0 else pz.d / k.hv end, 0)) filter (where pz.zt is not null) end h
       from pz, k where pz.d <= pz.dstop group by pz.sid),
walls as (select coalesce(sum(h * sw) filter (where h > k.curb / 2), 0) face_sf, count(*) filter (where h > k.curb / 2) stations, coalesce(max(h), 0) h_max from wh, k)
select jsonb_build_object('cut_cy', round(ew.cut_cy::numeric), 'fill_cy', round(ew.fill_cy::numeric), 'wall_face_sf', round(walls.face_sf::numeric),
  'wall_stations', walls.stations, 'wall_max_ft', round(walls.h_max::numeric, 1),
  'cost_est', round(((ew.cut_cy + ew.fill_cy) * coalesce((p_cfg->>'earthwork_per_cy')::float8, 12) + walls.face_sf * coalesce((p_cfg->>'wall_per_sf')::float8, 45))::numeric))
from ew, walls
$function$;

create or replace function public.fn_mf_court_drive_keeps(p_graded jsonb, p_guard jsonb)
 returns jsonb
 language sql
 immutable
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
-- Whether a plan graded with the court moved (fn_mf_court_drive_tie) keeps what today's grading of the same plan has
-- (p_guard, from that grading): every accessible entrance (unreachable_entries not more), every structure whose primary
-- entrance was within the climb limit still within it, and no more floor area without homes, in total and for each
-- building (nonunit_sf, buried_wall_ft). Homes: fn_mf_entry_grading_core does not place homes; it passes metrics.units and
-- buildings[].units through. The homes the unit program can place are lost only through non-unit area (a buried wall
-- strip one home deep), so the non-unit area and the buried wall are the guard; the units placed (sum of buildings[].units)
-- are compared too, but through the core they cannot differ. Returns {ok, fails: [...]}.
with f as (
  select 'not graded' why where p_graded#>>'{entry_grading,status}' is distinct from 'graded'
  union all select 'an accessible entrance lost' where coalesce((p_graded#>>'{entry_grading,unreachable_entries}')::int, 0) > coalesce((p_guard->>'unreachable')::int, 0)
  union all select 'more non-unit floor area' where coalesce((p_graded#>>'{metrics,nonunit_gsf}')::float8, 0) > coalesce((p_guard->>'nonunit_gsf')::float8, 0) + 0.5
  union all select 'units placed changed' where (select coalesce(sum((b->>'units')::numeric), 0) from jsonb_array_elements(coalesce(p_graded->'buildings', '[]'::jsonb)) b)
                                                  is distinct from (p_guard->>'units')::numeric
  union all select 'building ' || g.o || ': more non-unit area or buried wall'
    from jsonb_array_elements(coalesce(p_guard->'buildings', '[]'::jsonb)) with ordinality g(b0, o)
    where coalesce(((p_graded->'buildings'->(g.o::int - 1))->>'nonunit_sf')::float8, 0) > coalesce((g.b0->>'nonunit_sf')::float8, 0) + 0.5
       or coalesce(((p_graded->'buildings'->(g.o::int - 1))->>'buried_wall_ft')::float8, 0) > coalesce((g.b0->>'buried_wall_ft')::float8, 0) + 0.5
  union all select 'structure ' || c.sg || ': entrance no longer within the climb limit'
    from jsonb_array_elements_text(coalesce(p_guard->'climb_ok_groups', '[]'::jsonb)) c(sg)
    where not exists (select 1 from jsonb_array_elements(coalesce(p_graded->'buildings', '[]'::jsonb)) b1
                      where (b1->>'entry_primary')::boolean and b1->>'structure_group' = c.sg and (b1->>'entry_climb_ok')::boolean))
select jsonb_build_object('ok', not exists (select 1 from f), 'fails', coalesce((select jsonb_agg(why) from f), '[]'::jsonb))
$function$;

create or replace function public.fn_mf_court_drive_tie(p_ogc_fid integer, p_plan jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
-- A court and its floors set so the drive meets the street (owner 2026-12-11, 5525 Mt View Rd: lower the court so its drive
-- meets the street at 12% or less; "write a handoff" for the engine fix). Called by fn_mf_apply_entry_grading in place of
-- fn_mf_entry_grading. Off (training.ai_config mf_court_drive_tie.on false, or guc mf.court_drive_tie = 'off'): exactly
-- fn_mf_entry_grading(p_ogc_fid, p_plan).
-- On: the plan is graded as today; then for each drive that crosses the parcel line within street_max_ft of a mapped public
-- street (TIGER, public.transport_line_2274) the drive from the parcel line to the court is a ramp (a parking terrace of
-- kind drive_ramp, radius 0, at the ground on the parcel line, blending to the court plane over the drive up to the first
-- other paving: the rule fn_mf_terrace_z and the app's terracedPlane already follow). Where that ramp is steeper than
-- drive_grade_max (STREET_STANDARDS.driveMaxGrade in the app, 12%) the court is moved, as a whole (its fit and 4% cap kept),
-- and the floors that take their level from it move with it (fn_mf_entry_grading_core with the shift). The least move that
-- meets the limit is graded first; then, while time and core calls remain, settings the estimate prices lower (the least
-- move plus extra_move_ft, each with the floors of structures that do not open onto the court kept or moved by a share of
-- the move, untied_floor_share). A setting is kept only if it keeps every accessible entrance, every entrance within the
-- climb limit and all floor area for homes (fn_mf_court_drive_keeps). The estimate's geometry is found once per search
-- (fn_mf_grading_cost_prep) and each setting priced by arithmetic (fn_mf_grading_cost_eval).
-- Time: the search never starts a core call that would end past time_budget_ms after it began (the first, least-move call
-- excepted) or past statement_share of the statement's own timeout (no exception); a timeout inside the search returns
-- today's grading with status 'timeout'. Out of time or no setting kept: today's grading, with the reason. No setting within
-- court_move_max_ft: today's grading with status 'shortfall' naming the grade needed and the drive length.
-- Reports entry_grading.court_drive_tie in every case when on. Keys the app reads are unchanged: buildings[].pad_elevation_ft,
-- entry_grading.court_plane_pts_2274, entry_grading.parking_terraces.
declare
  cfg jsonb := (select value from training.ai_config where key = 'mf_court_drive_tie');
  on_ boolean;
  t0 timestamptz := clock_timestamp(); t1 timestamptz; hard_at timestamptz; soft_at timestamptz; stmt_ms float8; core_ms float8 := 0;
  plan0 jsonb; r jsonb; rc jsonb; best jsonb; best_c jsonb; info jsonb; ckey text; hit jsonb; base_terr jsonb; gd jsonb; kp jsonb; prep jsonb;
  pg geometry; tr raster; cp jsonb; cpc jsonb; shift0 float8; lim float8; curb float8; smax float8; sstep float8; budget float8; share float8;
  street_ft float8; ramp_max float8; ramp_min float8; maxcore int; ncore int := 0; only_move boolean;
  mouths jsonb := '[]'::jsonb; ramps jsonb := '[]'::jsonb; m record; mc geometry; rp geometry; oth geometry; st record;
  zline float8; L float8; dz0 float8; g0 float8; g1 float8; gx float8; dir float8; s_need float8; i int;
  untied text[]; shares float8[]; extra float8[]; cands jsonb; cand jsonb; offs jsonb; cost0 jsonb; tried jsonb := '[]'::jsonb; stop_why text;
begin
  on_ := coalesce(nullif(current_setting('mf.court_drive_tie', true), ''),
                  case when coalesce((cfg->>'on')::boolean, false) then 'on' else 'off' end) = 'on';
  if not on_ or p_plan is null or p_plan ? 'error' then return public.fn_mf_entry_grading(p_ogc_fid, p_plan); end if;
  -- time: this search's own budget, and a share of the statement's timeout (anon and authenticated: 20 s on live)
  budget := coalesce((cfg->>'time_budget_ms')::float8, 4000); share := coalesce((cfg->>'statement_share')::float8, 0.6);
  stmt_ms := coalesce((select s.setting::float8 from pg_settings s where s.name = 'statement_timeout'), 0);
  hard_at := case when stmt_ms > 0 then statement_timestamp() + make_interval(secs => stmt_ms * share / 1000) else 'infinity'::timestamptz end;
  soft_at := t0 + make_interval(secs => budget / 1000);
  -- a plan coming back through here (the terrace plan, a leveling pass) carries the last pass's drive ramps and floor
  -- offsets: they are derived again from the plan as it is now
  plan0 := p_plan - 'court_floor_offsets';
  if jsonb_typeof(plan0->'parking_terraces') = 'array' then
    base_terr := (select coalesce(jsonb_agg(x.t order by x.o), '[]'::jsonb) from jsonb_array_elements(plan0->'parking_terraces') with ordinality x(t, o)
                  where x.t->>'kind' is distinct from 'drive_ramp');
    plan0 := case when jsonb_array_length(base_terr) = 0 then plan0 - 'parking_terraces' else plan0 || jsonb_build_object('parking_terraces', base_terr) end;
  end if;
  base_terr := case when jsonb_typeof(plan0->'parking_terraces') = 'array' then plan0->'parking_terraces' else '[]'::jsonb end;
  -- the same layout already set in this request (each request is one transaction): the key is everything the core reads
  -- (the paving, each footprint with its stories, the terraces, both parameter rows), so a hit is graded exactly as the
  -- setting was checked; it is checked again all the same (no extra core call), and a failed check searches afresh
  ckey := md5(p_ogc_fid::text
    || coalesce((select jsonb_agg(x->'geom_2274') from jsonb_array_elements(coalesce(plan0->'drives', '[]'::jsonb)) x)::text, '')
    || coalesce((select jsonb_agg(x->'geom_2274') from jsonb_array_elements(coalesce(plan0#>'{parking,bays}', '[]'::jsonb)) x)::text, '')
    || coalesce((select jsonb_agg(jsonb_build_array(x->'geom_2274', x->'residential_levels', x->'stories', x->'floors'))
                 from jsonb_array_elements(coalesce(plan0->'buildings', '[]'::jsonb)) x)::text, '')
    || base_terr::text || coalesce(cfg::text, '') || coalesce((select value::text from training.ai_config where key = 'mf_entry_grading'), ''));
  hit := nullif(current_setting('mf.court_drive_tie_cache', true), '')::jsonb -> ckey;
  if hit ? 'shift_ft' then
    begin
      rc := public.fn_mf_entry_grading_core(p_ogc_fid, plan0 || jsonb_build_object('parking_terraces', base_terr || (hit->'ramps'),
              'court_floor_offsets', hit->'offsets'), (hit->>'shift_ft')::float8);
      -- the units placed are compared with this pass's input, not the first pass's: the unit program
      -- (fn_mf_unit_program_feedback) runs between passes and may change buildings[].units, which the core passes through
      kp := public.fn_mf_court_drive_keeps(rc, (hit->'guard') || jsonb_build_object('units',
              (select coalesce(sum((b->>'units')::numeric), 0) from jsonb_array_elements(coalesce(plan0->'buildings', '[]'::jsonb)) b)));
      if (kp->>'ok')::boolean
         and (select max((public.fn_mf_drive_ramp_grade(st_geomfromewkt(x->>'ramp_ewkt'), st_setsrid(st_makepoint((x->>'x')::float8, (x->>'y')::float8), 2274),
                rc#>'{entry_grading,court_plane}', 0, hit->'ramps')->>'max')::float8)
              from jsonb_array_elements(hit->'info'->'mouths') x where x->>'ramp_ewkt' is not null) <= coalesce((cfg->>'drive_grade_max')::float8, 0.12) + 1e-9 then
        return (rc - 'court_floor_offsets') || jsonb_build_object('entry_grading', (rc->'entry_grading')
          || coalesce(hit->'shift_reason', '{}'::jsonb)
          || jsonb_build_object('court_drive_tie', (hit->'info') || jsonb_build_object('reused', true, 'ms', round((extract(epoch from clock_timestamp() - t0) * 1000)::numeric))));
      end if;
    exception when query_canceled then
      if sqlerrm not ilike '%statement timeout%' then raise; end if;
      -- out of time on the reuse: today's grading would not fit either; give the plan back ungraded by this step, as the
      -- gate does on any error
      return p_plan || jsonb_build_object('entry_grading', coalesce(p_plan->'entry_grading', '{}'::jsonb) || jsonb_build_object('court_drive_tie',
        jsonb_build_object('status', 'timeout', 'reason', 'statement timeout while reusing the setting chosen earlier in this request')));
    when others then
      null; -- the reuse failed: search afresh below
    end;
  end if;
  t1 := clock_timestamp();
  r := public.fn_mf_entry_grading(p_ogc_fid, plan0);
  core_ms := extract(epoch from clock_timestamp() - t1) * 1000;
  begin
    if r is null or r ? 'error' or r#>>'{entry_grading,status}' is distinct from 'graded' then return r; end if;
    lim := coalesce((cfg->>'drive_grade_max')::float8, 0.12); curb := coalesce((cfg->>'curb_face_ft')::float8, 0.5);
    smax := coalesce((cfg->>'court_move_max_ft')::float8, 12); sstep := coalesce((cfg->>'court_move_step_ft')::float8, 0.5);
    street_ft := coalesce((cfg->>'street_max_ft')::float8, 100); ramp_max := coalesce((cfg->>'ramp_max_ft')::float8, 250);
    ramp_min := coalesce((cfg->>'ramp_min_ft')::float8, 20); maxcore := coalesce((cfg->>'max_core_calls')::int, 3);
    only_move := coalesce((cfg->>'only_when_court_moves')::boolean, true);
    extra := coalesce((select array_agg(e::float8) from jsonb_array_elements_text(cfg->'extra_move_ft') e), array[0, 1, 2]::float8[]);
    cp := r#>'{entry_grading,court_plane}'; shift0 := coalesce((r#>>'{entry_grading,court_shift_ft}')::float8, 0);
    info := jsonb_build_object('drive_grade_max', lim, 'source', 'fn_mf_court_drive_tie (owner 2026-12-11)');
    if jsonb_array_length(base_terr) > 0 then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
        'status', 'not_tried', 'reason', 'the plan has parking terraces at building levels; moving the court would change their ramps')));
    end if;
    select st_setsrid(pp.geom_2274, 2274) into pg from public.parcels pp where pp.ogc_fid = p_ogc_fid;
    select pt.rast into tr from public.parcel_topo pt where pt.ogc_fid = p_ogc_fid;
    if pg is null or tr is null or cp is null then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object('status', 'no terrain')));
    end if;
    -- the drive mouths: a drive crossing the parcel line, with a mapped public street within street_max_ft of the crossing
    for m in select x.o, st_setsrid(public.fn_try_geojson_2274(x.d->'geom_2274'), 2274) g
             from jsonb_array_elements(coalesce(r->'drives', '[]'::jsonb)) with ordinality x(d, o)
             where public.fn_try_geojson_2274(x.d->'geom_2274') is not null loop
      if not st_dwithin(m.g, st_boundary(pg), 2) then continue; end if;
      mc := st_centroid(st_intersection(st_boundary(m.g), st_buffer(st_boundary(pg), 2)));
      select s.name, st_distance(st_setsrid(s.geom_2274, 2274), mc) d into st
        from public.transport_line_2274 s
        where s.mtfcc = any (coalesce((select array_agg(e) from jsonb_array_elements_text(cfg->'street_mtfcc') e), array['S1100','S1200','S1400','S1630','S1640','S1730']))
          and st_dwithin(st_setsrid(s.geom_2274, 2274), mc, street_ft)
        order by st_distance(st_setsrid(s.geom_2274, 2274), mc) limit 1;
      if not found then continue; end if;
      zline := st_value(tr, 1, st_closestpoint(st_boundary(pg), mc), true, 'bilinear');
      if zline is null then continue; end if;
      oth := (select st_union(z.gg) from (
                select st_setsrid(public.fn_try_geojson_2274(x.d->'geom_2274'), 2274) gg from jsonb_array_elements(coalesce(r->'drives', '[]'::jsonb)) with ordinality x(d, o) where x.o <> m.o
                union all select st_setsrid(public.fn_try_geojson_2274(x.d->'geom_2274'), 2274) from jsonb_array_elements(coalesce(r#>'{parking,bays}', '[]'::jsonb)) x(d)) z where z.gg is not null);
      L := least(coalesce(st_distance(mc, oth), ramp_max), ramp_max);
      rp := (select q.g from (select (st_dump(st_collectionextract(st_intersection(m.g, st_buffer(mc, L)), 3))).geom g) q order by st_distance(q.g, mc), st_area(q.g) desc limit 1);
      dz0 := (cp->>'z0_ft')::float8 + (cp->>'dzdx')::float8 * (st_x(mc) - (cp->>'x0')::float8) + (cp->>'dzdy')::float8 * (st_y(mc) - (cp->>'y0')::float8) - zline;
      mouths := mouths || jsonb_build_object('drive', m.o, 'street', st.name, 'street_ft', round(st.d::numeric, 1), 'x', round(st_x(mc)::numeric, 2), 'y', round(st_y(mc)::numeric, 2),
        'z_line_ft', round(zline::numeric, 2), 'step_ft', round(dz0::numeric, 2), 'length_ft', round(L::numeric, 1), 'ramp_ewkt', st_asewkt(st_snaptogrid(rp, 0.1)));
      if rp is not null then
        ramps := ramps || jsonb_build_object('x', round(st_x(mc)::numeric, 2), 'y', round(st_y(mc)::numeric, 2), 'z_ft', round(zline::numeric, 2), 'r_ft', 0,
          'ramp_ft', round(L::numeric, 1), 'kind', 'drive_ramp', 'street', st.name,
          'ramp_ewkt', st_asewkt(st_snaptogrid(rp, 0.1)), 'ramp_geom_2274', st_asgeojson(rp, 1)::jsonb);
      end if;
    end loop;
    if jsonb_array_length(mouths) = 0 then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object('status', 'no_street_mouth')));
    end if;
    info := info || jsonb_build_object('mouths', mouths);
    if not exists (select 1 from jsonb_array_elements(mouths) x where abs((x->>'step_ft')::float8) > curb) then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
        'status', 'met', 'reason', 'the court meets the street within a curb face at every drive mouth')));
    end if;
    if exists (select 1 from jsonb_array_elements(mouths) x where (x->>'length_ft')::float8 < ramp_min and abs((x->>'step_ft')::float8) > curb) then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
        'status', 'shortfall', 'reason', 'other paving starts within ' || ramp_min || ' ft of the drive mouth: no length to ramp the drive')));
    end if;
    -- the steepest drive with the court where it is, and with the court moved as far as allowed, toward the street
    g0 := (select max((public.fn_mf_drive_ramp_grade(st_geomfromewkt(x->>'ramp_ewkt'), st_setsrid(st_makepoint((x->>'x')::float8, (x->>'y')::float8), 2274), cp, 0, ramps)->>'max')::float8)
           from jsonb_array_elements(mouths) x where x->>'ramp_ewkt' is not null);
    if g0 is null then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
        'status', 'shortfall', 'reason', 'no drive ramp could be drawn at the mouth')));
    end if;
    info := info || jsonb_build_object('grade_pct_before', round((g0 * 100)::numeric, 1));
    if g0 <= lim and only_move then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
        'status', 'met_by_drive', 'reason', 'a drive from the street to the court as it is stays within the limit; nothing moved')));
    end if;
    dir := case when (select (x->>'step_ft')::float8 from jsonb_array_elements(mouths) x order by abs((x->>'step_ft')::float8) desc limit 1) > 0 then -1 else 1 end;
    if g0 <= lim then
      s_need := 0;
    else
      g1 := (select max((public.fn_mf_drive_ramp_grade(st_geomfromewkt(x->>'ramp_ewkt'), st_setsrid(st_makepoint((x->>'x')::float8, (x->>'y')::float8), 2274), cp, dir * smax, ramps)->>'max')::float8)
             from jsonb_array_elements(mouths) x where x->>'ramp_ewkt' is not null);
      if g1 > lim then
        return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
          'status', 'shortfall', 'needed_grade_pct', round((g0 * 100)::numeric, 1), 'drive_length_ft', (select min((x->>'length_ft')::float8) from jsonb_array_elements(mouths) x),
          'grade_pct_at_most_move', round((g1 * 100)::numeric, 1), 'court_move_max_ft', smax,
          'reason', 'no court within ' || smax || ' ft of its fit gives a drive within ' || round((lim * 100)::numeric) || '%; elevations left as they were')));
      end if;
      -- the least move (the grade is near linear in the move), on the step, checked
      s_need := dir * ceil(((g0 - lim) / nullif(g0 - g1, 0) * smax) / sstep) * sstep;
      for i in 1 .. 6 loop
        gx := (select max((public.fn_mf_drive_ramp_grade(st_geomfromewkt(x->>'ramp_ewkt'), st_setsrid(st_makepoint((x->>'x')::float8, (x->>'y')::float8), 2274), cp, s_need, ramps)->>'max')::float8)
               from jsonb_array_elements(mouths) x where x->>'ramp_ewkt' is not null);
        exit when gx <= lim or abs(s_need) >= smax;
        s_need := s_need + dir * sstep;
      end loop;
    end if;
    -- what today's grading keeps, for the checks
    gd := jsonb_build_object('unreachable', coalesce((r#>>'{entry_grading,unreachable_entries}')::int, 0),
      'nonunit_gsf', coalesce((r#>>'{metrics,nonunit_gsf}')::float8, 0),
      'units', (select coalesce(sum((b->>'units')::numeric), 0) from jsonb_array_elements(coalesce(r->'buildings', '[]'::jsonb)) b),
      'buildings', (select coalesce(jsonb_agg(jsonb_build_object('nonunit_sf', b->'nonunit_sf', 'buried_wall_ft', b->'buried_wall_ft') order by o), '[]'::jsonb)
                    from jsonb_array_elements(coalesce(r->'buildings', '[]'::jsonb)) with ordinality w(b, o)),
      'climb_ok_groups', (select coalesce(jsonb_agg(distinct b->>'structure_group'), '[]'::jsonb) from jsonb_array_elements(coalesce(r->'buildings', '[]'::jsonb)) b
                          where (b->>'entry_primary')::boolean and (b->>'entry_climb_ok')::boolean));
    -- structures none of whose bars opens onto the court keep their floor, or move by a share of the court's move
    untied := (select array_agg(q.sg) from (select y->>'structure_group' sg from jsonb_array_elements(r->'buildings') y where y ? 'structure_group'
               group by 1 having not bool_or(coalesce((y->>'entry_tied')::boolean, false))) q);
    shares := case when untied is null then array[0]::float8[]
                   else coalesce((select array_agg(e::float8) from jsonb_array_elements_text(cfg->'untied_floor_share') e), array[0, 0.5, 1]::float8[]) end;
    -- not started when the statement could not also fit one grading after it (the estimate takes about as long as a core call)
    if clock_timestamp() + make_interval(secs => core_ms * 3 / 1000) > hard_at then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
        'status', 'out_of_time', 'court_move_needed_ft', s_need, 'core_calls', 0, 'stopped_by', 'statement_timeout_share',
        'ms', round((extract(epoch from clock_timestamp() - t0) * 1000)::numeric),
        'reason', 'the request had no time left for one grading with the court moved; elevations left as they were')));
    end if;
    -- every candidate priced by the estimate: its geometry found once (with the drive ramps), then arithmetic per setting
    prep := public.fn_mf_grading_cost_prep(p_ogc_fid, r, ramps, cfg);
    cost0 := public.fn_mf_grading_cost_eval(prep, cp, 0,
               (select coalesce(jsonb_object_agg(o::text, (y->>'pad_elevation_ft')::float8), '{}'::jsonb) from jsonb_array_elements(r->'buildings') with ordinality w(y, o) where y ? 'pad_elevation_ft'), cfg, false);
    select coalesce(jsonb_agg(jsonb_build_object('s', z.sv, 'k', z.kv, 'est', z.est) order by z.first desc, (z.est->>'cost_est')::float8, abs(z.sv), z.kv), '[]'::jsonb) into cands
    from (select q.sv, q.kv, q.est, (q.sv = s_need and q.kv = min(q.kv) filter (where q.sv = s_need and q.rk = 1) over ()) first
          from (select q0.*, rank() over (partition by q0.sv order by (q0.est->>'cost_est')::float8, q0.kv) rk
                from (select q1.sv, q1.kv, public.fn_mf_grading_cost_eval(prep, cp, q1.sv, (select coalesce(jsonb_object_agg(o::text, (y->>'pad_elevation_ft')::float8
                               + case when y->>'structure_group' = any (coalesce(untied, array[]::text[])) then q1.kv * q1.sv else q1.sv end), '{}'::jsonb)
                             from jsonb_array_elements(r->'buildings') with ordinality w(y, o) where y ? 'pad_elevation_ft'), cfg) est
                      from (select s_need + dir * e sv, k kv from unnest(extra) e, unnest(shares) k where abs(s_need + dir * e) <= smax) q1) q0) q) z;
    -- the least move first (at its cheapest share), always graded unless the statement itself is out of time; then cheaper
    -- settings while time and core calls remain. Kept: the cheapest graded setting that keeps everything (fn_mf_court_drive_keeps)
    -- with the drive within the limit on the court as graded.
    for cand in select c from jsonb_array_elements(cands) c loop
      if ncore >= maxcore then stop_why := 'max_core_calls'; exit; end if;
      if best_c is not null and (cand->'est'->>'cost_est')::float8 >= (best_c->'est'->>'cost_est')::float8 then continue; end if;
      if clock_timestamp() + make_interval(secs => core_ms * 1.5 / 1000) > hard_at then stop_why := 'statement_timeout_share'; exit; end if;
      if ncore > 0 and clock_timestamp() + make_interval(secs => core_ms * 1.5 / 1000) > soft_at then stop_why := 'time_budget_ms'; exit; end if;
      offs := coalesce((select jsonb_object_agg(u, (cand->>'k')::float8 * (cand->>'s')::float8) from unnest(untied) u where (cand->>'k')::float8 <> 0), '{}'::jsonb);
      rc := public.fn_mf_entry_grading_core(p_ogc_fid, plan0 || jsonb_build_object('parking_terraces', ramps, 'court_floor_offsets', offs), shift0 + (cand->>'s')::float8);
      ncore := ncore + 1;
      cpc := rc#>'{entry_grading,court_plane}';
      kp := public.fn_mf_court_drive_keeps(rc, gd);
      gx := (select max((public.fn_mf_drive_ramp_grade(st_geomfromewkt(x->>'ramp_ewkt'), st_setsrid(st_makepoint((x->>'x')::float8, (x->>'y')::float8), 2274), cpc, 0, ramps)->>'max')::float8)
             from jsonb_array_elements(mouths) x where x->>'ramp_ewkt' is not null);
      if gx > lim + 1e-9 then kp := jsonb_build_object('ok', false, 'fails', (kp->'fails') || to_jsonb('drive ' || round((gx * 100)::numeric, 1) || '% on the court as graded')); end if;
      tried := tried || jsonb_build_object('court_moved_ft', (cand->>'s')::float8, 'untied_floor_share', (cand->>'k')::float8, 'cost_est', cand->'est'->'cost_est',
        'kept', (kp->>'ok')::boolean, 'fails', kp->'fails', 'grade_pct', round((gx * 100)::numeric, 1));
      if (kp->>'ok')::boolean then best := rc; best_c := cand || jsonb_build_object('grade', gx); end if;
    end loop;
    if best is null then
      return r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_drive_tie', info || jsonb_build_object(
        'status', case when ncore = 0 then 'out_of_time' else 'no_feasible_setting' end, 'court_move_needed_ft', s_need, 'tried', tried, 'core_calls', ncore,
        'stopped_by', stop_why, 'ms', round((extract(epoch from clock_timestamp() - t0) * 1000)::numeric),
        'reason', case when ncore = 0 then 'the request had no time left for one grading with the court moved; elevations left as they were'
                       else 'every setting graded loses an accessible entrance, an entrance within the climb limit or floor area for homes; elevations left as they were' end)));
    end if;
    info := info || jsonb_build_object('status', 'set', 'court_moved_ft', (best_c->>'s')::float8, 'untied_floor_share', (best_c->>'k')::float8,
      'grade_pct_after', round(((best_c->>'grade')::float8 * 100)::numeric, 1),
      'floors', (select jsonb_agg(jsonb_build_object('building', o, 'structure_group', b0->'structure_group', 'before_ft', b0->'pad_elevation_ft', 'after_ft', b1->'pad_elevation_ft',
                   'climb_before_ft', b0->'entry_climb_ft', 'climb_after_ft', b1->'entry_climb_ft') order by o)
                 from jsonb_array_elements(r->'buildings') with ordinality w0(b0, o) join jsonb_array_elements(best->'buildings') with ordinality w1(b1, o1) on o1 = o),
      'cost_est_before', cost0, 'cost_est_after', best_c->'est',
      'tried', tried, 'candidates', jsonb_array_length(cands), 'core_calls', ncore, 'stopped_by', stop_why,
      'ms', round((extract(epoch from clock_timestamp() - t0) * 1000)::numeric),
      'rule', 'the drive from the parcel line to the court at no more than ' || round((lim * 100)::numeric) || '%: the court moved as a whole and the floors that open onto it with it; the least move graded first, a cheaper setting kept only if it keeps every home, accessible entrance and entrance within the climb limit');
    perform set_config('mf.court_drive_tie_cache', (coalesce(nullif(current_setting('mf.court_drive_tie_cache', true), '')::jsonb, '{}'::jsonb)
      || jsonb_build_object(ckey, jsonb_build_object('shift_ft', shift0 + (best_c->>'s')::float8, 'ramps', ramps,
           'offsets', coalesce((select jsonb_object_agg(u, (best_c->>'k')::float8 * (best_c->>'s')::float8) from unnest(untied) u
                                where (best_c->>'k')::float8 <> 0), '{}'::jsonb), 'guard', gd, 'info', info,
           'shift_reason', case when r#>'{entry_grading,court_shift_reason}' is not null then jsonb_build_object('court_shift_reason', r#>'{entry_grading,court_shift_reason}') end)))::text, true);
    return (best - 'court_floor_offsets') || jsonb_build_object('entry_grading', (best->'entry_grading')
      || case when r#>'{entry_grading,court_shift_reason}' is not null then jsonb_build_object('court_shift_reason', r#>'{entry_grading,court_shift_reason}') else '{}'::jsonb end
      || jsonb_build_object('court_drive_tie', info));
  exception when query_canceled then
    -- a statement timeout inside the search (the guards above should prevent it): today's grading, never a failed request.
    -- A cancel for any other reason (the client went away, an operator) is raised as before.
    if sqlerrm not ilike '%statement timeout%' then raise; end if;
    return r || jsonb_build_object('entry_grading', coalesce(r->'entry_grading', '{}'::jsonb) || jsonb_build_object('court_drive_tie', jsonb_build_object(
      'status', 'timeout', 'reason', 'statement timeout during the search; today''s grading returned', 'core_calls', ncore,
      'ms', round((extract(epoch from clock_timestamp() - t0) * 1000)::numeric))));
  when others then
    return r || jsonb_build_object('entry_grading', coalesce(r->'entry_grading', '{}'::jsonb) || jsonb_build_object('court_drive_tie', jsonb_build_object(
      'status', 'error', 'reason', left(sqlstate || ': ' || sqlerrm, 200))));
  end;
end $function$;

-- =====================================================================================================================
-- 3. Grants: called only from inside fn_mf_apply_entry_grading (SECURITY DEFINER, owner postgres)
-- =====================================================================================================================
revoke all on function public.fn_mf_drive_ramp_grade(geometry, geometry, jsonb, double precision, jsonb) from public, anon, authenticated;
revoke all on function public.fn_mf_grading_cost_prep(integer, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fn_mf_grading_cost_eval(jsonb, jsonb, double precision, jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.fn_mf_court_drive_keeps(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fn_mf_court_drive_tie(integer, jsonb) from public, anon, authenticated;
grant execute on function public.fn_mf_drive_ramp_grade(geometry, geometry, jsonb, double precision, jsonb) to service_role;
grant execute on function public.fn_mf_grading_cost_prep(integer, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.fn_mf_grading_cost_eval(jsonb, jsonb, double precision, jsonb, jsonb, boolean) to service_role;
grant execute on function public.fn_mf_court_drive_keeps(jsonb, jsonb) to service_role;
grant execute on function public.fn_mf_court_drive_tie(integer, jsonb) to service_role;

-- =====================================================================================================================
-- 4. The patches, checked: md5 of each live source, every anchor with its occurrence count, the md5 after, and the
--    output with the switch off identical as text to the output before, then the switch on for this transaction only.
-- =====================================================================================================================
do $patch$
declare
  src text; i int; c int; t0 timestamptz;
  ca text[] := array[
    $a1$tr raster; terr jsonb; zps float8[];
begin
$a1$,
    $a2$  select array_agg(public.fn_mf_terrace_z(u.x, u.y, mz + a * (u.x - mx) + b * (u.y - my), terr) order by u.o) into zps from unnest(xs, ys) with ordinality u(x, y, o);
$a2$,
    $a3$near := st_closestpoint(pav, bg);$a3$,
    $a4$      from unnest(cl, zts, zms) with ordinality u(cid, zt, zm, ord)) z;
  end if;
$a4$];
  cb text[] := array[
    $b1$tr raster; terr jsonb; zps float8[]; rampu geometry; pav_court geometry;
begin
$b1$,
    $b2$  select array_agg(public.fn_mf_terrace_z(u.x, u.y, mz + a * (u.x - mx) + b * (u.y - my), terr) order by u.o) into zps from unnest(xs, ys) with ordinality u(x, y, o);
  -- a drive ramp (fn_mf_court_drive_tie, training.ai_config mf_court_drive_tie: the drive from the street up or down to the
  -- court) is paving but not the court: no floor is set from it and no entrance arrives on it
  rampu := (select st_union(st_setsrid(st_geomfromewkt(t->>'ramp_ewkt'), 2274)) from jsonb_array_elements(case when jsonb_typeof(terr) = 'array' then terr else '[]'::jsonb end) t
            where t->>'kind' = 'drive_ramp' and t->>'ramp_ewkt' is not null);
  if rampu is not null then
    pav_court := st_difference(pav, st_buffer(rampu, 0.5));
    if pav_court is null or st_isempty(pav_court) then pav_court := null;
    elsif (select count(*) from unnest(xs, ys) u(x, y) where not st_intersects(rampu, st_setsrid(st_makepoint(u.x, u.y), 2274))) >= 3 then
      select array_agg(u.x order by u.o), array_agg(u.y order by u.o), array_agg(u.z order by u.o), array_agg(u.zp order by u.o) into xs, ys, zs, zps
        from unnest(xs, ys, zs, zps) with ordinality u(x, y, z, zp, o) where not st_intersects(rampu, st_setsrid(st_makepoint(u.x, u.y), 2274));
    end if;
  end if;
$b2$,
    $b3$near := st_closestpoint(coalesce(pav_court, pav), bg);$b3$,
    $b4$      from unnest(cl, zts, zms) with ordinality u(cid, zt, zm, ord)) z;
  end if;
  -- floors set with the court (fn_mf_court_drive_tie): a structure none of whose bars takes its floor from the paving may be
  -- moved by court_floor_offsets[its structure_group] ft; a bar that takes its floor from the paving follows the court itself
  if jsonb_typeof(p_plan->'court_floor_offsets') = 'object' and coalesce(array_length(gs, 1), 0) > 0 then
    for k0 in 1 .. array_length(gs, 1) loop
      if not exists (select 1 from unnest(cl, zts) w(wc, wz) where w.wc = cl[k0] and w.wz is not null) then
        fl[k0] := fl[k0] + coalesce((p_plan->'court_floor_offsets'->>(cl[k0]::text))::float8, 0);
      end if;
    end loop;
  end if;
$b4$];
  cn int[] := array[1,1,2,1];
  fids int[] := array[660125, 659461, 667574];
  plans jsonb[]; before jsonb[]; r1 jsonb; r2 jsonb; r3 jsonb; tie jsonb; b1 numeric; b2 numeric; ms numeric;
begin
  -- the three stored plans the checks run on (read-only rows written 2026-12-09 by the entry-grading work): 5525 Mt View Rd,
  -- 468 Ponder Pl, 2622 W Heiman St
  plans := array[
    (select plan from training.mf_entry_plan_scratch where fid = 660125 and tag = 'regrade_1209'),
    (select plan from training.mf_parking_fresh_out where fid = 659461 and which = 'app' order by made_at desc limit 1),
    (select plan from training.mf_entry_plan_scratch where fid = 667574 and tag = 'regrade_1209')];
  for i in 1 .. 3 loop
    if plans[i] is null then raise exception 'stored plan for % is missing: the checks below cannot run', fids[i]; end if;
  end loop;

  -- outputs before (the browser's gate: fn_mf_apply_entry_grading, today's source)
  before := array[]::jsonb[];
  for i in 1 .. 3 loop before := array_append(before, public.fn_mf_apply_entry_grading(fids[i], plans[i])); end loop;

  -- 4a. fn_mf_entry_grading_core: drive ramps are paving but not the court; floor offsets for structures off the court
  src := pg_get_functiondef('public.fn_mf_entry_grading_core(integer,jsonb,double precision)'::regprocedure);
  if md5(src) <> 'fa4b8ef389efcb74e8b1a77de1dc2171' then
    raise exception 'fn_mf_entry_grading_core changed since it was read: md5 % (reviewed against fa4b8ef389efcb74e8b1a77de1dc2171); read the new source first', md5(src);
  end if;
  if position('court_floor_offsets' in src) > 0 or position('drive_ramp' in src) > 0 then raise exception 'fn_mf_entry_grading_core already patched'; end if;
  for i in 1 .. 4 loop
    c := (length(src) - length(replace(src, ca[i], ''))) / length(ca[i]);
    if c <> cn[i] then raise exception 'fn_mf_entry_grading_core anchor C% found % times, expected %: %', i, c, cn[i], left(ca[i], 60); end if;
    src := replace(src, ca[i], cb[i]);
  end loop;
  execute src;
  if md5(pg_get_functiondef('public.fn_mf_entry_grading_core(integer,jsonb,double precision)'::regprocedure)) <> 'ff89248ccec4adb36002f4c14a9dc764' then
    raise exception 'fn_mf_entry_grading_core after the patch reads md5 %, expected ff89248ccec4adb36002f4c14a9dc764',
      md5(pg_get_functiondef('public.fn_mf_entry_grading_core(integer,jsonb,double precision)'::regprocedure));
  end if;

  -- 4b. fn_mf_apply_entry_grading: the gate calls fn_mf_court_drive_tie, which is fn_mf_entry_grading while off
  src := pg_get_functiondef('public.fn_mf_apply_entry_grading(integer,jsonb)'::regprocedure);
  if md5(src) <> '66ae20592fa6351c6a16ffee7c3f3e09' then
    raise exception 'fn_mf_apply_entry_grading changed since it was read: md5 % (reviewed against 66ae20592fa6351c6a16ffee7c3f3e09)', md5(src);
  end if;
  c := (length(src) - length(replace(src, $p1$  return public.fn_mf_entry_grading(p_ogc_fid, p_plan);
$p1$, ''))) / length($p1$  return public.fn_mf_entry_grading(p_ogc_fid, p_plan);
$p1$);
  if c <> 1 then raise exception 'fn_mf_apply_entry_grading anchor P1 found % times, expected 1', c; end if;
  src := replace(src, $p1$  return public.fn_mf_entry_grading(p_ogc_fid, p_plan);
$p1$, $q1$  return public.fn_mf_court_drive_tie(p_ogc_fid, p_plan);
$q1$);
  execute src;
  if md5(pg_get_functiondef('public.fn_mf_apply_entry_grading(integer,jsonb)'::regprocedure)) <> 'c39a29930d00efe16222c532dd9efbfd' then
    raise exception 'fn_mf_apply_entry_grading after the patch reads md5 %, expected c39a29930d00efe16222c532dd9efbfd',
      md5(pg_get_functiondef('public.fn_mf_apply_entry_grading(integer,jsonb)'::regprocedure));
  end if;

  -- 4c. off (the row as inserted): the same bytes as before on all three
  perform set_config('mf.court_drive_tie', '', true);
  for i in 1 .. 3 loop
    r1 := public.fn_mf_apply_entry_grading(fids[i], plans[i]);
    if r1::text is distinct from before[i]::text then
      raise exception 'switch off: fn_mf_apply_entry_grading on % differs from before (% characters before, % after)', fids[i], length(before[i]::text), length(r1::text);
    end if;
  end loop;

  -- 4d. on, for this transaction only
  perform set_config('mf.court_drive_tie', 'on', true);
  perform set_config('mf.court_drive_tie_cache', '', true);
  -- 468 Ponder Pl and 2622 W Heiman St: their drives already meet the street within the limit; nothing may move
  for i in 2 .. 3 loop
    t0 := clock_timestamp();
    r2 := public.fn_mf_apply_entry_grading(fids[i], plans[i]);
    tie := r2#>'{entry_grading,court_drive_tie}';
    if tie is null or tie->>'status' not in ('met', 'met_by_drive', 'no_street_mouth') then
      raise exception 'switch on, %: court_drive_tie %, expected met or met_by_drive', fids[i], coalesce(tie::text, 'missing');
    end if;
    if (r2->'buildings')::text is distinct from (before[i]->'buildings')::text
       or (r2#>'{entry_grading,court_plane_pts_2274}')::text is distinct from (before[i]#>'{entry_grading,court_plane_pts_2274}')::text then
      raise exception 'switch on, %: floors or court moved where the drive already met the street', fids[i];
    end if;
    raise notice 'on %: % (drive % %%) in % ms', fids[i], tie->>'status', tie->>'grade_pct_before', round(extract(epoch from clock_timestamp() - t0) * 1000);
  end loop;
  -- 5525 Mt View Rd: measured 2026-12-11 (local copy of the live sources and data): drive 20.1% on today's court; the court
  -- 8.5 ft lower, 11.9%; Building 1 620.5 to 612.0 ft; Building 2 kept at 641.6 ft; one core call; about 0.4 s locally
  t0 := clock_timestamp();
  r2 := public.fn_mf_apply_entry_grading(660125, plans[1]);
  ms := round(extract(epoch from clock_timestamp() - t0) * 1000);
  tie := r2#>'{entry_grading,court_drive_tie}';
  if tie is null or tie->>'status' <> 'set' then raise exception 'switch on, 660125: court_drive_tie %, expected set', coalesce(tie::text, 'missing'); end if;
  if (tie->>'grade_pct_after')::numeric > 12 then raise exception 'switch on, 660125: drive % %% after', tie->>'grade_pct_after'; end if;
  if (tie->>'court_moved_ft')::numeric >= 0 or (tie->>'court_moved_ft')::numeric < -8.5 then
    raise exception 'switch on, 660125: court moved % ft, expected a lowering of at most 8.5 ft', tie->>'court_moved_ft';
  end if;
  -- homes: the core passes the home counts through, so the guard is the floor area without homes (none today) and the
  -- units placed, both unchanged
  if (select sum((b->>'units')::numeric) from jsonb_array_elements(r2->'buildings') b) is distinct from (select sum((b->>'units')::numeric) from jsonb_array_elements(before[1]->'buildings') b)
     or coalesce((r2#>>'{metrics,nonunit_gsf}')::numeric, 0) > coalesce((before[1]#>>'{metrics,nonunit_gsf}')::numeric, 0)
     or exists (select 1 from jsonb_array_elements(r2->'buildings') b where coalesce((b->>'nonunit_sf')::numeric, 0) > 0) then
    raise exception 'switch on, 660125: homes or non-unit area changed (% / % sq ft non-unit)', before[1]#>>'{metrics,nonunit_gsf}', r2#>>'{metrics,nonunit_gsf}';
  end if;
  b1 := (r2#>>'{buildings,0,pad_elevation_ft}')::numeric; b2 := (r2#>>'{buildings,1,pad_elevation_ft}')::numeric;
  if b1 >= 620.5 or b1 < 611.5 then raise exception 'switch on, 660125: Building 1 floor % ft, expected about 612.0 ft', b1; end if;
  if b2 is distinct from (before[1]#>>'{buildings,1,pad_elevation_ft}')::numeric then raise exception 'switch on, 660125: Building 2 floor % ft, expected kept at % ft', b2, before[1]#>>'{buildings,1,pad_elevation_ft}'; end if;
  if not exists (select 1 from jsonb_array_elements(r2#>'{entry_grading,parking_terraces}') t where t->>'kind' = 'drive_ramp') then
    raise exception 'switch on, 660125: no drive ramp in entry_grading.parking_terraces';
  end if;
  if ms > 8000 then raise exception 'switch on, 660125: % ms; the plan request limit is 20 s', ms; end if;
  -- a second pass of the same layout in the request (the leveling pass): the setting is reused, one core call, same plan
  t0 := clock_timestamp();
  r3 := public.fn_mf_apply_entry_grading(660125, r2);
  if r3#>>'{entry_grading,court_drive_tie,reused}' is distinct from 'true'
     or (r3 - 'entry_grading')::text is distinct from (r2 - 'entry_grading')::text
     or ((r3->'entry_grading') - 'court_drive_tie')::text is distinct from ((r2->'entry_grading') - 'court_drive_tie')::text then
    raise exception 'switch on, 660125: the second pass did not reuse the setting or graded differently';
  end if;
  raise notice 'on 660125: court moved % ft, drive % %% -> % %%, floors % / % -> % / % ft, % core calls, % ms; second pass % ms', tie->>'court_moved_ft', tie->>'grade_pct_before',
    tie->>'grade_pct_after', before[1]#>>'{buildings,0,pad_elevation_ft}', before[1]#>>'{buildings,1,pad_elevation_ft}', b1, b2, tie->>'core_calls', ms,
    round(extract(epoch from clock_timestamp() - t0) * 1000);
  perform set_config('mf.court_drive_tie', '', true);
  perform set_config('mf.court_drive_tie_cache', '', true);
end $patch$;

-- After applying (the main session, in separate calls): tests.sql A1 (the md5s above), B1 (off: every output equal to its
--   BEFORE md5), B2 (on for one transaction, owner channel), C (as anon through PostgREST, cold path included), then record:
--   RELEASES.md row with the seven md5s, export the sources (E1). Turn on only after that, and only once the app checks in
--   proposal.md section 7 are planned; the gp-mtv branch does not merge.
