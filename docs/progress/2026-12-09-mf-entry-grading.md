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

## Open

- Turning `mf_entry_grading.enabled` on is the owner's call.
- Unreachable entries are reported, not yet a design-check failure. Making them one would change which plans
  units-first accepts on 15 of 58 parcels, so it needs its own measurement and approval.
- The interior test fit (floorplate) does not yet draw the non-unit strip along the buried wall; the counts already
  match, but the drawing does not.
- The engine does not share one floor across bars of the same structure; the 3D does.
