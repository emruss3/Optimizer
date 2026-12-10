# Audit slice C: multifamily flow, function and UI/UX

Date: 2026-12-10. Read-only audit; no source file, database row or project was changed.

## How this was checked

- **Local app** (`localhost:5199`, current main) against the mock store, which replays engine answers captured from the live database on 12-09. Three plans walked end to end at 1600×1000, one again at 1280×800.
- **Live site** (`optimizer-omega-three.vercel.app`), signed out, view and generate only, nothing saved:
  - 04:17 UTC, 1023 21st Ave N: the plan request failed ("transport failure") while several audit runs were loading the database. Run stopped when asked.
  - 05:02 UTC, 1023 21st Ave N (build fc80692, plan revision fa40af98, the same plan as the local store): planner page, fit evidence, Schedule, Checks, Results and Financials dock tabs, Building stack (P1, B1, R1, R5), Financials tab. Files `L2_602_*`.
  - 05:39 UTC, 468 Ponder Pl (plan revision e9da3b0d): the same pages. Files `L2_461_*`. The live engine now draws a different plan here than the one stored on 12-09: 117 homes in two 4-story buildings, not 101 homes in two 3-story buildings.
  - The tie-out agent's live capture of 1023 21st at 04:45 UTC (`../tieout/live1_mf602.*`) was read as well.
  - Not walked on live: 5525 Mt View Rd, the 3D view, Edit plan, Escape, the Compare options button.
- **Code read**: `generateMfPlan.ts`, `SiteWorkspace.tsx` (generation path), `unitLayout.ts`, `unitStudy.ts`, `connectedGarageLayout.ts`, `parkingFacility.ts`, `garageReview.ts`, `TabulationPanel.tsx`, `ResultsPanel.tsx`, `SitePlanCanvas.tsx` (legend), `SitePlanDesigner.tsx`.
- **Engine**: read from the stored engine answers only. No SQL was run against the live database (throttle). Engine causes below are therefore marked "engine code not read".
- Evidence files are in `/tmp/claude-0/s/875832778877/scratchpad/audit/mf/`. Prefix `M` = local 1600 px, `N` = local 1280 px, `t602` = local tours, `L` = live.

Each finding is tagged **seen live** or **code/local only**. "Local" means the local app replaying the live engine's stored answer of 12-09.

## The three plans

| | 1023 21st Ave N (553602, MUG); live and local are the same plan | 468 Ponder Pl (659461, RM40); stored plan of 12-09, local | 5525 Mt View Rd (660125, RM15); stored plan, local |
|---|---|---|---|
| Engine plan | podium, 1 building, 5 floors over 1 garage level + 1 below grade | 2 walk-up bars, 3 stories, surface parking | 2 walk-up bars, 3 stories, surface parking |
| Gross floor area | 306,033 SF | 92,865 SF | 34,560 SF |
| Homes, engine generator | 280 | 122 | 32 |
| Homes, engine after unit program (what the page shows) | 310 | 101 (61 + 40) | 32 (25 + 7) |
| Homes per floor, engine | 62 | 21 and 14 | not reported |
| Home outlines the floor plate draws | 290 (50 ground, 60 above) | 95 (A: 16, 20, 20; B: 13, 13, 13) | 28 (A: 6, 8, 8; B: 2, 2, 2) |
| Homes the room-fit study accepts | **78** | 95 | 28 |
| Gap, engine vs drawn plate | 20 fewer drawn; 232 fail the fit | 6 | 4 |
| Mix, engine | 65 studio / 180 1BR / 62 2BR / 3 3BR | 16 / 59 / 26 / 0 | 0 / 17 / 11 / 4 |
| Mix, fitted | 33 / 30 / 15 / 0 | 11 / 58 / 26 / 0 | 0 / 14 / 14 / 0 |
| Homes the pro forma finances | **349** | 101 | 32 |
| Engine rework-to-fit | not present on this plan | skipped: "no time left in this call for a redraw" | not present |

### 468 Ponder Pl as the live site drew it on 12-10 (05:39 UTC)

