# Slice L2: live site, townhomes, end to end

Audit only. Nothing was saved, renamed or deleted on the live site, and no sign-in was used (anonymous trial session). No source file was changed.

## What was run, and on which build

| Run | Where | Parcel | Build on screen | When (UTC, 12-10) | Notes |
|---|---|---|---|---|---|
| L-a | live | 468 Ponder Pl (fid 659461) | c07d2c8: has #492; before #495, #496 | 04:2x | Several audit agents were generating plans at once. Its timeout is "possibly audit load". |
| L-b | live | 2400 W Heiman (fid 550510) | c07d2c8 | 04:3x | Opened, plan drawn in about 20 s; killed when the throttle was called. |
| L-1 | live, through the lock | 468 Ponder Pl | e967809: has #492, #495; before #496 | 05:35 | Full journey: every tab, 25 3D pictures. |
| L-2 | live, through the lock | 451 Ponder Pl (fid 659512) | cd85cec: has #492, #495, #496 | 13:39 | Full journey, Excel export, a ring of 7 close aerials, 6 street-view drops. |
| L-3 | live, through the lock | 451 Ponder Pl | cd85cec | 13:53 | 3D only: 7 street-view drops aimed at the deep-cut homes, the alley behind the left units, the pond and the east alley, 8 headings each. Repeats the plan timing. |
| R-1 | local replica, not live | 2622 W Heiman (fid 667574) | working tree at fc22931 (the #492 code) | 04:4x to 05:1x | The live engine's answers captured 12-09, drawn by the same app code. Used for the door-by-door look only. The local rig cannot answer every money call, so no money figure from R-1 is used. |

Which pictures predate which fix: everything named `live_p468_*`, `p468_ex_*`, `loc*_w2622_*` and `w2622_*` predates #496; `p468_ex_*` and the R-1 files also predate #495. Everything named `live_p451_*` and `live2_p451_*` is on the current build with all three.

All files are in `/tmp/claude-0/s/875832778877/scratchpad/audit/live_th/`. `live_p468_*` is run L-1, `live_p451_*` is L-2, `live2_p451_*` is L-3.
Every 3D picture was drawn without a graphics card (the page says "drawn simply: this device has no graphics acceleration"). Shapes and positions are the same as on the owner's screen; shadows, planting detail and the pond's finish may be lighter.

Correction to the brief: 2400 W Heiman (fid 550510, R6) is not a townhome plan on the live site. It draws 43 single-family lots by right. The third townhome plan looked at is 2622 W Heiman (RM40), as a local replica only, because the live-run budget was spent on the two Ponder parcels.

## 1. Timed journey

### 468 Ponder Pl, live (run L-1)

| Step | Clicks | Seconds waited | Did the app show it was working? | Screenshot |
|---|---|---|---|---|
| Open the parcel drawer | 1 | about 2 | drawer appears | `live_p468_00_drawer.png` |
| Site Planner: empty sheet | 1 | 0.2 | yes | |
| First plan on the sheet: 117 apartments, the default | 0 | 18.4 | bar: "The engine is drawing the plan…" | `live_p468_01_first_plan.png` |
| Find the townhome choice, behind the "Inspector" button on the drawing | 1 | 0 | nothing says a townhome plan exists until this is opened | `live_p468_02_layout_choice.png` |
| Neighborhood comparison settles on "townhomes (mews)" | 0 | 23.9 from opening the planner | yes; the bar also read "Queued: the plan engine is busy with other plans" for 5 s, expected with #495 | |
| Click Neighborhood: 40 townhomes drawn | 1 | 1.4 | bar: "The engine is drawing the plan…" | `live_p468_03_th_plan.png` |
| Grading, Utilities | 1 each | under 5, under 4 | sheet fills | `live_p468_11_view_grading.png`, `12_view_utilities.png` |
| Section | 1 | under 3 | opens the document package over the whole page | `live_p468_13_view_section.png` |
| Schedule, Schemes, Checks, Results, Profile, Financials (bottom-right tabs) | 1 each | under 2 | the content opens below the fold of the right panel; the click looks like it did nothing | `live_p468_14_dock_tabulation.png` to `19_dock_financials.png` |
| Building & unit plans | 1 | under 5 | modal | `live_p468_20_building_unit_plans.png` |
| Overview, Code Compliance, Renders, Financials, Documents | 1 each | all filled inside 3.5 to 9 | Documents starts "Taking views 6 of 9" unasked | `live_p468_22_tab_overview.png` to `27_tab_documents.png` |
| 3D Massing ready | 1 | 2.9 | yes | `live_p468_3d_00_review_default.png` |
| Review to Illustrated | 1 | 7.1 | view redraws | `live_p468_3d_01_illus_aerial.png` |

Parcel to townhome plan: about 34 s and 4 clicks, 18 s of it drawing an apartment plan first.
Network: 33 calls, 374 KB, 19 of them before the first plan. Three 401s (saved plans, and `fn_list_mf_candidates` twice) because the session was not signed in. No 5xx, no timeout.

### 451 Ponder Pl, live (runs L-2 and L-3, 14 minutes apart)

| Step | L-2 | L-3 | Notes |
|---|---|---|---|
| First plan: 156 apartments | 49.4 s | 48.0 s | Both times `fn_engine_call` was cancelled at 20.3 / 20.8 s (500, "canceling statement due to statement timeout") and the long-run fallback took another 26.7 / 25.3 s. The bar showed "drawing the plan…" throughout. |
| Neighborhood comparison settles | 59.5 s | 59.7 s | from opening the planner |
| Click Neighborhood: 58 townhomes | 1.3 s | 2.3 s | bar showed "Queued" for about 4 s first |
| 3D ready | 3.9 s | 6.4 s | |
| Illustrated | 8.3 s | 7.7 s | |
| Export Excel (Financials tab) | 0.8 s | not run | file saved: `live_p451_dl_451 PONDER PL For-Sale Proforma - rev-c1b9152c-case-ddda35c5.xlsx` |
| Leave Documents for the planner | 9.2 s before the tab answered | not run | Documents was taking its nine deck views |

Parcel to townhome plan on 451 Ponder: about 62 s. The 20 s cancel happened on both runs with one audit run at a time, but the engine gate reported "busy" with other plans both times, so load cannot be ruled out: possibly audit load, more likely this parcel.

Run L-a (04:2x, heavy audit load, before #495): 468 Ponder ended on "Server plan failed: the massing service did not respond (transport failure)" after 182 s with no plan (`p468_ex_2plan.png`). Possibly audit load; not seen again. One thing in that picture is not load: the working bar still read "comparing street layouts… 20 s" beside the red failure card, three minutes in.

## 2. Numbers read off the live screens

| Quantity | 468 Ponder (L-1, plan 69c7b000) | 451 Ponder (L-2, plan c1b9152c) | Ties? |
|---|---|---|---|
| Homes: header, summary strip, Program, Financials | 40 | 58 | yes, in every place |
| Homes the engine first estimated (Layout card) | 40 | 52, then "The settled drawing and pricing use 58" | 451: no. (2622 W Heiman, R-1: 44 estimated, 32 drawn.) |
| Homes zoning allows, as shown | header "40 / 134 max"; rezoning panel "97 townhomes" | header "58 / 156 max"; rezoning panel "113 townhomes" | no: the header compares townhomes with the apartment cap |
| Home size | plan basis "20 × 40 ft, three stories" (2,400 sq ft); Financials "2,064 heated SF" | same basis; "2,066 heated SF" | two sizes for one home |
| Built area | Results tab "Built SF 0"; budget 82,560 sq ft; plan basis "164,300 GSF upper bound" | budget 119,828 sq ft; "190,650 GSF upper bound" | no: a zero, a priced figure and an upper bound |
| Height limit | design context "60 ft (est.)"; rezoning panel "45 ft"; Code Compliance blank | Code Compliance "60 ft"; rezoning panel "45 ft" | no |
| Parking | Results "Parking Ratio 0.00"; Compliance "No parking counted for this plan"; Layout "Guest parking 11 of 10 stalls" | Compliance "No parking counted"; Layout "17 of 15 stalls" | no: every home has a two-car garage door in the 3D and none is counted |
| Alleys and streets | "no new street · 2 alleys"; street grade "not evaluated"; "No through-street on this plan to profile" | "1 alley"; same | alley length is shown nowhere |
| Earthwork | cut 2,188 CY, fill 2,506 CY, 318 CY import, 2.85 ac, 0 walls | cut 5,207 CY, fill 3,769 CY, 1,438 CY export, 3.55 ac, 0 walls | Grading, Profile tab and budget quantities agree |
| Earthwork cost | Grading card "— no quantity-based price applied"; budget $70,563 + $4,675 | card "—"; budget $167,926 + $60,000 (120 loads) | the card is wrong, the budget prices it |
| Sitework | Utilities sheet $1,563,880; budget $1,563,895 | $2,267,626; $2,267,648 | $15 and $22 apart (rounding) |
| Utilities | sewer 0 LF, water 0 LF, "0 homes", "0 of 0" drain, "no homes" for the hydrant test; $73,209 (storm pipe, 3 lights) | the same zeros; $140,714 (607 LF storm, 4 inlets, 6 lights) | "CHECKS · ALL PASS" with nothing measured |
| Cost and return (1): Inspector, Overview, Financials tab | cost $19.94M · net sales $20.72M · profit +$0.78M (3.9%) · IRR 26.3% · land "No supported bid", shown at $0 land | cost $29.09M · net sales $31.54M · profit +$2.45M (8.4%) · IRR 53.1% | these three agree with each other |
| Cost and return (2): the planner's bottom-right "Financials" tab | cost $24.0M · land $4,130,000 · profit −$3.2M (−13.5%) · IRR −24.7% | cost $37.9M · land $8,820,000 · profit −$6.4M (−16.8%) · IRR −27.0% | no: opposite sign from (1) |
| Excel | not run | "12 Tie-Out" sheet carries revenue $33,551,840, cost $29,091,220, profit $2,447,509: the same as the Financials tab | yes. The workbook is formulas only, with no stored results. |
| Pad schedule | first 5 of 40 rows captured: floors 410.7 to 412.4 ft on ground 407.5 to 410.4 ft, fill 2.4 to 4.9 ft, no cut | all 58: floors 414.6 to 421.5 ft. 22 homes cut 1 ft or more, 14 by 2 ft, 8 by 3 ft, 4 by 4 ft; deepest 6.0 ft (Townhome 50). 14 floors are below the lowest existing ground under them (Townhomes 10 to 17, by 0.6 to 3.4 ft; 26 to 31, by 0.3 to 2.1 ft). Fill to 4.3 ft (Townhome 5). | "RETAINING WALLS 0" on both |
| Driveways measured | 0 of 40 | 1 of 58 ("31.2 ft, 0.9%") | |
| Walk grade test | "8.5% steepest: PASS" against "10% (the street's)" | "7.9% steepest: PASS" | passes a walk steeper than the 5% an accessible route allows |
| Steps | "Steps in walks and sidewalks: 0 found" | the same | every stoop in the 3D has steps |

## 3. The 3D, door by door

### 451 Ponder Pl, live, current build (runs L-2 and L-3)

58 homes. Cameras: top, six top close-ups (`live_p451_3d_03…05`, `live2_p451_3d_03…05`), a ring of 7 close aerials (`sheet_451_ring.png`), Front entry, Garage, and 13 street-view drops (104 frames; contact sheets `sheet_451_*.png`, `sheet2_451_*.png`). Home positions were placed from the captured plan, so each drop is tied to named homes.

| What | Seen | Result |
|---|---|---|
| Front doors, south row (Townhomes 50 to 58) | 9 of 9 from above, 6 at eye level | 0 of 9 reach a walk. Each door has a landing, and about 5 ft out in the lawn a separate block of two or three stepped slabs that touches neither the landing nor anything else. There is no walk on that side of the row. `live2_p451_3d_23_s_front_b.png`, `live2_p451_3d_04_topz_south.png` |
| Front doors on the mews (the other 27 homes that front a green) | all from above | Walks run straight across the mews from each door to the building opposite, like rungs. No walk runs along the mews. `live_p451_3d_04_illus_top_zoom_nw.png` |
| Front doors, west four-home row | 4 of 4 from above | 4 long walks run north to the alley edge. They reach pavement, by walking into the alley. |
| Front doors on the public street (north rows) | 3 at eye level from the street (`sheet2_451_n_street.png`, frames d, e, g) | 3 of 3 have a stoop of slab steps that reaches a walk to the public sidewalk. |
| Front entry camera, Townhome 9 | 1 | Touches the door and the walk; steps are stacked slabs. `live_p451_3d_06_front_entry.png` |
| Garage doors | about 30 across the `walk_c`, `walk_w`, `alley_w`, `tri` and `walk_se` frames | All have an apron. On the south side of the east-west alley the aprons form one grey concrete strip along the garage doors, raised above the asphalt with a stepped lip and slivers of grass between pieces. `live_p451_3d_32_walk_w_a.png` |
| East alley | 2 drops | A row of large white concrete triangles lies along the south edge of the alley, on a raised strip with an 8 in face to the lawn. They are the angled guest stalls. `live2_p451_3d_61_tri_h.png` |
| Curbs and gutters | every alley frame | None. Alley edges are either flush with the lawn or a bare vertical face. The public street shows a light edge line and no gutter. |
| Guest parking pads | 3 from above, 1 at eye level | Plain grey rectangles with no stall lines. The pad south of the east alley is separated from the alley by a strip of lawn and sits about a foot lower, with a vertical face between. `live_p451_3d_40_walk_se_a.png`, `live2_p451_3d_04_topz_south.png` |
| Pond | top close-up, 1 drop (8 headings) | A dark olive patch from above, a flat pale patch at eye level. No water, stone or planting visible on this rig. A grey parking pad lies across its south-east end. `live2_p451_3d_05_topz_west_pond.png`, `sheet2_451_pond.png` (frames f, g). The finish may differ on a machine with a graphics card; the pad across the pond will not. |
| Buildings sunk or floating | see section 4 | |
| Street view dropped inside a home | 13 drops | 3 landed inside a townhome (`walk_n`, `n_front`, and `alley_w` on the garage line): brick floor, windows hanging in the sky, the door seen from behind. `live_p451_3d_28_walk_n_a.png`, `live2_p451_3d_14_n_front_a.png` |
| Sky | street-view frames | A faint grey wedge stands in the sky behind the roofs in several frames (`live2_p451_3d_61_tri_h.png`, top centre). |

### 468 Ponder Pl, live, before #496 (run L-1)

40 homes. Cameras: top, three top close-ups covering every row, two low aerials, Front entry, Garage, 3 street-view drops with 4 headings each.

| What | Seen | Result |
|---|---|---|
| Front doors on rows facing a public street (about 16 homes) | all from above, 3 at eye level | Every one seen has a walk to the public sidewalk. |
| Front doors on the two mews (about 18 homes) | all from above | Rungs across the mews, door to opposite wall. Only the last rung at the south end of each mews carries on to pavement, so nearly all of these doors have no walk to an alley or street. `live_p468_3d_05_illus_top_zoom_se.png` |
| North-east row (6 homes) | from above only | A walk runs along the fronts; whether it reaches pavement was not visible. Not counted. |
| Stoops at eye level | 4 doors | 4 of 4 touch the door and the walk. 3 of 4 are two or three overlapping slabs at different heights, not steps. `live_p468_3d_15_walk_s_c.png` |
| Walk height against the lawn | 3 frames (`3d_13`, `3d_14`, `3d_15`) | The walk stands 8 to 12 in above the lawn with a bare grey side, like a low wall. |
| Garage doors | about 17 in `3d_17`, `3d_19`, `3d_20`, `3d_12` | Every one has a cream apron raised above the asphalt, in an unbroken line down both sides of the alley. At the nearest door in `3d_17` the door stops a brick course above the apron with grass between. |
| Curbs and gutters | both alleys | None. |
| Buildings sunk or floating | 25 views | None. Brick base course visible on every building; pads there are on fill. |
| Street view dropped inside a home | 3 drops | 1 inside (`live_p468_3d_21_walk_w_a.png`); one other drop correctly refused. |

### 2622 W Heiman, local replica (run R-1, not live, before #495 and #496)

32 homes. `w2622_topz_mews.png`, `w2622_topz_street.png`, `w2622_present_top.png`, `loc2_w2622_3d_04_front_entry.png`.

| What | Seen | Result |
|---|---|---|
| North row, 8 homes facing the held-out green | 8 of 8 | 0 of 8 reach anything: each walk ends in a T in the lawn. |
| Centre mews, 6 homes | 6 of 6 | 0 of 6 reach pavement. Two stubs have torn, jagged ends. |
| Street rows on W Heiman, 9 homes | 9 of 9 | Walks reach the public sidewalk. The sidewalk is missing in front of the west third of the south-west row. |
| North alley | 1 place | A stepped white fragment sticks out into the asphalt mid-row. |
| Front entry, Townhome 13 | 1 | Grass shows between the slab at the door and the walk below it; the slabs are skewed. |

## 4. The owner's two reports that had not been reproduced

**"A random sidewalk inside the alley on the back side of the left units": found, on both Ponder parcels, and it is still there on the current build.**
It is the garage aprons. They are drawn in sidewalk concrete, raised above the asphalt, one per garage with slivers of grass between, so along the back of a row they read as a sidewalk running down the alley.
- 451 Ponder, current build: the east-west alley between the long middle row and the south row, south side, at the back of the south row. Standing in the alley about 70 ft west of the site centre and looking west: `live_p451_3d_32_walk_w_a.png`. The same strip looking east: `sheet2_451_alley_w.png`, frames g and h.
- 451 Ponder, east alley: the white triangles in `live2_p451_3d_61_tri_h.png` are a second thing that reads as stray sidewalk in an alley.
- 468 Ponder, before #496: the north-south alley between the two centre rows, both sides: `live_p468_3d_17_walk_n_a.png`; from above at the back of the west row: `live_p468_3d_04_illus_top_zoom_nw.png`, left edge.

**"It looks like the buildings are underground": not reproduced as drawn; the numbers behind it are there on 451 Ponder.**
- Looked from: top, 6 top close-ups, a ring of 7 close aerials around the whole site, Front entry (Townhome 9), Garage (Townhome 1), and street view at 13 places, including on the public street in front of Townhomes 11 to 14 (the floors furthest below existing ground, 8 headings) and in the yard in front of Townhomes 50 to 53 (the deepest cut, 6 ft, two drops, 8 headings each).
- In none of those frames does the ground stand above a door sill or a ground-floor window, and no building floats. From the public street the north row sits at the level of the sidewalk with its brick base showing (`sheet2_451_n_street.png`, frame e).
- What is there: the grading sheet puts 14 of 58 floors below the lowest existing ground under them and cuts up to 6.0 ft, with "RETAINING WALLS 0". In front of the south row the yard rises steeply to the south a few yards from the doors (`sheet2_451_s_front.png`, frames c to f), so from a low camera on that side the ground floor is hidden behind the slope. That is the likeliest source of the owner's picture. On 468 Ponder nothing of the kind: pads are on fill.
- #492 (ground falls away from every building) was already live for every picture in this report, so an earlier screenshot of the owner's may show a worse state than these.

**"The steps from the house to the sidewalk don't touch": found, current build.** 451 Ponder south row, 9 of 9 doors (section 3). `live2_p451_3d_23_s_front_b.png`.

## 5. Rough spots in the page

- The townhome choice is hidden. An RM40 parcel always opens on an apartment plan (18 s on 468, 48 s on 451). Townhomes are behind a button labelled "Inspector" that sits on the drawing. The same left panel also has Product: Apartments / Townhomes with a Generate button. Not tested: whether Generate gives the same plan.
- No townhome type, width or garage choice anywhere in the journey. "Building & unit plans" lists Townhome 1 to 40 (or 58) and says "0 verified placements · Provisional pad · no home plan selected" for each.
- The 2D plan draws footprints, alleys and guest stalls only. The walks, stoops and aprons in the 3D are not on the plan.
- The drawing gets about a third of the screen: at 1500 × 950 the 2D sheet is about 860 × 490 px and the 3D view 1164 × 472 px, under five strips of headers. The title block covers the north-east rows of the plan (`live_p451_03_th_plan.png`).
- Status lines contradict each other on one screen: "All tests pass", "Every required test passes", "Pedestrian grade & frontage unresolved", "Frontage gap remains", "Conditional pricing".
- "Section" sits in the row of views but opens the document package over the page.
- The six bottom-right tabs open below the fold. Schedule and Schemes add no text at all on a townhome plan.
- Esc closes the whole Site Planner with no question asked (live, L-3: planner open before, gone after one Esc, no dialog). Street view also uses Esc to exit, so one press too many drops the unsaved townhome plan.
- 3D camera buttons on a townhome plan: "Public street", "Site drive" and "Grade evidence" all show the same aerial ("showing the aerial instead"). "Garage" puts the camera against the door: one black panel (`live_p468_3d_07_garage.png`).
- Excel is on the Financials and Documents tabs, not in the planner's Export menu.
- Opening Documents starts taking nine 3D views for the deck unasked and holds the page for about 9 s.
- Console: a 500 on every 451 Ponder open (the 20 s cancel), three 401s per parcel for the signed-out session, two WebGL warnings when the 3D opens ("texImage3D: FLIP_Y or PREMULTIPLY_ALPHA isn't allowed for uploading 3D textures").

## 6. Ranked findings

Effort: S under a day, M 1 to 3 days, L a week or more. "Engine" means the Supabase functions; everything else is the app.

### P0: wrong numbers on screen

| # | Finding | Parcel and evidence | The owner would expect | Fix idea | Effort |
|---|---|---|---|---|---|
| 1 | Two panels called Financials give opposite answers for the same townhome plan: +$0.78M / 26.3% IRR against −$3.2M / −24.7% (468); +$2.45M / 53.1% against −$6.4M / −27.0% (451). One assumes $0 land, the other $4.13M / $8.82M. | `live_p468_19_dock_financials.png` vs `live_p468_25_tab_financials.png`; 451 text in `live_p451_text.md` | One answer, with the land assumption stated beside it | On for-sale plans, drop the bottom-right panel or feed it the same land basis as the Financials tab and label it a screen | S to M |
| 2 | Utilities takes off nothing for a townhome plan (0 homes, 0 LF water and sewer) and reports "ALL PASS" | `live_p468_12_view_utilities.png`, `live_p451_12_view_utilities.png` | Mains in the alleys, a service to each home, hydrants; a test with nothing to measure says "not evaluated" | Run the takeoff with alleys as the service corridor; never show PASS on 0 of 0 | M |
| 3 | Parking shown as 0.00 and "No parking counted" though every home has a garage and guest stalls are counted elsewhere | `live_p468_17_dock_results.png`, `live_p468_23_tab_compliance.png` | Garage stalls plus guest stalls against the requirement | Count garage stalls per home in the townhome tabulation and pass them to Results and Compliance | S |
| 4 | Built area is 0 on Results, 82,560 / 119,828 sq ft in the budget, and an "upper bound" of 164,300 / 190,650 on the plan basis; home size is 2,400 or 2,064 sq ft depending on the screen | 468 and 451 text | One home size and one built area | One source for home size; Results shows homes × that size; label the upper bound as the zoning envelope | S |

### P1: clearly wrong in the picture, or blocks normal use

| # | Finding | Parcel and evidence | The owner would expect | Fix idea | Effort |
|---|---|---|---|---|---|
| 5 | Front walks that go nowhere. 451 south row: 0 of 9 reach a walk, with detached step blocks in the lawn. Mews rows on 451 and 468: rungs from door to the opposite wall, no walk along the mews. 2622 W Heiman: 0 of 14 on the north row and mews. | `live2_p451_3d_23_s_front_b.png`, `live2_p451_3d_04_topz_south.png`, `live_p468_3d_05_illus_top_zoom_se.png`, `w2622_topz_mews.png` | Every door's walk joins a common walk that reaches an alley or the street sidewalk, and the plan shows it | Lay one spine walk per row front (mews centre or along the fronts), tie each stoop to it, tie the spine to pavement; draw it in 2D | M to L (engine or app, one owner) |
| 6 | Garage aprons read as a sidewalk in the alley: sidewalk concrete, raised, continuous. Guest stalls on 451 are white triangles on a raised strip. | `live_p451_3d_32_walk_w_a.png`, `live2_p451_3d_61_tri_h.png`, `live_p468_3d_17_walk_n_a.png` | Aprons flush with the alley, clearly a driveway; guest stalls as striped stalls | Drape aprons on the alley surface with no lift, give them a driveway tone, clip to the door width; draw pockets as paved stalls with lines | S to M |
| 7 | Stoops are stacked or overlapping slabs; some are cut off from the door (451 south row, 2622 Townhome 13) | `live2_p451_3d_23_s_front_b.png`, `live_p468_3d_15_walk_s_c.png`, `loc2_w2622_3d_04_front_entry.png` | A landing at the door and the number of risers the height needs, ending on the walk | One stoop builder: landing, then risers computed from floor to walk height, anchored at both ends | M |
| 8 | Walks stand 8 to 12 in above the lawn with bare sides; alley and pad edges show vertical faces; one guest pad sits a foot below its alley behind a strip of lawn | `live_p468_3d_13_walk_s_a.png`, `live_p468_3d_14_walk_s_b.png`, `live_p451_3d_40_walk_se_a.png` | Walks, pavement and lawn meeting at one grade; a curb only where one is designed | Draw every ground surface from the one graded surface with a thin slab, and raise the lawn to the slab edge (shared with the grading slice) | M |
| 9 | No curb or gutter on any alley | every alley frame on both parcels | A curb or a clean flush edge, chosen on purpose | Alley edge type as a setting: flush ribbon or rolled curb | S to M |
| 10 | 14 of 58 floors on 451 are below the existing ground under them, cuts reach 6.0 ft, and the sheet reports 0 retaining walls; the south row sits at the foot of a rising yard | `live_p451_11_view_grading.png`, `sheet2_451_s_front.png` | Rows stepped with the hill, or walls shown and priced, and yards that fall away from doors | Set pads per row from the street or alley they enter from; report the walls the cut needs | L (engine) |
| 11 | 451 Ponder takes 48 to 49 s to its first plan every time: a 20 s cancel, then the fallback. A 500 in the console each time. | `live_p451_net.log`, `live2_p451_net.log` | A plan in the time 468 takes, or a stored plan | Send known-heavy parcels straight to the long path, or serve the stored plan (task 17) | S to M |
| 12 | An apartment plan is always drawn first and the townhome choice is hidden behind "Inspector" | `live_p468_02_layout_choice.png` | Choose the product before the engine runs, or see both at once | Put the Layout card above the drawing; remember the last product | M |
| 13 | Esc closes the planner without asking and loses the unsaved plan | L-3 journey log, `live2_p451_zz_after_esc.png` | Esc closes the overlay in front, nothing more | Esc only for street view, modals and Present; ask before closing with an unsaved plan | S |
| 14 | Street view can be dropped inside a home (4 of 16 accepted drops across both parcels) | `live_p451_3d_28_walk_n_a.png`, `live2_p451_3d_14_n_front_a.png`, `live_p468_3d_21_walk_w_a.png` | The person stands outside | Test the drop point against building footprints with a margin and move it to the nearest open ground | S |
| 15 | On 451 a parking pad lies across the end of the pond, and the pond shows no water, stone or planting on this rig | `live2_p451_3d_05_topz_west_pond.png` | Nothing paved in the pond; a pond that looks like one | Keep guest pockets out of the stormwater shape (engine); check the pond's finish on a machine with a graphics card | S to M |

### P2: rough

| # | Finding | Evidence | Fix idea | Effort |
|---|---|---|---|---|
| 16 | Height limit shown as 60 ft, 45 ft and blank | 468 text | One zoning source for all three panels | S |
| 17 | The Layout card's townhome count differs from the drawing: 52 then 58 (451), 44 then 32 (2622) | `live_p451_03_th_plan.png` | Show the drawn count once known; say "estimate" until then | S |
| 18 | Header compares townhomes with the apartment cap ("58 / 156 max") | same | Use the townhome figure (113) | S |
| 19 | Grading card says earthwork is not priced when the budget prices it; sitework differs by $15 to $22 between sheets | 468, 451 text | Read the card from the budget | S |
| 20 | Walk test passes at 7.9% and 8.5%; "0 steps found"; driveway grade measured for 1 of 58 and 0 of 40 homes; alley grade not evaluated | grading sheets | Test walks at 5%, count stoop steps, profile alleys and aprons | M |
| 21 | Three camera buttons fall back to the aerial on a townhome plan; Garage camera is nose to the door | `live_p468_3d_07_garage.png` | Aim them at the alley, a front and a garage from 25 ft back | S |
| 22 | The drawing gets a third of the screen; the title block covers the plan; bottom tabs open below the fold; Section opens the document package | `live_p451_03_th_plan.png` | Collapse the header strips; move the title block; open tab content in view | M |
| 23 | No townhome type, width or garage choice; "0 verified placements" for every home | `live_p468_20_building_unit_plans.png` | A townhome plan library by width, applied to a row | L |
| 24 | Guest pads are plain grey; one is cut off from its alley | `live2_p451_3d_04_topz_south.png` | Striped stalls joined to the alley | S |
| 25 | Documents takes nine views unasked and holds the page 9 s | 451 text | Take views when the deck is requested | S |

### P3: polish

| # | Finding | Evidence |
|---|---|---|
| 26 | A faint grey wedge in the sky in street view | `live2_p451_3d_61_tri_h.png` |
| 27 | Excel is not in the planner's Export menu; the workbook stores formulas with no results, so a previewer that does not calculate shows blanks | `live_p451_dl_*.xlsx` |
| 28 | Lawn drawn in two greens with hard straight edges | `live_p468_3d_11_aerial_zoom_c.png` |
| 29 | The working bar keeps counting beside a failure card | `p468_ex_2plan.png` |
| 30 | Console noise: 401s for a signed-out session, two WebGL warnings | net logs |

## Not done

- A third live townhome parcel: the live-run budget (4 runs after the throttle) went to 468 Ponder once and 451 Ponder twice.
- Product: Townhomes then Generate (it would have started another plan run).
- The pond's finish and anything else that depends on a graphics card.
- Whether the 20 s cancel on 451 Ponder happens with an idle engine.
