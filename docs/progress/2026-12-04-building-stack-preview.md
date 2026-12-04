# Building Stack preview

Enable in a local or preview build with `buildingStack=1` in the URL. Open an apartment scheme in Site Planner and choose **Building stack** beside Section. The switch only reveals a review view. It does not save a scheme, apply an underwriting alternate, or update parcel data.

- **Stack** uses the active DrawingScene and shows individually selectable stories, with deck colors for garage versus residential and a display-only separation control.
- **Floor plan** uses the active parking facility and generated stand-alone residential test fit. Select a stall or unit in the rail or plan. No fixtures or furniture appear in the expanded room plan. For wrap schemes, parking that is not a lower story in the selected residential building stays in a separate garage group.
- **Section** is a relative building elevation diagram. It does not simulate grade or model a transfer structure.
- **Export view** downloads the active stack, parking or residential plate, or section SVG with the scheme revision. It does not export a dedicated apartment drawing sheet.

The facility now emits bounded stall footprints using ground-scaled module dimensions. The module count cannot exceed the garage claim across levels. The preview lists engine claims, drawn modules, and graph links separately. The access overlay highlights modeled graph relationships, not a verified vehicle trajectory. Underwriting supply policy is unchanged.

Local fixture QA: 1710 Meharry retains 52 surface stalls with no garage. 535 Main shows separate garage floors and selectable stall modules. The podium regression fixture verifies grade-level portal association, bounded garage modules and floor ordering. Before enabling by default, validate a real podium candidate with a full surveyed access path, solve garage obstructions and maneuvering, and add actual level-specific apartment and core geometry. No Meharry podium alternate, code signoff, or resident route is implied by the preview.

## Connected parking layout update

The gated stack now searches two garage orientations and several aisle placements in ground feet. It only places a stall when its full rectangle and local aisle segment fit the slab. Cross aisles reserve their own width before striping. The reported drawn count excludes disconnected rows. When available and reconciled, the engine allocation by level is shown beside the drawn count. The concept still uses the inferred garage slab and excludes no unmodeled structural or pedestrian obstructions.

Chromium replay of saved concepts:

| Parcel | P1 drawn / reported | B1 drawn / reported | Before |
|---|---:|---:|---:|
| 1515 5th Ave N | 273 / 273 | 365 / 365 | 76 / 76 drawn by level |
| 2700 Charlotte Ave | 62 / 162 | 62 / 216 | 26 / 26 drawn by level |

The browser counts matched the geometry. Floor isolation also passed. The new view intentionally does not feed generated garage modules into underwriting or show an invented ramp as a connection. The saved records lacked portal and ramp geometry suitable for replay, so road and basement access remain unresolved. These are drawn concept modules, not confirmed operating supply.

## Shared context and 3D garage review

With `buildingStack=1`, garage review uses one revision-keyed facility in Site Planner. Mapped frontage comes from the current parcel context, and a superseded candidate does not borrow frontage from a different compiled context. The curb marker is on the mapped frontage contact with the drawn driveway. The graph does not treat a disconnected driveway polygon as part of that connection. Dashed access graphics are diagnostics, not swept paths.

- From a garage floor in **Building Stack**, choose **Show this level in 3D**. The main renderer overlays the same slab, stalls, aisles, frontage and recorded access geometry at relative garage elevation.
- In **Garage review** in 3D, select a floor and use **Open same level in Building Stack**. The floor, stall count and missing-access status follow the active scheme. No garage analysis runs on unopened previews.
- The seed adapter accepts authored ramp centerlines and floor-specific column, wall, core and pedestrian reservations in the garage payload. The review tests the ramp corridor against both slabs, reserves its footprint on both levels and checks both aisle joins. Layout estimates do not replace counted underwriting supply. Rejected and missing ramp geometry does not produce a usable inter-level route.
- The saved fixtures do not author full pedestrian links to a unit or verified garage ramps. The review reports those gaps and suppresses the legacy illustrative ramps in the gated 3D path.

Local Chromium fixture QA at **535 Main** selected P2 in Building Stack, rendered the same 119 drawn stalls in the 3D review with a compiled context ID, then switched to P1 in 3D and reopened P1 in Building Stack. The browser reported no page errors. Separate tests cover accepted/rejected authored ramp corridors, reserved space and shared overlay elevations.

## Resident circulation

