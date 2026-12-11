# Site audit ledger

Owner, 12-10: "You need to be executing on everything in the audit/ scope improvement, checking that it actually got
fixed and fixing it if not."

One row per item of `docs/SITE_AUDIT_SCOPE_2026-12-10.md`. An item is **Done** only when it is on `main`, its original
measurement has been taken again, and, where it shows on screen, it has been seen on the live site. Anything short of
that says what is missing. Updated with every pull request.

Status words: **Not started**; **Investigating** (read-only work under way); **Built** (on a branch, in review);
**Merged** (on `main`, not yet checked on live); **Done** (merged, re-measured, seen on live); **Reopened** (checked and
found still wrong).

Last updated: 2026-12-11, about 03:20 UTC (townhome site work from the drawn site, NUM-6 and GP-4, built and in review). Before that: 2026-12-11, about 00:30 UTC (Homes panel SF-6, 7, 9, 10, 11 ported to main, in review; one checks list LIVE-6 ported to main, in review; screen fixes MF-8 and UI-3 ported to main, in review; before that the engine handoff applied switched off: LIVE-3, LIVE-4, MAX-1, MAX-2). Unmerged work is saved in `docs/handoff/2026-12-10/`.

## MAX: the most homes the site can hold

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| MAX-1 | `solver-floors`: parcel 553450 at 76.3% of buildable floor area against a 96% floor | Switched on 2026-12-10 at the owner's word (`mf_capture_basis.objective_aware` true; function from #509, release `mf_capture_basis_off_2026-12-10`). The gate also has a homes floor (553450 at least 110) | Engine | Through PostgREST as anon: 553450 is measured against the most-homes plan, 104,500 sq ft and 110 homes (was 134,850 sq ft and 87 homes); 488278 unchanged at 54,250 sq ft. The plan drawn holds 110 homes in 102,911 sq ft, about 98.5%. Confirm on the next `solver-floors` run |
| MAX-2 | Parking caps homes where the code requires none (310 drawn, 349 fit) | Live on the engine 12-10 (release 84 `mf_parking_binds_only_where_required`, applied 22:11 UTC and rechecked by the project-thread session in #509; switch `mf_parking_binds` on at the owner's word) | Engine | Through the browser's path 553602 returns 349 homes, building area binding, "the code requires no parking here" (was 310, parking). Switch on, stored run bp3_1209: 14 Urban Zoning Overlay parcels 1,349 to 2,029 homes, none fewer, none outside the overlay changed. Not yet: a fresh end-to-end cohort run, and a look at a redrawn plan on the live site. Off: set both values in `mf_parking_binds` to false |
| MAX-3 | Floor plates fit fewer homes than the building holds (78 of 310; 96 of 454) | Not started | Both | Not fixed |
| MAX-4 | 0 Delk Ave draws nothing: one overlap rejects the whole plan | Built | App | In review |
| MAX-5 | 0 Martingale Dr: 1 lot of "307 max" with no reason on the header | Not started | App | Not fixed |
| MAX-6 | Rework-to-fit skips silently when a call runs out of time | Built, app part, in review (same item as MF-3). The rework call waits on the engine | Both | App: a plan that carries `rework_to_fit.skipped` now says so above the sheet and as a warning on the Checks tab, in the engine's words: "Rework to fit did not run. The engine reported "no time left in this call for a redraw", so the buildings were not redrawn to hold all 101 homes and their floors may hold fewer. The count stays at 101 homes." The home count is not lowered to the fitted count. The working bar has its line for the call, "Reworking the site to fit N homes…". Before: no file in `src/` read `rework_to_fit`. Checked by unit tests and a workspace test only; not seen on live (it needs a plan whose answer carries `skipped`; 468 Ponder Pl's stored 12-09 plan did). Still to do, engine (owner or engine session): return `rework_to_fit: {pending: true, target_homes: N}` in place of `skipped`, with a rework function on the `engine-long` allow-list. Then app: call it when `needsRework(plan)` is true and pass the call to the working bar; until then a `pending` answer reads "Rework to fit has not run" on the sheet |

## GP: the grading plan is the basis and drives site-work cost

