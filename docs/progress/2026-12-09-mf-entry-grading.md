# Apartment entry grading: one floor for the 3D, 2D, unit program and pro forma (2026-12-09)

Owner, 12-09: "the door exits into a drive isle, but the door is 3 ft. below grade" · "You can have a building where the
first floor is partly underground, you just can't have units along the underground area" · "The 3d, 2D, grading and
Proforma always need to work in tangent."

## Corrections first

- The engine function existed yesterday but never ran: its `training.ai_config` row (`mf_entry_grading`) was part of a
  statement that timed out waiting for confirmation, so every parameter was null and it reported "no terrain under the
  paving" on every parcel. The row is now written, with a source for each parameter.
- My first non-unit strip used half the building's short side as its depth. On wraps and podiums that marked the whole
  ground floor as non-unit (82,699 sf at 691065). It is now one home deep (mix-weighted `unit_spec.depth_ft`).
- My first buried-wall test counted any wall more than 2 ft below the ground outside. On the cohort that gave 26 buildings
  and 9.4% of GSF without homes. A civil engineer cuts that ground back. A wall now counts as buried only where cutting the
  ground back to sill height at 3:1 (the 3D grading's tie-in slope) would cross the parcel line.
- My uncommitted 3D edit kept the ground uncut against a tied building. I dropped it: the 3D cuts at 3:1 the same way the
  engine now assumes.

## What changed

**Engine (live functions, flag off).**
- `fn_mf_entry_grading(fid, plan)` takes ground from `parcel_topo.rast`, the raster the 3D view uses.
- It fits the ≤4% paving plane, sets each building's floor, and records buried wall and non-unit floor area. A building
  within the 12 ft entry walk takes its floor from the paving + 0.5 ft, if that sits within one ground story (14 ft) of
  the ground under it.
- It writes `pad_elevation_ft`, `entry_tied`, `entry_dist_ft`, `entry_gap_ft`, `entry_reachable` (ADA 405.2 ramp 1:12
  over the walk), `buried_wall_ft`, `nonunit_sf`, and `metrics.nonunit_gsf`.
- `fn_mf_apply_entry_grading` is the gate (`mf_entry_grading.enabled`, guc `mf.entry_grading`; returns the plan
  unchanged on error). It runs in `fn_generate_mf_site_plan_v2_app` before the unit program, on both paths.
- `fn_mf_unit_mix` sizes homes on (GSF − non-unit) × efficiency. Construction cost stays on full GSF, since the space is
  still built.
- `fn_mf_unit_program_feedback` splits homes across buildings by residential area, and the window fit leaves out
  buried wall.

**Frontend.**
- `generateMfPlan` puts the engine floor on each apartment building as `padElevationFt`, plus the entry and buried
  fields (`engineEntryProps`).
- `gradeMassingSite` already passes `padElevationFt` to `gradeSite` as the engine pad, so the 3D view uses the engine's
  floor rather than its own.
- `WALKOUT_MAX_FT` is the apartment ground story (14 ft), the same tie rule as the engine.
- Tests: the engine pad wins in `gradeSite`, and the mapping keeps and drops the right fields.

## Measured

**Grading alone, 58-parcel cohort (latest cached plans, `training.mf_entry_grading_run` tag `eg2_1209`).**
- 56 parcels graded; 127 buildings, 101 tied to the paving.
- 10 buildings on 9 parcels have buried wall, totalling 20,358 sf without homes (0.5% of GSF).
- **24 buildings on 15 parcels have no accessible entry**: the floor-to-paving difference is more than 1:12 over the walk.

**Full app pipeline, flag on (`eg_1209`) vs flag off (`mo13_1208`), one try each, same 58 parcels.**
- Homes went from 4,794 to 4,789. Three parcels have fewer homes, none have more: 561936 (169 → 168), 659510 (603 → 601)
  and 668808 (17 → 15).
- Failed layout rules stayed at 13; errors stayed at 6 in both runs.
- Rerunning those 3 parcels today with the flag off gives the control's counts, so the loss comes from buried walls, not
  drift.

**Mt View (660125).**
- Building 1: floor 620.5 ft, level with the court, on fill, no buried wall.
- Building 2: floor 641.6 ft, 24 ft from the paving and 16.9 ft above it, flagged unreachable. It needs a layout change
  (an upper court or a different placement); grading cannot fix it.

Release recorded: `mf_entry_grading_2026-12-09`; `fn_engine_drift()` empty. Snapshot:
`supabase/engine_snapshots/mf_entry_grading_2026-12-09.sql`.

## Turned on (owner approval, 12-09)

`mf_entry_grading.enabled = true`. Checked as anon with no session override: Mt View building 1 at 620.5 ft (tied),
building 2 flagged unreachable; 668808 has 1,813 sf without homes (15 homes).

## Accessible entry as a layout rule: measured, not enabled

The owner asked for the rule to be measured first. What was built (it only runs under guc `mf.entry_rule`, or
`mf.entry_check` for report-only):
- a design check `entry_accessible`;
- the rule appended to `fn_mf_layout_rules()`;
- units-first grades each candidate scheme before scoring it.

Results, one try each on 58 parcels, against a report-only control (`ec2_1209`):
- Homes went from 4,789 to 4,827, but only 2 parcels changed. Each swapped to a scheme with accessible entries and
  more homes (408061: 69 → 76; 691065: 303 → 334).
- Those swaps are worse plans. Units-first counts failed layout rules, so it traded the entry failure for other
  failures. 408061 went from 1 failed check to 4 (pavement in front, open land, pavement share, usable green). 691065
  went from 2 to 6 (parking attached, buildings facing streets, amenity, and others).
- Entry failures went from 10 to 8. The other 8 are not fixed by any existing scheme.
- Not enabled. A useful rule needs two things: comparison check by check rather than by count, and a layout that reacts
  to terrain (an upper court, or placing buildings at the level of the paving they open onto), so there is a scheme
  that actually fixes the entry.
- A first control run (`ec_1209`) is void: the check failed on a name clash (`b`) and recorded nothing. That run was
  inside the check's error handler and gated off, so live plans were not affected.

Snapshot: `supabase/engine_snapshots/mf_entry_rule_measured_2026-12-09.sql`. Release recorded; drift empty.

## Afternoon: joined bars, entries per structure, buried wall in the ground-floor plan

**Corrections first.**
- The engine graded every bar on its own, but the 3D puts bars that touch (within 1.5 m) on one floor. With engine
  floors overriding the 3D, an L or a wrap could have shown a step between its legs. The engine now uses the same
  grouping: one floor per structure, the highest floor any bar's walk gives, otherwise the mean of the bars' ground.
- Buried wall was only checked on buildings tied to the paving. It is now checked on every building, since the
  no-homes rule applies to all.
- With shared floors, accessibility checked bar by bar flagged 4 more parcels. They were all wraps: one bar meets the
  paving and the others face paving 3–7 ft lower. A wrap is one building inside, so `entry_reachable` is now judged per
  structure (at least one accessible entrance), and each bar keeps `door_reachable`. IBC 1105.1 asks for 60% of public
  entrances, so this is the minimum, not the full test.

**Measured** (`eg3_1209` vs `ec2_1209`, full app, one try each): homes went from 4,789 to 4,788 (660004: 57 → 56);
failed layout rules stayed at 13; errors stayed at 6.

**Cohort grading** (`eg4_1209`): 24 unreachable structures on 15 parcels, 26 bar doors, 14 bars with buried wall,
51,091 sf without homes. The space without homes rose from 20,358 sf because buried wall is now checked on untied
buildings too.

**Interior plan.**
- The engine writes the buried stretches as lines (`buried_wall_geom_2274`; length equals `buried_wall_ft` on the
  test buildings).
- `generateMfPlan` projects them to the canvas (`buriedWall3857`), and the scene carries them in local feet
  (`buriedWallFt`).
- `groundFloorPlate` turns any ground-floor home with at least 4 ft of wall along a buried line into "Storage /
  mechanical (below grade)", before the lobby and amenity rooms are chosen. Only wall running alongside the line
  counts: a party wall meeting it end-on does not.
- Tests cover the mapping and the ground floor. `portfolioExteriorMesh.test.ts` fails on clean main as well; it is
  not from this change.

## 2D plan and sheet mark the buried wall

The site plan canvas and the printed sheet draw the engine's buried first-floor wall with the civil symbol: a heavy
line with ticks on the ground side. The canvas adds the label "Below grade · no homes" when the stretch is long enough
on screen. It is the same line the 3D ground floor and the home count use. The helper is
`scene/buriedWall.ts` (`buriedWallTicks`), with tests.

## Accessible entrance: the governing rule, not a ramp test

**Correction.** I had been testing entrances against an ADA ramp slope (1:12 over the straight walk to the nearest
paving). That is not the rule for private apartments.
- The Fair Housing Accessibility Guidelines (24 CFR 100, Requirement 1) govern, and Metro enforces IBC 2024 with
  Chapter 11 unamended (BL2025-898; project doc `strategy/metro-adopted-codes-2026-11-16.md`).
- My test was too strict on steep walk-ups and ignored elevators. The engine now applies the rule as written.

**The rule as now applied.**
- **Accessible:** a bar's planned entrance (its point nearest the paving) has a walk no steeper than 8.33% to some
  arrival point within 50 ft (or to the nearest one if none is within 50 ft).
- **Exempt for terrain (IBC 1107.7.4):** only all of these together:
  - the site has two or more structures without elevators;
  - the entrance is at least 10% from every arrival point within 50 ft (item 2);
  - the accessible share of those structures' ground floors, by footprint, is at least the share of the site under
    10% slope before development, and never under 20% (item 1).
- **Not exempt:** elevator buildings (four or more residential stories, the same rule as the floor plate) and
  single-walk-up sites.
- Each structure carries `entry_access` and `entry_access_reason`. The plan carries the site figures
  (`site_flat_share`, `site_accessible_share`, `site_accessible_share_required`).
- **Source caveat:** I read 1107.7.4 from an adopting jurisdiction's text (Chicago 18-11-1107.7.4) and HUD guidance,
  not from the 2024 model code itself. Confirm it with the code official.

**Cohort** (`eg5_1209`, cached plans): 105 structures accessible (51 parcels), 13 exempt for terrain (5 parcels),
6 not accessible. Under the ADA ramp test it was 24. The 6:
- **Elevator buildings on steep ground:** 469303 (finished slope 20.5%), 488614 (23.9%) and 668663 (37.6%).
- **Single walk-up, no reduction allowed:** 674370 (70.7%) and 679632 (13.5%).
- **Entrance at 8.8%, between the 8.33% walk limit and 10%, so it must be made accessible:** 660004. A small
  regrade fixes this one.
- **Mt View (660125):** building 2 is now a legitimate terrain exemption. The site was 16% under 10% slope before
  development, so 20% applies, and building 1 gives 77%. It still needs stairs from the court to its door: about
  17 ft of rise.

Homes do not change; this changes the classification only. Snapshot:
`supabase/engine_snapshots/mf_entry_access_ibc_2026-12-09.sql`. Release recorded; drift empty.

## Open
- The 6 not-accessible structures above need a layout fix (an elevator building on steep ground needs an entry court at
  its floor level), or a regrade for 660004.
- Stairs and walks from the paving to exempt or stepped entrances are not drawn yet.

## Evening: entrances placed along the wall, entry ramps and stairs, the court set for the entrances

**Correction first.** The "6 not accessible" above came from cached plans (`eg5_1209`). Regenerating the same 58 parcels
through the live app (scratch tag `live_1209`) gives 3 not accessible (660004, 674370, 679632, all walk-ups) and 5 exempt.
The three elevator buildings (469303, 488614, 668663) already pass on today's plans.

**Engine** (`fn_mf_entry_grading_core`, wrapped by `fn_mf_entry_grading`; release
`mf_entry_door_route_court_shift_2026-12-09`, snapshot `supabase/engine_snapshots/mf_entry_door_route_court_shift_2026-12-09.sql`):
- The door is no longer fixed at the bar's point nearest the paving. Every `sample_ft` along the bar's outside wall is a
  candidate. The engine keeps the shortest walk that stays at or under 5% (`walk_max`, IBC 1012.1), else the shortest
  ramp at or under 8.33%, else the gentlest route, to an arrival point within 50 ft.
- Each structure's primary entrance (the bar with the gentlest route) carries `entry_route_geom_2274` (door to
  paving), `entry_door_geom_2274`, `entry_route_kind` (`walk` / `ramp` / `stairs`), `entry_rise_ft` (door minus paving),
  `entry_route_ft`, and `entry_risers` + `entry_stair_run_ft` (7 in risers, 11 in treads, a 4 ft landing every 12 ft:
  IBC 1011.5.2, 1011.8) or `entry_ramp_runs` (30 in of rise per run: IBC 1012.4).
