# ENG-C: a court and its floors set so the drive meets the street

Date: 2026-12-11. All work on the live project (okxrvetbzpoazrybhcqj) was read-only. Nothing was applied, created or
changed there. The checks ran as SELECTs on the owner channel, one call at a time. They used read-only calls of the live
`fn_mf_entry_grading_core` and `fn_mf_terrace_z`, and the new code's queries run as plain SELECTs.

Owner, 2026-12-11: asked that 5525 Mt View Rd's court be lowered so its drive meets the street at 12% or less ("Yes").
After the app-side attempt failed review, the owner chose "write a handoff": the engine fix.

Files:
- `proposal.sql`: the change. Apply it as one migration.
- `tests.sql`: the calls to run before and after, with the values measured before.
- This document.

## Review, 2026-12-11: not ready to apply (time). Addressed in the second revision below

The first review found the change right but too slow. Checked against live (read-only) and on a local copy:
- **What held:** md5s and anchors as stated; the migration compiled; off, the output was byte for byte today's; with the
  time limit lifted the search returned the claimed result (court -8.5 ft, drive 20.1% to 11.9%, floors 612.0 / 641.6 ft,
  homes 32, non-unit area 0, one `drive_ramp` terrace).
- **What blocked:**
  1. One `fn_mf_grading_cost_est` took 1,795 ms on live, about twice with the ramp. The search priced 1 + 9 settings before
     its first real grading (18 to 35 s), and the loop checked `time_budget_ms` (8 s) before its first core call. At Mt View
     it exited with `core_calls 0` and `no_feasible_setting`; the DO block's step 4d raised and the migration rolled back.
  2. Lifting the limit did not help: anon's `statement_timeout` is 20 s on live, and both the new function and the gate
     re-raised `query_canceled`, so with the parameter on, Mt View's plan request would have failed outright.
- **Open points:** the home check was vacuous; section 4's table used Building 2 moves of 2 and 4 ft, not the real shares;
  the reuse path keyed on geometry only and skipped the checks; 659461 and 667574 were not run locally.

## Second revision, 2026-12-11: what changed, and what was measured

**Where it stands.** Nothing is applied on live. `proposal.sql` was applied as one migration on a local copy and its DO
block passed on all three plans. With the parameter on, the whole gate at Mt View takes 0.3 to 0.4 s locally. On live it
should take about 1 to 1.5 s, worked out from its steps timed read-only on live. Off, the output is byte for byte today's.

**The local copy.** PostgreSQL 16 with PostGIS 3.4 (live is 15.8), `jit` off as on live. It holds:
- the live sources, byte for byte (core `fa4b8ef3...`, gate `66ae2059...`, `fn_mf_entry_grading` `43f5aca2...`,
  `fn_mf_terrace_z` `dc0f6784...`, `fn_try_geojson_2274` `b4b98fa6...`, the `mf_entry_grading` row `9bbf19d2...`);
- for 660125, 659461 and 667574, the parcel, the `parcel_topo` raster and the TIGER lines within 300 ft;
- the stored plans, copied read-only. The two new ones (659461, 667574) carry what the core reads: drives and bays
  (geometry), buildings, metrics, entry_grading and parking_terraces. Trailing zeros of numbers were lost in transfer;
  the values are equal.

**A correction to the draft's timing.** One core call at Mt View takes 202 ms on live (EXPLAIN ANALYZE), not 1.5 s.
The first review's local copy ran with `jit` on. Each query then paid about 1 s to compile, which is why the old estimate
took 17 s there and 1.0 s with `jit` off. The 1,795 ms for the old estimate on live stands.

**What changed in `proposal.sql`:**
1. **The estimate is found once and priced by arithmetic.**
   - The footprints, the paving and the drive ramp are the same for every setting. Only the court's height and the floors
     change.
   - `fn_mf_grading_cost_prep` finds the geometry once: 738 earthwork cells on a 6.5 ft grid, 128 wall stations every
     13 ft (they were every 6.5 ft), 8 probes each (they were 14). Each point keeps what its finished height depends on:
     the ramp blend is stored as two numbers, so no point calls `fn_mf_terrace_z` or parses the ramp.
   - `fn_mf_grading_cost_eval` prices one setting from that.
   - Live, read-only: the geometry plus ten settings priced takes 231 ms, against 1,795 ms for one setting before. Locally
     125 ms. The cell, station and probe counts on live are the same as locally.
   - Earthwork is unchanged to the cubic yard. Walls differ a little (coarser stations).
2. **The drive's grade parses the ramp once per call,** not at every point. The output is identical to the bit at 0, -8.5
   and -12 ft. Locally it takes 14 ms a call, half the old time.
3. **The least move is graded first, and always.**
   - The first core call is the least move at its cheapest share. It is never skipped for `time_budget_ms`, only when the
     statement itself is short of time.
   - After it, only settings the estimate prices lower are graded, while core calls (3) and time remain.
   - At Mt View: one core call. -8.5 ft is both the least move and the cheapest by the estimate.
4. **Time guards that never fail the request.**
   - `time_budget_ms` is now 4 s: no core call after the first starts if it would end later than that.
   - `statement_share` 0.6: nothing starts that would end past 60% of the statement's own `statement_timeout`. For anon
     that is 12 s of the 20 s. The time a core call will take is taken from today's grading in the same request.
   - A statement timeout inside the search is caught. The function returns today's grading with
     `court_drive_tie.status 'timeout'`. Any other cancel is raised as before.
   - Short of time before anything starts, the status is `out_of_time`, with today's grading.
   - Tested locally (`tests.sql` B8): with a 400 ms timeout, `out_of_time` in 110 ms; with 150 ms, or with the guard turned
     off and 200 ms, `timeout`, today's floors, and the call does not fail; with 1 s, `set` in 330 ms.
