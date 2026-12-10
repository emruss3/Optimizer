# Slice L3: live site, multifamily, end to end

Site: https://optimizer-omega-three.vercel.app (anonymous trial visitor, 1500 x 950 window, headless Chromium).
All files are in `/tmp/claude-0/s/875832778877/scratchpad/audit/live_mf/`.

## What was run, and what is live

| Run | Parcel | Where | Build | What it covers |
|---|---|---|---|---|
| `p602_*` | 1023 21st Ave N (553602, MUG) | **Live**, 04:25 UTC | c07d2c8 | Open, working bar, plan drawn, first screen, network log |
| `a602` | same | **Live**, 04:3x UTC | c07d2c8 | Failed: drawer never offered Site Planner in 15 s (owner reported errors at the same time; possibly audit load) |
| `loc602_*`, `loc3d_*`, `probe*` | same | Local app replaying the stored live plan | working tree at c07d2c8 | Every tab. Same plan revision as live (`fa40af98`), so plan numbers are the live plan's. Financial figures on this replay come from stored engine answers and are marked "local replay" below |
| `Lmv_*` | 5525 Mt View Rd (660125, RM15) | **Live**, 13:10 UTC | cd85cec (with #492, #495, #496) | Whole journey: 140 s, every tab, Excel, 3D, walk |
| `Lch_*` | 2700 Charlotte Ave (558613, MUI) | **Live**, 13:19 UTC | cd85cec | Whole journey: 166 s, every tab, Excel, 3D, walk |

Limits of the rig, not app defects: Mapbox and ArcGIS tiles are blocked here (no base map); no GPU (3D times are slow and noisy); the visitor is not signed in. Live runs after 04:38 went through the one-at-a-time wrapper. Compare options, AI editor, Edit plan and Save were not used (they start extra engine runs or write). The Meharry parcel was not run (run budget).

## 1. Timed journey

Seconds from the click, on the live site.

| Step | 1023 21st Ave N (04:25, before the engine gate, audit load likely) | 5525 Mt View Rd (13:10) | 2700 Charlotte Ave (13:19) |
|---|---|---|---|
| Parcel drawer to Site Planner button (script pause included) | 3 s | 1 s | 1 s |
| First feedback after click | Working bar + % ring within 1.5 s | Seed plan in about 2 s under a "Queued: the plan engine is busy" bar | "The engine is drawing the plan…" bar from 3 s |
| Plan on screen | **164 s** (20.4 s statement timeout, then `engine-long` 144.3 s) | about 2 s (seed plan); engine answer at 55 s changed nothing | 15 s headline, bar gone at 20 s |
| Engine still busy after the bar is gone | Financial impact "Recalculating 65%" at 180 s | `engine-long` 24.4 s, ended at 55 s | **`engine-long` 44.6 s, ended at 67 s, no indicator** |
| Building stack opens | (local replay 1.4 s) | 1.0 s | 1.7 s |
| Section sheet | (1.7 s) | 1.7 s | 1.7 s |
| Grading / Utilities views | (0.4 / 0.3 s) | 0.4 / 0.2 s | 0.3 / 0.1 s |
| Financials tab, each sub-tab | (3 s, under 1.5 s) | 0.2 s, under 1.5 s | 0.2 s, under 1.5 s |
| Excel export | (0.7 s) | 1.2 s | 1.1 s |
| Back to Site Planner from another tab | (not reproduced live) | 0.06 s, no engine call, view and inspector kept | 0.07 s, same |
| 3D ready (no GPU here) | (10 to 16 s) | 14.3 s | 15.0 s |
| Supabase calls (first column: up to the plan; others: whole journey) | 22 | 33 | 34 |

Clicks from a parcel to: a plan 1, floor plates 2 (Building stack, floor), garage level 2, pro forma 1, Excel 2, 3D 1.

## 2. Numbers by tab

### Homes, area, mix

| | 1023 21st Ave N (rev fa40af98) | 5525 Mt View Rd (rev 780c0e1a) | 2700 Charlotte Ave (rev 3b41403c) |
|---|---|---|---|
| Headline / KPI homes | 310 | 32 | 454 |
| Plan basis line | "280 units @ ~960 GSF" | (seed plan, no count) | "409 units @ ~960 GSF" |
| "Highest & best" chip (starred) | 177k GSF, 114 homes | 50k GSF, 32 homes | 231k GSF, 149 homes |
| Floor plates (Concept fit) | **78** | **10** | **96** |
| Financials tab / Excel | **349** | 32 | **515** |
| Mix drawn (studio/1/2/3) | 65/180/62/3 | 0/18/11/3 | 91/277/86/0 |
| Mix financed (Excel) | 70/210/66/3 | 0/17/11/4 | 103/314/98/0 |
| Mix that fits the plates | 33/30/15/0 | 0/2/5/3 | 38/29/29/0 |
| Gross sq ft (all tabs agree) | 306,033 | 45,279 | 446,956 |
| Net sq ft, drawn mix | 231,677 (75.7%) | 28,937 (63.9%) | 334,546 (74.9%) |
| Net sq ft, financed mix | 259,535 (84.8%) | 29,539 (65.2%) | 379,713 (85.0%) |
| Plate: fitted / gross per typical floor | 11,535 / 61,211 (38,330 unassigned) | 4,443 / 15,094 (8,921 unassigned) | 10,031 / 55,874 |
| Stories | 6 (5 over 1) | 3 | 9 (8 over 1) |

### Parking

| | 1023 21st Ave N | 5525 Mt View Rd | 2700 Charlotte Ave |
|---|---|---|---|
| Required (Schedule dock) | 389 | 44 | 567 |
| Headline | 353 modeled (not drawn as supply) | 44 drawn, 0 reachable from the street | 378 modeled (not drawn as supply) |
| KPI "Stalls" | "— / not evaluated" | "0 / 44 modeled", "100% placed", "Parking shortfall 0 of 44" | "— / not evaluated" |
| Schedule dock ratio | 0.00 per home | 0.00 per home | 0.00 per home |
| Results dock | ratio 0.00 | "44 / 44", ratio 1.38 | ratio 0.00 |
| Building stack: reported / drawn | 353 / 307 (P1 151/151, B1 202/156) | 44 surface | 378 / 324 (P1 162/162, B1 216/162) |
| 2D plan label | | | "Garage · 1 lvl · 378 stalls" (stack shows P1 + B1) |
| Code Compliance | "No parking counted for this plan" | "The drive does not reach the street" | "No parking counted for this plan" |
| Excel "Parking stalls" | blank, "Not in the app" | 44 | blank, "Not in the app" |
| Garage sq ft per stall, by the plate area x 2 levels | 347 reported, 399 drawn | | 296 reported, 345 drawn |

### Money

| | 1023 21st Ave N (local replay) | 5525 Mt View Rd (live) | 2700 Charlotte Ave (live) |
|---|---|---|---|
| Financials tab: cost / NOI / yield / IRR | $105.29M / $6.39M / 6.07% / 12.2% | $9.50M / $0.22M / 2.31% / "No modeled IRR" | $152.87M / $9.32M / 6.10% / 12.2% |
| Dock "Financials": cost / NOI / yield / IRR | $131.3M / $6.20M / 4.72% / 1.4% | $9.2M / $219K / 2.37% / -18.4% | $181M / $9.1M / 5.05% / 4.3% |
| Dock "Results": cost / NOI / yield | $76.7M / $4.73M / 6.17% | $11.77M / $490K / 4.16% | $196.65M / $6.93M / 3.52% |
| Land in the tab / in the dock | $0 / $27.25M | $0 / $185K | $0 / $28.99M |
| Cost per home shown | $301,694 (per 349) | $296,979 | $296,840 (per 515) |

### Earthwork, walls, utilities (live for Mt View and Charlotte)

| | 1023 21st Ave N (local replay) | 5525 Mt View Rd | 2700 Charlotte Ave |
|---|---|---|---|
| Grading tab cut / fill / net | 24,863 / 731 / 24,132 CY export | 4,222 / 8,403 / 4,181 CY import | 2,828 / 3,950 / 1,122 CY import |
| Pro forma earthwork lines | 22,758 CY cut, 22,411 CY export (stored answer, may be stale) | 4,222 cut, 4,181 import: ties | 2,828 cut, 1,122 import: ties |
| Disturbed area | **4.65 ac of a 2.88 ac site** | 1.64 of 2.14 ac | 2.87 of 3.07 ac |
| Retaining wall face, tab vs pro forma | 5,678 vs 5,677.6 SF: ties | 277 vs 276.6: ties | 4,481 SF, tallest 10 ft |
| Water / sewer main, tab vs pro forma | 32 / 16 LF: ties | 54 / 27 LF: ties | 32 / 16 LF |
| Below-grade parking level | B1, 61,211 SF | none | **B1, 55,874 SF, cut only 2,828 CY** |
| Curb and gutter in the site takeoff | none | none | none |

## 3. 3D and plan inspection

- **Pool (1023 21st Ave N):** at grade. Pool deck pad 445.2 ft equals the building pad 445.2 ft in an at-grade court. The pool is labelled as building "B" ("Pool deck · est. 1 ft") in the plan and in the Buildings picker. Seen on the local replay of the live plan; the live 3D tour of this parcel is in the 3D slice.
- **Courtyard (2700 Charlotte Ave, live):** standing in the court, it is a bare lawn with one pergola, a visible hump in the lawn on one side, and a blank black one-story garage wall all the way round. No pool on a 454-home plan. `Lch_walk0_b.png`, `Lch_walk0_a.png`.
- **Garage levels vs floors:** the stack shows P1 at grade and B1 below. The 2D plan label says one level. The section sheet draws only "Level 1 · Parking P1 · 14 ft", and that label is overprinted by the grade lines.
- **Garage entry meeting the street:** every podium garage plan says "Street-to-aisle connection incomplete". B1 says "No modeled ramp or landings. Inter-level access is unresolved." Both plans carry "Frontage gap remains · public tie-in not verified".
- **Wasted garage space:** B1 claims more stalls than the same plate holds on P1 (202 vs 151; 216 vs 162). Whole wings and corners of the plate have no stalls drawn. `probe3_stack_B1.png`, `Lch_stack_P1.png`.
- **Entries and walks:** Mt View "0 of 1 modeled door-to-frontage walks". In 3D the lot asphalt runs to the building door with no sidewalk and no curb. `Lmv_walk0_b.png`.
- **Curbs and gutters:** none visible at the Mt View lot edge, and none priced on any of the three plans.
- **Layers showing through:** a red arc lies on the pavement at the Mt View entry in 3D; a blue line shows on the horizon in the walk view and along the frontage on 1023 21st Ave N (`loc3d_3d_frontage.png`). Public streets are wide white slabs in the Review look, and several times too wide in Illustration around Charlotte (`Lch_3d_default.png`, `Lch_3d_mode2.png`). The ground texture shows a repeating dot pattern from the air (`Lmv_3d_default.png`).
- **Pond:** the pro forma prices bioretention on all three (626, 124 and 618 CY of media). No pond or bioretention area was seen in the 2D plans or 3D views captured.
- **Cameras:** "Street view" falls back to the aerial on 1023 21st Ave N and Charlotte, marked only by the word "fallback". "Site drive" on Charlotte is a black frame filled by brick (`Lch_3d_site-drive.png`).

## 4. Console and network

| What | Where | Note |
|---|---|---|
| `fn_generate_mf_site_plan_v2_app` HTTP 500, code 57014 statement timeout after 20.4 s, then `engine-long` 144.3 s | 1023 21st Ave N, 04:25 | Before the engine gate; possibly audit load |
| Parcel drawer did not offer Site Planner within 15 s | 1023 21st Ave N, second try | Possibly audit load |
| `site_plans` 401 (permission denied) and `fn_list_mf_candidates` 401, the second one twice per open | all three | Not signed in. The app asks anyway and logs console errors |
| `fn_plan_financials_app` cancelled once (ERR_ABORTED) and asked again | 1023 21st Ave N, Mt View | Duplicate pricing call |
| `fn_compile_planner_context` 3 times (Mt View) and 5 times (Charlotte, one took 4.6 s) | live | Console: "compile declined: no typology_spec row for industrial" |
| `engine-long` twice on Mt View (1.2 s and 24.4 s); once on Charlotte (44.6 s) after the plan was already on screen | live | No message when it ends |
| WebGL warning "texImage3D: FLIP_Y or PREMULTIPLY_ALPHA isn't allowed" | both live 3D runs, on switching to Illustration | |
| No page errors (uncaught exceptions) | all runs | |

## 5. Ranked findings

P0 = broken or wrong numbers; P1 = clearly wrong in the picture or blocks normal use; P2 = rough; P3 = polish. Effort: S under a day, M 1 to 3 days, L a week or more.

### P0

**F1. The home count is three different numbers on one project.** 310 / 78 / 349 (1023 21st Ave N), 454 / 96 / 515 (Charlotte), 32 / 10 / 32 (Mt View): plan, floor plates, pro forma. The pro forma finances more homes than are drawn and the floor plates demonstrate a quarter of them. `Lch_10_plan.png`, `loc602_25_tab_financials.png`. Expected: one count; if the plates fit fewer, the site is reworked (the owner's rule). Fix: the fitted floor plate is the source for homes and mix; the pro forma reads the plan's count; a gap is a blocking state, not a footnote. L, app and engine.

**F2. Three pro formas with different answers on the same page.** Yield 6.10% / 5.05% / 3.52% on Charlotte; 2.31% / 2.37% / 4.16% on Mt View, where the tab says "No modeled IRR" and the dock says -18.4%. The tab prices land at $0, the dock at the assessed land value, the Results dock on different rents and costs. Expected: one model, shown in three places. Fix: the docks read the Financials tab's result; remove the Results dock's own pro forma. M, app.

**F3. Live Mt View shows and prices a plan whose parking cannot be reached.** The plan on screen is the fallback "seed plan" (one S-form bar, 45,279 GSF, 64% net to gross). All 44 stalls are "not reached from the street". The engine answer 55 s later did not replace it and nothing said so. It is priced ($9.50M, 2.31%), exported to Excel with 44 stalls, and the Utilities view says "CHECKS · ALL PASS". `Lmv_10_plan.png`, `Lmv_3d_mode2.png`. Expected: a plan with no drive to the street is not offered as the plan. Fix: a seed plan is labelled provisional and not priced; if the engine returns nothing better, say so and show why; the drive-to-street check blocks pricing. M, app and engine.

### P1

**F4. Parking has five statements and no verdict.** Required 389, modeled 353, drawn 307, KPI "not evaluated", ratio "0.00", Compliance "No parking counted for this plan" (1023 21st Ave N); 567 / 378 / 324 on Charlotte, 189 stalls short with no flag. Excel says "Not in the app". Fix: one parking record (required, provided by level, drawn, reachable) read by headline, KPI, docks, Compliance and Excel. M, app.

**F5. Garage: the below-grade level claims stalls the plate cannot hold, and nothing connects.** B1 reports 202 and 216 stalls on a plate that holds 151 and 162 on P1. No ramp, no stair or elevator link, street-to-aisle "incomplete", empty wings. `Lch_stack_P1.png`, `probe3_stack_B1.png`. Fix: count only stalls laid out; lay out the ramp first and the full plate after it; reject a level with no ramp. L, engine (parking is another session's area) and app drawing.

**F6. Floor plates fit a fifth of the plate.** 38,330 of 61,211 SF unassigned per floor (1023 21st Ave N); reasons given are "module does not have a clear exterior side" (30 per floor) and "falls outside its floor plate" (14). On Mt View the corridor stops short of one wing and runs out past the end wall. `probe3_stack_R3.png`, `Lmv_stack_R2.png`. Fix: fit homes to the bar the engine drew (depth, corners, courtyard side) instead of testing fixed modules against it; corridor follows the bar centreline to every wing. L, app (`unitLayout`).

**F7. Podium plans are priced as if they had a surface parking lot.** Site takeoff for Charlotte: 1,489.5 tons asphalt, 3,811 tons stone base, 11 light poles, 9 storm inlets; for 1023 21st Ave N: 1,386.9 tons, 3,549 tons, 11 poles, 9 inlets. Water 32 LF and sewer 16 LF are identical on both. The Grading tab calls the garage a "Parking court" with a drainage slope. Fix: a garage level is building, not paving; take paving, lights and inlets from drawn surface areas only. M, engine takeoff.

**F8. A below-grade garage level with no excavation.** Charlotte has a 55,874 SF B1 level and 2,828 CY of cut in total; a 10 ft level is about 20,700 CY. Earthwork cost shown: $107,696. Not verified whether 1023 21st Ave N includes its basement. Fix: add the basement volume to cut, export and cost, and show it as its own line. S to M.

**F9. No curb and gutter anywhere in the cost takeoff, and none at the lot edge in 3D.** All three plans. `Lmv_walk0_b.png`. Fix: curb and gutter as a drawn element along every pavement edge, with length priced. M.

**F10. The engine keeps working with no sign of it.** Charlotte: bar gone at 20 s, `engine-long` runs to 67 s. Mt View: plan and prices shown under a "Queued" bar, engine ends at 55 s, nothing changes, no message. Fix: the bar stays until the last engine call ends and says what it is doing; when it ends, say "plan unchanged" or show what changed. S, app.

**F11. The 3D view gets less than half the window and is covered.** 386 to 460 px tall of 950. With "Plan basis details" open it is 111 px (`loc3d_3d_fullpage.png`). A warning banner sits over the model in every view; the Grade evidence panel stays open across cameras, walk mode and look changes and covers a third; in Illustration the sun bar overlaps the camera row and the Inspector button, and "Present" runs off the edge (`Lmv_3d_mode2.png`). Fix: 3D fills the area below the toolbar; headers collapse; panels dock at the side and close on camera change; one toolbar row. M, app.

**F12. Cameras that show nothing.** Site drive on Charlotte is a black frame; Street view silently falls back to the aerial on two of three parcels. Fix: place the camera across the street from the entry at a distance that frames two stories; hide a camera that has no valid position. S to M.

**F13. Disturbed area larger than the site.** "4.65 ac of 2.88 ac site" on 1023 21st Ave N (local replay of the live plan), against the rule that grading stays on the property. Fix: clip the count to the property line, or flag it. S.

### P2

**F14. Plan basis line contradicts the plan.** "280 units @ ~960 GSF" on a 310-home plan; a starred "Highest & best 177k GSF · 114u" chip beside a 306k plan; "structured parking not yet modeled" on a podium plan. Fix: generate the line from the plan record; drop the chip when the plan exceeds it. S.

**F15. Courtyard of the 454-home podium is a lawn with one pergola and a hump.** No pool. Fix: program the court by home count (pool over a threshold, dog run, grills, paths), and level it fully. M.

**F16. Plan labels pile up and the plan is small.** Five "Not reached from the street" callouts overlap on Mt View; "Apartments · 9 stories · 4◆ units" is cut by the entry marker on Charlotte; the plan uses about a quarter of the canvas at 1 in = 148 ft. Headline on Mt View runs past the row. `Lmv_10_plan.png`, `Lch_10_plan.png`. Fix: fit the plan to the canvas, one merged callout, a two-line headline. S to M.

**F17. Building stack drawings are too small to read.** Unit labels are 4 to 6 px on the large plates and garage labels are unreadable; "Expand plan" is needed every time. Fix: plan pane takes the full width by default with the stack as a strip. S.

**F18. Small deals cannot pencil because of fixed staffing.** Mt View: payroll $153,088 a year on 32 homes ($4,784 a home), NOI $0.22M, "No supported bid". Fix: scale staffing to home count, or show third-party management for small properties. S, cost set.

**F19. Site work may be counted twice.** Mt View budget detail shows "Site work · 8 lines · $779,863" inside vertical construction and "Separate site construction $526,707" beside it. Not verified. Fix: reconcile and show one. S to M.

**F20. Red and blue plan lines still show in 3D.** Red arc at the Mt View entry; blue line at the frontage. The owner asked for no plan colours in 3D. S.

**F21. Per-home allowances that do not fit a podium.** Fencing $579,758 and landscaping $673,282 on Charlotte, priced per dwelling. Fix: price from drawn lengths and areas. S.

**F22. Bioretention is priced but not drawn.** All three plans. Fix: draw it where the plan has room, or say where it goes. M.

**F23. Dock "Financials" card is clipped.** Uses, Sources and Yield columns are cut off in the right rail at 1500 px (`Lmv_back_to_planner.png`). S.

### P3

**F24.** Not-signed-in visitors trigger 401s on every open (`site_plans`, `fn_list_mf_candidates`). Skip the calls when there is no session. S.
**F25.** `fn_compile_planner_context` runs 3 to 5 times per open, including for uses that are not permitted. S.
**F26.** "Section" in the view row opens an export sheet, unlike its neighbours; the level 1 label is overprinted. S.
**F27.** Pool is listed as building "B"; Grade evidence lists the same building twice ("Apartments" and "the building"). S.
**F28.** Utilities view says "1 homes" and "0 hydrants" for a 310-home building. S.
**F29.** Legend sizes (550 / 700 / 1,100 / 1,600 SF) differ from the schedule (524 / 695 / 1,097 / 1,501). S.
**F30.** Overview "Building SF 306,033 / 376,329 …" is cut off. S.

## 6. What worked

- Working bar and "Queued" bar appear within 1 to 3 s of the click.
- Gross sq ft, earthwork, wall face and utility lengths tie between the Grading and Utilities views and the pro forma on both live parcels.
- Tab round trip keeps the plan, the view and the inspector, with no new engine call.
- Excel export in about 1 s; every tab switch under 2 s once the plan is in.
- No uncaught page errors in any run.

## 7. Not verified

- Pressing Escape with no menu open closed the whole workspace on the local app (unsaved plan gone). Seen once, locally; not tried on live.
- A 10 to 18 s freeze on returning to Site Planner showed on the local app under shared CPU; the live site returned in under 0.1 s.
- Whether the 24,863 CY of cut on 1023 21st Ave N includes its B1 level.
- Pro forma earthwork quantities on the 1023 21st Ave N local replay (22,758 / 22,411 CY) differ from the Grading tab (24,863 / 24,132); the stored answer may be stale. Live parcels tie.
- Signed-in behaviour (saved options, candidates list).
- Compare options, AI editor, Edit plan, Save, Renders and Documents tabs were not exercised.

## 8. Evidence

Logs with every step, timing and Supabase call: `p602_log.json`, `Lmv_log.json`, `Lch_log.json`. Text of every tab: `Lmv_*.txt`, `Lch_*.txt`, `loc602_*.txt`. Workbooks: `Lmv_proforma.xlsx`, `Lch_proforma.xlsx`, `loc602_proforma.xlsx`. Scripts: `run.cjs` (one parcel, whole journey, 8.4 minute cap), `lib.cjs`, `xl.py`.

Best screenshots:
1. `Lmv_10_plan.png`: live, Queued bar over a priced seed plan, parking not reached, callouts piled up.
2. `Lch_10_plan.png`: live, 454 homes, 96 fit, 515 financed, stalls "not evaluated".
3. `Lch_stack_P1.png`: live, garage plate with empty areas, "Street-to-aisle connection incomplete".
4. `Lmv_stack_R2.png`: live, corridor stops short of a wing, most homes without rooms.
5. `Lch_walk0_b.png`: live, courtyard of the 454-home podium.
6. `Lmv_walk0_b.png`: live, red arc on the pavement, asphalt to the door, no curb or walk.
Also: `Lch_3d_site-drive.png` (black camera), `loc3d_3d_fullpage.png` (3D at 111 px), `Lmv_back_to_planner.png` (clipped dock card), `probe3_stack_R3.png` and `probe3_stack_B1.png` (1023 21st Ave N plates).