- When a structure still has no accessible entrance, the court is moved 1 ft at a time up to `court_shift_max_ft`
  (5 ft, an engineering assumption) either way, nearest first. The first shift that fixes more structures is kept
  (`entry_grading.court_shift_ft`, `court_shift_reason`).
- `entry_grading.court_plane_pts_2274` gives three points on the court plane, so the 3D paves the engine's court.

**Measured** (58 fresh live plans, `live_1209` → `v2t_1209`, grading only, one try each):
- Not accessible: 3 → 0 structures. 660004 is fixed by moving the door; 674370 by lowering the court 3 ft (now a 1:12
  ramp); 679632 by lowering it 2 ft.
- Exempt for terrain: 5 → 4 structures, all with entry stairs (Mt View building 2: 31 risers, 17.6 ft).
- Walks 93, ramps 4, stairs 4.
- Floors and space without homes are unchanged on every parcel, so homes and the pro forma do not move.
- Checked as anon through PostgREST on 674370: court −3 ft, ramp, accessible, 19 homes.

**Frontend.**
- `engineEntryProps` maps the route (`entryRoute3857`, kind, rise, risers, ramp runs) and the court points
  (`courtPlanePts2274`).
- The site plan canvas and the sheet draw the route from `scene/entryRoute.ts`: a dashed line for a walk, chevrons up
  the slope for a ramp, treads for stairs, with a label.
