# One ground, built from the grading plan (exactness-first design)

Date: 2026-12-10. Code read: branch `claude/eager-bell-SSYei` at 88c32d0 (PR #501). Paths below are under `src/features/site-plan/`.
Status: design plus a measured prototype. Nothing was merged. The prototype shows the exactness and the triangle counts; it does **not** yet show the build time (section 9 says exactly what is measured and what is estimated).

## 1. The design in short

1. Every plan outline (pads, paving, walks, curb lines, walls, ponds, lots, the parcel) goes into one set of lines. Where two lines cross, both are cut there. Each piece of ground between lines gets one finish: the highest-ranking plan element that covers it. Nothing overlaps, so every point is drawn once.
2. The lines are triangulated together (constrained Delaunay), so an edge between two finishes is the same pair of vertices for both sides.
3. Heights come from the grading plan, read separately for each side of a line. Where the two sides agree, the vertex is shared. Where they differ (curb, wall, pad step), the vertex is doubled and a vertical face is drawn between the two heights. Nothing is lifted.
4. Triangles are split until the mesh is within tolerance of the plan (1/4 in on built surfaces and along every line).
5. The mesh is plain typed arrays, built once per grading and reused by both looks. `groundAt` reads the mesh, so trees, cars, stoops and walk mode stand on what is drawn.

## 2. What the code does today

- `render3d/siteScene.ts:797` `buildSiteModel`. Grades once (`:814`), then builds the ground as separate sheets, each through `put()` (`:981-1038`).
- The laid surface: `lattice = data.referenceGrade ? 3 : 6` metres (`:835`), `lifted` = the plan lowered by `GROUND_DATUM_M` (`:843-844`), `groundAt = latticeHeight(lifted, …)` (`:846`). `put()` picks between `drape(painted, lifted, lattice)` and four exact variants (`:1012-1016`), then `cutGround` under approach slabs, pools and graded walks (`:1023-1028`).
- Sheets, each drawn separately and overlapping: far plate (`:1109-1116`), inferred street strips (`:1122-1139`), neighbour lawns (`:1172`), public street ribbons, three per road (`:1246-1248`) plus `streetDetails` (`:1256`), parcel lawn via `openTurf` (`:1308`), one lot lawn per lot on top of it (`:1336`), graded walks (`:1376-1384`), walk ribbons (`:1385-1399`), court pavement (`:1404-1407`), one prism per paving polygon (`:1410-1560`), curbs (`:1622-1626`), stripes (`:1637`), retaining walls (`:1711-1716`).
- `render3d/terrain.ts:139` `latticeHeight`, `:160` `drape` (cuts every triangle along x, y and x+y lattice lines using arrays of arrays, then reads 4 plan heights per up-facing vertex for the normal, `:248-252`).
- `render3d/streetDetails.ts:42` `cutGround`, `:504` `curbSection` (a gutter pan 5/8 in proud of the paving so it does not flicker), `:552` `curbAndGutter`, `:599` `curbSeat`.
- `render3d/groundLayers.ts:10-44`: 19 nominal heights.
- The plan: `terrain.ts:1112` `gradeDesigned` (street plans) and `:1392` `gradeSite` (court plans). Both are a precedence list ("inside this ring: this surface") followed by open ground held between tie-in bands. Facts that shape this design:
  - Pads are graded on the **convex hull** of each footprint (`terrain.ts:824-840`), not on the footprint.
  - On designed streets the plan already has the 6 in curb step at the street polygon's edge: gutter inside, `ns.z + curbM` outside (`terrain.ts:1197`, `:1241-1245`).
  - On court plans the plan has **no** curb: the ground ties to the paving at the paving's own height (`terrain.ts:1539-1551`).
  - The plan holds the curb and walk level through every driveway (`terrain.ts:1249-1252`): a driveway mouth is a 6 in step in the plan. Harness T4 shows it: street/driveway "drawn less plan" -6.6 in.
  - Open ground inside the graded window is a bilinear reading of a 3 m grid whose origin is the window's corner (`roughGraded`, `terrain.ts:421-467`), not the model's origin. Today's lattice is on a different grid.
  - The plan steps in places that are on no plan outline: on the line midway between two pads whose tie-ins cannot meet (`terrain.ts:1290-1292`, `:1565-1570`). `stepWalls` finds those on a 1 m grid (`terrain.ts:748-800`), so its wall pieces are up to 20 in off the real step.
  - `heightAt` is remembered per rounded centimetre (`terrain.ts:1309-1322`, `:1664-1672`): two reads 1/4 in apart can return the same value.
- Readers of the ground: `model.groundAt` is used by trees (`siteScene.ts:1892`, `:2086`), cars (`:1780`), stoops and aprons (`:1667`), plinths (`:1690`), wetland plants (`:1423`), ponds (`:1434`), walk mode and cameras (`RenderView.tsx:361-397`, `:578-683`), exports (`exportJob.ts:283-382`), stills, the kit compiler. Parts with owners are read by `exportJob.ts:177-221` and by the harness (`measure.test.ts:34-46`, classes by owner prefix and slot).
- `render3d/modelPark.ts` keeps a built model per (data, options key). `gradeMassingSite` is remembered per data object (`terrain.ts:799-808`).

## 3. Data structures

New file `render3d/groundMesh.ts` (no three.js import; pure arrays, so it can later run in a worker) and `render3d/groundParts.ts` (turns the mesh into three.js geometry and `ModelPart`s).

```ts
type P = [number, number];

/** One finish region the plan asks for. Built by groundRegions(); the only place that knows plan kinds. */
interface RegionSpec {
  owner: string;        // the part owner used today: 'site', 'lot:3', 'pavement:<id>', 'driveway:<id>',
                        // 'court-pavement:0', 'graded-walk:<id>', 'walk:<id>', 'pad:<id>', 'stormwater:<id>:0:media', 'streets', ...
  kind: string;         // plan kind: 'street' | 'drive' | 'parking' | 'driveway' | 'walk' | 'pad' | 'lawn' | 'pond' | ...
  rank: number;         // higher wins where two regions overlap
  rings: P[][];         // outline and holes, local metres
  z: (x: number, y: number) => number;   // the plan as THIS region reads it, valid on its closed outline
  form: 'level' | 'plane' | 'free';      // level and plane need no accuracy tests
  drawn: boolean;       // false: kept in the mesh for heights and edges, not drawn (under a building, under an approach slab)
  tolM: number;         // 0.00635 (1/4 in) by default
}
/** A line that is not a region outline: a curb run, an engine wall, a street centre line (crown), a walk's sections. */
interface LineSpec { path: P[]; kind: 'curb' | 'wall' | 'crease'; id?: string; curb?: CurbLine }

interface GroundMesh {
  xy: Float64Array;            // 2 per vertex
  tri: Uint32Array;            // 3 vertex ids per triangle
  twin: Int32Array;            // per half-edge: the opposite half-edge, -1 on the window's edge (Delaunator's layout)
  lineOf: Int32Array;          // per half-edge: -1 free, else index into lines (hard line or traced crease)
  region: Uint16Array;         // per triangle: index into regions
  wedge: Uint32Array;          // per triangle corner: index into wedgeZ
  wedgeZ: Float32Array;        // one height per wedge
  regions: RegionSpec[];
  lines: Array<{ kind: 'outline' | 'curb' | 'wall' | 'crease' | 'step'; id?: string }>;
  faces: Array<{ a: number; b: number; lowA: number; lowB: number; highA: number; highB: number;
                 kind: 'curb' | 'wall' | 'pad' | 'bank' | 'step'; owner: string }>;   // vertical faces at doubled vertices
  heightAt(x: number, y: number): number;                  // exact reading of the drawn ground
  regionAt(x: number, y: number): RegionSpec | null;
  stats: { vertices: number; triangles: number; planReads: number; ms: Record<string, number>;
           droppedLines: number; mergedSlivers: number; steps: Array<{ between: [string, string]; lengthFt: number; maxIn: number }> };
}
```

A **wedge** is the fan of triangles round a vertex between two hard lines. One wedge has one height. A vertex inside a region has one wedge; a vertex on a curb line has two; a corner where a pad, a walk and a lawn meet has three. This is what "doubled vertices at steps" means in the arrays, and it also covers a step between two parts of the same lawn.

Kept for readers: a uniform grid of triangle ids (6 ft cells) for `heightAt` and `regionAt`; one cache `WeakMap<Grade, GroundMesh>` beside `gradedModels`.

Small additions to `Grade` (`terrain.ts:553`):
- Step 1: `padRings: Map<string, P[]>` (the hull each pad was graded on; three lines in each of `gradeSite` and `gradeDesigned`).
- Step 5: `surfaces: Array<{ id; kind; rings; holes; z(x, y); form }>` in the plan's own order of precedence, and `openGround(x, y)` (the last clause of `designed`/`shaped`, read without the "inside a finished surface" tests). Both functions already have this shape; this names the pieces instead of leaving them inline.
- Step 5: `roughGrid: { x0; y0; step }` (the 3 m grid the open ground is read from).

## 4. The algorithm, step by step

`buildGroundMesh(groundRegions(data, grade, opts))`:

**A. Regions (`groundRegions`).** Replaces the sheet-by-sheet code in `siteScene.ts:1109-1560`. Rank, highest first, follows the plan's own precedence so the mesh's lines are the plan's lines:
1. Holes that something else fills: approach slabs (the rectangle `approachCut` builds, `streetDetails.ts:16`), pool basins (`poolBasinCut`, `:32`). `drawn: false`. This replaces `cutGround` altogether.
2. Pads: `grade.padRings`, `z = grade.pads.get(id)`, `form: 'level'`. Drawn only where no building solid covers them (hull minus footprint, and footprints shown as outlines in Review).
3. Graded walks: outline from `finishedWalkRings` (`walkGrading.ts:182`); the walk's own section lines go in as crease lines so the mesh triangles are the walk's triangles; `z` from the section points.
4. Designed streets (with holes: islands), then the public street tie (`grade.frontage` apron bands and road), then driveways and drives, then court paving (`z = grade.pavementHeightAt`, `form: 'plane'`), lots of paving, plan walks and walk ribbons (`ribbon` outline of `data.walks`).
5. Ponds and stormwater (section 5.4), wetland and other held-out land.
6. Greenspace, lot lawns, the parcel lawn.
7. Off the parcel: mapped street ribbons, inferred street strips (`streetSurface`), neighbour lawns, the window's rectangle.

Lines added that are not outlines: `data.curbs` paths (they lie on paving outlines; this tags those edges as curb), engine walls (`grade.walls` with `source: 'engine'`), each designed street's centre line (the 4 in crown: without it the prototype's street was 5.6 in off at p99 before refinement).

