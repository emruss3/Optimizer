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