5. **The home check is real now (`fn_mf_court_drive_keeps`).**
   - The core does not place homes. It passes `metrics.units` and `buildings[].units` through, so comparing them proves
     nothing.
   - Homes are lost only through non-unit area: a buried wall strip one home deep, which the unit program takes out. The
     guard is therefore:
     - non-unit area not more, in total and for each building;
     - buried wall not more, for each building;
     - every accessible entrance kept;
     - every structure whose entrance was within the 3 ft climb still within it.
   - The units placed (the sum of `buildings[].units`) are compared too. Through the core they cannot differ; the check
     says so.
   - Each graded setting lists the checks it failed in `tried[].fails`.
6. **The reuse within a request is keyed on everything the core reads, and checked again.**
   - The key covers the paving and each footprint with its `residential_levels`, `stories` and `floors` (these decide the
     elevator and so the access rule). It also covers the plan's other terraces and both parameter rows.
   - A hit grades the cached setting (one core call). It then runs the same checks against the guard saved from the first
     pass, plus the drive grade. On any failure it searches afresh.
   - Locally: a second pass of the same layout takes 68 to 90 ms and gives the same plan. With Building 1 at 4 stories the
     key differs, and the layout is searched afresh (`set`, one core call).
7. **The DO block also checks** Building 2 kept at 641.6 ft, the move between 0 and -8.5 ft, that no building gains
   non-unit area, that the call takes under 8 s, and that a second pass is reused and identical.

**Results, local copy, the migration applied as one transaction (2.3 s in all):**

| Plan | Off | On |
|---|---|---|
| 660125 5525 Mt View Rd | byte for byte today's (`fde1d661...`) | `set`: court -8.5 ft, drive 20.1% to 11.9%, floors 620.5 / 641.6 to 612.0 / 641.6 ft (Building 2 kept), climbs 0.4 / 26.1 ft, homes 32, non-unit 0, one `drive_ramp` terrace, 1 core call, 316 ms; second pass reused, 70 ms |
| 659461 468 Ponder Pl | byte for byte (`2ea17b5f...`) | `met_by_drive` (6.4%), nothing moved, 279 ms |
| 667574 2622 W Heiman St | byte for byte (`d01c0e53...`) | `met_by_drive` (2.9%), nothing moved, 291 ms |

After the patch, the core and the gate hash to `ff89248c...` and `c39a2993...`, as the DO block expects.

**Time on live, read-only, one call each (2026-12-11, `tests.sql` B6):**

| Step at Mt View | Live | Local |
|---|---|---|
| today's grading (`fn_mf_entry_grading`) | 197 ms | 60 ms |
| one core call with the ramp, court -8.5 ft | 216 ms | 100 ms |
| the estimate: geometry once, ten settings | 231 ms | 125 ms |
| the drive's grade, one setting (inlined; as a function locally 14 ms) | about 100 ms | 53 ms |
| **the whole gate, on** | **about 1 to 1.5 s** (sum of the steps: one grading, four drive grades, one estimate, one core call) | **0.31 to 0.39 s** |

That is well inside the 20 s limit and the 12 s guard. A request that has already spent most of its 20 s before it reaches
the gate gets today's plan, flagged `out_of_time` or `timeout`, not an error.

**Still open:**
- **The other paths on live.** The live numbers are per step; the whole new path can be timed on live only after the apply
  (`tests.sql` B2, C3). The leveling pass (`fn_mf_level_site`, 6 s budget) and the cold path at 553602 are not measured.
  Mt View adds about 1 s to the first pass. A later pass of the same layout costs what today's one core call costs.
- **The estimate is coarser.** Its walls come from stations every 13 ft. By the new estimate the move costs about $5,000
  more than today: $115,658 against $110,680. The old estimate said about $800 less. The estimate only ranks settings.
  The app's grading plan prices what is built (section 5, item 3).
