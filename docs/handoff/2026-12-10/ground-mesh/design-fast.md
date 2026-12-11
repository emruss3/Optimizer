# One ground mesh from the grading plan: the speed-first design

Date 2026-12-10. Design only; nothing was merged. Code read on branch `claude/eager-bell-SSYei` (PR #501) in the
checkout `/tmp/claude-0/s/875832778877/scratchpad/gm/fast`. A working prototype of the core (not wired into the scene)
is in that checkout and its numbers are in section 9.

## 0. The design in short

1. Sample the grading plan once on a square lattice (3.3 ft pitch), lazily, into one typed array.
2. Cover the ground with square cells from 26 ft down to 3.3 ft: a cell is split only where the plan bends more than
   1/2 in inside it, or where an edge between two finishes crosses it.
3. Paint the finish (lawn, lot lawn, asphalt, concrete, pad ...) of every lattice square with a scanline fill, highest
   priority last. A cell no edge crosses is two triangles in that finish.
4. A cell an edge crosses is cut on that edge. Each piece asks "which finish am I in" by priority, so overlapping and
   touching polygons need no boolean operations.
5. A vertex on an edge has one height per side, read from the plan on that side. Where the two sides agree they are
   welded; where they differ a vertical face is drawn between them. That face is the curb face, the wall face or the
   pad edge. Nothing is lifted.
6. `groundAt` becomes a lookup into this mesh, so trees, cars, stoops and walk mode stand on exactly what is drawn.

Measured on the prototype (2400 W Heiman): the whole ground, neighbours included, is 112,459 triangles built in about
1.0 to 1.4 s, against 535,440 ground triangles and 8.5 s in `drape` plus `cutGround` today. The share of the parcel
drawn more than 1 in off the plan falls from 64.9% to 8.3%; more than 6 in off, from 15.2% to 0.2%. Every square foot
is drawn exactly once (drawn area equals window area to under 0.01 sq ft on 2.16 million sq ft).

## 1. What is there today (read, with lines)

- `render3d/siteScene.ts:797` `buildSiteModel`. The grade comes from `gradeMassingSite(data)` (`:814`).
  `laid` is the plan surface (`:829`), `lifted` is the plan lowered by `GROUND_DATUM_M` (`:843`,
  `groundLayers.ts:49`), `lattice` is 6 m live and 3 m for an approved grade (`:835`), and
  `groundAt = latticeHeight(lifted, x, y, lattice)` (`:846`). `latticeHeight` (`terrain.ts:139`) calls the plan
  three times per query when no cache is passed, which is how `groundAt` is called.
- `put()` (`:981` to `:1036`) lays every part: `drape(painted, lifted, lattice)` for the default case (`:1016`), exact
  drape at 3 m / 1.5 m for courts, the public street tie and frontage contact (`:1012` to `:1015`), `lift` for
  buildings. Then `cutGround` removes approach slabs, pool basins and graded-walk triangles from ground sheets (`:1023`).
- Ground sheets, each its own geometry at its own lift: far plate (`:1110` to `:1117`), inferred streets (`:1131`),
  neighbour lawns (`:1172`), mapped road verge and asphalt ribbons (`:1246` to `:1248`), parcel lawn through
  `openTurf` (`:1088`, `:1308`), lot lawns (`:1336`), graded walks from their own triangles (`:1376`), walk ribbons
  (`:1393`), the court as a `polygonClipping.union` of its pieces (`:1072`, `:1406`), every other paved polygon as a
  `prism` slab with sides (`:1553` to `:1565`), wetland and stormwater turf (`:1422`, `:1489`), curbs from
  `data.curbs` through `curbAndGutter` seated by `curbSeat` (`:1622` to `:1627`), stripes (`:1638`).
- `drape` (`terrain.ts:160`): arrays of arrays, three slicing passes (x, y, x+y) per triangle, then per vertex one
  lattice read and, for every up-facing vertex, four more plan reads for the normal (`terrain.ts:249`).
- `cutGround` (`streetDetails.ts:42`): per triangle a Set, a sort and a map (`near`, `:86`).
- The plan: `gradeDesigned` (`terrain.ts:1112`, surface `designed` at `:1236`, memo at `:1309`: keyed to the
  centimetre, 3 million entries) and `gradeSite` (`terrain.ts:1392`, surface `shaped` at `:1515`, memo at `:1664`).
  `stepWalls` (`terrain.ts:748`) reads the plan at `(i + 0.5, j + 0.5)` on a 1 m grid round every pad and drive.
  Exact per-finish heights already exist: `grade.pads`, `grade.pavementHeightAt` (`terrain.ts:1510`),
  `FinishedWalk.heightAt` and `.sections` (`walkGrading.ts:18`), `frontage.apronAt / roadAt / roadSurface`.
- Readers of the ground: `model.groundAt` in `RenderView.tsx:230, 361, 372, 395, 578, 595, 616, 681`,
  `streetWalk.ts:53, 100`, `still.ts:79`, `exportJob.ts:283`, `kit/compile.ts:133`; inside the scene at
  `:876, :1423, :1434, :1656, :1667, :1690, :1706, :1780, :1892, :2086`. Parts and owners: `exportJob.ts:178` to
  `:221` groups by `owner__slot`; the harness classes parts by owner prefix and slot (`measure.test.ts:34`).
  The model park (`modelPark.ts`) keys a model by the data object and an option string and only calls
  `releaseGpu` / `dispose`.
- Libraries: `polygon-clipping` and `@turf/turf` are in `package.json`; earcut ships in three. No constrained
  triangulation library is present, and none is needed below.

Baseline measured in the same checkout, Review look, `keepParts` (section 9): 2400 W Heiman model 8,860 ms, of which
`drape` 3,850 ms in 361 calls and `cutGround` 4,642 ms; 535,440 of 548,138 triangles are ground. 468 Ponder Pl: 6,788
ms, `drape` 2,481, `cutGround` 3,201; 278,919 of 357,395 triangles are ground.

## 2. Data structures

New file `render3d/groundMesh.ts`. No three.js import, no DOM: it takes functions and rings and returns typed arrays,
so it can later run in a worker unchanged. New file `render3d/groundRegions.ts` turns `MassingData`, `Grade` and the
scene options into the inputs. `siteScene.ts` keeps a thin adapter that wraps the arrays in `BufferGeometry`.

```ts
// groundMesh.ts
export interface GroundRegion {
  owner: string;            // exactly today's owner strings: 'site', 'lot:3', 'pavement:<id>', 'driveway:<id>', ...
  slot: string;             // today's bin key: 'grass|flat', 'fresh-asphalt|flat', 'concrete|flat', 'plain|flat' ...
  color: readonly number[]; // what put() paints with
  priority: number;         // higher wins where rings overlap
  rings: number[][][];      // outer ring and holes, model metres, as the plan element gives them
  heightClass: number;      // 0 = open ground (all lawn-like finishes share it); else one per finish or per court
  exact?: (x: number, y: number) => number | null; // pad level, court plane, graded walk, frontage apron, road tie
  paved?: boolean;
  emit?: boolean;           // false: classified and cut out, but a rider draws it (approach slab, pool, pond in step 1)
  maxCellM?: number;        // ponds: 0.5
}
export interface GroundLine {            // an edge with no change of finish
  kind: 'crease' | 'wall';
  path: number[][];
  owner?: string;                        // 'retaining:<n>' for a wall
}
export interface GroundOptions {
  pitchM?: number;          // 1
  rootCells?: number;       // 8  (26 ft)
  breakCells?: number;      // 2  (6.6 ft): largest cell an edge may cross on the property
  tolM?: number;            // 0.0127 (1/2 in) on the property
  fine: (x: number, y: number) => boolean; // on the property (parcel ring plus 33 ft)
  tolOutM?: number;         // 0.15 (6 in) off the property
  minOutCells?: number;     // 8
  nudgeM?: number;          // 0.02: how far to the side of an edge the plan is read
  weldM?: number;           // 0.005: two sides closer than this are one height
}
export interface GroundGroup { owner: string; slot: string; color: readonly number[];
  position: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint32Array }
export interface GroundMesh {
  groups: GroundGroup[];                 // one per owner and slot: tops, then faces (curb, wall, pad edge)
  heightAt(x: number, y: number): number;        // the drawn top at a point, O(1)
  finishAt(x: number, y: number): number;        // index into regions, -1 open
  rim(region: number): Float32Array;             // xyz loop round a region that is not emitted (pond, approach)
  stats: { triangles: number; planReads: number; cells: number; cellsAtFloor: number; unexplainedSteps: number; ms: number };
}
export function buildGroundMesh(plan: (x: number, y: number) => number, regions: GroundRegion[], lines: GroundLine[],
  window: [number, number, number, number], opts: GroundOptions): GroundMesh;
```

Internal arrays (all typed, sized once from the window):

| Array | Type | Meaning |
|---|---|---|
| `H` | `Float32Array((NX+1)*(NY+1))`, NaN until read | the plan at each lattice node; nodes at `x = ox + i`, with `ox` on the half metre so they are the points `stepWalls` already read (memo hits in `terrain.ts:1319`, `:1669`) |
| `top` | `Int16Array(NX*NY)` | the finish at each lattice square's middle |
| `bins` | CSR pair `Uint32Array` | edge segments per break cell |
| `SX0, SY0, SX1, SY1` | `Float64Array` | the edge segments of all rings and lines |
| `leaves` | `Int32Array` (i, j, size, flags) | the cells |
| `leafOf` | `Int32Array(NX*NY)` | lattice square to cell, for `heightAt` |
| `VX, VY` | `Float64Array`, growable | vertices, unique to 0.1 mm through one number-keyed Map |
| `VH` | small list per edge vertex | (height class, height) pairs |
| `onLine` | Map (line, square) to vertex ids | vertices lying on lattice lines, so every cell edge carries the same vertices on both sides |

Memory at 2400 W Heiman (a 3.6 million sq ft window): `H` 1.4 MB, `top` 0.7 MB, `leafOf` 1.4 MB. If the window
would exceed 4 million nodes the pitch doubles.

## 3. The algorithm, step by step

1. **Regions** (`groundRegions.ts`, replaces the sheet-by-sheet code at `siteScene.ts:1039` to `:1116`, `:1298` to
   `:1336`, `:1404` to `:1566` for ground tops). Priority, low to high: far ground 0; neighbour parcels 5; inferred
   streets 6; mapped road verge 7, asphalt 8; parcel lawn 10; lot lawns 20; hazard, wetland, plain stormwater turf 24;
   greenspace 25; pond 26; walk polygons 40; driveways 50; drive, aisle, parking, bay 60 (the court's pieces share one
   height class, so no `polygonClipping.union` is needed: equal heights weld); streets 70; frontage apron bands 75;
   graded walks 80 (ring from `FinishedWalk.sections`, left side forward then right side back); pads 90; approach
   slabs and pool basins 95 with `emit: false` (this replaces `approachCut`, `poolBasinCut`, `walkCuts` and every
   `cutGround` call on a ground sheet).
2. **Window and lattice.** Window = bounding box of the site polygons plus the survey's extent plus `EASE_M`
   (`terrain.ts:26`), rounded out to root cells. Beyond it the plan is level (`makeTerrain`, `terrain.ts:106`): eight
   large quads carry the far ground to the haze, replacing the halving loop in `drape` (`terrain.ts:209`).
3. **Segments.** Every ring edge and line segment goes into the bins of the break cells it passes through (slab test).
   Segments of one ring that are collinear within 1/16 in are merged first.
4. **Paint.** For each region, lowest priority first, a scanline fill writes its index into `top` at lattice-square
   middles. (Prototype: 40 to 250 ms; it is the cheap way to know the finish of every cell no edge crosses.)
5. **Refine.** For each root cell, recursively: if an edge crosses it and it is larger than the break size, split.
   Otherwise read the plan at the cell's middle and its four edge middles (these are lattice nodes, so each read is
   kept for the children) and compare with the cell's own corners; split when the worst is over the tolerance. Off the
   property the tolerance is 6 in and cells stop at 26 ft. The floor is one lattice square.
