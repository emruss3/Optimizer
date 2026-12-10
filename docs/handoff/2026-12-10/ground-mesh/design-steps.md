# One ground from the grading plan: the smallest safe steps

Angle of this document: the order of merges that gets from today's stacked sheets to one ground mesh with the least risk at each merge. Each step sits behind the existing `put()` in `buildSiteModel`, keeps the part owners and slots that exports, tests and the harness read, and has a harness result that says whether it worked.

Code read: the PR #501 branch at commit `e116b73`. Line numbers below are from that commit. Checkout used: `/tmp/claude-0/s/875832778877/scratchpad/gm/steps`. Prototype patch (not for merge): `/tmp/claude-0/s/875832778877/scratchpad/gm/steps-prototype.patch`.

## 1. What I measured first, because it decides the order

Three prototypes, all behind an environment switch in the checkout, measured with the harness on 2400 W Heiman St (43 homes), and step 1 also on 1023 21st Ave N, 2622 W Heiman St (townhomes) and 451 Ponder Pl. CPU was shared, so read seconds as relative; the time inside `drape` and `cutGround` and the triangle counts are exact.

| Run (2400 W Heiman, Review look) | scene build | in `drape` | in `cutGround` | triangles through `put()` | lawn against the plan (p05 to p95) | street asphalt | driveway | houses with ground over 12 in above the floor |
|---|---|---|---|---|---|---|---|---|
| Today (branch as is) | 8.4 s | 3.8 s | 4.3 s | 548,138 | -8.8 to +3.5 in | -1.3 to +6.6 in | -5.4 to +3.2 in | 2 (worst 18.4 in) |
| Step 1 prototype: lawns and far plate cut open as polygons, no `cutGround` on them, same 20 ft lattice | 3.8 s | 3.0 s | 0.4 s | 461,693 | unchanged | unchanged | unchanged | 2 |
| Step 1 + step 2 prototype: every laid vertex at the plan's exact height, edges halved where the plan bends (tolerance 2 in, shortest edge 3.3 ft) | 5.6 s | 5.6 s (untuned) | 0.4 s | 622,499 | -3.0 to -0.8 in (the 1.8 in datum, plus or minus 1.1 in) | -0.14 to +0.38 in | -1.2 to +1.4 in | 0 (worst 5.75 in; the plan's own worst is 5.8 in) |
| Same, tolerance 1 in, shortest edge 1.6 ft | 9.9 s | | | about 1,000,000 | -2.3 to -1.3 in | -0.18 to +0.33 in | -0.54 to +0.59 in | 0 |

Step 1 on the other plans (Review, scene build and triangles): 1023 21st Ave N 5.6 to 4.8 s, 797,152 to 735,734; 2622 W Heiman 1.5 to 0.8 s, 210,811 to 182,299; 451 Ponder 3.0 to 1.9 s, 428,383 to 329,799. Rendering look at 2400 W Heiman: 12.4 to 7.2 s, 819,003 to 730,677. Holes in the ground: 0 on all four after one fix (below). `polygon-clipping` threw on none of them. Harness tables T2 to T9 for step 1 are identical to today's (`runs/gm-steps-s1/tables.md` against `runs/gm-steps-base/tables.md`), as they should be: step 1 changes what is drawn twice, not where it is drawn.

Four things the prototypes showed that the order below is built around:

1. **`cutGround` is half the build and almost all of it is wasted.** Every `grass|flat` sheet, the far plate and the neighbours' lawns (450,000 triangles at 2400 W Heiman) are copied triangle by triangle through it to remove stoops, aprons and walk triangles that touch a few hundred of them (`siteScene.ts:1022-1024`, `streetDetails.ts:42-131`). Subtracting those shapes from the lawn polygon before it is triangulated gives the same picture and takes 4.3 s down to 0.4 s. This is the cheapest, safest win and it is also the first piece of the partition, so it goes first.
2. **Exact heights cannot go first.** Two overlapping sheets keep their order today only because both read the same lattice (`siteScene.ts:841-842`). The lot lawn is 0.8 in over the parcel lawn and paving 1.1 in over the lot lawn. Once each sheet follows the plan within its own tolerance, a lawn passing under a driveway can come through it. So overlaps are removed (step 1) before heights become exact (step 2).
3. **Exact heights expose two things the lattice was hiding.** With step 2 on, the driveway met the street with a 6.7 in ledge along 794 ft (harness edge `street / driveway`: drawn step 0.3 in today, 6.7 in in the prototype, and the plan's own step is 6.5 in: `gradeDesigned` carries the curb through every driveway, `terrain.ts:1249-1252`, and has no apron ramp). And the curb stood 12.2 in over the street, because it is seated on ground just outside the paving where the plan is already 6 in up (it needs `curbSeat`, `streetDetails.ts:599`, which the default branch of `put()` does not apply). Both are fixed inside step 2, the first in the grading plan itself, per the standing rule.
4. **Refining a whole sheet around a step costs triangles; a line in the mesh does not.** In the exact prototype 59% of the lawn's triangles sat on 9% of its area, in bands along the street edge, pad edges and driveway edges, where an edge of the lawn sheet straddles a step or crease and is halved down to the shortest length. When those lines are region boundaries (step 3) the bands go away. That is why step 2 raises the triangle count and step 3 brings it under today's.

One fix found on the way: cutting the lawn by a paving polygon must keep that polygon's holes. Using only the outer ring removed the lawn of the island inside the townhome alley loop (1,311 hole samples, about 3,500 sf, at 2622 W Heiman); with holes kept, 0.

## 2. Where we end up (the target the steps converge on)

### Data structures

New folder `src/features/site-plan/render3d/ground/`. Four small modules; nothing new in `package.json` (`polygon-clipping` 0.15.7 is already a dependency and already used at `siteScene.ts:1072-1090`; earcut ships inside three and is already what `turfPatch`, `flatRegion` and `turfSheet` use through `THREE.ShapeGeometry`).

```ts
// ground/planSurface.ts
/** The grading plan as the ground reads it. One object per build, shared by the mesh and by groundAt. */
export interface PlanSurface {
  /** grade.terrain.heightAt, remembered (key: x and y rounded to 2 mm). */
  at(x: number, y: number): number;
  /** The plan read `SIDE_M` (0.03 m, as curbSeat does) to one side of a line: the unit normal points into the region asking. */
  beside(x: number, y: number, nx: number, ny: number): number;
  /** Where a finish has its own surface: court plane (grade.pavementHeightAt), a graded walk (FinishedWalk.heightAt),
   *  the public street tie (frontage.roadAt), a frontage apron, a pad (constant). Falls back to `at`. */
  finish(source: HeightSource): (x: number, y: number) => number;
  outside(x: number, y: number): number;            // Terrain.outside, for the level far field
}
export type HeightSource = { kind: 'plan' } | { kind: 'court' } | { kind: 'walk'; id: string } | { kind: 'road'; id: string }
  | { kind: 'apron'; id: string } | { kind: 'pad'; z: number } | { kind: 'basin'; z: (x: number, y: number) => number };

// ground/regions.ts
export interface GroundRegion {
  owner: string;                 // exactly today's owner strings: 'site', 'lot:3', 'pavement:<id>', 'driveway:<id>', 'court-pavement:0', 'graded-walk:<id>', 'context-parcels', 'ground', ...
  key: string;                   // today's bin key: 'grass|flat', 'fresh-asphalt|flat', 'concrete|flat', 'grass|ground', ...
  color: readonly number[];
  rank: number;                  // who is drawn where two overlap (table below)
  shape: MultiPolygon;           // polygon-clipping's type, local metres, holes kept
  height: HeightSource;
  tolM: number; minEdgeM: number;// how closely the interior follows the plan
  drawn: boolean;                // false for a building pad and a stoop slab: they only cut the ground, something else is drawn there
}
export interface OpenRegion extends GroundRegion { open: MultiPolygon }   // shape less every higher rank, noded

// ground/edges.ts
/** Every boundary segment after noding, keyed by its two end points (rounded to 1 mm, ordered). */
export interface EdgeBook { add(region: number, a: XY, b: XY, za: number, zb: number): void; steps(): StepFace[] }
export interface StepFace { a: XYZ; b: XYZ; a2: XYZ; b2: XYZ; upper: number; lower: number }   // region indices

// ground/lay.ts
export function layOnPlan(g: THREE.BufferGeometry, h: (x: number, y: number) => number, opts: LayOptions): THREE.BufferGeometry;
```

Rank, highest first (a higher rank cuts every lower one):

| Rank | Region | Drawn by | Height source |
|---|---|---|---|
| 1 | building pad (the hull the grading levels, `terrain.ts:839`) | the building, its plinth | pad |
| 2 | stoop walk and garage apron rectangles, pool basin | `approachGeometry`, pool | their own |
| 3 | graded walks (`grade.finishedWalks`) | their own exact triangles (`siteScene.ts:1376-1384`) | walk |
| 4 | curb band (gutter pan and curb top, from `data.curbs`) | swept curb section | paving edge |
| 5 | driveways, frontage aprons | region | plan / apron |
| 6 | plan walks (`kind: 'walk'`), walk ribbons | region | plan / pad |
| 7 | parking court union, drives, the plan's streets | region | court / plan |
| 8 | pond and basin footprints, wetland | region / basin profile | basin / plan |
| 9 | greenspace | region | plan |
| 10 | lot lawns | region | plan |
| 11 | parcel lawn | region | plan |
| 12 | public street cross-section (asphalt, walk, verge) and inferred street strips | region | road / plan |
| 13 | neighbours' lawns | region | plan (survey) |
| 14 | far plate | region | plan (survey), level past the survey |

The order of ranks 3, 5 and 6 is what the code does today: a graded walk cuts a driveway (`siteScene.ts:1024`, `lowered ? [...apronCuts, ...walkCuts]`), a driveway cuts a plan walk (`siteScene.ts:1525-1530` and `1543-1548`).

### How each kind of edge is represented

- **Flush edge (lawn to driveway, walk to lawn, lot to lot).** One line, both sides read the plan at the same points, same heights. No face.
- **Curb.** The curb line is already one list for both looks and for the takeoff (`curbLines.ts:64`, `massingData.ts:944`). It becomes a mesh line: the paving region stops at the inner edge of the 24 in gutter pan, the ground behind starts at the back of curb (7 in out), and the swept section of `curbAndGutter` (`streetDetails.ts:552`) fills the band between. The pan's inner edge takes the paving's height at that edge; the top stands 6 in over the paving edge (`CURB_HEIGHT_M`); the back comes down to the plan read on the lawn side. On a designed street the plan itself steps up 6 in at the pavement edge (`terrain.ts:1252`, `ns.z + std.curbM`), so the back of curb is flush with the verge and the 6 in face is the plan's own step. The pan no longer needs its 5/8 in lift (`streetDetails.ts:500-502`): nothing is under it.
- **Pad edge.** The ground stops at the pad hull. Where the ground beside the pad is below the floor, the existing plinth (`gradeContactTriangles`, `siteScene.ts:1690`) is the face; it reads the same `PlanSurface.beside` as the lawn's edge vertices, so the two meet in one line. Where the plan puts ground above the floor at a wall (the plan's own worst is 5.8 in at 2400 W Heiman, 52 in at 1023 21st Ave N) that is drawn as it is and reported: it is a grading plan defect, not hidden.
- **Wall.** `grade.walls` paths (`terrain.ts:502`, drawn at `siteScene.ts:1712-1716`) are noded into the region they cross as constraint lines: the region is split along the wall, each side reads the plan on its own side, and `retainingWallFace` already spans `bottomM` to `topM`. Walls found by `stepWalls` are 3.3 ft axis-aligned pieces from a 1 m scan (`terrain.ts:748-789`), so the line is a staircase in plan; the ground is exact to within 20 in of the true line. Making the wall a smooth line is a grading change (audit P2-14), listed under risks.
- **Pond.** The basin footprint is a region whose height is the existing `rainGardenProfile` (`siteScene.ts:1432`); its rim vertices take the plan's height, so the bank meets the lawn in one line. The "pond under greenspace" duplicate (T9: 2,567 sf at 2622 W Heiman, 28,102 sf wetland at Union Hill) disappears because rank 8 cuts rank 9.
- **Public street tie.** Rank 12. Inside the frontage masks the height source is `frontage.roadAt` (today the `road` branch of `put()`, `siteScene.ts:1001-1009`, with its 5 in drop removed); the site's drive apron is a rank 5 region with `gradedApron.heightAt` (`siteScene.ts:1503-1511`). The mouth of the drive is then one line shared by the apron and the street asphalt. Where the plan's own heights do not meet there (Mt View: 39 in in the plan, audit P1-13) the step face is drawn and reported.
- **Any other step** between two regions (found by the `EdgeBook`: the two sides' heights differ by more than 1/4 in at either end): a vertical face in the upper side's finish, darkened. A boundary with only one side booked is a gap; the harness counts them (target 0).

### The algorithm

1. **Collect** (`groundRegions(data, grade, opts)`): one pass over what `buildSiteModel` already loops over (`data.lawn`, `data.lots`, `data.polygons`, `court`, `data.walks`, `data.curbs`, `data.contextPolygons`, `streetSurface`, the road ribbons) producing regions instead of calling `put()` with a lifted flat sheet. Owners, keys and colours are copied from the calls they replace.
2. **Partition**: for each rank from the top, `open = polygonClipping.difference(shape, ...higher shapes whose box overlaps)`. Coordinates are rounded to 1 mm first. Each call is in a try/catch; a region that throws falls back to today's path for that one owner and is logged.
3. **Node and heal**: every ring vertex is put in a 1 mm hash; a ring edge that passes within 1 mm of another region's vertex takes that vertex (so both sides of a line have the same points). An `open` piece thinner than 2 in (area over perimeter) is given to the higher-rank neighbour along its longest edge instead of being drawn as a hairline of lawn between two pavings.
4. **Triangulate** each `open` polygon with holes (`turfPatch` / `flatRegion` as they are).
5. **Lay** (`layOnPlan`, replaces `drape` and `latticeHeight` for the ground): an edge is halved when the plan at its midpoint or quarter points leaves the straight line between its ends by more than `tolM`, down to `minEdgeM`; the decision uses only the edge's two end points (ordered), so two triangles sharing an edge always agree and the mesh stays closed with no shared bookkeeping. Boundary edges are halved to 5 ft regardless of the plan, so both regions on a line split it identically even though they read different sides. A triangle with one, two or three halved edges becomes two, three or four. Triangles with no area are dropped (three points in a line never stop halving: this hung the first prototype). Vertex heights: interior vertices `h(x, y)`; boundary vertices `beside` their own region. Normals are summed from the laid triangles (today `drape` evaluates the plan four more times per vertex for them, `terrain.ts:246-251`).
6. **Faces**: step faces from the `EdgeBook`; curb sections along `data.curbs`.
7. **Hand over**: each region's geometry goes through `put(key, geometry, color, true)` under its owner. `worldZ = true` skips `drape` and the `seat` map; bins, `keepParts`, `parts.push({ owner, slot })` (`siteScene.ts:1029-1030`) and the pool UV step are untouched.

### What reads the ground, and what it reads afterwards

| Reader | Today | After |
|---|---|---|
| `SiteModel.groundAt` (`siteScene.ts:846`, returned at `2265`) | 20 ft lattice of the plan lowered 6.5 in | `PlanSurface.at` (exact, remembered). Same signature. |
| Trees, shrubs, kit placements (`siteScene.ts:1892`, `2086`, `kit/compile.ts:185`, `230`) | `groundAt` | unchanged call; now within the lay tolerance of the drawn lawn (2 in in open lawn, exact at edges) |
| Cars (`seatVehicle`, `siteScene.ts:1780`, `vehiclePlacement.ts:16`) | `courtAt` on a court, else `groundAt` + slab | `PlanSurface.finish` of the region the wheel is on; no slab constant |
| Stoops and aprons (`approachGeometry`, `siteScene.ts:1667`; `streetDetails.ts:201`) | pad + threshold to `groundAt` + paving constant | pad + threshold to the plan at the end point; the rectangle is rank 2, so nothing is under it |
| Plinths and porch supports (`siteScene.ts:1690`, `1706`) | `groundAt + yardZ` | `PlanSurface.beside` the pad |
| Walk mode, camera placement, shots (`streetWalk.ts:53`, `100`; `RenderView.tsx:361-397`, `595`; `shots.ts:129`; `exportJob.ts:283-311`) | `model.groundAt` | unchanged |
| Picking (`siteScene.ts:2226-2247`) | unseen building solids at the pad | unchanged; the ground is not pickable today |
| Exports and tests (`keepParts`, part owners; `exportJob.ts:178`; 11 test files) | owner and slot per part | same owners and slots; a region that today is several parts under one owner stays one owner |
| Harness (`measure.test.ts`: classes from owner and slot) | | same classes; see step 0 for the two rows it needs |
| Model park (`modelPark.ts`) | keyed by the data object and options | unchanged: the ground adds no option and no state outside the model; `releaseGpu` and `dispose` traverse the same root |
| Both looks | Review uses prisms for lawns (`siteScene.ts:1307`), Rendering uses sheets | one path for both; the look only picks key and colour |

## 3. The steps

Each step is one pull request, behind `opts.ground` (default on once its harness result is in; the old path stays one release for comparison and is deleted in step 6). Harness command for each: `REPO=<checkout> run_measure2.sh <tag> <plans>`.

### Step 0. Two harness rows and the switch (no change to the picture)

- Add to `measure.test.ts`: T11 "triangles and time": triangles through `put()` by owner class, time inside laying and cutting, total scene build; T12 "drawn more than once": parcel area where two ground classes cover the same point (any height), and boundary segments with only one side.
- T1 today measures `latticeHeight` itself, not the model (`measure.test.ts:58`). Keep it, and add the same row for the top drawn surface, so the number moves when the model does.
- `SiteModelOptions.ground?: 'sheets' | 'cut' | 'exact' | 'mesh'`.
- Harness after: identical tables; T11 for 2400 W Heiman reads 548,138 triangles, 3.8 s laying, 4.3 s cutting (Review).

### Step 1. Lawns and the far plate are cut open as polygons; nothing is under paving any more

What changes, all inside `siteScene.ts`:
- `openTurf` (`1088-1091`) gets the full cutter list instead of basins and court only: every paving polygon with its holes (`paved`, built at `1048-1054`, in both looks), the lot rings when cutting the parcel lawn, stoop and apron rectangles (the rectangle `approachCut` describes, `streetDetails.ts:16`), pool basins, and one ring per unbroken run of each graded walk's cross sections (`FinishedWalk.sections`, `walkGrading.ts:23`).
- The Review look's parcel lawn goes through `openTurf` too (today a prism with a bottom face nobody sees, `1307`).
- The far plate (`1111-1117`) is cut by the parcel and the neighbours' parcels; the neighbours' lawns (`1172`) by graded walks and aprons that reach them (873 of their triangles are removed by `cutGround` today at 2400 W Heiman, so this is needed, not optional).
- Sheets built this way skip `cutGround` (`1022-1027`). `cutGround` stays for driveways and walk surfaces until step 3.
- Heights do not change: same lattice, same lifts.

Reuses `openTurf`, `turfPatch`, `polygonClipping.difference`, `overlapsBbox`. Deletes nothing yet.

Harness after (measured with the prototype): T2 to T9 unchanged to the digit; holes 0; T11 at 2400 W Heiman 461,693 triangles, cutting 0.4 s, scene build 8.4 to 3.8 s (Review) and 12.4 to 7.2 s (Rendering); the other three plans as in section 1. T12 falls by the lawn-under-paving and lot-over-parcel area.

Risk in this step: a cutter that is not drawn leaves a hole (the island case above). The harness hole count is the gate: 0 on all eight plans before merge.

### Step 2. Exact heights for everything that is laid; three plan fixes that exactness needs

- `layOnPlan` replaces the default branch `drape(painted, lifted!, lattice)` (`1016`). On the site (inside `data.parcelRing`) tolerance 2 in and shortest edge 3.3 ft for lawn, 1/2 in and 1.6 ft for paving; off the site no plan test at all, longest edge 28 ft, which is today's 20 ft lattice density.
- `groundAt` becomes `lifted.heightAt` (the plan less the datum), so trees, cars, stoops and plinths follow.
- Curbs go through their `laidWith.seat` in this branch too (`1010`), so the curb stands on the paving's edge height: 6 in, not 12.
- Still the PR #501 frame: the datum and the per-kind lifts stay, so the lawn stays 1 in under the plan and paving 1/4 in over. Overlap order is safe because step 1 removed the overlaps that mattered (lawn under paving, parcel under lot).
- Grading plan fixes in `terrain.ts`, in the same pull request because the picture is wrong without them, and they change earthwork by little:
  a. **Driveway apron through the curb**: inside a driveway ring, between the pavement edge and the back of the planting strip, the plan ramps from the gutter to the walk's level instead of holding the 6 in curb (`designed`, `terrain.ts:1249-1252`). Without it every driveway mouth is a 6.7 in ledge (measured).
  b. **Back of curb on a parking court**: `gradeSite` leaves the ground behind a court's curb flush with the pavement, so the curb top stands 6 in over the lawn. Raise the tie-in start by the curb height along curbed edges (`data.curbs`), as `gradeDesigned` does for streets.
  c. Audit P1-10 (the garage inside the building graded as a sloped lot) if not already done on the Stage 1 list.

Harness after (measured unless marked): T2 lawn -1.8 in, range -3.0 to -0.8 (today -11.2 to +11.2 in the Illustrated look); street asphalt +0.2 in, -0.14 to +0.38 (today -1.5 to +4.8); driveway -1.2 to +1.4 (today -5.5 to +3.3). T8: houses with ground more than 12 in above the floor 2 to 0 at 2400 W Heiman (expected 0 on all eight wherever the plan's own figure is under 12 in; 1023 21st Ave N stays until fix c). T5: drawn running and cross slopes equal the plan's within 0.5% (expected; the asphalt is within 0.4 in of the plan). T3 curb above pavement 5.9 to 6.1 in (expected, with the seat). T4 `street / driveway` drawn less plan 0, and drawn step 0 to 1 in once fix a is in (expected). T11: scene build 5.6 s against 8.4 s; triangles up, 622,499 against 548,138 (lawn 204,627 against 95,997). That rise is accepted for one step and is the reason step 3 follows immediately.

### Step 3. Regions with ranks on the site: every point drawn once, lines instead of bands

- `groundRegions`, `partition`, noding and sliver healing for ranks 1 to 11. The paving loop (`1410-1565`) emits regions instead of prisms: a slab becomes a surface. `joinedPavement` (`2350`) is no longer needed for drawing (ranks merge what touches).
- Boundary vertices read `beside`; the `EdgeBook` supplies step faces. The lawn no longer straddles the street edge, a pad edge or a driveway edge.
- The datum goes: `GROUND_DATUM_M`, `lifted`, `lowered`, `slabTop`, `pavingTop`, `yardZ`, `parcelLawnZ` and the lifts for lawn, greenspace, pavement, home pavement in `groundLayers.ts` are deleted for these kinds. Lawn and paving are at the plan. What stays lifted is only what lies on a finish: stripes, walk joints, hazard hatches, the parcel line. They are laid with the same rule on the finish under them, 1 in up (twice the paving tolerance plus 1/4 in), so they cannot go under it.
- The lawn is cut at pad hulls (rank 1), so no lawn runs under a building.
- `cutGround` is no longer called for anything on the site.

Harness after (expected): T2 lawn 0 in, range within -1 to +1; paving 0 in within 0.4; T4 every "drawn less plan" within 1 in at p05 and p95, pad edges included; T9 0 sf on the site; T12 0 sf drawn twice on the site, 0 one-sided boundary segments. T11: lawn at 2400 W Heiman about 60,000 triangles (the 59% that sat in bands is gone; estimate from the size histogram, not measured), total under today's 548,138.

### Step 4. Curbs, walls and ponds as lines

- Rank 4 curb bands from `data.curbs`; `curbAndGutter` takes its three heights per station from `PlanSurface` (paving edge, paving edge + 6 in, `beside` the back) instead of two constants and a drape. `curbSeat`, `laidWith` and the pan's 5/8 in lift are deleted.
- Wall paths noded in as constraints; pond rim; step faces for the rest.
- `planCurb` for inferred streets (`1294`) moves in step 5.

Harness after (expected): T3 curb above pavement 6.0 in at p05, median and p95 on all plans and both looks; curb top above ground behind 0 to 0.5 in on streets and on courts (with fix b); T9 "curb / site", "pavement / streets/curb" pairs 0 sf; T4 `drive[curb] / open[site]` drawn less plan within 1 in (today -9.6 to +11.2 at 468 Ponder, -152 to +26 at Mt View; what remains at Mt View is the plan's own).

### Step 5. Off the site: public streets, inferred streets, neighbours, far plate

- Ranks 12 to 14 join the partition. The mapped road's three ribbons (`1245-1247`) and `streetDetails` asphalt and walk become regions with the `road` height source; the inferred `streets` strip is cut where the mapped street is drawn (perf finding 11: drawn two to eight times over today).
- The neighbours' lawns lose their prism bottoms; the far plate is the survey with the level far field, drawn once.

Harness after (expected): T5 public street rows: drawn running grade equals the plan's (today 16.5% against 10.6% at 1023 21st Ave N); T9 "graded-walk / streets" pairs 0 sf; T11 neighbours' lawn 204,289 to about 100,000 triangles and far plate 135,871 to under 60,000 at 2400 W Heiman (estimates: half of each is bottom faces or area under another sheet).

### Step 6. Delete, then make it cheap

Deleted last, once the switch has been on for a release: the lattice branch of `put()` and `latticeHeight` (kept only if `garageReviewOverlay` or a test still needs it), `drape` for ground kinds (it stays for the reference-grade path until that is moved), `cutGround`, `walkCuts`, `cuts`, `apronCuts`, `openAroundPavementAndBeds`, the `seat` entries for walks, `groundLayers.ts` down to the overlay offsets.

Then performance work that is safe only when there is one path: `layOnPlan` on typed arrays with an index (the prototype allocates one small array per vertex, as `drape` does); one `PlanSurface` memo shared with `stepWalls`; the ground built as plain typed arrays so it can move to a worker (perf finding 1) without touching three.js.

Harness after (expected): T11 scene build under 3 s at 2400 W Heiman in Review, under 5 s in Rendering; no other table moves.

## 4. Exactness: what will equal the plan and what will not

| Where | After the last step | Why not exact |
|---|---|---|
| Every vertex | the plan's height, to floating point | |
| Every line between two finishes | the plan read on each side, 1.2 in from the line | `beside` reads 0.03 m in; on a 33% bank that is 0.4 in |
| Paving interior (streets, drives, courts, driveways, walks) | within 1/2 in | lay tolerance; measured -0.18 to +0.38 in at 1 to 2 in tolerance already, because paving is planes and smooth profiles |
| Lawn interior on the site | within 2 in, typically within 1 in | lay tolerance; measured plus or minus 1.1 in (p05 to p95) at 2 in tolerance before break lines |
| A crease the mesh has no line for (the edge of the 10 ft fall-away band, a tie-in's catch line) | up to 3 in on a 3.3 ft edge where 5% meets 33% | shortest edge; add the band's outer ring as a constraint line if the harness shows it matters |
| Walls found by the 1 m scan | within 20 in in plan of the true step line | the wall list is a staircase of 3.3 ft pieces |
| Curb | 6.0 in above the paving edge everywhere | by construction |
| Off the site | as today (28 ft longest edge over the survey) | not the grading plan's work; left coarse on purpose. Refining the raw survey to 1 in was what ran the first prototype out of memory |

What the mesh will not fix, because the plan itself has it (each becomes visible and reported instead of hidden): ground above the floor where the plan has it (1023 21st Ave N), the drive 39 in off the street at Mt View, driveways over 12%, sidewalks at 8.3%.

## 5. Performance

Measured: step 1 alone takes the scene build from 8.4 to 3.8 s (Review) and 12.4 to 7.2 s (Rendering) at 2400 W Heiman, with 16% fewer triangles. Step 2 on top is 5.6 s with an untuned `layOnPlan`.

Expected at the end, 2400 W Heiman, Review: about 250,000 triangles through `put()` against 548,138 (lawn 60,000, paving 45,000, off-site 160,000, curbs and the rest unchanged), scene build under 3 s. For the 147-lot plan the lawn's 722,046 triangles are mostly overlap (28% drawn twice) and lattice slices of both prism faces; one layer at 2 in tolerance with lines at the edges should be 100,000 to 150,000. I did not measure that plan (it is not in the harness set); the audit's 37,000 is a bare 10 ft lattice with no edges and is not reachable with exact edges.

Plan evaluations: one per vertex and up to three per tested edge, all remembered, so about 2.5 per final triangle; today's `drape` makes about 5 per vertex for the normal alone. Evaluations in the exact prototype: about 640,000 at 1 in tolerance on this plan.

## 6. Risks and how each is contained

1. **`polygon-clipping` throws on a bad ring.** Per-region try/catch with fallback to today's path for that owner; coordinates rounded to 1 mm first; the harness logs any fallback. None on four plans.
2. **A cutter with nothing drawn in it leaves a hole** (islands, a polygon the paving loop skips such as `illustration:street-connection` on court plans, `siteScene.ts:1513`). Cutters are built from the same list the drawing loop draws, holes kept; the harness hole count gates every step.
3. **Slivers between polygons that are slightly off** show as hairlines of lawn. Step 3's healing gives pieces thinner than 2 in to the neighbour; until then the lot and parcel lawns still fill gaps exactly as today.
4. **Exactness shows grading plan defects that the lattice blurred** (driveway ledge, curb doubled, ground above floors). Step 2 carries the plan fixes it needs; the rest are listed in section 4 and stay visible on purpose.
5. **Triangles rise for one step** (step 2). Merge steps 2 and 3 in the same week; if step 3 slips, step 2 can run with 3 in tolerance on lawn (226,406 against 286,612 triangles in the harness region, lawn range -3.6 to -0.3 in, measured).
6. **Overlays under the finish they lie on.** They use the same lay rule and stand 1 in up; the camera-fitted depth range from the quick wins already separates 1 in at aerial distances.
7. **Tests that pin today's numbers** (`groundDatum.test.ts`, `fittedApronHeight.test.ts`, `curbLines.test.ts`, `referenceGrade.test.ts`, `biogarden.test.ts`). The reference-grade path (`data.referenceGrade`) is left on the old code through step 5 and moved last; the others are updated in the step that changes their number, and the change is the harness figure for that step.
8. **Walls as staircases.** Accept for now; a grading change (trace the step line once, audit P2-14) removes it and is independent of the mesh.
9. **Earthwork moves with plan fixes a and b.** Small (a ramp across a 6 ft strip per driveway; a 6 in rise along court curbs) but it reaches the pro forma; report the cut and fill before and after in that pull request.
10. **Non-ending subdivision.** Zero-area triangles are dropped and the output is capped per piece with a logged warning; both are in the prototype after it hung once.

## 7. Build step 1 tomorrow

1. In `buildSiteModel`, after `slabs` and `walks` exist (`siteScene.ts:889-958`), build `hard: ClipPolygon[]`: one rectangle per `s.approach` (half width less 0.004 m, or 0 for joined walks and aprons, as `approachCut` does at `966-969`), one per pool basin, and one ring per run of `w.sections` for each graded walk (start a new ring when two consecutive section midpoints are more than 8 ft apart).
2. Build `pavedCuts` from `data.polygons` with the same filter the paving loop draws (`!p.building`, `SITE[p.kind]` not grass, no `stormwaterRole`, no `hazard`, not a skipped `illustration:street-connection`), using `clipPoly(p.polygon)` with holes, in both looks.
3. `openTurf(ring, z, color)`: `cutters = [...bedCuts, ...court, ...pavedCuts, ...hard, ...(owner === 'site' && lots are drawn ? lotRings : [])]` filtered by `overlapsBbox`; `polygonClipping.difference` in a try/catch that falls back to the current body; `put('grass|flat', turfPatch(patch, z), color)` with a flag that makes `put()` skip `cutGround` for these sheets.
4. Use `openTurf` for the Review parcel lawn (`1307`), cut the far plate by the parcel and neighbours' rings plus `hard` (`1111-1117`), and cut each neighbour lawn by `hard` where boxes overlap (`1172`).
5. Run `run_measure2.sh <tag>` on all eight plans in both looks. Gate: tables T2 to T9 identical to the base run, holes 0, no fallback logged, T11 cutting time under 0.5 s.

The prototype patch has a working version of 1 to 4 (search for `GM_CUT` and `GM_NOCUT`); it is a measurement aid, not the code to merge.
