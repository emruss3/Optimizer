# Slice B: single-family and townhome home selection, function and UI/UX

Audit only. No source file was changed, nothing was committed, no project or option was saved on the live site.

## What was run

| Where | Parcel | What |
|---|---|---|
| Live site | 2400 W Heiman St (fid 550510, R6, 43 lots) | Full timed walk-through, run "heiman2". Log: `audit/sf/live_heiman2.log`. Screenshots: `audit/sf/live_heiman2_*.png` |
| Live site | 2400 W Heiman St | First attempt, before the throttle. The zoning context call failed four times. Screenshot `audit/sf/live_heiman_02_plan.png` |
| Live site | 4701 Bowfield Dr (fid 682644, R8, 34 lots live) | Timed run "bowfield", stopped at step 5 (see "Bowfield live run"). Log: `audit/sf/live_bowfield.log`. Screenshots: `audit/sf/live_bowfield_*.png` |
| Local app (:5199, mock store) | 2400 W Heiman St | Scripts `audit/sf/s1.cjs` to `s9.cjs`, screenshots `audit/sf/s*.png` |
| Local app | 4701 Bowfield Dr | `s10.cjs`, `s11.cjs` |
| Code | `src/features/site-plan/housing/*`, `SiteWorkspace.tsx`, `ui/HousingDesignPicker.tsx` | Read |

Every finding is tagged **seen live**, **local only** or **code only**. Timings come from a headless browser with software graphics, sharing the machine with four other audits, so 3D and Apply times are upper bounds. A mock miss on the local app is a limit of the test rig and is not reported as a defect.

All paths below are under `/tmp/claude-0/s/875832778877/scratchpad/`.

## Walk-through, as the owner would do it (live, 2400 W Heiman St)

| # | Step | Time | What happened |
|---|---|---|---|
| 1 | Open the app | 6.0 s | |
| 2 | Open the parcel, click Site Planner | 1.8 s | Canvas appears. The working bar reads "The engine is drawing the plan… 0 s" |
| 3 | Wait for the plan | 88.5 s until the working bar goes | 43 lots @ 55 × 110 ft. The plan call took 9.7 s, the candidates call 8.1 s, then nine deep-search calls of 2.8 to 10.3 s each |
| 4 | Look for where homes are chosen | | Nothing on the first screen says "homes". The two home buttons are not visible until "Edit plan" is clicked. The only visible link is "Building & unit plans" at the bottom of the right rail. The homes schedule is inside the left rail, which is collapsed by default |
| 5 | Edit plan, then "Buildable plans" | 2 clicks, 0.9 s | A 490 px panel opens on the right, on the tab "Plans that fit", which reads "0 verified placements for this lot". It is empty |
| 6 | Click "Concept studies" | 1.3 s | "3 of 18 clear modeled geometry". Three small cards. The header for the home reads "Exterior-only study" in place of beds, baths and square feet |
| 7 | Step through all 43 lots in the Target lot list | 13.7 s | 21 lots: nothing fits. 20 lots: the home already on the lot is not in that lot's own list |
| 8 | Lot 1: pick Gladeview Colonial, "Apply concept study to Lot 1" | 6.8 s, no progress indicator | "Gladeview Colonial (concept study) applied to Lot 1. Other lots are unchanged." |
| 9 | "Check compatibility on other lots" | 1.0 s | "No other unlocked compatible lot was found." |
| 10 | Close the panel, read Financial impact | about 1 s, three pricing calls | Cost $25.00M to $25.12M. Net sales $27.50M to $27.63M. Supported land $2,038,072 to $2,055,862 |
| 11 | 3D Massing | 9.8 s | Lot 1 shows Gladeview Colonial, revision 4. The camera stays on the whole site |
| 12 | Financials, "Home Mix & Sales" | 0.2 s | The table lists "Compact Terrace (two-story)", 2 beds, 16 homes, 1,364 sf each. The planner calls the same 16 homes "Belmont Terrace" |
| 13 | Back to Site Planner | | The view is on 3D, the home panel is closed |
| 14 | Edit plan, "Plans workspace" | 0.9 s | A different panel. "42 of 43 lots have a catalogue match · 38 selected placements · 5 provisional pads" |
| 15 | "Build a mixed home batch" | | Three dropdowns per lot. Default mode "Verified plans only" gives "No verified plans are available for this lot" |
| 16 | Workspace "Library" tab | | "8 of 8 authored designs shown": the eight rear-alley West Heiman homes, none of which can be placed on this plan |

