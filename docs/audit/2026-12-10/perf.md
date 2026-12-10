# Slice D: 3D performance and render cleanliness

Audit only. No source file was changed, nothing was committed, no Supabase calls were made. Date: 2026-12-10.

## What was measured, and how far to trust it

| Where | What ran | Trust |
|---|---|---|
| **Live site** (`optimizer-omega-three.vercel.app`, production build) | 2 runs through the shared wrapper: 2400 W Heiman St (single-family) and 1023 21st Ave N (multifamily). Click-to-ready, long tasks, downloads, scene counts, what rebuilds. | Counts, download sizes, "what rebuilds" and long-task shares transfer to a real machine. Absolute seconds are from this sandbox's shared CPU, so read them as relative. Frame rates do not transfer (no GPU here). |
| **Local app** (`:5199`, dev build, mock data) | 3 plans: 2400 W Heiman (43 buildings, 38 home models), 1023 21st Ave N (2 apartment buildings), 0 Martingale Dr floodway plan (147 lots). CPU profiles with function names, repeat timings in the page, layer analysis, camera-distance test. | Function shares and counts are solid. Seconds are noisy: four other audit forks shared the CPU. Dev mode mounts every view twice (React StrictMode), so every local "click to ready" includes two builds; production does one. |

The third live plan (Martingale, 147 lots) was not run live: the throttle allowed two live runs, and that plan needs a floodway re-plan. It is local only.
A first live run (04:27 to 04:35) was killed on the throttle notice; only its screenshots are used, and they are marked "under audit load".

Each finding is tagged **seen live** or **local/code only**.

## Timing tables

### Live site (production build, one build per open)

| | 2400 W Heiman (10 lots, 8 homes at open) | 1023 21st Ave N (2 buildings, 27,989 parts) |
|---|---|---|
| Click 3D to ready | 29.2 s (the plan was still arriving; the view opened twice) | 12.9 s |
| Scene build alone (`[time] model: done`) | 7.4 s | 9.2 s |
| Longest single main-thread task during open | 7.7 s | 9.3 s |
| Long tasks during open, total | 16.2 s in 12 tasks | 13.6 s in 6 tasks |
| JS on first page load | 6 files, 1,169 KB sent, 3,779 KB unpacked. `index` alone is 3,471 KB (1,073 KB sent) | same |
| JS fetched for 3D | 15 files, 571 KB sent, 1,850 KB unpacked (`Massing3D` 746 KB, `terrain` 620 KB, `stage` 189 KB, `RenderView` 111 KB) | `terrain` 620 KB loads earlier, on planner open |
| Other files fetched for 3D (home models, textures) | 44 files, 3,374 KB | 12 files, 1,038 KB |
| Draw calls / triangles, Review look | 2,525 / 618,141 | 26 / 869,840 |
| Draw calls / triangles, Rendering look | 16,623 / 2,188,221 (by then the plan had moved to the larger layout; the count matches the local 38-home plan) | 68 / 2,053,957 |
| Shadow-casting meshes, Rendering | 15,950 | 51 |
| Plan lines toggle | full rebuild, 11.5 s (2 builds; the plan changed during it) | full rebuild, 7.5 s, longest task 3.8 s |
| 2D Plan, then back to 3D | full rebuild, 10.0 s; the click itself was blocked 8.0 s | full rebuild, 12.5 s; click blocked 9.7 s |
| Review to Rendering | full rebuild, 9.8 s, longest task 6.4 s | full rebuild, 18.1 s, longest task 9.4 s |
| Orbit | no rebuild | no rebuild |
| Default aerial camera distance | 1,762 m | 370 m |

### Local app (dev build; "click to ready" includes the dev-only second build)