- The 3D (`gradeSite`) paves the engine's court plane (`engineCourtPlane`) instead of refitting the ground. This
  matters once the engine moves the court.
- Fixed while here: the buried-wall label on the canvas was drawn with plain `fillText` in the y-up world frame, so
  it came out upside down. It now uses `drawSheetText`, like the other plan labels.
- Not done: the 3D does not model the stairs or ramp as steps. The ground there follows the existing entry-walk design.

The test function `fn_mf_entry_grading_v2t` is still in the database, because dropping it asked for a confirmation
that nobody answered. Nothing calls it.

## One entrance on every view; entry ramps and stairs built in 3D

- **The facade door is placed at the engine's door.** When a building carries the engine's entrance route, the 3D
  facade puts its door on the wall where the route starts, in the bay at that point (`engineDoorWall` in
  `ui/massingData.ts`, `siteEntryAlong` in `architecture/block.ts`). This replaces the street-facing choice
  (`chooseEntryFace`) for those buildings.
- The frontend's entry walk and the sheet's entry marker both start from the facade door. So the 3D door, the entry
  walk, the sheet marker and the engine's ramp or stairs now start at the same place.
- **Ramps and stairs in 3D.** `render3d/entrySteps.ts` builds the engine's route as solid concrete, measured from the
  building's pad: one tread per riser the engine counted, or a ramp in 0.3 m slices. It runs from the door down (or up)
  to the engine's court. A walk is still laid by the walk grading.