To change one lot: 6 clicks and one tab that is always empty. To change all 43 lots by hand: there is no way short of one lot at a time.

## How the function works (code)

- **Who places homes.** After a single-family solve, `placeStarterHomesWithReport` (`housing/starterHomes.ts:146`) fills up to 24 lots at once; larger plans run in the background (`:162`). It needs a recorded height limit. Without one it places nothing (`:68`).
- **Order of choice.** For each lot it tries the engine's own pick, then three tiers: two-story front-garage homes, side-load homes, rear-garage homes. Within a tier the design used least so far goes first (`:98-103`). The first one that fits is placed. A pinned older model, `BELMONT_V7`, labelled "Compact Terrace (two-story)", is the last resort (`:78`, `:99`).
- **Deterministic.** Yes. There is no random step. The same plan gives the same homes.
- **The fit test.** `placeHome` (`housing/placement.ts:206`) is a geometric search: the house footprint, porch, driveway and front walk must sit inside the lot and its recorded setbacks, clear of other buildings and no-build areas, with a driveway that reaches a mapped street. Rear-garage homes are refused unless an alley is drawn (`:241-245`). Height is checked against the limit (`:213`).
- **Lot width, depth, corner lots.** There is no product rule such as "50 ft lot takes a 40 ft house". Width and depth are only tested by trying to place the full footprint. Corner lots get no special handling.
- **When nothing fits.** The lot keeps the engine's pad, labelled "Provisional building pad". The stated reason is always the same sentence: "No full-size placement cleared the available footprint, setbacks and mapped approaches" (`placement.ts:798-802`).
- **Override per lot.** Yes, through the panel: `handleConceptAssignments` (`SiteWorkspace.tsx:2787`) to `commitHomeStep` (`:2713`). One change is one undo step.
- **Does an override survive a regenerate?** By code, yes, within the session: the choice is remembered by the lot's centre and area and re-fitted on the new plan (`housing/carry.ts:299`); a locked choice that cannot be kept is shown as a conflict. I did not trigger a regenerate on the live site, so this is **code only**.
- **Does it survive a reload?** No. **Local only**: after a reload Lot 1 was back to Dogwood Craftsman. The landing page says so: "It does not restore the exact drawing you last had open."
- **Pricing.** Only one number reaches the pricing engine: the average heated square feet per home (`api/planFinancials.ts:195-198`). Cost and sales both scale with it. There is no price per plan.

## The catalogue against the lots

Printed from the code (`SELECTABLE_HOME_DESIGNS`, 18 offered designs):

| Group | Count | Width × depth, ft | Heated sf | Can it go on a front-load subdivision lot? |
|---|---|---|---|---|
| West Heiman A to H, rear garage | 8 | 19.8 × 44 to 46 | 1,885 to 2,144 | No: needs an alley |
| Conar Corner House, Hardeman Revival, rear garage | 2 | 53.7 × 81.6, 33.3 × 85.0 | 3,704, 2,356 | No: needs an alley |
| Lockwood Gables, Harpeth Manor, Warwick Tudor, side-load | 3 | 79.6 to 140.6 wide | 4,571 to 5,392 | Only on estate lots |
| Paddock Courtyard Villa, side-load | 1 | 30.6 × 80.7 | 2,159 | Only on deep lots |
| Station Creek Family Home, front garage | 1 | 35.1 × 54.0 | 2,291 | Yes |
| Belmont Terrace, front garage, 3 stories | 1 | 37.6 × 58.6 | 4,683 | Yes, where depth allows |
| Dogwood Craftsman, front garage | 1 | 45.2 × 49.6 | 2,884 | Only if 45.2 ft of buildable width |
| Gladeview Colonial, front garage | 1 | 50.9 × 53.1 | 3,309 | Only on 61 ft lots and wider |

A 55 ft lot with 5 ft side setbacks has 45 ft of buildable width. Four designs are candidates and two of them are at or over the limit. The 14 stock plans (720 to 1,438 sf, 24 to 50 ft wide) are view-only.

