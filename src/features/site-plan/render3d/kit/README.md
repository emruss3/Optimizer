# Environment kit (photoreal environment order, 11-29)

Authored assemblies placed by rule on top of the accepted plan. This is the Electric Dreams pattern, not a renderer.

- `recipe.ts`: the `AssemblyRecipe` contract.
  - Source and licence.
  - Required plan feature roles and anchors.
  - Local layout.
  - Footprint, support samples, maximum rise, exclusion masks and clearance.
  - Real-scale material slots.
  - Near, mid, far and offline variants.
- `compile.ts`: `compile(recipes, features, groundAt, masks, kitVersion, seed)`.
  - Returns placements linked to plan feature ids, rejects with reasons, and a hash.
  - Deterministic.
  - Variation comes from the feature id, never the frame or the camera.
- `recipes.ts`: kit `env-kit-1` holds `entry-bed` and `street-tree`.

## Rules

- A recipe reads features the plan already has. It never adds a road, moves a threshold or changes a quantity.
- An assembly that would float (rise across its footprint over the limit) or touch a mask (paving, garage sweep, door clearance, drainage, protected land) is rejected and logged with its reason.
- Authoritative geometry and decorative instances stay separate outputs.

## Next (not done in this change)

1. **Feed it from the scene.**
   - Entry walks: the `approach` slabs (kind `walk`), the door end first.
   - Curbs: `data.curbs`.
   - Masks: pavement polygons and driveway aprons (garage sweeps), plus a door-clearance disc at each threshold.
2. **Migrate, don't duplicate.** The scene placed decoration three ad-hoc ways, and two now run on the kit:
   - **Done:** the entry planting around authored homes (`render3d/frontGarden.ts`) is the `entry-shrubs` recipe.
   - **Done:** the trees of `scene/landscape.ts` are the `street-tree`, `yard-tree` and `edge-tree` recipes. `plantTrees` is a thin wrapper.
     - Same counts, kinds and positions as before: within 0.002 ft, the millimetre rounding of the compiler.
     - About 7× faster on a plan that reaches the 420-tree cap.
     - The scene records `landscape.kit` (version, placement hash). The 4K manifest carries it as `planting.kit`, and the worker's report echoes it as `planting.environment_kit`.
   - **Kept with the building, by decision:** `Kit.bed` (`ui/architecture/kit.ts`).
     - Each design calls it with wall-local spans chosen around its own doors (15 call sites in house, town, block and infill).
     - It is part of the building's authored assembly, like a porch, not site decoration placed by rule.
     - Site decoration placed later must treat the building, and so its beds, as a mask.

   Each becomes a recipe, so there is one source of decoration with one set of masks.
3. **Derivatives.** Near (mesh), mid (instanced, compressed mips) and far (billboard, or omitted), with screen-space hysteresis on a continuous route. Cycles reads the same placements with the `offline` variant from the render job manifest, which carries the kit hash.
4. **Reference block and transfer.** Geometry is in: `qa/sites/the-lanes/phase1-envelopes.json` (20 recorded envelopes and the common element). Still to do: A 100–150 ft street-to-alley route on The Lanes (`qa/sites/the-lanes/`), then the same kit unchanged on Meharry and on one untuned site.