- One fewer type error than main: the architecture options type now declares `siteEntryFace`.

## Parking at the level of the building it serves (owner, 12-09, 330 Athens Way)

Owner: "People don't want to park at the bottom of a hill and then walk up to their apartment building." · "You can have
a few steps up to your building, but not 20'."

**330 Athens Way (701867, RM15, 4 buildings, 88 homes).** Building C's entrance is 20.7 ft above its parking and 56 ft
away. The ground under it falls 44 ft (431.6–476.0). Grading can't fix that: a floor tied to the court would be buried
more than three stories at the back. An earlier generation of the same parcel (scratch `live_1209`) drew 3 buildings,
all within 0.4 ft of their parking.

**Engine** (release `mf_entry_climb_2026-12-09`, snapshot `supabase/engine_snapshots/mf_entry_climb_2026-12-09.sql`):
- `entry_climb_ft` on each structure: the rise between its primary entrance and its arrival point on the parking,
  either way. `entry_climb_ok` compares it with `mf_entry_grading.entry_climb_max_ft`, which is 3 ft: "a few steps",
  five 7 in risers. It is a setting.
- `entry_grading.climb_fails` counts the structures over the limit.
- The court shift now tries every shift from −5 to +5 ft. It keeps the one with the fewest inaccessible entrances, then
  the fewest climbs over the limit, then the smallest move.