**B. Snap.** A vertex within 3/4 in (2 cm) of another ring's vertex or edge moves onto it. This removes the slivers between polygons that are "slightly off each other" before they exist.

**C. Arrangement.** Every ring edge and line is cut where another crosses it or ends on it (grid of 13 ft cells, pairs in the same cell only), coordinates rounded to 0.1 mm, repeated until nothing new is cut. Prototype: 5,009 ring edges and 433 crossings at 2400 W Heiman, 0.2 s. This replaces every `polygonClipping.union/difference` call on the ground path (`court`, basin clips, `openAroundPavementAndBeds`, walk crossings: `siteScene.ts:1072-1087`, `:1520-1545`).

**D. Triangulate.** Delaunay of the arrangement's vertices plus seed points, then force every arrangement edge in. Seeds: the plan's own 3 m grid nodes (`grade.roughGrid`), every second node, skipped within 8 in of a line.

**E. Label.** Flood across free edges from one triangle per enclosed piece; that piece's region is the highest-ranking region containing its middle. One point-in-polygon test per piece, not per triangle.

**F. Slivers.** A piece under 1 sq ft, or narrower than 2 in, takes the label of the neighbour it shares the longest edge with, and its lines become free edges. Counted in `stats.mergedSlivers`.

**G. Heights.** For each wedge: `regions[r].z(x, y)`. Wedges of the same vertex whose heights are within 1/16 in share one height. Until step 5 exists, a region without its own `z` reads the plan one-sidedly: two reads 2 in and 4 in inside the wedge, extrapolated to the line (this is what the prototype did; it is exact on planar ground and costs two reads).