Owner, 12-10: "If the grading plan doesn't align with somethign, we need to fix it. Tht's what should drive the sitework
cost in the financials." (`CLAUDE.md`)

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| GP-1 | A garage inside a building is graded as a sloped surface lot: 1,702 ft of wall and earthwork that do not exist (same as GRD-9) | In PR #503 | App | See GRD-9 |
| GP-2 | A below-grade level adds no excavation (2700 Charlotte: 2,828 CY where about 20,700 is due) | Investigating (LIVE-4) | Both | |
| GP-3 | Disturbed area larger than the site (4.65 acres on 2.88): sod, silt fence, grading permit | Not started | App | |
| GP-4 | Townhome site work is a per-lot allowance (same as NUM-6) | Built, in review (Batch 12) | App | Same change and check as NUM-6: the mains' heights are the grading plan's surface along the alley, and the paving, curb and walks are the ones the plan draws |
| GP-5 | Floors below existing ground with cuts to 6 ft and no walls reported (451 Ponder) | Not started | App | |
| GP-6 | No earthwork cost on the Grading tab when a plan has no walls | Not started | App | |
| GP-7 | The Grading tab and the 3D evidence panel disagree on one plan (same as 3D-7) | Not started | App | |
| GP-8 | Grading computed twice from two data objects (same as NUM-11) | Not started | App | |
| GP-9 | The 3D ground is not yet the grading plan between lattice points (same as GRD-1 stage B) | THE PRIORITY (owner, 12-10). Designs in `docs/handoff/2026-12-10/ground-mesh/` | App | |
| GP-10 | Curb priced from the curb drawn (same as NUM-5) | Merged, PR #501 | App | Equal within 2% |

## CAP: the site stays up

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| CAP-1 | Engine gate | Merged, PR #495 | Both | Slot held: "busy" in 0.08 s through the browser's path. 146 gated requests from the live app by 13:40 UTC. Not re-tested with ten sessions |
| CAP-2 | Stored plans | Not started | Engine | |
| CAP-3 | Price once per plan | In PR #503 | App | One open of 2400 W Heiman: 5 + 2 pricing calls before, 2 + 1 after |
| CAP-4 | Fewer calls per parcel open | Not started | Both | |
| CAP-5 | Load test | Not started | Both | Needs a quiet time |
| CAP-6 | Job queue | Not started | Both | |
| CAP-7 | Research off the production database | Owner decision | | |
| CAP-8 | Database size | Owner | | Still the Small size |