| | Live plan, revision e9da3b0d |
|---|---|
| Plan | two 4-story buildings (elevators), surface parking, 106,720 SF gross |
| Homes shown | 117 (19 studio / 70 1BR / 28 2BR) |
| Home outlines drawn and fitted | 111 (A: 13, 17, 17, 17; B: 11, 12, 12, 12); mix fitted 23 / 65 / 23 |
| Gap | 6 |
| Stalls drawn | 216 |
| Stalls the app finds reachable from the street | **99** |
| Required | 161 |
| Parking wording on the page | "216 drawn, 99 reachable from the street, 57 in the preliminary bay-fit estimate, 14 meet the modeled surface screen", "14 / 161 modeled", "Parking shortfall · 99 of 161 stalls", "Ratio 0.85/u" |
| Warnings on the drawing | "Parking is drawn without a route to the street", "Drive stops here · no drawn connection to the street · 14 ft short", five "Not reached from the street" labels |
| Stalls per home | 1.85 drawn (34% over the requirement), 0.85 reachable |

### Floor area on a typical floor (from the app's own ledger)

| | 1023 21st, floors 3–6 | 468 Ponder A, floors 2–3 |
|---|---|---|
| Floor, gross | 61,211 SF | 18,706 SF |
| Fitted homes | 11,535 SF (19%) | 16,369 SF (87.5%) |
| Corridor | 5,761 SF | 1,598 SF (8.5%) |
| Cores | 2,569 SF | 739 SF (4%) |
| Unassigned | 38,330 SF (63%) | 0 |

The engine's unit program assumes 85% of gross is rentable on both plans. On the live 468 Ponder plan a typical floor of building A is 15,396 SF gross: 13,081 SF homes (85%), 1,315 SF corridor, 1,000 SF cores.

### Parking

