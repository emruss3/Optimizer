# One ground mesh from the grading plan: the build plan

Date 2026-12-10. Judged from three designs (`design-exact.md`, `design-fast.md`, `design-steps.md` in this folder), each checked against the code of the PR #501 branch (`claude/eager-bell-SSYei`, checkout `/tmp/claude-0/s/875832778877/scratchpad/gm/exact`), the prototypes and the harness runs. Nothing in the repository was changed. Paths are under `src/features/site-plan/` unless they start with `/` or `docs/`.

## 1. Decision

**Base: the speed-first design (the cell mesh).** One typed-array mesh: the plan read once on a 3.3 ft lattice, square cells from 26 ft down to 3.3 ft, cells cut on the plan elements' own lines, the finish of each piece chosen by priority, one height per side of every line, a vertical face where the two sides differ.

Why this one:
1. It is the only design whose end state was measured to be both faster and smaller than today: 2400 W Heiman, the whole ground with neighbours, 112,459 triangles in 1.0 to 1.4 s, against 535,440 ground triangles and 8.5 s inside `drape` plus `cutGround` (I re-read `fast-out/proto_sf550510.json`: the numbers are as reported).
2. It needs no polygon boolean operations and no new library. Overlapping, touching and slightly-off polygons are settled by "which finish is highest at this piece's middle", which cannot throw.
3. Every point is drawn once by construction (drawn area equals window area; 0 holes in 99,858 samples).
4. Its weak side is open lawn (8.3% of the parcel more than 1 in off at 2400 W Heiman, p99 3.8 in, against 64.9% and 17.6 in today). That is a tolerance with a knob, not a structural limit, and the lines are exact.
5. It has two real defects (section 3, items 1 and 2). Both are a few lines to fix and both get a unit test in the step that adds the module.

**Order of merges: the small-steps design's discipline**, including its measured first merge (lawns cut open as polygons: 8.4 s to 3.8 s with every harness table unchanged), which lands before any mesh code.

**From the exactness-first design: its findings about the plan and its height rules, not its mesh.** Its mesh is slower than today by its own account, needs two new libraries, and could not force 30 plan lines into the triangulation at 2400 W Heiman.

### Scores (5 best)

| | Exact against the plan | Build time and triangles | Risk per merge | How soon the owner sees it | Old code deleted |
|---|---|---|---|---|---|
| exact | 5 (99% of the parcel within 1/4 in, measured) | 1 (prototype 5 to 89 s; in-place time never measured; own estimate is slower than today) | 2 (two libraries; lines that fail; steps 1 and 2 change nothing on screen) | 1 (first visible change at its step 3) | 5 |
| fast | 3 (lines exact; lawn p90 0.8 in, p99 3.8 in) | 5 (measured 5 times fewer triangles, 6 to 8 times less ground time) | 3 (first scene step is large; riders stay on old code beside it) | 3 (behind a flag until its step 3) | 5 |
| steps | 3 at the end (lawn within 2 in by design), 2 on the way | 3 (step 1 measured faster; step 2 measured more triangles, 622,499 against 548,138; steps 3 to 6 not prototyped) | 5 for step 1, 3 after | 5 (step 1 halves the build at once) | 3 (keeps `put()`, earcut sheets and per-sheet laying to the end) |

## 2. What is grafted

From **steps**:
- Step 1 and 2 below: the harness rows first, then lawns, neighbours' lawns and the far plate cut open as polygons so they skip `cutGround`. Measured in the scene, tables T2 to T9 identical (I diffed `runs/gm-steps-base/tables.md` against `runs/gm-steps-s1/tables.md` for 2400 W Heiman: no difference).
- A cutter must keep its holes and must be something that is drawn (the alley-loop island: 1,311 hole samples at 2622 W Heiman until fixed). The harness hole count gates every step.
- The curb finding: with exact heights a curb seated on the ground beside the paving stands 12.2 in over the street; it must be seated on the paving's edge (`curbSeat`).
- The swept curb section (`curbAndGutter`, `streetDetails.ts:552`) stays as the picture of a curb, fed three heights per station from the mesh line (paving edge, paving edge plus 6 in, ground behind), instead of a bare face. The mesh draws the plain face only in Review.
- Who cuts whom today: a graded walk cuts a driveway, a driveway cuts a plan walk (`siteScene.ts:1024`).
- Report cut and fill before and after in any pull request that changes the plan.