- New design check `entry_climb` names each building over the limit ("a building 20.7 ft above its parking (limit 3
  ft): needs parking at its level"). It is reported on every graded plan but is not a layout rule. Layout rules are
  compared by count, and the generator's other schemes don't fix it (below), so making it a rule would only trade it
  for other failures.

**Measured** (58 fresh live plans regraded, `climb0_1209` → `climb1_1209`):
- Over the limit: 7 structures on 6 parcels → 4 structures on 4 parcels: 660125 (17.6 ft, Mt View building 2),
  660274 (11.6), 660366 (11.8) and 669448 (14.7). 674370 (court −5 ft) and 679632 (court −3 ft) now meet it; on 660366
  a −1 ft shift fixed its 3.6 ft entrance.
- Accessible entrances unchanged (none fail); space without homes unchanged on every parcel.

**The generator's other schemes don't fix it** (660125, `training.mf_climb_candidates`): perpendicular, L and street-bar
all give 32 homes with the same 16.2 ft climb. Free-pack fixes the climb but gives 18 homes and fails 6 layout rules.

**The real fix is not built yet:** an upper parking court at the building's level, reached by its own drive from the
main court, kept under the drive grade limit. The paving then becomes several surfaces instead of one plane, in the
engine and in the 3D grading.

## Larger buildings on a level court instead of a building up the hill

Owner, 12-09: "Or you can just make the building and current parking larger" and "the entire name of the game is
optimization of the site". The engine now tries that on every plan with a building over the climb limit, and keeps it
when it doesn't cost homes.

**Engine** (release `mf_level_site_2026-12-09`, snapshot `supabase/engine_snapshots/mf_level_site_2026-12-09.sql`):
- `fn_mf_level_site` keeps the ground under each building over the limit, plus 10 ft, free of buildings, and lays the
  site out again through the same steps the app runs: plan, notes, parking field, grading, market unit program. It
  makes up to 2 passes, each one adding the buildings still over the limit.
  - The ground is passed as guc `mf.no_build_2274`. `fn_mf_solve_core` removes it from the building area and adds it to
    `avoid`. `fn_generate_mf_site_plan_v2` drops a frontage or podium alternative that stands on it
    (`fn_mf_plan_hits_no_build`).
- **When a pass is kept:** it has fewer buildings over the limit, fails no more layout rules, and keeps at least
  `level_homes_keep_min` (90%, adjustable) of the homes. Otherwise the plan stays as it was and the `entry_climb`
  check still names the building. Those sites are the case for an upper parking court.
- The app runs it on its own plans only, never on a plan the user is shaping (pins, another option).
- **Time:** the browser's API requests stop at 20 s. A pass starts only while its request is under 6 s
  (`level_time_budget_s`). Otherwise the plan comes back with `leveling.pending` and `leveling.resume`, and the app
  sends it to `fn_mf_level_site_app` for the next pass (`generateMfSitePlanV2`, at most 3 follow-up requests).
  - Through the live API, 669448 took three requests of 7.1 s, 10.5 s and 6.9 s. 330 Athens Way took two of about
    11 s each.
