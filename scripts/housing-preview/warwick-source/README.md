# Warwick source-first intake

This is the generating module, not an export patcher. It accepts the original three Warwick listing JPGs and a reviewed source annotation profile. The profile records source-pixel outlines, registration marks, glazing extents and roof landmarks. These are manual, source-specific annotations. The module does not pretend to recognize arbitrary houses or infer measured dimensions from a perspective photo.

## Run

Required: Python 3.10+ and Blender 4.3+ on PATH. From the repository root (or replace the script prefix with the path to this directory):

```sh
python scripts/housing-preview/warwick-source/intake.py --inputs Inputs/*.jpg --out New_Run --render
python scripts/housing-preview/warwick-source/test_intake.py Inputs
```

Choose a new output directory. Do not supply an older model, drawing, or output schedule. Inputs are matched by source hash and order does not matter. Omit `--render` to generate and verify plans and model without the render.

## Where to tune

- Inspect pixel marks in `warwick-source-annotations.json`. The garage-side eave and the full dormer face determine enclosing dormer span. Glazing bounds are a separate mark. `intake.py` turns those into a full dormer face, window bank, end cheeks, apron and hood dimensions before geometry generation.
- The two lower window bays have independent projection depths in the coordination rules. The solids, window positions, caps, side returns and plan outlines all use that same schedule. The pop-outs do not expand occupied floor area.
- `intake.py` builds the canonical geometry and both plan drawings. `model.py` compiles that geometry into a new GLB. `verify.py` reimports it and checks all 33 openings, both bay projections, the dormer glass dimensions, roof peaks, and the common stair. `render_warwick.py` renders that new GLB. It adds illustrative site dressing, not geometry corrections.

The listing images have no verified scale or elevation. The garage nominal scale, floor heights, projections, and roof proportions are design-study assumptions. This is a Warwick-only CLI. It does not change live catalog placement or run Gladeview. The original listing images are not included in the repository.

## Source-facing refinement

The upstream profile now drives the visible dormer as a roof-mounted shed with an independent glazing bank, projection, apron, and eave. The pop-outs have independent side and head proportions and project in both the plan and mesh. The front opening uses a recessed canopy with masonry returns and treads. Front gable rakes, the divided-light upper sash, the garage-door panels, and the court connection are also model geometry, not props added after export. The renderer uses the reviewed photo camera as a comparison view.

The module projects the staged driveway approach from source-photo ground rays and joins it to the garage threshold in the model. The same polygon appears in the generated site-court SVG. The check report verifies the extent of each added feature against the reimported GLB and separately lists image-space centering residuals. Those residuals are a diagnostic from a single oblique image, not a surveyed elevation or a photorealism score.

## Façade and material pass

- The reviewed façade camera and source edge marks now constrain the dormer **width as well as center**. The replay checks the final mesh in pixels rather than accepting its centroid alone.
- The upper living window is three equal-height divided-light casements, each three lights high. The upper wall height is a revised study assumption. Both floor outlines, floor datums, and the stair registration stay unchanged.
- The middle connection includes a sloped shed-return roof, lapped cladding, and a shaped eave. These are mesh parts, not paint-over work.
- Brick, shingles, cladding, and pavers use metric UVs, scanned albedo and normals in the exported GLB. The glazing exports transmission and IOR. The render adds interior depth, lit vegetation, scanned daylight, and grass geometry.
- The texture assets are derived from the project's CC0 texture set. See `textures/PROJECT-CREDITS.md`. `prepare_paver.py` can regenerate the physical-scale driveway joint swatch with Pillow. The input module does not require Pillow at runtime.

The landscaping and daylight stage belong to the generated presentation scene. They are not a replacement for the site grading or a survey.

## Source-measured pane schedules