6. **Cut.** Each cell an edge crosses starts as one square piece. For each segment in its bins: for each piece the
   segment itself runs through (not merely its extension), split the piece on the segment's line. Pieces stay convex.
   A crossing on a lattice line is computed from the segment alone (`y = ay + (X - ax) * dy / dx`), so the two cells
   that share the line get the same number. This is the rule `cutGround` uses (`streetDetails.ts:100`), done once per
   cell instead of once per sheet per triangle.
7. **Classify.** A piece's finish is the highest-priority region containing its middle (box reject, then ring test).
   A paved region counts a point within 3/8 in of its ring as inside, so a sliver between two paved polygons that are
   a hair apart becomes paving, not a thread of lawn.
8. **Heights.** A lattice node clear of every edge uses `H`. A vertex on an edge gets, for each height class that
   touches it, `region.exact(x, y)` where the finish has one, else the plan read 3/4 in toward that piece's middle.
   A new height within 3/16 in of one already at the vertex takes that one (weld). So two lawns across a lot line
   share a height, a driveway meets its street flush, and a pad 6 in above a court keeps both heights.
   At a wall line the side height is the plan read 20 in off the line on that side (for a `stepWalls` piece those are
   exactly the two samples the wall was found from, so the face drawn equals the wall reported).
9. **Emit tops.** Every polygon (whole cell or piece) first takes in the vertices other cells registered on its
   lattice-line edges, at the height interpolated along its own edge. Then it is fanned: from a corner whose two edges
   took nothing, or from its middle. Whole cells choose the diagonal that fits the plan at the cell's middle (already
   read in step 5). Output goes to the group of `(owner, slot)`.
