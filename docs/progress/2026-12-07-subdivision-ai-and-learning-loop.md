# Subdivisions on AI + engine, the realism check, and the learning loop (2026-12-07)

Owner, 2026-12-07: "We need to do AI + Engine on all 3." and "Do all of them" (steps 2–5 of the self-improving plan).
Design rule from the owner the same day (general, not lot-specific): lots share a common rear line and touch their
neighbours on the sides; only the front meets the street, unless a side or rear meets amenity or green space.

## Corrections first

- The first two grammar-competition cohort runs (`c24`/`c25`) were invalid: a variable named `C` clashed with a CTE named
  `c`, the competition errored on every parcel and the cohort fell back silently. Fixed; `c26` is the valid run.
- Letting every street grammar compete looked like +33% lots on recorded-plat sites, but those runs skip terrain. With
  terrain read (110-parcel cohort, 99 finished) it changed nothing: 678 = 678 lots, 73 = 73 passes, +39% time. Left off.
- Steep-slope land is not in the model's input yet: only 30 of 1,683 training sites have terrain.

## Step 2: realism check for subdivisions

| Model | Features | Score |
|---|---|---|
| `realism_sf_v1` | lot shape, ROW share, corner share, lot-size spread | dev AUC 0.97; holdout AUC 0.92 (n = 10, aggregate) |
| `realism_sf_v2` (live) | v1 + clean 4-sided lots, lots on leftover land, lot-to-lot contact (`fn_sf_edge_features`) | leave-one-site-out AUC 0.946 vs 0.865 for v1 on the same 93 rows |

The owner's rule, measured on 44 plat sites vs the engine on the same sites:

| | Built plats | Engine |
|---|---|---|
| Clean 4-sided lots | 64% | 19% |
| Typical corners per lot | ~5 | ~9 |
| Lots with a side or rear on leftover land | 0.5% | 4.8% |
| Lot edges touching other lots | 63% | 57% |

Two fixes tried, both off (`training.layout_check_params`): a common rear line at 1.21 × lot depth with the land behind
as common open space (lots 571 = 571, clean lots 24% → 25%), and a nearest-frontage rebuild of each block (wedges at
block corners). The odd lots come from street layouts that are not parallel, so the fix belongs in the street layout.

## Step 4: AI + engine on subdivisions

`public.fn_sf_ai_design(fid, opt, arm)`: the engine's plan plus 4 layouts from the live street-layout model (g2), each
run through the sf_v1 engine; pick = code gates, then most lots, then the realism check among plans tied on lots.
Control arm: the same number of random rule-pattern designs.

45 cohort parcels with a plan (all picks code-clean):

| | Lots | Parcels gained | Parcels lower |
|---|---|---|---|
| Engine default | 435 | | |
| + model (4 tries) | 460 | 10 | 0 |
| + control (4 random designs) | 446 | 6 | 0 |

18 s average, 86 s max. g2 run twice on the same 40 parcels: 375 and 374 lots.

App path: `fn_sf_ai_design_app` through `engine-long` v8 (deployed); a model pick is cached in `training.sf_ai_cache`
and `fn_sf_v1_plan_app` returns it on the redraw with grading as before. Checked as a signed-out browser: 309819 went
from 12 to 15 lots with 14 houses, no code fails. The app change is PR #415.

## Step 3: the model sees held land