**H. Refine, in place.** For each free edge: read the plan at the middle; if the mesh is off by more than the tolerance, find the point of greatest miss along the edge (that is where a crease or step crosses), split the edge there, and split the two triangles beside it. Edges that pass are never tested again. For a line edge, the same per side, and the line is split for both sides at once so no gap can open. When two edges of one triangle were both split at a crease, the new edge between the two points is kept as a `crease` line, so the crease becomes a mesh edge and the triangles beside it can stay large. When the two one-sided readings at a split point differ by more than 1/16 in, the point is a step: it becomes a `step` line and gets two wedges. Stops at edges 8 in long. Resumable: it takes a time budget and a queue, so a first picture can be drawn after one pass and the rest done in idle time (the model already swaps geometry late for trees: `refreshVegetation`).

**I. Faces.** For every line edge whose two sides differ: a vertical quad from the low side to the high side. Kind and finish from the line: `curb` concrete; `wall` concrete (0.6 ft or more, the same threshold `stepWalls` uses) with a 7 in cap strip; `pad` foundation concrete; `bank` and `step` take the upper side's finish.

**J. Emit (`groundParts.ts`).** Per look, per slot: one indexed `BufferGeometry` straight from the arrays (positions shared, colours per region, UVs in metres from x and y as `Faces.quad` does today, normals from the mesh's own triangles, sharp across lines). With `keepParts`: one `ModelPart` per (owner, slot), same owner names as today.

Replaced: `drape`, `latticeHeight`, `lift` for ground, `cutGround`, `approachCut`/`poolBasinCut` as cutters, `openTurf`, `turfSheet`/`turfPatch`/`flatRegion`/`prism` for ground, `joinedPavement`, `curbAndGutter`/`curbSeat`/`planCurb`, `seatDriveApron`, `rampApron`, `retainingWallFace`, all of `groundLayers.ts`, `streetSurface` clipping.
Reused: `planCurbLines` (curb lines), `finishedWalkRings`, `streetGaps`, `rainGardenProfile`, `approachGeometry`, `gradeContactTriangles`, `pointInPolygon`, `convexHull`, `mergeSafe` for non-ground parts.

**Library.** `delaunator` (ISC) and `@kninnug/constrainautor` (ISC): 8 KB and 17 KB minified, typed arrays, and they depend only on `robust-predicates`, which is already installed (through `polygon-clipping`). Reason to add them: a hand-written constrained Delaunay that survives real plan input is weeks of risk; earcut (inside three) cannot take interior points or share edges across regions. Measured: 30,000 points in about 50 ms, 144,000 in about 0.7 s, per pass. They go in the lazily loaded 3D chunk.

## 5. How each thing is represented

### 5.1 Curbs
A curb is three things in the mesh, all at plan heights:
- **Gutter pan**: a 2 ft strip inside the paving along the curb line, finish concrete, `z` = the paving's own `z`. Same surface as the asphalt, a different finish, one shared edge. (Today the pan is a second sheet 5/8 in above the asphalt.)
- **Curb face**: the vertical face on the curb line, from the paving's height to the top of curb.
- **Curb top**: a 6 in strip behind the line, finish concrete, `z` = paving at the line + 6 in.
- **Back of curb**: where the plan behind the curb is not at the top of curb, a second face down (or up) to it.

On designed streets the plan behind the curb is already 6 in above the gutter, so the top welds to the ground behind and there is no back face. On court plans the plan has no curb, so the back face is 6 in tall until the plan is fixed (grading change G1: where a paved edge carries a curb line, the tie-in starts from the top of curb). The mesh is right either way and the harness shows which.

A curb run's last 2 ft tapers to flush (`z` scaled by distance to the run's end). Curb lines already stop at driveways, walks, aprons and buildings (`curbLines.ts:64`).

