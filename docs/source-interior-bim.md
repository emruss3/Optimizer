# Reviewed source interior BIM

This extends the shared plan/photo compiler and its existing exterior, GLB and IFC paths. The two published review fixtures are not owned placement catalog entries. No catalog weights, lot assignments or release flags are changed.

Generate a fresh internal review from the matching original preview files.

```sh
python scripts/housing-preview/run_home_generator.py generate-reviewed-study \
  --home molene --inputs <original-front> <original-main> <original-upper> <original-rear> \
  --out <new-output-directory> --render
```

Use `--home 93162el` with the original main and upper previews, exterior and all four elevation references. Role detection matches the exact file hashes, so input order does not matter. The fixtures contain reviewed annotations and hashes, not publisher artwork. For fast geometry iteration omit `--render`.

- The source trace defines interior wall runs, hosted openings, clear room footprints, fixtures, stair nosings and upper-slab openings. IFC exports spaces, wall/door void and fill links, stair assembly with separate flights, and a real stair opening in the upper slab. GLB uses the same wall, stair and fixture geometry. SVGs are derived from the same plan objects.
- The round trip reopens the GLB, samples the real stair opening and adjacent floor, checks hosted passage voids and headers, checks the same fixture IDs and locations, measures anchored dimensions from exported wall faces, and reconciles spaces, door void/fill and slab-opening relationships with IFC.
- Unprinted dimensions are explicitly approximate. Source review still requires legible inputs and reviewed traces. The schematic stair is not a building-code or structural determination. The old exterior-only profiles keep their existing output path when there is no interior trace.
- These checks certify output consistency only within the stated model scope. Source fidelity and render realism still require visual review. A study receipt never grants catalog eligibility.

Run the source compiler tests with `python -m unittest discover -s scripts/housing-preview -p 'test_*.py'`.

## Source façade refinement

The reviewed-study path can consume source-specific sash schedules and still use
the same generator for every plan. The generator builds physical sash joints,
pane grids, curved door heads and corresponding IFC opening geometry, stacked
window boards and lower sills, projecting window hoods, rake profiles and
wall-backed soffit returns. The fixtures provide the source-specific dimensions
and finish choices. Exterior features do not alter lot placement or catalog
eligibility.

Printed open-room dimensions can be registered as open-zone extents, so the
schedule, plan marks and IFC room geometry agree without inventing a partition.
The 93162EL kitchen and loft use the printed dimensions. The dining-to-kitchen
transition is an approximate open-space boundary, not a new wall. Sashes that
cannot be counted from the source remain outside the verified sash schedule.

## Interior fit-out and review views

The shared fit-out compiler takes per-fixture footprints and an approach side.
It makes individual sanitary components, glass shower enclosures, shelves
and hanging rods, fitted casework and fireplaces with a real chamber and
hearth. Countertop basins use registered cutouts and a declared host.
Bath and closet door types, wall thickness, floor boundaries, and fixture
counts come from the reviewed traces. Where a room has a shaped boundary,
the plan and IFC space use the same ring rather than an overlapping box.

The exporter places typed fixtures in their IFC spaces and records sink
hosting and source evidence. The plan and GLB reuse the same orientations
and hardware schedules. The round trip verifies door panel counts and
probes the glass/fixture mesh export, open bowls, and fireplace chambers.
Room finish colors, fixture heights, joinery and hardware not legible from
the source are schematic choices, not measurements of the original finish.

Add `--render-interiors` to render one furnished cutaway per story from the
audited GLB. This is independent of the exterior `--render` switch. The
cutaway is a view only and does not shorten the IFC or GLB walls.

Use `--render-interior-details` for room-scale review frames. Each named view
is registered to a real BIM room, with explicit camera metadata. The SVG
symbol and exchanged meshes share the traced nonrectangular outlines.
Molene exercises the curved breakfast counter, its three separate seats
and the clipped shower pan with a diagonal glass door. These are verified
by readback of the SVG coordinates, GLB vertices and hit/miss probes. The
refrigerator and laundry assemblies carry distinct doors and controls.
Their styles remain schematic when not documented by the publisher.

For visual regressions, rerender the prior audited GLB with the same
current view metadata and compare like-for-like. Keep source geometry,
render presentation and placement catalog eligibility separate.

The 93162EL laundry trace preserves the side-by-side washer and dryer and
the separate utility sink at the end of the run. The sink is a supported
sanitary object, not a mark on the drawing or an appliance placeholder.
When a clean checkout lacks the original inputs, the per-home URLs and
expected file hashes are recorded in
`scripts/housing-preview/plan-photo-source/fixtures/reviewed-source-locations.json`.
Do not substitute resized copies for those originals.