From **exact**:
- `Grade.padRings`: the ring each pad was actually levelled on (the convex hull, `terrain.ts:833`), in the plan's order. The mesh's pad regions use these, not the building polygon.
- Side heights by two reads (2 in and 4 in inside the side, carried to the line) where one read leaves the two sides between 3/16 in and 1 in apart. One read 3/4 in off the line is 1/4 in wrong on a 3:1 slope, per side.
- The street centre line as a crease line (without it the crown was 5.6 in off at p99 before refinement).
- Level and plane regions (pads, courts, tied aprons) are not tested for accuracy: their cells are as large as their outline allows.
- `stats.steps`: every drawn step, by the two finishes it lies between, length and height, for the grading report. "A step in the picture is a step in the plan."
- The rollout order: court and townhome plans first, street plans only after the driveway-mouth fix in the plan.
- The three plan defects the lifts hide (driveway mouths, no curb in court plans, ungraded house walks), as owner decisions.
- One mesh per grading, kept for both looks.

## 3. What is rejected, and why

Claims the code or the measurements do not support:

1. **fast: "cracks at cell borders are contained by construction".** The prototype gives a vertex that a neighbouring cell put on a cell's edge the height interpolated along that edge (`groundMeshProto.ts:322`), while the neighbour holds the same point at the plan's height. The two surfaces share the point in plan and differ in height: a slit. The area check and the hole count cannot see it. Fix in step 3: the vertex keeps its own height on both sides; unit test that every top edge has a partner at the same two heights or a face that spans the difference.
2. **fast: "the townhome pads are off the plan by up to 12.7 in because the plan disagrees with itself".** The prototype's pad region is the building polygon with the pad level as its own height (`proto.test.ts`, the `p.building` branch); the plan levels the convex hull, and where two hulls overlap the first building in the list wins (`terrain.ts:1245`, `:1530`). The mismatch is at least partly the prototype's. Fix: `padRings`, and the rule in item 3.
3. **All three: the rank tables put pads above paving. exact adds that its order "follows the plan's own precedence". It does not.** On street plans the plan's order is street, pad, graded walk, verge, driveway, other paving (`terrain.ts:1236-1260`); on court plans it is street tie, graded walk, court plane, pad (`terrain.ts:1515-1535`). Rule for the build: **the finish table decides only what a piece looks like; its height is always the plan's own reading on that side.** A region's own height function (pad level, court plane, walk) is allowed only as a shortcut, and a test checks it against `grade.terrain.heightAt` at every region vertex on the captured plans (within 1/16 in); a region kind that fails loses its shortcut.
4. **exact and steps: curb above pavement "6.0 / 6.0 / 6.0 in" on street plans.** Two independent measurements of the plan's own step at a designed street's edge read 6.78 in median on 1,297 edges (fast) and 6.5 to 6.7 in at driveway mouths (steps, T4), although `streetDesign.ts:34` says 6 in and `designed()` puts the edge at gutter level. fast's explanation ("plus the fall from crown to gutter") does not match the code either: the crown term is zero at the edge (`terrain.ts:1241`). Until the 0.5 to 0.8 in is explained (open question 1), the gate for street plans is "the drawn step equals the plan's step", not 6.0.
5. **exact: "about 7 s of plan reads at 2400 W Heiman, 3 to 4 s slower than today".** It rests on 6 to 8 microseconds per read. fast measured 1.4 microseconds cold on the same plan and 5.5 at 468 Ponder (exact: 33). Neither estimate is a measured build; the only measured exact-mesh times are 5 s, 59 to 89 s and 9.8 s.
6. **exact: the two libraries are low risk.** `robust-predicates` is installed, as it says; `delaunator` and `@kninnug/constrainautor` are not. With them the prototype still failed to force 2, 4 and 30 lines; the snap step that is meant to cure it was not built. No strong reason for a dependency remains once shared edges are had without one.
7. **steps: "the ground adds no option, the model park is unchanged".** It adds `SiteModelOptions.ground`. The park's key (`RenderView.tsx:835`) is built from named options; a ground switch that can differ between two builds of the same data must be in that key, or a parked model of the other kind is handed back.
8. **fast: lattice nodes on the half metre are "memo hits" in both grading functions.** `stepWalls` runs only on street plans (`terrain.ts:1337`); on court plans nothing has read those points. Harmless, but the read count on court plans is all new reads.
9. **fast: "3/4 in side read: at most 1/4 in".** Per side. Two finishes on continuous 3:1 ground then differ by 1/2 in, over the 3/16 in weld, so a face would be drawn where the plan has none. Cured by the two-read rule grafted above.
10. **All three: the harness tables T2 to T10 with the mesh on.** Predictions. No design ran the harness with a mesh in the scene. The only in-scene harness results are steps' step 1 (measured, kept) and its exact-heights-on-sheets run.