Driveway mouths on street plans need grading change G2 first: today the plan carries the 6 in curb through the driveway (section 2). Drawn truthfully that is a 6 in step across every driveway, which today's lifted slab hides. G2: inside a driveway's crossing of the verge, the plan ramps from the gutter to the walk's near edge (a depressed curb and apron). G2 must land before the mesh is the default on street plans.

### 5.2 Walls
Engine walls go in as lines. Steps the plan makes off any outline are found by refinement (step H) and become `step` lines. A face is a wall when it is 0.6 ft or taller. Top and bottom vary along the wall and equal the ground on each side, at every vertex, so a wall can never stand apart from the ground it holds. `grade.walls` stays as the takeoff the pro forma reads. Later (G3) `grade.walls` can be read from the mesh's step lines; that removes the 1 m wall scan, which is 2.3 s of grading at 2400 W Heiman and 7.9 s on the 147-lot plan (perf audit, finding 7).

### 5.3 Pad edges
The pad's hull is a region outline. The plan is continuous there in most places (ground meets pad at pad height, then falls 5% for 10 ft), so the vertex is shared and the edge is a crease. Where the plan steps (pad against paving on a court plan), a `pad` face is drawn. The plinth under a building's wall (`gradeContactTriangles`, `siteScene.ts:1690`) stays and reads `mesh.heightAt`. The 10 ft fall-away band's outer edge is a crease the refinement finds; it is narrower than today's lattice square, which is why it is mostly invisible now (audit P0-4).

### 5.4 Ponds
A basin is a region (the footprint minus paving and buildings falls out of the ranking; today it is `polygonClipping.difference`, `siteScene.ts:1074-1078`). Its mulch band and stone channel outlines (`rainGardenProfile`) are lines inside it, giving sub-regions with their finishes. In Rendering `z` is the basin's shaped section with its rim on the plan; in Review `z` is the plan. Same triangles, a second set of heights for those wedges only. Wetland and held-out land: a region with the plan's (survey) height and its own finish. No second sheet over greenspace (T9: 28,102 sq ft at 0 Union Hill Rd, 2,567 sq ft at 2622 W Heiman St).

### 5.5 The public street tie
Regions: the apron bands and concrete of each tied drive (`frontage.drives[].apronBands`, `heightAt`), the mapped road's asphalt ribbon with `z = frontage.roadAt(id, x, y)` where tied and the plan elsewhere, its curb, verge and walk as offset strips (the widths in `streetDetails`), inferred street strips. The drive's mouth is one line shared by the drive and the street. If the plan's two sides differ there, a face is drawn and the step is listed in `stats.steps` ("drive meets street with a step of N in"), for the grading report. The mesh never blends a step away: a step in the picture is a step in the plan (audit P1-13, 5525 Mt View Rd: the plan's own step is 39 in).

