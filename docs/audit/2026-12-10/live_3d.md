# Slice L4: live site, 3D visual defect catalogue

Audit date 2026-12-10. Read-only: nothing saved, no sign-in, no source edits.

## What was looked at

| # | Plan | Type | Where it ran | Cameras |
|---|---|---|---|---|
| P1 | 1023 21st Ave N (fid 553602) | Multifamily, one 6-story podium building, 310 homes | **Live site** | Aerial, Top, Driveway crossing, Pool deck, both looks, Plan lines on/off, 6 street-view stops x 5 frames, Grading tab |
| P2 | 451 Ponder Pl (fid 659512) | Multifamily, 3 buildings, surface parking | **Live site** | Aerial, Top, Public street, Site drive, Front entry, both looks, 6 street-view stops, Grading tab |
| P3 | 468 Ponder Pl (fid 659461) | Townhomes (mews), 40 homes | **Live site** (Neighborhood layout chosen) | Aerial, Top, Front entry, Garage, both looks, 5 street-view stops, Grading tab |
| P4 | 2601 Osage St (fid 488157) | Single-family subdivision, 24 lots, new street | Local build, live plan data | Aerial, Top, Public street, Front entry, both looks, 5 street-view stops |
| P5 | 4701 Bowfield Dr (fid 682644) | Single-family subdivision, 35 lots | Local build, live plan data | Aerial and Top only, Review look |
| P6 | 5525 Mt View Rd (fid 660125) | Multifamily, surface parking | Local build, live plan data | Aerial and Top only, Review look |
| P7 | 2400 W Heiman St (fid 550510) | Single-family, 10 lots | Local build, live plan data | Aerial and Top only, Review look |

Limits to keep in mind:

- **Live runs were cut to one scripted pass per parcel** (9-minute cap, owner was on the site). So the street-view stops were picked by script from the Top view, not by walking to each defect. Counts below are "instances seen in this camera set", not a full count of the plan.
- **Build.** The three live runs show build `fc80692` (2026-12-10 04:45 UTC) in the page header. That build has #492 (ground falls away from buildings). It **predates #495 and #496**. The local runs used the working tree at that time (main plus #492) with plan data captured from the live site on 12-09. So **every screenshot in this section predates #496** (near plane fitted to the camera); see "After #496" at the end for the re-check.
- **Software rendering.** This sandbox has no graphics card. Shadows, anti-aliasing and texture filtering are reduced, and Illustrated walk frames took 4-13 s each. Soft shadow edges, coarse tree leaves and aliasing are not reported. The Review-look ground striping (class k) is the one finding that could look different on a real card; it is marked.
- **Flicker.** Two frames of the same still aerial, 1 s apart, were pixel-identical on P1, P2, P3 and P4 (0 pixels differ). The torn patches described below are fixed tears, not frame-to-frame flicker. Flicker while the camera moves was not tested.
- Mapbox is blocked here, so the 2D map behind the plan was blank. Not a defect.

All files are under `/tmp/claude-0/s/875832778877/scratchpad/audit/live_3d/`. `sheets/` holds four-up contact sheets, `crops/` holds full-resolution close-ups. Prefix `live_` = live site, `loc_`/`q_` = local build with live plan data.

## Count of defects seen, by class and plan

| Class | P1 MF podium (live) | P2 MF garden (live) | P3 townhomes (live) | P4 subdivision (local) | P5-P7 (aerial/top only) |
|---|---|---|---|---|---|
| a. Curb/gutter missing or broken | 5 | 3 | 4 | 3 | not walked |
| b. Street/drive lumpy, stitched or stepped | 2 | 1 | 2 | 2 | not walked |
| c. Sidewalk not on grade, floating, buried, stepped | 4 | 3 | 3 | 3 | not walked |
| d. Stoop/steps/landing not meeting a walk | 0 (no stoops) | 3 of 3 doors | 1 of 1 entry viewed | 1 of 1 entry viewed | not walked |
| e. Edges that do not meet (gaps, seams, overlaps) | 4 | 2 | 2 | 3 | P5: 6+ black cracks in the ground |
| f. Ground poking through paving | 2 streets | 2 | 1 | see k | P6: 0, P5/P7: see k |
| g. Buildings sunk or floating | 0 | 0 | 0 | 0 | 0 seen from the air |
| h. Site not meeting the surrounding ground / street | 2 | 1 | 0 | 1 | P6: 1 |
| i. Pond, walls, trees, cars, fences misplaced | 1 | 0 | 0 | 2 | 0 |
| j. In 2D but different or missing in 3D | 2 | 0 | 0 | 2 | P5/P7: 1 each |
| k. Texture/material/drawing problems | 3 | 1 | 1 | 3 | P5/P7: 2 each |
| **Total seen** | **25** | **16** | **14** | **20** | |