## NUM: one set of numbers

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| NUM-1 | Drawn, fitted and priced home counts differ | Engine side merged (inert), app side waits on MAX-2 and MAX-3 | Both | With the drawn mix sent, the engine prices 310 homes and $8,126,868 on 1023 21st Ave N; nothing sends it yet |
| NUM-2 | Headline returns do not say their land basis | Merged, PR #502 | App | Tests; not seen on live |
| NUM-3 | Third pro forma on the Results tab | Merged, PR #500 | App | Local: Results equals Financials ($105.29M, 6.07%). Not seen on live |
| NUM-4 | Garage floor priced as site asphalt | Merged, PR #500 | App | Paving sent for 1023 21st Ave N: 75,649 sq ft before, 842 sq ft after. Not seen on live |
| NUM-5 | No curb priced on apartment and townhome plans | Merged, PR #501 | App | Curb length equals the drawn curb within 2% on the Mt View plan |
| NUM-6 | Townhome pro forma ignores the drawn site | Built, in review (Batch 12) | App | Replay of the audit's capture of 2622 W Heiman St (parcel 667574, 32 townhomes; `grade-harness/plans/th667574.json`) through the app's model and grading, new tests `render3d/siteTakeoffTownhome.test.ts` and `tieout/townhomes.tieout.test.ts` (NUM-6 gaps turned into ties). Before, on `main`: no takeoff (null), 0 ft of mains, 0 homes served, so the pro forma priced $39,097 a lot, $1,251,104, with nothing taken off. After: the takeoff is sent with `site_takeoff: 'plan'`: 27,473 sq ft of paving (alley 23,295, guest pockets 972, garage aprons where they are not already alley), 1,378 ft of curb, 2,654 sq ft of walks, 978 ft each of sewer main, water main and conduit down the alley and out to the street, 11 manholes, 2 hydrants, 32 laterals (570 ft) and 32 water services (532 ft), all by gravity, 364 ft of storm pipe, 2 inlets, 5 light poles, and the Grading view's disturbed area for the grading permit. The other seven harness plans' utilities and takeoffs are identical before and after. The workbook names one basis on `05` and `07`: "From the plan's takeoff" or "Allowance per lot". Not yet known: the dollar figure, which the live engine sets when it prices these quantities; not seen on live |
| NUM-7 | Site work listed twice | Merged, PR #500 | App | Tests on fixtures: no site-work lines in the vertical split, totals unchanged. Not seen on live |
| NUM-8 | A manual edit changes nothing downstream | Not started | App | |
| NUM-9 | Five parking counts on one page | Not started | App | |
| NUM-10 | Acreage, disturbed area, stormwater fee, earthwork cost without walls | Not started | App | |
| NUM-11 | Grading computed twice from two data objects | Not started | App | |
| NUM-12 | Tie-out tests | Built (on branch `cursor/num-12-tie-out-test-0cad`, in review) | App | One test file per product in `src/features/site-plan/tieout/`, run by `npm run test`: apartments 1023 21st Ave N (553602), subdivision 2400 W Heiman St (550510), townhomes 2622 W Heiman St (667574, replayed from the recorded responses and the grade harness's ground). Each reads one plan through the plan summary, the drawing, the floor-plan count, the Grading tab, the Utilities view, the takeoff, the pricing request and the workbook input. 54 ties hold (homes, mix, gross floor area, stories, stalls priced, paving, curb, sidewalk, earthwork, walls, disturbed area, utilities). 15 known gaps are recorded against their owning item and fail when they move or close, so the owning fix turns the row into a tie: NUM-1 (310 drawn against 349 financed; mix 65 / 180 / 62 / 3 against 70 / 210 / 66 / 3; 280 in the plan-basis line), MAX-3 (78 of 310 fit), NUM-9 (353 stalls modeled, none priced), NUM-10 (4.63 acres disturbed priced on a 2.88 acre site; 13.15 against 10.99 acres at 550510; 3.25 against 3.24 at 667574), LIVE-4 (9 inlets and 11 light poles for a garage), LIVE-5 (0 of 32 homes served; built area 0), NUM-6 (no paving, storm or disturbed area sent for 667574), NUM-13. 12 more are `todo` with their item. A homes tie carries a floor, so it cannot be kept by lowering the count. Checked: one home fewer in the pricing request, or one more foot of curb, fails the test. The takeoff and the pricing sheet were moved out of `SiteWorkspace.tsx` unchanged (`render3d/planTakeoff.ts`, `api/financialsSheet.ts`) so the test runs the workspace's own code. Not checked: the 349 financed on 553602 is the audit's reading, the response was not kept; for-sale plans use a stand-in engine that prices what it is sent; nothing looked at on live |
| NUM-13 | The drawing's gross floor area counts the podium garage as a floor of homes (found by the NUM-12 test, 12-11; no owner yet) | Not started | App | 1023 21st Ave N fixture: the plan, the pricing request and the workbook input say 306,033 sq ft; the drawing's gross area for the building is 367,242 sq ft, the footprint times all six levels (`grossSqFt` in `scene/buildScene.ts`, which the Inspector's "Gross area", the sheet's GROSS SF figure and the floor-plan area check read). Recorded as a known gap in `tieout/apartments.tieout.test.ts`. Read in the code and the fixture only: not seen on screen or on live |

## GRD: the 3D draws the grading plan

Measured with `docs/audit/2026-12-10/grade-harness/` on the audit's eight plans.

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| GRD-1 stage A | Lifts removed: lawns and paving stand on the plan | Merged, PR #501 | App | Paving within about 1 in of the plan at the median on all eight plans (was 6 to 13 in above it); lawn 1 to 2 in below it (was 4 to 5 in above) |
| GRD-1 stage B | One ground mesh cut from the grading plan | Steps 1-6 merged (PRs #505, #506, #508, this PR); off by default until step 7. Step 6 failed its third review on the items below, and is merged behind the switch so step 6b and step 7 build on it | App | Switch on, Review, step 5 to step 6: ground more than 1 in off the plan 8.3% to 2.0% at 4701 Bowfield, 7.7% to 2.0% at 2400 W Heiman, 4.2% to 0.7% at 468 Ponder, 4.1% to 1.0% at 451 Ponder; court corner slits 15 in and 16.1 in to 0; curb top over its paving 6.0 in median, 5.99 to 6.01 in p05 to p95 at both Ponder plans; curb/site and curb/pavement flicker 0 sq ft (was 29 sq ft at Bowfield); 0 open mesh edges on all 8 plans. Open before it goes on (step 6b): slits up to 0.72 in at Bowfield, 0.15 in at Heiman, 0.24 in at 1023 21st, 0.03 to 0.04 in at Mt View, Union Hill and 2622 W Heiman (court plans should be 0); ground within 3 ft of a wall over 6 in off at 16 points at Bowfield (worst 57.5 in) and 5 at Heiman (worst 33.5 in); build time about 2x step 5 (Bowfield 1,097 to 2,455 ms, Heiman 1,468 to 2,717 ms; mesh 147,346 triangles); flicker 87 sq ft at Bowfield Illustrated (lot over streets/curb 54); a dark wedge in the lawn near (-24.5, -54.5) at Bowfield not traced; T3 curb height reads 5.6 to 6.4 in by its 27.5 in method. Grading plan defect found: 468 Ponder's court stands 4 ft 3 in over the street with no wall or ramp |
| GRD-2 | Curbs and gutters on every paved edge, both looks | Merged, PR #501 | App | Review look: curb on 100% of street edge (was 0%); townhome drive 62%; curb about 6 to 7 in above its paving (was 12.7 in at 2400 W Heiman) |
| GRD-3 | Driveways over the sidewalk | Merged, PR #501 | App | The walk is on top along its whole length on all plans; its slope and reversals equal the plan's (2400 W Heiman: 7.9% and 11, was 19.1% and 89) |
| GRD-4 | Ground above the floor at the wall | Merged, PR #501 | App | Houses with ground above the floor on most of the perimeter: 111 of 122 before, 4 after. More than 12 in above somewhere: 39 before, 10 after |
| GRD-5 | Aprons and front walks climbing from the door | Merged, PR #501 (partly) | App | Ends within 1 in of the paving they meet: 105 of 105. Aprons climbing: 32 of 35 to 11 of 35 at Bowfield; 32 of 32 to 3 of 32 townhomes |
| GRD-6 | Townhome front walks end in the lawn | Not started | Both | 0 of 9 doors on the 451 Ponder south row reach a walk (live, 12-10) |
| GRD-7 | Curb size where drawn | Merged, PR #501 | App | See GRD-2 |
| GRD-8 | Apartment entries with no walk | Not started | App | |
| GRD-9 | Garage inside a building graded as a sloped lot | In PR #503 | App | 1023 21st Ave N: 1,702 ft of wall to none; paving at the wall level with the floor |
| GRD-10 | Driveways over 12% in the plan | Open; made visible by this PR | App | The driveway mouth now drops through the curb (step 5): street-to-drive step 6.5 in to 0.1 in median at 2400 W Heiman and 4701 Bowfield. That exposes walks graded about 31 in high on steep streets at 4701 Bowfield: worst driveway slope 21.7% to 40.9%, over 12%: 5 to 7. Owner decision needed on walk level on steep streets |
| GRD-11 | Sidewalks at ramp grade | Owner decision | App | |
| GRD-12 | Site drive not meeting the street | Not started | App | Osage trench seen on live |
| GRD-13 | Retaining wall pieces between houses | Not started | App | |
| GRD-14 | Duplicate sheets | Not started | App | Wetland over greenspace still 28,102 sq ft at Union Hill |

## SF: single-family home selection

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| SF-1 | One home, three houses by tab | Merged, PR #498 | App | Local: one name, floor plan, facts and price on every tab at 2400 W Heiman. Not yet seen on live |
| SF-2 | A lot's list refuses its own home | Merged, PR #498 | App | Local: 38 of 38 offered (was 18). Not yet seen on live |
| SF-3 | Panel opens on an empty tab | Merged, PR #498 | App | Local: opens on homes that fit. Not yet seen on live |
| SF-4 | Lots and catalogue not designed for each other | Not started | Both | Owner decision on products |
| SF-5 | Auto mix ignores price | Investigating (pricing: LIVE-3) | Both | |
| SF-6, 7, 9, 10, 11 | One Homes panel, table of homes, reasons, layout, states | Built, ported to main 2026-12-11, in review | App | `s2-homes-panel.patch` (9 commits, squashed to 4) applied with `git am -3` on branch `port-patches` from 8d4fcc1. The patch was built on #498, so it already reads main's `placedHome()` for the home on a lot, main's `designsForLot()` list and main's default tab; its `homeFacts.ts` replaces the panel's header-only `portfolioFacts()`, one source for the table, plan and Home Mix. Two import conflicts in `SiteWorkspace.tsx` (land basis clause, home overlap) kept both; one in `placement.ts` keeps main's Warwick revision 8 drive face in the motor-court check and adds the refusal reason. With that revision the 2400 W Heiman refusal count moves 31 Warwick refusals from width to depth (134 wide, 126 deep; was 165, 95); 722 refusals and 52 fits unchanged; test updated. `npx vitest run src/components/site-planner src/features/site-plan`: 322 files, 2,466 tests pass (HomesPanel, placementReasons, planStates, frameBounds, SiteWorkspace Homes button). Type check 2,262 errors before and after, none added in the touched files; lint 0 errors. Not done here: SF-7's "fits N of M lots" per home, and SF-11's story-limit fallback, kept panel state, reload and stock apply. Not seen on live |
| SF-8 | Fill all lots with a mix | Not started | App | |

## MF: multifamily

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| MF-1 | Fit study rejects 232 of 310 homes | Not started | Both | |
| MF-2 | Engine and floor plate count separately | Not started | Both | |
| MF-3 | Rework-to-fit skips silently | Built, app part, in review. The rework call waits on the engine | Both | Same item as MAX-6: see that row. A skipped rework is a warning above the sheet and on the Checks tab, and the home count is not lowered. Tests only; not seen on live |
| MF-4 | Garage layout and count | Not started | Both | |
| MF-5 | A failed plan says why | Merged, PR #497 | App | Tests only. Not seen on live |
| MF-6 | Exit travel distance | Not started | Both | |
| MF-7 | Surface lots over-parked | Other session | Engine | |
| MF-8 (and UI-3) | Compare options, Escape, Garage levels; UI-3: the working bar stops when the zoning context fails | Built, ported to main 2026-12-10, in review | App | `s1-screen-fixes.patch` (2 commits) applied with `git am -3` on branch `port-patches` from 8d4fcc1. Two conflicts, resolved by intent: `EngineWorkingBar.tsx` keeps main's first-layout reading (LIVE-9 "checking") and adds the failed-context stop ahead of it; in `SiteWorkspace.tsx` the one `engineWork` call moves below the sheet readings it needs and carries both `firstLayout` and `contextFailed`. `SchemesRail` `onCreateOption` now takes `undefined` explicitly (it added a type error on today's main). `npx vitest run src/features/site-plan`: 313 files, 2,336 tests pass, including the plannerEscape, garageLevels, SchemesRail, EngineWorkingBar, scene and SiteWorkspace Escape tests. Type check 2,262 errors before and after, none added in the touched files; lint 0 errors. Not seen on live |
| MF-9, 10 | Building summary; legend and wording | Not started | App | |

## SPD: 3D speed

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| SPD-1 | Striping from the air | Merged, PR #496 | App | Seen on live: triangle striping gone in the top view; Review aerial on subdivisions still a pale wash |
| SPD-2 | Model reuse | Merged, PR #496 | App | Local: back to 3D 3.4 s (was 8 to 12 s). Not timed on live |
| SPD-3 | Page freezes while the model builds | Not started | App | |
| SPD-4 | Instanced homes | In PR #503 | App | 16,622 meshes to 205 at 2400 W Heiman; not measured on a graphics card |
| SPD-5 to 10 | Grading once, wall scan, cut ground, drape, entry walk, bundle | Not started | App | |

## Live findings (scope section 6)

| ID | Item | Status | Where | Check and result |
|---|---|---|---|---|
| LIVE-1 | Fallback plan shown, priced and exported | Built: the first-layout part is on `main`; the last part (a kept plan with no drive to the street) is in review, 2026-12-11. Not yet seen on live | App | Last part: a kept plan with no drive to the street, no street on record, or stalls no car can reach is still priced, and now says so where it is priced. Before: the failing check showed on the KPI bar, the Checks tab, Code Compliance, Grading and Utilities (the one checks list, LIVE-6) and nowhere on Financials. After: the Financials tab, the planner's Financials panel and the Financial impact card carry 'This plan fails its access check. Street access: the drive stops N ft short of the street…', and the pro forma's plan line and the workbook carry 'Fails its access check (…)'. Nothing is blocked and no home is dropped. Test: a kept first layout with 44 stalls and a drive that ends inside the parcel is priced, fails `access.street` and `parking.reachable` on the KPI bar, Checks tab and Code Compliance, and is flagged on all three Financials surfaces (`SiteWorkspace.firstLayout.test.tsx`); a plan with a route carries no flag. Not changed: on a parcel whose street edge is a placeholder the access row reads 'needs verification' and the failing row is the parking one. Live look to do: 5525 Mt View Rd (fid 660125) |
| LIVE-2 | 468 Ponder: 117 of 216 stalls with no route to the street | Other session | Engine | |
| LIVE-3 | Detached homes priced from townhome sales | Built, switched off: live 2026-12-10 (release `sale_price_by_product_off_2026-12-10`, `sale_price_by_product.on` false). App side **Built**, in review (branch `cursor/live-3-home-mix-sale-comps-1d9f`): the pricing and land-value requests carry `home_mix` (one row per house plan, plus one for lots on the size allowance); the comps call names the product and the home sizes; Home Mix & Sales lists a price per house plan when the engine returns one; the too-few-sales flag shows beside the price. The switch is untouched and still off: turning it on is the owner's call (scope section 4, #8), and `dense_then_widen` is still open | Both | Engine, off: four whole-output md5s identical before and after. On for one transaction: Bowfield $214 to $170 per sq ft (99 detached sales), by plan $18,342,243; 468 Ponder townhomes $544,832 a home; fallback parcel unchanged; apartments unchanged. Anon calls 200. App (unit tests, no live run): the Bowfield request carries six rows adding up to 34 homes, every value a JSON number; with an answer shaped like the switch-off one the Financials tab reads as before (one price a home, the same comps count, median and "Use" price, no extra comps call) and the comps table gains a Product column; with the engine's switch-on figures the tab lists six prices adding up to $18,342,243 ($539,478 a home). Not yet seen on live, and not run against the live engine |
| LIVE-4 | Garage has no cost line; basement not excavated | Engine built, switched off: live 2026-12-10 (release `proforma_garage_levels_off_2026-12-10`, `mf_garage_cost.enabled` false). App side (send garage quantities, ledger category, basement on Grading tab) not built; no garage rate loaded | Both | Off: 553602 app plan and stored plan identical ($131,537,902 / $138,186,736). On for one transaction: P1 inside the rate, B1 flagged unpriced, basement 27,703 CY $893,421 + export $1,154,500, uses $133,467,103. Anon call 200 |
| LIVE-5 | Townhome utilities, parking and built area read zero | Utilities part built with NUM-6 (Batch 12), in review; the rest not started (Batch 16) | App | With NUM-6 the Utilities plan serves one home per townhome (32 of 32 on the 667574 capture; was 0) and its mains follow the alley. Still to do in Batch 16: the "not evaluated" state for a check that measured nothing, the Utilities panel's wording, and the Results and Compliance parking and built-area figures |
| LIVE-6 | A failing check is hidden | Built, ported to main 2026-12-10, in review | App | `s2-one-checks-list.patch` (2 commits) applied with `git am -3` on branch `port-patches`. One list of a plan's checks (`api/planChecks.ts`: the engine's tests and the app's street access, reachable parking, grading plan drawn, utilities reach a building) read by the KPI bar, Checks tab, Code Compliance, Grading and Utilities; a flag short of its minimum says which way it runs; a takeoff that ends without a result reads 'could not be measured', not counted as a pass. One conflict, in `SiteWorkspace.tsx`: the takeoff's failure path keeps main's `setTakeoffMeasured(takeoffBasis)` and adds `setSiteChecks(null)`; the second commit's `ended` reading uses main's `takeoffMeasured`/`takeoffBasis` as built. `npx vitest run src/features/site-plan`: 314 files, 2,360 tests pass, including planChecks, projectShell and meharryDec08Frontage. Type check 2,262 errors before and after, none added in the touched files; lint 0 errors. Not seen on live |
| LIVE-7 | No land price returned | Owner decision | Engine | |
| LIVE-8 | One house, three distances to the street | Not started | App | |
| LIVE-9 | "Queued" bar with no outcome | Built (in progress) | App | |
| LIVE-10 | Empty Schedule tab; same-address search | Not started | App | |
| LIVE-11 | (NEW-2) 'No street access on record' on 2400 W Heiman St; the notice covers the 3D view and the Grading table | App part built, in review, 2026-12-11; not yet seen on live. Engine part: owner or engine session | Both | Placement: the street access notice is a full-width strip in the planner's notice stack, in the page flow, above the 2D plan, the 3D view and the Grading and Utilities tables; before, it was a card floating over the middle of them and hid the 'Lots, pads and drives' row. Conflict: where the engine reads no street access, the parcel map shows street frontage, and a street the plan draws meets the parcel line on that frontage (within 10 ft), the strip reads 'The engine reads no street access, but the parcel map shows N ft of street frontage and the plan draws a street to it. The access reading needs checking.'; the check is listed with no verdict, not as a failure, and the curb cut stays drawn. No lot is dropped. The brief and the repo's capture disagree on this parcel: in `api/__fixtures__/heiman-550510.json` the engine reads rail 2,313 ft, other 1,688 ft, residential 669 ft, vacant 461 ft and 0 ft of street; the frontage the parcel map reports is the 2,312 ft edge the engine reads as the rail line; the plan's street leaves the parcel on the 250 ft south-east edge beside vacant land, 43 ft from the rail edge. So on the captured plan the conflict does not fire and the strip still reads 'No street access on record' (test in `api/mfAccess.test.ts`). Calling a rail edge street frontage that the street does not touch would be wrong, and the same loose rule would clear 262 Martingale Dr. Needs from the engine: for fid 550510, whether the land beside the 250 ft south-east edge is W Heiman St right-of-way; if so `access.type` `public_street` (or `unmapped_row`) with a `message` naming the street, and the street name and length. The app then shows no notice. Not moved: the 'Front entry view requested' note inside the 3D view (`render3d/RenderView.tsx`). Live look to do: 2400 W Heiman St (fid 550510) 2D, 3D and Grading; 262 Martingale Dr still reads no access |
| 3D-1 | Frontage drawn twice | Not started | App | |
| 3D-2 | Blue band beside the sidewalk | Merged, PR #499 | App | Not yet seen on live |
| 3D-4, 3D-5 | Townhome stoops; aprons as a sidewalk in the alley | Not started | App | |
| 3D-6 to 3D-10 | Osage trench; grading tab against 3D; floors below ground; walk drops; view size | Not started | App | |
| Look | Parcels open in the rendered look | Merged, PR #499 | App | Live at reduced quality: lawn flat with little texture, sidewalk a thin pale band. Materials still to do |
| PROC-1 | Type check in CI | Built, ported to main 2026-12-10, in review | App | `npm run typecheck:gate` replaces the no-op `npm run typecheck` step in `build-test` (after `npm ci`; `fixture-gate` untouched). Baseline regenerated from main at 8d4fcc1: 2,262 errors, 950 distinct. On that tree the gate passes (exit 0, about 30 s); with one deliberate error added (`TS2322` in `massingData.ts`) it fails naming that error (exit 1); removed again. The 2a6b8fb baseline failed on today's main with 2 reworded messages, which is why it was regenerated. 9 gate tests pass; lint 0 errors |
| PROC-2 | `solver-floors` fails on most commits and is merged past (27 of the last 30 at the audit) | Built, in review. Not decided (owner, decision 10): whether the check is required in branch protection, and whether 488278's floor is raised; neither is changed here | App (CI) | The reporting half; the engine half is MAX-1. (1) The policy note in `.github/workflows/ci.yml` no longer allows a merge over a red: a red is a max-units regression, reported on the pull request and fixed or explained before merge. (2) `scripts/db-battery/run.mjs` writes its numbers to the run's summary page: per parcel the floor area captured and its floor, homes and their floor, the app plan call's seconds and whether a retry was used, then the other checks (first plan, subdivision lots, the rotating parcels). Before, the numbers were only in the log and the app plan's time was nowhere. (3) The retry after a statement timeout stays but shows as a warning on the run with both times. (4) `.github/pull_request_template.md` asks for the `solver-floors` result and the ledger row. No floor changed; console lines unchanged. Check: 13 tests in `scripts/db-battery` pass (7 new for the table and the warning; 4 new that run `run.mjs` against a stand-in engine: pass, one timeout then pass with the warning, two timeouts fail, 87 homes against 110 fail with the numbers still written). `main` before this: `solver-floors` passed on its last four runs (fb8b81a, 8d4fcc1, 72d21ca, d524bec); on d524bec 553450 98.5% against 96% (102,911 of 104,500 sq ft), homes 110 against 110, 488278 97.2% against 83%, no retry, and the app plan answered about 17 s after the capture line against a 20 s limit (log timestamps). The pull request's own run and its summary table are quoted in the pull request. Nothing to see on the live site (a CI check) |