Beyond the window (the parcel and graded window plus the survey's 200 ft easing distance), the ground is eight flat triangles out to the horizon, sharing the window's edge vertices.

### 5.6 Things laid on the ground
Stripes, walk joints, plan lines, hazard hatch, fence boards, verge fringe go through `put()` today and are draped. New helper `layOnMesh(geometry, liftM)`: walks each triangle across the mesh triangles under it, cutting at mesh edges, and sets z from `mesh.heightAt` plus the lift. Paint and joints are lifted 1/8 in: this is the one offset left, it is the thickness of paint, and it hides nothing. Solids (fence boards, stones) are seated per vertex without cutting.

## 6. Keeping the readers working

| Reader | Today | With the mesh |
|---|---|---|
| `model.groundAt` | lattice of the lowered plan | `mesh.heightAt`: the drawn surface. On a step line, the higher-ranking side. Outside the window, the plan. |
| Trees, shrubs, mulch beds | `groundAt` + `yardZ` | `groundAt`; the offsets become 0 |
| Cars (`seatVehicle`) | `courtAt` or `groundAt` + paving constant | `groundAt` for all four wheels; one path |
| Stoops, front walks, garage aprons (`approachGeometry`) | pad + threshold to `groundAt(end)` + `approach.pavement` | pad + threshold to `groundAt(end)`; `pavement` is 0; the slab's footprint is a hole region, so nothing lies under it |
| Walk mode, cameras, stills (`walkerView`, `groundHit`, `terrainBlocks`) | `groundAt` | unchanged call; faster (grid lookup) and equal to what is seen |
| Picking | unseen building solids at pad height | unchanged |
| `keepParts` owners | one part per sheet | one part per (owner, slot) from the mesh; owner names unchanged, so the harness classes (`site`, `lot`, `pavement`, `driveway`, `court-pavement`, `graded-walk`, `curb`, `streets`, `street/asphalt`, `stormwater/...`) and `exportJob`'s `mesh_groups` keep working |
| Model park | parks by (data, key) | unchanged. The ground mesh is cached per grading, so the second look of the same plan skips the ground build |
| Review and Rendering | separate builds of everything | one mesh; the look only chooses slot and colour per region, the pond variant, and which decoration is added |
| Exports to the path tracer | coincident sheets shade black; lifts avoid it | no coincident ground faces exist; paint is 1/8 in up |

Not covered by the first steps, and left on the old path until step 8: an approved reference grade (`data.referenceGrade`), `flatDisplayGround`, `existingGround`, satellite and photo surroundings. Each is the same mesh with a different `z`.

## 7. Exactness: where the ground will equal the plan and where it will not

Equal by construction:
- At every vertex, for the side it is on. So every line (pad edge, paving edge, curb, walk edge, wall, pond rim) is at the plan's height on both sides, and each side's step is the plan's step.
- Everywhere on level and planar regions: pads, court paving, tied aprons. Prototype: pads 0.00 in at p99, parking and drives 0.00 in, graded walks 0.02 in.

Within tolerance: curved built surfaces (crowned streets, vertical curves, driveway ramps, the fall-away band, verges) at 1/4 in. Prototype at 1/4 in: street p99 0.2 in, driveway 0.2 to 0.3 in.

Will not equal, and why:
1. **Plan steps on no outline**, until refinement traces them (step 6). Before that they are drawn as a ramp 8 in wide. Prototype, 2400 W Heiman: 363 of 212,855 samples (0.17% of the parcel) are over 1/4 in for this reason.
2. **Places where the plan itself is jagged at a scale of inches**: mostly house walks, which the grading does not grade (`GRADED_KINDS` has no `walk`), lying across two pads' tie-ins. Prototype: `walk` regions p99 3.9 in at 2400 W Heiman. This is a grading fix (grade the house walk as a ramp, like the driveway), not a mesh fix. The mesh draws it as it is.
3. **Open lawn, if its tolerance is loosened for speed** (section 9): then lawn is within that tolerance (1/2 in or 1 in) away from lines and still exact on lines.
4. **The centimetre memory in `heightAt`**: up to 1/10 in on a 3:1 slope. Removed in step 5 (the mesh reads `surfaces` directly and keeps its own values).

Expected harness tables with the mesh on (against `runs/final/tables.md`):

| Table | Today (final) | Expected |
|---|---|---|
| T1 | measures `latticeHeight`, which the mesh no longer uses | unchanged unless the harness reads `model.groundAt` instead (a two-line change, recommended); then median 0, p99 0.25 in or less, max = the untraced steps |
| T2 lawn | -1.1 in (-11.2 to 11.2) at 2400 W Heiman; 7.1 (-19.1 to 61.6) at 1023 21st Ave N | 0 in (-0.25 to 0.25) |
| T2 street asphalt, driveway | 0.5 (-1.5 to 4.8); -0.6 (-5.5 to 3.3) | 0 (-0.25 to 0.25) |
| T2 curb top | 5.1 in (0.7 to 10) on street plans; 7 (-6.9 to 23.9) at 468 Ponder Pl | street plans: 0 (0 to 0.1), the top is on the plan's own step. Court plans: 6.0 (6.0 to 6.0) until G1, then 0 |
| T2 building walk ribbon | 10.2 in at 1023 21st Ave N | 0 |
| T3 curb above pavement | 5.52 / 6.81 / 7.9 in; down to -10.45 at 1023 21st Ave N | 6.0 / 6.0 / 6.0 in |
| T3 curb top above ground behind | 5.9 / 7.17 / 9.14 (street plans); -4 / 6.5 / 21 to -112 / -7 / 39 (court plans) | street plans 0 / 0 / 0.1; court plans 6 / 6 / 6 until G1, then 0 |
| T4 drawn less plan, every edge | e.g. pad/lawn -9.1 / -3.3 / 3.6; court/lawn 11.7 / 40.2 / 74; curb/lawn -152 / -10.5 / 26 | 0 / 0 / 0. Street/driveway: 0 as well, which means the plan's 6.5 in step is now drawn until G2 |
| T5 own streets | running 13.3% (plan 8.4%), cross p95 4% (plan 1.4%), 3D above plan -3.0 to 2.4 in | running and cross equal the plan's; 0 / 0 / 0 / 0.25 in |
| T5 public streets, walk ribbons | up to 28.6 in over the plan | 0 to 0.25 in after step 7 |
| T7 | ends within 1 in: all | unchanged or better; "climbs up from the door" falls to the cases where the plan's paving is above the pad |
| T8 drawn ground less pad | median -3.2 in, highest 27.2, lowest -39.3 (4701 Bowfield Dr); over 12 in above the floor at 10 houses | equals the plan column: median -0.59 in; over 12 in only where the plan is (2622 W Heiman St 12.98 in, 1023 21st Ave N 51.9 in): 2 buildings |
| T9 coincident surfaces | 8 to 28,114 sq ft | 0 among ground regions; the approach/driveway and approach/approach pairs go with the hole regions |
| T10 | see section 9 | see section 9 |

## 8. What I measured

Prototype: `/tmp/claude-0/s/875832778877/scratchpad/gm/proto/proto.test.ts` (run inside a checkout as a vitest file; results in `/tmp/claude-0/s/875832778877/scratchpad/gm/proto/out/`). It does steps A, C, D, E, G, H (H by re-triangulating each round, not in place) with the two libraries, reading heights through `grade.terrain.heightAt` one-sidedly. It then compares the mesh with the plan every 20 in over the parcel. No curb strips, no faces drawn, no scene change. Timings are from a shared machine and are rough.

At 1/4 in tolerance, off-parcel ground at 1 in:

| | 0 Union Hill Rd (3 lots, 7.3 ac) | 2400 W Heiman St (43 homes, 13 ac) | 468 Ponder Pl (multifamily, 3.4 ac) |
|---|---|---|---|
| Plan rings, edges, crossings | 19 / 1,373 / 92 | 254 / 5,009 / 433 | 37 / 2,218 / 2 |
| Arrangement time | 0.07 to 0.10 s | 0.21 s | 0.08 to 0.14 s |
| Lines that could not be forced in | 2 | 30 | 4 |
| Triangles, whole window (on the parcel) | 44,055 (32,972) | 288,184 (211,497) | 26,085 (21,028) |
| Same with crease lines kept (step H) | 29,469 (21,038) | 192,382 (142,370) | 20,470 (16,077) |
| Today, ground triangles in the same window, Review / Rendering | 86,251 / 174,098 | 372,099 / 457,310 | 137,398 / 151,650 |
| Parcel within 1/4 in of the plan | 99.77% | 99.02% | 99.77% |
| Miss at p90 / p99 / worst | 0.12 / 0.20 / 12.8 in | 0.12 / 0.25 / 34.2 in | 0.01 / 0.15 / 11.9 in |
| Plan reads | 426,390 | 2,852,843 | 232,882 |
| Prototype time (21 full rounds) | 5.0 s | 59 to 89 s | 9.8 s |
| Today's whole model build, same machine, Review / Rendering | 2.0 / 4.0 s | 6.2 / 12.2 s | 4.0 / 3.5 s |
| Line length by step between its two sides: under 1/4 in / to 2 in / to 8 in / to 2 ft / over | 11,262 / 318 / 1,055 / 63 / 0 ft | 44,082 / 1,350 / 4,026 / 289 / 48 ft | 7,604 / 626 / 1,326 / 1,102 / 151 ft |

Other readings:
- Seeds every 3 m on the plan's grid and no refinement (the cheapest mesh): 2400 W Heiman 52% of the parcel over 1/4 in, 30% over 1 in, 5.1% over 6 in (the 6 m lattice today: 64.9% over 1 in, 15.1% over 6 in, T1); 468 Ponder 12% / 7.5% / 1.3%. Lines are exact in both.
- After 3 rounds: 2400 W Heiman 10.5% over 1/4 in, 3.0% over 1 in; 468 Ponder 2.6% / 0.65%. After 6 rounds: 1.3% / 0.45% and 0.26% / 0.07%.
- At 1/2 in tolerance: 2400 W Heiman 138,042 triangles on the parcel (211,497 at 1/4 in); 468 Ponder 14,919 (21,028). At 1 in: 0 Union Hill Rd 14,644 (33,943 at 1/4 in with the same seeds).
- Aligning seeds to the plan's 3 m grid did not by itself reduce triangles at 0 Union Hill Rd (36,775 at 3 m seeds, 32,972 at 6 m).
- Cost of one plan read, first time: about 6 to 8 microseconds on the two street plans, about 33 on 468 Ponder Pl.
- Of the 2,080 samples over 1/4 in at 2400 W Heiman, 363 are within 8 in of a plan step. Only 78 of the 691 over 1 in are within 5 ft of one of the plan's 168 wall pieces.
- Crease lines as built in the prototype cut triangles by a third but made the tail worse at 2400 W Heiman (over 1 in: 0.32% to 0.50%; street p99 0.22 to 1.76 in). The prototype places a crease point to 1/64 of an edge; that is too coarse on a 20 ft edge. The real step H must place it to 3/4 in before keeping the line.

Not measured: build time of an in-place implementation; the curb strips and faces; the scene with the mesh in it; the harness tables with the mesh on (no prototype of the scene switch exists, so no `gm-exact-*` harness run was made); the 147-lot plan (not among the captured plans).

## 9. Performance

**Triangles (measured).** Fewer than today on all three plans at 1/4 in: 2 to 5 times fewer in Review on the small and multifamily plans, 1.3 times (1.9 with crease lines) at 2400 W Heiman. Rendering uses the same mesh, where today it has 10 to 100% more ground triangles than Review.

**Time (estimated, not shown).** The mesh itself is cheap: arrangement 0.1 to 0.2 s, triangulation 0.05 to 0.7 s. The time is plan reads. The prototype made 10 to 13 reads per final triangle because it rebuilt and re-tested everything each round. In place, the count is about one read per vertex plus one per final edge and triangle, plus the failed tests: about 3 reads per final triangle. At 2400 W Heiman that is about 0.9 million reads, about 7 s at 8 microseconds. Today's whole Review build there is 6.2 s, of which laying and cutting the ground is about 3.3 s (perf audit: 54%). So **a quarter inch everywhere, by sampling, is slower than today on a 43-home plan**, by about 3 to 4 s on the first look. On the small and multifamily plans it is about even (0 Union Hill Rd: about 130,000 reads, 1 s, against about 1.1 s of laying today).

What brings it under today, in the order I would do it:
1. **No tests on level and planar regions** (pads, courts, aprons): free.
2. **Normals from the mesh**: today `drape` makes 4 plan reads per up-facing vertex; the mesh makes none.
3. **One mesh for both looks and for every rebuild of the same grading**: Review to Rendering today rebuilds the ground (9.8 to 25.9 s per switch in the perf audit); with the cache the ground is free the second time.
4. **Lawn tolerance set by the time gate**: built surfaces and all lines at 1/4 in always; open lawn at the tightest of 1/4, 1/2 or 1 in that keeps T10 at or under today's. Measured effect: about one third fewer triangles at 1/2 in, half at 1 in.
5. **A first picture after one pass, the rest in idle time** (step H is resumable): the page stops freezing for the ground at all.
6. **Read the plan's structure instead of sampling it** (step 5 and 6): with `surfaces`, `openGround` and which tie-in band is active at a point, a triangle whose three corners are on the same band is planar and needs no test, and a crease is found by where the band changes. This is what should make 1/4 in on the lawn cost less than today. Size of gain unmeasured.
7. **Walls from the mesh (G3)** removes the 1 m scan from grading: 2.3 s at 2400 W Heiman.

Gate for every step: harness T10 for the plan must not be above the `final` run's (2400 W Heiman 7,333 / 11,508 ms; 468 Ponder Pl 4,265 / 5,191 ms; 0 Union Hill Rd 1,887 / 4,312 ms), and the lawn tolerance is whatever passes that gate.

## 10. Steps, each mergeable and measurable

The mesh is switched by `opts.groundMesh` and `VITE_GROUND_MESH=1` (read once in `siteScene.ts`), off by default until step 8. The harness is run with the variable set: `VITE_GROUND_MESH=1 REPO=<checkout> run_measure2.sh gm-exact-<step> <plans>`.

| # | What | Harness after it (mesh on) |
|---|---|---|
| 1 | `groundMesh.ts` steps A to G and I, with `grade.padRings`, the two libraries, unit tests (overlap: every point once; a 6 in step gives doubled vertices and a 6 in face; two rings 1/2 in apart snap; every inner edge has exactly two triangles; a captured plan stays inside triangle and time budgets). Not used by the scene. | Tables unchanged (mesh off and on). T10 unchanged. The unit test prints mesh against plan: lines exact; 2400 W Heiman about 30% of the parcel over 1 in (measured). |
| 2 | Step H, refinement by sampling, in place, with a time budget. Still not in the scene. | Tables unchanged. Unit test: 99% of the parcel within 1/4 in at 2400 W Heiman, 99.7% at 468 Ponder Pl and 0 Union Hill Rd (measured in the prototype). |
| 3 | Scene switch for the parcel: lawns, lots, greenspace, paving, courts, graded walks, pads, approach holes drawn from the mesh; `groundAt = mesh.heightAt`; lifts are 0 on this path; curbs still `curbAndGutter` but seated on `mesh` heights; `layOnMesh` for stripes and joints. Court and townhome plans first. | T2 lawn, paving, driveway 0 in (-0.25 to 0.25). T4 drawn less plan 0 on pad/lawn, driveway/lawn, court/lawn, pad/court. T5 own streets equal the plan. T8 drawn column equals the plan column; over 12 in at 2 buildings. T9 approach pairs gone. T10 at or under `final`. |
| 4 | Curbs in the mesh (5.1): gutter strip, face, top strip, tapers. Grading change G1 (court plans carry the curb) as its own small PR. | T3 curb above pavement 6.0 / 6.0 / 6.0. T3 top above ground behind: 0 on street plans; 6 then 0 (after G1) on court plans. T2 curb top 0 on street plans. T9 curb/site and curb/pavement 0. |
| 5 | `Grade.surfaces`, `openGround`, `roughGrid`; regions read their own `z`; the one-sided reads go. Test: `heightAt` identical to before at 100,000 points on each captured plan. Grading change G2 (driveway mouth). | Same tables as step 4 with fewer plan reads (T10 down). After G2: T4 street/driveway plan step 0, and the mesh may be turned on for street plans. |
| 6 | Steps and walls: step tracing in H, wall faces and caps from the mesh, `retainingWallFace` removed. Optional G3: `grade.walls` from the mesh. | T4 curb/lawn and pad/lawn tails 0. T8 unchanged. Parcel within 1/4 in rises by the step share (0.17% at 2400 W Heiman). With G3: T10 grading column down about 2 s at 2400 W Heiman. |
| 7 | Off the parcel: mapped streets, the street tie (5.5), inferred strips, neighbour lawns, the far plate; ponds and wetland (5.4). | T5 public-street rows 0 to 0.25 in above plan (today up to 28.6). T4 drive/street equals the plan's own step, listed in `stats.steps`. T9 pavement/wetland and pavement/basin 0. |
| 8 | Remaining modes (reference grade, flat display, existing ground, satellite), default on, delete `drape`, `latticeHeight`, `cutGround`, `groundLayers.ts`. Then: a worker for steps A to I (the mesh is transferable arrays). | All tables as above with the switch removed. T10 at or under `final` on all eight plans, both looks. |

Step 1 is buildable tomorrow: it touches one new file, three lines in `terrain.ts`, `package.json`, and nothing the app runs.

## 11. Risks and how each is contained

1. **Slower than today at 1/4 in on large street plans.** Likely, on the numbers above, until step 5 and 6. Contained by the T10 gate, the lawn tolerance being a constant set by that gate, the per-grading cache, and the budgeted refinement. Built surfaces and lines stay at 1/4 in regardless.
2. **Lines that cannot be forced into the triangulation** (2, 4 and 30 in the prototype). Each is two near-parallel edges crossing after rounding. Contained by the snap step B (not in the prototype), repeating the arrangement until stable, and a fallback per line: re-cut it against the edge it hit, and if it still fails drop it, count it in `stats.droppedLines`, and let labels follow triangles there. The unit test asserts 0 on captured plans.
3. **The mesh shows what the lifts hid.** The 6 in curb across driveway mouths (needs G2), the court plans' missing curb (G1), jagged ground under house walks, drives that do not meet the street (5525 Mt View Rd). Contained by ordering: court and townhome plans first; street plans only after G2; every drawn step listed in `stats.steps` so the grading report can show it. This is the owner's rule working as written: the plan gets fixed, not the picture.
4. **Crease lines placed badly make the mesh worse** (measured: tail grew). Contained by placing a crease point to 3/4 in before keeping it, dropping a crease line that fails its own test, and making crease keeping a constant that can be turned off.
5. **Pads are hulls.** An L-shaped building's pad covers its inner corner. The mesh draws that corner at pad height, which is the plan. If the plan later grades the true footprint, only `padRings` changes.
6. **New dependencies.** Two small ISC libraries, 25 KB together. If refused: earcut per region plus the same in-place splitting works but gives long thin triangles and needs a hand-made shared-edge pass; I would not choose it.
7. **Readers that assumed the lifts.** `approach.pavement`, `yardZ`, `housePavement`, `slabTop`, car seats, `curbSeat`. Contained by setting them to 0 on the mesh path in one place (step 3) and by T7 (stoop ends within 1 in: must stay 111 of 111).
8. **`heightAt` on a step line** is two-valued. Contained by a fixed rule (higher rank wins) and `regionAt` for callers that care which side (cars use the paving side).
9. **Memory.** Positions are shared by both looks; the mesh is under 300,000 triangles on the largest captured plan. Less than today.
10. **Thin strips (gutter 2 ft, curb top 6 in) add triangles along every curb.** About 2 triangles per vertex pair per strip: at 2400 W Heiman's 3,404 ft of curb with vertices every 5 ft, about 4,000 triangles; today's curb parts there are 21,258.

## 12. Decisions for the owner

- G1: court plans' ground behind a curb starts at the top of curb (moves a little earth; makes the curb real in the plan).
- G2: driveways get a depressed curb and apron through the verge in the plan (today the plan steps 6 in there).
- House walks graded as ramps like driveways (today ungraded; the source of most remaining misses).
- Lawn tolerance if the time gate forces a choice before step 5: 1/2 in is the measured middle.
