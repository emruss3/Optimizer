# Podium plans: one bar when the plate is too narrow for a courtyard (release podium-single-bar-1)

Owner, 2026-12-01: "You keep creating wrap products that aren't realistic. The 2d and 3d designs need to match. There
have to be hallways and units inside the space that fit." (808 Garfield St, MUG-A)

## What was wrong
On a plate about 103 ft wide, the podium drafter cut a 45 ft minimum courtyard out of the middle and left two wings
about 25 ft wide. A double-loaded corridor building needs about 60-70 ft (two unit depths and a hallway), so neither
wing could hold units.

## What changed (engine, Supabase)
- `fn_generate_podium_site_plan`: when the residential ring's widest inscribed circle is narrower than
  `min_wing_depth_share` x the bar depth, the plate becomes one bar of that depth along the street, and the rest is open
  space at grade. Flag: `podium_single_bar_plate_too_narrow_for_courtyard`.
- `training.ai_config` `mf_podium.min_wing_depth_share` = 0.8 (source noted in the row).
- The generator is now VOLATILE. It compiles a planner context when none is passed, and as STABLE its later reads could
  not see that context. On a cold parcel the first call returned "no solver brief" or "no buildable envelope", and a
  direct PostgREST call failed with "cannot execute CREATE TABLE in a read-only transaction". It also reads the brief
  from the compile result. All of its callers were already VOLATILE.

## Measured (old rule vs new, same seed)
| Parcel | Zoning | Before | After |
|---|---|---|---|
| 808 Garfield St (691527) | MUG-A | 194 units, widest wing 25 ft | 306 units, one bar 78 ft |
| 488883 | MUG | 129 units, 41 ft | 127 units, 77 ft |
| 323886 | MUL | 47 units, 71 ft | unchanged |
| 573952 | MUL-A | 25 units, 47 ft | unchanged |
| 595195 | MUG | 218 units, 79 ft | unchanged |

Plans that already had real courtyards are unchanged. Cold first calls now return the same plan as warm calls (checked
on 680845).

## Browser path
- `fn_generate_podium_site_plan` via PostgREST with the anon key: 200, 306 units, one 78 ft bar.
- `fn_generate_mf_site_plan_v2_app` with a compiled context: 200, the podium plan picked, 318 units, 78 ft.

2D and 3D read the same `buildings` footprints (`generateMfPlan.ts` → `massingData.ts` / `buildScene.ts`), so the
single bar is drawn and extruded from one outline.

## Garage entries (release podium-garage-entry-frontage-1, 2026-12-02)

Owner: "fix the choppy ground and garage entry on 488614 ... That needs to be fixed on all garage entries."