Result on the two plans:

| Plan | Lots | Lots where no design fits | Lots left as a bare pad |
|---|---|---|---|
| 2400 W Heiman St, 55 × 110 ft (**seen live**) | 43 | 21 | 5 |
| 4701 Bowfield Dr, 65 × 125 ft (**local only**, mock store) | 35 | 14 | 35 (no home was suggested, see finding 10) |
| 4701 Bowfield Dr, 65 × 125 ft (**seen live**) | 34 | not surveyed | 1 (Lot 25: "no suggested home fits") |

## Roll-through after one change (live, Lot 1: Dogwood Craftsman to Gladeview Colonial)

| Output | Changed with it? | Values |
|---|---|---|
| 2D footprint | Yes | Plan revision moved to 250eb1f5 |
| 3D model | Yes | Building H1 "Gladeview Colonial", revision 4 |
| Home count and area | Yes | Home Mix: Dogwood 9 to 8 homes, Gladeview 1 × 3,309 sf. Blended home size 2,037 to 2,047 sf. Check: 88,001 sf / 43 = 2,046.5 |
| Financials | Yes | Cost $25.00M to $25.12M. Net sales $27.50M to $27.63M. Profit $2.50M to $2.51M. Supported land +$17,790 |
| Floor plan shown | Yes for this home. No for the 16 "Compact Terrace" homes (finding 1) | |
| Left-rail homes schedule | Not re-read after the change | unverified |

The chain works for a home picked by hand. It breaks on naming and floor plans for the fallback home, and the 3D inspector quotes a different area (finding 17).

## Findings, ranked

### P0: wrong

**1. The same 16 homes are three different houses depending on the tab. Seen live.**
- Planner, left rail: "Belmont Terrace (starter concept) 16". Home panel and Plans workspace: "Belmont Terrace".
- "See current floor plans" on those lots opens Belmont Terrace as a three-story, five-bedroom, 37.6 × 58.6 ft, 4,683 sf home, and the same screen says it does not fit the lot (**local**, `audit/sf/s9_lot3_floorplans.png`).
- Financials, Home Mix: "Compact Terrace (two-story)", 2 beds, 1,364 sf, 16 homes (`audit/sf/live_heiman2_09_homemix.png`).
- 3D: "Selected plan model · revision 7", the two-story model.
- Cause: the fallback `BELMONT_V7` (`housing/portfolioPlacement.ts:562`) keeps the id `tn-middle-gh02-v1`, which the current catalogue gives to the three-story revision 8. `HomeStudio.tsx:466`, `housing/schedule.ts:43-45` and the workspace rows look the name up by id. `housing/pricingTakeoff.ts:56` uses the lot's stored name and revision.
- Fix: give the compact home its own catalogue record and id, or resolve name, beds, area and floor plans everywhere through `findAuthoredHome(id, housingAssetVersion)`. Add a test that the schedule, the pricing takeoff and the panel return the same name, beds and area for every placed home. Effort: S to M.

**2. A home that is on a lot is refused by that lot's own fit list. Seen live.**
- 20 of the 38 placed homes are not offered for their own lot: lots 3, 6, 10 to 15, 20, 22, 24, 27, 28, 31 to 33, 40 to 43. On 21 lots the list is empty, so the home cannot be changed at all.
- 16 of the 20 are the Compact Terrace mix-up in finding 1. The other four (Dogwood on lots 20, 22, 24; Station Creek on lot 33) were placed by the starter and then fail the re-check. Cause for those four not isolated; a neighbour's driveway or walk placed afterwards is the likely reason. **unverified**.
- The panel opens such a lot with a different design pre-selected and an Apply button under it (`audit/sf/s6_target_lot20_1600.png`).
- Fix: the fit list must test the revision that is on the lot, always list the current home first, and give the same answer no matter the order lots were filled. Effort: M.

### P1: the reasons it feels clunky