The same revision now carries authored resident circulation through Building Stack and the 3D garage review. A source may supply `resident_routes` on the parking payload or on an explicit garage, with the garage floor index, destination structure ID and physical story, an explicit shared-grade-datum marker, and any known door, walk, core shaft and landings, corridor, or unit-door geometry in EPSG:2274. The adapter does not generate omitted segments. An authored route change also changes the plan revision so stale overlays and selections do not cross schemes.

The review traces the garage walk to the recorded core, validates both landings against the shaft and floor geometry, then traces the recorded corridor to the recorded unit door. It checks garage lines against slab voids, walls, columns and drawn stalls, and highlights the first known break. The 2D arrival control takes the user to the destination story. The 3D overlay shows the same walk, recorded landings and corridor. It does not imply that a stall connects to the garage pedestrian door, that the core is an approved means of egress, or that unmodeled residential interiors are verified.

Saved podium and wrap concepts without authored circulation still show the unresolved state. Complete and interrupted cases are exercised with explicit test geometry, separate from operational or underwriting counts.

### West End Residential source check

The printed PG 13 of Nashville's 2018SP-070-001 preliminary filing shows apartments along the south edge of a split-level parking podium. The west parking area and south corridor are annotated +527 ft. The east parking area is annotated +532 ft. A door at the west side of the central vestibule connects to the south liner. The source is [the Metro plan set, PDF page 20](https://maps.nashville.gov/sp/2018/2018SP-070/SP_2018SP-070.pdf#page=20).

The regression fixture traces a limited route of approximately 52 ft from that pedestrian door past the core to a drawn, unnumbered apartment threshold. It is measured from the publication's 24-ft dimension and replayed in a local frame zeroed at the selected +527 ft plane. The route requires no lift or stair. The shared overlay produces its garage walk and residential corridor without drawing a core transfer. A counter-test changes the destination to a higher story and confirms a same-level route is refused.

The fixture is not a surveyed or as-built placement. It does not include the +532 ft slab, any vehicular connection between datums, parking capacity, the route to the tower, or an egress or accessibility determination. Nothing is applied to the saved Meharry, 535 Main or 1515 5th Ave N concepts.

## Coordinated split view

The existing preview entry opens an ordered floor rail, an exploded stack and the selected floor plan on wide screens. Compact screens use Stack, Floor plan and Section controls with the same selected level. The rail supports arrows, Home and End. The split can be resized or expanded to focus on the plan. Active slabs have a stronger profile and show the detail for that floor. Other levels are ghosted for orientation. The floor spacing control affects only the view, and the elevation diagram preserves the original relative heights.

Parking keeps the same revision-keyed facility and floor IDs for the existing planner and 3D handoff. The selected floor reports drawn and reported stalls separately and carries the same count and diagnostic into the elevation diagram and the SVG exhibit. Vehicle routes and resident routes can be shown independently. The apartment close-up shows room names and no furniture. Concept plates are marked representative, and a missing layout is not implied by a room label. The exhibit includes both drawings, date, revision, and the applicable route and count notes. It is not an underwriting input.

| Replay | Result |
|---|---|
| 1710 Meharry Blvd | Saved surface-only regression retains 52 drawn stalls and lists no garage level. |
| 1515 5th Ave N | Browser replay confirmed 273 drawn on P1 and 365 on B1. P1 still reports that the garage portal is not modeled. Verified dual panes at 1440 and 1280 px, a shared selection across tabs at 390 px, and the SVG download. |
| 535 Main St | Saved seed-1 preview replay selected P2 and confirmed 119 drawn stalls. The separately archived seed-2 response is a different layout. |
| 2700 Charlotte Ave | Browser replay confirmed 62 drawn on each deck. B1 SVG retained its 216 reported comparator. The scheme totals are 124 drawn and 378 reported. |
| West End Residential | Replay retained the separately labeled +527 ft and +532 ft decks and showed a 5 ft difference in the relative elevation diagram. The recorded West same-level resident arrival was available. No vehicle link between the two decks was added. |

Focused regression run passed 173 tests across the workspace, scene, garage facilities and view. The Vite production bundle built. Browser checks rendered the planner component against replay data, not the live deployment or the full 3D round trip.

Keep the existing preview flag. Remaining release gates are actual story-specific geometry on unavailable floors, a sourced complete street-to-aisle and unit-door example, a live 3D round trip on the supported types, reference-device p95/frame profiling and moderated usability review. A layout with unknown or partial access is still reviewable, but its stall count is not operating supply.