10. **Emit faces.** Each piece edge is looked up by its two vertex ids; when the second side arrives and a height
    differs by more than the weld, a quad joins them. Owner and finish by rule: paved against unpaved or curb band:
    `curb:<id>` concrete; either side a pad: `plinth:<building>` concrete; on a wall line: `retaining:<n>` concrete;
    else `ground-face` in the lower side's finish.
11. **Normals and UVs.** Normals are summed per vertex and height class from the triangles (smooth lawn, crisp
    edges), replacing the four plan reads per vertex in `drape`. UVs are planar x, y in metres as `turfSheet` gives.
12. **`heightAt`.** `leafOf` gives the cell; a whole cell is two triangles; a cut cell tests its few convex pieces.
    It returns the drawn top on the side the point is on.

Functions replaced when all steps are in: `drape` for ground (`terrain.ts:160`; it stays for the pond's inner shaping
until step 5 and for the satellite plate until step 5), `latticeHeight` (`terrain.ts:139`), `cutGround` for ground
sheets, `openTurf` / `openAroundPavementAndBeds` (`siteScene.ts:1080` to `:1091`), the court union (`:1072`), the
lowered datum (`:843`, `groundLayers.ts:49`) and the lifts in `groundLayers.ts` for anything at plan height,
`curbSeat` (`streetDetails.ts:599`), `gradeContactTriangles` for ordinary buildings (`siteScene.ts:1690`),
`retainingWallFace` (`:1715`), `seatDriveApron` and `rampApron` (`:1558`). Reused unchanged: `gradeMassingSite` and
everything under it, `planCurbLines`, `FinishedWalk`, `frontage`, `streetDetails()` for the mapped street's curb and
walk solids (seated on `heightAt`), `approachGeometry`, `seatVehicle`, the tree code.