**3. The panel opens on a tab that can never show a plan. Seen live.**
- "Plans that fit" lists verified plans only. The table of verified plans is empty (`housing/catalogEvidence.ts:21`, `EXACT_PLAN_RECEIPTS = new Map()`), so the tab is empty on every parcel. It is the default (`HomeStudio.tsx:142`). The mixed batch editor defaults to the same mode (`NeighborhoodMixEditor.tsx:25`).
- Fix: open on the list of homes that fit the lot. Hide the verified tab and mode while no verified plan exists. Effort: S.

**4. The lots and the home catalogue are not designed for each other. Seen live.**
- See "The catalogue against the lots". The engine sets the lot width with no reference to the homes that can go on it, and the offered homes are mostly alley or estate product.
- Fix: a product table keyed by lot width (30, 40, 50, 60, 70 ft front-load; 20 to 26 ft alley), house width = lot width less both side setbacks. Add front-load homes for 40 and 50 ft lots (30 and 40 ft wide, 1,600 to 2,600 sf). Let the lot module come from the chosen product. Effort: M for the code, L for the new home designs.

**5. Home selection is hidden and split across two panels with crossed names. Seen live.**
- Not visible until "Edit plan" is clicked (`SiteWorkspace.tsx:6478`).
- Toolbar "Buildable plans" opens the home panel. Toolbar "Plans workspace" opens a second panel. Left rail "Open Buildable plans…" opens the second panel (`:6871`). Inspector "Building & unit plans" opens the first. Each panel links to the other ("Open workspace…", "Open lot designer…"). A third route, "Preview compatible homes", exists only as a banner link in 3D.
- Five tabs in one panel and three in the other. Three of the eight are libraries.
- Fix: one "Homes" button on the planner toolbar, always visible on a plan with house lots, opening one panel. Effort: M.

**6. One design at a time, and the facts a developer needs are missing. Seen live.**
- A row of small cards (badges cut off) and Prev / Next. No table, no side-by-side.
- For all ten portfolio homes the header reads "Exterior-only study" in place of beds, baths and area (`HomeStudio.tsx:684`). The pro forma knows them (4 beds, 2,884 sf). Baths come back as 0 for all ten.
- No price, no price per square foot, no count of lots the design fits, no lot width it is meant for.
- Fix: a list with width × depth, stories, beds, baths, heated sf, garage type, "fits N of M lots", and the price and margin per home. Effort: M.

**7. No way to set a mix or fill the whole plan from the home panel. Seen live.**
- "Check compatibility on other lots", then tick boxes, is the only bulk route (1.0 s). On Heiman it found nothing for Gladeview.
- The mixed batch editor needs lot, design and "Queue design" for each lot: about 130 selections for 43 lots.
- No target mix (40% plan A, 40% B, 20% C), no "apply to this street or phase", no rule against the same home side by side. The starter's own mix cannot be steered.
- The quickest fill, 3D "Preview compatible homes" then "Apply these N homes", placed 29 of 35 on Bowfield in 29 s (**local only**) but is not reachable from the home panel.
- Fix: "Fill all lots" with mix targets and an adjacency rule, apply by street or lasso, live count by plan. Effort: M to L.

**8. Refusals do not say why. Local and code.**
- Every geometric refusal is the same sentence (`placement.ts:798-802`). List badges are cut at 52 characters: "access: No full-size placement cleared the ava…" (`catalogFit.ts:148`, `audit/sf/s4_library.png`).
- Fix: return the tightest failed check with numbers, for example "50.9 ft wide, 45.0 ft available". Effort: M.

**9. The plan is squeezed out while choosing homes. Seen live at 1600 px, local at 1280 px.**
- 1600 × 1000: the plan gets 1078 × 497 px. 1280 × 800: 694 × 319 px starting 529 px down, with the legend, title block and a warning on top of it; the parcel address drops out of the header; the Apply button is 1,150 px down inside the panel's own scroll (`audit/sf/s7_studio_1280.png`).
- Up to five stacked bars sit above the plan (notes, edit toolbar, home change, unassigned lots, plan basis) (`audit/sf/live_heiman2_08_3d.png`).
- Choosing a Target lot does not zoom the plan to it; at 1 in = 457 ft the lot cannot be found (`audit/sf/s6_target_lot20_1600.png`).
- The Plans workspace floats over the title block and the financial rail (`audit/sf/s5_ws_designer.png`).
- Fix: split view with the plan filling its side, one status line in place of the bars, zoom to the lot on selection, Apply fixed at the foot of the panel. Effort: M.

