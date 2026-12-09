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