- **The pre-apply checks still stand:** C0 (does a fresh Mt View plan carry the engine's court) and the md5s of the new
  functions as live's PostgreSQL 15 prints them (A1).

## Second review, 2026-12-11: ready to apply, with one fix made

Checked read-only against live and on a fresh local copy (the live sources restored byte for byte, the handoff's
`proposal.sql` applied as one migration):
- **Held.** Live md5s as stated (core `fa4b8ef3...`, gate `66ae2059...`, `fn_mf_entry_grading` `43f5aca2...`,
  `fn_mf_terrace_z` `dc0f6784...`, `fn_try_geojson_2274` `b4b98fa6...`, `mf_entry_grading` row `9bbf19d2...`); none of
  the five new functions and no `mf_court_drive_tie` row on live. The migration applies in 2.2 s and its DO block passes on
  660125, 659461 and 667574; off is byte for byte today's; the patched md5s are `ff89248c...` and `c39a2993...`; A1's
  anchor counts after the apply are as stated. Mt View on: `set`, court -8.5 ft, drive 20.1% to 11.9%, floors 612.0 /
  641.6 ft, climbs 0.4 / 26.1 ft, homes 32, non-unit 0, accessible share 0.77 against 0.20 kept, one core call, 350 ms.
  The estimate (geometry plus ten settings) timed again on live read-only: 227 ms, 738 cells, 128 stations, 1,024 probes,
  the same ten costs as section 4.
- **The guard is real.** Building 2 moved the full 8.5 ft fails it ("more non-unit floor area", "building 2: more
  non-unit area or buried wall").
- **Time guards, local sweep at Mt View:** 120 and 150 ms `timeout` (today's floors, no error); 200 to 600 ms
  `out_of_time` in 150 to 170 ms; 1 s `set` in 376 ms. At 80 ms the timeout fires inside today's grading and the request
  fails, exactly as it does today.
- **Fixed: the reuse failed after the unit program.** The gate's output goes through `fn_mf_unit_program_feedback`
  before the next pass (`fn_generate_mf_site_plan_v2_app`, `fn_mf_level_site`, `fn_mf_units_first_pick`), which may change
  `buildings[].units`. The reuse compared the units placed with the first pass's, so it failed ("units placed changed")
  and searched afresh: about 0.4 s locally, 1 to 1.5 s on live, per pass. It now compares with this pass's input (the core
  passes units through). With Building 1's units changed, the second pass is reused in 74 ms (was 375 ms, searched
  again). `fn_mf_court_drive_tie`'s local md5 is now `fb83e6787a34c31b2bc8e1c956f1cd20` (27,025); the two patched md5s
  and the DO block are unchanged.
- **The statement's timeout on live.** `anon` and `authenticated` carry 20 s, `authenticator` 8 s. The 12 s guard
  assumes PostgREST applies the impersonated role's setting. If it does not, the request has 8 s and the guard 4.8 s, still
  well over the 1 to 1.5 s this adds at Mt View. The owner channel runs at 2 min, so B2 does not exercise the guards.
- Live runs PostGIS 3.3.7 (local 3.4); the estimate's `st_squaregrid` query ran on live.

## Summary

- **The engine already sets the floors and the court.** No new place is needed for them.
  - `fn_mf_entry_grading_core` fits the court as one plane at most 4% to the ground under all the paving, the access
    drive included.
  - It sets each floor from that plane: the court at the bar's nearest paving point plus 6 in, where the bar is within
    12 ft of the paving and within one story of its ground. Otherwise the floor is the mean ground under the bar.
  - It returns `buildings[].pad_elevation_ft`, `entry_grading.court_plane_pts_2274` and
    `entry_grading.parking_terraces`. The app reads all three.
  - There is no key `engine_pad_elevation_ft` in the engine. That name exists only in the gp-mtv branch's pad list. The
    engine key is `pad_elevation_ft`.
- **What is wrong at Mt View.**
  - Nothing in the engine looks at the street. The court plane stands 12.7 ft over the ground on the parcel line at the
    drive mouth: 616.1 ft against 603.3 ft.
  - A drive ramped from the line to the court over the 102.6 ft before the first stall bay would be 20.1%.
- **The engine has the terrain it needs.** `public.parcel_topo` is the USGS 3DEP 1 m surface sampled every 20 ft, the same
  source as the app's survey. It runs 110 ft past the parcel's box on every side, so it covers the parcel line at the
  mouth and Mount View Rd's centre line, 35.5 ft out at 598.9 ft. Nothing new is needed.
- **The change.**
  - One parameter, off by default.
  - Five new functions, the main one `fn_mf_court_drive_tie`.
  - Four anchors in `fn_mf_entry_grading_core`.
  - One anchor in `fn_mf_apply_entry_grading`. That is the gate every apartment plan goes through, on the app's path and
    in the terrace and leveling passes.
- **What it does, when on.**
  - The drive from the parcel line to the court is a ramp: a parking terrace of kind `drive_ramp`, radius 0, at the ground
    on the line, blending to the court.
  - Where that ramp would be steeper than 12%, the court moves as a whole and the floors that open onto it move with it.
  - The least move that meets 12% is graded first. A setting the estimate prices lower (a larger move, or a structure off
    the court moved too) replaces it only if it also passes. Every setting kept must keep every home, every accessible
    entrance and every entrance within the 3 ft climb limit.
  - It never fails a request: short of time, or on a statement timeout inside it, it returns today's grading, flagged.
- **Mt View, measured on the live core with the same rules.**
  - Court 8.5 ft lower.
  - Drive 11.9% over 102.6 ft.
  - Building 1's floor 620.5 to 612.0 ft (its 5 in entry climb kept). Building 2 stays at 641.6 ft.
  - Homes 32, unchanged. Non-unit area 0, unchanged.
  - Estimated earthwork plus walls $115,658, against $110,680 today (ranking estimate; section 4).
  - One core call; the whole gate about 1 to 1.5 s on live (0.3 to 0.4 s on the local copy).
- **The app needs no change for the elevations.** It already paves the engine's court plane with the engine's terraces
  (`terracedPlane`) and stands each building on the engine's floor.
- **One thing must be confirmed first (`tests.sql` C0).** The 12-10 harness capture of Mt View carried the floors but not
  the engine's court plane. Without the court plane, the app fits its own court and the ramp never reaches the 3D.
- **The gp-mtv branch must not merge.** It moves Building 1's floor away from the engine's: 611.0 ft against 620.5 ft.
  This change moves the engine's floor instead, and the app follows.

## 1. How floors and the court are set today

The apartment path is `fn_generate_mf_site_plan_v2_app`, then `fn_mf_apply_entry_grading`, then `fn_mf_entry_grading`,
then `fn_mf_entry_grading_core`. After the unit program, `fn_mf_level_site` may call `fn_mf_terrace_plan`, which goes
through the gate again, and may lay the site out again.

| Function | md5 (pg_get_functiondef) | prosrc md5, characters | Role |
|---|---|---|---|
| `fn_mf_apply_entry_grading(integer, jsonb)` | `66ae20592fa6351c6a16ffee7c3f3e09` | `67ab1b150ae7373322dc69eeba3f0458`, 810 | The gate (`mf_entry_grading.enabled`, on since 12-09). The only caller of `fn_mf_entry_grading`. Called by `fn_generate_mf_site_plan_v2_app`, `fn_mf_level_site`, `fn_mf_terrace_plan`, `fn_mf_units_first_pick`. SECURITY DEFINER, VOLATILE. |
| `fn_mf_entry_grading(integer, jsonb)` | `43f5aca2bcf2ffdcf64e4509068544d2` | `b5ffa0b29c94b8b8fdbceb3211c8fad8`, 3,417 | Tries court shifts of 1 to 5 ft for entrances that fail. At Mt View it tries none ("no shift within 5 ft brings the climbs within 3 ft"). Not changed. |
| `fn_mf_entry_grading_core(integer, jsonb, double precision)` | `fa4b8ef389efcb74e8b1a77de1dc2171` | `455c1e00f5713dc0072993516f1ae8ca`, 23,286 | The court plane, the floors, the entrances, buried wall and non-unit area. Patched. |
| `fn_mf_terrace_plan(integer, jsonb)` | | `3228e8624632e49c2dbd0e4ad271decf` | An upper court at a building's level, ramped back at up to 12%. Not changed. |
| `fn_mf_terrace_z(...)` | `dc0f6784e73ce467ac3479e980bdf51a` | `204eb0a23a22c7e8a1ff0f24e354f6a9` | The paving height with terraces. The drive ramp uses it as it is. |

The rules in `fn_mf_entry_grading_core`, as they stand:

- **The court.**
  - The court is a least-squares plane through the ground under every drive and stall bay, sampled every 6.5 ft.
  - Its gradient is capped at 4% (`paving_grade_max`).
  - It can be moved up or down as a whole (`p_shift`).
- **The floors.**
  - A bar within 12 ft of the paving whose ground lies within one story (14 ft) of the court plus 6 in takes the court at
    its nearest paving point, plus 6 in.
  - Bars within 4.92 ft of each other share one floor: the highest such tie. Otherwise they take the mean ground under
    them.
- **The entrance.** Each bar's door is the wall point with the gentlest walk to the paving within 50 ft.
- **Buried wall.** First-floor wall with ground more than 2 ft above the floor is buried, unless a 3:1 cut can clear it
  inside the parcel. A buried strip one home deep becomes non-unit area, and the unit program takes those homes out.

## 2. Mt View today (stored plan regrade_1209: the floors the live 3D showed on 12-10)

Measured on 2026-12-11 (`tests.sql` A2, B1, B3, B4):

| Item | Value |
|---|---|
| Court plane | 621.24 ft at (1780007.62, 622850.75), 0.49% east and 3.97% north (4.0%, at the cap) |
| Drive 1 (access) mouth on the parcel line | (1779912.14, 622731.86), 28.1 ft |
| Ground on the parcel line there | 603.31 ft |
| Court plane at the mouth | 616.06 ft: **12.7 ft over the line** |
| Mount View Rd (TIGER S1400) | 35.5 ft out, centre line at 598.87 ft (the ground beyond the line falls about 12.5%) |
| First other paving along the drive | a stall bay at 102.6 ft; the next drive at 120.5 ft |
| Drive ramped from the line to the court, today's court | **20.1%** (20.15%; p95 19.7%), over 102.6 ft |
| Building 1 (street bar, 25 homes) | floor 620.5 ft, tied to the court, entry climb 0.4 ft (5 in), ground 607.4 to 616.2 ft |
| Building 2 (rear bar, 7 homes) | floor 641.6 ft, not tied: 24 ft from the paving, on its mean ground (636.2 to 647.3 ft); stairs, climb 17.6 ft (31 risers), exempt terrain |
| Homes, non-unit area | 32, 0 sq ft |

The app attempt (branch gp-mtv, rounds 3 to 5) lowered its own court 9.4 ft. Its drive starts at the street edge and is
only 66 ft 5 in long. The results:
- Building 1 at 611.0 ft against the engine's 620.5 ft.
- Building 2 left 26.8 ft over the court.
- Walls 9 to 60 (tallest 17.3 to 26.8 ft).
- Earthwork plus walls $172,858 to $313,621.

Building 2 lowered too gave walls of $92,818 but earthwork of $213,588 and 15 ft of cut under it. The conclusion stands:
the floors and the court must be set together, by the engine, at plan time.

## 3. The change (`proposal.sql`)

### 3.1 The parameter

`training.ai_config` key `mf_court_drive_tie`, inserted with `"on": false`. Every value carries its source in `sources`.

| Key | Value | What it is |
|---|---|---|
| `drive_grade_max` | 0.12 | the app's `STREET_STANDARDS.driveMaxGrade`; same as `mf_entry_grading.terrace_drive_grade_max` |
| `curb_face_ft` | 0.5 | a step at the mouth this small is a curb face: nothing to build |
| `street_max_ft` | 100 | a mouth is on a public street when a TIGER street line is this close |
| `street_mtfcc` | S1100, S1200, S1400, S1630, S1640, S1730 | the public street classes ENG-B uses |
| `ramp_min_ft`, `ramp_max_ft` | 20, 250 | the shortest drive that can ramp; the longest considered |
| `court_move_max_ft`, `court_move_step_ft` | 12, 0.5 | how far and in what step the court may move |
| `extra_move_ft` | [0, 1, 2] | moves past the least one that are also priced |
| `untied_floor_share` | [0, 0.5, 1] | a structure off the court keeps its floor or moves by this share of the court's move |
| `only_when_court_moves` | true | where a drive on today's court already meets 12%, write nothing (the app's tie does it) |
| `max_core_calls` | 3 | at most this many settings graded for real (about 0.2 s each at Mt View on live) |
| `time_budget_ms` | 4000 | no core call after the first starts if it would end later than this after the search began |
| `statement_share` | 0.6 | nothing starts that would end past this share of the statement's `statement_timeout` (anon 20 s: 12 s) |
| `est_cell_ft`, `est_wall_step_ft`, `est_probe_ft` | 6.5, 13, [1.5, 4, 8, 13, 20, 30, 45, 60] | the estimate's earthwork grid, wall stations and probes (ranking only) |
| `cut_slope_h_per_v`, `earthwork_per_cy`, `wall_per_sf` | 3, 12, 45 | the estimate's tie slope and the app's rates ($12 per cu yd, $45 per sq ft of wall face) |

