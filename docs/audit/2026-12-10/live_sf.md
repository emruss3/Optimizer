# Slice L1: live site, single-family subdivision, end to end

Audit only. Nothing was saved, renamed or deleted on the live site, and no source was changed.

**Where:** https://optimizer-omega-three.vercel.app signed out, driven with Playwright at 1600 x 1000 and 1280 x 800.

**Evidence folder:** `/tmp/claude-0/s/875832778877/scratchpad/audit/live_sf/` (screenshots, one JSON log per run with every step, wait, network call and console error; the script is `journey.cjs`).

**Limits of the rig, not app defects:** no graphics card (the app says "drawn simply: this device has no graphics acceleration"), so 3D times are slower than on the owner's machine and are given as what the page did, not as benchmarks. Mapbox tiles are blocked, so the map is blank. Other audit agents were loading the live engine during the 04:28 to 05:55 runs: every wait from that period is marked "possibly audit load".

**Live opens:** 6. Delk three times (two short ones before the throttle, one full), 2400 W Heiman once (full), Martingale twice (the first opened the wrong parcel, see finding 10; the second was full). Builds seen: `c07d2c8` (04:28 UTC), `e967809` (05:11 UTC), `cd85cec` (13:04 UTC), all 2026-12-10.

| Parcel | Why | Result on live |
|---|---|---|
| 0 Delk Ave (fid 675423, RS5, 1.49 ac) | small infill | first open drew after about 156 s; second open drew nothing: plan rejected |
| 2400 W Heiman St (fid 550510, R6, 13.18 ac) | subdivision with a new public street, 43 lots | full journey completed, 62 screenshots |
| 0 Martingale Dr (fid 680719, R10, 70.73 ac) | largest subdivision | by right the live site draws **1 lot**: 97.7% of the parcel is held out as flood hazard. The 147-lot plan is the fill scenario, which I did not run (no runs left) |

---

## 1. Timed journey

Seconds are what the page took after the click. "Feedback" is what the owner sees while waiting.

### 1.1 2400 W Heiman St (05:47 UTC, build e967809), 43 lots on one new street

| # | Step | Clicks | Wait | Feedback while waiting | Screenshot |
|---|---|---|---|---|---|
| 1 | Open the app, "Open the app" on the landing page | 1 | 1.3 s | none needed | `live_heiman_00_start.png` |
| 2 | Type the address in Find a site | typing | 0.75 s to results | result list | `live_heiman_01_search.png` |
| 3 | Click the result: lands on the map with the parcel drawer, not in the planner | 1 | 1.1 s | drawer | `live_heiman_02_drawer.png` |
| 4 | Click Site Planner | 1 | under 1 s to the canvas | working bar and a progress ring | `live_heiman_03_plan_wait.png` |
| 5 | First plan on the sheet | 0 | 9.5 s | ring 2% to 32%, bar "The engine is drawing the plan" | |
| 6 | Plan stops changing | 0 | 80.5 s in all | bar "comparing street layouts. The layout on screen may still change" for 71 s | `live_heiman_04_plan2d.png` |
| 7 | Bottom dock tabs (Schedule, Schemes, Checks, Results, Profile, Financials) | 1 each | under 2 s each | none needed | `live_heiman_05..10_dock_*.png` |
| 8 | "Full schedule" link | 1 | nothing happens | none | `live_heiman_11_full_schedule.png` |
| 9 | Inspector (left panel) | 1 | instant | | `live_heiman_12_inspector.png` |
| 10 | Home plans: Inspector, scroll to House plans, "Review matches in Buildable plans" | 2 + scroll | 1.0 s | drawer opens on an empty tab | `live_heiman_16_homes_verified.png` |
| 11 | "Open workspace", Project designer, Select all 43, "Check compatible designs for 43 selected" | 4 | 3.7 s | lands back on the first drawer, Lot 1, "0 verified placements" | `live_heiman_21..25_homes_*.png` |
| 12 | Grading view | 1 | 0.8 s | | `live_heiman_27..29_grading*.png` |
| 13 | Utilities view | 1 | 1.4 s | | `live_heiman_30..31_utilities*.png` |
| 14 | 3D Massing | 1 | 7.9 s (no GPU) | "Building 3D view", "Loading Middle Tennessee exterior models" | `live_heiman_32_3d_aerial_review.png` |
| 15 | Look: Review to Illustrated | 1 | about 10 s (no GPU) | none: the view freezes | `live_heiman_33_3d_illustrated_aerial.png` |
| 16 | Top, Public street, Front entry, Grade evidence | 1 each | 2 to 11 s each (no GPU) | none | `live_heiman_34..38_3d_*.png` |
| 17 | Street view: drop on the street, turn, walk | 1 + keys | 1 to 3 s per key press (no GPU) | on-screen hint bar | `live_heiman_41..46_3d_walk_*.png` |
| 18 | Financials tab | 1 | 0.1 s | already priced | `live_heiman_48_fin_summary.png` |
| 19 | Financials sub-tabs (7) | 1 each | about 1.3 s each | | `live_heiman_49..54_fin_*.png` |
| 20 | Export Excel | 1 | 0.8 s | file downloads | `live_heiman_2400 W HEIMAN ST For-Sale Proforma - rev-14c0fa55-case-7034d77b.xlsx` |
| 21 | Overview, Code Compliance, Renders, Documents | 1 each | 2 to 4 s each | | `live_heiman_55..58_*.png` |
| 22 | Back to Site Planner | 1 | about 2.5 s | 3D look and camera are reset | `live_heiman_59_back_planner.png` |
| 23 | Press Escape with nothing open | key | instant | the whole planner closes, back to the map | `live_heiman_61_after_escape.png` |

