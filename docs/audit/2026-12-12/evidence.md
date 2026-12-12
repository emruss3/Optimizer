# Measurement record

[Ranked work](scope.md) · [Audit overview](README.md) · [Checklist](https://github.com/emruss3/Optimizer/issues/608)

The deployed app was `20fbbff · 2026-12-12 15:43 UTC`. The isolated replay checkout was `20fbbfff`. Earlier observations have their own builds below. Live visits were serial, signed out and unsaved. Selected first drafts were retained for inspection with the optional comparison that stores a choice blocked. A stored input can differ from today's engine. A simulated budget edit or a parking screen is evidence about the application, never a certification of a site.

## 1. Apartments and garage • 1023 21st Ave N

**Production, 553602, revision `ee12b2b8`.** Open the initial layout, expand the apartment fit evidence and Schedule → Floor drawings, then select every level in Building stack. One base calculation and one price. The live summary printed 349 homes, 306,033 gross sq ft, 259,620 net sq ft and 85% efficiency. The price used 349 homes with 353 stalls. The same revision on `59392d0` produced 349 in Excel and the priced mix listed here, recorded under NUM-12 in the ledger. Selecting each apartment floor on the deployed build gave the following counts.

| Level | Studios | 1 bed | 2 bed | 3 bed | Drawn / room drawings |
|---|---:|---:|---:|---:|---:|
| R1 · physical story 2 | 11 | 27 | 12 | 1 | 51 / 51 |
| R2 · story 3 | 16 | 32 | 13 | 1 | 62 / 62 |
| R3 · story 4 | 16 | 32 | 13 | 1 | 62 / 62 |
| R4 · story 5 | 16 | 32 | 13 | 1 | 62 / 62 |
| R5 · story 6 | 16 | 32 | 13 | 1 | 62 / 62 |
| **Drawn total** | **75** | **155** | **64** | **5** | **299** |
| **Program / price mix** | **73** | **207** | **66** | **3** | **349** |
| **Drawn less program** | **+2** | **−52** | **−2** | **+2** | **−50** |

The difference is 14.3% of the planned count. The floor screen rounds 349 / 5 up to 70 for each floor. Adding those display targets would produce a spurious 350th home. Do not subtract 50 from the approved target or simply add 50 one-bedrooms. The type mix differs as well. The earlier 305 count on MAX-3 is a historical observation. Keep it with its own evidence.

**Core and access.** The summary reports two exit stairs and three elevator cars. Each plan draws four stair reservations and one elevator bank. The exit-count minimum and the two extra stairs for travel are different facts. A bank symbol does not verify the number of cars, openings or usable landings. The purple lines join the housing plans only. R1 includes resident spaces displacing 11 homes, yet the hall check on that very floor says 62 entries connect. It reports dead ends of 15.6, 165.2, 130.7, 109.8 and 52.2 ft against a 50 ft limit. Four exceed the displayed threshold. Travel starts at an approximation near unit centers. These are design warnings pending actual paths, doors and review.

On the older 310-home replay using fitted entry projections, discarding the copied typical-floor travel result and calculating it again changed the R1 entry count to 51. The worst dead end still measured 164.2 ft. Trace `render3d/floorSchedule.ts`, `render3d/unitStudy.ts`, `apartmentStudyEgress.ts`, `render3d/BuildingStackView.tsx`, `ui/BuildingSummary.tsx` and `src/components/site-planner/unitLayout.ts`. Recompute travel after removing modules, then test door-to-exit paths and an actual discharge to the outside.

[Residential floor and stack](figures/r1.png) · [P1](figures/p1.png) · [B1](figures/b1.png)

| Deck | Input allocation | Drawn, selectable and sent for pricing | Resident connection shown |
|---|---:|---:|---|
| P1 · story 1 | 151 | 157 | Unresolved |
| B1 · basement | 202 | 196 | Unresolved |
| Total | 353 | 353 | Neither deck mapped to a housing core |

Both decks explicitly warned that turning and clearance were unverified. The constant 353 total hides a difference of six stalls on each level. The project has zero code-minimum stalls in the displayed zoning and a 389 market target, so drawn parking falls 36 short of market. A zero zoning minimum does not satisfy the owner's parked multifamily rule.

**Additional garage findings from a stored 310-home input, not measurements of today's ramp.** The geometry in `api/parkingFacility.ts` assigns equal elevation increments per vertex index. Over 12, 83.33 and 12 ft runs, a 10 ft rise produces slopes of about 27.78%, 4% and 27.78% despite a 12% label. Generate a station-based ramp profile with discrete transitions and landings. In the stored layout, 157 + 196 spaces are all standard, with no individually designated accessible spaces. The drive graph reached every space, yet removing drives still allowed a verified layout result with unknown reachability. The selected-stall route highlights only directly adjacent aisles. None of the 353 stored spaces passed that direct-link test. The marked centerline and a swept-turn analysis answer different questions.

**Edit on production, #612 and #624.** Removing the garage changed the draft from `ee12b2b8` to `335db1f8`. 349 homes and 306,033 gross sq ft remained. Stalls changed from 353 to zero, three garage budget lines disappeared, and sitework changed from $10,300,428 to $3,165,406. The stale-price notice appeared and one new price completed. The revised note correctly said 389 short. The edit was discarded. This is a check of update propagation, not a viable unparked design.

## 2. Building and parking controls

The saved plans below used current code with recorded inputs. Replays with missing compiled apartment dimensions used defaults and cannot replace a current live count. Use separate tests of slot geometry, actual 2D/3D markings, continuous vehicle reach, maneuvering and a step-free path to a core.

| Saved case | Floor study vs program | Stall label / full local screen / individual markings | Key exception |
|---|---|---|---|
| 451 Ponder `823c9300` | 195 / 156 under default sizing | 165 / 102 / 71 | All three outside walks connected in the pinned case. An inward probe at two entries hits a fitted home. The original entry-route starts differ from the selected doors. |
| 1011 21st `a9846713` | 109 / 127 | 95 / 93 / 58 | A separate 2D scaling path displaced one elevator-bank center by 31.81 ft relative to the stack. Compare projected axes and actual core IDs. |
| 468 Ponder older walk-up | 95 / 101 | 188 / 22 / 86 | Two outside connections failed in this replay. A newer live visit showed 117 homes. Preserve separate versions. |
| 5525 Mt View older apartment study | 30 / 32 | 48 / 48 / 48 | One building failed with zero stairs. Parking numbers alone cannot establish access. |

The full local screen checks paved aisle support and street access. Even a passing result needs clearance, turn and accessible-route checks. Compare the pinned 451 result with #619 and #620. The 3/3 outside result merits an update to GRD-8 by Cursor. The ledger still records the engine entrance-face issue GRD-8e. An outside walk alone cannot prove a path into the lobby.

**Walk-up control.** At 0 Whites Creek Pike, `f5db636`, revision `e22a373b`, the initial live two-story design had 17 homes, two stairs and zero elevator cars. Lobby wording correctly described ground-floor leasing and amenity substitutions without mentioning elevators. It drew seven of nine on that first floor and nine upstairs, 16 of 17 overall. A separate synthetic 468 A three-story response with an elevator could still pass the current checks. Add explicit story-boundary tests.

## 3. Structural rule to carry through the model

Record the material of each story, its support and the reason for its classification. Count above-grade stories separately from the basement, parking and residential floor counts. This is the owner's design and underwriting rule. Verify the actual construction type, separation, local amendments, height, area, egress and accessibility independently with the responsible professionals.

| Test | Project rule | Required evidence |
|---|---|---|
| 1–3 above-grade stories | Default walk-up, no elevator unless independently required. Stick eligible. | Grade exits where applicable, stairs between levels, discharge and documented access strategy. |
| 4–5 stories | Stick eligible up to five. | Check served floors, lifts, code, floor loads and fire assumptions. |
| Six stories, first floor a qualifying podium supporting five stick stories | **Allowed five-over-one.** Model and price the podium separately. | Confirm podium material, transfer structure, separation and support. Use appropriate podium and upper-level rates once. |
| Six stories without a qualifying first-floor podium, or taller than six | **Use concrete. No six-story stick option.** | Re-evaluate columns, grids, core, spans, slab and floor depths, foundations, garage clearance, yield, cost and schedule. Flag missing concrete pricing. |
| Unknown level structure | Unverified. | Ask the engine for the assembly and price source. Do not infer it from a garage label or guess a rate. |

1023 has B1 below grade, P1 on story one and five residential floors above. Its arrangement can qualify for five-over-one. The summary “Type III or over a podium” does not establish the assembly. At 1011 both recorded buildings have six residential levels at estimated model base offsets of 0, 14, 24, 34, 44 and 54 ft with no parking podium. Verify whether a qualifying first-story podium exists. Until then flag structure and rate selection, and test the concrete case. A bare story count or a generic podium contract rate cannot prove the material. The scene currently subtracts parking levels in the residential story calculation. Test three housing floors over P1 as four above grade, and explicitly check the applicable elevator rule. Price B1, P1, transfer structure, apartments and excavation separately and remove embedded garage costs only once.

## 4. Single-family design selection

**Local app `20fbbff`, recorded 43-lot Heiman plan, synthetic prices, desktop and emulated phone.** Start on lot 1, open Homes, choose Dogwood, view Plans, then Apply. The desktop path took four clicks. A second selection and undo restored the expected revision. The main problems arise before and around confirmation.

| State | Revision | Dogwood / Gladeview in price | Wall / paving quantities in price |
|---|---|---|---|
| Committed Gladeview | `5450315f` | 6 / 7 | 1,580.6 / 85,206 sq ft |
| Preview Dogwood | `07d1d359` | 6 / 7 | 1,542.8 / 85,382 sq ft |
| Applied Dogwood | `ff53d4ff` | 7 / 6 | 1,542.8 / 85,382 sq ft |

**Preview has financial side effects.** The preview promised nothing would change, but pricing used the new quantities with the old mix and 2,159.03 sq ft average. Applying changed the average to 2,149.13. In the local mock, Save version sent committed geometry with no investment, while the browser comparison stored mixed quantities under the committed revision and retained them after Cancel and reload. Save scenario sent the preview key. Tab return and 2D Cancel without saving restored the original quantities. The separate 3D Cancel attempt timed out. No real database writes took place. Check `housing/HomeStudio.tsx`, the preview, price and save paths in `SiteWorkspace.tsx` and `ForSaleFinancials.tsx`. Keep preview deltas local and never serialize a preview as a committed comparator.

**Finding and applying a design.** In this test just three of 18 catalog entries fit. The height warning disappeared after Apply without a new zoning answer. The library return path reset the intended Station Creek choice to Gladeview. On the phone the fixed footer left about 71 px of canvas visible. The Homes table hid Price off the right edge. Plans initially showed inspiration text with the placed schematic collapsed behind the references. At 1366×900 the 3D host measured 794×253. Expanding Fill could collapse the list to zero height. Filling five pads used substitutes outside the target mix, then the control changed to all 43 lots. Do not silently expand the next action's scope. Show a confirmable list of changes, locks, substitutions, warnings and the effect on price.

[Phone picker](figures/phone-homes.png) · [Phone Plans](figures/phone-plans.png) · [Desktop picker](figures/desktop-homes.png)

## 5. Grading, joined streets and access

**Offline grade harness.** Run the December 10 [measurement harness](../2026-12-10/grade-harness/) on both looks. The 16 runs finished. T1b compared 640,275 samples per look. T12 found zero open interior mesh edges and zero slits. T9 found no close top pairs in its test. Even a continuous mesh can follow an erroneous grade or disagree locally with the correct one. For each row, compare the rendered triangles to the grade surface, inspect the coordinates of the worst samples, and classify intentional vertical faces and boundaries.

| Saved plan | Points per look | Over 1 inch, Review / Illustrated | Largest local T1b gap | Uncovered per look |
|---|---:|---:|---:|---:|
| 4701 Bowfield | 148,243 | 2.1% / 2.1% | 27.9 in | 1 |
| 2400 W Heiman | 191,515 | 2.0% / 2.2% | 28.1 in | 0 |
| 0 Union Hill | 115,167 | 0.5% / 0.5% | 12.4 in | 0 |
| 2622 W Heiman | 40,989 | 1.4% / 1.4% | 3.9 in | 0 |
| 1023 21st | 23,184 | 0.2% / 0.2% | 70.8 in | 0 |
| 468 Ponder | 42,083 | 0.8% / 0.8% | 30.6 in | 0 |
| 451 Ponder | 48,960 | 1.3% / 1.3% | 20.0 in | 0 |
| 5525 Mt View | 30,134 | 0.6% / 0.6% | 20.2 in | 1 |

- **Alameda Street at 1023.** The off-property road fragment `road-30` is 23.501 ft long. At the road-5 to road-30 join the separately smoothed profiles disagree by 7.046 ft before blending. Road-29 joins the other end. The first 6.715 ft rise 3.245 ft in the grade plan (48.33%) and 3.274 ft in the visible triangle trace (48.76%). This is a local spike, not the average for the street. Joining the original road-5 → 30 → 29 lines before profiling reduced that test peak to 3.74% in an isolated experiment. Follow `streetGrading.ts` and the context-road inputs. Avoid regrading real existing streets without topographic evidence.
- **Sidewalk measurement.** The grading reader skips intervals under 0.5 m. On two 468 frontage paths every one of 172 and 275 intervals was too short. Finished slopes of 8.27% and 8.50% read as 0%. Two Mt View walks at 5.57% and 6.53% did the same. No eligible cross section was measured for 17 supplemental paths. Resample by cumulative station, include grade breaks and short endpoints and return unknown for insufficient evidence. Agreement between two panels using the same reader can hide the same mistake.
- **Curb, drive and water.** At Bowfield 35 of 35 walks and all 35 aprons met pavement within one inch, yet 17 of each climbed outward by more than one inch. The measured curb reveal had a 6.80 in median, 11.69 in p95 and 22.07 in maximum. Locate curb cuts and gutter inverts, distinguish intended transitions, and compare with the six-inch standard detail. Drive profiles over 12% included 16/35 at Bowfield and 15/43 at Heiman. In a separate screen for a rise greater than half an inch between 1 and 3 ft from buildings on landscaped rays, 3 Bowfield, 10 Heiman subdivision, 2 Union Hill and 13 townhome buildings were flagged. Confirm paths and outlets before diagnosing ponding.
- **Entrances and foundations.** The pinned 451 case connected all three exterior entries, with a remaining frontage gap and walk deviation up to 9.34 in. The older fixture reached only two after a timeout. Keep both captures. Inspect door/landing elevations, risers, accessible approaches, curb transitions and the sidewalk across each driveway. A 10.1 ft bank near 1023 building 1 and a 183.52 in local walk discrepancy at Mt View need sections and a check of the actual grade, wall and foundation geometry.
- **Connected and missing service routes.** On production at Brightwood, revision `22c13f12`, six measurements agreed at 32.2 ft. 32 ft each of water and sewer cost $1,378 + $2,807 = $4,185. The profile still peaked at 28.8% even though the net elevation change was only +0.2 ft. At 0 Martingale, `477ff91a`, Inspector reported public frontage, zero drives onto the street and an unknown route length, Grading had no profile and Utilities said zero of one served. The assumed 626 ft was excluded. LIVE-8 remains open for the missing route and its price. Trace the engine drive geometry through app clipping and placement before assigning a physical cause. Neither a length match nor a cost match proves a drive is buildable.
- **Profile direction, offline only.** On a different 33.0 ft Brightwood replay the first point was 0.045 ft from the house, the last within 0.001 ft of frontage. `GradingPanel.tsx` captions the start as street and end as garage. `gradingReport.ts` keeps the raw direction. Check endpoint proximity before labeling signed rise. The physical side of the dip in the live plan is still unknown.

## 6. Finance and export checks

**Do not release these overrides as verified economics.** The first four rows are local probes. The final two are production comparisons. No user transaction is implied.

| Probe | Observed result | Fix and retest |
|---|---|---|
| 1023 recorded price, Vantage inputs, $0 land and synthetic 60/40 soft lines | Increasing Title by $1,000 took total soft costs from $8,353,878 to $9,485,047. Reset produced $11,622,326. Total development cost was $114,744,591 → $116,000,564 → $118,373,651. | `finance/FinancialsV5.tsx` divides by building hard cost. `finance/devModel.ts` and `finance/excelExport.ts` apply that fraction to hard cost **plus sitework**. Apply one basis and reset against original amounts. |
| Fixed parking, gross area 306,033 → 336,636 sq ft | The two recorded decks cost $15,118,718. At the larger area the model returned $82,886,107.53 for the building including parking. Separate garage dollars would yield $81,374,250.56. | Keep the physical garage line independent of a residential area edit. Audit `costLedger.ts`, `inputs.ts`, the podium credit and Excel. Recalculate quantities explicitly if a changed structure truly changes parking. |
| Vantage gross area override | The app accepted 255,315 net sq ft against 200,000 gross, or 127.66%, with all five model checks green. | Enforce a valid efficiency and reconcile room areas with floor limits. The displayed 1023 unit sizes and mix multiply to 259,022 sq ft versus 259,620 stated, a 598 sq ft difference that needs a documented bridge. The older input already deducted 598 sq ft of non-unit area before applying efficiency. Check the current basis before making any deduction. |
| Financing boundary | A synthetic 70% advance facility maturing in month 12 with no extensions allowed $47.35M of cumulative draws in months 13–55. Month 56 was final closing and repayment. This was draw volume, not simultaneous outstanding debt. A separate model input with negative site and land cost and 125% LTC passed a publication check. | Validate input ranges at the model and screen, require an extension, refinancing or an equity gap after maturity, and show peak funding before same-month paydowns alongside closing debt. |
| Townhomes · 2622 W Heiman on `20fbbff` | Revision `3dd032d3`, 44 homes in header, Inspector, request, reply, Financials and Excel. 86,636 heated sq ft and $856,567 sitework matched. 1,190 cubic yards of cut and 98 imported produced $38,378 + $1,441 = $39,819 on both screens. | Retain #623 rounding tests. Live impervious area was 70,691 sq ft vs 63,970 in the 32-home fixture. Identify the rate precision and revision behind each line. Do not substitute the old fixture total. |
| Single-family · 2400 W Heiman | Earlier live `392218a`, revision `9dbe2199`, priced and exported 43 homes. 38 lots with four assigned designs plus five allowances. Heated area 93,853.29 sq ft and sitework $3,000,298 tied. The deployed 3D view still flags five empty pads. | Preserve the distinction between homes included in a scenario and selected designs. Match the five allowances to lots, check access, and replace each allowance on actual placement. |

**Workbook results.** The focused financial test set passed 316 tests with seven TODOs. The spreadsheet group passed 23, including nine LibreOffice tests with ten workbook recalculations. The independent readback found monthly project distributions equaled LP plus GP co-invest distributions and promote within $0.000001. The Vantage rental control showed 28 passes, zero failures and four inapplicable rows. A separate 148-home for-sale case at zero land gave 28 ties, $10,357,077.36 profit and 63.8874% project IRR. This is a synthetic control separate from the 43-lot site. Deliberately changing workbook inputs produced differences against the frozen app snapshot, including ten Delk checks. Reprice in the app for a refreshed comparison. No current signed-in, item-by-item certification of all production workbooks was performed.

## 7. Speed, materials and realism

[Heiman live aerial](figures/01-heiman-live-aerial.png) · [Initial trees](figures/02-lanes-initial-trees.png) · [Detailed trees](figures/03-lanes-detailed-trees.png) · [Facade overlap](figures/04-lanes-entry-overlap.png)

- **Production Heiman, 43 lots, `9dbe2199`.** Entry JS was 325,488 bytes decoded and 101,466 encoded. The 1,487,961-byte decoded workspace chunk started about 2 ms after the click. The initial camera had 2,473 far trees at 20 triangles each and 1,057 surrounding trees at 80 each. Those two tree groups totaled 134,020 of 553,824 first-frame triangles. The recorded regression input has a different tree count, 6,487, and fell from 771,920 to 192,980 temporary triangles. The default Illustrated aerial retained the groves, though the site is small on screen and distant crowns read as pale specks. No page or renderer errors were logged. The camera's geometry hash and project revision deliberately cover different inputs.
- **Production 2518, earlier `f5db636`.** The reference transition reported a 318.42 s main-thread task in a software-rendered browser with no plan solves. The earlier 2D screenshot also stalled. Record a profile on representative hardware. The trace does not identify the expensive function.
- **Offline 2518, current code.** All 20 authored home IDs mapped through the scene. In the same 1024×576 street view, the whole Illustrated frame drew 449,520 triangles in 40 calls with initial planting and 1,142,464 in 73 after refinement. Frame-to-pixel readback rose from 6.01 to 16.40 s on software rendering. These are test timings, not hardware frame rates. The early crowns appear suspended. The settled view improves them. Review and Illustrated also showed interference at 313 Edith Circle where 13 targeted probes found foundation and siding within 0.000010 inch. Check `housing/architecture.ts` and `render3d/siteScene.ts`. Remove the physical overlap in the shell, preserve the grade, and inspect the result at an eye-level camera.
- **Concurrent work.** In a local seven-second one-slot simulation with 12 Chromium sessions opening the same 553450 draft, sharing one computation took the last pricing marker from 110.5 to 25.9 seconds, with 130 fewer busy replies. Those sessions shared one fixture and identical authorization. The archived 73-home timing fixture is older than the 110-home solver control. Do not use it to validate yield. Distinct inputs still queue. The [capacity scope](https://github.com/emruss3/Optimizer/issues/608#issuecomment-7654580416) covers cold and warm lookups, probes, instrumentation, stop conditions and alternatives. No production load test was run.

## 8. Test boundaries and handoff

The combined application changes passed 354 focused tests with seven existing TODOs, and the type gate reported 2,239 existing diagnostics with none added. The independent design, finance and parking test groups overlap other suites. Do not add test totals together. All five follow-up PRs #622–626 and their main solver checks retained 110 homes at 98.5% capture. #608 still needs the owners' checks against the latest evidence. The hardware rendering check, signed-in search, stored-plan release, actual Martingale drive, resident route to the garage and reload decision remain open. Structural engineering, civil design, actual site survey and cost quotes require their own review.