## 4. How each kind of edge is represented

- **Pad edge.** The building polygon is a region whose `exact` is `grade.pads.get(id)`. In the plan the ground
  beside a pad starts at pad level and falls 5% (`padTieIn`, `terrain.ts:285`), so on most houses the two sides weld
  and no face is drawn. Where the plan does step (a pad 6 in above its court, measured median 6.1 in at 468 Ponder),
  the face is drawn and owned by `plinth:<id>`.
- **Paving edge, designed streets.** The plan itself steps at the street's edge (`verge()`, `terrain.ts:1197`:
  profile plus 6 in curb). The mesh draws that step as a face: measured 1,297 edges at 2400 W Heiman, median 6.78 in,
  p95 6.82 in, which is the 6 in curb plus the fall from crown to gutter. No curb object is needed for the face.
- **Curb where the plan has no step (courts, townhome drives).** Each `CurbLine` (`curbLines.ts:13`, paving on the
  left) becomes a band region 6 in wide on the unpaved side (the line offset to the right with mitred corners), owner
  `curb:<id>`, concrete, height = paving height at the nearest point of the line plus `CURB_HEIGHT_M`
  (`streetDetails.ts:496`). The front face (exactly 6 in) and the back face (down to the plan's ground) are ordinary
  faces from step 10. A 12 in gutter band on the paving side is a second region at the paving's own height: flush, so
  the gutter-on-asphalt flicker in T9 cannot occur. Where the line is open (drive mouths, walks) there is no band, so
  the opening is real.
- **Walls.** `grade.walls` paths are `GroundLine`s of kind `wall`. Side heights are read 20 in off the line; cells
  within 3.3 ft of a wall are not refined on error (the plan smears the step there). The face is `retaining:<n>`.
- **Walks.** Graded walks: region with `exact = walk.heightAt`. In step 1 it is `emit: false` and the walk's own
  triangles are drawn as today (0 in off, as now); the lawn is cut exactly on its outline and takes the plan's height
  there, which is the walk's (`walkGround`). Plan walk polygons: ordinary paved regions.
- **Ponds.** Step 1: `emit: false`; today's `rainGardenProfile` surfaces are drawn inside and read
  `mesh.heightAt` for the ground. Step 5: bank, media and channel become three regions sharing one height function
  (`shape.z`) with `maxCellM` 0.5; their rim welds to the lawn where `shape.z` equals the ground and shows a face
  where it does not.
- **Public street tie.** The plan's surface already contains the frontage apron and road surface (`terrain.ts:1516`
  to `:1519`). Regions: each apron band (`gradedApron.apronBands` intersected with the ramp polygon, as at
  `siteScene.ts:1507`) with `exact = gradedApron.heightAt`; each mapped road's 24 ft asphalt ribbon and its verge
  with `exact = frontage.roadAt(id, x, y)` where the road is tied, else the plan. The `- .13` correction at
  `siteScene.ts:1007` and the separate 1.5 m exact drape go away.
- **Paint (stripes, walk joints, parcel line, hazard hatch).** Not ground. They stay ribbons, seated on
  `mesh.heightAt` and drawn with a depth bias on the material instead of a geometric lift.

## 5. What keeps working, and how

- **`groundAt`** is `mesh.heightAt`. It is single valued and equals the drawn top. With the mesh on, every lift that
  callers add to it is zero: `yardZ`, `parcelLawnZ`, `slabTop`, `housePavement` (`siteScene.ts:851` to `:856`) and
  `lifted = laid`. That one switch covers the reference curbs (`:876`), wetland plants (`:1423`), the home footprint
  ribbon (`:1656`), plinth contacts (`:1690`, `:1706`), beds (`:1757`, `:1761`).
- **Trees** (`:1892`, `:2086`) add `groundAt` to the matrix: unchanged call, now the drawn lawn. A read costs two
  array lookups instead of three plan evaluations.
- **Cars** (`:1780`): `seatVehicle(spot, groundAt)` for every car; the `courtAt` and `housePavement` branches are
  not needed because a wheel on a court reads the court.
- **Stoops and aprons** (`:1667`): `approachGeometry` reads `groundAt` at the connection, which is the driveway or
  walk it lands on. Its footprint is an `emit: false` region, so nothing is drawn under it.
- **Walk mode, cameras, stills, kit placement, export shots**: all take `model.groundAt`; no signature changes.
- **Picking**: `model.pick` holds building solids only; untouched.
- **`keepParts` and owners**: one part per `(owner, slot)` with today's owner strings, so `exportJob` ids
  (`owner__slot`) and the harness classes (`site|grass`, `lot|grass`, `pavement|asphalt`, `driveway|concrete`,
  `court-pavement|...`, `curb|concrete`, `context-parcels|grass`, `streets|plain`, `ground|...`) are the same names.
  Without `keepParts` the mesh writes straight into one array per slot, skipping `mergeSafe` for the ground.