| | 1023 21st Ave N | 468 Ponder Pl | 5525 Mt View Rd |
|---|---|---|---|
| Stalls, engine | 353 (151 ground level + 202 below grade) | 188 | 48 |
| Required | 0 (overlay, no minimum); market target 389 | 157 | 48 |
| Stalls the app can draw | **307** (151 + 156) | 188 in bays | 48 |
| Other counts on the page | "353 modeled (not drawn as supply)", "— / not evaluated", "PKG REQ 389", "Ratio 0.00/u", "No parking counted for this plan" | "188 drawn", "106 in the preliminary bay-fit estimate", "20 meet the modeled surface screen", "20 / 157 modeled" | "48 / 48 modeled" |
| Garage plate per level | 61,207 SF | — | — |
| SF per stall, engine count | 347 overall (405 ground, **303** below grade) | — | — |
| SF per stall, as drawn | **399** overall (405 ground, 392 below grade) | 398 (30,607 SF bays + 44,272 SF drives) | 408 (engine's figure) |
| Benchmark | 320–350 structured | 300–350 surface | 300–350 surface |
| Stalls per home | 1.14 by engine count, 0.99 as drawn | 1.86 (20% over the requirement) | 1.50 |

At 330 SF per stall the two garage levels at 1023 21st would hold about 370 stalls. The drawing holds 307. That is about 63 stalls, or 20,800 SF of garage, lost to layout: one orientation of bays across a U-shaped plate, a blank block of about 7,000 SF in the west arm, single rows left in the east arm, and no ramp between the levels.

### Money shown for the same plan, in three places

| | Inspector and Financials tab | Dock › Results ("Scheme pro forma") | Dock › Financials (engine, fin_v4) |
|---|---|---|---|
| 1023 21st: total cost | $105.29M local, $105.51M live (349 homes, land at $0) | $76.7M ($247K a home, 310 homes) | $131M ($376K a home, 349 homes, land $27.3M) |
| 1023 21st: yield on cost | 6.07% | 6.17% | 4.72% |
| 1023 21st: IRR | 12.2% | — | 1.4% |
| 468 Ponder, stored plan (101 homes): total cost | $20.15M | $43.6M | $23.6M |
| 468 Ponder, stored plan: yield on cost | 6.28% | 3.55% | 5.21% |
| 468 Ponder, live plan (117 homes): total cost | $23.02M | $46.9M ($401K a home) | $26.4M ($226K a home) |
| 468 Ponder, live plan: yield on cost | 6.51% | 3.80% | 5.54% |
| 468 Ponder, live plan: IRR | 15.0% | — | 7.3% |
| 5525 Mt View: yield on cost | 3.05% | 5.12% | 20.31% (stored answer is the older fin_v3) |

This belongs to the tie-out slice; it is listed here because a multifamily user meets all three within two clicks.

## Ranked findings

### P0: broken or wrong

**1. The room-fit study rejects 232 of 310 homes on the podium plan, and every page repeats it.** seen live (the 78 / 310 and 232 figures; the per-floor reasons were read locally on the same plan revision, fa40af98)
- What: "Concept fit 78 / 310", "232 scheduled units are not demonstrated", repeated on Site Planner, Financials and Code Compliance. On each upper floor 16 of 60 outlines pass; 14 fail "Part of the module falls outside its floor plate" and 30 fail "This module does not have a clear exterior side for the template". 63% of every floor is labelled unassigned.
- Cause: two things meet. (a) The engine's podium footprint is one 43-point ring with sliver edges of 0.1–0.5 ft and wall directions that drift between 6.8° and 9.5° on the same face, so its walls are not parallel. (b) The app tests each rectangular module against that ring with a tolerance of 1.5 in (`unitStudy.ts:163-186`). A module on a skewed wall either pokes out or stops short of the facade, and both count as no fit. On the rectangular bars at 468 Ponder the same test passes 95 of 95.
- Evidence: `M602_02_plan.png`, `M602_03_fit.png`, `t602_s_r1.png`, `M602_run.json` (fit ledger); stored plan `buildings[0].geom_2274`.
- Fix: (1) Engine: square the podium ring before it is returned (snap wall directions to the block's two axes, drop edges under 1 ft). (2) App: fit homes to the real facade, trimming or extending the module's outside wall up to a set depth range, in place of the 1.5 in limit. (3) Show one fit number, in one place.
- Effort: M (app), M (engine). Where: app `unitStudy.ts`, `unitLayout.ts`; engine podium drafter (not the parking function).

**2. Engine and floor plate count homes per floor separately and disagree on every plan.** seen live (totals on both live plans); per-floor engine counts read from the stored answers
- What: engine 62 a floor vs 60 drawn (50 on the ground floor) at 1023 21st; 21 vs 20 and 14 vs 13 at 468 Ponder; 32 vs 28 at Mt View with no three-bedroom drawn although four are scheduled. Live 468 Ponder: 117 shown, 111 drawn, and the drawn mix is 23 studio / 65 one-bed / 23 two-bed against 19 / 70 / 28 scheduled. The engine reserves 598 SF of non-home area on the podium's ground floor; the app takes 10 homes there for lobby, leasing and amenity. On walk-ups the engine reserves 0 and the app takes 4 homes.
- Cause: two implementations of the same question: SQL `fn_mf_floor_fit` and TypeScript `computeFloorplate`. They share the rulebook's numbers but not the layout method or the ground-floor programme. The app never reads `homes_per_floor`, `floor_fit` or `rework_to_fit` from the plan (no reference in `src/`).
- Fix: one source. Either the engine returns the per-floor schedule it counted (homes by type per floor, ground-floor rooms) and the app draws that, or the app's plate count is sent back and the engine reworks to it. Add the ground-floor programme (lobby, leasing, amenity at 20 SF a home, back of house) to the engine's count. Add a fixture test that fails when the two differ by more than one home a floor.
- Effort: L. Where: both; engine unit program and floor fit, app `unitLayout.ts`.

**3. Rework-to-fit silently does nothing when the call runs out of time.** code/local only (the skip is in the stored 12-09 answer; on live the 6-home gap is still there on the new plan, but I did not capture that answer's rework field)
- What: 468 Ponder's plan carries `rework_to_fit: {"skipped": "no time left in this call for a redraw"}`. The page shows 101 homes with 95 fitted and no sign that a rework was due.
- Fix: treat it like leveling (`needsLeveling`, `generateMfPlan.ts:1834`): the engine returns `rework_to_fit.pending`, the app calls the long path (`engine-long`) for the rework and shows "reworking the site to fit N homes" in the working bar.
- Effort: M. Where: both.

**4. The garage is counted at 303 SF a stall below grade and drawn at 392; 46 stalls on that level exist only as a number.** seen live (151 / 151 on P1, 156 / 202 on B1, "No modeled ramp or landings")
- What: "156 stalls drawn / 202 reported for this level" on B1; P1 shows 151 / 151 only because the drawing stops at the reported count. "No modeled ramp or landings. Inter-level access is unresolved." Homes are sized against 389 stalls (the market target) while the plan reports 353 and draws 307.
- Cause: the engine appears to count stalls by a flat area ratio (61,207 SF ÷ 202 = 303 SF; engine code not read). The app's layout (`connectedGarageLayout.ts`) tries one bay direction over the whole plate, keeps only the largest connected group of aisles, uses no single-loaded bays in leftover strips, and draws no ramp.
- Fix: (1) App: lay out each arm of the plate along its own axis, join arms with a ring aisle, fill strips of 42 ft or more with single-loaded bays, reserve a ramp bay and the stair and elevator cores, then report the count. (2) Engine: take its garage count from a per-arm bay count at a stated SF per stall (330–350), not a flat ratio. (3) Size homes to the stalls the plan holds.
- Effort: L (app layout), M (engine count). Where: app `connectedGarageLayout.ts`, `parkingFacility.ts`; engine garage count and unit program. The surface parking function another session is editing is not involved.

**4a. The live plan for 468 Ponder draws 117 of its 216 stalls with no route to the street.** seen live (12-10, 05:39 UTC; `L2_461_02_plan.png`)
- What: the default plan the live engine returned shows "Parking is drawn without a route to the street" and "Drive stops here · no drawn connection to the street · 14 ft short". The app counts 99 of 216 stalls as reachable, so the page reads "Parking shortfall · 99 of 161 stalls" on a plan that draws 55 more stalls than it needs. The plan stored on 12-09 for the same parcel (188 stalls) had no such warning.
- Cause: not established. Either the engine's drive stops short of the street entry, or the app's reachability test misses a 14 ft join. Engine code not read; the other session has been changing the surface parking function (`fn_mf_apply_parking_field`) this week, so this may be its work in progress.
- Fix: the engine must not return a plan whose drive does not reach the street (join the drive to the entry, or reject the plan); add this parcel as a fixture with a test that every counted bay is reached.
- Effort: M. Where: engine, surface parking and drives, in the other session's area. Hand to that session with the screenshot.

**5. The pro forma finances 349 homes on a plan that draws 310.** seen live
- What: "The plan draws 310 units; the proforma finances 349". The engine's unit program says parking limits the plan to 310; its money function says building area allows 349 and prices that.
- Fix: the money function prices the plan's own home count and mix; a larger market mix is offered as a separate scenario. Detail belongs to the tie-out slice.
- Effort: M. Where: engine money function; app `finance/inputs.ts:103`.

**6. A failed plan request always reads "The massing service did not respond (transport failure)".** seen live (possibly audit load)
- What: on the live site at 04:17 UTC the plan for 1023 21st failed with that message while other audit runs were loading the database (`L602_02_plan.png`). The same request succeeded at 05:02 UTC, so the failure itself was probably load. In code, `generateMfSitePlanV2` returns `null` for every error that is not a statement timeout (`generateMfPlan.ts:1870-1873`), and `SiteWorkspace.tsx:1207` turns `null` into "transport failure". A permission error, a 500 or a failed long-path retry all read the same, and the real message goes only to the browser console.
- Fix: return the error kind (timeout, busy, permission, engine error) and show it, with what the retry will do.
- Effort: S. Where: app.

### P1: misleading or costly

**7. Parking is described by up to five different counts on one page.** seen live on both parcels
- 1023 21st: "353 modeled (not drawn as supply)", KPI "— / not evaluated", Schedule "PKG REQ 389" and "Ratio 0.00/u", Results "Parking Ratio 0.00", Code Compliance "No parking counted for this plan", while Building stack draws 307 stalls. 468 Ponder, stored plan: "188 drawn, 106 in the preliminary bay-fit estimate, 20 meet the modeled surface screen", KPI "20 / 157 modeled". 468 Ponder, live plan: "216 drawn, 99 reachable from the street, 57 in the preliminary bay-fit estimate, 14 meet the modeled surface screen", KPI "14 / 161 modeled", "Ratio 0.85/u".
- Causes found: the ratio divides `stallsProvided`, which is 0 for a garage (`TabulationPanel.tsx:246`, `ResultsPanel.tsx:73`); "PKG REQ" uses typology default ratios (`TabulationPanel.tsx:89-95`) although the engine says the overlay requires 0.
- Fix: one parking line everywhere: provided, required, ratio, and one status. Garage stalls count as provided. Internal screens ("bay-fit estimate", "surface screen") move to a details view.
- Effort: M. Where: app.

**8. The plan gets under a quarter of the screen.** seen live at 1500 and 1600 px; the 1280 px measurement is local
- What: nine stacked rows sit above the drawing (tabs, parcel header, conditional pricing, census line, view toolbar, headline, grade status, pool line, plan basis). At 1280×800 the drawing is about 640×365 px, 23% of the screen, and the title block covers the top right of the building (`N602_02_plan.png`). In edit mode two more rows appear (`t602_e_edit.png`). At 468 Ponder the stall and building labels cover the plan (`M461_02_plan.png`); on the live plan five warning labels overlap each other and the buildings, and the headline is so long that the unit mix after it is cut off (`L2_461_02_plan.png`).
- Fix: one header row (address, zoning, acres, homes, SF, state), one toolbar row, one status line that expands; title block and legend collapsible and off the building by default; labels that avoid each other.
- Effort: M. Where: app.

**9. Three pro formas disagree for the same plan.** seen live (1023 21st: $105.51M and 6.06%, $76.7M and 6.17%, $132M and 4.71%; 468 Ponder: $23.02M and 6.51%, $46.9M and 3.80%, $26.4M and 5.54%). See the money table. Tie-out slice owns the fix; the "Scheme pro forma" in Dock › Results runs on the app's default rents and costs and should be removed or fed from the same model. Effort: M. Where: app and engine.

**10. Surface lots use about 400 SF of pavement a stall, and 468 Ponder is parked 20% to 34% over its requirement.** over-parking seen live (216 drawn, 161 required); pavement per stall from the stored answers
- What: 468 Ponder: 74,879 SF of bays and drives for 188 stalls is 398 SF a stall; 31 stalls above the 157 required while building area, not parking, limits the homes. The engine's own metric on that plan says 304 and `parking_ratio_provided` says 1.54 (188 ÷ 101 is 1.86), so its metrics were not refreshed after the parking was redrawn from 157 to 188. Mt View: 408 SF a stall.
- Fix: stop adding stalls once the requirement and the market target are met; put the freed pavement into green or homes; recompute the metrics after the parking pass.
- Effort: M. Where: engine, in the surface parking function the other session is editing. Hand to that session.

**11. "Compare options" and the Schemes tab show an empty panel.** blank panel local; the cause seen live
- What: the button switches the dock to Schemes, which is blank when the parcel has no stored options (`M602_40_compare.png`). No text says there is nothing to compare or how to make an option. "Create another option" exists only inside Edit plan.
- On live, the options list call (`fn_list_mf_candidates`) returned 401 twice for a signed-out visitor, so the list is empty there too and nothing says why.
- Fix: empty state with a "Create another option" button; move that button out of edit mode; when the list needs a sign-in, say so.
- Effort: S. Where: app.

**12. Escape closes the whole planner.** code/local only
- What: pressing Escape in the planner returns to the map (`SitePlanDesigner.tsx:28-33`), with a draft plan on the sheet. The start page then says reopening "does not restore the exact drawing you last had open".
- Fix: Escape closes the top panel only; leaving the planner with an unsaved draft asks first.
- Effort: S. Where: app.

**13. "Garage levels" opens a building section, and the section omits the below-grade level.** code/local only
- What: the inspector link opens sheet A-03 Section (`t602_garage.png`), which draws one parking level and five residential; the plan has P1 and B1. Code Compliance says "1 parking level + 5 residential". The garage plans are under Building stack.
- Fix: the link opens Building stack on P1; the section and the compliance line read the same level list as the stack.
- Effort: S. Where: app.

**13a. Neither the engine nor the app checks exit travel distance; the podium floor has two stairs 896 ft apart.** code/local only
- What: the engine's building check returns `exit_stairs: 2`, `stair_separation_ft: 896`, `ok: true` for a 61,207 SF floor with 62 homes. It tests the minimum separation (303 ft) only. With two stairs that far apart on one corridor, the middle homes are roughly 450 ft from a stair (my estimate from the separation figure); IBC 1017.2 allows 250 ft in a sprinklered apartment building. The floor needs about four stairs, and each added stair takes about one home a floor. The app's plate draws the same two stairs and labels egress "not verified".
- Fix: add maximum travel distance and dead-end corridor length to the engine's building check and to the plate's core placement; place stairs to satisfy it and count the homes after.
- Effort: M. Where: engine building-code check; app `unitLayout.ts` core placement.

### P2: gaps a multifamily developer will notice

**14. Ground-floor wording is wrong on walk-ups.** Code/local only (the stored 3-story plan; the live plan is now 4 stories with elevators). "lobby and resident spaces in place of the homes nearest the elevators" is shown for three-story buildings with no elevator (`ApartmentFitLedger.tsx:30`). S, app.

**15. The legend shows fixed unit sizes.** Seen live. "Studio · 550 SF, 1 Bed · 700, 2 Bed · 1,100, 3 Bed · 1,600" is hard-coded (`SitePlanCanvas.tsx:1558-1561`); the plan's own sizes are 524, 695, 1,097 and 1,501, and the legend lists types the plan does not have. S, app.

**16. Plan basis still says 280 homes** (seen live) on a 310-home plan ("280 units @ ~960 GSF"); the engine's text was written before the unit program ran. S, engine.

**17. Mt View draws a 40 ft long, 7-home third building** (67.3 × 40 ft, 3 stories, 2 homes a floor) about 40 ft uphill of the parking with no drive to it. The building check on the 468 Ponder plan uses a 12-home minimum per building; this stored plan predates that check. From the stored 12-09 answer; engine code not read. M, engine.

**18. No garage-to-home route.** Every garage level says "Stair or elevator connection to apartments not modeled" and "Resident route unresolved". M, app.

**19. Developer metrics that are missing or hidden.** Ranked by value:
1. Net rentable SF and efficiency (net ÷ gross) per building and for the project. The engine has it (259,620 SF, 85%); the page shows "Corridor-only ratio 90%", a different measure with an unclear name.
2. Parking ratio provided vs required vs market, in stalls per home and per bedroom (currently 0.00 on a garage plan).
3. Garage SF per stall and stalls per level.
4. Homes per floor by type, floor by floor (the engine has homes per floor; the app shows only fit counts).
5. Construction type by height (podium: Type I under Type III or V; walk-up: V-B) and what the next story would trigger. The engine returns a `construction` note ("elevator, Type III or over a podium", "walk-up") that the page does not show.
6. Stair and elevator count per building (returned by the engine: 2 stairs, 3 cars; not on the schedule).
7. Amenity SF, indoor and outdoor, per home (pool deck 1,800 SF and courtyard 19,487 SF are known; indoor amenity is reserved on the plate but not totalled).
8. Average home size on a gross and a net basis, and rent per SF by type next to the mix.
9. Coverage and open space ("not reported" on the podium plan though the engine returns 59.6% coverage).
Effort: M for one "Building summary" table fed from fields that already exist. Where: app.

### P3: polish

**20.** "Buildings & Parking · stub" in the edit toolbar; "dev only" census line; "fin_v4" tag in the dock. S, app.
**21.** Section sheet: the "Level 1 · Parking P1" label is drawn under the grade line and cannot be read; the section draws a solid bar across the courtyard. S, app.
**22.** Garage plan labels ("Garage portal", "Frontage connection") overlap at about 6 px. "Site entry" and "Garage entry" overlap on the 2D plan. S, app.
**23.** The Apartment test fit card is drawn full width above the Financials title (`M602_50_financials.png`). S, app.
**24.** The Checks tab shows only "10 generator notes (derivation receipts, no action needed)". S, app.
**25.** Too much hedging on one screen ("Conditional pricing", "Known, modeled and needs verification", "context not verified", "Concept grade", "public tie-in not verified", "needs verification"). One status chip with a list behind it. M, app.

## Waits timed on the live site

| Step | 1023 21st Ave N (05:02 UTC) | 468 Ponder Pl (05:39 UTC) |
|---|---|---|
| Click "Site Planner" to the parcel outline on screen | 0.2 s | 0.2 s |
| Click to the plan on the sheet and the page quiet | 20.1 s | 25.7 s |
| Of which the engine's plan call | 12.7 s | 17.1 s, then a second engine call of 4.9 s |
| Feedback during the wait | bar "The engine is drawing the plan… N s", counting each second | the same; then "Queued: the plan engine is busy with other plans" for about 3 s while the plan was already drawn |
| Open Building stack | 2.1 s | 0.6 s |
| Switch floor, dock tab or page tab | under 0.3 s | under 0.3 s |
| Options list call (`fn_list_mf_candidates`) | 401, twice | 401, twice |

The working bar is present for the whole wait, which is good. Two rough spots: every open of the planner asks the engine for a new plan (12 to 17 s) even when nothing changed, and the "Queued" wording appears over a plan that is already on the sheet. Both are in the capacity work already listed (stored plans, fewer calls per open).

## Code review notes (multifamily path)

- `SiteWorkspace.tsx` is 7,615 lines and `generateMfPlan.ts` 2,118; two engine answer families (`seedFamilyPlanToElements`, `mfPlanToElements`) are mapped by separate code, so each fix has to be made twice.
- Timeout path: the app waits out the 20 s limit, then asks the long path to draw the whole plan again without saving (`generateMfPlan.ts:1866-1869`). The user waits 20 s for nothing, and the redrawn plan has no stored candidate, so option lists cannot find it. A parcel known to be slow should go to the long path first.
- Leveling sends the whole plan back to the engine up to three times (`generateMfPlan.ts:1877-1893`); plans here are 70–175 KB each way.
- Duplicated logic between app and engine: homes per floor, ground-floor programme, garage stall count, parking requirement by type, pro forma.
- Silent fallbacks: `generateMfSitePlan*` return `null` on any failure; `realizeMfFeedback` keeps the error text (good); leveling failure keeps the plan and logs to console only.
- `poolPlanning.ts` and `courtAmenities.ts`: no defect found in this pass. The pool line on the page ties to the engine's 1,800 SF deck (646 SF water + 1,154 SF deck).

## Not verified

- Engine function bodies (no SQL run).
- The 3D view of garage levels and story count (left to the 3D slices).
- Whether stored options exist on live for these parcels (the list call returns 401 when signed out).
- Why the live 468 Ponder drive stops 14 ft short of the street (engine or app check).
- The engine's rework-to-fit status on the live 468 Ponder plan.
- 5525 Mt View Rd on live.
- Mt View's stored money answer is an older version (fin_v3), so its third yield figure may not match what live returns now.

## Changes to this report after 05:14 UTC

- "How this was checked" now lists the live runs and their times.
- New table: 468 Ponder Pl as the live site drew it on 12-10 (117 homes, 216 stalls, 99 reachable).
- New finding 4a (P0): the live 468 Ponder plan draws 117 of 216 stalls with no route to the street.
- Findings 2, 7, 8, 9 and 10 gained live figures from 468 Ponder and are now tagged seen live; finding 3 and finding 14 say why they stay local; finding 6 notes the retry succeeded.
- Money table: live rows for 468 Ponder and the live total for 1023 21st.
- New section: waits timed on the live site.
- "Not verified" lists three more items.
