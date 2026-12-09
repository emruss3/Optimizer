# Lockwood Gables reference replay

Revision 6 uses the same scheduled-pane geometry as Harpeth. The front reference
was reviewed by window assembly, sash and pane. The schedule includes 11
street-facing windows (including the attic slit), 156 individual window panes
and 12 entrance-door panes. Smaller divisions read from the photo are a
schematic interpretation. Rear and side panes were not inferred from one
street photograph.

The two tall narrow windows that flank the house composition but were missing
from the front render are now actual apertures on the original wall planes.
Those two apertures also appear in the main-floor schematic. No room, stair,
building footprint or garage geometry was redesigned. The street glass bank
is visually matched without inventing a stair at the glass. Revision 5 retains
its old opening schedule when opened as a historical revision.

The centered entrance has two glazed leaves in the existing door-and-sidelight cutout, masonry returns, a continuous full-depth
soffit and a guard above the entry canopy, rather than across the adjacent
upper picture window. The roof generator reuses the existing two front-gable
edge lines and returns their rake soffits to the wall station. It does not
recover dimensions for concealed roof structure from the reference photo.

Run from the repository root with Blender and Node (for the plan export use
the local TypeScript runner):

```sh
base=scripts/housing-preview/portfolio
blender -b --python-exit-code 1 --python "$base/replay_lockwood_reference.py" -- "$base/lockwood_reference_profile.json" REVIEW/br01-v5.glb REVIEW/lockwood-plan.json REVIEW/br01-v6.glb
blender -b --python-exit-code 1 --python "$base/verify_lockwood_reference.py" -- REVIEW/br01-v6.glb
```

The post-export checks ray test each front pane, require both meshes to
share the edges at eleven gable and canopy joints, and check overhead entry
coverage at nine points. The separate full-catalog Blender aperture pass
checks 19 scheduled openings for the two stories and detached garage.
