# 1011 21st Ave N (487850): "a street that's not part of the parcel with a huge hill in the middle"

Read-only diagnosis, 2026-12-11. Code: `origin/main` cb3dd8c8 (the live build is 1d79fa5; nothing in the 3D ground changed between
them). Local runs use the live capture in `audit/p487850/net1/` (engine plan, neighbours, topo) rebuilt through
`mfPlanToElements` → `buildMassingData` → `gradeMassingSite` → `buildSiteModel`, in a scratch copy (`diag487/`). Read-only
selects on Supabase. Nothing was edited in the repo, a worktree, the live site or the database.

Evidence files are in `street-hill/` beside this note:
- `p487850_layers.png`: the parcel, the neighbours, the grey surface the scene paves, the mapped centre lines with 25 ft
  each side, and the rail line.
- `p487850_existing.png`, `p487850_plan.png`, `p487850_mesh.png`: the existing survey, the grading plan and the drawn
  mesh, as heights above the model zero (452.6 ft NAVD88). The scale runs from blue at -12 ft to red at +14 ft and is
  clipped at +14 ft.
- `p487850_rail.json`: the profile along the rail and the cut across it.
- `t14_*.json`, `t14_all.log`: the metric on 487850 and the nine harness captures.
- `d487.test.ts.txt`, `t14.test.ts.txt`, `mkplan.py`, `lines.json`: the scripts and the TIGER lines they read.

## 1. What the grey surface is

It is the "streets laid between parcels" surface: `inferredStreets` in `render3d/siteScene.ts:1332-1349`, built by
`streetSurface(streetGaps(parcelRings), parcelRings)` (`siteScene.ts:550`, `:692`). `streetGaps` looks at the gaps between
the parcels that `fn_planner_neighbors` returns (`public.parcels` within 500 ft, capped at 60). Wherever another parcel
faces an edge within 32 m (105 ft), it lays a strip across the gap. The strips are merged and the parcels cut out of them.
Nothing checks that a street is mapped there.

At 1011 21st Ave N, the gap along the parcel's south-west (diagonal) line is not a street. It is the **Nashville & Eastern
RR** right-of-way:
- It shows in `public.transport_line_2274` as kind `rail`, MTFCC R1011, from the Census TIGERweb Transportation layer.
- The rail centre line runs 49.5 ft outside the parcel line.
- No parcel lies within 100 ft of the parcel on that side. The nearest are 2200 Albion St at 100.6 ft, 2301 Alameda St at
  102.7 ft and 2202 Albion St at 103.7 ft.
- OSM `roads` (what the scene gets as `contextRoads`) has no street there. Neither has TIGER.
- The paving starts exactly at the parcel line and runs about 100 ft out to the facing parcels. None of it is inside the
  parcel (inside parcel: 0 sq ft).

How the inferred street surface is made up:

| Measure | sq ft |
|---|---|
| Whole merged surface | 359,490 |
| Drawn inside the mesh window | 252,744 |
| More than 25 ft from every mapped street centre line (OSM `roads` + TIGER) | 95,391 |
| Within 50 ft of the rail centre line | 110,794 |

It is drawn as asphalt in Illustrated (`asphalt|flat`, colour [120,120,122]) and as `plain|flat` in Review.

None of the other candidates explains it:
- It is not a mapped street ribbon.
- It is not a neighbour's lot: neighbours' parcels are drawn as lawn.
- It is not the plan's own drive or parking: the plan's off-parcel paving is 61 sq ft.

## 2. Why it humps