### P2

**10. No homes at all when the height limit is missing. Local only; not reproduced live.**
- Local Bowfield (mock store): 0 of 35 lots got a home. The reason, "No home was suggested: no height limit is recorded for this parcel yet", is shown only inside the collapsed left rail. The schedule reads "35 homes · 0 sf of footprint".
- Live Bowfield placed homes on 33 of 34 lots, so the live parcel has its height limit and the local result comes from an older stored context. The rule itself is in the code (`starterHomes.ts:68`) and will hit any parcel whose limit is missing.
- Fix: fall back to the district's story limit; show the reason and a "Place homes" button on the headline; print a dash when the footprint is unknown. Effort: S to M.

**11. The panel forgets where you were. Local only; live shows the view left on 3D.**
- Financials and back: the panel returns on the empty "Plans that fit" tab. Chosen design and view are reset (`s6.cjs`).
- A reload drops unsaved home choices.
- Fix: keep the panel's tab and design in workspace state; include home choices in draft recovery. Effort: S to M.

**12. Stock plans cannot be applied, and their apply code is unreachable. Code and local.**
- `HomeStudio` declares `onApplyStock` and `onApplyStockMany` (`HomeStudio.tsx:49-51`) and never uses them. `handleHousingDesignMany` (`SiteWorkspace.tsx:2771`) and `applyStockDesignToHouses` (`housing/apply.ts:259`) cannot be reached from the screen. The tab says "Apply and neighborhood assignment are unavailable".
- Fix: wire Apply as an outline study, or delete the path. Effort: S to delete, M to wire.

**13. The workspace library leads with homes that cannot be placed. Seen live.**
- Default collection "Middle Tennessee + The Lanes" lists the eight West Heiman homes; the bedroom and garage filters act on those eight only (`BuildablePlansWorkspace.tsx:153-171`).
- Fix: one list, filtered to what fits this plan first. Effort: S to M.

**14. Townhome plans have nothing to choose. Code only.**
- None of the 18 offered designs is attached. The gate still shows the home buttons for townhome plans (`housing/homeDesignsGate.ts:22-33`), and the starter skips every townhome pad (`starterHomes.ts:93`). I could not reach a townhome layout on the local rig to see it. **unverified**.
- Fix: offer attached designs, or hide the buttons on townhome plans. Effort: S to hide.

**15. Labels and counts that do not explain themselves. Seen live.**
- "42 of 43 lots have a catalogue match · 38 selected placements · 5 provisional pads". "Reference match 11159". Panel title "Plan library · parcel 550510". Six words for the state of one home: Suggested placement, starter concept, Applied, concept study, Geometry study, verification incomplete.
- Fix: four states in plain words: Empty, Suggested, Chosen, Locked. Effort: S.

**16. Waits. Seen live.**
- 88.5 s before the working bar clears on first open. Apply one home: 6.8 s (3.8 s local) with no busy state. Three pricing calls per change. A lot switch runs 18 fit searches, each re-projecting the whole plan (`placement.ts:253`): 0.1 to 0.45 s local on 253 elements.
- Fix: busy state on Apply, cache the projected plan, one pricing call per change. Effort: S to M.

### P3

**17. Two areas for one home on one screen. Seen live.** 3D inspector for Lot 1: "Footprint 2,050 sf · Gross area 3,848 sf, estimated". Home Mix: 3,309 heated sf. Neither says how it relates to the other. Related, **code only, unverified**: two "measured" areas exist for some homes (Gladeview 3,309 and 3,477; Station Creek 2,291 and 2,366; Harpeth Manor 4,571 and 6,423); pricing uses the first of each. For the tie-out slice.

**18. Two undo systems. Seen live.** Toolbar undo and a separate "Undo home change" bar.

**19. Unstyled workspace. Seen live.** Search box with no border, header "SelectLot", "Lot 10" wrapping onto two lines, links that look like plain text.

**20. When the zoning context fails, two states show at once. Seen live, cause possibly audit load.** `fn_compile_planner_context` returned 500 four times (21 to 68 s each). The screen showed "The engine is drawing the plan… 105 s" and a spinner under "Massing blocked — zoning context unavailable" for over four minutes, although the plan call had answered (`audit/sf/live_heiman_02_plan.png`). Fix: stop the working bar when the context fails. Effort: S.