| | Small: 2400 W Heiman (208 polygons, 38 homes) | Multifamily: 1023 21st Ave N | Large: 0 Martingale (313 polygons, 147 lots) |
|---|---|---|---|
| Grading on the main thread when the planner opens, 3D not open | 6.3 s, 6.8 s (two runs) | 1.2 s | 9.9 s |
| Grading alone, 3 repeats | 3.5 / 5.5 / 3.4 s | 0.79 / 0.79 / 0.71 s | 8.7 / 11.1 / 8.9 s |
| Scene build, grading cached, Review look | 3.1 / 2.9 / 2.8 s | 2.7 / 3.3 / 3.0 s | 5.6 / 5.4 / 5.2 s |
| Scene build, grading cached, Rendering look | 4.9 / 7.0 / 4.6 s | 4.9 / 4.0 / 4.0 s | not run (see finding 17) |
| Grading + scene from nothing | 8.6 / 11.3 / 8.0 s (Rendering) | 7.2 / 6.9 / 6.5 s (Rendering) | 15.1 / 18.1 / 15.3 s (Review) |
| Click 3D to ready (two builds in dev) | 14.1 / 11.8 / 10.7 s | 10.2 s | 27.6 s |
| First build alone | 6.9 to 9.1 s | 5.3 s | 20.3 s |
| Draw calls / triangles, Review | 16,549 / 972,405 | 26 / 869,840 | 156 / 1,230,088 |
| Draw calls / triangles, Rendering | 16,622 / 2,192,229 | 68 / 2,030,125 | 216 / 2,873,861 |
| Textures | 26 to 59, mostly 256 x 256, about 11 MB | 35 to 52, about 13 MB | 37 |
| Plan lines toggle | rebuild, 4.0 to 6.8 s | rebuild, 5.2 to 5.7 s | rebuild, 7.5 to 8.4 s |
| Review to Rendering | rebuild, 10.2 to 12.1 s | rebuild, 9.6 s | rebuild, 25.9 s |
| Rendering to Review | rebuild, 3.2 to 3.7 s | rebuild, 4.3 s | rebuild, 7.5 s |
| 2D Plan and back (dev: two builds) | 11.7 s, click blocked 9.6 s | 12.3 s, click blocked 8.2 s | 27.8 s, click blocked 25.3 s |
| Grading tab and back | 13.9 s, click blocked 9.4 s | 14.9 s, click blocked 10.1 s | 28.2 s, click blocked 23.4 s |
| Select a building, orbit | no rebuild | no rebuild | no rebuild |
| Default aerial camera distance | 1,762 m | 370 m | 2,084 m |

### Where the build time goes (local CPU profiles, first build)

| Share of `buildSiteModel` | Small | Multifamily | Large |
|---|---|---|---|
| Grading (`gradeMassingSite`) | 38% (3.4 of 8.8 s) | 12% (0.8 of 7.1 s) | 40% (11.7 of 29.5 s) |
| of which wall scan (`stepWalls`) | 2.3 s, 69% of grading | not used | 7.9 s, 68% of grading |
| Laying surfaces on the ground (`drape`) | 30% (2.7 s) | 52% (3.7 s) | 28% (8.3 s) |
| Cutting ground under paving (`cutGround`) | 24% (2.1 s) | 9% (0.7 s) | 27% (7.9 s) |
| Garbage collection | 8% | 10% | 9% |
| three.js geometry copy and merge | about 5% | about 20% | about 5% |
| `buildMassingData`, `createStage` | under 1% each | under 3% | under 1% |
| First frame | 0.3 to 0.7 s | 0.7 s | 0.4 s |

Top functions by self time: `near` in `streetDetails.ts:86` (9 to 12%), `ringInside` and `ringEdgeDistance` in `terrain.ts:371` (9 to 11%), the graded surface's `heightAt` (15% on multifamily), `cutGround` (4 to 8%), `stepWalls` (3 to 5% self), `designed` (8% on large).

## Findings, ranked

### 1. P0. Building the 3D model freezes the page for 7 to 25 seconds. **Seen live.**
- **Evidence:** one main-thread task of 7.7 s (Heiman) and 9.3 s (21st Ave N) on the live site while the model builds; 20 s for the first build of the 147-lot plan locally. During it the page takes no clicks: a click on "3D Massing" waited 8.0 s and 9.7 s live, 25 s locally on the large plan. Grading and scene build run synchronously inside one React effect (`RenderView.tsx:818` to `844`, `siteScene.ts:794`).
- **Fix:** move grading and geometry build into a web worker and hand back typed arrays; build three.js meshes on the main thread from them. Interim step: split the build into ground, buildings, details and yield between them so the ground and buildings paint first.
- **Gain:** no frozen page; first picture in 1 to 3 s instead of 7 to 20 s.
- **Effort:** L for the worker; M for the staged build.