The readability pass labels the selected slab in the drawing itself and keeps its plan facing the same direction as the stack, including when viewed from the opposite side. The exploded stack shows the floor outline rather than duplicating the stall striping from the plan. Display spacing emphasizes the apartment stories without pulling halves of a documented split deck apart by a fictitious story. The underlying levels, counts, route evidence and flags are unchanged.

### Apartment interiors and vertical circulation

A floor plan now draws the fitted apartment partitions and entry openings in their own modules, highlights the hallway network, and marks the concept core footprints. Selecting a unit highlights its location on the stack and opens a labeled room plan without furniture. The in-place walls use the same validated fit and transform as the unit close-up. Unfitted outlines still do not claim to contain a room plan.

Dashed purple guides show where concept residential core reservations align through the representative apartment stack, only between residential levels. A documented and geometry-checked elevator or stair route is separate. It carries the recorded core footprint and landing markers on the affected plans and a solid line between the recorded levels in the stack. Layouts without an authored garage connection say so. A reservation is not a stair or elevator design, and a demonstrated connection is not an accessibility or egress sign-off.

### Inside corners and wing junctions

The shared apartment floorplate algorithm no longer consumes full exterior tips with automatic core strips. It reserves corners alongside hallway junctions for conceptual vertical cores or service rooms when a joining wing removes their window frontage. The junction keeps the full modeled corridor width open. If there are too few junction core reservations, the fallback sits inboard of an exterior bay. The layout revisits leftover daylit intervals for smaller units and can expand an adjacent unit into a small remainder. Service areas and cores propagate to the sheet, site canvas and building stack. These are reservations; the program within an individual core and actual egress are not validated by this placement rule.

### Grouped elevator bank and separated stair reservations

The shared floorplate generator now aims for two separated stair reservations on the example, favors junction pockets for them, and places at most one grouped elevator bank. Other buried pockets stay available for service and mechanical uses. Inboard reservations are a fallback when a wing has no suitable junction. This is a concept heuristic, not an occupancy-based stair count, elevator sizing result, exit-distance test, or egress sign-off. Authored circulation continues to show its actual supplied geometry.

This rule currently runs in the shared client-side floorplate generator used by the site plan, stack, unit study, and sheet. It is not yet an input or output of the compiled Planner Context service and has not been written to Supabase precedent/training data. A future compiled rule should carry building-specific circulation targets and evidence, rather than encode two stairs as a universal constraint.

### Service area reduction

Unused inside pockets no longer become automatic service rooms. The shared concept floorplate can reserve one compact service allowance (at most 7.2 square meters) where a pocket is accessible from the modeled hallway. A directly adjacent unit can show a small optional expansion without modifying the existing window wall, room fit, or reported unit area. Other space stays unassigned. Browser replay of the same 1515 5th Ave N floorplate reduced nine marked service pockets to one 78 square foot allowance and added two optional unit expansions, while retaining the two stair reservations and single grouped elevator bank. This is not an MEP area estimate or a change to the underwriting inputs.

### Recovery and underwriting handoff

Nearly square courtyard links now orient along the corridors they join, rather than treating both window banks as interior. At 1515 5th Ave N the typical plate gains four module footprints and four complete room fits (53 to 57); the hall now connects both arms. A shared typical-floor takeoff supplies a revision-scoped, opt-in underwriting case using only room-fit modules, repeated on residential stories. Unfitted outlines, annexes and parking decks are excluded. The case cannot raise the active site-program unit count or override a lower financing-engine cap, and does not change the base scheme. The drawing views use the same residential-floor definition and physical dimensions. The stack is enabled by default for apartment plans; `buildingStack=0` can disable it.

### Compiled Planner Context connection

The apartment floorplate now consumes the existing `solver_brief.unit_program` hallway width and stair-reservation dimensions from the exact compiled snapshot associated with the plan. The active context is reused when it matches. Saved schemes can read their original snapshot via the existing, parcel-verified brief endpoint. Missing, invalid, or mismatched inputs fall back to labeled concept defaults. The same brief flows through the 2D canvas, building stack, unit room fit, sheets and the opt-in underwriting case. The fitted pricing and assumptions keys also include the brief so a changed basis cannot reuse old economics. The base scheme, authored garage route, reported counts and published training set are unchanged.

Read-only database inspection confirmed a 5.75 ft hallway allowance and 12 ft × 25 ft core allowance in saved 1515 5th Ave N briefs. Browser replay with one of those inputs showed the 5.75 ft hall, 58 room-fit outlines on the example floor, two stair reservations and one elevator bank. No migration was needed. The current test fit does not infer stair count/capacity, peak elevator demand, or code compliance from these dimensions.