For one transaction on the owner channel, the GUC `mf.court_drive_tie` (`on` or `off`) overrides the row. PostgREST
cannot set it.

### 3.2 The new functions

All five are SECURITY DEFINER or plain SQL, with search_path `public, extensions, pg_temp`. EXECUTE is revoked from
PUBLIC, anon and authenticated: only the gate calls them, as its owner.

- **`fn_mf_court_drive_tie(p_ogc_fid, p_plan)`**
  - **Off:** `return fn_mf_entry_grading(p_ogc_fid, p_plan)`, today's call exactly.
  - **On, step 1. Clean the input.** It strips the drive ramps and floor offsets an earlier pass left, so a plan coming
    back through the terrace plan or a leveling pass is set again from scratch. Then it grades the plan as today.
  - **Step 2. Find the mouths.** A mouth is a drive crossing the parcel line, with a TIGER street within 100 ft. For each:
    - the ground on the parcel line at its centre;
    - the length to the first other paving (stall bay or other drive), capped at 250 ft;
    - the drive inside that length, which is the ramp;
    - the step from the court at the mouth.
  - **Step 3. Decide whether to act.**
    - With every step within a curb face, the status is `met`.
    - Otherwise the ramp is graded on today's court (`fn_mf_drive_ramp_grade`). At 12% or less the status is
      `met_by_drive` and nothing is written.
    - If no court within 12 ft gets the drive within 12%, the status is `shortfall`, with `needed_grade_pct`,
      `drive_length_ft`, `grade_pct_at_most_move` and `court_move_max_ft`. The elevations stay as they are.
  - **Step 4. Find the least move.** The grade is near linear in the move, so the least move comes from two evaluations.
    It is rounded out to 6 in and checked.
  - **Step 5. Price the candidates, once.** The candidates are the least move plus 0, 1 and 2 ft. Each comes with a
    structure that does not open onto the court kept, or moved by 0.5 or 1 of the court's move.
    - `fn_mf_grading_cost_prep` finds the estimate's geometry once, with the ramp.
    - `fn_mf_grading_cost_eval` prices each candidate, and today's plan without the ramp, by arithmetic. Floors that open
      onto the court follow it.
    - Before this step starts, the statement must have room for it and one core call.
  - **Step 6. Grade, least move first.**
    - The first core call is the least move at its cheapest share. It is made unless the statement itself is out of time
      (`statement_share`).
    - Then, in estimate order, only settings priced lower than the best kept one are graded, while `max_core_calls` (3),
      `time_budget_ms` (4 s) and `statement_share` allow.
    - A setting is kept if `fn_mf_court_drive_keeps` passes and the drive is within 12% on the court as graded. The
      cheapest kept setting wins.
    - Each graded setting is listed in `tried` with the checks it failed.
  - **Step 7. Reuse in the request.**
    - The chosen setting is kept in a transaction-local GUC, with the checks' guard.
    - The key is a hash of everything the core reads: the paving, each footprint with its `residential_levels`, `stories`
      and `floors`, the other terraces, and both parameter rows.
    - A second pass with the same key is one core call. The checks are run again on it; if one fails, the layout is
      searched afresh.
  - **Errors and time.**
    - An error inside the search returns today's graded plan with `court_drive_tie.status 'error'`.
    - A statement timeout inside the search returns today's graded plan with `status 'timeout'`. Another cancel (the
      client gone, an operator) is raised as before.
    - No time to start: `status 'out_of_time'`, today's graded plan.
    - Off, an error behaves as today.