Which classes are everywhere: **a, c, e and k showed on every plan that was walked. b and f on all four. d on every plan that has doors at grade.** Rare: g (none seen) and i.

**Three worst plans:** 1023 21st Ave N (the whole street frontage is built twice), 2601 Osage St (new street enters in a trench under a raised public sidewalk; ground striping in Review), 468 Ponder Pl townhomes (double curbs, curb pieces lying in the street, a step across the alley paving).

## Ranked defect classes

### P0: visible in most plans at first glance

**1. The street frontage is drawn twice, with an extra strip of asphalt between two sidewalks (classes a, c, e, j).**
Along both public streets at 1023 21st Ave N, walking from the building out you cross: the site's white walk, a blue strip, a grass strip, a curb and gutter, **a 6-ft ribbon of asphalt**, another curb, a tan public sidewalk, a grass verge, a third curb, then the street. At 468 Ponder the same pattern shows as **two parallel curbs about 2 ft apart**. The site's own frontage improvements and the mapped public street's sidewalk and verge are both drawn, side by side, at slightly different heights.
- `crops/live_mf602_walk0_east_frontage.jpg` (P1, south frontage facing east)
- `crops/live_mf602_walk0_west_curb.jpg` (P1, same spot facing west: twisted gutter, three curb lines)
- `crops/live_468th_frontage_double_curb_blue_strip.jpg` (P3)
- Built site: one section only. Street, gutter, 6-in curb, verge, one sidewalk, lawn. Nothing paved between the walk and the curb.

**2. A blue strip runs beside the sidewalks, in both looks, with Plan lines off (classes j, k).**
In Review it is a solid blue band around the whole frontage (P1 aerial and top) and across the driveway. In Illustrated it is a bluish translucent strip on one or both sides of the walk (P1, P3, P4). It is not the parcel line: turning Plan lines on adds a separate dark line and a "Parcel" legend. The owner asked for no blue in the 3D view on 12-09; this strip is still there.
- `crops/live_mf602_review_driveway_blue_band.jpg` (P1, Review, Driveway crossing: band crosses the driveway with wavy edges)
- `crops/live_468th_frontage_curb_fragments.jpg` (P3, blue strip on both sides of the walk)
- `sheets/live_mf602_review.jpg` (P1, Review aerial and top)
- Built site: nothing there. Lawn or verge beside the walk.

**3. Grass comes through the public sidewalks and street edges (class f, c).**
From above, the walk and verge along every mapped public street are torn into ragged green patches (P1 both streets, P2 both street edges, P3 along the curve). The parking lot edge at P2 has the same green notches. The patches do not flicker; the sidewalk surface dips under the terrain in places.
- `crops/loc2_mf602_top_se.png`, `crops/loc2_mf602_top_nw.png` (P1 Top; same on live: `live_mf602_review_top.png`)
- `sheets/live_451_a.jpg` top-left (P2 Top)
- `live_468th_rendering_top.png` (P3, walk along the south curve)
- Built site: a continuous sidewalk and curb with a clean edge.

**4. Curbs are broken, doubled, kinked or left lying in the street (class a, e).**
- Curb runs straight through the corner crossing with the sidewalk slab laid over it; no ramp, no curb cut: `crops/live_mf602_corner_curb_through_crossing.jpg` (P1, NE corner).
- Curb ends overlap at different heights at the corner: `crops/live_mf602_corner_overlapping_curbs.jpg` (P1).
- Curb kinks in plan and stands on a strip of bare red soil above the lawn: `crops/live_mf602_walk0_south_curb.jpg` (P1).
- Curb pieces lie diagonally in the roadway, detached from the curb line: `crops/live_468th_frontage_curb_fragments.jpg` (P3).
- Where a site drive meets the public street there are no curb returns, only a straight seam: `sheets/live_451_walk3.jpg` (P2).
- The mews alleys and drives have **no curb or gutter at all**; asphalt meets lawn at a bare edge: `crops/live_468th_alley_step_no_curb.jpg` (P3).
- Curbs tangle where the new street meets the public street: `crops/loc_osage_entrance_curb_tangle_walk_bridge.jpg` (P4).
- Built site: one continuous 6-in curb with a gutter pan, radius returns at every drive and street mouth, a depressed curb at driveways, ramps at crossings.