Network on this open: 59 calls to the engine in 7 minutes. Four failed with 401 on every open (`site_plans`, `fn_list_mf_candidates`, `fn_plan_pattern` twice). `fn_plan_financials_app` ran 5 times (1 aborted), `fn_sf_v1_deep_search` 7 times at 5 to 10 s each, `engine-long` 15 times. No page errors.

### 1.2 0 Delk Ave

| Run | Step | Wait | What the owner saw |
|---|---|---|---|
| 04:31 UTC, build c07d2c8 | Search to results | 0.5 s | one result |
| | Plan | about 156 s (possibly audit load) | the direct plan call hit the 20 s statement limit (HTTP 500, "canceling statement due to statement timeout"), then the long-run fallback took 133.6 s. The ring sat at 10% (`delk_e1_04_settled.png`) |
| 05:16 UTC, build e967809 | Search to results | 0.8 s | one result |
| | Plan | 22 s | **nothing drawn.** "By-right subdivision rejected: building overlaps building (105 m²). Nothing was drawn, regenerate for a new variation", shown twice, with no regenerate button (`live_delk_04_plan2d.png`) |
| | Inspector | instant | "How to organize this site: One house on the lot", while the Rezoning panel on the same screen says "By right RS5: 12 lots" (`live_delk_11_inspector.png`) |

The same parcel drew 5 lots on a shared private drive when its live data was captured for the local test store earlier in this session. I did not find out whether the engine's answer changed or the app's overlap check changed (unverified).

### 1.3 0 Martingale Dr

Opened by parcel id at 13:22 UTC, build `cd85cec`, because the address is ambiguous in search (finding 10).

| # | Step | Wait | What the owner saw | Screenshot |
|---|---|---|---|---|
| 1 | Open the parcel, Site Planner | under 2 s | working bar and ring | `live_mart2_01_drawer.png` |
| 2 | First plan on the sheet | 9.6 s | ring 1% to 34% | `live_mart2_02_plan_wait.png` |
| 3 | Plan stops changing | 103.6 s | "comparing street layouts. The layout on screen may still change" for 94 s; 58 engine calls, 6 deep-search calls of 6 to 14 s each | `live_mart2_03_plan2d.png` |
| 4 | Result | | **1 lot** on 70.73 acres: "the parcel as one lot", a house at the north tip, the rest hatched "Flood hazard area, held out". Header: "Lots 1 / 307 max". KPI: "All 14 checks pass, 1.4 ac not planned" | `live_mart2_03_plan2d.png` |
| 5 | Dock tabs, Inspector | under 2 s each | Schedule empty again; Inspector 2,822 px long | `live_mart2_04..11_*.png` |
| 6 | Grading | 1.0 s | cut 84 CY, fill 150 CY, "Earthwork cost: none, no quantity-based price applied" | `live_mart2_15_grading.png` |
| 7 | Utilities | 1.2 s | "Services: 1 home, 3,940 LF water and sewer", $257,598 | `live_mart2_18_utilities.png` |
| 8 | Financials tab | 0.1 s | a different one-page layout for one lot (no sub-tabs): cost $1.10M, loss $270,526 | `live_mart2_20_fin_summary.png` |
| 9 | Export Excel | 0.8 s | downloaded | `live_mart2_0 MARTINGALE DR For-Sale Proforma - rev-7d82475f-case-668da4ab.xlsx` |
| 10 | 3D | 4.5 s (no GPU) | one house in a 70-acre field | `live_mart2_27_3d_illustrated_aerial.png` |
| 11 | Street view | | my automatic drop landed on the existing public road east of the site, not at the house: it shows that road with curbs and a visible rise | `live_mart2_32_3d_walk_turn_R.png` |