- **`fn_mf_drive_ramp_grade(ramp, mouth, court_plane, shift, terraces)`**
  - The drive's grade along its run, as built by `fn_mf_terrace_z`'s rule: the nearest terrace wins, level within `r_ft`,
    then a linear blend to the plane over `ramp_ft` on the ramp ring.
  - The terraces' rings are parsed once per call, not at every point. The output is identical to the bit to the first
    version's at 0, -8.5 and -12 ft.
  - Points every 3 ft inside the ramp. The fall over 3 ft is taken in the mouth-to-ramp-centre direction, where both ends
    lie on the ramp.
  - Returns the maximum, the p95 and the count.
- **`fn_mf_grading_cost_prep(p_ogc_fid, p_plan, p_ramps, cfg)`**
  - The estimate's geometry, found once per search, against `parcel_topo` (bilinear). Each point keeps what its finished
    height depends on:
    - **cells**: on a 6.5 ft grid under the paving and each footprint (a footprint wins over paving). On paving the height
      is A + B times the court plane there: A 0 and B 1 on the court; on a drive ramp, the blend.
    - **stations**: every 13 ft along each graded edge, with the outward normal.
    - **probes**: outward from each station at 1.5, 4, 8, 13, 20, 30, 45 and 60 ft. Each is marked open ground, paving,
      another footprint or past the parcel line.
  - At Mt View: 738 cells, 128 stations, 1,024 probes.
- **`fn_mf_grading_cost_eval(prep, court_plane, shift, floors, cfg, with_ramps)`**
  - One setting's estimate from the prep, by arithmetic: cut and fill per cell.
  - **Walls at each station:**
    - facing another graded surface at the first probe that reaches it: the step less what a 3:1 slope takes across the
      gap, half counted from each side;
    - facing open ground or the parcel line: the least wall that lets a 3:1 slope meet the ground at a probe;
    - a step within the 6 in curb face at the first probe is a curb.
  - Rates $12 per cu yd and $45 per sq ft of face. An estimate for ranking only.
- **`fn_mf_court_drive_keeps(graded, guard)`**: the checks, from today's grading of the same plan.
  - Every accessible entrance kept.
  - Every structure whose primary entrance was within the 3 ft climb still within it.
  - Non-unit area not more, in total and for each building, and buried wall not more for each building.
  - **Homes.** The core passes `metrics.units` and `buildings[].units` through, so it cannot lose a home by count.
    Homes are lost only through non-unit area, which the unit program takes out, so the non-unit area and the buried
    wall are the guard. The units placed are compared too, and say so.
  - Returns `{ok, fails}`.

### 3.3 The patches

The DO block works in this order:
1. It checks the live md5 of each source and refuses a second run.
2. It checks every anchor and its occurrence count.
3. It applies the patch and checks the md5 after. The values after were computed locally from the exact live bytes.
4. With the row off, every output must be identical as text to the one before, on 660125, 659461 and 667574.
5. With the GUC on for the transaction:
   - 659461 and 667574 must not move a floor or the court;
   - 660125 must come back `set`, with:
     - the drive within 12% and the court lowered by at most 8.5 ft;
     - the units placed and the non-unit area unchanged, and no building with non-unit area;
     - Building 1 at about 612.0 ft and Building 2 kept at its floor;
     - a `drive_ramp` terrace;
     - the call under 8 s;
   - a second pass of 660125's result must be reused (`reused` true) and give the same plan.

Any failure raises, and the whole migration rolls back.