**Engine.** The apron was the shortest line from the plate to any street run. On 488614 that is a side street touching
the north-west corner, so the entry sat on a corner, as a sliver, off the frontage the app checks ("Drive stops here ·
407 ft short"). With `mf_podium.garage_entry_rule = primary_frontage` (now on) the apron goes on the parcel's edge along
its primary street, at least `garage_entry_corner_clear_ft` (60) from that edge's ends, at the shortest drive to the
plate, full drive width, square. A plate on the street line gets a curb cut. No usable frontage: the old apron.

| Parcel | Old: touches frontage · clear of ends | New |
|---|---|---|
| 488614 | no (392 ft off) | yes · 257 ft |
| 691527 (808 Garfield) | no (583 ft off) | yes · 150 ft |
| 553602 | no (300 ft off) | yes · 173 ft |
| 487850 | yes · 8 ft (at the corner) | yes · 156 ft |
| 488883 | yes · 8 ft | yes · 187 ft |
| 412554 | yes · 3 ft | yes · 84 ft |
| 680845 | yes · 6 ft | yes · 230 ft |
| 595195 | none (landlocked) | none (landlocked) |

Browser path: `fn_generate_mf_site_plan_v2_app` via PostgREST (anon), 488614: 200, the entry on 5th Ave N. The app's
"drive does not reach the street" warning is gone in 2D and 3D. The wrap generator's entries come off side drives that
already run from the street; podium plans were the broken case.

**App (3D).** Every garage entry now gets its own apron across the verge to the street, and a garage inside a building
no longer competes for the one site apron. Straight edges sent with a vertex part way along are read as one edge, so
the apron is the entry's full width, not half of it.

## Courtyard pool (release podium-courtyard-pool-1, 2026-12-02)

Owner: "We should have a pool inside the courtyard." `mf_podium.courtyard_pool` (on): a pool deck up to 60 x 30 ft (the
wrap generator's), 12 ft clear of the buildings, at the court's widest point and turned to its long axis, in the deck
courtyard (else a courtyard at grade). The court gets the pool cut out; the pool goes out as the `amenity` "Pool deck".
Measured on 8 podium plans: all 8 get a pool (410-1,800 sf; 6 on the deck, 2 at grade), 12-49 ft clear, units unchanged.

# Rezoning scenarios draw and price under the target district (release rezone-scenario-compile-1, 2026-12-02)

Owner: "make the planner draw and price under the rezoned district."

- `fn_rezone_standards(fid, district, use)`: the district's standards for the use, from jurisdiction_zoning_standards
  (apartments: the multifamily row, else the mixed-use row; lots: the single/two-family row). A cap the district does
  not set is sent as JSON null, and `fn_resolve_design_context` now clears that cap.
- `fn_compile_planner_context(..., p_user_intent.rezone_district)`: builds the standards itself (never from the
  caller), compiles a separate context (its own fingerprint), entitlement path `rezone_scenario`, not by right, and
  returns `rezone {district, from_district, standards}`. A district that does not allow the use is refused by name.
- Measured: 488614 (MUG) as zoned 489 units / 6 st (podium); under MUL 252 / 3 st (wrap); under RM20 103 / 2 st.
  2400 W Heiman (R6) under RM40: 374 apartments / 4 st (RM40 caps 526); apartments under R6: refused.
- App: choosing a district that allows apartments recompiles the context under it and redraws; the header chip says
  "drawn and priced under RM40, not by right"; units, floor area and FAR caps are the district's; Financials' plan line
  is labelled; the as-zoned max-buildout panel is replaced by a note. A district that allows only lots is labelled:
  the lot engine (fn_sf_v1_plan) still draws as zoned.

# Single-family driveways square to the street (releases sf-driveway-square-1 and -2, 2026-12-02)

Owner notes (AI tab): "The driveway is under the house. The stoops don't look correct either." (562301), "The driveways
and sidewalks don't align correctly." (425227), "The driveway is messed up, and the sidewalk isn't rendering correctly."
(552015).

- Cause: fn_sf_v1_house_fit swaps the generic pad for a catalogue house (sized to the lot, shifted up to 12 ft to fit)
  and the driveway drawn for the old pad stayed. 425227's frontage drives ran 50 deg off square, one 1.8 ft short of its
  house, one on it; 675128's 86 ft drive ran 120 sf under its house.
- fn_sf_v1_square_drive (on: fn_sf_v1_params driveway_square, driveway_square_max_ft 150): the driveway redrawn square to
  the lot's street edge, from the old drive's street end to the house front, driveway_w_ft wide, inside the lot and off
  the house; a drive that would leave the lot (a bent flag-lot drive) keeps its shape. Runs in fn_sf_v1_plan_core and in
  fn_sf_v1_houses (the candidates' dressing), for catalogue houses and generic pads alike.
- fn_sf_v1_houses no longer gives up on flag lots (the access strip is its own polygon): 425227's best plan now carries
  three catalogue houses (3,184 / 3,184 / 3,040 sf footprints) instead of generic pads.
- Measured: 425227 off-square 50 -> 0 deg, house overlap 78 -> 0.1 sf (the flag drive); 675128 120 -> 0 sf; 552015,
  562301, 670783 drives reach their houses; lot counts unchanged. fn_sf_v1_plan_app via PostgREST (anon): 200.
- App (3D): every house driveway gets its own apron across the verge and walk to the street.
- Not re-run: the 110-parcel cohort guard (lot counts cannot change: only driveways are redrawn, after the lots).

# 3D ground rough-graded; parking lots and drives on one plane each (app only, 2026-12-02)

Owner: "The topography looks very lumpy. We need to look at our cut/fill model. Any developer would smooth out the
sidewalks, parking lots, etc."

- Cause: on plans with street centerlines (gradeDesigned) parking lots and drives followed the raw 1 m USGS survey, so
  every hummock in the DEM showed through the pavement; ground between the buildings did the same on every plan.
- terrain.ts roughGraded: inside the work window the survey is box-blurred at 12 m (ROUGH_GRADE_RADIUS_M) on a 3 m grid
  and blended back to the raw survey within 24 m of the window edge; outside the window the survey is unchanged.
- terrain.ts pavedPlanes: touching paved pieces (within 1 m) are joined and each group gets one least-squares plane,
  capped at 4% (GRADE_MAX), with 3:1 tie-ins to the ground around it.
- Cut/fill is still measured against the raw survey, so the earthwork quantity now includes the smoothing.
- Tests: render3d/roughGrade.test.ts (0.5 m hummocks under 0.1 m inside the window, survey unchanged outside, touching
  pieces on one plane of at most 4%). render3d suite 173/173.
- Not done: a close-up before/after render of a parking lot (the harness hung at the zoom step); the street view of
  535 Main shows a flat lot and walk.
- Earthwork pricing is still one TDOT highway-excavation $/CY (site.excavation_cy) for cut and fill alike; there is no
  soil data in the database.

# For-sale Financials: Sale comps card; negatives in parentheses (2026-12-02)

Owner: "On the financial model, don't we have sale comps for single family homes we can pull in?" and "negative numbers
should be () so it's easier to follow."

- Engine (release new-home-comps-list-1): public.fn_new_home_comps(ogc_fid) returns the recorded new-home sales behind
  the for-sale price, one row each (address, date, price, heated SF, $/SF, year built, type, distance), with the same
  radius (1 mi), lookback (48 months) and $50-2,000/SF filter as fn_plan_proforma's pricing. 425227: 15 sales, median
  $493/SF, identical to cost.fn_new_home_pricing. PostgREST as anon: 200. Drift empty.
- App: a Sale comps card on the for-sale Financials with the Map/Satellite comps map and the table; untick a sale to
  leave it out; "Use $X a home" sets the sale price from the median $/SF times the design's home size.
- Data gap, not fixed: cost.public_building holds 12,458 buildings built up to 2023, so new-home comps stop at sales in
  2024 though deeds run to 2026-11. Re-pulling the full assessor building file would let the lookback shorten.
- Money and percent figures show negatives as ($0.74M); values that round to zero carry no sign.

# Development Budget line by line (2026-12-02)

Owner: "The Development budget doesn't have enough detail. You should be able to dig further into soft costs, hard
costs, etc." (with the Callington Carlyle workbook's capital budget as the example).

- Engine (release mf-budget-template-1): public.fn_mf_budget_template() returns DELUX WeHo's (Three Points, 134 units,
  wood over podium) final GC schedule of values as 25 hard-cost lines in three groups (site work, building trades, GC fee
  and markups; change orders excluded since the model carries contingency) and its owner-budget soft costs as 7 lines
  (A&E and equipment as recorded; its $2.1M construction soft cost line split by CHOSEN shares, marked). PostgREST anon 200.
- App: a Budget detail card on the Development Budget tab; click a group to open it; each line shows amount, $/GSF,
  $/unit, share and source. Editing a line moves the case's hard cost per GSF or soft-cost share, so the cash flow,
  returns and export follow; unedited lines share the rest in template proportion; reset returns a line to proportion.
- Excel: 05 Budget & Basis lists the hard and soft line items as shares of calc_hard and calc_soft (live formulas).

# Curbs on every road; driveways from a lot's own street (2026-12-02)

Owner: "The curbs should be on every road." and, on 1500 22nd Ave N: "You have like an extra driveway or something
happening."

- App (render3d/siteScene.ts): the streets laid between parcels where no street line is mapped (streetGaps) now carry
  the same curb as a mapped street (planCurb) wherever the strip meets ground; open where it meets another street, a
  mapped road or the plan's pavement. Rendered look only, as for mapped streets. Test: streetGaps.test.ts.
- Engine (release sf-driveway-own-frontage-1): 668211 is a through lot (22nd Ave N west, a street east and south). Its
  back lot fronts 22nd Ave N for 200 ft but was a flag lot with a 109 ft drive in from the east street into the corner of
  its house. fn_sf_v1_frontage_drive redraws a drive that enters away from its lot's own frontage straight from that
  frontage (shortest that is at least 20 ft); plan_core matches drives to houses by geometry (lots and drives are not
  index-aligned after re-lotting) and turns the parcel's street edges into its rotated frame. Measured: 668211 drive
  1,476 -> 290 sf, house overlap 21 -> 0 sf (plan and candidates); 425227, 552015, 562301, 670783, 675128 unchanged.
  PostgREST anon 200 for fn_sf_v1_plan_app and fn_sf_v1_candidates_app. On in fn_sf_v1_params (driveway_own_frontage).

# Two-story homes with garages by default; the AI editor can change houses and driveways live (2026-12-02)

Owner: "we are defaulting to single-story houses w/ no garage. Almost every house built today is 2 story with a
garage." and "The ai feedback doesn't actually change the design live ... It's just posting a note to a table for a
future engine session to grab."

- Engine (release sf-house-two-story-garage-1): training.house_catalog (CubiCasa5k) is 3,851 one-story/no-garage plans
  of ~4,980 and fn_sf_v1_house_fit ranked three bedrooms first (a two-story drawing shows one floor), so ranches won.
  With house_prefer_two_story_garage (now on in fn_sf_v1_params) the order is two-story with garage, garage, two-story,
  bedrooms, footprint; 16 candidates are tried. Measured on 668211, 425227, 670783, 562301, 552015, 675128: houses 15 ->
  15, two-story 2 -> 15, garage 4 -> 15, lots unchanged. PostgREST anon 200 (plan and candidates).
- Why notes did not change the design: the AI editor could only use the settings in training.ai_param_space, which for
  single-family were street-pattern and lot settings; every note about houses, driveways, rendering or zoning came back
  "engine can't change" and was stored as open. Added seven single-family settings (two-story with garage, footprint
  share, min and max footprint, minimum bedrooms, own-frontage and square driveways); a footprint change on 668211 moves
  the houses from 1,190 to 1,711 sf average, live. api/plan-feedback.js now tells the model these are house and driveway
  levers, and to say plainly when a note is an app drawing bug (logged to fix) rather than implying a later engine run.
- Still not live from a note: zoning changes (the rezoning picker is an app control the editor cannot set yet, and the
  subdivision engine does not read a rezoned district), and 3D drawing bugs (code fixes).

# Houses inside the street setback on corner and through lots: measured, not fixed (2026-12-02)

Owner note on 668211: "The houses are sitting inside the setback." Confirmed: front setback 20 ft; the corner house is
6.9 ft and the back-lot house 17.7 ft from a street. fn_sf_v1_house_fit keeps only the side/rear clearance from every
lot line except the pad's front, and the engine's pads (buildable envelopes) themselves ignore a second street.
- Tried (release sf-house-street-setback-param-off, parameter house_street_setback, OFF): require the front setback
  from every street edge when placing a house. On 668211, 425227, 670783, 562301, 552015, 675128 it loses catalogue
  houses (15 -> 10) and the lots fall back to generic pads that are still inside the setback, so it stays off.
- The fix belongs in the pad envelope: a corner or through lot's second street side needs its street-side yard from the
  zoning record (Metro's corner-lot street setback), not the 5 ft side yard. Not built yet.

# Street setback on every street, as Metro Codes applies it (2026-12-02, release sf-street-setback-every-street-1)

Metro Codes (permit guidance and 17.12.030 C, read through search results; the code host is blocked here): a corner lot's
side street takes the full Table 17.12.030A street setback, measured from the right-of-way line (single/two-family:
20 ft local, 40 ft other streets). 50% reductions apply only to a corner lot whose rear faces a neighbour's rear (along
the shared street) and to corner lots platted before the ordinance; the engine creates new lots, so the second does not
apply, and the first is not modelled (conservative).
- Engine: before houses are fitted, every pad is clipped to stay the street setback from every street (the parcel's
  street edges and the plan's new right-of-way); the house-fit size search honours it too (pad_street_setback,
  house_street_setback, on). Measured on 668211, 425227, 670783, 562301, 552015, 675128: pads inside a street setback
  6 -> 0 (closest 6.9 -> 19.5 ft of 20), lots unchanged, catalogue houses 15 -> 12 (three corner lots keep a compliant
  711-1,027 sf pad, too small for a catalogue plan). PostgREST anon 200 for plan and candidates.
- Not modelled yet: 40 ft on collector and arterial streets (the district front setback is used for every street), the
  rear-to-rear 50% reduction, and the established-pattern average of neighbouring setbacks.
- App: a pad without a catalogue house is drawn two stories (SCHEMATIC_HOUSE_STORIES), not one.

# Street setbacks from the code rules; more house designs per neighbourhood (2026-12-02)

Owner: "Not every single pad has to stay back 20'" ... "This should be a function of the code" (rulings: front street
full, corner side street half, alleys none) and "We should have a number of house designs in our data base. Right now,
you're defaulting to pretty much the same one on any large design neighborhood."

- Code rules (public.jurisdiction_rule, read by fn_rules_for_parcel): street_setback_by_class_ft {local 20, minor_local
  20, other 40} (Metro Code 17.12.030 Table A, read through search summaries), corner_side_street_setback_factor 0.5 and
  alley_street_setback 0 (owner rulings, with the code's own 50% cases noted).
- Engine (release sf-street-setback-from-code-rules-1): fn_sf_v1_street_zone builds each lot's zone from those rules:
  the street its driveway comes from takes the full setback for its class, every other street the side factor, alleys
  (class alley or an unnamed segment) none; pads are clipped to it and house fit keeps out of it (overlap, not touch).
  Measured on 668211, 425227, 670783, 562301, 552015, 675128: houses 15/15 (all two-story with garage), lots unchanged;
  668211's corner pads now sit 24-25 ft from the named streets, 552015's corner pad 11.8 ft from its side street.
- Engine (release sf-house-variety-1): the house fit remembers the plans it has placed in a plan and, among fitting
  plans within 40% of the target footprint, prefers the least used. 673509: 3 -> 5 distinct plans (most-used 18 -> 12 of
  21), 679195: 3 -> 4. Supply-limited: only 9 catalogue plans are two-story with a garage and pass the fit filters
  (training.house_catalog is CubiCasa5k scans). The app's 22 authored designs (housing/originalDesigns: 6 two-story and
  10 three-level with garages) are not in the engine's catalogue yet.

# Subdivision homes drawn from the 22 authored designs, in context of the lot (2026-12-02, release sf-house-authored-designs-1)

Owner: "Draw from the 22 designs, but they need to be in context of the lot size."
- Engine: the app's 22 authored designs (housing/originalDesigns) are rows in training.house_catalog (design_id, access;
  footprints from the designs' ground-floor volumes, front at y = 0). fn_sf_v1_house_fit (house_prefer_authored, on)
  picks, among plans that fit the lot's buildable box: no design over 40% of the houses placed so far, two-story with a
  garage first, then an authored design within 40% of the lot's target footprint, then any authored design, then the
  rest. Rear-loaded (alley) designs are not placed on street-loaded lots; authored designs are not turned. The house
  record carries design_id. Measured on 8 parcels: houses 65 -> 65, two-story with garage 65/65, authored on 30;
  673509's most-used design 18 -> 9 of 21 (on its 40 ft buildable widths only the Lantern among authored two-story
  designs fits, so the cap brings in catalogue plans). Lots unchanged.
- App: the starter screening (housing/starterHomes) that turns engine pads into authored homes tried four designs, a
  rear-loaded one first and then two cottages and a ranch, so most lots became one-story cottages. It now tries the
  engine's own design for the lot first (engineDesignId), then tiers: two-story with garage, ranches, cottages,
  rear-loaded; least used first within a tier.

# Apartment notes that ask for more homes now search and execute (2026-12-03)

Owner: "We're not maxing out the units for some reason, and the ai isn't trying to re-design to use the full site.
it's offering suggestions without executing." Notes on 553450 ("max out the 110 units", "You're still only at 87")
and 488068 ("We should get the full 122 units here") each applied one change and stopped.
- api/plan-feedback.js: the model flags notes that ask for more homes (maximize_units) and says what it changed, not
  "I would". The app (api/mfMaximize, SiteWorkspace) then realizes the AI's change and every parti with one to three
  buildings (13 engine calls, about a second each) and keeps the plan with the most homes; the change note says how
  many designs were tried and the count kept.
- Measured on 553450 (RM40, 110 by right): the best of 36 parti x building x depth combinations is 87 homes (the
  failing check is pavement share: surface parking for more homes does not fit with the 75% impervious cap); the
  podium drafter draws 59 (one bar; the plate is too narrow for a courtyard and the long rear of the site is unused);
  the wrap drafter says the block is too small. Reaching 110 needs engine work (podium bars along the site's length,
  or parking that counts less toward the impervious cap, e.g. pavers, once the code's treatment is confirmed).

## 12-03 — 2700 Charlotte Ave (558613): "one building, not 4", flat sidewalks, the road

- Headline: wings whose footprints touch (within 1.5 m) are one building (`physicalBuildingCount`, ui/BuiltHeadline). The wrap now reads "in one 7-story building" / "One building with wrap garage parking".
- The live default for this parcel today is a 436-unit podium; the app threw it out at the geometry gate for "drive overlaps drive (2 m²)" — the garage entry and the drive drawn to its portal. Two drives that join are one paved surface now (engine/validatePlan).
- Sidewalks: the 12 ft walk around an apartment building was draped over the rough ground on the live view's 6 m lattice. It is now laid level with the building's pad, and the ground out to the walk plus a 6 m strip is graded to the pad before the 3:1 tie-in starts (terrain `apronM`, `TERRACE_STRIP_M`).
- Road: the illustrative apron from a drive's mouth to the street was graded onto the site's paved plane and drawn as a 1 ft pavement prism over the street asphalt — a raised slab. It is no longer on the plane, and its top ramps down to the street (`rampApron`).

## 12-04 — 1025 28th Ave N (667753): "The ai should change the design on the page"

- The AI editor's change (street pattern: grid) never reached the engine. On a parcel this large the plan outlasts the app's 20 s limit and goes through the `engine-long` edge function, which sent the options as `${JSON.stringify(opt)}::jsonb`; postgres.js serializes a jsonb-typed parameter with JSON.stringify again, so the engine received a JSON string and dropped every option. Grid asked → two loops (114) drawn; the competition's grid, neighborhood and loop rows all drew the same two loops, and the note's own row never ran.
- engine-long v7 casts `::text::jsonb` (plan, competition, optimizer). Measured through the function after the deploy: grid → 125 lots on a street grid; the competition → best "yours", grid, 125 lots, pinned, five rows (grid 125, neighborhood 103, loop 114, yours 125, guided 113). Source is now in the repo at supabase/functions/engine-long/index.ts.
- Engine release `sf-candidates-best-requested-yours-1`: when the note's pattern ties the competition's own row, best_requested names "yours" (it named "grid", so the app said the note's grid "placed no homes"). Labelling only.

## 12-04 — the engine's work is shown; authored homes load on R districts

- Owner: "If the engine is working to change the layout, you should have a loading bar showing that it's still working." A strip above the drawing (ui/EngineWorkingBar) names the step — drawing the plan, comparing street layouts (with the note's pattern), putting the winning layout on the sheet, searching for more lots (try X of N) — with a moving bar and seconds. On 1025 28th Ave N the grid takes ~2 minutes to replace the first plan; nothing said so. The AI editor keeps "Redrawing…" until the comparison settles, and the feedback line no longer says the note's pattern "is on the sheet" before it is drawn.
- Owner: "OUr home designs should be loading, not random boxed houses." Homes were suggested only with a height limit in feet; R districts record theirs in stories (R6: 3 stories, 17.12.020A), so no home was ever suggested there. The app reads the adopted height_max_stories rule (fn_rules_for_parcel) and the screening admits designs by floor count. Locally on 1025 28th Ave N, 47 of 125 lots get an authored design; the rest fail to clear their lots (Lantern 30, Stonegate 28, Crossfield 12, Motor Court 9) — next.
- Owner: "Why do the streets all look like sidewalks?" The 22 ft walk-and-strip band was centred on the street's pavement edge (sf_v1 streets are the pavement), so 11 ft of concrete lay on each side of a 24 ft street. The street edge is now curb, a 6 ft planting strip (lawn), then a 5 ft walk, offset away from the pavement on every ring including block edges (massingData offsetRingAway).
- Owner: "The renderings seem to take the longest. We should have a progress bar that shows how far along they are in the 'included' box." The deck's model views and maps report each picture taken (renderHeroShots / captureOmMaps onProgress); the Renderings row's status box shows "Taking views · N of M" with a filling bar (a moving bar while the still renders), and reads Included only when they are done.
- Owner (1515 5th Ave N): "You're designing separate buildings inside of one building. All corridors need to connect, and the unit layouts need to work so every unit has a window in the living room and bedroom(s)." The floor plate (components/site-planner/unitLayout computeFloorplate) laid each bar out on its own: an arm's corridor stopped at the spine's wall and units filled the spine's bank where the arm joins (their window wall inside the building). Now a bar that runs into another carries its corridor on to that bar's corridor; the bank stretch an abutting bar covers has no units; and each type is at least as wide as the frontage its living room and bedrooms need on the window wall (studio 14 / 1 bed 24 / 2 bed 34 / 3 bed 44 ft) — IBC 1204.2 (habitable rooms: exterior glazing ≥ 8% of floor area). Escape windows (IBC 1031.2) are generally not required in a sprinklered R-2 with two exits per story, which the end cores provide. Typical-plan check: units 30-40 ft deep, corridors 5-6 ft.
- Owner: "The 3D viewer is incredibly slow and choppy. How can we make it faster?" / "There has to be a better strategy that can give us better quality output, faster." Measured on the 125-lot grid (1025 28th Ave N): 5.2 M triangles a frame, 4.0 M of them trees (each grown tree ~11 k triangles), and 4.5 M drawn again into the shadow map. The live viewer now models the 64 trees nearest the site in full and draws the rest as pictures of the same trees on crossed cards (the impostors the surroundings already use); shrubs cap at the nearest 144. Stills, the deck and exports keep every tree modelled. Result: 2.3 M triangles, 1.6 M in the shadow pass, with the same look from the aerial. The render diagnostics (?debug=render, __ppRender.info().scene) now report triangles, shadow triangles and the heaviest meshes.
- Owner: "The massing preview should have a loading % circle and be working." The Overview's still showed the words "Massing preview" when its render was refused or failed. It now shows the % ring while it draws (and while it waits to start), retries once on its own, and if it still fails says so with "Try again".
- Owner: "Why are we getting parcel load failures?" get_parcel_by_id cast the zoning table's standards (text) to numbers; districts RA-RF store '' there, so every click on one of their parcels failed ("invalid input syntax for type double precision"). Database fix (migrations get_parcel_by_id_blank_zoning_values, zoning_blank_values_safe_casts): a blank standard is unknown (null) in get_parcel_by_id, get_parcel_at_point, get_parcels_full_in_bbox, get_parcels_in_bbox_zones and the constraint helpers. Checked through PostgREST with the browser's key: RA parcels 200.
- Owner: "continue making the trees better / lower stress on the system." Each grown tree drew its leaves as two crossed cards (~12 k triangles) and fine limbs hidden inside the crown. Leaves are now one card each, 35% more of them and slightly larger (the same canopy from above), limbs capped one level coarser, and the crown's own shade is baked into the leaves (darker toward the trunk and underside, brighter on the outer, upper leaves). 125-lot plan, live view: 2.31 M -> 1.98 M triangles, 1.59 M -> 1.27 M in the shadow pass (5.2 M / 4.5 M at the start of the day).
- Owner: "The driveways shouldn't have overlaying pieces. Everything should connect fluidly. The sidewalk is the same way. You have the flat piece stopping short. The curbs should be part of the road and more fluid." In the live and still views the touching pieces of a kind are now one surface: a house's driveway, its tie to the street and any second piece one slab, the front walk one walk (siteScene joinedPavement; the approved civil reference and exports keep each piece). The front walk is carried straight out to the street's pavement the way the driveway is (massingData, residentialStreetTie with a walk-width mouth). Street-strip curbs follow the road edge with its small notches taken out (smoothRing, 0.6 m).

## 2026-12-04 — 3004 Brightwood Ave: one driveway to the frontage, a house at the front, a design that suits the lot

Owner: "You have two straight driveways trying to meet, with the driveway being cutoff, instead of one driveway that's
contiguous with proper road frontage. You also placed the house at the back of the lot, and didn't pick a design that
makes the most sense." (ogc 594571, R8, 0.28 ac, one lot on a 53-ft frontage, a wedge that meets the street at ~14°.)

- Engine (live, release `sf-one-lot-pad-front-1`): the one-lot pad goes at the front setback nearest the frontage, not
  at the inscribed-circle centre. 594571: driveway 150 ft → 21 ft. 293087: 1,774 → 253 sf. Default on in `fn_sf_v1_params`.
- App, `housing/placement.ts`: on a lot with no mapped street whose engine driveway meets the parcel edge, a garage home
  now treats the parcel edges that driveway meets as the street. It gets one straight driveway from its garage to the
  frontage, and the engine's stub for that lot is removed. Before, the only "street" was the ~12-ft stub, so every
  two-car garage failed and the narrow one-car Lantern won, with a new driveway meeting the stub at an angle. Positions
  are tried nearest the street first; the reversed hand is tried when the drawn hand finds no fit (a recorded hand is
  never flipped). When this finds no fit (deep flag or access-strip lots), the previous route onto the engine's
  driveway still applies.
- App, `housing/starterHomes.ts`: the two-story tier is Stonegate, Crossfield, Marrow Glen, Elm Bend, Motor Court.
  Lantern (21 ft wide, three stories) moved beside Oakview as a narrow-lot home, used only when no wider two-story home
  fits. 594571 now gets Elm Bend: two stories, 3 bed, 2.5 bath, 1,779 sf, front garage, front wall ~29 ft from the
  street (20-ft setback). Stonegate (46 ft) and Crossfield (50 ft) only fit 25-40 ft back on this lot, so they are not
  pushed back to fit: the search stops 24 ft from the pad.
- Speed: exact rectangle shortcuts in `footprintInside`/`conflicts` (corners inside and no vertex inside, or apart
  with no crossings) skip most polygon clipping. Starter screening: Brittany Park 36 s → 21 s, Nashboro 4 s → 6 s (test
  runner, more positions tried). Picks there are now mostly two-story front-garage homes instead of Lantern on 6 of 10.
- Test: `housing/frontageDriveway.test.ts` on the captured 594571 plan (`api/__fixtures__/brightwood-594571.json`).

## 2026-12-07 — Homes on street lots: one driveway to the street, across the engine's 0.5-ft seam

The suggested homes left most lots of large street plans empty. 667753 (R6, 30.7 ac, live plan: 114 lots on two
loops, 55 x 110 ft) had 40 homes and 74 empty lots.

- Cause 1: the engine draws every lot 0.5 ft back from the street right-of-way (all 114 lots, measured in its WKT). A
  driveway from the garage to the street crossed that sliver, which lies outside both the lot and the right-of-way,
  and was refused. Only homes that could drive onto the engine's own driveway (which bridges it) fitted, and that
  driveway is drawn for the engine's narrow 21 x 40 ft pad.
- Cause 2: a wider house sat across the engine's driveway or met it at an angle.
- Fix, `housing/placement.ts`:
  - A lot edge within 1 ft of the right-of-way or a street gets a 1-ft seam that driveways and walks may cross.
  - The direct pass from 12-04 (frontage lots) now applies to garage homes on mapped streets too. The house gets its
    own straight driveway to the street, replacing the engine's driveway for that lot. Positions are tried nearest the
    street first, and the reversed hand is tried when the drawn hand finds no fit. The previous route stays as the
    fallback.
- 667753: 40 → 83 homes. Mostly two-story front-garage homes: Elm Bend 20, Crossfield 12, Stonegate 10, Marrow Glen 2;
  Lantern 32 on the narrower lots.
- The remaining 31 lots are mostly pie-shaped lots on the inside of the loops. The fit treats both angled back edges as
  rear lines with the full 20-ft rear setback, which leaves a shallow, tapering envelope. Whether such a lot has two
  rear lines or one short one is a code-definition question for the owner; it is not loosened here.
- Delk: three lane lots now get Elm Bend (two-story, garage) instead of Court Cottage.
- Screening time: Brittany Park 21 → 25 s, Nashboro 6 → 8 s (test runner), same picks.
- Test: `housing/streetDriveway.test.ts` (fails without the seam).

## 2026-12-07 — Engine house choice fills the lot's width (release `sf-house-fill-width-1`, live)

The engine picked the 21-ft, three-story Lantern for 55-ft lots: in `training.house_catalog` the only authored front-garage
plan narrower than Stonegate (46 ft) was Lantern. So Lantern took every lot until the 40% variety cap pushed the rest onto
the largest plans. The app tries the engine's pick first, so this decided most homes on the sheet.

- `fn_sf_v1_house_fit`: a new sort key behind `house_fill_width_share` (default 0.6 in `fn_sf_v1_params`). A plan narrower
  than 60% of the lot's buildable width ranks after the plans that fill it. 0.6 is a planning judgment, not a code value.
- `training.house_catalog`: added Elm Bend (37 x 30, 2 floors, 3 bed, front garage) and Marrow Glen (52 x 44, 2 floors,
  3 bed, front garage), the app's two-story tier. Their outlines come from the app's authored volumes; the same method
  reproduces the stored Crossfield and Stonegate rows exactly. Oakview was left out: it is itself a narrow-lot home.
- Measured in rolled-back transactions before going live:
  - 667753 (114 lots): Lantern 45, Crossfield 30, Stonegate 27, catalogue plans 10 → Elm Bend 39, Crossfield 22,
    Marrow Glen 19, Stonegate 19, catalogue plans 10, Lantern 3. Lots (114) and houses (112) unchanged.
  - 594571 (3004 Brightwood, 1 lot): catalogue plan → Elm Bend, matching the app's pick.
  - 675423 (Delk, 3 lots): Lantern 2 → Elm Bend 2.
- Checked through PostgREST with the anon key (675423: status 200). Drift empty after recording the release.
- Not run: the 110-parcel cohort guard. The change runs after lots are drawn and only picks the house, so lot counts
  cannot change (unchanged on all three parcels above).

Still open: pie-shaped lots on the inside of loops (most of 667753's remaining empty lots). Nashville's definition of the
rear lot line for irregular lots (Metro Code 17.04.060) could not be read from this session: Municode, Zoneomics, the
elaws mirror and nashville.gov are all outside its network. The fit keeps treating both angled back edges as rear lines.

## 2026-12-07 — Curb and gutter, one driveway at 3004 Brightwood, only the Middle Tennessee and West Heiman homes

Owner: "The curbs are missing/messed up on the raod. The driveway looks like it's two pieces instead of on fluid
piece." / "The curb / gutters still aren't real." / "Get rid of the houses that aren't in our middle TN pack or Heiman."

Reproduced locally on 3004 Brightwood (594571) with a harvested store and full-quality WebGL.

- **Curb in the lawn.** The streets inferred between parcels are strips probed out from a parcel edge in 2 m steps,
  so each ran up to 2 m into the lot across the street, and its curb was drawn there, through the lawn and across the
  driveway. `streetSurface` now merges the strips and cuts them back to every parcel, so the asphalt and its curb end
  at the street edge.
- **Curb and gutter.** The curb was a 20-cm bar standing about 30 cm above those streets: its section was written for
  plan streets drawn higher up. `planCurb` now takes the road and lawn heights it meets, and draws a 24-in gutter pan,
  a battered 6-in face, a rounded top and the back down to the lawn.
- **Driveway in two pieces.** The parcel's frontage bows up to 1.4 ft past the engine's straight lot line, so the
  house's own driveway to it was refused. The house fell back onto the engine's stub and the drive was drawn in two
  pieces. Lot edges within 1.5 ft of the frontage or the right-of-way now get a seam the driveway may cross.
- **Homes.** Only the Middle Tennessee portfolio (`tn-middle-*`) and West Heiman are offered or suggested; the others
  stay resolvable for saved drawings. The suggested-home tiers are: two-story front garage (Gladeview, Dogwood, Station
  Creek, Belmont Terrace), then side-load (Lockwood, Paddock, Harpeth Manor), then rear-load (Warwick, Conar, Hardeman,
  West Heiman). Buildable Plans keeps the Middle Tennessee and The Lanes collections only.
  - Measured: Brittany Park 9/13 lots, Nashboro 7/10, Delk 1/5, 667753 69/114 (89 with the old catalogue).
- Capture tools (debug only): `__ppRender.setPose`, `pose`, `data`.

## 2026-12-07 — The engine's cut/fill and retaining walls in the 3D and the proforma

Owner (2601 Osage St, RS5, a hillside): "I thought we had a cut/fill and retaining wall model site up in our site planner?
If not, we need to add it. You can't build a house like either of these." / "This should also add costs to the proforma."

The engine does grade every plan (`fn_sf_v1_plan_core`): pads set from the street (12 in + 2%), drives at 12% or less,
3:1 tie-ins, and retaining walls where they do not meet. 2601 Osage (24-lot loop): cut up to 16.6 ft, fill up to
10.7 ft, 14 walls. The app ignored all of it. The 3D graded the site itself, and where two tie-ins could not meet it took
the middle, which ran a slope through both pads and drew no wall.

- `api/sfV1Plan.ts`: reads `grading`. Each pad carries the engine's finished elevation (`padElevationFt`), each wall
  becomes a "Retaining wall" element (line and height), and the summary carries the earth moved (`earthworkCy`, the
  greater of cut and fill).
- `ui/massingData.ts` passes `padElevationFt` and `retainingWalls` to the 3D; wall bands are not drawn as flat polygons.
- `render3d/terrain.ts`, in both `gradeDesigned` and `gradeSite`:
  - Pads stand at the engine's elevations.
  - Where two finished surfaces cannot meet, the ground follows the nearer one and steps on the line between them.
  - The engine's walls stand where the finished ground steps (a step of at least 0.25 m across the line).
  - The walls feed the existing retaining-wall takeoff.
- Proforma: `fn_plan_proforma` (per-lot sitework path) adds "Earthwork (cut/fill model)" at the site set's
  `excavation_cy` rate ($32.25/CY, TDOT 203-01 public bid average, proxy) when the plan sends `metrics.earthwork_cy`.
  Flagged `earthwork_from_engine_grading_added_to_per_lot_sitework`. Retaining walls were already priced from the
  face area ($85/SF face, proxy) and now include the engine's walls. Checked through PostgREST with the anon key:
  24 homes, 9,800 CY → +$316,050 sitework; without `earthwork_cy` the budget is unchanged.
- Not recorded as an engine release: `fn_plan_proforma` is not in the release recorder's set. `fn_sf_v1_finish` shows
  as changed since its release; that is another session's work, left for it to record.
- Tests: `render3d/engineGrading.test.ts`, `api/sfV1Grading.test.ts`.

## 2026-12-07 — Rear setback in the engine's house fit; stoop, walk and front planting

- **Engine (live, release `sf-house-rear-setback-1`):** `fn_sf_v1_house_fit` held one clearance (4.5 ft in R6) from every
  lot edge, so a deep house could run into the rear yard. With `house_rear_setback` (now default on) the house keeps the
  rear setback minus 0.5 ft from each rear lot line.
  - Rear lines are judged from the street: lot edges facing away from the direction from the driveway's street end to
    the pad, and beyond the pad. Judged from the house's front, a side line was taken for the rear on 594571, and it
    lost its house.
  - 667753: houses 112 → 112; houses closer than 19.5 ft to the rear line on the 52 four-sided lots 13 → 0.
  - 594571 keeps Elm Bend; 675423 keeps its 3 houses. Checked through PostgREST with the anon key.
  - The release also records `fn_sf_v1_finish` as another session left it: its changes came in through its own
    migrations (`sf_v1_finish_pass_live`, `sf_v1_finish_anon_access`). Drift is empty.
- **Stoop and walk:**
  - A home whose model carries no porch floor (the Middle Tennessee exterior studies) gets a concrete stoop under its
    door: 8 ft wide across the porch, or 5 x 4 ft.
  - The entry walk is 4 ft wide, straight out from the door, then square across to the drive. It was 3.5 ft, on the
    diagonal from a short stub.
  - A placed home's stoop, walk or drive is no longer read as a street by the next home's fit. It had been, and it cut
    Brittany Park from 9 homes to 1 in testing.
- **Planting:** `foundationBeds` lays a 1.2 m mulch bed with shrubs every 0.9 m along each home's front wall, returns
  of 3.2 m down the side walls, and a planted island in the front yard at the corner away from the drive. Beds stop at
  anything paved or built.

## 2026-12-08 — Grading tab (cut/fill module), and the 3D graded the way it is built

Owner: "You wouldn't build streets/driveways/sidewalks like this. You would grade them out, and the math needs to be in
the cut/fill. Should we add an entire cut/fill module/view ...?" — "yes, build it".

- **Grading tab** (Site Planner dock, `ui/GradingPanel.tsx`, `render3d/gradingReport.ts`). It measures the finished
  surface the 3D draws against the survey:
  - cut/fill map in 1-ft bands, with walls drawn on it;
  - cut, fill, net and disturbed area; street cut and fill;
  - earthwork and wall cost at the proforma's own rates once it has run;
  - checks: street ≤10%, driveway ≤12%, sidewalk cross-slope ≤2% and running grade ≤ the street's, steps in walks,
    3:1 tie-ins, walls over 4 ft, pads at the engine elevation, earthwork balance;
  - the engine's figures beside the 3D's (cut, fill, deepest cut and fill, walls, pads);
  - driveway profiles, pads and walls tables.
- **What it found on 2601 Osage** (override plan, streets at 31.6% in the engine, at the 10% code limit here), and what
  changed (`render3d/terrain.ts gradeDesigned`):
  - Sidewalks: 33 steps and a 17% running grade. A driveway's own plane won over the sidewalk where it crossed it.
    The curb, sidewalk and planting strip now hold their grade through every driveway. 3 steps remain, at sharp
    corners of the loop; 10% running grade.
  - Driveways: each is now one ramp from the back of the sidewalk to its house's pad, and the ground ties to it at
    3:1. Steepest 12.2%. It had been a plane fitted to the ground.
  - Pads: the engine set them from its own street. Where that would need a driveway over 12% to the street drawn
    here, the pad is set from this street: 15 of 24 keep the engine elevation. The pad cap is now measured over the
    driveway's real run, from the back of the sidewalk; it was measured from the centreline, about twice the drive.
  - A lot far below the street is set below it, but no lower than a 12% driveway allows.
  - Sidewalk cross-slope: 3.1% steepest (it read 86% at sharp bends, a sampling artifact, now skipped near bends).
  - Still open: 3.2% of graded ground steeper than 3:1, and earthwork 3–4x the engine's on this override plan,
    because the 3D re-profiles its streets to code.
- The engine's grading totals are on the plan summary (`engineGrading`).

## 2026-12-08 — Grading as its own view; walls at every step in the finished ground

- Grading is a view beside 3D Massing and Section / Building stack (owner: "Grading should be a module next to 3D
  massing and Section / Building stack"), with a wide layout: the map and totals on the left, checks and tables on the
  right. It is no longer a dock tab.
- `render3d/terrain.ts stepWalls`: wherever the finished ground steps more than a 3:1 tie-in allows (1 m grid around
  every house, drive and street), a wall stands on the edge, grouped into walls. Before, only the engine's walls were
  drawn. On 2601 Osage the street fills (to 23 ft) cannot tie in within the 60-ft reach, and those edges are now walls:
  tie-in slopes steeper than 3:1 3.2% → 1.1% (passes); 41 walls (2 the engine's, 39 at steps). They feed the wall
  takeoff and its cost.
- Tried and reverted: blending street heights between nearby segments at corners. At acute loop corners the two legs
  are close in plan but far apart in profile, so it made the steps worse (3 → 10). The 3 corner steps remain on the tab.
- The repo's `tsc --noEmit -p .` checks no files (the root tsconfig lists none). The real check,
  `tsc -p tsconfig.app.json`, reports about 2,200 errors already on main. This work adds none; checked by diff.

## 2026-12-08 — A grading plan sheet, one earthwork takeoff for the view and the proforma

Owner: "Is there a better visual map for grading? What do professional service firms use for this? Let's mimic that
view." / "All of these things need to communicate. The grading plan, 2d design, 3d design, and financials."

- **Grading plan** (default map in the Grading view), drawn as a civil grading sheet:
  - existing contours dashed and screened; proposed contours solid where the ground changes; 5-ft index contours
    heavier and labelled;
  - finished-floor elevations (FF) in the houses; top and bottom of wall elevations (TW / BW);
  - downhill slope arrows with the grade on every driveway and along the streets (red over the limit);
  - north arrow and scale bar. The cut/fill isopach map is one press away.
- **One takeoff:** the proforma's earthwork now comes from the same graded surface as the Grading view and the 3D
  (`gradedEarthwork`), with the engine's figure only as a fallback. The wall area already did.
- **Grading changes:**
  - A wall stands only at a real step (2 ft within a metre). Bands of steep but continuous ground stay slopes and are
    checked; they had become clusters of 1 m wall pieces.
  - A street's 3:1 slope may run up to 120 ft to meet the ground (twice the 60-ft lot tie-in reach, itself an
    assumption to confirm).
  - The tie-in check counts only slopes the grading made: a natural hillside left at its own grade is not a tie-in.
  - 2601 Osage: tie-ins 0.2% steeper than 3:1 (passes); 3 walls.

## 2026-12-08 · No unused room on a floor plate

Owner: "You wouldn't have unused room on a floorplate." (Building stack, 1710 Meharry, Building A.)

- `computeFloorplate` (`unitLayout.ts`): each stretch of a bank between cores and junctions is re-packed with the scheme's own types (closest to nominal size, never fewer homes), then the homes widen evenly to meet the next core. No strip of window wall is left blank. A stretch too short for any home becomes a resident amenity room.
- Windowless junction pockets (where a wing meets another) are now named back-of-house rooms, full bank deep, each with a door on the corridor: trash / recycling, electrical / telecom, mechanical, then storage, nearest the elevator first. Strips under 5 ft are shafts. The old "service allowance" and "optional expansion" annexes are gone.
- `fitStudyUnit`: an end module may trim up to 1.5 in from its side walls where the building end wall is slightly skewed (same tolerance as the window wall).
- New test samples the slab, L, E and U plates on a 1.6-ft grid: blank floor went from 3.5-11% to under 0.2%. Meharry fixture 12 -> 13 homes, 535 Main 54 -> 56, every module still fits a room template.

## 2026-12-08 · The grading plan on the 2D drawing

Owner: "All of these things need to communicate. The grading plan, 2d design, 3d design, and financials."

- `render3d/gradingOverlay.ts`: one function turns the grading report (the 3D's graded surface, whose earthwork the pro
  forma takes off) into grading-plan line work for any frame: proposed contours where the ground changes, FF at each
  house, retaining walls with TW / BW, slope arrows downhill on drives and streets. The Grading view's plan sheet and the
  2D plan both draw from it.
- 2D plan: Layers → Grading. Proposed contours solid (index every 5 ft, labelled), existing contours turn gray and dashed
  as on a civil grading sheet, legend rows for both and for walls. `massingData.fromLocal` places the 3D's local metres
  on the canvas.
- Contours are joined into lines, simplified within 5 ft (0.75 of the 6.6-ft map cell; the graded surface steps along its
  build grid) and smoothed. Earthwork and the checks are untouched: on 2601 Osage the Grading view still reads 14,503 CY cut /
  25,069 CY fill with the same checks.
- Also fixed: the FF label centre averaged the ring's closing vertex, pulling it off the house.

## 2026-12-08 · Grading tab cleaned up; grading held to the property

Owner: "Did we clean that up and make it institutional. Does everything move together - 2d, 3d, grade, financials."

- **Found and fixed:** rough grading (the survey smoothed over 39 ft between the work) ran over a rectangle around the
  work, across the neighbours' land and the held-out hillside. On 2601 Osage 93% of the map read as cut or fill.
  Rough grading now stays inside the property and off held-out land (hillside, wetland, flood holds), fading in over
  20 ft. 2601 Osage: cut 14,503 -> 9,055 CY, fill 25,069 -> 19,107 CY, disturbed 14.84 -> 7.01 ac (7.92-ac parcel).
  The pro forma's earthwork quantity drops with it (25,069 -> 19,107 CY).
- Walls stand only where the grading made the step: natural ground steeper than 60% left untouched is no longer a wall
  (it read as 20 walls on the Osage hillside once the smoothing stopped flattening it). Osage: 5 walls, all under 4 ft.
- New check: grading stays on the property (Osage 0.29 ac off it, from tie-ins at the line: an easement or a wall).
- The tab is laid out as a sheet: title block (address, zoning, acres, plan revision, concept stamp), key figures, a
  tie-out line (2D plan, 3D model, pro forma quantity), earthwork split streets / lots, Pass / Review checks, wall
  schedule, one lot schedule (pad + driveway per lot, with the profile), the engine comparison collapsed as a
  reconciliation note. Property line on both maps; the cut/fill map is smoothed and white where unchanged.
- Five sites checked in the app: the pro forma is sent exactly the Grading tab's quantity (larger of cut and fill) and
  wall face, on the same revision: Brightwood 32 CY, Bowfield 31,633 CY / 975 SF, Eatons Creek 3,669 CY, Osage 19,107 CY
  / 196 SF.

## 2026-12-08 · A house plan change rolls through to the pro forma

Owner: "If a user changes a house plan for example, that should roll through the grading plan, 3d model, Proforma,
etc. Everything should work together and tie out." Asked how to size the homes: "Measure from 3D".

- **Found:** the pro forma never saw which homes were on the lots. The Middle Tennessee pack designs carried no heated
  area (authored exteriors, no registered floor plan), and homes the app placed itself were left out of pricing, so
  every home was priced at the engine's generic allowance and a plan swap moved only the earthwork.
- Each released placement model is measured once (`scripts/housing/measure-home-areas.ts`, saved with each file's
  sha256 in `housing/measuredHomeAreas.json`): roof heights on a 1-ft grid; ground floor = house footprint covered
  8 ft or more, less an attached garage (door width x 22 ft); upper floor = footprint with 17.5 ft or more under the
  roof. Belmont Terrace 1,676 SF, Paddock 2,128, Hardeman 2,356, Station Creek 2,366, Gladeview 3,477, Conar 3,698,
  Dogwood 4,135, Lockwood 4,786, Warwick 6,089, Harpeth 6,423. A test fails if a model is released without measuring.
- Placement records the area (`housingHeatedSfBasis: 'measured from the 3D model'`); the pricing takeoff counts every
  home drawn on the plan, the app-placed ones included, and fills older homes from the measurement.
- **Checked end to end** on 2601 Osage, swapping Lot 5 from Gladeview Colonial to Belmont Terrace in the app:
  revision d555fc98 -> cfa58714 on the plan, Grading sheet and pro forma takeoff; Lot 5 pad cut 2.6 -> 0.1 ft; earthwork
  19,107 -> 19,142 CY; the pro forma's house inventory 35,243 -> 33,442 heated SF (-1,801, Gladeview minus Belmont).
  The live engine, given both plans: vertical construction 48,837 -> 47,036 SF ($8,591,662 -> $8,274,821), earthwork
  $616,201 -> $617,330, gross sales $14,065,056 -> $13,546,368, profit $230,788 -> $95,223.

## 2026-12-08 · Grading stays on the property; import and export priced

Owner: "If you have to grade off the property, that means the site doesn't balance and we have to export fill away,
which needs to be included in the Proforma." / "You can export excess material if you need to. You just have to pay
per load." / "Use $500 / load as a place holder." / "It's a dump truck load."

- Finished ground beyond the property line is the survey (except a street running out to the public road). A tie-in
  cut off at the line is a step there, and the step becomes a priced wall. 2601 Osage: fill 19,107 -> 15,766 CY,
  off-property 0.29 -> 0.01 ac, and a 21.5-ft wall where the north street's 23-ft fill meets the line (flagged for
  engineering; the alternative is an easement). Bowfield 11 -> 18 walls; Eatons Creek and Delk off-property to 0.
- Engine (releases `proforma_earthwork_cut_and_borrow`, `proforma_earthwork_export_per_load`; drift empty): behind
  `p_plan.earthwork_pricing = 'cut_and_borrow'`, every CY cut at excavation (TDOT 203-01, $32.25), the net import at
  borrow (TDOT 203-03, $14.70, added to the cost set), surplus cut as "Export surplus (haul off)" = loads x $500
  (owner placeholder) with 10 CY in place per dump-truck load (about 12 loose CY; estimating constant). Plans that do
  not send the switch are priced as before. Tested through PostgREST with the anon key, cold parcel included.
- The app sends cut and fill with the switch. Osage: $508,454 of earthwork (15,766 CY at the excavation rate) becomes
  $291,927 cut + $98,696 borrow. The Grading tab's cost and wording follow the same method.

## 2026-12-08 · Pavement sections in the earthwork; the cut used on site before hauling

Owner: "If you can use it on other areas of the site, we should try that. Make sure you're taking into account the cut /
fill for the cross section of the roads, alleys, driveways."

- Streets, alleys, drives and parking are measured to the subgrade under their pavement section, 11 in (3 in asphalt on
  8 in stone base, the cost set's rule_asphalt_in / rule_base_in). One takeoff (`terrain.gradedEarthwork`) for the
  Grading view, the street profiles and the pro forma. Osage net import 6,714 -> 2,814 CY; Bowfield 18,558 -> 12,809.
- Balance on site: after grading, the open yards and open space are raised (surplus cut) or lowered (short of fill) by
  the net over their area, at most 2 ft, fading to nothing within 20 ft of any building, paving or walk, the property
  line and held-out land; one correction pass. What the cap leaves is imported or exported and priced. Results: Osage
  2,814 -> 232 CY (yards lowered 1.3 ft), Delk 480 -> 55, Eatons Creek 1,599 -> 584, Bowfield 12,809 -> 7,276 (capped).
  The Grading tab states the adjustment.
- **Fixed a regression from the property hold:** a street running off the property kept its pavement but its curb, walk
  and strip dropped to the survey (Osage sidewalk cross-slope 3.1% -> 20.3%, Bowfield 112%). The whole street section is
  built now; the sidewalk checks are back to their earlier values, and the off-site check leaves the street out.

## 2026-12-08 · Utilities plan (water, sewer, electric)

Owner: "We should add a utilities plan next to grading / cut/fill. For electric, water and sewer."

- New Utilities view beside Grading (`render3d/utilitiesPlan.ts`, `ui/UtilitiesPanel.tsx`), laid out on the same graded
  surface in the same pass as the Grading report: sanitary sewer in the street centreline (gravity, 8 ft below the
  finished street), water under one side of the pavement, electric conduit in the planting strip; a lateral, a water
  service and an electric service to every home; manholes at ends, bends and every 300 ft, hydrants by the 500-ft rule
  (the cost set's takeoff rules).
- Checks: every home drains by gravity (drain 2 ft below the floor at 1/4 in per ft, IPC 704.1, to the main), street
  dips the gravity main must cross, farthest home from a hydrant.
- Costs at the cost set's unit prices, read through a new read-only `fn_site_rates_app` (public works averages; anon
  execute). Electric is conduit only (the cost set carries no conductors, transformers or utility charges).
- 2601 Osage: 1,675 LF sewer, 1,697 LF water, 1,647 LF conduit, 10 manholes, 6 hydrants, 24 homes all on gravity
  (3.5 to 9.7 ft to spare), one 0.6-ft street dip; $796,921 at cost set prices.
- **Not yet in the pro forma:** for-sale plans price sitework as one allowance per lot ($39,097 on Osage, streets,
  grading and utilities together). The engine's itemized `fn_site_cost` only runs for plans that send `pave_wkt`.
  Switching to an itemized takeoff fed by the plan is the owner's call; the view says so.

## 2026-12-08 · Sitework itemized from the plan

Owner, asked whether the pro forma should switch from the per-lot sitework allowance to an itemized takeoff fed by the
plan's own quantities: "Itemize from the plan".

- Engine migration `site_cost_from_plan_quantities`: behind `p_plan.site_takeoff = 'plan'`, `fn_site_cost` takes the
  plan's paving area, curb, sidewalk, water main and services, hydrants, sewer main and laterals, manholes and conduit
  (storm and street lights stay on the takeoff rules), and prices the earthwork as cut, borrow and export loads;
  `fn_plan_proforma` takes the itemized path for such plans. Tested through PostgREST, cold parcel included.
- **Release not recorded:** `fn_engine_drift()` already listed `fn_sf_v1_plan` and `fn_sf_v1_plan_app` as changed since
  the last release, by another session's migrations (`sf_ai_design_20261207`, `sf_ai_design_app_20261207`). Recording a
  release now would bless those changes as well, so it is left for that session; this change is in the migration log.
- The app sends the quantities (`render3d/siteTakeoff.ts`, the same layout the Utilities view draws). The Utilities
  view confirms the tie-out when the pro forma priced the same water and sewer lengths.
- Before / after on the live engine (site cost incl. walls and earthwork): Osage $1,740,693 -> $2,735,592; Bowfield
  $2,335,597 -> $3,538,801; Eatons Creek $304,986 -> $884,360 (857 ft of street for 5 lots); Delk $223,819 -> $221,701.
  The allowance understated sites with a lot of street per lot. Itemized sitework still excludes clearing, erosion
  control, rock, landscaping, off-site work and contractor markup (the engine's own flag).

## 2026-12-08 · Storm drainage in the Utilities plan

- The utilities layout adds storm: a trunk under the far gutter of each street, curb inlets in pairs at every low point of
  the street profile and at most every 300 ft (the cost set's rule_inlet_spacing_ft), a crossing from each far-side
  inlet, and the outfall from the lowest inlet to the plan's pond. New check: a storm outfall exists (a pond or a public
  storm sewer). Drawn in brown with square inlets; priced at the cost set's storm pipe and catch basin prices.
- Engine migration `site_cost_storm_from_plan`: behind `site_takeoff = 'plan'`, fn_site_cost takes the plan's storm pipe
  LF and inlet count in place of the one-trunk-per-street rule (street lights stay by rule). Tested through PostgREST.
  Release again not recorded: `fn_sf_v1_plan` / `fn_sf_v1_plan_app` still show as changed by another session's
  unrecorded migrations.
- Not rendered locally after the worker restart: since PR 415 (subdivisions run AI + engine) the app's context compile
  call no longer matches the recorded mock answers, so the local planner opens "Massing blocked". Covered by the
  utilities unit tests and the live engine test instead.

## 2026-12-08 · Street lights from the plan; haul at 12 CY per load

- The utilities layout lights each public street: a pole at both ends and at most every 150 ft between (the cost set's
  rule_light_spacing_ft), alternating sides in the planting strip; drawn as yellow dots and priced as pole, foundation
  and luminaire. The pro forma takes the plan's pole count (engine migration `site_cost_lights_from_plan`): every
  itemized sitework quantity now comes from the plan.
- Engine release `site_cost_from_plan_quantities_storm_lights` recorded once the other session had recorded its
  release (drift empty before and after); it covers the itemized sitework, storm and lights changes.
- Owner, 12-08: "assume its $500 per 12 CY". The cost set's rule_haul_cy_per_load is 12 (was 10, an estimating
  constant): 6,000 CY of surplus is 500 loads, $250,000.

## 2026-12-08 · Utilities checked across sites; infill homes tie into the public mains

Owner: "You should be checking other sites too, not just this one."

- Ran the Utilities view on eight sites. Subdivisions read correctly and surface real issues: Bowfield lot 25 sits 6 ft
  too low for gravity sewer (grinder pump, a deeper main or a higher floor) and one street dips 7.8 ft; Hills Ln has two
  dips (to 3.7 ft); Eatons Creek, Delk and Osage drain everywhere. 0-lot plans (Martingale, Hickory Bend) lay out nothing.
- **Fixed:** infill homes on an existing street (3004 Brightwood, 4255 Brick Church) got no services at all: the layout
  only ran along newly designed streets, and the neighbourhood roads layer is empty for these parcels (live too). They
  now tie into the public mains at the parcel's street frontage (water, sewer and electric services to the property
  line; the public main's depth is not on record, so their gravity check says so). A home uses its new street's mains
  whenever one is within 150 ft; a first cut that compared distances put 14 of Osage's 24 lots on the public street
  because their back corners were nearer the frontage, and was corrected before shipping.

## 2026-12-08 · Short walls at the property line; storm outfall from the nearest trunk point

- At the property line a tie-in cut off by the line is now a short wall wherever the step is steeper than the tie-in
  slope (it was left as over-steep ground under the 2-ft wall threshold). Osage: 8 -> 15 walls, the new ones short.
  4255 Brick Church still reads 4.2% steeper than 3:1: its steep cells sit where the held-out hillside (natural ground
  to 78%) meets the line, where the wall finder and the tie-in check measure "steeper than natural" differently. Open.
- The storm outfall leaves the trunk at its point nearest the pond and runs to the pond's edge (it ran from the lowest
  inlet straight to the pond's middle, across lots). Osage 655 -> 35 ft, Bowfield 723 -> 117, Hills 252 -> 76, Eatons
  Creek 382 -> 302.
- Grading view re-checked on eight sites: nothing graded off the property, the disturbed area inside each parcel, and
  the pro forma sent exactly the Grading view's quantities on every one.

## 2026-12-08 · Tie-out audit: 2D, 3D, Grading, Utilities, pro forma

Owner: "Is everything working together and tieing out? 2d, 3d, proforma, site plan, utilities, etc."

Audited in the app on five sites (Osage, Bowfield, Hills Ln, Eatons Creek, Brightwood), then the live engine:
- One revision on the plan footer, the Grading sheet, the Utilities sheet and the pro forma takeoff: all five.
- Cut, fill and retaining-wall face: the Grading view equals what the pro forma is sent, to the CY and SF: all five.
- All ten utility quantities (water, sewer, storm, electric, lights): the Utilities view equals what is sent: all five.
- Homes: the plan's home count equals the pro forma's; placed designs carry their measured heated SF.
- Live engine (Osage, Bowfield): every itemized line prices exactly the quantity sent; borrow = fill - cut.
- 3D: the base plan's earthwork equals the Grading view's on Osage, Brightwood, Hills Ln and Eatons Creek. With the
  labelled "preview only" catalog homes on unassigned lots (on by default where the height limit is unverified), the
  3D draws homes that are not in the plan, so its ground differs slightly (Hills 4,163 / 4,364 vs 4,266 / 4,498 CY).
  The pro forma rightly prices the plan, not the preview.

**Fixed in the audit:** the Metro fee lines took proxies: the grading permit on the whole site area and the subdivision
water and sewer line fees on street length. Behind `site_takeoff = 'plan'` (release `fees_from_plan_quantities`) they
take the Grading view's disturbed area and the Utilities view's main lengths. The model the Grading view, Utilities
view and pro forma read is now built from exactly the 3D view's inputs (parcel ring, envelope, access break, front
edges); the parcel-ring helper moved to `ui/parcelRing.ts` for both. Dev-only readouts (`__render3dEarthwork`,
`__gradingModel`, `__utilitiesPlan`) make the audit repeatable.

## 2026-12-08 · Apply the previewed homes

Owner: "add the apply button". The 3D "preview only" banner now has **Apply these N homes**: each previewed catalog
home is committed as a concept study where it passes the same placement check as a hand-picked home; lots whose home
does not fit keep their pads and are named in the message. One undo step; locked homes and retired designs are left
alone. Hills Ln: 15 of 16 applied (Lot 11 kept its pad), revision 397a5c9f -> f91526e6; the 3D, the Grading view and the
pro forma then all read 4,151 CY cut / 4,349 CY fill, and the pro forma's house inventory reads 15 homes, 47,987 SF.

## 2026-12-08 · Pads on the public street held to the driveway limit

4701 Bowfield: the lots facing Bowfield Dr (no new street at their drives) took their pads from the ground under the
house, and their drives climbed from the property line at up to 29.3%. Their pads are now held within 12% of the drive's
street end, as a lot on a new street is held to its sidewalk. Bowfield: steepest drive 29.3% -> 12.2% (passes), import
7,276 -> 6,473 CY, wall face 2,360 -> 1,881 SF, walls over 4 ft 3 -> 2. Hills Ln, Osage and Brightwood unchanged.

Tried and reverted: blending the street level through the inside of bends and junctions to remove the sidewalk steps
(Hills Ln 2, Osage 3). Every variant made running grades or cross-slopes worse on Osage's 10% streets; the steps are the
two legs' level difference at a corner, which wants a graded curb return, not a blend.

## 2026-12-08 · A loop street's island is ground, not pavement

The subdivision's loop streets come as one paving polygon with a hole: the island inside the loop, with its lots. The
grading, the earthwork and the paving takeoff read only the outer ring, so the island was swept with the street's
crowned section (its houses' ground included), cut to the 11 in pavement section and taken off as asphalt. They now
respect the hole: the island keeps its ground behind a curb, its lots are graded as lots, and the Grading and Utilities
sheets draw it as ground. Every drive's pad is also held within 12% of the drive's own street end (an island house took
its pad from the leg of the loop nearest its middle, its drive climbing at up to 49% from the leg it meets).

| | Island | Paving taken off | Asphalt line (live engine) |
|---|---|---|---|
| 4701 Bowfield | 106,101 SF | 172,536 -> 66,435 SF | $378,915 -> $145,901 |
| 2601 Osage | 59,977 SF | 117,231 -> 57,254 SF | $257,457 -> $125,738 |

Bowfield: steepest drive 12.2% (passes), import 8,227 CY. Osage: the engine's own retaining walls on the island (8.1 ft
and 5.1 ft), hidden while the island was graded as street, now show: 9 walls over 4 ft (was 4), 5,515 SF of face.
Hills Ln is unchanged; the Grading view and the pro forma still send identical cut, fill and walls.

## 2026-12-08 · Utilities on a site with no new street; the elevators beside a stair

**Utilities (2622 W Heiman, owner: "The utilities aren't showing up").** A multifamily site with no new street ties
each building into the existing public mains. The sheet had no mains to draw, and each building's sewer, water and
electric services ran along one path, the dashed electric hiding the other two as hairlines. The sheet now draws the
public street the services tap into (a grey band, its sewer and water mains dashed: on record, not taken off) and the
three services side by side, each with its tap at the main.

**Floor plates (owner, Heiman Building C: "You wouldn't carry an amenity stack all the way through a building. You
would also probably put the stairs next to the elevator, not try and jam a room between").** The elevator bank sat at
the middle of a bar and the stair one bay from its end; a strip between them too short for a home became a "Resident
amenity" on every floor. The bank now sits against the stair, one core, unless the bar holds more homes with it at the
middle (laying out both ways keeps 535 Main at 56 homes a plate). A strip too short for a home is back-of-house, not an
amenity stacked through the building. Still to do: one amenity and the leasing office on the ground floor.

## 2026-12-08 · The ground floor: lobby, leasing office and one resident amenity

Owner: "add the ground floor amenity and leasing". The building stack's ground residential floor is now its own plate:
every building's lobby and mail room take the home nearest its elevators, and the largest building's ground floor also
holds the leasing office (with its lobby) and one resident amenity space, sized at about 20 SF a home on the site
(1,000 to 5,000 SF), in the homes next to them, never more than half the floor. The floors above are all homes. The
resident spaces draw green, the back-of-house rooms gray. The room-fit takeoff counts the ground floor's lost homes
(West Heiman base: 60 -> 56 of 64; Building A gives one home to its lobby, Building B three to its lobby, the leasing
office and the amenity). The engine's unit count, which the pro forma prices, is unchanged.

## 2026-12-08 · A link between two wings: homes, not a block of back-of-house rooms

Owner, Heiman Building A: "You designed way too many stairs or whatever those grey boxes." The link between the two
wings (67 by 40 ft) was laid out along the wings, so both its window banks were buried against them and 20 back-of-house
rooms (6,473 SF, a fifth of the floor) filled it. A link between two parallel bars now runs across them up to 3:1, its
corridor joining both wings' corridors and homes on its outside walls. Exit stairs at its two junctions would stand
nearer than a third of the building's diagonal (IBC 1007.1.1), so they stay set in from the bars' ends and the elevators
take a junction. Building A: 22 -> 24 homes a floor, 12 -> 15 room fits, back-of-house 20 rooms / 6,473 SF -> 6 rooms /
2,866 SF (the windowless junction pockets). 535 Main and Meharry are unchanged.

## 2026-12-09 · The 3D builds in half the time on large plans

The fixture gate's 0 Martingale Dr floodway plan (147 lots) timed out opening the 3D on two of four PRs. Measured locally
on the gate itself: the model took 60 s to build, half of it grading, and the grading's time went to the street polygon's
edge distance and the property line's inside test, each scanning every vertex for every metre of ground read. Large rings
are now indexed (rows of crossing edges; per-cell candidate edges for the distance, exact to 64 m, "at least 64 m"
beyond, where the grading only reads "far"); a street's island holes are skipped when their box is farther than the
nearest edge; the street level is read only within its section and tie-in reach (the only place it is used); and one
model is graded once. Martingale: model build 60 -> 27 s, a grading pass 9 -> 3.5 s, 3D ready in 56 s (it failed the
120 s gate at 126 s). Hills Ln, Osage and Bowfield read identical cut, fill, walls and checks.

## 2026-12-09 · No steps on a public sidewalk

Owner: "You can't have steps on a public sidewalk." Behind the curb the ground takes its level from the street's nearest
centreline station; at the inside of a corner, or where streets meet, that station leaps from one leg to the other and
the sidewalk stepped (Hills Ln 2, Osage 3, Bowfield 4). Each public sidewalk's level is now read along its own
centreline every half metre; each leap (located by halving, snapped to the walk's corner when it falls on one, and kept
only if it is a true leap, not a bend in the street's grade) is spread over a ramp centred on it, long enough to add no
more than 3% grade, fading out across the strip beside the walk. Blending the street's level through the corners
(tried 12-08) changed every grade; this changes only the sidewalk at its corners.

| | Steps | Steepest running grade | Wall face |
|---|---|---|---|
| Hills Ln | 2 -> 0 | 8.5% -> 7.9% | 195 SF, unchanged |
| Osage | 3 -> 0 | 10% -> 13% | 5,515 -> 5,415 SF |
| Bowfield | 4 -> 0 | 18.7% -> 11.9% | 2,472 -> 2,407 SF |

Osage's corners on its 10% streets now run briefly at up to 13%; the cross-slopes are unchanged everywhere.

## 2026-12-09 · The sewer main has its own profile

The sanitary main ran 8 ft under the street everywhere, so through a dip in the street it would run uphill, and a home
lower than the main at 8 ft was read as a grinder pump. Each main now falls at least 0.40% (Ten States Standards, 8 in
main) toward its street's lower end, running deeper through a dip, and is lowered where a home needs it to drain by
gravity, as long as it stays within 20 ft of the street; past that the home is pumped. Bowfield: the 7.8 ft dip is
crossed with the main at most 17.4 ft deep, and all 35 homes drain by gravity (Houses 25 and 33 were grinder pumps).
Hills Ln and Osage: every sewer check passes. The deeper trench is not priced extra (the cost set's sewer main is a
rate per foot).

Tried and reverted the same day: flatter street approaches (5% for 50 ft) through junctions, to ease the sidewalk
corners. On Osage's 10% streets it cut the steepest corner only from 13% to 12.2% while adding 1,440 CY of import and
1,470 SF of wall; Bowfield's worst cross-slope rose from 18% to 28.5%.

## 2026-12-09 · On-site lines and service sizes for apartment buildings

Checked on the live site (2622 W Heiman): each of three apartment buildings ran its own house-size services to the
public street, 285, 158 and 31 ft, all converging on one corner. Buildings that tie into the existing public street now
share one private line per utility from a single tap at the street: each building joins by the shortest run that crosses
no building, turning once round a building's corner where it must; manholes at the tap, the turns and the buildings.
Owner: "Make sure that you're using the right utility sizing. an apartment building will need larger capacity/service
than a single family home." Each building's services are sized on its dwellings (concept, engineer to confirm): building
sewer on about 12 fixture units a dwelling against IPC 710.1 (4 in to 18 dwellings, 6 in to 60, 8 in beyond); domestic
water 1 in a house, 1.5 / 2 / 3 / 4 in by dwellings (IPC Appendix E, AWWA M22); a 6 in fire line for a building of three
or more dwellings (IBC 903.2.8, sprinklered); three-phase power from a pad-mounted transformer. The shared lines are sized
for the largest building (sewer 6 in, water a 6 in fire service main, NFPA 24). The cost set has no rate for 6 in sewer,
2 in and over water or fire lines, so those are priced at the main rates (10 in PVC, 12 in DI), with the takeoff the pro
forma sends kept identical to the sheet. Heiman: 348 ft each of sewer, water and electric, 6 manholes, $141,432 (was
474 ft of house services at $61,981, understated for three 43-unit buildings).

## 2026-12-09 · The Utilities sheet says how an apartment plan is priced

The sheet said "The pro forma prices sitework from these quantities when it runs" on every plan. On an apartment plan
the engine prices one all-in hard cost per GSF ("GC contract, all in", sitework included) and adds no itemized sitework
(rightly: it would count twice), so the claim was not true there. The sheet now says so: 2622 W Heiman, "the pro forma
prices one all-in hard cost, $277 per GSF on 120,345 GSF, sitework included: these quantities are a check on that
allowance, not added to it." Subdivisions keep their itemized tie-out.

## 2026-12-09 · Apartment sitework priced separately from the building

Owner: "Sitework and hard costs should be priced separately." An apartment plan priced one all-in GC rate per GSF
(MF-01, DELUX actual, sitework included). Engine release `mf_sitework_priced_separately`: when the plan sends its own
quantities (`site_takeoff = 'plan'`), the building takes the vertical share of the rate, MF-06 / (MF-05 + MF-06) = 87.25%
(new cost assumption `vertical_share`), and the site is priced from the plan through fn_site_cost as a subdivision's is.
The app now sends an apartment plan's takeoff, every quantity including its zeros (a quantity left out fell back to the
per-lot service rule: 124 apartments read as 124 house laterals).

Measured on 2622 W Heiman, the itemized site left out scope the all-in contract carried. Owner chose allowances:
release `site_cost_planting_and_erosion_from_plan` adds sod on the planted part of the disturbed ground (TDOT 803-01) and
silt fence round the property (TDOT 209-08.02), apartments only for now; the Utilities plan drains each parking lot to
catch basins (one per 10,000 SF, piped to the pond, the street drainage or the public street) and lights it (a pole per
6,400 SF), both new proxy takeoff rules. Heiman: building $29.11M + sitework $1.04M (17 lines) against $33.37M all-in;
budget $38.43M against $42.37M. Still excluded and flagged: clearing, detention, trees and shrubs, fencing, the pool and
amenity hardscape (no price source in the cost set).

## 2026-12-09 · Allowances for the sitework still unpriced

Owner chose to price the remaining apartment sitework. From the loaded actuals (engine release
`site_cost_amenity_allowances`, each a proxy until a project price replaces it): landscaping and irrigation $1,483 a
dwelling and fencing $1,277 a dwelling (DELUX final cost with change orders, 134 units); the pool and equipment $226,295 a
pool (DELUX base contract); water-quality bioretention where the plan draws no pond, media sized at 5% of the impervious
area 2 ft deep and priced at the biopond media rate (The Lanes). Heiman: allowances $692,791, sitework about $1.74M,
budget $39.27M (all-in $42.37M). Still excluded: clearing (no per-acre source), rock, walls (priced separately),
peak-flow detention beyond the bioretention, amenity hardscape beyond the pool, off-site work, contractor markup.