- **Grading is about three times faster, with identical results on all 58 test parcels** (`climb1_1209` regraded as
  `regrade_1209`: same inaccessible entrances, climbs and court shifts on every parcel):
  - Arrival points are prefiltered to the building's surroundings: 1.23 s to 0.66 s per grading on Athens.
  - Court shifts are tried only in the direction that lowers the failing entrance's rise.
  - No shifts are tried when every climb over the limit exceeds it by more than `court_shift_max_ft`.

**Measured on the five test parcels with a building over the limit** (`lvlB_1209`, `lvl_http*_1209`, `h669448_*`):

| Parcel | Before | Leveled | Kept |
|---|---|---|---|
| 701867 330 Athens Way | 4 buildings, 2 over (21.6, 9.2 ft), 88 homes | 3 larger buildings, 0 over, 88 homes, no failed checks | yes |
| 660125 Mt View | 1 over (17.6 ft), 32 homes | 0 over, 32 homes | yes |
| 669448 | 1 over (14.7 ft), 78 homes | 0 over after 2 passes, 78 homes | yes |
| 660274 | 1 over (11.6 ft), 37 homes | 0 over, 31 homes (−16%) | no, left for an upper court |
| 660366 | 1 over (11.8 ft), 145 homes | 0 over, 99 homes (−32%) | no, left for an upper court |

The other 53 parcels have no building over the limit, so leveling doesn't run on them.

**Still to build:** the upper parking court, for 660274 and 660366. The engine would then compare it with leveling by
homes and value and keep the better one.

## Upper parking court at the building's level

Release `mf_terrace_plan_2026-12-09` (snapshot `supabase/engine_snapshots/mf_terrace_plan_2026-12-09.sql`).

- **`fn_mf_terrace_plan`** builds a parking terrace for each building over the climb limit:
  - The paving within `terrace_radius_ft` (30 ft) of its entrance is set level with its floor, less the 0.5 ft entry
    rise, with a retaining wall around it.
  - The largest piece of drive aisle leaving the terrace becomes its ramp back to the court. The ramp is no steeper than
    `terrace_drive_grade_max`, which is 12% (an engineering assumption; the Metro text is still to be confirmed), with
    the court's own 4% included.
  - Stalls opening onto the ramp are lost, because a stall can't stand on more than 5%.
  - The plan is regraded with the terraces. `fn_mf_entry_grading_core` now reads every paving elevation through
    `fn_mf_terrace_z`, and without terraces its results are identical to before (checked on 4 parcels, buildings and
    grading byte for byte).
- **`fn_mf_level_site`** tries the terrace first. It keeps it only when every climb is fixed, no more layout rules
  fail, and parking still meets the requirement, so no homes are lost. Otherwise it records the terrace's figures in
  `leveling.tried` and goes on to lay the site out again.
- **3D:** `terracedPlane` in `render3d/terrain.ts` paves each terrace at its level and its ramp, using the same rule as
  the engine (`parkingTerraces2274` on the buildings). The 2D outline of the paving is unchanged.

**Measured:** the terrace fixes every climb it serves, but its ramps run 165 to 211 ft (11 to 18 ft of rise at 8% net),
and the stalls along them leave the parking short on every test parcel:

| Parcel | Ramp | Stalls lost | Short of the requirement |
|---|---|---|---|
| 660274 | 211 ft | 23 | 21 |
| 660366 | 165 ft | 46 | 36 |
| 660125 Mt View | | 36 | 36 |
| 669448 | | 34 | 26 |
| 701867 Athens (2 terraces; one climb still over) | | 79 | 79 |

So on these sites the engine keeps laying the site out again: Athens, Mt View and 669448 are fixed with no homes lost.
660274 and 660366 still carry the `entry_climb` check. Making the terrace pay needs the parking re-laid around its
ramp, so the lost stalls are found elsewhere on the site. That is the parking field's job, and the next step.