**5. In the Review look, subdivision ground is striped and washed out (class k). Predates #496; may differ on a real graphics card.**
On every single-family plan (P4, P5, P7) the Top view in Review is a mosaic of pale and green triangles over the whole scene, and the aerial is a flat pale wash with the site barely readable. Multifamily plans (P1, P2, P3, P6) did not show it; they are smaller scenes. The Illustrated look on the same plan (P4) was clean. Black jagged cracks also show in the ground of P5 and P4 in Review.
- `crops/loc_bowfield_review_top_striping.jpg`, `crops/loc_bowfield_review_aerial_pale_cracks.jpg` (P5)
- `crops/loc_osage_review_top_striping.jpg` (P4)
- Built-site equivalent: a plain green ground with the streets and lots readable.

### P1: visible on a walk-through

**6. The new street enters in a trench, and the public sidewalk is carried across its mouth as a raised band (classes b, c, h).** P4, 2601 Osage St, at the site entrance. Standing in the street mouth, the public sidewalk passes at about eye level on top of a dark wall on both sides, and a white walk band runs straight across the entrance above the road. The new street's smooth dark asphalt meets the public street's lighter cracked asphalt on a hard line.
- `crops/loc_osage_entrance_curb_tangle_walk_bridge.jpg`, `crops/loc_osage_entrance_walk_on_wall.jpg`, `sheets/loc_osage_walk0.jpg`
- Built site: the street meets the public street at its gutter line, the sidewalk drops to the street on ramps at a crosswalk, and the two pavements match.
- **Confirmed on the live site** after #496 (13:27 UTC run): `sheets/live_osage_walk0.jpg`, `crops/live_osage_entrance_north_after496.jpg`. Same frames as the local build.

**7. Doors have a landing but no walk (class d).** At 451 Ponder Pl all 3 building entries show a concrete landing that stops in the lawn, drawn as two slabs at different heights with a dark gap under the edge. The app says so itself ("Door landing only, no continuous route shown"; Grading tab: "Protected modeled door-to-frontage walks: 0 of 3 connected"). No walk runs along any building face to the parking.
- `crops/live_451_door_landing_floating.jpg`
- Built site: a walk from each door to the parking and to the street sidewalk, flush with the landing.

**8. Townhome stoop steps are stacked slabs, each shifted sideways (class d).** At 468 Ponder Pl (Townhome 17) the front walk, two steps and the landing are four separate slabs, each offset from the one below, so the stair walks diagonally toward the door. They do reach the door and the walk. Only one entry was viewed.
- `crops/live_468th_stoop_steps.jpg`
- Built site: one straight flight the width of the landing, in line with the door and the front walk.

**9. A step runs across the alley paving (class b).** At 468 Ponder Pl one piece of alley asphalt stands a few inches above the next, with a dark vertical face across the drive. The Grading tab does not catch it: "Street grade: not evaluated, no designed street profile" on all three live plans, so drives and alleys are never checked.
- `crops/live_468th_alley_step_no_curb.jpg`
- Built site: one continuous paved surface.

**10. Sidewalk ends and wedges (class c, e).** At the 451 Ponder Pl entrance a walk sits in a grass island and tapers to a point, and slab ends stack like steps where walk and curb pieces overlap. At 1023 21st Ave N the west-side walk is drawn at two levels with a brick strip between.
- `crops/live_451_entrance_walk_wedge.jpg`, `crops/live_451_entrance_stacked_slabs.jpg`, `sheets/live_mf602_walk3.jpg`
- Built site: walks of constant width that end at a door, a crossing or another walk.

**11. Two different asphalts (class k).** Site drives and new streets are smooth dark charcoal; mapped public streets are lighter, textured and cracked. They meet on a hard line with no apron (P2, P3, P4). In Review at P1 the north street is mottled with a visible block seam while the east and south streets carry a square tile pattern.
- `sheets/live_451_walk3.jpg`, `sheets/live_mf602_review.jpg` top-right
- Built site: one pavement material per street class, with a concrete apron or a saw-cut joint where they meet.

### P2: occasional

**12. Neighbouring paved lot drawn as an asphalt hill (class h, b).** West of 1023 21st Ave N the next-door parking area is one big asphalt surface draped over the slope, with a dark scribbled shadow line on it. `sheets/live_mf602_walk3.jpg` bottom row.

**13. The courtyard is programmed but cannot be reached (class i).** 1023 21st Ave N: pool, fence, loungers, two grill pergolas and a dog run are in place and at one level (pool pad 445.2 ft, matching the Grading tab). But the court is all lawn with no paths, the building shows no doors onto it, and all four sides are a blank one-story grey wall. `sheets/live_mf602_walk2.jpg`, `crops/live_mf602_pool.jpg`.

**14. Orange lot outlines in 3D, and the Front entry camera lands on an empty lot (class j).** On subdivisions with unassigned lots (P4: 7, P5: 35, P7: 5) the pad outline is drawn as an orange line on the ground in both looks. At P4 "Front entry" reported "House 20: 99% visible, 99% in frame" while the frame showed lawn, an orange outline, a fence and a wall, and no house. `sheets/loc_osage_a.jpg` bottom row.

