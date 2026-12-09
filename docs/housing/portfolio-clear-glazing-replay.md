# Middle Tennessee exterior replay across the catalog

The catalog openings are the placement authority. One pass preserves the authored
floor plates, areas, garage thresholds, door stations and window schedules; a
separate pass compares visible features to the precedent image. A passing ray
probe does not certify the reference's pane count, hidden roof geometry or visual
realism. Revisions below are review candidates unless published separately.

## What changed

- Trace first hits from the approved street-window stations to the actual glass
  triangles. Keep the existing architectural window layout and muntins. Add
  nonmetallic transmissive glass only to confirmed glass triangles. Do not change
  an already-transmissive authored assembly. Record shade/linen depth where an
  independent ray proves clear space behind the pane. Presentation dressings are
  not construction geometry or plan measurements.
- A separate Conar replay removes the inherited vertical shear at the identified
  wall host. It holds X and Z and is pinned to the v5 base digest. An independent
  broad-wall scan found 21 flags before and 0 in the structural trial. This does
  not verify every concealed roof-to-soffit connection.
- The optional reference-daylight stage uses actual textured site materials,
  landscape geometry and an HDR reflection environment. It does not overwrite
  façade materials or change the placement mesh.
- The canonical Dogwood v8 release and shared street-bottom plans are already on
  main. Seven other mesh revisions (Lockwood, Harpeth, Warwick, Belmont, Conar,
  Hardeman and Station Creek) are glazing candidates. The existing Paddock and
  Gladeview street window assemblies already showed transmissive materials.

## Reproduce and independently check

Start with the pinned catalog models and place candidates outside the served
placement directory. Generate Conar's structural candidate first if running the
combined version, and use its output hash in that isolated input schedule.

```sh
base=scripts/housing-preview/portfolio
models=public/home-designs/middle-tennessee/placement
vite-node "$base/exportApertureReview.ts" REVIEW/catalog.json
blender -b --python-exit-code 1 --python "$base/replay_clear_street_glazing.py" -- REVIEW/catalog.json "$models" REVIEW/models
```

In the isolated directory, fill in the models skipped as already transmissive
with their exact unchanged GLBs. Create a candidate schedule with the same
coordinates as the catalog schedule and the revision/digest of each final GLB.
Run the independent opening and glazing probes and verify that the schedules
have identical opening registrations and areas.

```sh
blender -b --python-exit-code 1 --python "$base/probe_catalog_apertures.py" -- REVIEW/candidate.json REVIEW/models REVIEW/apertures.json REVIEW/aperture-receipt.json
blender -b --python-exit-code 1 --python "$base/audit_street_glazing.py" -- REVIEW/candidate.json REVIEW/models REVIEW/glazing.json
python "$base/verify_glazing_replay.py" REVIEW/catalog.json REVIEW/candidate.json REVIEW/aperture-receipt.json REVIEW/glazing.json
PORTFOLIO_SITE_STYLE=reference-daylight blender -b --python-exit-code 1 --python "$base/render_4k.py" -- REVIEW/heroes SLUG REVIEW/models/PLACEMENT.glb
```

For a release, review the source image against the elevation and visual output,
review all plan/roof/entry datums, keep previous placement revisions, and produce
new elevation, oblique and native UHD receipts for the intended active GLB.
`publish_street_renders.py` packages native UHD renders only when the model digest
matches the intended placement revision. Neither the probe gate nor the
packaging utility assigns an 8/10 design or realism score.