Steps rejected as steps (the claims are true, the step is not worth a merge):
- **steps' step 2 and 3** (exact heights on today's sheets, then a `polygon-clipping` partition). Step 2 raises triangles for a release (622,499 against 548,138), needs the same plan fixes as the mesh, and both are replaced by the mesh. The partition also keeps the risk that `polygon-clipping` throws.
- **exact's refinement by re-triangulation and crease tracing.** Kept only as a later option if `stats.unexplainedSteps` and the lawn tail justify it.
- **fast's step 6 claim that grading falls from 6,698 ms toward 3,000 ms** by sharing the lattice with `stepWalls`: unmeasured; kept as the last, optional step with no number promised.

## 4. Rules the build holds to

1. Height is the plan's (`grade.terrain.heightAt`, read on the side the piece is on). Finish priority never sets a height.
2. A line between two finishes is one set of points for both sides. A point has one height per side; sides within 3/16 in are one height; otherwise a face spans exactly the difference.
3. Nothing ground-like is lifted. Paint (stripes, walk joints, hatch, the parcel line) is the one exception: it lies 3/8 in over the mesh and says so.
4. `model.groundAt` is the drawn top at that point (`mesh.heightAt`). On a line it is the side the point falls in. `mesh.finishAt` tells a caller which side that is.
5. Owners and slots are today's strings (`site`, `lot:3`, `pavement:<id>`, `driveway:<id>`, `court-pavement:0`, `graded-walk:<id>`, `curb:<id>`, `context-parcels`, `ground`, `streets`, `retaining:<n>`, `plinth:<id>`). Tests read them: `groundDatum.test.ts:44`, `curbLines.test.ts:142-285`, `entryWalkParcelReplay.test.ts:28`, `googleTiles.test.ts:58`, `biogarden.test.ts:96`, `mtViewDec08Court.test.ts:48`, `massingData.test.ts:65-81`; `exportJob.ts:187` groups by `owner__slot`; the harness classes by owner prefix and slot.
6. A grading plan defect that the mesh makes visible is fixed in the plan or listed in `stats.steps`. It is never blended away.
7. Every step: harness on the named plans in both looks, hole count 0, T10 not above `runs/final`.

Harness: `REPO=<checkout> <harness>/run_measure.sh <tag> <plans>`. Plans: `sf682644` 4701 Bowfield Dr, `sf550510` 2400 W Heiman St, `sf680001` 0 Union Hill Rd, `th667574` 2622 W Heiman St, `mf553602` 1023 21st Ave N, `p659461` 468 Ponder Pl, `p659512` 451 Ponder Pl, `mf660125` 5525 Mt View Rd. Baseline: `/tmp/claude-0/s/875832778877/scratchpad/audit/grade/runs/final/tables.md`.

## 5. The steps

### Step 1. Measure first: harness in the repository, three new rows, the switch (no change to the picture)

Detail in section 6.

Gate: T1 to T10 on all eight plans equal `runs/final` (times within 15%). New rows recorded as the baseline: T11 at 2400 W Heiman, Review: 548,138 triangles through `put()`, about 3.8 s laying, about 4.3 to 4.6 s cutting.

