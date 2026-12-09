# Middle Tennessee home generator — quality scope

**Goal.** Start solely from the matched original reference images and every
floor-plan sheet. Produce a coordinated BIM, dimensioned floor plans, four
orthographic elevations and an exterior render. Do not use a catalog mesh as
an input or imply that a single front view verifies hidden elevations.
Warwick and Gladeview are regression baselines, not evidence that every house
or unregistered upload works.

## Ranked work

1. **Source intake and traceability.** Register property, lot, plan revision,
   elevation option, source class and one hash per uploaded file. Normalize
   PDFs and raster sheets without losing scale, dimension labels or orientation.
   Match levels through stairs and fixed cores. Keep visible but undimensioned
   items marked as inferred. For new uploads, extract plan geometry, text,
   opening symbols and image landmarks into an editable review profile, and
   require review only where the evidence conflicts or is ambiguous. Treat an
   original source match separately from catalog compatibility.
2. **One building model.** Build wall hosts, floor slabs, grade, stairs,
   garage and open-to-below regions around stable IDs and explicit dimensions.
   Use the same coordinates in IFC, GLB, plan SVGs and orthographic
   elevations. Add analytical checks for outside dimensions, story and
   floor-to-floor heights, clear garage depth and opening centers and widths.
   Separate habitable area, garage, unfinished space and exterior cover.
3. **Roof and façade construction.** Fit ridge, eave, wall, garage and porch
   control points to calibrated source views. Generate planar roof meshes,
   classify each ridge, valley, rake or eave, and terminate fascia and soffits
   on the participating roofs and plumb bearing walls. A closed roof solid
   is necessary, but does not prove intersection, valley or flashing quality.
   Next add valley clipping, bearing-span and collision checks, actual sill
   and head detail, doors, porch joinery, masonry returns and façade offsets.
4. **Materials, glazing and landscaping.** Calibrate surface families using
   distinct source patches with a shadow and clipping check. Add texture scale
   and roughness, distinguish brick from mortar, reveal trim depth, and make
   divided lights, sash and glass recesses separate geometry. Use interior
   backing, shadows and controlled reflections so windows do not look frosted.
   Build physically connected driveway, walk and grade. Match camera scale,
   viewpoint, time and exposure before judging structure, then verify daylight
   realism in a separate eye-height render.
5. **Regression and release.** For each source packet, rerun in an empty
   directory and save input, generator and artifact hashes, residuals,
   override decisions and IFC round-trip findings. Re-open BIM and GLB.
   Compare plans and openings, verify connected walls and trim, and verify
   every reviewed façade and pane count. Do not replace published lot placement
   from an unapproved study. Publish per home only after design and realism
   independently score at least 8/10 and the original packet is complete.
   A catalog reference image may be used to compare output, never as a
   substitute for source sheets or as generator geometry.

## Source blockers to clear

| Home | Required evidence |
| --- | --- |
| Harpeth Manor | Identify the house in the Rosebrooke illustration and obtain its matching main and upper plans. |
| Lockwood Gables | Match the Witherspoon exterior photo to a homesite/model and obtain that plan set. |
| Conar Corner House | Obtain the exact Lot 2208 upper sheet. The listing front elevation and a different two-car variant cannot substitute. |
| Belmont Terrace | Obtain all three Unit B levels, including garage and terrace dimensions and conditioned versus covered area. |
| Paddock Courtyard Villa | Resolve the pictured Lot 187 garage depth, orientation and option set against the published Briley variant. |

## Acceptance checks

- **Evidence** — all required original roles present, traceable and
  unambiguous, with exclusions and owner-approved changes recorded.
- **Geometry** — zero missing or extra confirmed openings or sash groups,
  zero unapproved profile changes, no roof-to-wall or trim gaps in the checked
  front interfaces and verified plan/IFC/GLB geometry consistency. Set pixel
  tolerances after camera calibration and dimensional tolerances from source
  precision. Do not claim survey precision from marketing drawings.
- **Visual** — use a matched source view and a separate standardized street
  view. Score silhouette, scale, entry, openings and material boundaries for
  design. Score detail depth, material response, glazing, light and site for
  realism. Require at least 8/10 on **both** scores, supported by comparative
  crops. Where plans are missing, score the available exterior for triage
  only and report source-first generation as blocked.
- **Publishing** — confirm unchanged reference pins and existing lot
  placements. Publish generator code independently from model content. An
  unchanged pixel baseline is proof of reproducibility, not proof of 8/10.