### 2. P0. Layers a few centimetres apart flicker and stripe from normal viewing distances. **Seen live** (stripes in the live Top view).
- **Evidence:** the camera's near plane is fixed at 0.305 m and the far plane is at least 610 m (`RenderView.tsx:859`); there is no logarithmic or reversed depth. A 24-bit depth buffer then cannot separate surfaces closer than about distance² / 5.1 million: 2 cm at 320 m, 5 cm at 505 m, 14 cm at 846 m, 61 cm at 1,762 m, 85 cm at 2,084 m. The ground is a stack of sheets 0.5 to 14 cm apart (`groundLayers.ts:10` to `44`).
  - Measured area where the top surface is a different finish less than 5 cm above the next: 37,042 m² of 129,564 m² on Heiman (Review; neighbours' lawn over base ground), 14,104 m² of 57,427 m² on 21st Ave N (Review), 11,143 m² Rendering.
  - On the 147-lot plan 107,833 m² (64% of the view) is the site lawn sheet 10 to 20 cm over the base ground, seen from 2,084 m.
  - Same view, same model, camera moved closer: speckle on the street and courtyard at 370 m is gone at 148 m and 55 m. Files: `audit/perf/mf_top_review_370m.png`, `mf_top_review_148m.png`, `mf_top_review_55m.png`.
  - Striping across the whole neighbourhood: `audit/perf/small_1_camera-top.png`, `large_1_camera-top.png`, live `live_small_1_camera-top.png` (under audit load).
- **Fix:** set near and far from the camera each frame (near about 2% of the distance to the target, never under 0.3 m in street view), or turn on the logarithmic depth buffer. Either keeps the layer offsets as they are.
- **Gain:** removes the stripes and speckle at every aerial distance. At 370 m the depth step falls from 2.7 cm to about 1 mm.
- **Effort:** S.

### 3. P0. Each catalog home is hundreds to thousands of separate draws. **Seen live.**
- **Evidence:** 16,623 draw calls and 15,950 shadow-casting meshes on the live Heiman plan; the site itself is 52 to 91 meshes. Locally 16,497 of 16,549 meshes are homes. Each placement is a deep copy of the model file (`siteScene.ts:2092`, `source.clone(true)`), never merged or instanced. Model sizes: `mj01` 1,360 meshes for 19,272 triangles and 23 materials; `gh02` 171 meshes, 11 materials; `ga02` 117 meshes, 46 materials. The 38 homes use 80 materials in all.
- **Fix:** when a model loads, merge its meshes by material; place each merged piece as one instanced mesh per model.
- **Gain:** about 16,500 draws down to about 80 with instancing (about 980 with merging alone). Shadow pass falls the same way. This is the main cost of orbiting a single-family plan on any machine.
- **Effort:** M.

### 4. P1. Coming back to 3D from any other tab rebuilds everything, grading included. **Seen live.**
- **Evidence:** 2D Plan then 3D: one full rebuild, 10.0 s and 12.5 s live; 27.8 s locally on the large plan. The model and stage are disposed when the view unmounts (`RenderView.tsx:1175` to `1176`). The grading cache is keyed by the data object (`terrain.ts:801`), and the view makes a new data object on every mount (`RenderView.tsx:144`), so the cache misses.
- **Fix:** keep the last model (and its grading) per plan revision when the view unmounts, and reuse it on return; drop it when the revision changes.
- **Gain:** return to 3D in under a second instead of 8 to 25 s.
- **Effort:** M.

### 5. P1. The site is graded at least twice per plan, both times on the main thread. **Seen live** (as long tasks), function names local.
- **Evidence:** the workspace builds its own model data and grades it as soon as the plan and terrain exist, with 3D closed (`SiteWorkspace.tsx:4564`, `4631`): 9.9 s of main-thread time on the large plan, 6.3 to 6.8 s on Heiman, 1.2 s on 21st Ave N (1.5 s long task live). The 3D view then builds a second data object from the same inputs and grades again: 10.5 s on the large plan. `Massing3D.tsx:111` builds the data a third time (cheap, 0.1 s).
- **Fix:** build the model data once per plan revision in the workspace and pass that object to the 3D view, so the Grading tab, takeoff, pro forma and 3D share one grading.
- **Gain:** removes one full grading per plan (1 to 11 s here) and makes the tie-out exact by construction.
- **Effort:** S to M.

### 6. P1. Plan lines rebuilds the whole model for two small overlays. **Seen live.**
- **Evidence:** the build effect lists `planLines` as a dependency (`RenderView.tsx:1179`). In the scene the flag only adds hazard hatches and ground-path ribbons (`siteScene.ts:1389`, `1605`). Cost per click: 7.5 s live, 4 to 8 s local, with a new WebGL renderer each time.
- **Fix:** always build those two overlays into their own group and switch its visibility.
- **Gain:** instant toggle.
- **Effort:** S.

### 7. P1. The wall scan is two thirds of grading on street plans. **Local/code only.**
- **Evidence:** `stepWalls` (`terrain.ts:748`) walks a 1 m grid over every work area with number-keyed Sets and Maps and calls the surface at each cell: 2.3 of 3.4 s on Heiman, 7.9 of 11.7 s on the large plan.
- **Fix:** scan a typed-array grid, only within the tie-in reach of pads and paving, and reuse heights already sampled; or scan at 2 m and refine where a step is found.
- **Gain:** grading time roughly halved on subdivision plans.
- **Effort:** M.

### 8. P1. Cutting the ground under paving allocates per triangle. **Local/code only.**
- **Evidence:** `near` (`streetDetails.ts:86` to `93`) builds a Set, sorts it and maps it for every ground triangle: 9 to 12% self time, plus `cutGround` 4 to 8% and garbage collection 8 to 10%. `cutGround` is 24 to 27% of the build on both single-family plans.
- **Fix:** keep the cut indices pre-sorted per bucket and mark visited cuts with a stamp array; use typed arrays for the clipped polygons.
- **Gain:** about 10 to 15% of build time.
- **Effort:** S.

### 9. P1. Every surface is laid on the ground separately, in plain arrays. **Local/code only.**
- **Evidence:** `drape` (`terrain.ts:160`) slices each part along a 3 m lattice using arrays of arrays: 28 to 52% of the scene build. The lawn ends up far denser than the lattice needs: 722,046 lawn triangles on the large plan, where a clean 3 m lattice over 168,640 m² needs about 37,000.
- **Fix:** short term, typed arrays and one shared height cache per build. Longer term, one ground mesh per finish built from a shared height grid, so each point of ground is drawn once.
- **Gain:** 25 to 40% of scene build; far fewer lawn triangles; removes most stacked layers (finding 11).
- **Effort:** M for the first, L for the second.

### 10. P2. Review and Rendering each rebuild the model from scratch. **Seen live.**
- **Evidence:** Review to Rendering 9.8 s and 18.1 s live; 25.9 s locally on the large plan. `look` is a dependency of the build effect (`RenderView.tsx:1179`).
- **Fix:** keep the other look's model for the current revision once built (finding 4's cache covers this).
- **Gain:** second and later switches are instant.
- **Effort:** S once finding 4 is done.