The quadrilaterals for the four clearly readable window banks are marked in `warwick-source-annotations.json`. They were viewed rectified to distinguish a sash assembly from the individual panes within it. The upper window has three sashes with two panes across and three high per sash. The lower living window has the same lower grid plus a one-row transom. The garage-side window has three 2×3 sashes. The dormer has five 2×3 sashes with the uneven horizontal rails recorded as normalized row breaks. The narrow gable light and shadowed entry use best-readable patterns and are flagged separately.
The combined sash meeting-stile widths are based on the dark bands in the rectified four-window crops, discounted for the edge shadow. They are not field-measured joinery dimensions.

`glazing_layout.py` generates a separate solid pane and profiled-width grille bars from these schedules. The GLB round-trip checks every pane's bounds and identity alongside the 33 opening checks. The source photo dimensions remain image-space measures, not an as-built glazing survey.


## Entry fascia, stacked windows, and BIM

- The host wall fixes the entry roof's uninterrupted eave span. The door,
  masonry cheeks and treads remain distinct objects. Both the plan overhang
  and the glazed door are checked against the reimported mesh.
- The lower head and upper sill are fitted independently, keeping the plan
  widths, common axis and pane grids. The report records the clear glass-to-glass
  gap and the matching gap in the source camera.
- The same Blender geometry pass emits an IFC4 file, using metric units,
  stable object IDs, two building storeys, walls, floors, roofs, a stair,
  and 33 explicit wall/void/door-or-window relationships. The independent
  generation check compares the IFC relationship graph and exchange dimensions
  against the canonical geometry schedule.
- IFC bodies are tessellated. Source parameters are changed in the module,
  not by editing the IFC. This is a concept exchange, not native parametric
  Revit content or verified survey and construction geometry.

## Landmark-driven front elevation and finish pass

The four corners of each visible glazed assembly are projected back into the
host wall plane using the reviewed camera. The garage flank receives a
perspective correction, and the living windows stay on one common plan axis.
The lower projecting bay's raised head is checked outside the upper slab,
rather than moving either floor datum. Both gable peaks, the living rake tail,
the masonry entry lintel, the door and its adjacent shingle return, and the
dormer glazing are checked from the reimported GLB. Window pane centers are
also ray-tested from the reference viewpoint for obstruction.

The photographed dormer has a shallow apron above a separate sloped shingle
skirt. Both are built as model geometry. The entry return is shown on the
main-level SVG and modeled as its own IFC roof. The measured image view
does not establish concealed assemblies, framing or permit dimensions.

The GLB and render use the same calibrated scan maps for brick, paving and
shingles. If the map parameters change, use `python prepare_photo_materials.py`
with NumPy and Pillow. Only project texture pixels are used, not pixels
copied from the original photo. The rendered vegetation and daylight are a
presentation scene, separate from the coordinated architectural model.

For visual QA, run `python compare_reference.py original.jpg previous.jpg
replay.jpg` with NumPy and Pillow to compare fixed same-camera material
swatches. This diagnostic does not substitute for comparing the full images.

The generated source-conflicts note separately lists opening changes relative to the raster plan. The main floor plan governs the inward swing door on the perpendicular return and the front fixed glazing. The stoop turns to face the swing door. The marked garage and lower living rough openings retain their plan widths and centers. The projecting units have independent photographed sash dimensions. The upper front window is a photo-only addition and is identified as such. The coordination pass means the **generated** SVG and exchange agree, not that those provisional opening dimensions are verified originals.

Use `--render-width` and `--render-samples` for a quicker preview or a larger review still.

### Optical and landscaping review

The garage-gable light is reprojected from its four annotated photo corners into the registered garage wall plane. The entry swing and jamb locations stay anchored to the main plan. The return leaf has a kick panel, divided lights, a transom and dark metal pull. The adjacent glazed opening is fixed, not a second door. Add `--entry-view` to render the true entry from a closer angle.

The dormer uses a directional reflection finish based on the existing daylight environment and off-camera foliage. Its review material is assigned to actual panes, not an overlay from the reference JPG. Mow direction and planting drifts come from the photo camera's ground rays, and planted centers avoid the building, drive and entry stoop. Run `review_glazing.py` on the source and comparison renders to check the warm canopy and cool sky separation; this color read is not a photorealism score.