| Function | Anchor | Text (exact) | Count | Becomes |
|---|---|---|---|---|
| core | C1 | `tr raster; terr jsonb; zps float8[];\nbegin\n` | 1 | declares `rampu geometry; pav_court geometry;` |
| core | C2 | the `select array_agg(public.fn_mf_terrace_z(...)) into zps ...;` line | 1 | then: with a `drive_ramp` terrace, `pav_court` is the paving less the ramp, and the ramp's sample points leave the door search (when 3 or more points stay) |
| core | C3 | `near := st_closestpoint(pav, bg);` | 2 | `near := st_closestpoint(coalesce(pav_court, pav), bg);`: a floor is set from the court, never from the ramp |
| core | C4 | end of pass 2 (`from unnest(cl, zts, zms) ... z;\n  end if;\n`) | 1 | then: `court_floor_offsets {structure_group: ft}` moves the floor of a structure none of whose bars is tied to the paving |
| apply | P1 | `  return public.fn_mf_entry_grading(p_ogc_fid, p_plan);\n` | 1 | `  return public.fn_mf_court_drive_tie(p_ogc_fid, p_plan);\n` |

After the patch:

| Function | md5 | Characters |
|---|---|---|
| core | `ff89248ccec4adb36002f4c14a9dc764` | 25,349 |
| apply | `c39a29930d00efe16222c532dd9efbfd` | 1,023 |

While the parameter is off, no plan carries a `drive_ramp` terrace or `court_floor_offsets`, so the core computes exactly
what it does today.

### 3.4 What the response carries (keys the app already reads)

| Key | Off | On, Mt View |
|---|---|---|
| `buildings[].pad_elevation_ft` | 620.5, 641.6 | 612.0, 641.6 |
| `entry_grading.court_plane_pts_2274` | 615.849 / 616.853 / 623.964 ft | each 8.5 ft lower |
| `entry_grading.parking_terraces` | null | `[{x 1779912.14, y 622731.86, z_ft 603.31, r_ft 0, ramp_ft 102.6, kind 'drive_ramp', street 'Mount View Rd', ramp_ewkt, ramp_geom_2274}]` |
| `entry_grading.court_drive_tie` (new, read-only) | absent | `{status 'set', mouths, grade_pct_before 20.1, grade_pct_after 11.9, court_moved_ft -8.5, untied_floor_share 0, floors [...], cost_est_before, cost_est_after, tried [{court_moved_ft, untied_floor_share, cost_est, kept, fails, grade_pct}], candidates 9, core_calls 1, stopped_by, ms, rule}`; on a reused pass also `reused true`. Other statuses: `met`, `met_by_drive`, `no_street_mouth`, `not_tried`, `shortfall`, `no_feasible_setting`, `out_of_time`, `timeout`, `error`, `no terrain` |

## 4. Measured, read-only, on the stored plans

| Parcel | Step at the mouth | Drive on today's court | Expected status | Floors |
|---|---|---|---|---|
| 660125 5525 Mt View Rd | +12.75 ft, 102.6 ft to the first bay | 20.1% (20.15%) | `set`, court 8.5 ft lower, 11.9% (local: as expected) | 620.5 to 612.0; 641.6 kept |
| 659461 468 Ponder Pl | +3.90 ft, 59.7 ft | 6.4% | `met_by_drive` (local: as expected) | unchanged (409.7, 407.9) |
| 659512 451 Ponder Pl | +0.20 ft | | `met` | unchanged (418.0, 417.9, 419.1) |
| 667574 2622 W Heiman St | -1.11 ft, 196.7 ft | 2.9% | `met_by_drive` (local: as expected) | unchanged (432.6) |
| 553602 1023 21st Ave N | no stored plan | | measured in `tests.sql` C1 and C3 (cold path) | |

At 468 Ponder Pl the change writes nothing, so the app's tie from #544 serves it as today. It cannot get worse.

The Mt View settings, by the new estimate: the nine candidates the search prices, and today. Building 2 does not open onto
the court, so its share of the move is 0, 0.5 or 1: 0, 4.25 or 8.5 ft at -8.5 ft. The costs are the same on live
(read-only, `tests.sql` B6) and locally.

| Court moved | Building 2 share (moved) | Cut | Fill | Wall face (tallest) | Estimate | Graded for real by the core |
|---|---|---|---|---|---|---|
| none (today, no ramp) | | 1,237 cu yd | 3,970 cu yd | 1,071 sq ft (13.4 ft) | $110,680 | floors 620.5 / 641.6 |
| **-8.5 ft** | **0 (kept, 641.6 ft)** | 6,892 cu yd | 424 cu yd | 619 sq ft (7.9 ft) | **$115,658** | 612.0 / 641.6, climbs 0.4 / 26.1 ft, non-unit 0: **kept** (the least move, graded first) |
| -8.5 ft | 0.5 (-4.25 ft, 637.35 ft) | 7,200 | 299 | 592 (5.8) | $116,606 | not graded: priced higher than the kept setting |
| -8.5 ft | 1 (-8.5 ft, 633.1 ft) | 7,627 | 294 | 614 (4.9) | $122,677 | not graded. Probed by the first review: 33 ft of first-floor wall buried, 997 sq ft non-unit, so it fails the checks |
| -9.5 ft | 0 | 7,772 | 295 | 755 (8.4) | $130,802 | not graded |
| -9.5 ft | 0.5 | 8,127 | 167 | 724 (6.1) | $132,121 | not graded |
| -9.5 ft | 1 | 8,609 | 165 | 791 (5.7) | $140,865 | not graded |
| -10.5 ft | 0 | 8,693 | 207 | 918 (8.9) | $148,108 | not graded |
| -10.5 ft | 0.5 | 9,097 | 77 | 884 (6.7) | $149,861 | not graded |
| -10.5 ft | 1 | 9,631 | 77 | 1,011 (6.7) | $161,973 | not graded |

What the table says:
- **Every setting that meets 12% costs more than today by the estimate.** The cheapest, -8.5 ft with Building 2 kept,
  costs $4,978 more. The cut goes from 1,237 to 6,892 cu yd; the fill and the walls fall.
- **The first version said the move saved about $800** ($113,862 against $114,701). Earthwork is the same to the cubic
  yard in both; only the wall estimate moved, because stations are now 13 ft apart, not 6.5 ft. The estimate ranks
  settings. It does not price the job (section 5, item 3).
- **The order is the same** as the first version's, so the choice is the same.