### 11. P2. The public street and lawns are drawn two to eight times over. **Local/code only.**
- **Evidence:** on 21st Ave N, 4,231 m² has six or more surfaces within 50 cm (Rendering). Both the surroundings' `streets` and the plan's own `street` cross-section are drawn: "street grass over streets asphalt" 1,558 m², "streets asphalt over ground grass" 6,318 m² at 0.5 to 2 cm. On the large plan 47,719 m² of lawn (28%) is the same finish drawn twice within 2 cm (lot lawn over parcel lawn).
- **Fix:** clip the surroundings' street where the plan draws its own; clip the parcel lawn by the lot lawns.
- **Gain:** fewer triangles and no "layers popping through" on streets even before finding 2.
- **Effort:** M.

### 12. P2. First page load ships a 3.5 MB main bundle. **Seen live.**
- **Evidence:** `index-DVCJQ7Zi.js` 3,471 KB unpacked, 1,073 KB sent, before any parcel is opened. The 620 KB `terrain` chunk (which carries three.js) loads when the planner opens, not when 3D opens.
- **Fix:** split the main bundle by route; load `terrain` only when grading is needed, off the main thread (finding 1).
- **Gain:** faster first load; outside the 3D view itself.
- **Effort:** M.

### 13. P2. Distant trees are a third of the triangles in Rendering. **Local/code only.**
- **Evidence:** `far-trees` 434,640 and `surrounding-trees` 337,280 of 2.3 million triangles on Heiman; 773,440 of 3.7 million on the large plan.
- **Fix:** flat cards for trees beyond the site; cap their count by distance.
- **Gain:** about 30% fewer triangles in Rendering. Frame-rate effect unverified without a GPU.
- **Effort:** M.

