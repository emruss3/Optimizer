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