- **Both looks**: the geometry is the same; the look picks each region's slot and colour (Review: `plain|flat` and
  the lighter parcel) and whether decoration (fringe, soil, stones) is added. The look-independent arrays are kept in
  a `WeakMap<MassingData, ...>` beside `gradedModels` (`terrain.ts:801`), so switching Review to Rendering does not
  rebuild the ground.
- **Model park**: unchanged contract. A parked model keeps the typed arrays that `heightAt` reads (about 4 MB at
  2400 W Heiman); `releaseGpu` disposes the ground meshes like any other.
- **Other modes**: `existingGround` passes the survey as the plan (no faces appear). `flatDisplayGround` passes a
  level plan (every root cell passes; a few hundred triangles). `referenceGrade` plans stay on the old path until
  step 5.

## 6. Exactness: where the ground will equal the plan, and where it will not

Measured by sampling the mesh against `grade.terrain.heightAt` every 2.4 ft inside the parcel (the same population as
the harness's T1; the prototype's own 20 ft lattice column reproduces T1 for 2400 W Heiman exactly: median 1.7 in, p90
7.89, p99 17.61, 64.9% over 1 in, 15.2% over 6 in).

| Plan | Surface | median | p90 | p99 | over 1 in | over 6 in |
|---|---|---|---|---|---|---|
| 2400 W Heiman | today's lattice (T1) | 1.7 in | 7.9 in | 17.6 in | 64.9% | 15.2% |
| 2400 W Heiman | mesh, 6.6 ft break cells | 0.05 in | 0.81 in | 3.8 in | 8.3% | 0.2% |
| 2400 W Heiman | mesh, 3.3 ft break cells | 0.04 in | 0.54 in | 2.4 in | 5.4% | 0.1% |
| 2400 W Heiman | mesh, 3.3 ft and a crease ring 10 ft off each pad | 0.04 in | 0.44 in | 2.2 in | 4.2% | 0.1% |
| 468 Ponder Pl | today's lattice (T1) | 0 in | 6.1 in | 18.2 in | 32.8% | 10.3% |
| 468 Ponder Pl | mesh, 6.6 ft break cells | 0 in | 0.14 in | 3.1 in | 3.9% | 0.2% |
| 468 Ponder Pl | mesh, 3.3 ft break cells | 0 in | 0.07 in | 1.7 in | 1.9% | 0.1% |
| 2622 W Heiman (townhomes) | today's lattice (T1) | 0.57 in | 3.4 in | 8.9 in | 36.3% | 3.6% |
| 2622 W Heiman (townhomes) | mesh, 6.6 ft break cells | 0.02 in | 0.62 in | 6.9 in | 6.9% | 1.3% |

By finish at 2400 W Heiman (6.6 ft break cells): pads 0 in everywhere; graded walk p99 0.45 in; street and drive
asphalt p90 0.34 in, p99 2.0 in; driveways p90 0.24 in; lot lawn p90 1.7 in, p99 5.0 in. At 468 Ponder the court
paving is 0.00 in at p90 and 0.04 in at p99.

Exact by construction:
- Every edge between two finishes is the plan element's own line, and both sides use the same vertices.
- Pads, court planes, graded walks and frontage aprons are read from their own functions at every vertex.
- The step at an edge is the plan's step: side heights are the plan's 3/4 in either side.
- Curb bands stand exactly 6.0 in above the paving edge.

Not exact, and by how much:
1. **Bends of the plan that are not on any drawn line** (where a 3:1 tie-in meets the existing ground, and the
   line between two pads' tie-ins). Inside one cell of such a line the mesh can be off by up to a quarter of the cell
   size times the change of slope: up to 5 in in a 6.6 ft cell, 2.8 in in a 3.3 ft cell. This is the lot-lawn tail in
   the table. The crease ring 10 ft off each pad (where the 5% fall ends, `SLOPE_AWAY_M`, `terrain.ts:281`) is known
   exactly and can be added as a `crease` line: lot lawn over 1 in goes from 11.4% to 8.0%.
2. **Steps of the plan that are not on a region edge**, until walls are lines (step 2): 0.9% of the parcel at 2400 W
   Heiman lies within 5 ft of a wall piece, and there the mesh draws a ramp one cell wide: p90 11 in, worst 29 in.
3. **Where the plan disagrees with itself.** On the townhome plan the pad region is off the plan's surface by up to
   12.7 in on 14.5% of building area. The likely cause (read in the code, not confirmed by a test): the grading
   levels each building's convex hull (`terrain.ts:839`), hulls of neighbouring units overlap, and the surface holds
   one pad where the polygon belongs to another. The mesh draws each building at its own pad. If confirmed this is a
   plan fix (grade by footprint, not hull), not a drawing fix.
4. **The 3/4 in side read**: at most 1/4 in on a 3:1 slope, under 1/16 in on paving.
5. **Welding**: up to 3/16 in.
6. **Off the property**: 6 in by choice.
7. **The plan's own faults become visible.** 468 Ponder shows faces up to 56 in on paved edges (the site drive
   against the street, P1-13). They are the plan's; T4 "drawn less plan" will read 0 and "drawn step" will read the
   plan's step.

Expected harness tables with the mesh on (flag `GROUND_MESH=1`, steps below), against
`/tmp/claude-0/s/875832778877/scratchpad/audit/grade/runs/final/tables.md`:

| Table | Today (2400 W Heiman unless said) | Expected |
|---|---|---|
| T1 | 1.7 / 7.9 / 17.6 in, 64.9% over 1 in | The harness computes T1 from `latticeHeight` itself (`measure.test.ts:58`), so it will not move until that line reads `model.groundAt`. With that one-line change: 0.05 / 0.8 / 3.8 in, 8.3% |
| T2 lawn | -1.1 in (-11.2 to 11.2) | 0 in (-0.9 to 0.9); 468 Ponder 0 in (-1.7 to 1.7) from -1.8 (-9.9 to 8.6) |
| T2 street asphalt | 0.5 in (-1.5 to 4.8) | 0 in (-0.4 to 0.4) |
| T2 driveway | -0.6 in (-5.5 to 3.3) | 0 in (-0.3 to 0.3) |
| T2 curb top | 5.1 in (1.4 to 7.4); 468 Ponder 7 in (-6.9 to 23.9) | designed streets: the face equals the plan's step, 6.8 in; courts after step 2: 6.0 in (6.0 to 6.0) above the paving |
| T3 curb above pavement | 6.07 / 6.89 / 7.39 in; courts 5.65 / 6.35 / 6.35 | 6.7 / 6.8 / 6.8 in (plan); courts 6.0 / 6.0 / 6.0 |
| T4 drawn less plan | driveway to lawn -2.9 / -0.6 / 0.8; pad to lawn -9.1 / -3.2 / 0.9; court to lawn at 1023 21st 11.7 / 40.2 / 74 | within 0.3 in of 0 on every row |
| T5 own streets | 7.4% drawn against 6.8%; Bowfield 13.3% against 8.4%, cross 4.8% against 1.4% | running within 0.3% of the plan, cross p95 equal to the plan's, reversals equal |
| T8 drawn ground over 12 in above the pad | 2 houses (Bowfield 6) | 0 where the plan has 0 (plan highest is 5.8 in, Bowfield 2.1 in) |
| T9 | lot / curb 84 sf, pavement / wetland 28,102 sf (Union Hill) | 0 sf between ground finishes; approach / driveway pairs remain until the approach is a region (step 3) |
| T10 model, Review | 7,333 ms (8,860 in my run) | about 2 s at step 1, about 1.5 s after step 3 |

## 7. Performance

| | 2400 W Heiman today | mesh | 468 Ponder today | mesh |
|---|---|---|---|---|
| Ground triangles | 535,440 | 112,459 (81,179 on the parcel) | 278,919 | 22,157 (13,553 on the parcel) |
| Ground build | drape 3,850 ms + cutGround 4,642 ms | first build 1,381 ms, repeat 964 ms | 2,481 + 3,201 ms | first 336 ms, repeat 106 ms |
| Plan reads | not counted (three per `groundAt`, five per draped vertex) | 77,491 nodes + 30,730 side reads | | 18,070 + 5,246 |

Both mesh columns are the whole ground: the site, the neighbours' parcels and open ground to about 490 ft beyond it.
Today's 535,440 includes 21,258 curb and 21,150 hazard-hatch triangles that the mesh run does not draw; like for like
the ground tops are about 493,000 against 112,000. The prototype is plain arrays and Maps in the cut and emit phases
(0.8 of the 1.0 s); typed arrays and an indexed output should halve that. The 147-lot plan was not run; from 81,179
triangles for 43 lots I expect 250,000 to 300,000 for it at the 1/2 in tolerance, against 722,046 for the lawn alone
today, and 150,000 or fewer at a 1 in tolerance. "About 37,000" (perf.md finding 9) is a plain 10 ft lattice, which is
the surface that is 11 in off; the mesh spends its triangles where the plan bends.

Why it is faster: the plan is read once per node instead of several times per vertex per sheet; a cell no edge
crosses costs two triangles and no geometry work (27,000 of 34,600 cells at 2400 W Heiman); cutting happens once per
cell, not once per sheet per triangle; nothing is drawn twice (the 204,289 neighbour-lawn, 135,871 far-plate and
95,997 parcel-lawn triangles overlap each other today); no `toNonIndexed`, `clone`, `mergeSafe` on the ground.

Knobs if a plan is still heavy: tolerance 1 in (2400 W Heiman: 95,613 triangles in the near window against 105,485,
567 ms against 943); break cells 6.6 ft against 3.3 ft (105,485 against 168,328 triangles, 0.9 s against 1.3 s); a
triangle budget that raises the tolerance in steps and records it in `stats`.

## 8. Mergeable steps, each with what the harness should show

Every step is measured with
`REPO=<checkout> /tmp/claude-0/s/875832778877/scratchpad/audit/grade/run_measure2.sh <tag> <plans>`; steps 1 and 2 add
`GROUND_MESH=1` in front. The flag is read once in `siteScene.ts`:
`const meshOn = opts.groundMesh ?? (typeof process !== 'undefined' && process.env?.GROUND_MESH === '1')`.

**Step 1. The mesh module, and lawn plus paving tops behind the flag.** (Buildable tomorrow.)
- Add `render3d/groundMesh.ts` (start from `render3d/groundMeshProto.ts` in the prototype checkout: steps 2 to 10
  and 12 of section 3 are there; move the output to typed arrays and groups, add `leafOf`, normals, `rim`).