**15. Street-view stop inside a tree (class i).** At the P4 entrance the walker stood inside a tree canopy that hangs to eye level over the street mouth. `sheets/loc_osage_walk0.jpg` top-left.

**16. Camera presets fall back to the aerial.** "Public street" and "Site drive" returned the aerial ("fallback" in the label) on P1 and P3. They worked on P2 and P4.

### P3: polish

**17. Toolbar overlaps.** In Illustrated at 1600 px wide the "Buildings A B" chip covers the end of the toolbar and hides "Present" (P1, P2). With the Inspector open the display-mode select is clipped to "strated" and "Present" wraps to a second row (P3).

**18. Pond is a flat blue shape in Review** (P3, P5). By design after #491; listed so nobody reports it again.

## Grading tab against the 3D

| Plan | Grading tab says | 3D shows / 3D's Grade evidence says | Agree? |
|---|---|---|---|
| P1 | "One graded surface: 2D plan ✓, 3D model ✓" | same revision fa40af98 | claims to agree |
| P1 | Steps in walks and sidewalks: **198 found**. Cross-slope **61.3%** steepest. Running grade 17.8% steepest | Grade evidence in the 3D: frontage sidewalks "8.5% running, **0.0% cross, no modeled steps**" | **No.** Two panels on one revision give opposite answers. The street view matches the Grading tab: stepped, doubled walks. |
| P1 | Disturbed 4.65 ac on a 2.88 ac site; 1.73 ac graded off the property; 24,132 CY export | Frontage section drawn past the property line on both streets | Consistent, and it is the same defect as finding 1 |
| P1 | Apartments FF 445.2 ft, pool deck 445.2 ft, 20 walls, tallest 6.3 ft | Pool at court level; brick walls along the west base | Agree |
| P2 | Door-to-frontage walks 0 of 3 connected | Landing slabs only | Agree (both report the defect) |
| P2 | Steps in walks: 0 found. Cross-slope 0.2% pass | Stacked slab ends and a tapering walk at the entrance | **No**, the check misses them |
| P3 | Steps: 0 found. Cross-slope 0.2% pass. Running 8.5% | Double curbs, curb pieces in the street, wavy frontage walk | **No** for curbs: the tab has no curb check at all |
| P1, P2, P3 | Street grade: **not evaluated**, no designed street profile. Driveway grade not evaluated on P2 and P3 | Step across the P3 alley; drive/street seams | Drives, alleys and parking courts are never checked |

Spot elevations could only be compared where the 3D labels them (pads). Contours are not drawn in the 3D, so contour-by-contour comparison was not possible from the screen.

## Other things noted in passing

- Engine calls returned 401 on `site_plans` and `fn_list_mf_candidates` in all three live runs (signed-out trial). One 500 on `fn_generate_mf_site_plan_v2_app` at 451 Ponder Pl, **possibly audit load**; the plan still arrived.
- Time to plan ready on the live site: 28 s (P1), 77 s (P2), 78 s + 16 s for the townhome option (P3). 3D ready 7-16 s after that. First attempt at P1 under audit load took 219 s (possibly audit load).

## After #496 (live re-check, 2601 Osage St, 13:27 UTC, build with #492, #495, #496)

- **Triangle striping in the Review Top view: gone.** `crops/live_osage_review_top_after496.jpg` against `crops/loc_osage_review_top_striping.jpg`.
- **Still wrong in Review:** the Top view now shows large pale blocks over the green ground with saw-tooth edges (beside the site and across the neighbouring blocks), and **the Review aerial is still a flat pale wash** with the ground unreadable. `crops/live_osage_review_aerial_after496.jpg`. So finding 5 is half fixed: speckle gone, pale layer remains. Could differ on a real graphics card; worth one look on the owner's machine.
- Illustrated aerial and Top are clean, as before.
- The entrance trench (finding 6), the blue strip beside the walks, the two asphalts and the tree at eye level are all unchanged on the live site.
- Plan ready took 179 s in this run (engine gate from #495 was queuing other audit runs; expected). "Front entry" and "Garage" buttons were not offered on the live plan, though the local build offered them for the same parcel.
- The run hit the 9-minute cap before the Grading tab, so there is no Grading-tab comparison for a subdivision.
- Only one of the two allowed extra live runs was used. 2400 W Heiman, Bowfield and Mt View remain aerial/top only, local build, before #496.

Screenshots that predate #496 (and #495): everything prefixed `live_mf602`, `live_451`, `live_468th`, `loc_`, `loc2_`, `q_`. After: `live_osage_*`.
