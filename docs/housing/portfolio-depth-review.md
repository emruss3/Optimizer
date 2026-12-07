# Middle Tennessee three-quarter model review

Use **Placed model review → Street three-quarter** to see the same exterior geometry
the lot planner loads. The 32° right-front camera is at pedestrian height above
the model's fit datum. It exposes return walls, porches, garage recesses and roof
projections that a straight elevation compresses. The neutral studio plane does
not represent a particular site, driveway, or grading. Orthographic views remain
available in the same dialog.

The recipe renders the revisioned GLB without replacing geometry or materials.
The selector requires a receipt matched by design revision and the GLB's SHA-256.
The integrity test verifies each exact WebP against its receipt as well.

Regenerate from the repository root with Blender's bundled Python:

```sh
PORTFOLIO_OBLIQUE_MANIFEST=src/features/site-plan/housing/portfolioObliqueReceipts.json \
  blender -b --python-exit-code 1 \
  --python scripts/housing-preview/portfolio/render_placement_obliques.py -- \
  public/home-designs/middle-tennessee/placement
```

Append selected revision stems to render only those models. The default picks the
highest revision on disk, so only run it without stems in a worktree with no
unreleased candidates. Save the receipt and image alongside a revision change.
Existing committed views and saved model revisions should stay available.

## Reading the ground edge

The studio plane is fixed at the placement datum, not moved up to meet the lowest
wall. This makes a floating stem wall visible without masking it or changing the
lot. A continuous foundation in this view is evidence of modeled wall contact at
the datum, not proof of sufficient grading around a real lot.

On a mapped lot, compare street, side, and rear from the same perspective. Look
at the wall-to-pad edge, side window sill and trim depths, entrance steps, and the
driveway or alley meeting the doors. Follow the gutters to their returns and
leaders. Check that the live model revision matches the selected catalog
revision and that the viewport is not showing its fallback fit envelope. Record
the real parcel ID with the view. If the lot does not fit or the mapped access is
missing, record that result rather than substituting a synthetic lot.

Run `python scripts/housing-preview/portfolio/verify_placement_release.py` for the
current local GLB and image hashes. To check the deployed files, append
`--production <public-placement-asset-base-url> --commit <sha>`. This is a separate
check from opening the live 3D model on a mapped parcel.