- Unit tests (`groundMesh.test.ts`, synthetic plans, no scene): drawn area equals window area to 1e-6; every
  non-boundary edge is used by exactly two triangles of the tops, or two plus a face; a plane is reproduced to 1e-6
  with only root cells; a 6 in step along a square gives four faces of exactly 6 in; two overlapping rings give the
  higher priority; `heightAt` equals the triangle under the point.
- Add `render3d/groundRegions.ts` with the priority table of section 3.1 for: parcel lawn, lot lawns, greenspace,
  wetland and plain stormwater turf, walk polygons, driveways, court pieces, drives, streets, graded walks
  (`emit: false`), pads, approach slabs and pool basins (`emit: false`), ponds (`emit: false`), neighbour parcels and
  far ground.
- In `buildSiteModel`, when `meshOn && grade && !data.referenceGrade && !opts.flatDisplayGround`: build the mesh
  right after `gradeMassingSite` (`:814`); set `lifted = laid`, the four lifts to 0, `groundAt = mesh.heightAt`;
  skip `openTurf`, the far plate, neighbour lawns, the court sheet and the plain paved slabs at `:1553`; push the
  mesh's groups as parts or into the bins. Curbs, street details, stripes, graded walks, ponds, approaches and walls
  keep their code and read `groundAt` (curbs: `laidWith.seat` over `mesh.heightAt`).
- Harness, flag off: tables identical to `runs/final`. Flag on, plans `sf550510 p659461`: T2 lawn, street, driveway
  and T4, T5, T8 as in section 6; T9 no ground pairs; T7 ends still within 1 in of what they meet on every stoop and apron; T10 model
  about 2 s and 1.5 s. Also change the harness's `L` to `model.groundAt` so T1 measures what is drawn.

**Step 2. Curbs, walls and pad edges as mesh edges.** Curb and gutter bands from `data.curbs`; `grade.walls` as wall
lines; face owners `curb:`, `retaining:`, `plinth:`; delete the calls to `curbAndGutter`, `curbSeat`,
`retainingWallFace`, `gradeContactTriangles` under the flag. Add the crease ring 10 ft off each pad.
- Harness (flag on, add `th667574`): T3 courts 6.0 / 6.0 / 6.0 in above pavement with 100% of free edge; T2 curb top
  6.0 in on courts; T8 wall pieces and lengths unchanged (they come from `grade.walls`); the near-wall error of
  section 6 item 2 gone (worst case under 6 in); T9 `curb / site` and `curb / pavement` pairs 0 sf.

**Step 3. On by default; remove the old path for graded plans.** Flip the flag; delete `GROUND_DATUM_M`, the lowered
ground, `openTurf`, the court union, ground uses of `cutGround`, `seatDriveApron`, `rampApron`; approach footprints
are regions so nothing lies under a stoop; keep the look-independent arrays per data object so the second look and a
return from the park's eviction do not rebuild the ground. Update the scene tests that count grass sheets.
- Harness, all eight plans, no flag: step 1 and 2 numbers on every plan; T10 Review model at or under 2.5 s on every
  plan (today 1.6 to 7.3 s).