Timing (`tests.sql` B6; the second revision above has the table):
- Live, read-only:
  - one core call at Mt View, 202 ms (216 ms with the ramp);
  - today's grading, 197 ms;
  - the estimate's geometry plus all ten prices, 231 ms;
  - the drive's grade, about 100 ms a setting (inlined).
- Local copy, `jit` off:
  - the whole gate with the parameter on, 0.31 to 0.39 s at Mt View;
  - 0.28 to 0.32 s on the two Ponder Pl and W Heiman St plans, which stop at `met_by_drive`;
  - a second pass of the same layout, 68 to 90 ms.
- Live is two to three times the local copy. The whole gate at Mt View should take about 1 to 1.5 s on live: today's
  grading, four drive gradings, one estimate, one core call.
- The first version measured 18.4 s locally for the same search (with `jit` off). On live it would have been 20 to 35 s.

## 5. What it does not do, and what it costs

1. **Building 2's stairs get longer.** With the court 8.5 ft lower and Building 2 kept, its climb goes from 17.6 to 26.1 ft
   (31 to 45 risers).
   - Its entrance was already over the 3 ft climb and is exempt terrain. The rule keeps entrances that were within the
     limit within it, and lets entrances already over it get worse. That follows the owner's ask that the drive meet the
     street.
   - Moving Building 2 fully with the court would bury 32.5 ft of its first-floor wall and risk homes, so the engine will
     not.
   - A court in two terraces would keep Building 2's climb. That is a design change for the owner, not this change.
2. **The ramp shape costs 4 ft of court.**
   - The app's `terracedPlane` and `fn_mf_terrace_z` blend linearly with distance from the mouth, so the court's own 4% rise
     doubles at the top of the ramp. The court must drop 8.5 ft.
   - A drive at one steady grade from the line (16.4% on today's court) would meet 12% with the court only 4.5 ft lower.
   - Doing that needs a drive profile the app can read. That is a follow-up for both sides (section 7, item 5).
3. **The engine's wall estimate is not the app's takeoff.**
   - The estimate lets a 3:1 cut slope run up to 60 ft into the open green north of the court. It finds 619 sq ft of wall at
     -8.5 ft (tallest 7.9 ft).
   - The app's gradeSite (round 5) drew 60 walls, 3,792 sq ft, $170,641, for a similar move: its slopes stop at the
     buildings' terraces and the 60 ft reach.
   - The estimate only ranks settings. The priced quantities come from the app's grading plan.
   - If the app's walls at -8.5 ft come out as in round 5, either the app's tie-in rules or this estimate must change, so
     that the setting the engine picks is the one the takeoff prices lowest. Measure before turning on (section 7).
4. **Plans with parking terraces are not touched** (status `not_tried`). Moving the court would change the terraces'
   ramps. Mt View has none today.
5. **The street's own ground is not regraded.** The ramp starts at the ground on the parcel line. Beyond it, the apron to
   Mount View Rd falls about 12.5% to the centre line (35.5 ft out, 4.4 ft lower). That is public street work, the
   street-profile lane (`gradePublicStreets`, ENG-B).
6. **A drive that runs along the parcel line** would put its "mouth" at the centre of a long contact, not at the street end.
   None of the five plans has one. `tests.sql` C3 prints the mouths.

## 6. Tests

Done, read-only, on live:
- A1 (md5s, anchors, grants, parameter, drift) and A2 (terrain at each mouth).
- B1: today's outputs and their md5s on four stored plans.
- B3: the drive grade at court moves 0 to -9 ft.
- B4: the live core with the ramp at moves of 0, -8.5, -9 and -10 ft, plus the buried-wall probe for Building 2.
- The candidate costs in section 4, by the new estimate's query (its two functions' bodies inlined as one SELECT).
- B6: the time of each step (second revision; section 4).
- The anchors and their counts against the live source. The local copies of all four sources matched the live md5s.

Done on the local copy (PostgreSQL 16 + PostGIS 3.4, `jit` off; the live sources byte for byte; 660125, 659461 and
667574 with their parcels, terrain, TIGER lines and stored plans):
- `proposal.sql` applied as one migration (`psql -1`): it compiles. The DO block passed on all three plans in 2.3 s:
  - off, byte for byte today's on all three;
  - on, the results in the second revision's table.