Layout model format 5 (`holds_ctx`, PR #413, deployed): flood hazard area and wetland inside the site follow the
outline. Training data `training.fn_layout_export_v5`; requests carry `holds` from `training.fn_ml_site`.

Same data, same 20-minute training:

| | Held-out share (85 sites, aggregate) | Validation share | Validation loss |
|---|---|---|---|
| g2 (live) | 0.500 | 0.453 | 3.388 |
| g3h (held land) | 0.476 | 0.402 | 3.408 |
| g3c (no held land) | 0.512 | 0.447 | 3.389 |

g3h did not help and was not promoted.

## Step 5: promotion gate and learning cycle

- `training.fn_model_promote(kind, candidate, incumbent, metric, cand, inc, n, evidence, hard_ok)` records every
  decision in `training.model_promotion` and moves the live pointer only when the candidate wins.
- `training.fn_learning_cycle_start(candidate)` / `fn_learning_cycle_step(id)`: fresh data → train → held-out check →
  cohort check at equal tries against the live model → gate → promote on the model service. No schedule is set up.
- Decisions so far: `realism_sf_v2` promoted over v1; g2 + engine promoted over the engine alone (`sf_ai_design.live`);
  g3h rejected; g3c rejected by the cohort check (377 vs 390 code-clean lots) despite a slightly higher held-out share.

2026-12-08, cycle 3: g4 (same settings as g2, 60 min, patience 8) held-out 0.511 vs 0.500, validation 0.416 vs 0.453;
cohort 388 vs 392 code-clean lots on 49 paired parcels: not promoted. Longer training alone does not beat g2; the next gain
needs new data (more traced plats, app runs) or a new input, not more steps.

Snapshot: `supabase/engine_snapshots/sf_ai_design_learning_cycle_2026-12-07.sql`. Release recorded; drift empty.

## 2026-12-08: parallel streets, trail fix

- `training.fn_sf_parallel_layouts(fid, lot_d, row)`: two street layouts per site, spaced 2 x lot depth + row width
  (parallel to the frontage with an entry street; perpendicular to the frontage joined by a cross street at the far end).
  The engine cuts and tests them like model layouts.
- Equal tries, same cohort: default + 2 parallel layouts 357 lots vs default + 2 random rule designs 353 (default 345; 39
  parcels). Model 4 + parallel 2 vs model 6: 356 vs 349 lots, realism of the pick 0.386 vs 0.294 (38 parcels; 7 parcels
  more, 4 fewer from model sampling). Promoted: the app now runs model + parallel (`sf_ai_design.app_arm`).
- The greenway trail ran past the site line and across lots (0 24th Ave N: 83 ft outside the parcel, 410 ft inside
  lots). `fn_sf_v1_plan` now keeps the trail to open land on the site and notes what it dropped.
- App guard: a background pick redraws only over the engine's default plan and never with fewer lots, so a pattern the
  competition chose (20-lot neighborhood plan over a 15-lot default on 0 24th Ave N) stays.

## 2026-12-08: every lot reaches a street

- Correction: the finishing pass joined leftover pieces to the neighbour with the longest shared line. A flag lot's pole is
  drawn as its own piece, so the pole went to the lot in front and the lot behind lost its way to the street.
- `fn_sf_v1_fix_access` (before the finishing pass, live via `layout_check_params.fix_access_live`): a pole piece joins the
  lot behind it; a lot still under `flag_min_frontage_ft` on a street gets a 20-ft pole cut through one or two lots in front
  when each keeps the minimum area and its frontage; otherwise it joins a neighbour. One house per lot is kept.
- Cohort layout checks (103 plans): lots with no street access 22 -> 2; plans passing every check 34 -> 38; lots 514 -> 509
  (5 parcels each lose a lot that had no access). Cohort guard (80 of 110 parcels finished): passes 58 = 58, none lost.
- Parallel-street layouts v2 (whole-site spacing, four directions): drawn and compared on two sites, worse than v1 on both;
  not used.

## 2026-12-08: driveways to the street, houses square on curves

- Correction: my first driveway patch only covered one branch of the finishing pass, so it fixed nothing on the case I tested
  (692464: 2 drives still short). The drives that came up short were the ones crossing a common strip between the lot and
  the road; the patch did not allow crossing it.
- Correction: the check for crooked houses was partly noise. On a curved frontage (a cul-de-sac bulb) the frontage is many
  short pieces, and the finishing pass and the check could pick different nearest pieces when two were the same distance.
  Then the pass called a house square and the check called it 20 degrees off.
- `fn_sf_v1_finish`, last pass over every drive: a drive that stops short of the paving or the street line is carried there
  when the run stays on its own lot (any length; straight, or with one turn at a lot corner when a hole or bend is in the
  way), or when the run is at most 4 driveway widths and crosses no other lot. It never goes through another house. The finish
  output reports `drives_carried_to_paving`.
- `training.fn_lot_front_dir`: the street direction a house faces is the frontage within `front_dir_window_ft` (25 ft) either
  side of the point nearest the house, read as one chord. On a curve that is the local tangent. When that window still bends
  past `front_chord_bend_max` (0.3), it is a corner, and the old nearest piece is used. The finishing pass and the check both
  use it.
- The check no longer counts the whole parcel as a leftover piece on plans that have no lots (the 5 "orphans").
- Cohort layout checks, 105 plans, lc9_1208 -> lc12_1208:
  - drives not reaching the street: 27 -> 5
  - plans passing every check: 38 -> 55
  - lots: 518 = 518
  - crooked houses: 34 -> 17 by the new measure, but 34 -> 40 by the old nearest-piece measure (`fn_layout_checks_v1`, kept).
    The two measures disagree on curves. I think the new one is the right reading, but this is a change of measure, not
    proof the houses got squarer.
- Cohort guard c28_finish_1208 vs c27_access_1208, 74 common parcels: lots 452 = 452, passes 54 = 54, none lost.
- Still open:
  - 5 drives that need more than one turn.
  - One-lot plans on big parcels put the house far from the street. 675128 now gets a drive of about 1,500 ft. That one is
    house placement, not the drive.
  - 17 houses that cannot be turned square without leaving their setbacks.
- Release `sf_finish_drives_and_front_dir_20261208`; drift empty. Source: `supabase/engine_snapshots/sf_finish_drives_front_dir_2026-12-08.sql`.

## 2026-12-08: apartments, most homes first (switch built, off)

The owner's case is 2622 W Heiman (RM40, 3.25 ac, 129 homes legal). The app shows 102. Three things held it there:

- `fn_mf_solve_core` builds the floor-area corner of the max-buildout frontier: 102 homes averaging 1,550 sf. The other corner is
  129 homes averaging 950 sf.
- `fn_mf_unit_mix` picks the mix with the highest NOI. It does not pick the mix with the most homes.
- The owner's note (3 perpendicular bars, 65 ft deep) is realized through the cached model massing. That version tops out at
  112,762 sf.

The change sits behind `training.ai_config` `mf_objective` (`gsf` = current behavior; `units`), or guc `mf.objective`:

- `fn_mf_solve_core`: build the units corner, using its parking ratio.
- `fn_mf_unit_mix`: most homes first, then NOI.
- `fn_mf_ai_realize`: try every step, and keep the most homes.
- `fn_mf_units_first_pick`, new, called in the app function after the notes are applied: compare against the engine
  schemes in `mf_units_regimes`. It never accepts more failed layout rules. A plan steered by notes stays when it is within
  0.98 of the best.

Measured with run `mo1_1208`: the app call both ways on the 58 cached apartment parcels.

- 52 drew both ways; 6 failed both ways.
- Homes: 4,384 -> 4,759. 30 parcels gained, none lost.
- Layout-rule fails: 18 -> 16, none worse.
- 2622 W Heiman: 105 -> 129.
- Tries are not equal: the units path solves up to 4 more schemes.

Live 2026-12-08 after the owner approved it.

- Correction: my first version read `training.ai_config` directly inside `fn_mf_solve_core`, which runs with the caller's
  role. The app's signed-out role cannot read that table. For about an hour, every apartment plan requested while signed out
  failed with "permission denied for table ai_config". The setting is now read through `public.fn_mf_objective()`, a
  security-definer function.
- Checked as a signed-out user (`training.fn_anon_rpc`): 2622 W Heiman returns 129 homes, the `perpendicular:exact` scheme,
  153,010 sf. The plan notes "your notes gave 121 homes; this scheme gives 129".

## 2026-12-08: apartment parking drawn as real stall rows (live)

Owner, on 2622 W Heiman: "This parking plan isn't logical."

- What was wrong: the engine draws parking as 18-ft ribbons that wrap around buildings and drives, then labels each one with
  a stall count worked out from its area. The app's own stall check found 0 whole 9 x 18 stalls opening onto an aisle on
  Heiman, against 193 claimed. Separately, `parking.stalls` held only the last bay's count, which is where "39 in the engine
  summary" came from.
- `fn_mf_parking_field`: the parking area is the parcel minus the side setback, the buildings plus a 6-ft walk, and the
  amenity. It is filled with double-loaded modules (stall depth + aisle + stall depth, from the brief) and one spine aisle
  from the old drive's street entry. Every stall is a whole 9 x 18 rectangle that opens onto the connected network. It tries
  the frontage and building directions, turned 0 and 90 degrees, at 4 module offsets, and keeps the layout with the most
  stalls.
- `fn_mf_apply_parking_field`:
  - Keeps the stalls nearest the buildings until the homes' requirement plus a 2% reserve is met, with the aisles that serve
    them and the spine as far as they reach.
  - Bays are runs of 3 or more stalls in a row, each with its own count, and the plan's totals are the sum of the bays.
  - Gate: the swap is kept only when it fails no more layout rules than the plan it replaces.
  - Wired into the app function. Live 2026-12-08 after the owner approved it. Checked as a signed-out user: 2622 W Heiman
    gives 129 homes and 200 whole stalls.
- Heiman (image `img/2026-12-08-heiman-parking-field.png`): 198 whole stalls on double-loaded aisles, 129 homes. Same 3 soft
  fails as before: pavement share, open land share, usable green.
- Run `mo6_1208` against `mo2_1208` (53 apartment parcels, both with the most-homes setting on):
  - Field applied on 15 parcels.
  - Gate refused it on 8.
  - The rest were not eligible: structured parking, or no street entry on the old drive.
  - Layout-rule fails: 15 = 15, none worse.
  - Homes: 4,298 -> 4,320. 2 parcels gained, where the real field holds more stalls. 1 lost 3 homes (598004: 29 stalls
    claimed, 24 real).
- Not yet:
  - Dead-end aisles get no turnaround.
  - The 8 gated parcels: their fails are mostly pavement per stall on small sites and fire reach where the old drives
    served the buildings.
  - Parcels whose old drive has no street entry.

### Parking field v2 (live, 2026-12-08 evening)

- Correction: my edit introduced a geometry error on parcel 659510 (603 homes). For about 20 minutes, the app returned an
  error instead of a plan for that parcel. The redraw now runs inside a wrapper: on any error the plan comes back unchanged,
  with the reason in `parking_field.reason`. 659510 again returns its 603-home plan.
- No stalls in the front zone between a building and its street. The zone uses the same geometry and thresholds as the
  `no_pavement_in_front` check, and the spine aisle may still cross it.
- Trim fix: the trim kept only aisle pieces right next to the kept stalls. That cut the aisle between the spine and the
  stalls, so the trim gave up and kept every stall (587 stalls for 79 needed on 553073). It now keeps each serving aisle from
  the spine out to its kept stalls.
- Run `mo7_1208` vs `mo2_1208` (58 parcels):
  - Applied on 22 (was 15). The gate refused 1 (was 8).
  - Layout-rule fails: 16 -> 15, none worse.
  - Homes: 4,156 -> 4,178 on the 51 that drew both ways.
- Still open: no turnaround at the end of dead-end aisles.

### Parking field v3: a new street entry (live)

- When the old drive stops short of the street, the redraw now draws a new entrance, one aisle wide. It runs square from the
  frontage to the old drive, or to the parking area when there is no old drive inside the setbacks.
- Run `mo8_1208` vs `mo2_1208` (58 parcels):
  - Applied on 29 (v2: 22). The gate refused 2.
  - Layout-rule fails: 16 -> 14, none worse.
  - Homes: 4,759 -> 4,777.
  - 2 parcels lose homes because fewer stalls fit than the old drawing claimed: 428668 (20 claimed, 13 real, 16 -> 12 homes)
    and 598004 (29 claimed, 24 real, 23 -> 20 homes).
- Still not applied on: structured-parking plans; 2 parcels where the redraw hits a geometry error (the wrapper returns the old
  parking); and a few parcels with no usable frontage line.
- Source: `supabase/engine_snapshots/mf_units_and_parking_field_2026-12-08.sql`.

### Parking field v4: spine out of the front zone; cross aisles tested and kept off (live)

- Correction: my first try at cross aisles went live on its first test. For a few minutes it sent 2622 W Heiman back to its
  old parking: the new layout put a drive along the street front, the gate refused it, and the plan fell back. I turned the
  cross aisles off (`max_dead_end_ft = 0`) and Heiman again gets the redrawn parking.
- The spine aisle now stays out of the front zone, except where it is the entry itself. One orientation had laid it along the
  frontage.
- Cross aisles every `max_dead_end_ft` either side of the spine, so no aisle dead-ends farther than that. This is built, and
  can be switched on through `mf_parking_field.max_dead_end_ft` or guc `mf.dead_end_ft`. The 150 ft figure is the IFC 503.2.5
  dead-end limit for fire apparatus roads, applied to parking aisles as an assumption.
- Measured against `mo2_1208` (58 parcels):

| | Field applied | Gate refused | Layout-rule fails (16 before) | Homes (4,759 before) |
|---|---|---|---|---|
| v4, cross aisles off (`mo10_1208`), live | 28 | 1 | 11 | 4,777 |
| v4, cross aisles at 150 ft (`mo9_1208`) | 21 | 8 | 12 | 4,792 |

- Cross aisles stay off. With them on, the gate refuses 7 more parcels, and those keep the old drawn parking. Their higher
  home count comes partly from those 7 keeping their claimed (not fitted) stalls.
- Source: `supabase/engine_snapshots/mf_parking_field_v4_2026-12-08.sql`.

### Parking field v5: cross aisles on, with a fallback (live)

- Cross aisles every 150 ft are now on (`mf_parking_field.max_dead_end_ft = 150`).
- When the gate refuses the layout with cross aisles, the wrapper retries without them. A parcel gets the dead-end-limited
  field where it passes, the plain field where only that passes, and the old parking only when neither passes.
  `parking_field.cross_aisles` says which one the plan got.
- Run `mo11_1208` vs `mo2_1208` (58 parcels):
  - Applied on 28: 21 with cross aisles, 7 without. The gate refused 1.
  - Layout-rule fails: 16 -> 12, none worse.
  - Homes: 4,759 -> 4,792, none fewer.
- Compared with v4 without cross aisles (11 fails): one more layout-rule fail overall, in exchange for no dead-end aisle over
  150 ft on the 21 parcels that take them.
- Checked as a signed-out user: 2622 W Heiman gives 129 homes, 204 stalls, cross aisles every 150 ft.
- Average app call on the cohort: 6.9 s (max 27 s).

### Parking field v6: geometry hardening (live)

- 5 parcels were falling back to the old parking because of geometry errors: GEOS topology exceptions and one plan element
  with GeoJSON that would not parse. Plan elements are now read through `fn_try_geojson_2274` (a bad element is skipped), and
  the working geometries are snapped to 0.01 ft and made valid.
- Correction: my first version also ran "make valid" on the stall cells. That merged touching stalls into one shape and broke
  the stall count. For about 15 minutes, 14 cohort parcels fell back to the old parking (nothing errored). Fixed: the stall
  cells stay separate shapes.
- Run `mo13_1208` vs `mo2_1208` (58 parcels):
  - Applied on 32 (v5: 28), 22 of them with cross aisles.
  - Redraw errors: 1 (v5: 5). The gate refused 1.
  - Layout-rule fails: 16 -> 13, none worse.
  - Homes: 4,759 -> 4,794, none fewer.
- Source: `supabase/engine_snapshots/mf_parking_field_v6_2026-12-08.sql`.

## 2026-12-09: building floors set from the paving they open onto (3D grading)

Owner, 5525 Mt View Rd (parcel 660125): "You have the building looking directly into the wall, and the door exits into a
drive aisle, but the door is 3 ft. below grade."

- Cause: the 3D grading for apartment plans (`render3d/terrain.ts`, `gradeSite`) set each building's pad from the mean of
  the existing ground under it. It set the court as one plane of at most 4%. Nothing tied the two together.
- Change: a building whose walk meets the paving (within a 12 ft entry walk, or its level apron if wider) takes its floor
  from the paving where the two meet, `ENTRY_RISE_FT` (0.5 ft, a 6 in curb) above it. The building takes up a difference of
  up to `WALKOUT_MAX_FT` (10 ft, one story) between that floor and its ground as a walk-out. Past that it stays on its ground,
  and the gap is reported as `padList[].entry_step_ft` instead of being graded away. A structure's bars share the highest
  tied floor.
- On the captured Mt View plan (fixture `mt-view-dec08-court.json`):
  - Building 1 (ground 607.6 to 616.2 ft, court about 620 ft): the floor moves from its ground (about 612 ft, roughly 8 ft
    below the court it opens onto) to 619.9 ft, level with the court. Its walk now runs level to the curb.
  - Building 2 (ground 636.5 to 647.2 ft): the court beside it is about 624 ft, so its floor would have to drop about 17 ft
    to meet it. That is more than one story, so it stays at 641.6 ft and reports a 17 ft entry step. The site still shows
    12 wall groups, up to 17.4 ft (the figure the 12-08 court audit also reported).
  - This is a layout problem: one court cannot serve a building that far up the slope. It needs a second, upper court or
    drive, a moved building, or a stepped building. The engine places buildings without terrain today.
- Tests: two added to `terrain.test.ts`. All site-plan tests passed before the merge with main. After the merge,
  `terrain`, `engineGrading`, `mtViewDec08Court`, `gradingReport` and `referenceGrade` pass.