## What a land developer expects and does not get, by value

1. Pick product by lot width: "40s, 50s, 60s", with the homes that go on each.
2. Beds, baths, heated sf, garage and base price for every plan, in one table.
3. Revenue, cost and margin per plan, and the change to the total as the mix changes.
4. A target mix and one button to fill the plan to it, with no repeats side by side.
5. Apply to a street, a phase or a drawn selection.
6. A count by plan on the plan sheet that matches the pro forma line for line.
7. A stated reason, with numbers, when a home does not fit.
8. Corner-lot and elevation (A/B/C) handling.
9. Choices kept across a re-solve and a reload without saving a version first.

## Proposed flow

1. One "Homes" button on the planner toolbar, always visible when the plan has house lots.
2. Left: the plan, lots coloured by home plan. Click or lasso lots to select them. The plan zooms to the selection.
3. Right: a table of homes that fit the selection: width × depth, beds, baths, sf, garage, price, "fits N of M".
4. One click on a row previews it on the selected lots in 2D and 3D. "Apply" is fixed at the foot.
5. "Fill all lots": set a mix by percentage, tick "no repeats side by side", apply.
6. A strip under the table: homes by plan, average sf, sales, cost, margin, each with the change from before.
7. A lot where nothing fits says why in numbers and offers the nearest product or a wider lot module.
8. Library and stock references move behind one "Browse all plans" link.
9. The same name, beds and area for a home on the plan, in 3D, on its floor plan and in the pro forma.
10. Choices persist through re-solve and reload; undo is one stack.

## Bowfield live run (4701 Bowfield Dr, R8)

| # | Step | Time | What happened |
|---|---|---|---|
| 1 | Open the app | 5.9 s | |
| 2 | Open the parcel, click Site Planner | 1.7 s | Working bar "The engine is drawing the plan… 0 s" |
| 3 | Wait for the plan | 108.1 s until the working bar goes | 34 lots @ 65 × 125 ft on a loop, labelled "as an OVERRIDE". All 14 checks pass |
| 4 | Home controls before Edit plan | | Not visible, as on Heiman. Only the inspector link |
| 4b | Open the left rail | | "33 of 34 lots carry a home plan · 1 provisional pad". Gladeview Colonial 9, Dogwood Craftsman 8, Station Creek 8, "Belmont Terrace (starter concept)" 8. "Lot 25: no suggested home fits (Gladeview Colonial: No full-size placement cleared the available footprint, setbacks and mapped approaches…)" (`audit/sf/live_bowfield_02b_left_rail.png`) |
| 5 | Edit plan, "Buildable plans" | over 60 s, then the script stopped | The home panel did not open. No screenshot of that moment. **Seen live once; cause unknown, possibly audit load.** It opened in 0.9 s on Heiman |

What this run adds:

- **Confirms finding 1 on a second parcel**: the left rail again calls the fallback home "Belmont Terrace (starter concept)".
- **Confirms finding 5**: the left rail has yet another label for the same destination, "Review matches in Buildable plans…".
- **Confirms finding 8**: the one lot without a home gets the generic sentence.
- **Confirms finding 15**: "34 catalogue matches (size/bedrooms) · 33 selected placements — 1 match still need Choose/replace in Buildable plans".
- **New, seen live, P1 for the function**: with the homes the app suggested, Financial impact reads cost $26.26M, net sales $20.86M, profit ($5.41M), (20.6%) on cost. The starter picks the widest home that fits (9 × Gladeview at 3,309 sf, 8 × Belmont, 8 × Dogwood) and never looks at what the homes sell for. Whether a smaller mix would turn this plan positive is **unverified**; the point is that the automatic mix is blind to price and the screen gives no hint that the home mix is what drives the loss. Fix: rank the fitting homes by margin from the pricing engine, and show profit by plan in the home panel. Effort: M.
- The left rail lays its text out in a narrow two-column table that breaks every two or three words. **Seen live**, P3.
- House labels on the 2D plan overprint lot numbers near the cul-de-sac. **Seen live**, P3.
