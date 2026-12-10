# Site audit and scope, 2026-12-10

Owner's request: "Run a full audit on the 2d/3d design, floor plans, and financials. They should all tie out together.
Look at the function of the single-family home selection and UI/UX ... Look at multifamily ... make the 3d model faster,
cleaner. All edges need to match, the grading plane and the 3d model need ot match, the sidewalks and streets all need
to be to grade. The streets need to have curbs/gutters. The steps/stoops need to align with the sidewalks. Rank
everything, and Create a detailed scope to fix everything."

## 1. What this is based on

Ten audit passes, on the live site and on a local copy fed with captured live answers. Every finding in the reports is
marked "seen live", "local only" or "code only", and what could not be verified is listed as unverified.

| Report | Covers | State |
|---|---|---|
| `docs/audit/2026-12-10/tieout.md` | Numbers across 2D, 3D, floor plans, financials, Excel | In |
| `docs/audit/2026-12-10/sf.md` | Single-family home selection, function and screens | In |
| `docs/audit/2026-12-10/mf.md` | Multifamily: fit, counts, garage, screens | In |
| `docs/audit/2026-12-10/grade.md` | Grading plan against the 3D, curbs, walks, stoops, edges | In (one live check pending) |
| `docs/audit/2026-12-10/perf.md` | 3D speed and render cleanliness | In |
| `live_sf.md`, `live_th.md`, `live_mf.md`, `live_3d.md`, `live_fin.md` | Live walkthroughs: single-family, townhome, multifamily, 3D defect catalogue, financials and app health | In; section 6 |

The reports cite screenshots that were kept in the session's scratch folder and are not in the repository.

Sizes: S is under a day, M is 1 to 3 days, L is a week or more. "Where" says app (this repository) or engine (Supabase).

## 2. The verdict in one page

1. **The site falls over under load.** Two heavy plan runs fill the database; sign-in and the map fail with them.
   First step shipped today (the engine gate).
2. **The numbers do not tie.** One apartment plan shows 310 homes drawn, 349 priced and 78 shown to fit; headline
   returns assume free land while the engine's panel beside them carries $27.25M of land; three pro formas disagree.
   Site quantities, earthwork, walls, utilities and the Excel workbook do tie.
3. **The 3D does not draw the grading plan.** Surfaces are sheets laid on a 20 ft lattice and lifted by fixed amounts
   per kind (lawn about 5 in, paving about 12 in). That one design is behind ground drawn above the floor at the wall,
   driveways riding over sidewalks, aprons climbing from the garage, curbs that do not meet the ground, and most of the
   "layers popping through". Curbs are drawn in one look only, and not at all on parking lots or townhome drives.
4. **Single-family home selection gives wrong answers and is hard to use.** The same 16 homes are three different
   houses depending on the tab; 20 of 38 placed homes are refused by their own lot's fit list; the panel opens on a tab
   that can never show a plan; choosing homes is split across two panels.
5. **Multifamily: the site engine and the floor plate count separately.** The fit study rejects 232 of 310 homes on a
   podium plan because the engine's footprint walls are not parallel; the garage is counted at 303 sq ft a stall and
   drawn at 392; two stairs stand 896 ft apart with no travel-distance check.
6. **The 3D freezes the page while it builds** (7 to 9 s live, 20 s on a 147-lot plan), rebuilt everything on every
   return to the tab, and draws 16,600 separate pieces for 38 homes.

## 3. Workstreams, ranked