### Step 2. Lawns, neighbours' lawns and the far plate cut open as polygons (heights unchanged)

Files: `render3d/siteScene.ts` only. The steps prototype patch (`/tmp/claude-0/s/875832778877/scratchpad/gm/steps-prototype.patch`, the `GM_CUT` and `GM_NOCUT` parts) is the working reference, not the code to merge.
- `hardCuts: ClipPolygon[]` built after `slabs` and `walks` exist (`:889-958`): one rectangle per `s.approach` (half width less 0.004 m, or 0 for joined walks and aprons, as `approachCut` does at `:967`), one per pool basin (`poolBasinCut`'s rectangle), one ring per unbroken run of each graded walk's `sections` (new ring when two section middles are more than 8 ft apart).
- `pavedCuts`: `data.polygons` with exactly the filter the paving loop draws (not a building, `SITE[kind]` not grass, no `stormwaterRole`, no `hazard`, not a skipped `illustration:street-connection`), `clipPoly(p.polygon)` **with holes**, in both looks.
- `openTurf(ring, z, color)`: cutters = beds, court, `pavedCuts`, `hardCuts`, and the lot rings when the owner is `site` and lots are drawn; `polygonClipping.difference` in a try/catch that falls back to today's body and counts the fallback in `groundStats`; the sheets it makes carry a flag so `put()` skips `cutGround` for them.
- The Review parcel lawn goes through `openTurf` (today a prism, `:1309`). The far plate (`:1110-1117`) is cut by the parcel, the neighbours' rings and `hardCuts`. Each neighbour lawn (`:1172`) becomes a patch cut by the `hardCuts` its box overlaps.

Test to add (`render3d/openGround.test.ts`): on the fixture of `groundDatum.test.ts`, no up-facing `site|grass` or `lot|grass` triangle has its middle inside a paving polygon, an approach rectangle or a graded walk; a paving polygon with a hole leaves lawn in the hole; a throwing ring falls back and is counted.

Gate, all eight plans, both looks:
- T2 to T9 identical to step 1's run. Holes 0. Fallbacks 0.
- T11 at 2400 W Heiman, Review: cutting under 0.5 s (measured 0.36 to 0.4), triangles about 461,693.
- T10 Review: 2400 W Heiman at or under 4.5 s (measured 3.8 to 4.3, from 7.3 to 8.4); 1023 21st Ave N under 5.0 s (measured 4.8 from 5.6); 2622 W Heiman under 1.0 s (0.8 from 1.5); 451 Ponder under 2.2 s (1.9 from 3.0). T10 Rendering at 2400 W Heiman under 7.5 s (7.2 from 12.4).

This code is deleted in step 8. It is worth one small merge because it halves the build now and its cutter lists are the test oracle for the mesh's finish table in step 4.

### Step 3. The mesh module, not yet in the scene

Files:
- `render3d/terrain.ts`: `Grade.padRings: Map<string, Array<[number, number]>>`, filled in `gradeSite` and `gradeDesigned` from `buildings[i].ring`, in list order.
- `render3d/groundMesh.ts` (new; no three.js, no DOM): `buildGroundMesh(plan, regions, lines, window, opts): GroundMesh` with the interfaces of `design-fast.md` section 2, started from `/tmp/claude-0/s/875832778877/scratchpad/gm/fast/src/features/site-plan/render3d/groundMeshProto.ts`, with these changes:
  - a vertex on a cell edge keeps its own height on both sides (rejected claim 1);
  - side heights by the two-read rule; `exact` functions only as checked shortcuts (rejected claim 3);
  - `GroundLine` kinds `crease` and `wall`; level and plane regions not tested;
  - typed arrays, indexed groups per (owner, slot), `leafOf` for `heightAt`, normals summed from the triangles, `finishAt`, `rim`;
  - `stats`: triangles, plan reads, cells, `openEdges`, `steps[]`, `unexplainedSteps`, `shortcutMisses`, ms per phase.
- `render3d/groundMesh.test.ts` (synthetic plans): drawn area equals window area to 1e-6; `stats.openEdges` is 0 on a plan with a bend that forces 26 ft cells beside 3.3 ft cells; a plane gives only root cells and is reproduced to 1e-6; a 6 in step along a square gives four faces of exactly 6 in and no others; a 3:1 slope crossed by a finish edge gives no face; two overlapping rings give the higher priority; two rings 1/2 in apart leave no lawn thread between two pavings; `heightAt` equals the triangle under the point on both sides of a step.
- Harness: `mesh.test.ts.txt` beside `measure.test.ts.txt` builds the mesh from a captured plan (regions as in the prototype's `proto.test.ts`, pads from `padRings`) and prints mesh against plan.

Gate: harness tables unchanged (the scene does not use the module). Mesh test, 2400 W Heiman, whole ground with neighbours: at most 115,000 triangles, at most 1.5 s, at most 8.3% of the parcel over 1 in and 0.2% over 6 in, 0 holes, 0 open edges. 468 Ponder: at most 23,000 triangles, at most 3.9% over 1 in. 2622 W Heiman: pad regions within 1/16 in of the plan; if not, the remaining figure is the plan's (overlapping hulls) and goes to open question 3.

### Step 4. The mesh in the scene behind the switch: tops only

Files: `render3d/groundRegions.ts` (new: `groundRegions(data, grade, opts): { regions, lines, window }`), `render3d/siteScene.ts`.
- Regions: far ground, neighbours' parcels, parcel lawn, lot lawns, greenspace, wetland and plain stormwater turf, plan walks, driveways, court pieces (one height class), drives, streets, pads (`padRings`, not emitted under a building). Not emitted, only cut out and classified: approach slabs, pool basins, ponds, graded walks (their own triangles are drawn as today, so `graded-walk:<id>` parts stay).
- In `buildSiteModel` when the switch is on and the plan is graded, not `referenceGrade`, not `flatDisplayGround`, not `existingGround`: build the mesh after `gradeMassingSite` (`:814`); `lifted = laid`; `yardZ`, `parcelLawnZ`, `slabTop`, `housePavement` and `approach.pavement` are 0; `groundAt = mesh.heightAt`; skip `openTurf`, the far plate, neighbours' lawns, the court sheet and the paved prisms; push the mesh's groups as parts or into the bins. Curbs keep `curbAndGutter` with `laidWith.seat` over `mesh.heightAt`. Paint is laid with `drape(..., exact)` on `mesh.heightAt` at a 3.3 ft pitch, 3/8 in up.
- Cars: `seatVehicle(spot, groundAt)` for all; the `courtAt` and `housePavement` branches are bypassed on this path.

Tests: `groundRegions.test.ts`: on the fixture, `mesh.finishAt` agrees with the top class of the step 2 model on a 3.3 ft grid at 99% or better, the rest listed by pair; owners and slots of the ground parts are a subset of today's. Existing tests that pin lifts (`groundDatum`, `fittedApronHeight`) get a second case for the switch.

Gate, switch off: all tables equal step 2's. Switch on, `sf550510 p659461 th667574`, both looks:
- T1b (the drawn surface): 2400 W Heiman median 0.05 in, at most 8.3% over 1 in; 468 Ponder at most 3.9%.
- T2: lawn median within 0.25 in of 0, p05 to p95 inside -1.7 to +1.7 in (today -11.2 to +11.2 at 2400 W Heiman); street asphalt inside -0.4 to +0.4; driveway inside -0.3 to +0.3.
- T4 "drawn less plan": within 0.3 in of 0 on pad/lawn, driveway/lawn, court/lawn rows.
- T5 own streets: running grade within 0.3% of the plan's, cross slope p95 within 0.3% of the plan's.
- T7: "end within 1 in of what it meets" unchanged on every row.
- T8: the drawn column equals the plan column within 0.5 in; houses with drawn ground over 12 in above the floor: 0 at 2400 W Heiman.
- T9: no pair of two ground finishes. T12: 0 sq ft drawn twice among ground classes, holes 0, `openEdges` 0.
- T10 Review: 2400 W Heiman at or under 3.0 s (aim 2.0), 468 Ponder at or under 2.0 s. T11: ground triangles at 2400 W Heiman at or under 160,000.
- `stats.steps` printed: the 6.5 in step across driveway mouths will be on it. That is expected here and is why street plans do not go on by default until step 6.

### Step 5. Plan fix: the driveway apron through the curb (independent of the mesh; can merge any time before step 7)

File: `render3d/terrain.ts`, `designed()` near `:1249`: inside a driveway ring, between the pavement edge and the back of the planting strip, the plan ramps from the gutter to the walk's level instead of holding the curb. Earthwork before and after in the pull request.

Test: `terrain` unit test on a one-street, one-driveway fixture: the plan's step across the driveway mouth is under 1 in; beside the driveway it is unchanged.

Gate, `sf550510 sf682644 sf680001`: T4 `street / driveway` plan step from about 6.5 in to under 1 in; T6 unchanged; cut and fill change reported (expected small); every other table unchanged with the switch off.

### Step 6. Curbs, walls and pad edges as mesh lines (switch on)

Files: `groundRegions.ts`, `groundMesh.ts`, `streetDetails.ts`, `siteScene.ts`.
- Each `CurbLine` (`curbLines.ts`) is a mesh line. Where the plan has no step there (courts, townhome drives): a 6 in band region on the unpaved side at paving edge plus `CURB_HEIGHT_M`, and a gutter band on the paving side at the paving's own height. `curbAndGutter` takes its three heights per station from the mesh line; `curbSeat`, the `laidWith` argument of `put()` and the pan's 5/8 in lift go on this path.
- `grade.walls` paths as `wall` lines, side heights read 20 in off the line; faces owned `retaining:<n>`; `retainingWallFace` bypassed.
- Pad faces owned `plinth:<id>`; `gradeContactTriangles` reads `mesh.heightAt`.
- The street centre line and the ring 10 ft off each pad as crease lines, each kept only if T1b improves on the three plans (the pad ring measured mixed: 8.3% to 7.3% over 1 in but p99 3.80 to 3.86 in).

Tests: `curbLines.test.ts` cases repeated with the switch on (curb top 6.0 in over the paving edge at every station, to 1/16 in); a wall fixture: the face's top and bottom equal the mesh on each side at every vertex.

Gate, switch on, add `p659512 mf553602`:
- T3 on court plans: curb above pavement 6.0 / 6.0 / 6.0 in. On street plans: equal to the plan's own step within 0.1 in, and that number reported (open question 1).
- T2 curb top on courts 6.0 in over the paving; T9 `curb / site` and `curb / pavement` pairs 0 sq ft.
- Near walls: worst mesh-against-plan under 6 in (29 in in the prototype without wall lines); T8 wall pieces and lengths unchanged.
- T10 not above step 4's.

### Step 7. On by default, by plan type; one mesh for both looks

- Court and townhome plans (graded by `gradeSite`) first; street plans (`gradeDesigned`) in the same or the next merge, only after step 5.
- The look-independent arrays kept in a `WeakMap<Grade, ...>` beside `gradedModels` (`terrain.ts:801`), keyed also by the options that change regions, so Review to Rendering does not rebuild the ground.
- Stills of three plans in both looks attached to the pull request: drives that stood as slabs now lie flush; the owner should see that before it is the default.

Gate, all eight plans, no switch: every number of steps 4 and 6 on every plan; T10 Review at or under `runs/final` on every plan and at or under 3.0 s at 2400 W Heiman (7,333 ms), 2.0 s at 468 Ponder (4,265 ms); T10 Rendering at or under `runs/final`; second look of the same plan: ground build under 0.1 s.

### Step 8. The surroundings and the public street tie; delete the old path for graded plans

- Regions for inferred streets, mapped road ribbons and verges, frontage apron bands, each height checked against the plan as in rule 1; the `road` and `contact` branches of `put()` (`:1001-1015`) go; mapped-street curb and walk solids are seated on `mesh.heightAt`.
- Deleted for graded plans: `GROUND_DATUM_M` and the lowered ground, `openTurf`, `openAroundPavementAndBeds`, the court union, step 2's cutters, ground uses of `cutGround`, `walkCuts`, `apronCuts`, `seatDriveApron`, `rampApron`, `joinedPavement` for drawing.

Gate: T5 public-street rows at 1023 21st Ave N: drawn running grade equals the plan's (16.5% drawn against 10.6% today), "3D above plan" under 0.5 in (up to 28.6 in today). T4 `drive / drive[streets]` equals the plan's own step and is listed in `stats.steps` (5525 Mt View Rd: 39 in, the plan's). T9 `graded-walk / streets` pairs 0. T11 total triangles at 2400 W Heiman under 200,000.

### Step 9. Ponds, satellite ground, approved grades, display yards; the lattice goes

- Pond bands as regions sharing the basin's height function, rim on the plan; the satellite photo as the finish of off-site regions; `referenceGrade`, `flatDisplayGround` and `existingGround` through the same mesh with their surface as the plan.
- Deleted: `latticeHeight`, `drape` for ground (kept, renamed, only if paint still uses it), `cutGround`, `groundLayers.ts` down to the paint offset.
- A capture of an approved-grade plan and of the 147-lot plan added to the harness set for this step.

Gate: T9 `pavement / stormwater` (2,567 sq ft at 2622 W Heiman) and `pavement / wetland` (28,102 sq ft at 0 Union Hill Rd) 0 sq ft; `referenceGrade.test.ts` and `biogarden.test.ts` pass with their numbers updated in this pull request; the 147-lot plan: ground under 300,000 triangles (lawn alone is 722,046 today) and T10 under today's.

### Step 10 (optional). Off the main thread; a tighter lawn

- `groundMesh.ts` in a worker beside the grading.
- If the owner wants open lawn closer than p99 3.8 in: 3.3 ft break cells (measured 5.4% over 1 in for 60% more triangles) or tracing the plan's creases and off-line steps as lines (exact's idea), chosen by `stats.unexplainedSteps` and T1b.

Gate: no table moves except T1b and T10.

## 6. Step 1 in detail

Purpose: every later step is judged by numbers that today either do not exist or measure the wrong thing (T1 reads `latticeHeight` itself, `measure.test.ts:58`, so it cannot move when the drawing does), and the harness that produced `runs/final` lives only in a scratch folder that a restart can clear.

1. **Harness into the repository.** Copy `/tmp/claude-0/s/875832778877/scratchpad/audit/grade/measure.test.ts` over `docs/audit/2026-12-10/grade-harness/measure.test.ts.txt` (the two differ today; the scratch copy is the one that made `runs/final`), and `tables.py` beside it. `run_measure.sh`: `HERE` becomes the script's own folder, `REPO` defaults to the repository root, results go to `runs/<tag>/` under a path given by `OUT` (default: the scratch folder), so no results are committed. Check: a run tagged `step1` on all eight plans gives tables equal to `runs/final`.
2. **`render3d/siteScene.ts`.**
   ```ts
   export interface GroundStats {
     layMs: number;                       // time inside drape/lift in put()
     cutMs: number;                       // time inside cutGround in put()
     triangles: Record<string, number>;   // by `${owner.split(':')[0]}|${slot}`, counted in put()
     fallbacks: number;                   // polygon cuts that fell back (step 2)
     mesh?: { triangles: number; planReads: number; cells: number; openEdges: number; unexplainedSteps: number;
              steps: Array<{ between: [string, string]; lengthFt: number; maxIn: number }>; ms: Record<string, number> };
   }
   // SiteModel gains:        groundStats: GroundStats;
   // SiteModelOptions gains: groundMesh?: boolean;
   export const groundMeshOn = (opts: SiteModelOptions): boolean   // opts.groundMesh, else GROUND_MESH=1 (node) or VITE_GROUND_MESH=1; read once per build
   ```
   In `put()` (`:981-1036`): `performance.now()` round the laying branch (`:1012-1016`) and round `cutGround` (`:1024`); add `position.count / 3` to `triangles[...]` just before the part is kept. `groundMeshOn` is exported and unused in this step.
3. **`render3d/RenderView.tsx:835`**: add `groundMeshOn({})` to `modelKey`, so a parked model built one way is never handed to a view that wants the other.
4. **Harness rows** (`measure.test.ts.txt`, `tables.py`):
   - **T1b. The drawn surface against the plan.** On T1's own sample points inside the parcel: the top up-facing triangle of the ground classes less `grade.terrain.heightAt`: median, p90, p99, max, share over 1 in and over 6 in, both signed median and absolute spread. A second line: `model.groundAt` less that same drawn top (what trees and cars stand on against what is seen).
   - **T11. Triangles and time.** `model.groundStats`: triangles by class (top 12), laying ms, cutting ms, fallbacks, and the mesh's own stats when present.
   - **T12. Drawn more than once, and gaps.** Parcel area where two or more ground classes have an up-facing triangle over the same point at any height (T9 only counts those within 1/4 in); the hole count the harness already keeps (`R.M1b_holes`) as a column; `mesh.openEdges` when present.
5. **Test** `render3d/groundStats.test.ts`, on the fixture of `groundDatum.test.ts:36-41` with `keepParts`: the sum of `groundStats.triangles` equals the triangles of `model.parts` that went through `put()`; `layMs` and `cutMs` are finite and not negative; `groundMeshOn({ groundMesh: true })` is true and `groundMeshOn({})` is false with no environment variable.

Gate: T1 to T10 on all eight plans, both looks, equal `runs/final` (times within 15%; T10 at 2400 W Heiman 7,333 / 11,508 ms, 468 Ponder 4,265 / 5,191 ms, 0 Union Hill Rd 1,887 / 4,312 ms). T11 at 2400 W Heiman, Review: 548,138 triangles, laying about 3.8 s, cutting about 4.3 to 4.6 s. T1b and T12 are recorded as the "before" every later step is compared with. `npm run typecheck` and the existing tests pass untouched.

## 7. Open questions

For the owner:
1. Driveway mouths: the plan carries the curb across every driveway (a 6.5 in step). Step 5 makes it a ramp in the plan. It moves a little earth and reaches the pro forma. Go ahead?
2. Court plans have no curb in the plan: the ground behind a court's curb is flush with the paving, so a true 6 in curb stands 6 in over the lawn behind it. Raise the ground behind curbed edges in the plan (moves earth), or accept the curb standing proud?
3. Pads are levelled on each building's convex hull, and where two hulls overlap the first building wins. Should the plan level the true footprint? (Seen on the townhome plan.)
4. House front walks are not graded by the plan; the ground under them is the jagged meeting of two pads' slopes (p99 3.9 in in those strips). Grade them as ramps like driveways?
5. Open lawn away from any line: within 1 in on about 92% of the parcel and within 3.8 in at p99 for about 112,000 triangles, or tighter for more triangles and time (step 10)?
6. Drives will lie flush with the lawn where the plan has no step (they stand as slabs today). Confirm from the stills in step 7.
7. Which parcel is the 147-lot plan, so it can be captured into the harness set?

For the builder:
1. Why does the plan step 6.5 to 6.8 in at a designed street's edge when `streetDesign.ts:34` says 6 in? Find it before step 6; it decides whether T3 on street plans can read 6.0.
2. Does the hanging-vertex fix need 2:1 balance between neighbouring cells to keep shading clean, or is the fan enough? Decide from a still in step 4.
3. Paint on the mesh: `drape` at a 3.3 ft pitch plus 3/8 in and a depth offset on the material, or cutting each ribbon along the mesh's own edges? The first is in the plan; check stripes on a crowned street in step 4.
4. The cold cost of one plan read: 1.4 microseconds (fast) or 6 to 8 (exact) at 2400 W Heiman. Measure it in step 3; the read budget depends on it.
5. T7's "within 1 in" count with every lift at zero: `approachGeometry` reads `groundAt` at the end point, which may now fall exactly on a line between two finishes. Use `finishAt` to read the paving side if a row drops.
6. The switch in a browser: `VITE_GROUND_MESH` at build time, or a query parameter for side-by-side review?