- The md5s after the patch as expected; anon and authenticated cannot execute the five new functions (C4's check).
- B7, the reuse within a request; B8, the time guards and the timeout fallback.

Not done, because they need the apply or the publishable key:

| Test | What it checks |
|---|---|
| C0 | **Run first:** does a fresh plan for 660125 carry `court_plane_pts_2274`? |
| B1 again | off after the apply: every md5 equal |
| B2 | on for one transaction, on live (local: passed in the DO block) |
| C1, C2 | anon through PostgREST, off, before and after, cold path included (553602 has no stored plan) |
| C3 | on, through PostgREST |
| C4 | anon cannot call the new functions |

The DO block refuses to finish unless every check in 3.3 passes, so a mistake on live still rolls the whole migration
back. Live runs PostgreSQL 15.8 and the local copy 16. The two patched md5s are checked inside the DO block. The md5s
of the five new functions are as PostgreSQL 16 prints them; record the ones live prints (A1).

## 7. The app: what changes, what is still needed, how to measure it

1. **Confirm the court reaches the 3D (C0).**
   - `render3d/terrain.ts` paves the engine's plane, and the drive ramp with it (`terracedPlane`), only when the plan
     carries `courtPlanePts2274`.
   - The 12-10 capture of Mt View has `padElevationFt` but no `courtPlanePts2274`. The gp-mtv notes also say the app
     fitted its own court there.
   - The engine's stored output of 12-09 does carry `court_plane_pts_2274`, so the capture may simply predate #467.
   - If a fresh plan has it, there is no app change for the elevations. If it does not, find which step drops it before
     turning this on.
2. **No code change for the floors or the ramp.**
   - `engineEntryProps` already maps `pad_elevation_ft`, `court_plane_pts_2274` and `parking_terraces` (`ramp_geom_2274` as
     the ramp ring).
   - gradeSite then stands Building 1 at 612.0 ft and paves the drive from 603.3 ft at the line.
   - `parcelLineTie` finds a step at the mouth within a curb face and leaves it as drawn.
3. **The Grading tab should say what the drive is.** The terrace carries `kind: 'drive_ramp'` and `street`, and
   `entry_grading.court_drive_tie` carries the grade before and after.
   - Today the Grading tab lists the drive as "not reaching the street".
   - Small app change: read `court_drive_tie` and list the drive's grade and length. List `shortfall` as a failing check
     that names the grade needed and the drive length.
4. **gp-mtv does not merge.** Its court refit (`refitCourtToStreet`) and the floor it moves away from the engine are
   replaced by this change.
   - Its general tie fixes (the mouth on the parcel line reads the street's ground; tie step walls) and the curb test
     changes need their own review against main once this is on, not a merge of the branch.
   - The ledger row for the GRD-1 court tie should say so.
5. **Follow-up for both sides (optional): a steady-grade drive profile.** This saves about 4 ft of court lowering at
   Mt View (section 5, item 2).
   - The engine would return `entry_grading.drive_profiles [{ring, stations: [[d, z]...]}]`.
   - gradeSite would pave the ramp from it instead of `terracedPlane`.
6. **Measure with the grade harness** (`docs/audit/2026-12-10/grade-harness/`). After the parameter is on, recapture one
   plan at a time on live: Mt View, both Ponder plans, 2622 W Heiman and 1023 21st. Run both looks.

   | Measure | Mt View today (mvrv0) | Expected after | Other plans |
   |---|---|---|---|
   | T4 court-to-street step at the mouth | 160 in, drive not reaching the street | within the 6 in curb face (gp-mtv round 5: 1 to 1.4 in) | equal to today |
   | Drive slope, 3D and plan (1 m central difference) | 4%, no ramp | at most 12% on the ramp | equal |
   | Walls: count, face, tallest, cost ($45 per sq ft) | 9, 1,317 sq ft, 17.3 ft, $59,254 | report; compare with round 5's 60, 3,792 sq ft, 26.8 ft, $170,641 | equal |
   | Earthwork (planTakeoff, $12 per cu yd) | cut 4,519, fill 9,467 cu yd, $113,604 | report | equal |
   | Mesh steps the plan does not explain | 21 | no new ones over 6 in | equal |
   | T1b ground more than 1 in off the plan; near-wall p95 | 20.2 in max; 0.04 in | not worse | not worse |
   | Floors against the engine (Grading tab "Floors at the engine's elevation") | pass | pass (612.0 = 612.0) | pass |
   | Homes | 32 | 32 | equal |

   - If walls plus earthwork come out over today's by more than the estimate's difference (section 5, item 3), report it
     before keeping the parameter on.
   - Also say what limits the plan: the court 8.5 ft lower costs no homes. Building 2's stairs reach 45 risers.
7. **On live.** After the flip, open 5525 Mt View Rd in the 3D and look at the drive from Mount View Rd:
   - the drive meets the line at grade, with no step at the mouth;
   - the climb to the court is even;
   - Building 1 stands on the lowered court;
   - the walls below Building 2 are as many and as tall as the harness reports.

   Then look at 468 Ponder Pl: it should be unchanged.

## 8. Order of work

1. **Main session:** run `tests.sql` C0. If the court plane is missing, stop and find out why: section 7, item 1.
2. Run C1 and C2 to record the anon md5s.
3. Apply `proposal.sql` as one migration.
4. Run A1, B1, B2, C1 and C2 again, then C4.
5. **Record the release.** `fn_engine_record_release` and `fn_engine_drift` do not cover these functions. Write the seven
   md5s into `RELEASES.md` and export the sources (E1).
6. **Do not turn the parameter on yet.** First:
   - land the Grading tab line (section 7, item 3) if wanted;
   - plan the harness run (item 6);
   - close gp-mtv.
7. Turn it on, run C3, run the harness one plan at a time, then look on live (item 7).
8. Update `docs/SITE_AUDIT_LEDGER.md` (GRD-1 court tie) with the numbers.

## 9. Risks and open points

1. **Drift cannot see this change.** The release record and `fn_engine_drift()` hash the sf_v1 and th_v3 engines and a few
   named functions, not these. Keep the md5s in `RELEASES.md`.
2. **Time.**
   - Mt View's first pass adds about 1 s on live: one estimate, one core call and four drive gradings. That comes from
     the steps timed read-only on live; the whole path is timed locally (0.3 to 0.4 s). `tests.sql` B2 and C3 must
     confirm it on live after the apply.
   - `fn_mf_level_site` stops starting passes after 6 s (`level_time_budget_s`). The added second can push it to hand the
     plan back as `leveling.pending`. The app then repeats the call (`fn_mf_level_site_app`): a slower open, not a wrong
     plan. A later pass of the same layout reuses the setting: one core call, as today.
   - `max_core_calls` (3), `time_budget_ms` (4 s) and `statement_share` (60% of the statement's timeout) bound the rest.
   - **A request never fails because of this change.** A statement timeout inside the search returns today's grading
     (`timeout`). Short of time before it starts, it returns today's grading (`out_of_time`).
   - Catching the timeout has a cost. After `statement_timeout` fires once, PostgreSQL does not fire it again for that
     statement, so the rest of that plan request runs without the 20 s cap. The guards are meant to stop the search well
     before the timeout, so this is a backstop. If it shows in the logs (`status 'timeout'`), lower `statement_share`.
3. **The terrace plan path.**
   - When `fn_mf_terrace_plan` adds an upper court for Building 2, the plan carries a building terrace. This change then
     reports `not_tried` and leaves the court where today's grading puts it.
   - If `fn_mf_level_site` then keeps that upper-court plan, the drive is not fixed on it. Today it is not kept at Mt View.
   - C3 shows which plan comes back.
4. **The estimate ranks; it does not price** (section 5, item 3).
5. **Compiled and run on a local copy, not on live.** The local copy is PostgreSQL 16; live is 15.8. The DO block's
   own checks guard the apply.
6. **The gp-mtv branch** still carries useful general tie fixes. They need their own small, reviewed change on main.