| Rank | Workstream | Why it ranks here | Size | Status |
|---|---|---|---|---|
| 1 | MAX: the most homes the site can hold (section 6.1) | The owner's goal; a regression alarm is failing | M to L | Open |
| 1 | CAP: the site stays up with many people on it | An outage hides every other fix | M to L | Gate shipped (PR #495); rest open |
| 2 | NUM: one set of numbers | Wrong numbers reach the owner and investors | M to L | Open |
| 3 | GRD: the 3D draws the grading plan; curbs, walks, stoops | The owner's most repeated complaint; visible on every plan | L | Open; slope-away band shipped (PR #492) |
| 4 | SF: single-family home selection | Wrong results plus the "clunky" flow | M to L | SF-1, SF-2, SF-3 shipped (PR #498) |
| 5 | MF: fit, counts, garage, exits | Wrong counts on the largest projects | L | One fix written |
| 6 | SPD: 3D speed | Page freezes; slow orbit on subdivisions | M to L | Two fixes shipped (PR #496) |
| 7 | TH: townhome plans | Walks end in lawn; pro forma ignores the drawn site | M | Open |
| 8 | UI: the planner screen | The plan gets under a quarter of the screen | M | Open |

## 4. Scope by workstream

### 4.1 CAP: the site stays up

Full strategy: `docs/operations/capacity-strategy-2026-12-10.md`.

| ID | Sev | Finding and evidence | Fix | Size | Where | Status |
|---|---|---|---|---|---|---|
| CAP-1 | P0 | Unlimited heavy plan runs share 2 cores with sign-in and the map (incident 12-10) | Engine gate: heavy runs take a slot; a full engine answers "busy" and the app queues | M | Both | Done, PR #495, engine release 84 |
| CAP-2 | P0 | Multifamily and townhome plans are recomputed on every open | Stored plans keyed by parcel, inputs, engine release and notes | M | Engine | Open |
| CAP-3 | P1 | One parcel open prices the plan up to nine times, three for a plan already replaced (tie-out 9) | Price once, when the final plan and its takeoff are ready | S to M | App | Open |
| CAP-4 | P1 | 20 to 31 engine calls per parcel open | Bundle the light lookups; load financial and option calls by tab | M | Both | Open |
| CAP-5 | P1 | Capacity numbers are estimates | Load test at 2, 4, 8, 16 users; a load view | S to M | Both | Open; needs a quiet time |
| CAP-6 | P1 | Heavy work runs inside a 20 s web request, with a retry and a fallback path | One job queue with position, stage and cancel | L | Both | Open |
| CAP-7 | P1 | Research batches run on the production database | A second project for research | M | Owner decision | Open |
| CAP-8 | P0 | Database is the Small size (inferred from settings) | Large now, XL for launch | Minutes | Owner | Open |

### 4.2 NUM: one set of numbers

Goal: every view of a plan reads the same homes, mix, floor area, stalls, site quantities and land basis, and a test
fails when they differ.

| ID | Sev | Finding and evidence | Fix | Size | Where |
|---|---|---|---|---|---|
| NUM-1 | P0 | 1023 21st Ave N: 310 homes drawn, 349 priced, 78 shown to fit. Priced rent is 12% above the drawn mix. The app sends only homes, floor area and stories; the pro forma engine re-sizes the mix to the building area | First make the plan draw the maximum (MAX-2, MAX-3); then send the drawn mix so the pro forma prices what is drawn. The engine side is in place and inert | M | Both |
| NUM-2 | P0 | Headline yield 6.06% and IRR 12.1% assume $0 land; the engine's panel on the same page shows 4.71% and 1.3% with $27.25M of land | One land basis on every surface; if none is supported, label every headline "at $0 land" | M | App |
| NUM-3 | P1 | A third pro forma on the Results tab ($76.7M, 6.17%) from a legacy model with fixed inputs | Remove it or feed it from the detailed model | S | App |
| NUM-4 | P1 | The podium garage floor is priced as site asphalt: 75,649 sq ft sent, 61,211 of it under the building; about $220K over on paving and $62K on bioretention | Union the paved polygons and subtract building footprints | S | App |
| NUM-5 | P1 | No curb is priced on apartment or townhome plans (0 ft with about 70,000 sq ft of paving) | Take curb along drive and parking-court edges (same edges GRD-2 draws) | S to M | App |
| NUM-6 | P1 | Townhome pro formas ignore the drawn site: a $39,097-per-lot allowance, no alley, walk or utility quantities | Build the takeoff for plans without public streets | M | App |
| NUM-7 | P1 | Site work appears twice in the budget detail and the workbook ($8.35M inside the vertical split, $4.54M listed separately). The total is right | Spread the vertical cost over building trades only when sitework is priced from the plan | S to M | App |
| NUM-8 | P1 | A manual plan edit changes nothing downstream: same revision, same stall count, no re-pricing, no "out of date" notice (local only) | An edit makes a new revision, recomputes metrics and takeoff, marks pricing stale | M to L | App |
| NUM-9 | P2 | Parking is described by up to five counts on one page (389 required, 353 modeled, 307 drawn, ratio 0.00, none in the pro forma) | One parking line everywhere: provided, required, ratio, status. Garage stalls count as provided | M | App |
| NUM-10 | P2 | Acreage differs by view (13.18, 13.15, 10.99); disturbed area larger than the site; stormwater capacity fee never priced; no earthwork cost on the Grading tab when a plan has no walls | One source each | S each | App |
| NUM-11 | P1 | The site is graded twice per plan from two data objects (workspace and 3D) | Build the model data once per plan revision and share it, so grading, takeoff, pro forma and 3D are one object | S to M | App |
| NUM-12 | P1 | Nothing fails when views drift | A tie-out test per product type: homes, mix, floor area, stalls, quantities equal across plan summary, floor plans, takeoff, pro forma input and Excel | M | App |

What already ties: floor area, earthwork, walls, utilities, and the Financials tab against the Excel workbook.

### 4.3 GRD: the 3D draws the grading plan

Goal: one finished surface. The Grading tab, the earthwork, the pro forma and the 3D read the same heights; every edge
between two finishes is a shared line; a curb is 6 in; nothing is lifted to hide something else.

| ID | Sev | Finding and evidence | Fix | Size | Where |
|---|---|---|---|---|---|
| GRD-1 | P0 | The 3D lays parts on a 20 ft lattice with fixed lifts. The lattice is more than 1 in off the grading plan on 18 to 69% of every parcel, worst 190 in (5525 Mt View Rd). Lawns sit about 5 in above the plan, paving 12.6 in, while walks, courts and pads sit at 0 | Stage A: every site part takes its height from the exact graded surface on a 10 ft or finer mesh, and lifts become real reveals. Stage B: one ground mesh, cut along every pad, paving, curb, walk and wall line, each region drawn once in its finish | M then L | App |
| GRD-2 | P0 | Curbs and gutters: none in the Review look (0 of 16,812 ft on 8 plans); none on parking lot edges (4,324 ft) or townhome drives (1,460 ft); no depressed curb at driveways; no ramp at crossings | Curb and gutter in both looks on streets, drives, parking edges and islands; dropped at driveways and walk crossings | M | App |
| GRD-3 | P0 | Driveway slabs ride 6 to 11 in over the public sidewalk (272 ft at 4701 Bowfield, 405 ft at 2400 W Heiman); the walk's drawn slope reaches 39.5% against 16.4% in the plan | The sidewalk carries through at walk grade; the driveway takes the walk's height across it and ramps to the gutter | M, or part of GRD-1 | App |
| GRD-4 | P0 | Ground is drawn above the floor at the wall on almost every building (33 of 35 and 37 of 43 houses, all 9 apartment buildings), median 3 to 5.5 in, worst 85.6 in. The grading plan itself is right after PR #492 | Falls out of GRD-1 | In GRD-1 | App |
| GRD-5 | P0 | Garage aprons climb from the garage to the driveway at 32 of 35 homes (median 8.2 in) and 32 of 32 townhomes; front walks climb from the door at 19 of 35 | After GRD-1, set the garage slab 2% above the driveway end | S after GRD-1 | App |
| GRD-6 | P0 | Townhome front walks end in the lawn: of 28, 4 reach the drive, 7 stop 3 ft short of the sidewalk, 17 have nothing hard within 39 ft; 4 pass through another home; 5 of 32 garage aprons face no drive | App: a court walk along each row of doors tied to the frontage walk; stoop walks target the nearest walk and refuse a path through a building. Engine: emit the mews walk; never face a garage where no drive runs | M + M | Both |
| GRD-7 | P1 | Where curbs are drawn they are the wrong size: 12.7 in above the asphalt along 3,404 ft at 2400 W Heiman (standard 6 in); the gutter pan lies within 1/4 in of the court paving (flicker) | Curb takes the street's real height; gutter set into the paving | S | App |
| GRD-8 | P1 | Apartment entries have no graded walk (7 of 7 blocked), and then no walk is drawn at all, so lawn runs to the wall for 599 to 1,488 ft a plan | Draw the perimeter walk at the floor when no entry walk is built; give the entry search a fallback result | M | App, engine for the entrance |
| GRD-9 | P1 | 1023 21st Ave N: the garage inside the building is graded as a sloped surface lot (4% plane), putting paving 48 in above the floor and generating 20 wall pieces, 1,702 ft | A structured garage takes its building's pad and leaves the paved plane. Also corrects the earthwork and its cost | S to M | App, engine flag |
| GRD-10 | P1 | Driveways over 12% in the plan itself (5 of 35 and 7 of 43; worst 22%); street-connection stubs reach 32% | A driveway grade limit, with a longer run or a lower pad | M | App |
| GRD-11 | P1 | 13 of 16 sidewalks are designed at ramp grade (8.3 to 8.9%) | Owner decision: 5% walks, or 8.33% ramps with landings drawn | S to M | App |
| GRD-12 | P1 | The site drive stands 119 in above the street at 5525 Mt View Rd and 49.5 in at 468 Ponder (unverified: the local capture has no mapped road lines there) | Check on live first, then scope | ? | App |
| GRD-13 | P2 | 655 retaining wall pieces between houses at Bowfield, 168 at 2400 W Heiman; neighbours 6 to 17 ft apart stand on different levels | A shared side-yard swale and stepped pads along the street; a wall only when the step exceeds what the side yard takes | M | App |
| GRD-14 | P2 | Duplicate sheets on one plane (wetland over greenspace 28,040 sq ft; pond over greenspace) | Clip one by the other | S | App |

What already holds: pads equal the engine's pads on 8 of 8 plans; graded sidewalks, courts and frontage aprons are
drawn exactly on the plan; stoop and apron ends meet the paving they reach within 1 in (111 of 111); no holes in the
ground; designed street profiles stay at or under 9.4%.

### 4.4 SF: single-family home selection

| ID | Sev | Finding and evidence | Fix | Size | Status |
|---|---|---|---|---|---|
| SF-1 | P0 | The same 16 homes are "Belmont Terrace" in the planner, a 3-story 5-bed 4,683 sq ft home in the floor plan, "Compact Terrace" 2-bed 1,364 sq ft in Financials, and the two-story model in 3D. A fallback home shares an id with a newer design | One resolver for name, floor plan, facts, model and price | S to M | Done, PR #498 |
| SF-2 | P0 | 20 of 38 placed homes are refused by their own lot's fit list; 21 of 43 lots show "0 of 18" | The placer and the fit list use the same fit test and lot envelope; the current home is always listed | M | Done, PR #498 |
| SF-3 | P1 | The home panel opens on "Plans that fit", which lists verified plans only, and the verified table is empty | Open on the tab that has homes; hide the empty one | S | Done, PR #498 |
| SF-4 | P1 | The lots and the catalogue are not designed for each other: of 18 designs, 10 need an alley, 4 are 80 to 141 ft wide, and only 4 are front-load (35 to 51 ft); a 55 ft lot has 45 ft buildable | A product table by lot width (40, 50, 60 ft front-load; 20 to 26 ft alley); the lot module comes from the chosen product; new front-load designs | M code, L designs | Open |
| SF-5 | P1 | The automatic mix ignores price: it takes the widest home that fits; at Bowfield the pro forma read a $5.41M loss with nothing tying it to the mix | The starter picks for margin within the fit; show revenue, cost and margin by plan | M | Open |
| SF-6 | P1 | Home selection is hidden until "Edit plan" and split across two panels with crossed names and eight tabs | One "Homes" button, always visible on a plan with lots, one panel | M | Open |
| SF-7 | P1 | One design at a time; beds, baths and area read "Exterior-only study"; no price, no "fits N lots" | A table: width by depth, stories, beds, baths, sq ft, garage, price, fits N of M | M | Open |
| SF-8 | P1 | No way to set a mix or fill the plan: the mix editor needs about 130 selections for 43 lots | "Fill all lots" with mix targets and a no-repeats-side-by-side rule; apply by street or selection | M to L | Open |
| SF-9 | P1 | Every refusal is the same sentence with no numbers | Return the tightest failed check with numbers ("50.9 ft wide, 45.0 ft available") | M | Open |
| SF-10 | P1 | While choosing, the plan gets 694 by 319 px at 1280 px wide; Apply sits 1,150 px down; picking a lot does not zoom to it | Split view, one status line, zoom to the lot, Apply fixed at the foot | M | Open |
| SF-11 | P2 | No homes at all when the height limit is missing (local only); the panel forgets its tab; a reload drops unsaved choices; stock plans cannot be applied; six words for one state | Fall back to the story limit; keep panel state; four plain states (Empty, Suggested, Chosen, Locked) | S to M each | Open |

What works: changing one lot's home updated the 2D footprint, the 3D model, the Home Mix table and the financials
together in about 1 s on the live site.

### 4.5 MF: multifamily

| ID | Sev | Finding and evidence | Fix | Size | Where |
|---|---|---|---|---|---|
| MF-1 | P0 | The fit study rejects 232 of 310 homes on the podium plan; 63% of each floor reads "unassigned". The engine's footprint is a 43-point ring with sliver edges and walls 6.8 to 9.5 degrees apart on one face; the app tests rectangular homes against it within 1.5 in. On rectangular bars the same test passes 95 of 95 | Engine: square the podium ring. App: fit homes to the real facade within a depth range. One fit number in one place | M + M | Both |
| MF-2 | P0 | Engine and floor plate count homes per floor separately and disagree on every plan (62 against 60, 21 against 20, 32 against 28); the app never reads the engine's per-floor count | One source: the engine returns its per-floor schedule and the app draws it, or the plate's count goes back and the engine reworks to it; a test fails past one home a floor | L | Both |
| MF-3 | P0 | Rework-to-fit silently does nothing when the call runs out of time (468 Ponder: "no time left in this call for a redraw") | The engine returns "pending"; the app runs the rework on the long path and says so in the working bar | M | Both |
| MF-4 | P0 | The garage is counted at 303 sq ft a stall below grade and drawn at 392; about 63 stalls (20,800 sq ft) are lost to layout; no ramp between levels (owner: "You're waisting a ton of garge space") | App: lay out each arm of the plate on its own axis, ring aisle, single-loaded bays in strips, a ramp bay. Engine: count from bays at a stated sq ft per stall. Size homes to the stalls the plan holds | L + M | Both |
| MF-5 | P0 | A failed plan always reads "transport failure" | Name the cause (busy, out of time, engine error, refused) | S | App. Done, in the PR that adds this document |
| MF-6 | P1 | Two stairs 896 ft apart pass the building check; the code allows 250 ft of travel | Add travel distance and dead-end length to the engine's check and the plate's core placement | M | Both |
| MF-7 | P1 | Surface lots use about 400 sq ft of paving a stall; 468 Ponder is parked 20% over its requirement | Stop adding stalls once requirement and market target are met | M | Engine (another session's parking function) |
| MF-8 | P1 | "Compare options" opens an empty panel; Escape closes the whole planner; "Garage levels" opens a section that omits the below-grade level | Empty state with "Create another option"; Escape closes the top panel only; the link opens the garage plan | S each | App |
| MF-9 | P2 | Developer metrics missing or hidden: efficiency, parking ratio, garage sq ft per stall, homes per floor by type, construction type, stair and elevator count, amenity area | One "Building summary" table from fields the engine already returns | M | App |
| MF-10 | P2 | Fixed unit sizes in the legend; "280 homes" in the plan basis of a 310-home plan; wrong ground-floor wording on walk-ups; no garage-to-home route | Read from the plan | S each | App, one engine |

### 4.6 SPD: 3D speed

| ID | Sev | Finding and evidence | Fix | Size | Status |
|---|---|---|---|---|---|
| SPD-1 | P0 | Layers a fraction of an inch apart stripe and speckle from the air: the near plane was fixed at 1 ft | Near plane follows the camera's height | S | Done, PR #496, merged |
| SPD-2 | P1 | Returning to 3D, switching looks and toggling Plan lines rebuilt everything: 10 to 12 s live, 28 s on 147 lots | A built model is kept and reused | M | Done, PR #496, merged |
| SPD-3 | P0 | Building the model freezes the page: 7.7 and 9.3 s live, 20 s on the 147-lot plan | Stage the build so ground and buildings paint first (M), then move grading and geometry to a worker (L) | M then L | Open |
| SPD-4 | P0 | Catalog homes are never merged or instanced: 16,623 draw calls for 38 homes; one model is 1,360 pieces | Merge by material and instance: about 80 draws | M | Open |
| SPD-5 | P1 | The site is graded at least twice per plan (same as NUM-11) | Share one data object | S to M | Open |
| SPD-6 | P1 | The wall scan is two thirds of grading on street plans (7.9 of 11.7 s on 147 lots) | Typed grid, limited to the tie-in reach | M | Open |
| SPD-7 | P1 | Cutting ground under paving allocates per triangle (about 10% of build) | Pre-sorted indices, typed arrays | S | Open |
| SPD-8 | P1 | Every surface is laid separately in plain arrays; the 147-lot lawn has 722,046 triangles where about 37,000 would do | Typed arrays now; GRD-1 stage B removes the rest | M | Open |
| SPD-9 | P1 | The entry-walk search takes most of 10 s of grading at 451 Ponder | Fallback result and a tighter search | S to M | Open |
| SPD-10 | P2 | First page load ships a 3.5 MB main bundle; distant trees are a third of the triangles | Split by route; lighter far trees | M | Open |

### 4.7 TH: townhome plans

| ID | Sev | Finding | Fix | Size | Where |
|---|---|---|---|---|---|
| TH-1 | P0 | Front walks end in the lawn (same as GRD-6) | Court walk and stoop targets; engine mews walk | M + M | Both |
| TH-2 | P1 | The pro forma ignores the drawn site (same as NUM-6) | Takeoff for alleys, walks, services | M | App |
| TH-3 | P1 | No curb on townhome drives; asphalt stands 7.8 in above the lawn for 991 ft | GRD-1 and GRD-2 | In GRD | App |
| TH-4 | P2 | Home buttons show on townhome plans where no design can be chosen (unverified) | Offer attached designs or hide the buttons | S | App |

The live townhome walkthrough is still running; section 6 will add what it finds.

### 4.8 UI: the planner screen

| ID | Sev | Finding | Fix | Size |
|---|---|---|---|---|
| UI-1 | P1 | Nine stacked rows sit above the drawing; at 1280 by 800 the plan gets about 23% of the screen | One header row, one toolbar row, one status line that expands; title block and legend off the plan by default | M |
| UI-2 | P1 | State is lost on a tab switch (3D look, home panel tab); a reload drops unsaved home choices | Keep view state in the workspace; include home choices in draft recovery | S to M |
| UI-3 | P1 | When the zoning context fails, "drawing the plan" and "Massing blocked" show together for minutes | Stop the working bar on failure | S |
| UI-4 | P2 | Too many hedges on one screen ("Conditional pricing", "needs verification", "Concept grade" ...); internal tags ("stub", "dev only", "fin_v4") | One status chip with a list behind it; remove internal tags | M |

## 5. Order of work

Each stage ends with its tests in the suite and a check on the live site.

**Stage 1: stop the wrong answers and the outages (S and M items, no engine design needed)**
1. In flight: SF-1, SF-2, SF-3; MF-5; SPD-1, SPD-2.
2. NUM-1 and NUM-2 (homes and land basis), NUM-3, NUM-4, NUM-7.
3. CAP-3 (price once) and CAP-2 (stored plans).
4. GRD-2 and GRD-7 (curbs and gutters everywhere, right size) with NUM-5 (curb priced from the same edges).
5. SPD-4 (instanced homes).

**Stage 2: one ground surface**
1. GRD-1 stage A, then GRD-3, GRD-5, GRD-9.
2. GRD-6 and TH-1 (townhome walks), GRD-8 (apartment perimeter walk).
3. GRD-1 stage B (one mesh per finish); GRD-4, SPD-8 and most flicker fall out of it.
4. NUM-11 and SPD-5 (one grading per plan), NUM-12 (tie-out tests).

**Stage 3: selection and multifamily fit**
1. SF-6, SF-7, SF-8, SF-9, SF-10 (one Homes panel, table, fill, reasons).
2. MF-1, MF-2, MF-3 (fit and counts), then MF-4 (garage layout) and MF-6 (exits).
3. SF-4 and SF-5 (product by lot width, mix for margin).

**Stage 4: speed, screen and scale**
1. SPD-3 (staged build, then worker), SPD-6, SPD-7.
2. UI-1 to UI-4, MF-8, MF-9.
3. NUM-6, NUM-8, NUM-9; CAP-4, CAP-5, CAP-6.

## 6. Added by the live walkthroughs (all five finished 12-10)

Reports: `docs/audit/2026-12-10/live_sf.md`, `live_th.md`, `live_mf.md`, `live_3d.md`, `live_fin.md`. The grading
measurements can be re-run with `docs/audit/2026-12-10/grade-harness/` (see `grade.md`, last section).

### 6.1 MAX: the most homes the site can hold (ranks first, with CAP)

Owner, 12-10: "The goal is to max out units on the site." (`CLAUDE.md`). Mismatched counts are fixed upward: the plan
draws and fits the maximum, then the pro forma prices what is drawn.

| ID | Sev | Finding and evidence | Fix | Size | Where |
|---|---|---|---|---|---|
| MAX-1 | P0 | CI `solver-floors` has failed on 27 of the last 30 commits: parcel 553450 captures 76.3% of its buildable floor area against a 96% floor (102,911 of 134,850 sq ft, 3 buildings). It tests the live engine and was being ignored | Find the engine change that dropped it; restore the capture; treat the check as a gate | M | Engine |
| MAX-2 | P0 | 1023 21st Ave N draws 310 homes where the building area holds 349: the unit program caps homes on a market parking target (353 stalls) although the overlay requires no parking | Parking limits homes only where the code requires parking; say what limits the count and what it costs | M | Engine |
| MAX-3 | P0 | 2700 Charlotte Ave: 454 homes drawn, 96 fit the floor plates, 515 financed. 1023 21st Ave N: 310 / 78 / 349 | MF-1 and MF-2, so the plates hold what the building area holds; then one count | L | Both |
| MAX-4 | P0 | 0 Delk Ave draws nothing on live: the whole by-right subdivision is rejected for one building overlap of 105 m2 (`SiteWorkspace.tsx`, `validatePlan.ts`) | Drop or shift the one home that conflicts and keep the plan; report the area in sq ft | S to M | App |
| MAX-5 | P1 | 0 Martingale Dr shows 1 lot on 70.73 acres against "307 max"; 97.7% is held out as flood hazard and the fill scenario is the last item in a long inspector | Say what limits the count on the header, with the fill scenario beside it | S | App |
| MAX-6 | P1 | Rework-to-fit skips silently when a call runs out of time (MF-3) | Pending state and the long path | M | Both |

The pro forma engine can already hold a drawn mix (`metrics.unit_mix_drawn`, release `mf_unit_mix_hold_drawn`). The app
does not send it yet, and must not until MAX-2 and MAX-3 are in: sent today it would price 310 homes where 349 fit.

### 6.2 Wrong or missing on live today

| ID | Sev | Finding and evidence | Fix | Size | Where |
|---|---|---|---|---|---|
| LIVE-1 | P0 | 5525 Mt View Rd shows, prices and exports a fallback plan with 44 stalls and no drive to the street; the engine's answer 55 s later changed nothing on screen; Utilities reads "all pass" | Never price or export a fallback plan as the plan; replace it when the engine answers; a plan with no access fails its checks | M | App |
| LIVE-2 | P0 | Live 468 Ponder Pl draws 117 of 216 stalls with no route to the street ("Drive stops here, 14 ft short") | Surface parking engine | M | Engine (another session's function) |
| LIVE-3 | P0 | Detached homes are priced from townhome sales: all 42 comps at 4701 Bowfield are townhomes, and their $214 per sq ft median is applied to 3,049 sq ft homes; every home shows a loss | Comps by product and size band; a price per house plan | M | Engine and app |
| LIVE-4 | P0 | The podium garage has no cost line, while about $499K of surface-lot work the plan does not have is priced (asphalt, inlets, light poles). 2700 Charlotte's below-grade level has 2,828 CY of cut where about 20,700 is due | Price structured parking by level; excavate the basement; no surface-lot lines under a building | M | Engine and app |
| LIVE-5 | P0 | Townhome plans: Utilities takes off 0 homes and 0 ft with "all pass"; Results reads parking ratio 0.00 and built area 0 | Takeoff for townhomes (NUM-6); count garages | M | App |
| LIVE-6 | P0 | A failing code check is hidden: the KPI bar says 1 of 14 checks fail (block 2,020 ft against 1,600 ft) while Code Compliance says none and Grading says all pass | One list of checks read by every tab | S to M | App |
| LIVE-7 | P1 | The tool never returns a land price: "No supported bid" on four of four plans; the rental target is a distressed-acquisition target; existing buildings and demolition are ignored | Owner decision on targets; improvements and demolition in the basis | M | Engine |
| LIVE-8 | P1 | One house, three distances to the street on Martingale: 626 ft, 128 ft and 1,970 ft, with $257,598 of services priced on the longest | One driveway and service length | S to M | App |
| LIVE-9 | P1 | With the engine gate, a plan and its prices show under the "Queued" bar and nothing reports the outcome; the working bar clears at 20 s while the long path runs to 67 s | The bar follows the whole request; the outcome is stated | S | App |
| LIVE-10 | P1 | The Schedule tab is empty on subdivisions and "Full schedule" does nothing; search cannot tell same-address parcels apart | Fill the schedule; show acreage and parcel number in results | S each | App |

### 6.3 Seen in the live 3D

| ID | Sev | Finding and evidence | Fix | Size |
|---|---|---|---|---|
| 3D-1 | P0 | The street frontage is drawn twice: a 6 ft ribbon of asphalt between the site walk and the public sidewalk with three curb lines (1023 21st Ave N); two parallel curbs 2 ft apart (468 Ponder) | One frontage: clip the surroundings' street where the plan draws its own | M |
| 3D-2 | P0 | A blue strip runs beside the sidewalks in both looks with Plan lines off (owner, 12-09: no blue in 3D) | Remove it | S |
| 3D-3 | P0 | Grass tears through public sidewalks and street edges on every mapped street | GRD-1 | In GRD-1 |
| 3D-4 | P0 | Townhome doors: 0 of 9 on the 451 Ponder south row reach a walk; each has a landing and a detached block of steps 5 ft out in the lawn; mews rows have no walk along the mews | GRD-6 | M |
| 3D-5 | P0 | The "sidewalk inside the alley": garage aprons drawn as one raised strip of sidewalk-coloured concrete (451 and 468 Ponder) | Aprons at alley grade in the alley's finish, one per garage | S to M |
| 3D-6 | P1 | The new street at 2601 Osage enters in a trench with the public sidewalk at eye level across its mouth | GRD-12 with the frontage tie | M |
| 3D-7 | P1 | The Grading tab reports 198 steps in walks and 61.3% cross-slope on 1023 21st Ave N; the 3D evidence panel says none | One source for both (NUM-11) | S to M |
| 3D-8 | P1 | 14 of 58 townhome floors at 451 Ponder sit below the existing ground, cuts reach 6 ft, and the sheet reports no retaining walls | Walls where cut exceeds the tie-in; report them | M |
| 3D-9 | P1 | Street view can be dropped inside a home (4 of 16 drops); the Front entry camera frames an empty lot; a parking pad lies across the end of the pond at 451 Ponder | Refuse drops inside buildings; pick a lot with a home; pond keep-out for pads | S each |
| 3D-10 | P1 | The 3D view gets 386 to 460 px of a 950 px window, with banners and the evidence panel over it | UI-1 | M |

Measured since the scope was written: taking each surface's height from the grading plan at its own edges, and removing
the lawn and paving lifts, puts streets within 0.3 in of the plan (from 7 in), driveways within 0.4 in of the sidewalk
they cross (from 6 in), and no house with ground above its floor on most of its perimeter (from 37 of 43) on 2400 W
Heiman, at the same triangle count. Curbs must be redrawn to match before it ships (GRD-1 stage A with GRD-2).

### 6.4 Process

| ID | Finding | Fix |
|---|---|---|
| PROC-1 | Nothing in CI type-checks the app: `tsc -p .` checks no files, and `tsc -p tsconfig.app.json` reports 2,250 errors on main | A type-check job that fails on new errors against a recorded baseline |
| PROC-2 | `solver-floors` fails on most commits and is merged past | See MAX-1 |

## 7. Decisions for the owner

1. **Sidewalk grade rule (GRD-11):** walks at 5% or less, or 8.33% ramps with landings drawn?
2. **Land in the headline returns (NUM-2):** use the engine's land basis when no bid is supported, or keep $0 and label
   every headline?
3. **Pro forma home count (NUM-1):** settled by the owner on 12-10: max out units. The plan is raised to the maximum and the pro forma prices what is drawn.
4. **Single-family product (SF-4):** which lot widths to design for (40, 50, 60 ft front-load; alley product), and
   whether to commission new front-load home designs.
5. **Engine work in other sessions' areas:** surface parking (MF-7) and the townhome engine's mews walk (GRD-6).
6. **Database size and a second project for research** (capacity strategy, section 8).
