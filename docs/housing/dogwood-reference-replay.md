# Dogwood Craftsman reference replay

The Dogwood v8 review uses the original Landon frontage already in the
repository and the live v7 mesh with its two coordinated catalog floor plans.
It uses the shared aperture workflow from Harpeth and Lockwood, with a
separate profile for the double-hung sash construction. Visible
grids are interpreted from the reference image. They are not a builder's
hardware or glazing specification.

- Four street windows have 56 individual panes. The west upper opening is
  one double-hung unit, and the other three openings have two units each.
  The v8 upstairs locations and widths come from the revised catalog plan.
- The recessed entry now has a solid curved stone arch with full-depth
  masonry piers, a covered landing and gabled overhang. The two garage
  thresholds stay independent and in their original locations.
- The two main front gables have actual ivory timber trusses, rakes and
  returned soffits. A low transverse connector replaces the old third peak.
  Both connector slopes are clipped to the adjacent roofs at shared valley
  edges. The visible set-back peak is modeled as a coordinated overlay.
  Hidden structure and dimensions are not inferred from the image.
- A driveway and planting are illustrative parts of the daylight preview,
  not parcel grading, building geometry or lot-fit inputs.

## Replay

Run from the repository root. `REVIEW` needs the original `mj01-v7.glb`
asset and a JSON serialization of `DOGWOOD_REFERENCE_PLAN`. Export the
matching model provenance with
`vite-node scripts/housing-preview/portfolio/exportCoordinatedGeometry.ts REVIEW/coord.json --dogwood-reference`.

```sh
base=scripts/housing-preview/portfolio
blender -b --python-exit-code 1 --python "$base/replay_dogwood_reference.py" -- "$base/dogwood_reference_profile.json" REVIEW/mj01-v7.glb REVIEW/plan.json REVIEW/mj01-v8.glb REVIEW/coord.json
blender -b --python-exit-code 1 --python "$base/verify_dogwood_reference.py" -- REVIEW/mj01-v7.glb REVIEW/plan.json public/home-designs/middle-tennessee/edited-reference/full/mj01.webp REVIEW/mj01-v8.glb
blender -b --python-exit-code 1 --python "$base/render_dogwood_reference.py" -- REVIEW
```

The verifier reimports the GLB to check individual pane identities, adjacent
edges on both sides of 26 roof and canopy joints, entry cover at nine
stations, and unchanged positions for all untouched meshes. The separate
catalog probe checks all 19 openings on both floors. The v8 model is the current catalog default. Revision 7 remains available for saved placements.

## Set-back peak and plan-first opening coordination

The additional left peak is now rebuilt by a signed-height overlay on the
existing roof. Where the new planes are higher, the lower exposed roof is
cut away. The generator records the surviving and new shared seams. The
set-back peak reflects the visible reference silhouette, not measured
construction dimensions. The concept ridge rises to about 31.85 ft; the
v8 placement height is conservatively screened at 31.90 ft. The archived
v7 placement keeps its 30.05 ft envelope.

The street-window profile describes vertical styling and pane grids. The
revised v8 plan defines the three upstairs street openings and leaves the
original v7 catalog revision available. The garage-side opening was moved
2.925 ft right onto its gable centerline, 0.025 ft from the garage-pair
center. The left and center windows kept their bay centerlines and were
narrowed to match the reference proportions. No rooms, wall footprints,
garage thresholds or other openings changed.

For each modeled double-hung unit, the upper and lower sash have separate
frames and four panes each. Left/center/right upstairs have 2/4/4 sashes
and 8/16/16 panes. The materials follow the brick wing faces and their
bonded corners, the center limestone bay and its short returns, and the
shake-clad set-back peak. The verifier checks corner pieces from both
directions and the first-hit finish at named façade stations.

Optional IFC4 exterior coordination export (requires IfcOpenShell). The
aperture schedule is the Dogwood-only catalog probe schedule, with the
candidate revision and GLB digest. To export the candidate schedule without
activating it in the catalog, run:

```sh
vite-node scripts/housing-preview/portfolio/exportApertureReview.ts REVIEW/aperture-schedule.json --candidate mj01 8 REVIEW/mj01-v8.glb
```
 The IFC links 15 window elements and
four door elements to measured openings in their host walls. The roof,
exterior walls and other modeled exterior mesh are exported. It is not
an interior, MEP, or construction-document BIM.

```sh
blender -b --python-exit-code 1 --python "$base/extract_dogwood_bim_mesh.py" -- REVIEW/mj01-v8.glb REVIEW/ifc-mesh.json
python "$base/export_dogwood_ifc.py" REVIEW/ifc-mesh.json REVIEW/aperture-schedule.json REVIEW/mj01-v8.reference.json REVIEW/Dogwood_Exterior_Coordination.ifc
```

The shared plan diagram draws the street at the bottom of both floors,
with the same left/right order as the street elevation. This is a view
transform only and does not alter dimensions, opening locations, or BIM
coordinates. Text is drawn upright outside the geometry transform.

Street-window assemblies have recessed nonmetallic clear glass with glTF
transmission and index of refraction, separate sash and pane geometry, and
modeled jambs, seals, and sills. The GLB includes shallow staged interiors
for see-through depth. IFC excludes that dressing but retains the window
assembly and rough opening. Verification checks that the exact GLB keeps
the pane counts and has transmissive glazing and visible depth behind it.