**Step 4. The surroundings and the public street tie.** Inferred streets, mapped road ribbons and verges, frontage
apron bands as regions with their `exact` functions; mapped-street curb and walk solids seated on `heightAt`; remove
the `road` and `contact` branches of `put` (`:1001` to `:1015`).
- Harness: T5 public-street rows at 1023 21st Ave N drawn equal to the plan (16.5% to 10.6%, 14.6% to 8.1%, "3D above
  plan" 0 in from up to 28.6 in); T4 `drive / drive[streets]` rows read the plan's own step; T9 `graded-walk /
  streets` pairs 0 sf; ground triangles as in section 7.

**Step 5. Ponds, satellite ground, approved grades.** Pond bands as regions with `maxCellM`; the satellite photo as
the finish of off-site regions (UV from the photo's bounds) instead of a draped plate (`:1842`); `referenceGrade`
plans through the same path with their surface as the plan. `drape` and `latticeHeight` are then unused and deleted.
- Harness: T9 `pavement / stormwater` (2,567 sf at 2622 W Heiman) and `pavement / wetland` (28,102 sf at Union Hill)
  0 sf. A capture of an approved-grade plan must be added to the harness for this step.

**Step 6. Off the main thread, and one lattice for grading and drawing.** Because `groundMesh.ts` has no three.js or
DOM, it runs in the worker that perf.md finding 1 asks for, next to the grading; `stepWalls` reads the same `H`
lattice instead of its Sets and Maps (perf.md finding 7).
- Harness: T10 grading at 2400 W Heiman from 6,698 ms toward 3,000 ms; tables otherwise unchanged.

## 9. What was measured

Prototype files (in the prototype checkout only, untracked):
- `/tmp/claude-0/s/875832778877/scratchpad/gm/fast/src/features/site-plan/render3d/groundMeshProto.ts` (the core)
- `/tmp/claude-0/s/875832778877/scratchpad/gm/fast/src/features/site-plan/__gm_fast__/proto.test.ts` (regions from a
  captured plan, exactness sampling, area check)
- `/tmp/claude-0/s/875832778877/scratchpad/gm/fast/src/features/site-plan/__gm_fast__/base.test.ts` (today's ground
  triangles and the time in `drape` and `cutGround`; the two timing wrappers it needs were added to `terrain.ts` and
  `streetDetails.ts` for the run and then reverted)
- Results: `/tmp/claude-0/s/875832778877/scratchpad/gm/fast-out/proto_sf550510.json`, `proto_p659461.json`,
  `proto_th667574.json`, `base_sf550510.json`, `base_p659461.json`; printer `show.py` beside them.
- Run: `cd /tmp/claude-0/s/875832778877/scratchpad/gm/fast && PLAN=sf550510 npx vitest run src/features/site-plan/__gm_fast__/proto.test.ts`

What the prototype does: lazy lattice, quadtree refinement with the two tolerances, scanline paint, segment bins,
cutting, priority classification, per-side heights with exact functions for pads, courts and graded walks, welding,
the on-line vertex registry, faces. What it does not do: wall lines, curb bands, ponds, mapped roads, the far frame,
sliver absorption, normals, typed-array output, any wiring into `buildSiteModel`.

What was not measured: the audit harness was not run against the prototype, because the prototype is not wired into
the scene. The harness numbers in section 6 are predictions from the prototype's own sampling (which reproduces T1).
The 147-lot plan, the Rendering look and a browser were not run. Times are from a shared CPU; repeats varied by about
1.5 times.

Other numbers from the runs:
- 2400 W Heiman, near window (parcel plus 66 ft), 6.6 ft break cells: 33,174 cells (2,850 at 26 ft, 6,294 at 13 ft,
  9,942 at 6.6 ft, 14,088 at 3.3 ft), 6,005 cut cells, 18,785 pieces (3.1 per cut cell), 542 pieces under 0.15 sq in,
  5,050 edge segments from 253 regions. 0 of 99,858 sample points fell in a hole.
- 468 Ponder: drawn area 200,704.000 m² in a 200,704 m² window; 2622 W Heiman: 209,663.999 in 209,664.
- Faces: 2400 W Heiman 1,297 edges, 2,190 sq ft of face; 468 Ponder 551 edges, median 6.12 in, p95 26 in, max 56 in;
  2622 W Heiman 364 edges, median 2.9 in.
- A 1.6 ft lattice instead of 3.3 ft: 147,415 triangles, over 1 in 5.5% (no better than 3.3 ft break cells with
  fewer triangles), so the pitch stays at 3.3 ft.

## 10. Risks, and how each is contained

1. **Wrong finish where polygons overlap.** The priority table replaces an order that today is implicit in lifts.
   Contained by a test over the eight captured plans comparing `mesh.finishAt` with the harness's "what is on top"
   class of the old model on a 3.3 ft grid (accept 99% agreement, list the rest by pair), before the flag flips.
2. **Cracks at cell borders.** Contained by construction (on-line registry, crossings computed from the segment
   alone) and by the unit test that every interior edge has exactly two top triangles. The prototype's area check is
   exact; an edge-pairing check is not yet written.
3. **Many pieces in one cell** (a curved street edge of short segments, or two near-parallel rings). Measured 3.1
   pieces per cut cell. Contained by merging collinear segments, absorbing slivers into paving, and, above 24
   segments in a cell, splitting that cell once more.
4. **A step of the plan on no known line.** The refinement runs to the 3.3 ft floor and the step is drawn as a ramp
   one cell wide (worst seen 29 in). Contained by wall lines (step 2) and by `stats.unexplainedSteps`: cells at the
   floor still more than 6 in off are counted and listed, which is the list of places where the plan needs a line.
   The harness should print it.
5. **Plan reads on a very large plan.** 108,000 reads at 2400 W Heiman. Contained by the coarse tolerance off the
   property, the half-metre lattice that reuses the grading's own samples, and a read budget that coarsens the
   tolerance and says so in `stats`. The plan functions' Map memo (3 million entries) is not grown by the mesh's
   node reads beyond one entry per node.
6. **Step 1 moves lawn and paving together but leaves riders on old code.** A curb seated by `curbSeat` on
   `mesh.heightAt` reads the paving side correctly only if it samples inside the paving; the seat already reads at
   the paving's edge. Contained by keeping step 1 behind the flag and checking T3 before step 3.
7. **Graded walks drawn from their own triangles beside mesh lawn** share the outline but not every vertex, so a
   pixel-wide sparkle is possible along a walk edge until walks are emitted by the mesh (they can be in step 3, with
   each `sections` line as a crease). Heights agree to the float.
8. **Looks that relied on slabs having sides.** A drive that stood 8 in above the lawn as a slab will now lie flush
   unless the plan steps. That is the goal, but screenshots will change; review Review and Rendering stills of three
   plans at step 1.
9. **Memory.** Dense arrays are sized by the window; capped at 4 million nodes by doubling the pitch.
10. **Approved-grade and display-yard plans** have many special lifts. Contained by leaving them on the old path
    until step 5, so `drape` cannot be deleted before then.