### 14. P2. A new WebGL renderer is made on every rebuild. **Local/code only.**
- **Evidence:** `createStage` constructs a `WebGLRenderer` each time (`stage.ts:78`), so shaders recompile and textures upload again after every toggle. It is only 0.04 to 0.06 s of script time here; the GPU-side cost is unverified.
- **Fix:** keep one renderer per canvas and swap the scene.
- **Effort:** S to M.

### 15. P3. 147 unassigned pads are 147 meshes and materials. **Local/code only.**
- **Evidence:** 156 site meshes and 153 materials on the large plan in Review, against 26 on multifamily.
- **Fix:** merge pad fallbacks into one mesh and hide per home by vertex group.
- **Effort:** S.

### 16. P3. Ground texture repeats visibly from the air in Rendering. **Seen live**, light quality only.
- **Evidence:** repeating yellow-green blotches across the ground in `audit/perf/live_small_3_rendering.png` and `small_4_rendering.png`. This device gets the light quality (no GPU); the look on a GPU machine is unverified.
- **Fix:** fade the detail texture with distance or blend two scales.
- **Effort:** S.

### 17. Unverified. The tab crashed on the 147-lot plan under repeated builds.
- **Evidence:** my timing harness built the model about ten times in one page and Chromium reported "Target crashed". A normal session does not do this, but every toggle and tab return builds a fresh model, and each grading keeps a height cache of up to 3 million entries (`terrain.ts:1309`, `1664`). Memory growth across toggles was not measured.

### Not defects
- **Dev only:** React StrictMode builds the model twice on every mount, and a dev-only effect recomputes earthwork (`RenderView.tsx:167`). Neither runs in production; the live site built once per open.
- **Good as is:** frames are drawn on demand, not every tick; shadows update only when asked; site geometry is merged to 26 to 91 meshes; trees and cars are instanced; orbit and selection do not rebuild anything.
- **Outside this slice:** in Review the "Buildings A B" chip covers the end of the 3D toolbar at 1,500 px width (`audit/perf/mf_top_review_370m.png`).
- **Possibly audit load:** "Massing context unavailable" and "8 catalog homes did not load" appeared in the killed first live run.

## Options compared

| Option | Expected gain | Effort |
|---|---|---|
| Camera-fitted near and far planes (finding 2) | Removes stripes and speckle at all distances | S |
| Merge and instance home models (3) | About 16,500 draws to about 80 | M |
| Plan lines as an overlay (6) | 4 to 11 s per click to instant | S |
| One model data and grading shared by all tabs (5) | One grading fewer per plan, 1 to 11 s | S to M |
| Keep the model across tab switches and looks (4, 10) | 8 to 25 s per return to under 1 s | M |
| Faster wall scan and ground cut (7, 8) | Build about 30 to 40% shorter on street plans | S + M |
| Staged build: ground and buildings first | First picture in 1 to 3 s | M |
| Web worker for grading and geometry (1) | No frozen page | L |
| Shared height grid, one ground mesh per finish (9, 11) | 25 to 40% of scene build; ends stacked layers | L |
| Coarser ground lattice (3 m to 4 or 5 m) | Fewer ground triangles, but visible facets on slopes; not recommended before finding 9 | S |
| Tree cards beyond the site (13) | About 30% fewer triangles in Rendering | M |
| Lazy surroundings | Scene build without surroundings was 1 to 2 s shorter on Heiman, no gain on multifamily | M |
| Per-frame work | Nothing to drop: drawing is already on demand | none |

## Files

All under `/tmp/claude-0/s/875832778877/scratchpad/audit/perf/`:
- `perfrun.cjs`: local timing, re-runnable. `node perfrun.cjs <fid> "<address>" <zoning> <name> [floodway]`. Writes `<name>.json` and `<name>.cpuprofile`. Set `MIN_VARIANTS=1 NO_LAYERS=1` for very large plans.
- `analyze.cjs`: `node analyze.cjs <name>.cpuprofile [rootFunction]` prints inclusive and self time by function.
- `extra.cjs`: layer stacking in both looks and home-model make-up. Writes `extra_<name>.json`.
- `artifacts.cjs`: the same top view from three distances.
- `liverun.cjs`: live-site run; must go through `audit/live_run.sh`. Writes `live_<name>.json`.
- Results: `small.json`, `small_run2.json`, `mf.json`, `large.json`, `extra_*.json`, `artifacts_mf.json`, `live_small.json`, `live_mf.json`, and the screenshots named above.

No test file was left in the repo.
