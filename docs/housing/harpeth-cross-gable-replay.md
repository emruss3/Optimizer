# Harpeth Manor cross-gable generator trial

Harpeth has 4,571.4 conditioned square feet across two catalog schematic
levels and a 672 sf detached garage, for 5,243.4 enclosed sf. The Rosebrooke
illustration identifies the roof composition. The exact plans behind the
illustration aren't confirmed, so the project's two existing floor plans
remain the dimensional control. This trial starts from the released v5
mesh, not from raw image uploads.

The roof profile registers the three street gable noses and ridges to the
main roof. The solver intersects each dormer ridge with the rising host
plane and uses the same coordinates to cut the host and generate the dormer
valleys. The fascia, soffit and plumb gable face share explicit edges.
The rear roof, walls, thresholds, glazing and garage meshes remain as modeled.
The result is a coordination-stage GLB, not a full-house IFC or a measured
roof plan.

```sh
base=scripts/housing-preview/portfolio
blender -b --python-exit-code 1 --python "$base/build_cross_gable_roof.py" -- "$base/harpeth_cross_gables.json" REVIEW_DIR/br02-v5.glb REVIEW_DIR/br02-v6.glb
blender -b --python-exit-code 1 --python "$base/verify_cross_gable_roof.py" -- "$base/harpeth_cross_gables.json" REVIEW_DIR/br02-v5.glb REVIEW_DIR/br02-v6.glb
python "$base/test_cross_gable_roof.py"
```

The reimport checks shared edges from actual GLB geometry, samples the rebuilt
roof surfaces from above, checks the plumb front cheek planes and compares
unchanged geometry with v5 to within 0.0002 ft. The separate exterior wall
audit checks for broad leaning faces. Front geometry and the concealed
roof fit beyond these three gables were not regenerated or source-scored.

## Street joinery replay

Once v6 has been generated and checked, the reviewed Harpeth pane schedule
can be replayed against it. The eight selected window openings and the front
entry are registered to the catalog plan's wall and rough-opening bounds.
The visibly divided windows emit separate modeled glass panes. The plank-style
entry uses the same rough opening and threshold. A narrow sidelight is seen
on the reference; the opposite sidelight is an inferred symmetrical detail.

The close-up also exposed three unplanned horizontal glazing strips above the
upper windows. The generator removes those bands, patches their former faces
with plumb masonry, and places the limestone lintels directly over the
plan-backed windows. The audit checks the restored panels in the exported GLB.

```sh
base=scripts/housing-preview/portfolio
node --input-type=module -e "import { ESTATE_PORTFOLIO_FLOOR_PLANS as p } from './src/features/site-plan/housing/estatePortfolioFloorPlans.ts'; console.log(JSON.stringify(p.br02,null,2));" > REVIEW_DIR/harpeth-catalog-plans.json
blender -b --python-exit-code 1 --python "$base/build_street_joinery.py" -- "$base/harpeth_street_joinery.json" REVIEW_DIR/br02-v6.glb REVIEW_DIR/br02-v7.glb
blender -b --python-exit-code 1 --python "$base/verify_street_joinery.py" -- "$base/harpeth_street_joinery.json" REVIEW_DIR/harpeth-catalog-plans.json REVIEW_DIR/br02-v6.glb REVIEW_DIR/br02-v7.glb
python "$base/test_street_joinery.py"
```

The verifier reimports v7 and traces each pane center, confirms no old glass
remains behind the scheduled units and checks that roofs, walls, thresholds
and all non-joinery meshes did not move. Existing floor plans, stair location
and area ledger remain unchanged. The west-wing discrepancy is explicitly
left unresolved because the source view and catalog schematic do not have
one-to-one openings there. The GLB is for review and does not reconstruct a
full-house IFC. Nothing in this pass changes the public placement revision.

## Upper sash correction, projecting awning and right gable

Each of the three central upper openings has two side-by-side sashes with
independent 2×3 pane grids. The thicker central divider is a separate modeled
part. Count openings, sashes and panes independently: three openings, six
sashes and 36 panes upstairs. Across the eight reviewed windows the revised
count is 75 panes, excluding the two entry sidelights. Keep the locations
and widths from the floor plans.

After building and checking the joinery candidate, generate the front details:

```sh
blender -b --python-exit-code 1 --python "$base/build_harpeth_front_details.py" -- "$base/harpeth_front_details.json" REVIEW_DIR/br02-v7.glb REVIEW_DIR/br02-v8.glb
blender -b --python-exit-code 1 --python "$base/verify_harpeth_front_details.py" -- REVIEW_DIR/br02-v7.glb REVIEW_DIR/br02-v8.glb
```

The new awning is an explicit cap with a front slope, two hip returns,
coincident fascia/soffit edges and wall flashing. The right gable has a
seven-cell recessed brick motif in a 1–2–1–2–1 pattern. This is decorative,
not a vent design. The post-export verifier checks visible individual panes
and brick cells, nine roof/trim joins and geometry continuity outside the
replaced canopy. This is still a reviewed-reference pipeline, not automatic
feature recognition on arbitrary uploaded photos.