Numbers that disagree on this parcel (revision `7d82475f`):

| Quantity | Value 1 | Value 2 | Value 3 |
|---|---|---|---|
| Total cost | dock Financials tab: **$6.0M**, land $4,584,400 | Financial impact card and Financials tab: **$1.10M**, land $0 ("No supported bid") | |
| Profit | dock: **−$5.2M (−86.3%)** | card and Financials tab: **($270,526), (24.6%)** | |
| Distance from the house to the street | Inspector: "a **626-ft** driveway" | Grading: driveway **128.2 ft**, 1.4% (and the budget's 35 tons of asphalt fit about that length) | Utilities: water service **1,970 LF** and sewer lateral **1,970 LF**, $257,598 for one house |
| Earthwork cost | Grading: "none, no quantity-based price applied" | dock budget: $2,709 + $970 | |
| Site | header: 70.73 acres | Grading, Utilities, Rezoning: 70.58 ac | Inspector warning: "the 1.59 ac site" |
| How many could fit | header: "307 max" | Inspector: "62% estimate would say 5" | drawn: 1 |

The control that would turn this 1-lot answer into the 147-lot plan, "Fill scenario (floodway only)", is the last item at the bottom of the Inspector.

---

## 2. Numbers read off the live screens, 2400 W Heiman St

Revision `14c0fa55`, pricing case `7034d77b`.

| Quantity | Planner header and KPI bar | Inspector (left) | Dock tabs (right) | Grading view | Utilities view | Financials tab | Excel export | Code Compliance / Overview | Agree? |
|---|---|---|---|---|---|---|---|---|---|
| Lots / homes | 43 (of "95 max") | 43 | Results: Units 43 | 43 pads | 43 homes | 43 homes | homes = 43 | 43 homes | yes |
| How many could fit | 95 max | "62% estimate would say 61" | Rezoning: "95 lots (190 homes as two-family)" | | | | | | three different ceilings, none explained against the others |
| Homes by plan | | Dogwood Craftsman 9, **Belmont Terrace 16**, Station Creek 13, no plan 5 | | lot schedule: same names, pads shown as "House 4" | same | Dogwood 9, **Compact Terrace (two-story) 16**, Station Creek 13, no design 5 | sheet 06: Compact Terrace | Belmont Terrace 16 | **no**: the 16 homes carry two names (already reported by the local slice; the export repeats it) |
| Heated sq ft | | 77,561.16 "stated" (38 homes) | Results: **Built SF 0** | | | 87,576 (43 x 2,037, the 5 unplaced lots at 2,003 each) | home_sf 2,036.65 | 77,561 | **no**: 0, 77,561 and 87,576 for the same plan |
| New street length | | 2,132 ft | Profile: 2,020 + 78 + 34 = 2,132 ft | | sewer main 2,129 LF, water 2,122 LF | priced from the same lines | | | yes |
| Steepest street grade | | **13.4%** "limit 10%, 100 ft over the limit, needs grading" | Profile: **6.84%**, pass | **6.8%**, pass | | | | | **no** on its face: one is the existing ground along the street, the other the designed profile, and neither label says so |
| Checks | "1 of 14 checks fail" | "Fails: block.length" (2,020 ft against 1,600 ft) | Checks tab: "1 generator note, no action needed" (the failing check is not listed) | "Design checks: all pass" | "1 to review" | | | "Plan geometry checks: no failing check reported, Met" | **no** |
| Earthwork | | "Ground 406.6 to 444.6 ft" only | Profile: cut 10,724 CY, fill 12,059 CY, import 1,335 CY | same | | 10,724 CY x $32 + 1,335 CY x $15 = $365,474 | in sitework | "Grading plan: Not drawn" | quantities agree; Compliance says no grading plan exists |
| Retaining walls | | | | 29 walls, 1,252 SF of face, tallest 3.3 ft | | 1,252 SF x $85 = $106,454 | | | yes |
| Utilities | | | | | $1,732,149 | same lines, same total | | | yes |
| Sitework total | | | dock Financials: $2,995,617 | | | $2,995,617 | sitework = 2,995,617 | | yes (I re-added the 19 lines: $2,995,617) |
| Land | | | dock Financials: **$1,030,000** | | | **$2,038,072** (solved to a 10% profit) | land = 2,038,072 | $2,038,072 | **no** |
| Total cost | Financial impact card: $25.00M | | dock Financials: **$23.3M** | | | $24,995,828 | 24,995,828 | $25.00M | **no** |
| Profit | card: $2.50M, 10.0% on cost | | dock Financials: **$4.2M, 18.1%** | | | $2,499,583, 10.0% | 2,499,583 | $2.50M | **no** |
| IRR | card: 43.0% | | dock Financials: **31.3%** "5-year IRR" | | | 43.0% levered, 30 months | 0.4299 | 43.0% | **no** |
| Peak debt | | | dock Financials: **$5,108,289** | | | $8,758,551 | 8,758,551 | | **no** |
| Sale price per home | | | | | | $680,243 for every home, from $334 per sq ft x 2,037 average | 680,242.72 | | one price for a 1,364 sq ft two-bedroom and a 2,884 sq ft four-bedroom |
| Parking | | | Results: ratio 0.00 | | | | | "No parking counted for this plan, Not verified" | 43 homes with garages and driveways count as zero parking |
| Driveways | | | | 34 modeled, 9 lots show "—" (lots 1, 6, 8, 19, 20, 22, 24, 26, 30); 12 driveways at 11 to 12% against a 12% limit | | no driveway paving line in the budget | | | 9 homes have no driveway in the grading model (unverified whether 3D draws one) |

What ties out well: lot count, street length, earthwork, walls, utilities and sitework dollars are the same in Grading, Utilities, the dock budget, the Financials tab and the Excel file. The Excel tie-out sheet matches the Financials tab to the dollar.

What does not: the dock's own Financials tab is a second, older estimate on the same screen as the detailed model's card; heated area has three values; the failing code check is missing from the two places an owner would look for it.

---

## 3. What the 3D shows on a new subdivision street (2400 W Heiman St, Street view)

| What | Seen | Screenshot |
|---|---|---|
| Curbs | present on both sides of the new street, with returns at each driveway | `live_heiman_42_3d_walk_turn_L.png`, `live_heiman_46_3d_walk_fwd_look_L.png` |
| Gutter | not distinguishable: one tan band the colour of the sidewalk, no gutter pan against the asphalt | same |
| Sidewalks | continuous on both sides, on the street's grade, street trees between curb and walk | `live_heiman_46_3d_walk_fwd_look_L.png` |
| Driveway crossing the sidewalk | a dark step shows where the driveway slab meets the walk: the two surfaces are not at the same height | `ev_heiman_drive_sidewalk_seam.png` (crop of `live_heiman_43_3d_walk_turn_R.png`) |
| Driveway at the garage | the slab's edge runs at an angle across a two-car door; the right third of the door opens onto lawn and a wedge of bare foundation shows | `ev_heiman_garage_threshold.png` (crop of `live_heiman_44_3d_walk_fwd.png`) |
| Lots with no home | a driveway and a parked car are drawn in front of an empty lot whose only mark is an orange outline on the grass | `ev_heiman_car_no_house.png` (crop of `live_heiman_45_3d_walk_fwd_look_R.png`) |
| Front walks and stoops | not confirmed either way: no walk from a front door to the sidewalk is visible in the Public street view, but the camera never stood at a door, because the Front entry button picked a lot with no home and fell back to the aerial | `live_heiman_35_3d_public_street.png`, `live_heiman_37_3d_front_entry.png` |
| Homes sunk or floating | none sunk; one home shows about a foot of bare foundation at the garage corner | `ev_heiman_garage_threshold.png` |
| Lumpy ground | not seen from the street; the rear fence line steps up and down between lots | `live_heiman_45_3d_walk_fwd_look_R.png` |
| Cars | parked at an angle to the driveway, white arcs around the wheels | `live_heiman_43_3d_walk_turn_R.png` |
| First view | the default aerial shows the 2,000 ft site as a sliver about a tenth of the view's width | `live_heiman_33_3d_illustrated_aerial.png` |

---

## 4. Ranked findings

Severity: P0 broken or wrong numbers; P1 clunky enough to block normal use; P2 rough; P3 polish. Effort: S under a day, M 1 to 3 days, L a week or more.

### P0

**1. 0 Delk Ave draws nothing on the live site.**
- Seen: "By-right subdivision rejected: building overlaps building (105 m²). Nothing was drawn, regenerate for a new variation." The card appears twice. There is no regenerate button. `live_delk_04_plan2d.png`
- Expected: the plan drawn, with the one colliding home flagged or dropped; an area in square feet (105 m² is about 1,130 sq ft).
- Cause in the app: `src/engine/validatePlan.ts:185` builds the message in m²; `src/features/site-plan/SiteWorkspace.tsx:2153` discards the whole plan on any overlap. Whether the two home pads really overlap in the engine's answer is unverified.
- Fix: for a subdivision, treat two overlapping home pads as a per-lot fault (drop or shrink the pad, keep the lots and street, flag the lot); show sq ft; show the card once; add a "Draw again" button. Effort S for the app side; M if the engine's pad placement on the pie-shaped lot has to change.

**2. Two different pro formas on one screen (2400 W Heiman St).**
- Seen: the Financial impact card says cost $25.00M, land $2,038,072, profit $2.50M (10.0%), IRR 43.0%. The Financials tab in the dock below it says cost $23.3M, land $1,030,000, profit $4.2M (18.1%), IRR 31.3%, peak debt $5.1M (the detailed model says $8.76M). `live_heiman_59_back_planner.png`, `live_heiman_10_dock_financials.png`
- Same on 0 Martingale Dr: the dock says cost $6.0M with $4,584,400 of land and a $5.2M loss; the card and the Financials tab say cost $1.10M, no land, a $270,526 loss. `live_mart2_09_dock_financials.png`, `live_mart2_03_plan2d.png`
- Expected: one answer. The Overview already calls the second one "the engine's preliminary estimate", but the dock does not.
- Fix: feed the dock tab from the detailed model, or keep only its budget lines (which do tie out) and drop its returns block. Effort S.

**3. The failing code check is missing from Code Compliance and from the Checks tab.**
- Seen: planner KPI "1 of 14 checks fail" (block length 2,020 ft against 1,600 ft). Code Compliance: "Plan geometry checks: No failing check reported in this group, Met (screened)" and "Grading plan: Not drawn". Checks tab: "1 generator note, no action needed". Grading view: "Design checks: all pass". The failure is only listed about 4,000 px down the Inspector. `live_heiman_57_compliance.png`, `live_heiman_07_dock_flags.png`, `live_heiman_28_grading_plan.png`
- Expected: the same list of checks everywhere, with the failing one first.
- Fix: one checks list (engine tests + grading checks + utilities checks) read by the KPI, the Checks tab and Code Compliance; Compliance reads the grading state from the same graded surface the Grading view uses. Effort M.

**3a. One house, three distances to the street (0 Martingale Dr).**
- Seen: the Inspector says the house has "a 626-ft driveway"; Grading models and prices a 128-ft driveway; Utilities prices a 1,970 LF water service and a 1,970 LF sewer lateral, $257,598, which is 23% of the $1.10M cost. `live_mart2_11_inspector.png`, `live_mart2_15_grading.png`, `live_mart2_18_utilities.png`
- Expected: one access path from the house to the street, used for the driveway, the services and their cost. Which of the three is right is unverified.
- Fix: grading, utilities and the budget take the engine's access line for a one-lot plan. Effort M.

### P1

**4. Switching project tabs resets the 3D view.** After Financials and back, the look is Review again (it was Illustrated), the camera is back at the default and the model is rebuilt. `live_heiman_47_3d_plan_lines_aerial.png` before, `live_heiman_59_back_planner.png` after. Expected: the view as left. Fix: keep the look, camera and built model for the revision while the project is open. Effort S.

**5. Escape closes the whole planner.** With no dialog open, one press drops the owner on the map; the recent-parcel note says reopening "does not restore the exact drawing". Street view advertises "Exit (Esc)" for leaving the walk, so the key is one press from closing everything. `live_heiman_61_after_escape.png`. Fix: Escape only closes the top-most popover, drawer or walk; closing the planner takes the X. Effort S.

**6. Notices sit on top of the controls and the content.**
- "Front entry view requested, showing the aerial instead" covers the Top, Public street, Front entry, Garage, Grade evidence and Fit site buttons; my clicks on them were refused until it went away. `live_heiman_37_3d_front_entry.png`
- "No street access on record" stays over the middle of the 2D plan, the 3D view and the Grading earthwork table (it hides the "Lots, pads and drives" row). `live_heiman_04_plan2d.png`, `live_heiman_28_grading_plan.png`
- Fix: notices go in one strip above the view, never over it. Effort S.

**7. The drawing gets a small share of the screen.**
- At 1280 x 800 six rows of headers take 340 px; the plan area is about 400 px tall and the plan itself a 200 x 330 px strip, with lot labels ("34 41 ft") larger than the lots, and the title block, legend and a notice over it. `live_heiman_60_w1280_plan.png`
- At 1600 x 1000 the 3D view is 535 px tall. With the Inspector open, the Grading view is four columns and its numbers wrap ("11,639 / CY"). `live_heiman_28_grading_plan.png`
- Fix: one header row (address, facts, option), view tabs and actions on one line, notices in a strip; fit the plan to the parcel's long axis; move the title block off the drawing; scale labels with zoom. Effort M.

**8. The plan can change under the owner for more than a minute.** Heiman: first plan at 9.5 s, then "the layout on screen may still change" until 80.5 s (7 deep-search calls of 5 to 10 s; possibly lengthened by audit load). Martingale, with the live site quiet: first plan at 9.6 s, bar until 103.6 s, and the answer was 1 lot the whole time. On Delk the same sequence ended in a rejection. Expected: either wait for the final plan, or keep the first plan and offer the better one ("Found 45 lots, use it?"). Effort M.

**9. Schedule tab is empty and "Full schedule" does nothing.** On 2400 W Heiman St (43 lots) and 0 Martingale Dr (1 lot) the Schedule tab shows only its own label, and the link just scrolls the side panel. The only lot tables are inside Grading (pads) and Utilities (laterals). `live_heiman_11_full_schedule.png`, `live_heiman_05_dock_tabulation.png`. Expected: a lot schedule: lot, width x depth, area, home plan, heated sq ft, price. Effort S to M.

**10. Search cannot tell parcels with the same address apart.** "0 MARTINGALE DR" returns four rows that differ only by parcel number and zoning; the first is a 1,913 sq ft sliver that draws 0 lots, and my run opened it. `live_mart_01_search.png`, `live_mart_04_plan2d.png`. Fix: show acres and owner or current use in each row, largest first. Effort S.

**11. Front entry camera aims at a lot with no home.** It picked "House 16", one of the 5 unplaced lots, then fell back to the aerial. `live_heiman_37_3d_front_entry.png`. Fix: pick the nearest lot that has a placed home. Effort S.

**12. Driveways and cars on lots that have no home.** `ev_heiman_car_no_house.png`. The same 5 lots are priced as full homes in Financials (2,003 sq ft each). Fix: no driveway or car until a home is placed, and say in Financials that 5 homes are an allowance. Effort S.

**13. Driveway does not line up with the garage door, and steps at the sidewalk.** `ev_heiman_garage_threshold.png`, `ev_heiman_drive_sidewalk_seam.png`. In the grading schedule 12 of 34 driveways sit at 11 to 12% against a 12% limit and 9 homes have no driveway at all. Fix: build the driveway from the garage door's two jambs to the curb cut, on one graded surface shared with the sidewalk it crosses. Effort M (belongs with the grading slice).

**13a. The by-right answer hides the real plan (0 Martingale Dr).** The live site shows 1 lot on 70.73 acres and "Lots 1 / 307 max", with no word in the header or KPI bar that 97.7% of the land is held out as flood hazard or that a fill scenario exists; the button for it is the last item in a 2,822 px Inspector. `live_mart2_03_plan2d.png`, `live_mart2_14_insp_override-lot-w.png`. Expected: a line under the lot count: "1 lot by right: 69 of 70.7 acres are in the flood hazard area. See the fill scenario." Effort S.

### P2

**14. Two street-grade numbers with the same name.** 13.4% "needs grading" in the Inspector, 6.8% "pass" in Profile and Grading. Fix: label them "existing ground along the street" and "designed street". Effort S.

**15. Heated area has three values.** Results tab "Built SF 0" and "FAR not reported"; Inspector 77,561.16; Financials 87,576. Fix: Results reads the homes on the plan; one figure with the allowance stated. Effort S.

**16. Home-plan flow loops.** Inspector, drawer on an empty "Plans that fit" tab, "Open workspace", Project designer, Select all, "Check compatible designs for 43 selected", and the owner is back on the first drawer at Lot 1 with "0 verified placements". The Stock references tab on Heiman shows "Prior Delk outline trial: cleared setbacks on Delk lots 1 to 3". `live_heiman_25_homes_after_check.png`, `live_heiman_20_homes_stock.png`. (The local slice covers the selection logic; this is the whole-journey view.) Effort M.

**17. Inspector is one column 288 px wide and 4,320 px long** (6.7 screens of scrolling in a 648 px window), in engine vocabulary ("block · length · limit 1,600 · value 2,020", "fn_sf_v1_params"). The pattern table lists "single street" twice and "grid" twice on Heiman, and "the parcel as one lot" four times on Martingale, where the top line reads "A lesson from your notes on other parcels competed here and won: 1 lot to the default's 1". `live_heiman_12_inspector.png`, `live_heiman_14_insp_competition.png`. Effort M.

**18. Two look selectors in the 3D toolbar.** "Review" on the left and a second "Illustrated / Google 3D" picker beside Aerial, so the bar can read "Review ... Illustrated" at once. `live_heiman_59_back_planner.png`. Effort S.

**19. Changing the look gives no feedback.** Review to Illustrated froze the view for about 10 s here (no GPU; shorter on a real machine, unverified). Fix: a "Rendering" state. Effort S.

**20. Calls that always fail, and multifamily calls on single-family parcels.** Every open: 401 on `site_plans`, `fn_list_mf_candidates`, `fn_plan_pattern`; plus `fn_seed_parking`, `fn_massing_program` and `fn_plan_pattern` for "multifamily" on RS5, R6 and R10 parcels. 57 to 59 calls per open. Fix: skip them when signed out or when the use is single-family. Effort S.

**21. Multifamily wording on single-family plans.** Legend "Core / stairs", "Parking", "Amenity / pool" on Delk; Renders offers a "Courtyard view"; Design Context shows "surface parking" and "Max FAR 0.5". `live_delk_11_inspector.png`, `live_heiman_58_renders.png`. Effort S.

**21a. The dock's tables are clipped.** In the 288 px dock the Financials tab sets three tables side by side and cuts the numbers off ("Land $1,030,", "Equity $6,94"). `live_heiman_10_dock_financials.png`. Effort S.

**22. Retaining wall list is mostly noise.** 18 of the 29 walls are 3.3 ft long (one grid step), priced at $340 to $561 each. `live_heiman_27_grading.png`. Fix: merge or drop wall pieces under 10 ft. Effort S.

**23. One sale price for every home.** $680,243 for a 1,364 sq ft two-bedroom and a 2,884 sq ft four-bedroom. Total revenue is right because it is priced per sq ft, but the Home Mix table cannot show what a plan change does to revenue per lot. Fix: price each plan at its own sq ft. Effort S.

### P3

**24.** Units and number formats: "105 m²", "10000 sf (70 x 145 ft)", "77,561.16 heated sf".
**25.** The search result opens the map and drawer; the planner takes one more click.
**26.** The Excel file holds 5,093 formulas with no stored results, so a viewer that does not recalculate shows blanks (unverified in such a viewer).
**27.** The default aerial is zoomed so far out that a 13-acre site is a sliver.
**28.** Curb and gutter is priced by the cubic yard (213 CY); estimators expect linear feet.

---

## 5. Not verified

- Whether a front walk or stoop reaches the sidewalk on this plan: no close view of a front door was reached.
- Whether the 9 homes with no driveway in the grading schedule have one in 3D.
- Why Delk is rejected now (engine answer or the app's check).
- 3D timings on a machine with a graphics card.
- Applying a home plan and watching it roll through: not done on live (view only); the local slice covers it.
- A large subdivision with new streets on live: the Martingale parcel draws 1 lot by right, and I had no run left for its fill scenario. The 43-lot Heiman plan is the only new-street subdivision walked here.
- The Earthwork cost line on Grading: priced on Heiman, "none" on Martingale while the budget prices it; I did not find the rule.