The mesh gives every region the grading plan's height (`groundRegions.ts` header; `buildGroundMesh((x, y) =>
grade.terrain.heightAt(x, y), …)` at `siteScene.ts:1435`). Outside the parcel, the grading plan *is* the USGS survey,
except within 31 ft (+26 ft tie) of a centre line that `gradePublicStreets` profiled (`terrain.ts:855`,
`streetGrading.ts:112`). That profiling applies only to `data.roads`, and no centre line runs along the rail.

The survey there is a rail embankment, about 20 ft high. So the heights are real terrain, not a datum error and not a
read past the plan's extent. The defect is that an embankment is paved and drawn as a street.

### Along the rail centre line

Heights in ft above 452.6, inside the grey surface:

| Station | Place | Existing | Plan | Mesh | Old path |
|---|---|---|---|---|---|
| s 300 ft | | 2.3 | 2.3 | 2.4 | 1.8 |
| s 509 ft | south of Albion | 24.1 | 24.1 | 22.6 | 21.3 |
| s 595 ft | Albion crossing (Albion is profiled there) | 16.4 | 10.3 | 10.3 | 9.8 |
| s 652 ft | beside the parcel, 54 ft off its line | 22.0 | 22.0 | 21.5 | 20.1 |
| s 797 ft | beside the parcel | 19.5 | 19.5 | 19.6 | 18.7 |
| s 954 ft | beside the parcel | 17.3 | 17.3 | 15.1 | 14.7 |
| s 1107 ft | beyond Alameda | -2.8 | -2.8 | -2.2 | -2.4 |

Against a straight line between the ends of that stretch, the drawn surface stands up to 22.6 ft high. Against the smoothed
profile of the nearest mapped street (the T14 measure below), it stands 16.7 ft high.

### Across the rail at s 797 ft, from inside the parcel outwards

| Offset | Plan | Mesh | Existing |
|---|---|---|---|
| -148 to -59 ft (in the parcel) | 0.5 | 0.5 | -0.4 to +4.8 |
| -54 ft (just outside the line, grey surface) | 5.8 | 5.8 | 5.8 |
| -25 ft | 13.4 | 13.4 | 13.4 |
| 0 ft (rail centre line) | 19.5 | 19.6 | 19.5 |
| +25 ft | 14.0 | 14.1 | 14.0 |
| +49 ft (neighbours' lawn) | 15.2 | 14.4 | 15.2 |

At the parcel line, the plan steps 5.3 ft: the parcel's edge is graded to +0.5 and the survey is +5.8 just outside. That
is the "lawn edge" the asphalt spills over in the screenshot. It is a separate grading-plan item. The rough grading stops
at the parcel (`limits.site`), and there is no tie-in slope or wall on this line.

## 3. The old ground path (groundMesh=0)

The old path shows the same thing. With `groundMesh: false`, the inferred streets are drawn as `flatRegion(part,
GROUND.streetGap)` (`siteScene.ts:1526`) and laid onto the survey by `put()`. The old path's heights in the tables above
track the survey within about 1 to 2 ft: 18.7 ft at the crown at s 797 ft, 21.3 ft at s 509 ft. The mesh did not bring
this in. It draws the same surface, at the same heights, as one surface.

## 4. Code and the fix

Where it is drawn:
- `render3d/siteScene.ts:1332-1349`: `inferredStreets` from `streetGaps` and `streetSurface`. The only mask is the
  frontage's `inferredRoadMasks`.
- `render3d/siteScene.ts:550` `streetGaps` (any gap of 32 m or less between two parcels) and `:692` `streetSurface`.
- `render3d/groundRegions.ts:120`: each inferred street polygon is a paved region at `GROUND_PRIORITY.inferredStreet`,
  height from the plan.
- `render3d/siteScene.ts:1526`: the old path's flat sheet.
- Heights: `render3d/terrain.ts:855` grades only `data.roads`. `render3d/streetGrading.ts:16-20`: `STREET_HALF_M` 5.5 m,
  `STREET_CORRIDOR_M` 9.5 m, `STREET_TIE_M` 8 m.
- Data: `ui/massingData.ts:894` takes `contextRoads` from `fn_planner_neighbors.roads`, which reads OSM `public.roads`
  only. Today it returns 0 roads for 6 of these 10 sites (682644, 680001, 659461, 659512, 660125, 672526) and 2 or 3
  for two more (667574, 550510). It returns a full set only round 21st Ave N (487850: 34; 553602: 37). TIGER
  `transport_line_2274` has street centre lines at all ten, and rail at four.

The general fix, the same for every plan:
1. **Pave a street outside the parcel only where a street is mapped.**
   - In `siteScene.ts:1345`, intersect each `streetSurface` piece with the union of a right-of-way band round every mapped
     centre line: `data.roads` and `data.streetLines`, half-width `STREET_CORRIDOR_M` (31 ft).
   - The rest of the gap gets no paved region. It becomes open ground or the neighbours' lawn at the survey's height. Where
     a rail line is mapped, it could get a ballast finish later.
   - This one cut answers "only where mapped" and "clipped to the right-of-way" together.
2. **The kept surface then follows the street's own profile with no extra work.** Inside `STREET_CORRIDOR_M`,
   `gradePublicStreets` holds the plan at the street's profile and crown (k = 1), so the paving reads the profile. No hill
   can stand on a street that is profiled.
3. **Give the scene the streets that are mapped.** Feed TIGER street centre lines (`transport_line_2274`, kinds
   `local` / `secondary`, S1100–S1740) into `fn_planner_neighbors.roads`, behind a parameter and with an engine release
   recorded. Pass rail lines as their own list. Without this, rule 1 would take the inferred streets away at most sites,
   because OSM covers so little.
4. (Separate, grading plan.) Where the parcel's graded edge differs from the survey just outside it by more than the 3:1
   tie allows, draw the tie-in or a wall at the line. Here the step is 5.3 ft on the south-west line.

Rule 1 alone, behind a switch, is a small change to `siteScene.ts` only. It removes the asphalt from the rail corridor at
487850 and 1023 21st Ave N, and from the rail yard at 2400 W Heiman, at once. Rule 3 is what keeps real unmapped-in-OSM
streets paved at Bowfield, Ponder Place, Union Hill and Mt View.

## 5. Step 8 on gm-8 does not cover this

Branch gm-8 (worktree `gm/s8`) has two commits past main: 410b2a71 (step 8a: on by default for designed-street plans)
and 68ca0e01 (step 8b: curbs on streets between parcels, frontage aprons and ramps on the mesh). There are also uncommitted
edits in `siteScene.ts` and `streetDetails.ts`.
- The `inferredStreets` computation is unchanged (`gm/s8 siteScene.ts:1358-1365`).
- 8b adds `inferredStreetCurbs`, which draws a 6 in curb along these same surfaces. That makes the rail corridor look more
  like a street. It does not remove it.
- Build-plan step 8 asks for "regions for inferred streets … each height checked against the plan". That check passes here,
  because the mesh does match the plan (the survey). Neither the mapped-only rule nor a right-of-way clip is in step 8.

So the fix above is new work. It belongs in step 8 or just before it, so that 8b does not put curbs on unmapped gaps.

## 6. How widespread: T14 on the harness plans

T14 measures, for every paved finish the mesh draws outside the parcel:
- its area;
- the area more than 25 ft from a mapped centre line, where mapped means OSM `contextRoads`, the plan's own street lines
  or TIGER street lines;
- the area within 50 ft of a TIGER rail line;
- the worst "hump": the drawn height minus a smooth profile along the nearest centre line (the plan's height every 6.6 ft
  along it, averaged over 66 ft each way).

Mesh forced on. Run locally from the captures; nothing was run against live.

| Plan | Off-parcel paving (sq ft) | Outside a mapped ROW (sq ft) | Within 50 ft of rail (sq ft) | Worst hump in ROW (ft) | Worst hump outside ROW (ft) |
|---|---|---|---|---|---|
| 1011 21st Ave N (487850) | 252,808 | 95,454 | 110,794 | 5.4 | **16.7** |
| 1023 21st Ave N (mf553602) | 226,217 | 69,926 | 77,876 | **10.8** | **16.1** |
| 2400 W Heiman (sf550510) | 211,230 | 137,949 | 127,902 | 0.7 | **13.3** |
| 4701 Bowfield (sf682644) | 186,064 | 17,903 | 0 | **8.5** | **11.9** |
| 5525 Mt View (mf660125) | 33,242 | 10,092 | 0 (CSX is 110 ft away) | 2.4 | 5.1 |
| 0 Hickory Bend (sf672526) | 184,517 | 37,366 | 0 | 2.7 | 2.1 |
| 0 Union Hill (sf680001) | 108,529 | 15,288 (6,069 is plan paving) | 0 | 2.2 | 0.8 |
| 451 Ponder (p659512) | 147,577 | 40,323 | 0 | 1.3 | 1.6 |
| 468 Ponder (p659461) | 123,092 | 15,391 | 0 | 1.1 | 0.9 |
| 2622 W Heiman (th667574) | 71,993 | 2,650 | 0 | 0.9 | 1.1 |

Almost all of it is the `streets` (inferred) class.

- Three of the nine harness plans pave a rail corridor, as 487850 does, with a 13 to 16 ft hump.
- Bowfield's 11.9 ft hump is an unmapped gap 200 ft from any street.
- With OSM lines alone (what the scene has today), every plan except 1023 21st has 98 to 100% of this paving outside a
  mapped right-of-way (`t14_osm_only.log`).

## 7. Proposed rule and gate

**Rule:** "Outside the parcel, the ground is paved only inside a mapped right-of-way. That paving stands on the street's
profile."

**T14 off-parcel paving** (harness, every plan, both looks):
- paving drawn outside the parcel and more than 31 ft from every mapped centre line: at most 500 sq ft (slivers at
  corners);
- paving within 50 ft of a mapped rail line: 0 sq ft;
- worst hump above the smoothed centre-line profile, on paving inside a right-of-way: at most 1 ft;
- worst hump anywhere on off-parcel paving: at most 2 ft.

Today it fails on 1011 and 1023 21st, 2400 W Heiman and Bowfield, by area and by hump. The fix in section 4 (rules 1 to 3)
should bring all ten under the gate. Rule 3's data feed must land first, or the area limit passes only because the
streets are gone.
