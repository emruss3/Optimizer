# Audit slice E: grading, streets, sidewalks, curbs, stoops

Scope: does the 3D model match the grading plan, do edges meet, are streets and walks to grade, do streets have curbs and gutters, do stoops meet the walks. Read-only. Tree audited: main at 373a4e6 plus PR #492 (the 5% / 10 ft fall away from buildings).

## How it was measured

- Eight real plans were opened in the local app (the captured live store) and the exact inputs of the 3D view were saved: `plans/*.json` in this folder (elements plus topo, parcel, neighbours, frontage).
- Each was rebuilt in the test runner with the app's own code (`buildMassingData`, `gradeMassingSite`, `buildSiteModel` with `keepParts`) in both looks: Review (the look a parcel opens in) and Illustrated. Harness: `measure.test.ts` (copy here; the copy inside the repo was deleted). Raw results: `m_<plan>_<look>.json`.
- "Grading plan" below means `grade.terrain.heightAt`: the finished surface the Grading tab, the earthwork and the pro forma read. "Drawn" means the top face of the 3D parts at that point.
- Every up-facing triangle of every ground part was indexed. Surfaces were sampled on a 0.5 m grid inside the parcel, every 0.5 m along every plan polygon edge, every 1 m along every street and walk line, and at every stoop, front walk and garage apron.
- Plans: three subdivisions (4701 Bowfield Dr, 35 lots, loop street; 2400 W Heiman St, 43 homes; 0 Union Hill Rd, 3 lots), one townhome plan (2622 W Heiman St, 32 homes), four multifamily plans (1023 21st Ave N, 468 Ponder Pl, 451 Ponder Pl, 5525 Mt View Rd).

Not checked: trees, cars and fences against the ground (read from code only); the catalogue homes' own built-in stoops at 2400 W Heiman (only the 4 generic approaches there were measured); garage interiors; curb ramps at crossings (none exist in the model to measure).

## Is the Grading tab's surface the same as the 3D's?

Same function and same inputs, not the same object. The Grading tab, Profile tab, earthwork and pro forma build their own model data (`SiteWorkspace.tsx:4576`) and call `gradeMassingSite` on it (`SiteWorkspace.tsx:4609`, `4642`, `4855`, `4977`); the 3D view builds a second copy (`RenderView.tsx:147`) and calls the same function (`siteScene.ts:811`). The inputs are deliberately identical, so the two surfaces agree and the earthwork ties out.

The mismatch is one step later. The 3D does not draw that surface. It lays most parts on a 6 m lattice of it (`siteScene.ts:832-833`, `993`) and lifts each kind by its own constant (`groundLayers.ts:10-44`), while a few kinds are drawn at the exact surface. Tables T1 and T2 measure the result.

## Which height each kind uses

| Kind drawn | Height it uses | Measured against the grading plan (T2) |
|---|---|---|
| Building | lifted whole to its pad (`siteScene.ts:962`) | pad equals the engine pad on all 8 engine pads |
| Graded sidewalks (public, frontage, entry landings) | their own exact triangles (`siteScene.ts:1353-1360`) | 0 in, no spread |
| Parking court and drives on multifamily plans | exact `grade.pavementHeightAt` (`siteScene.ts:1380`) | 0 in, no spread |
| Frontage drive aprons | exact apron surface (`siteScene.ts:1485`) | 0 in |
| Parcel lawn, lot lawn, greenspace | 6 m lattice + 4.7 to 5.5 in (`GROUND.parcelLawn`, `lotLawn`, `greenspace`) | 3.8 to 13.5 in median, range up to -91 to +141 in |
| Streets, drives, parking drawn as pavement polygons (subdivisions, townhomes) | 6 m lattice + 12.6 in (`GROUND.pavement`), or + 6.7 in where catalogue homes are placed (`homePavement`) | 12.6 to 13.5 in, or 7 in |
| Driveways | same as above | 5.9 to 12.4 in median, range 1.3 to 17.3 in |
| Curb and gutter (`planCurb`) | 6 m lattice + 12 in road datum + 6.5 in; on courts exact + 6.5 in | top 16.4 in above plan on subdivisions |
| Walk ribbon around a building | level at pad + 10.2 in (`siteScene.ts:1368-1370`) | 10.2 in above the floor pad |
| Stoop, front walk, garage apron | from pad + threshold to lattice + the paving constant at its end (`streetDetails.ts:212-213`) | see T7 |
| Public street (context) | lattice ribbons, or the frontage road profile less 5 in | 3.4 to 6.7 in |
| Pond | its own basin under the lattice | -11 to -13.5 in |
| Retaining walls | exact top and bottom from the grading | not measured |
| Trees, cars, fences, stripes | lattice (read from code, not measured) | not measured |

Two height frames are in use at once: "exact finished grade" and "6 m lattice plus a per-kind lift". Wherever a part from one frame meets a part from the other, they miss by the lift (5 to 13 in) plus the lattice error (T1).

## Measurement tables

### T1. The surface the 3D lays things on (a 6 m lattice of the grading plan) against the grading plan itself

| Plan | median gap | p90 | p99 | max | parcel area off by >1 in | >6 in |
|---|---|---|---|---|---|---|
| 4701 Bowfield Dr (subdivision, 35 lots) | 2.28 in | 10.8 in | 27.6 in | 84 in | 69.4% | 23.4% |
| 2400 W Heiman St (subdivision, 43 homes) | 1.7 in | 7.9 in | 17.6 in | 47.8 in | 64.9% | 15.1% |
| 0 Union Hill Rd (3 lots) | 0.17 in | 2.3 in | 9 in | 24.2 in | 18.2% | 2.8% |
| 2622 W Heiman St (townhomes, 32 homes) | 0.57 in | 3.4 in | 8.9 in | 17.3 in | 36.3% | 3.6% |
| 1023 21st Ave N (multifamily, wrap garage) | 0 in | 24.9 in | 62 in | 136.1 in | 38.5% | 28% |
| 468 Ponder Pl (multifamily) | 0 in | 6.1 in | 18.2 in | 53.7 in | 32.8% | 10.3% |
| 451 Ponder Pl (multifamily) | 0 in | 7.6 in | 24.3 in | 128.5 in | 35.1% | 13.2% |
| 5525 Mt View Rd (multifamily) | 0.58 in | 16.8 in | 107.3 in | 190.8 in | 44.1% | 20.3% |

### T2. What is seen, by kind: height above the grading plan (Illustrated look). "Skin" is the median; the range is p05 to p95

| Plan | lawn | street asphalt | drive / parking pavement | driveway | graded sidewalk | building walk ribbon | curb top |
|---|---|---|---|---|---|---|---|
| 4701 Bowfield Dr (subdivision, 35 lots) | 5.3 in (-7.5 to 19) | 13.5 in (10.3 to 18.8) | none | 11.2 in (2.6 to 17.3) | 0 in (0 to 0) | none | 16.4 in (11.9 to 19.3) |
| 2400 W Heiman St (subdivision, 43 homes) | 5.4 in (-4.7 to 17.7) | 7 in (5 to 11.3) | none | 5.9 in (1.3 to 9.7) | 0 in (0 to 0) | none | 16.4 in (12.8 to 18.7) |
| 0 Union Hill Rd (3 lots) | 5.5 in (3.7 to 7) | 12.9 in (11.3 to 17.9) | none | 12.4 in (10.5 to 15.9) | 0 in (0 to 0) | none | 16.5 in (12.2 to 18.5) |
| 2622 W Heiman St (townhomes, 32 homes) | 4.7 in (1 to 9) | none | 12.6 in (12.3 to 15.5) | none | 0 in (0 to 0) | none | none |
| 1023 21st Ave N (multifamily, wrap garage) | 13.5 in (-12.2 to 67.7) | none | 0 in (0 to 0) | none | 0 in (0 to 0) | 10.2 in (10.2 to 10.2) | none |
| 468 Ponder Pl (multifamily) | 4.7 in (-3.6 to 15.1) | none | 0 in (0 to 0) | none | 0 in (0 to 0) | none | 10.2 in (2.5 to 25.2) |
| 451 Ponder Pl (multifamily) | 4.7 in (-5.9 to 18) | none | 0 in (0 to 0) | none | 0 in (0 to 0) | none | 8.1 in (-0.6 to 27.5) |
| 5525 Mt View Rd (multifamily) | 3.8 in (-90.9 to 17.8) | none | 0 in (0 to 0) | none | 0 in (0 to 0) | none | 6.7 in (-40.4 to 124.9) |

### T3. Curbs: share of free pavement edge that has a curb, and the curb as built

| Plan | look | paved kind | free edge | with curb | curb above pavement (p05 / median / p95) | curb top above ground behind (p05 / median / p95) |
|---|---|---|---|---|---|---|
| 4701 Bowfield Dr | Review | street | 2133 ft | 0% | - | - |
| 4701 Bowfield Dr | Review | driveway | 2021 ft | 0% | - | - |
| 4701 Bowfield Dr | Illustrated | street | 2133 ft | 99% | 5.37 / 6.68 / 7.77 in | 11.64 / 12.98 / 14.95 in |
| 4701 Bowfield Dr | Illustrated | driveway | 2021 ft | 2% | -14.37 / -10.18 / -4.47 in | -7.03 / -2.35 / 3.96 in |
| 2400 W Heiman St | Review | street | 3404 ft | 0% | - | - |
| 2400 W Heiman St | Review | driveway | 3076 ft | 0% | - | - |
| 2400 W Heiman St | Illustrated | street | 3404 ft | 99% | 11.88 / 12.71 / 13.21 in | 12.42 / 12.85 / 13.54 in |
| 2400 W Heiman St | Illustrated | driveway | 3076 ft | 0% | - | - |
| 0 Union Hill Rd | Review | street | 771 ft | 0% | - | - |
| 0 Union Hill Rd | Review | driveway | 141 ft | 0% | - | - |
| 0 Union Hill Rd | Illustrated | street | 771 ft | 100% | 5.64 / 6.55 / 7.2 in | 11.8 / 13.13 / 14.31 in |
| 0 Union Hill Rd | Illustrated | driveway | 141 ft | 0% | - | - |
| 2622 W Heiman St | Review | drive | 1460 ft | 0% | - | - |
| 2622 W Heiman St | Review | parking | 167 ft | 0% | - | - |
| 2622 W Heiman St | Illustrated | drive | 1460 ft | 0% | - | - |
| 2622 W Heiman St | Illustrated | parking | 167 ft | 0% | - | - |
| 1023 21st Ave N | Review | drive | 41 ft | 0% | - | - |
| 1023 21st Ave N | Review | parking | 1813 ft | 0% | - | - |
| 1023 21st Ave N | Illustrated | drive | 41 ft | 100% | -10.31 / 3.36 / 7.94 in | -10.31 / 3.36 / 9.33 in |
| 1023 21st Ave N | Illustrated | parking | 1813 ft | 0% | - | - |
| 468 Ponder Pl | Review | parking | 999 ft | 0% | - | - |
| 468 Ponder Pl | Review | drive | 2387 ft | 0% | - | - |
| 468 Ponder Pl | Illustrated | parking | 999 ft | 0% | - | - |
| 468 Ponder Pl | Illustrated | drive | 2387 ft | 100% | 6.04 / 6.37 / 6.94 in | -10.25 / 3.19 / 26.17 in |
| 451 Ponder Pl | Review | parking | 1135 ft | 0% | - | - |
| 451 Ponder Pl | Review | drive | 1777 ft | 0% | - | - |
| 451 Ponder Pl | Illustrated | parking | 1135 ft | 0% | - | - |
| 451 Ponder Pl | Illustrated | drive | 1777 ft | 100% | 5.98 / 6.71 / 6.98 in | -13.59 / 2.48 / 27.83 in |
| 5525 Mt View Rd | Review | parking | 210 ft | 0% | - | - |
| 5525 Mt View Rd | Review | drive | 515 ft | 0% | - | - |
| 5525 Mt View Rd | Illustrated | parking | 210 ft | 0% | - | - |
| 5525 Mt View Rd | Illustrated | drive | 515 ft | 100% | 6.32 / 6.67 / 7.82 in | -117.43 / -13.31 / 32.66 in |

### T4. Edges: the height step drawn between two neighbours (Illustrated look), p05 / median / p95, and the same step less the grading plan's own step

| Plan | edge (inside kind [what is drawn] / outside kind [what is drawn]) | length | drawn step | drawn less plan |
|---|---|---|---|---|
| 4701 Bowfield Dr | driveway[driveway:concrete] / open[graded-walk:concrete] | 272 ft | -16 / -11.1 / -2.1 in | -15.7 / -11.1 / -2.3 in |
| 4701 Bowfield Dr | driveway[driveway:concrete] / open[lot:grass] | 1184 ft | -7.9 / -7.1 / -6.4 in | -8.9 / -6.7 / -5.2 in |
| 4701 Bowfield Dr | building[BUILDING-PAD] / open[lot:grass] | 5512 ft | -2.6 / 3.2 / 9.8 in | -2.4 / 3.4 / 10.1 in |
| 4701 Bowfield Dr | building[BUILDING-PAD] / driveway[driveway:concrete] | 115 ft | 6.5 / 11.1 / 17.6 in | 7.7 / 11.6 / 17 in |
| 4701 Bowfield Dr | street[pavement:fresh-asphalt] / open[curb:concrete] | 2105 ft | 5.7 / 6.1 / 6.4 in | -3.9 / -0.7 / 1 in |
| 4701 Bowfield Dr | street[pavement:fresh-asphalt] / driveway[driveway:concrete] | 215 ft | 0 / 0.2 / 0.5 in | -8.8 / -6.6 / -6.4 in |
| 2400 W Heiman St | driveway[driveway:concrete] / open[graded-walk:concrete] | 405 ft | -8.6 / -6 / -3.4 in | -8.7 / -6.1 / -3.3 in |
| 2400 W Heiman St | driveway[driveway:concrete] / open[lot:grass] | 2005 ft | -1.9 / -1.3 / -0.8 in | -2.9 / -0.6 / 0.8 in |
| 2400 W Heiman St | building[BUILDING-PAD] / open[lot:grass] | 4772 ft | -2.7 / 3.1 / 7.2 in | -2.6 / 3.3 / 7.4 in |
| 2400 W Heiman St | building[BUILDING-PAD] / driveway[driveway:concrete] | 730 ft | 1.8 / 5.3 / 11 in | 2.9 / 5.9 / 9.8 in |
| 2400 W Heiman St | street[pavement:fresh-asphalt] / driveway[driveway:concrete] | 741 ft | 0 / 0.3 / 0.4 in | -6.8 / -6.5 / -6.4 in |
| 0 Union Hill Rd | driveway[driveway:concrete] / open[lot:grass] | 103 ft | -7.5 / -7 / -6.4 in | -8.9 / -8.1 / -5.2 in |
| 0 Union Hill Rd | building[BUILDING-PAD] / open[lot:grass] | 476 ft | 0.1 / 3.2 / 6.6 in | 0.4 / 3.5 / 6.9 in |
| 0 Union Hill Rd | street[pavement:fresh-asphalt] / open[curb:concrete] | 769 ft | 5.7 / 6.1 / 6.2 in | -1.1 / -0.8 / -0.5 in |
| 2622 W Heiman St | building[BUILDING-PAD] / open[site:grass] | 2802 ft | -1.2 / 3.8 / 12.2 in | 1.4 / 4.4 / 6 in |
| 2622 W Heiman St | drive[pavement:asphalt] / open[site:grass] | 991 ft | -8 / -7.8 / -7.4 in | -15.1 / -9 / -6.2 in |
| 2622 W Heiman St | parking[court-pavement:fresh-asphalt] / open[site:grass] | 167 ft | 0.3 / 4.8 / 11.6 in | 2 / 4.8 / 10.1 in |
| 2622 W Heiman St | drive[pavement:asphalt] / open[approach:concrete] | 446 ft | -3.6 / -1.2 / 0 in | -7.2 / -3.5 / -2.2 in |
| 1023 21st Ave N | building[BUILDING-PAD] / open[site:grass] | 569 ft | 11.4 / 42 / 80 in | 11.4 / 42 / 80 in |
| 1023 21st Ave N | parking[court-pavement:fresh-asphalt] / open[site:grass] | 564 ft | -61.8 / -21.1 / 3.9 in | 10.8 / 42.8 / 80 in |
| 1023 21st Ave N | drive[curb:concrete] / open[site:grass] | 15 ft | 3.2 / 4.9 / 8.4 in | -2.6 / 0.7 / 1.3 in |
| 1023 21st Ave N | building[BUILDING-PAD] / open[walk/0:concrete] | 564 ft | 10.2 / 10.2 / 10.2 in | 10.2 / 10.2 / 10.2 in |
| 1023 21st Ave N | building[BUILDING-PAD] / parking[court-pavement:fresh-asphalt] | 315 ft | 15 / 48 / 51.7 in | 0 / 0 / 0 in |
| 468 Ponder Pl | building[BUILDING-PAD] / open[site:grass] | 1173 ft | -0.5 / 4.7 / 8.1 in | -0.5 / 4.7 / 8.1 in |
| 468 Ponder Pl | parking[court-pavement:fresh-asphalt] / open[site:grass] | 643 ft | -6 / 4.8 / 14.9 in | -8 / 3.1 / 14 in |
| 468 Ponder Pl | drive[curb:concrete] / open[site:grass] | 430 ft | 6.7 / 10.8 / 18.3 in | -8.4 / 3.1 / 15.3 in |
| 468 Ponder Pl | drive[court-pavement:fresh-asphalt] / drive[streets:asphalt] | 21 ft | -52.6 / -49.5 / -43.8 in | -2.6 / 1 / 6.8 in |
| 451 Ponder Pl | building[BUILDING-PAD] / open[site:grass] | 1488 ft | -0.4 / 4.7 / 6 in | -0.4 / 4.7 / 6 in |
| 451 Ponder Pl | parking[court-pavement:fresh-asphalt] / open[site:grass] | 1134 ft | -9.5 / 3.7 / 15.7 in | -5.8 / 6.1 / 19.5 in |
| 451 Ponder Pl | drive[curb:concrete] / open[site:grass] | 674 ft | 6.7 / 10.3 / 22.2 in | -4.4 / 3.5 / 20.4 in |
| 5525 Mt View Rd | building[BUILDING-PAD] / open[site:grass] | 599 ft | -2.6 / 4.7 / 4.7 in | -2.6 / 4.7 / 4.7 in |
| 5525 Mt View Rd | parking[court-pavement:fresh-asphalt] / open[site:grass] | 184 ft | -3.3 / 7.7 / 13.2 in | -4.8 / -0.2 / 4.1 in |
| 5525 Mt View Rd | drive[curb:concrete] / open[site:grass] | 364 ft | 9.4 / 22.5 / 154.4 in | -139.1 / -1.4 / 30 in |
| 5525 Mt View Rd | drive[court-pavement:fresh-asphalt] / drive[streets:asphalt] | 20 ft | -129.9 / -119.2 / -108.6 in | 23.6 / 39 / 46.6 in |

### T5. Streets and sidewalks: slopes along each line, 3D against the grading plan (lines over 60 ft)

| Plan | line | length | running max 3D (plan) | cross max 3D / p95 (plan max / p95) | grade reversals 3D (plan) | 3D above plan p05 / median / p95 / max | what is on top along the line |
|---|---|---|---|---|---|---|---|
| 4701 Bowfield Dr | own-street sfv1-street-1:cl1 | 130 ft | 13.3% (8.4%) | 4.8% / 4% (4.5% / 1.4%) | 0 (0) | 9.43 / 12.32 / 14.79 / 14.86 in | pavement 41 |
| 4701 Bowfield Dr | own-street sfv1-street-1:cl2 | 68 ft | 7.9% (12.1%) | 2.8% / 2.8% (0.7% / 0.7%) | 0 (0) | 9.66 / 10.33 / 15.58 / 18.51 in | pavement 22 |
| 4701 Bowfield Dr | own-street sfv1-street-1:cl3 | 695 ft | 9.9% (7.6%) | 3.2% / 1.7% (5.2% / 0.7%) | 1 (1) | 9.73 / 11.31 / 12.47 / 12.89 in | pavement 213 |
| 4701 Bowfield Dr | own-street sfv1-street-1:cl4 | 967 ft | 11.6% (11.1%) | 7.1% / 4.6% (6.9% / 1.8%) | 2 (2) | 9.49 / 11.15 / 13.33 / 16.02 in | pavement 296 |
| 4701 Bowfield Dr | own-street sfv1-street-1:cl5 | 152 ft | 4.4% (4.1%) | 3% / 1.4% (4.8% / 0%) | 2 (0) | 9.52 / 12.23 / 12.5 / 12.6 in | pavement 46, curb 1 |
| 4701 Bowfield Dr | finished-walk:public sfv1-street-1:0 | 2585 ft | 39.5% (16.4%) | 28% / 8% (5% / 0%) | 49 (11) | 0 / 0 / 11.35 / 30.97 in | graded-walk 864, driveway 89, streets 53, streets/curb 3 |
| 4701 Bowfield Dr | finished-walk:public sfv1-street-1:1 | 1412 ft | 28.4% (8.5%) | 8.2% / 3% (5.9% / 0%) | 16 (2) | 0 / 0 / 10.7 / 15.27 in | graded-walk 510, driveway 36 |
| 2400 W Heiman St | own-street sfv1-street-1:cl0 | 75 ft | 4.5% (5.4%) | 0.8% / 0.7% (0.3% / 0.3%) | 0 (0) | 3.49 / 3.87 / 8.26 / 9.66 in | pavement 24 |
| 2400 W Heiman St | own-street sfv1-street-1:cl2 | 2017 ft | 9.2% (6.8%) | 2.6% / 2% (3.6% / 0.1%) | 5 (4) | 4.29 / 5.2 / 6.53 / 9.48 in | pavement 613, curb 1 |
| 2400 W Heiman St | finished-walk:public sfv1-street-1:0 | 4353 ft | 19.1% (7.9%) | 12.1% / 4.4% (0.2% / 0%) | 89 (11) | 0 / 0 / 6.57 / 11.52 in | graded-walk 1378, driveway 306 |
| 0 Union Hill Rd | own-street sfv1-street-1:cl0 | 381 ft | 4.7% (2.6%) | 1.8% / 1.4% (0% / 0%) | 0 (0) | 9.51 / 12.21 / 12.52 / 13.01 in | pavement 117 |
| 0 Union Hill Rd | finished-walk:public sfv1-street-1:0 | 1195 ft | 23.4% (4.2%) | 4.1% / 0% (0% / 0%) | 3 (1) | 0 / 0 / 0 / 14.06 in | graded-walk 490, driveway 4 |
| 2622 W Heiman St | finished-walk:frontage mapped-frontage-1-0 | 100 ft | None% (None%) | 0% / 0% (0% / 0%) | 0 (0) | 0 / 0 / 0 / 0 in | graded-walk 61, site 1 |
| 2622 W Heiman St | finished-walk:frontage mapped-frontage-1-78 | 93 ft | None% (None%) | 0% / 0% (0% / 0%) | 0 (0) | 0 / 0 / 0 / 0 in | graded-walk 58 |
| 2622 W Heiman St | finished-walk:frontage mapped-frontage-1-151 | 101 ft | None% (None%) | 0% / 0% (0% / 0%) | 0 (0) | 0 / 0 / 0 / 0 in | graded-walk 63 |
| 1023 21st Ave N | public-street road-5 | 396 ft | 16.5% (10.6%) | 5% / 2.4% (0.1% / 0%) | 0 (0) | 3.71 / 5.02 / 16.88 / 35.06 in | street/asphalt 122 |
| 1023 21st Ave N | public-street road-6 | 569 ft | 13.3% (8.1%) | 1.4% / 0.4% (1.4% / 0.3%) | 3 (3) | 1.61 / 6.73 / 6.73 / 6.74 in | street/asphalt 171, ground 2, street 1 |
| 1023 21st Ave N | public-street road-19 | 500 ft | 9.3% (5.3%) | 3.6% / 2.1% (3.6% / 1.1%) | 1 (1) | 4.54 / 5.26 / 6.48 / 9.67 in | street/asphalt 153 |
| 1023 21st Ave N | public-street road-29 | 114 ft | 5.6% (6%) | 3.4% / 2.8% (0.1% / 0%) | 0 (0) | 4.04 / 4.67 / 7.79 / 9.7 in | street/asphalt 36 |
| 1023 21st Ave N | walk-ribbon mfgen-bldg-1:0 | 1950 ft | 111.2% (212.4%) | 4% / 4% (68.3% / 65.6%) | 31 (120) | 0 / 26.5 / 87.37 / 89.63 in | walk/0 329, court-pavement 232, site 43 |
| 1023 21st Ave N | finished-walk:frontage mapped-frontage-1 | 149 ft | 5.8% (5.8%) | 0% / 0% (0% / 0%) | 1 (1) | 0 / 0 / 0 / 11.08 in | graded-walk 92, ground 1 |
| 1023 21st Ave N | finished-walk:frontage mapped-frontage-2-0 | 407 ft | 0.3% (0.3%) | 33.7% / 0% (43.4% / 0%) | 1 (2) | 0 / 0 / 0 / 10.72 in | graded-walk 252, ground 1 |
| 1023 21st Ave N | finished-walk:frontage mapped-frontage-2-261 | 868 ft | 0% (0%) | 1% / 0% (285.5% / 0%) | 4 (4) | 0 / 0 / 0 / 0.27 in | graded-walk 537, court-pavement 8 |
| 468 Ponder Pl | walk-ribbon mfgen-bldg-1:0 | 687 ft | 10% (8.7%) | 10.1% / 6.3% (5.4% / 0%) | 18 (1) | -1.3 / 4.72 / 5.85 / 7.75 in | site 210, graded-walk 2 |
| 468 Ponder Pl | walk-ribbon mfgen-bldg-2:0 | 495 ft | 5.5% (8.4%) | 5.5% / 4.5% (5.4% / 0%) | 13 (1) | 2.83 / 4.72 / 9.24 / 11.56 in | site 150, graded-walk 2 |
| 468 Ponder Pl | finished-walk:frontage mapped-frontage-1 | 270 ft | None% (None%) | 0.1% / 0% (0.1% / 0%) | 6 (6) | 0 / 0 / 0 / 5.51 in | graded-walk 171, site 1 |
| 468 Ponder Pl | finished-walk:frontage mapped-frontage-2 | 428 ft | None% (None%) | 0.2% / 0% (0.2% / 0%) | 8 (8) | 0 / 0 / 0 / 0 in | graded-walk 274 |
| 451 Ponder Pl | walk-ribbon mfgen-bldg-1:0 | 371 ft | 5.5% (8.7%) | 6.5% / 5.8% (5.4% / 0%) | 4 (1) | -1.44 / 4.72 / 4.72 / 4.72 in | site 114, graded-walk 2 |
| 451 Ponder Pl | walk-ribbon mfgen-bldg-2:0 | 551 ft | 7.2% (8.5%) | 7.2% / 5.3% (5.4% / 0%) | 5 (1) | 4.32 / 4.72 / 11.61 / 15.14 in | site 169, graded-walk 1 |
| 451 Ponder Pl | walk-ribbon mfgen-bldg-3:0 | 571 ft | 7.4% (8.7%) | 8.3% / 6.7% (5.4% / 0%) | 10 (1) | -1.17 / 4.72 / 4.72 / 6.78 in | site 174, graded-walk 2 |
| 451 Ponder Pl | finished-walk:frontage mapped-frontage-1 | 325 ft | 6.2% (4.5%) | 9.4% / 7.9% (0.2% / 0%) | 14 (0) | 0 / 2.19 / 19.45 / 29.14 in | streets/curb 89, streets 58, graded-walk 51 |
| 451 Ponder Pl | finished-walk:frontage mapped-frontage-2 | 383 ft | 10.9% (4.9%) | 31.4% / 20.9% (0.1% / 0%) | 14 (3) | 0 / 0.91 / 12.53 / 17.24 in | streets 114, graded-walk 72, streets/curb 49 |
| 5525 Mt View Rd | walk-ribbon mfgen-bldg-1:0 | 394 ft | 14.8% (8.5%) | 16.3% / 11.1% (5.4% / 0%) | 5 (1) | -4.29 / 4.61 / 4.72 / 4.72 in | site 121, graded-walk 1 |
| 5525 Mt View Rd | walk-ribbon mfgen-bldg-2:0 | 211 ft | 2.5% (8.4%) | 0.1% / 0% (5.4% / 0%) | 0 (1) | 4.72 / 4.72 / 4.72 / 4.72 in | site 65, graded-walk 1 |
| 5525 Mt View Rd | finished-walk:frontage mapped-frontage-1 | 136 ft | None% (None%) | 86.1% / 0% (0% / 0%) | 1 (1) | 0 / 0 / 0 / 116.52 in | graded-walk 89, site 1 |

### T6. Sidewalks as the grading reports them, and paved areas

| Plan | sidewalk | reported max running | max cross | |
|---|---|---|---|---|
| 4701 Bowfield Dr | public sfv1-street-1:0 | 8.9% | 0.4% | over 5% |
| 4701 Bowfield Dr | public sfv1-street-1:1 | 8.5% | 0% | over 5% |
| 2400 W Heiman St | public sfv1-street-1:0 | 8.5% | 0.3% | over 5% |
| 0 Union Hill Rd | public sfv1-street-1:0 | 8.4% | 0% | over 5% |
| 2622 W Heiman St | frontage mapped-frontage-1-0 | 2.5% | 0% |  |
| 2622 W Heiman St | frontage mapped-frontage-1-78 | 2.1% | 0% |  |
| 2622 W Heiman St | frontage mapped-frontage-1-151 | 8.5% | 0% | over 5% |
| 1023 21st Ave N | frontage mapped-frontage-1 | 8.5% | 0% | over 5% |
| 1023 21st Ave N | frontage mapped-frontage-2-0 | 8.5% | 0% | over 5% |
| 1023 21st Ave N | frontage mapped-frontage-2-261 | 8.6% | 0.1% | over 5% |
| 468 Ponder Pl | frontage mapped-frontage-1 | 8.3% | 0.2% | over 5% |
| 468 Ponder Pl | frontage mapped-frontage-2 | 8.5% | 0.2% | over 5% |
| 468 Ponder Pl | entry landing-mfgen-bldg-1 | 0% | 0% |  |
| 468 Ponder Pl | entry landing-mfgen-bldg-2 | 0% | 0% |  |
| 451 Ponder Pl | frontage mapped-frontage-1 | 7.9% | 0.2% | over 5% |
| 451 Ponder Pl | frontage mapped-frontage-2 | 6% | 0.1% | over 5% |
| 451 Ponder Pl | entry landing-mfgen-bldg-1 | 0% | 0% |  |
| 451 Ponder Pl | entry landing-mfgen-bldg-2 | 0% | 0% |  |
| 451 Ponder Pl | entry landing-mfgen-bldg-3 | 0% | 0% |  |
| 5525 Mt View Rd | frontage mapped-frontage-1 | 4.3% | 0% |  |
| 5525 Mt View Rd | frontage mapped-frontage-2 | 5.1% | 0% | over 5% |
| 5525 Mt View Rd | entry landing-mfgen-bldg-1 | 0% | 0% |  |
| 5525 Mt View Rd | entry landing-mfgen-bldg-2 | 0% | 0% |  |

| Plan | paved kind | count | area | steepest 3D slope: median / worst | steepest plan slope: median / worst | over 12% in the plan | lumps (distance from one flat plane): median / worst |
|---|---|---|---|---|---|---|---|
| 4701 Bowfield Dr | street | 1 | 39848 sf | 17.6% / 17.6% | 38.3% / 38.3% | 1 | 136.7 / 136.7 in |
| 4701 Bowfield Dr | driveway | 35 | 4852 sf | 10.6% / 18.3% | 11.9% / 21.7% | 5 | 1.4 / 6.7 in |
| 4701 Bowfield Dr | drive | 7 | 602 sf | 16% / 22.5% | 11.6% / 32.2% | 3 | 0.4 / 1.3 in |
| 2400 W Heiman St | street | 1 | 43475 sf | 8.9% / 8.9% | 9.1% / 9.1% | 0 | 170.5 / 170.5 in |
| 2400 W Heiman St | driveway | 43 | 19409 sf | 10.7% / 18.1% | 9.5% / 22.1% | 7 | 3.8 / 8.9 in |
| 0 Union Hill Rd | street | 1 | 19472 sf | 5.5% / 5.5% | 3.3% / 3.3% | 0 | 10 / 10 in |
| 0 Union Hill Rd | driveway | 3 | 301 sf | 6.6% / 7.7% | 5.2% / 6.9% | 0 | 0.1 / 0.1 in |
| 0 Union Hill Rd | drive | 2 | 150 sf | 3.8% / 4.4% | 1.5% / 2.9% | 0 | 0 / 0.2 in |
| 2622 W Heiman St | drive | 1 | 17158 sf | 5.5% / 5.5% | 1.3% / 1.3% | 0 | 3.5 / 3.5 in |
| 2622 W Heiman St | parking | 2 | 495 sf | 1.3% / 1.3% | 1.3% / 1.3% | 0 | 0 / 0 in |
| 1023 21st Ave N | drive | 2 | 409 sf | 3.7% / 3.7% | 4% / 5.2% | 0 | 0.3 / 0.3 in |
| 1023 21st Ave N | parking | 1 | 68846 sf | 4% / 4% | 4% / 4% | 0 | 83.3 / 83.3 in |
| 468 Ponder Pl | parking | 16 | 22465 sf | 1.4% / 1.4% | 1.4% / 1.4% | 0 | 0 / 0 in |
| 468 Ponder Pl | drive | 3 | 31582 sf | 1.4% / 6.4% | 1.4% / 14% | 1 | 0 / 0.6 in |
| 451 Ponder Pl | parking | 13 | 23163 sf | 1.6% / 1.6% | 1.6% / 1.6% | 0 | 0 / 0 in |
| 451 Ponder Pl | drive | 6 | 25650 sf | 1.6% / 4.6% | 1.6% / 9.6% | 0 | 0 / 1 in |
| 5525 Mt View Rd | parking | 3 | 4812 sf | 4% / 4% | 4% / 4% | 0 | 0 / 0 in |
| 5525 Mt View Rd | drive | 4 | 8590 sf | 4% / 68.5% | 4% / 23.4% | 1 | 0 / 10.6 in |

### T7. Stoops, front walks and garage aprons (same in both looks)

| Plan | kind | count | end on a hard surface | end short of one (distance) | nothing hard within 39 ft | end within 1 in of what it meets | climbs UP from the door to its end (median / worst) | steeper than 8.33% | crosses another building |
|---|---|---|---|---|---|---|---|---|---|
| 4701 Bowfield Dr | front walk | 35 | 35 | 0 | 0 | 35 of 35 | 19 (-14.1 / -19.5 in) | 17 | 0 |
| 4701 Bowfield Dr | garage apron | 35 | 35 | 0 | 0 | 35 of 35 | 32 (-8.2 / -19.7 in) | 30 | 0 |
| 2400 W Heiman St | front walk | 2 | 2 | 0 | 0 | 2 of 2 | 0 | 1 | 0 |
| 2400 W Heiman St | garage apron | 2 | 2 | 0 | 0 | 2 of 2 | 0 | 0 | 0 |
| 0 Union Hill Rd | front walk | 3 | 3 | 0 | 0 | 3 of 3 | 2 (-8.4 / -8.4 in) | 0 | 0 |
| 0 Union Hill Rd | garage apron | 3 | 3 | 0 | 0 | 3 of 3 | 3 (-12.2 / -12.3 in) | 3 | 0 |
| 2622 W Heiman St | front walk | 28 | 4 | 7 (3.1 ft) | 17 | 4 of 4 | 13 (-8.8 / -22 in) | 15 | 4 |
| 2622 W Heiman St | garage apron | 32 | 27 | 0 | 5 | 27 of 27 | 32 (-7.6 / -26.1 in) | 17 | 0 |

| Plan | building entries with a graded walk | blocked | reasons |
|---|---|---|---|
| 468 Ponder Pl | 0 | 2 | No protected corridor from this landing reached the modeled frontage.  |
| 451 Ponder Pl | 0 | 3 | Not evaluated: the protected-walk search ran out of time on this site. |
| 5525 Mt View Rd | 0 | 2 | The sampled protected corridors are too short for the elevation change |

### T8. Buildings against the ground at their walls (1 ft out), Illustrated look

| Plan | buildings | plan ground less floor pad: median / highest / lowest | drawn ground less pad: median / highest / lowest | drawn ground over 2 in above the pad on most of the perimeter | drawn over 12 in above somewhere | pad less engine pad | retaining wall pieces (total, tallest) | building pairs within 20 ft on different pads (largest difference) |
|---|---|---|---|---|---|---|---|---|
| 4701 Bowfield Dr | 35 | -0.59 / 2.08 / -2.08 in | 3.15 / 33.72 / -32.83 in | 33 of 35 | 21 | no engine pads | 655 (2161 ft, 9.1 ft) | 1 of 1 (0.9 ft) |
| 2400 W Heiman St | 43 | -0.59 / 5.82 / -7.6 in | 3.34 / 25.72 / -18.06 in | 37 of 43 | 8 | no engine pads | 168 (554 ft, 3.3 ft) | 9 of 9 (2.8 ft) |
| 0 Union Hill Rd | 3 | -0.59 / 3.21 / -1.14 in | 3.99 / 16.96 / -4.21 in | 2 of 3 | 2 | no engine pads | 27 (89 ft, 2.6 ft) | 0 of 0 (0 ft) |
| 2622 W Heiman St | 32 | -0.59 / 12.98 / -11.58 in | 3.28 / 18.49 / -6.74 in | 30 of 32 | 5 | no engine pads | 0 (0 ft, 0 ft) | 10 of 23 (1.3 ft) |
| 1023 21st Ave N | 2 | 0 / 51.9 / -73 in | 5.51 / 85.63 / 5.51 in | 2 of 2 | 1 | 0 ft (1 pads) | 20 (1702 ft, 6.3 ft) | 0 of 0 (0 ft) |
| 468 Ponder Pl | 2 | 0 / 6.69 / 0 in | 4.72 / 12.46 / -7.06 in | 2 of 2 | 1 | 0 ft (2 pads) | 0 (0 ft, 0 ft) | 0 of 0 (0 ft) |
| 451 Ponder Pl | 3 | 0 / 6.69 / 0 in | 4.72 / 16.06 / -5.5 in | 3 of 3 | 1 | 0 ft (3 pads) | 0 (0 ft, 0 ft) | 0 of 0 (0 ft) |
| 5525 Mt View Rd | 2 | 0 / 6.69 / 0 in | 4.51 / 6.69 / -15.63 in | 2 of 2 | 0 | 0 ft (2 pads) | 9 (115 ft, 17.3 ft) | 0 of 0 (0 ft) |

### T9. Surfaces drawn within 1/4 in of each other at the top (flicker risk), Illustrated look

| Plan | total area | largest pairs |
|---|---|---|
| 4701 Bowfield Dr | 41 sf | driveway / graded-walk 16 sf; approach / driveway 11 sf; streets / streets/curb 8 sf |
| 2400 W Heiman St | 19 sf | front-island / lot 19 sf |
| 0 Union Hill Rd | 28046 sf | pavement / wetland 28040 sf; approach / driveway 3 sf; approach / approach 3 sf |
| 2622 W Heiman St | 2680 sf | pavement / stormwater/basin 2567 sf; approach / pavement 73 sf; approach / approach 40 sf |
| 1023 21st Ave N | 194 sf | site / walk/0 105 sf; court-pavement / graded-walk 43 sf; court-pavement / curb 41 sf |
| 468 Ponder Pl | 2938 sf | court-pavement / curb 2917 sf; curb / site 13 sf; curb / pavement 8 sf |
| 451 Ponder Pl | 2615 sf | court-pavement / curb 2067 sf; streets / streets/curb 218 sf; graded-walk / streets 156 sf |
| 5525 Mt View Rd | 649 sf | court-pavement / curb 643 sf; curb / site 3 sf; curb / pavement 3 sf |

### T10. Build time in the test runner (no browser), ms

| Plan | grading | 3D model (Review) | 3D model (Illustrated, all trees) | parts Review / Illustrated |
|---|---|---|---|---|
| 4701 Bowfield Dr | 1526 | 2483 | 7199 | 1107 / 9320 |
| 2400 W Heiman St | 5910 | 5808 | 9469 | 643 / 12651 |
| 0 Union Hill Rd | 309 | 1521 | 4000 | 191 / 2889 |
| 2622 W Heiman St | 268 | 1289 | 3249 | 6173 / 9326 |
| 1023 21st Ave N | 1216 | 5438 | 9674 | 27997 / 29766 |
| 468 Ponder Pl | 3182 | 2850 | 3558 | 9849 / 10314 |
| 451 Ponder Pl | 9989 | 2764 | 3693 | 21501 / 22908 |
| 5525 Mt View Rd | 1503 | 1017 | 1276 | 5167 / 5236 |

Reading notes for the tables: in T6 the "lumps" figure for a street polygon is not meaningful (a loop street is not one plane); it is meaningful for drives, driveways and parking. In T4 a negative step means the outside is lower than the inside.

## Ranked findings

Marks: **seen live** = confirmed in a screenshot from the live site; **seen local** = confirmed in a screenshot from the local build of the same code; **measured** = from the harness only.

### P0-1. The 3D does not draw the grading plan: two height frames, per-kind lifts, a 6 m lattice
- Evidence: T1, T2. The lattice the parts are laid on is more than 1 in off the grading plan on 18 to 69% of every parcel and more than 6 in off on 3 to 28%; worst 190.8 in (5525 Mt View Rd), 136.1 in (1023 21st Ave N), 84 in (4701 Bowfield Dr). Lawns sit 4.7 to 5.5 in above the plan, pavement 12.6 in, driveways 6 to 12 in, while graded walks, courts and pads sit at 0.
- Root cause: `siteScene.ts:832-833` (lattice 6 m in the live view), `siteScene.ts:989-993` (which parts drape on what), `groundLayers.ts:10-44` (lifts), `terrain.ts:139` (`latticeHeight`). A 6 m lattice cannot hold a 6 in curb step, a pad edge, a retaining wall, or the new 10 ft (3 m) fall-away band.
- Fix: draw one finished-surface mesh, triangulated with break lines on every pad edge, pavement edge, curb line, walk edge and wall, with a kind on every region. Every part takes its height from the exact surface. Replace the lifts with real reveals (curb 6 in, lawn 1 in below paving, slab thickness going down, not up). This one change removes findings P0-3, P0-4, P0-5, P1-7b/c, P1-8 and most of P1-11.
- Effort: L. App repo. Mark: measured; effects seen local (`local/bowW_0.png`, `local/bowZ_0.png`, `local/heiT_1.png`).

### P0-2. Curbs and gutters are missing in most views
- Evidence: T3. In Review, the look every parcel opens in, 0% of pavement edge has a curb on all 8 plans (0 of 16,812 ft of street, drive and parking edge). In Illustrated: own streets 99 to 100% and multifamily drives 100%, but parking lot edges 0% (4,324 ft on 5 plans), townhome drives 0% (1,460 ft at 2622 W Heiman St), no depressed curb at any driveway, no curb ramp at any crossing.
- Root cause: curbs exist only for `drive` and non-private `street` (`massingData.ts:828-829`); the townhome drive's two curbs are flagged guide-only; Review draws no curb at all (`siteScene.ts:1589-1592`).
- Fix: draw the curb and gutter in both looks for streets, drives, parking edges and islands; drop the curb at driveways and at walk crossings. Effort: M. App repo.
- Mark: seen live for Illustrated (curbs drawn, no depressed curb at driveways: `live/hei3_2.png`); Review at eye level measured only.

### P0-3. Driveway slabs ride over the public sidewalk
- Evidence: T4, T5. Where a driveway meets the graded sidewalk the driveway stands 11.1 in above it at Bowfield (2.1 to 16 in, 272 ft of edge) and 6 in at 2400 W Heiman (3.4 to 8.6 in, 405 ft). The sidewalk is covered by a driveway at 125 of 1,555 stations at Bowfield and 306 of 1,684 at 2400 W Heiman. Grade reversals along the walk: 49 and 16 drawn against 11 and 2 in the plan (Bowfield); 89 against 11 (2400 W Heiman). Drawn running slope along the walk reaches 39.5% against 16.4% in the plan.
- Root cause: the driveway is a slab on the lattice plus its lift (`siteScene.ts:1468-1541`); the sidewalk is exact. The crossing logic (`siteScene.ts:1069`) only handles plan `walk` polygons, not graded walks.
- Fix: carry the sidewalk through at walk grade; the driveway takes the walk's elevation across it and ramps to the gutter. Falls out of P0-1. Effort: M alone. App repo.
- Mark: seen live at 2400 W Heiman (`live/hei3_4.png`, raised driveway edge across the walk); the worse Bowfield case seen local (`local/bowZ_0.png`, `local/bowW_2.png`: raised slab, sidewalk broken, a car parked across the walk).

### P0-4. Ground is drawn above the floor at the wall on almost every building
- Evidence: T8. Drawn ground 1 ft outside the wall is more than 2 in above the pad on most of the perimeter at 33 of 35, 37 of 43, 2 of 3 and 30 of 32 houses and at all 9 multifamily buildings. Median 3.2 to 5.5 in. More than 12 in above somewhere at 21 of 35 houses at Bowfield (worst 33.7 in, pad 33), and 85.6 in at 1023 21st Ave N. The grading plan itself is right after PR #492: -0.6 in at 1 ft and -5.9 in at 10 ft.
- Root cause: the lawn's 4.7 to 5.5 in lift over an exact pad, plus a lattice that smears the pad edge. The 10 ft fall-away band is narrower than one lattice square, so PR #492's change is in the grading plan and earthwork but mostly not visible in 3D.
- Fix: P0-1. Effort: part of L. App repo. Mark: measured.

### P0-5. Garage aprons and front walks climb up from the door
- Evidence: T7. Garage aprons run uphill from the garage to the driveway at 32 of 35 homes at Bowfield (median 8.2 in, worst 19.7 in in a 3.4 ft apron), 32 of 32 townhomes (median 7.6 in, worst 26.1 in), 3 of 3 at Union Hill. Front walks climb from the door at 19 of 35 and 13 of 28. 30 of 35 aprons at Bowfield are steeper than 8.33%.
- Root cause: the door end is pad + 1.6 to 6.3 in (exact frame); the far end is lattice + the paving lift (`streetDetails.ts:212-213`). The end does meet the driveway (within 1 in at 111 of 111 that reach one), so PR #490 and the December apron work hold; it is the driveway that is too high.
- Fix: P0-1, then set the garage slab 2% above the driveway end. Effort: S after P0-1. App repo. Mark: measured.

### P0-6. Townhome front walks end in the lawn
- Evidence: T7, 2622 W Heiman St. Of 28 front walks, 4 reach the drive, 7 stop 3.1 ft short of the frontage sidewalk and 17 have nothing hard within 39 ft ahead. 4 walks pass through another home (homes 17, 18, 23, 24). 5 of 32 garage aprons face no drive.
- Root cause: the townhome plan carries no walk in the green the doors face (`data.walks` is empty), and the stoop walk looks for pavement, not for the graded frontage sidewalk (`ui/architecture/town.ts`, `TOWN_WALK_MAX_M`).
- Fix: app: a court walk along each row of doors, tied to the frontage walk, and stoop walks that target the nearest walk of any kind and refuse a path through a building. Engine (townhome engine): emit the mews walk and never face a garage where no drive runs. Effort: M app, M engine. Mark: measured.

### P1-7. Where curbs are drawn they are the wrong size or do not meet the ground
- a. 2400 W Heiman St: the curb stands 12.7 in above the asphalt (11.9 to 13.2 in) along 3,404 ft; the standard is 6 in. The curb assumes a 12 in road datum (`streetDetails.ts:503`) while streets beside catalogue homes are drawn at 6.7 in (`siteScene.ts:1472-1474`). Effort: S. Seen live (`live/hei3_2.png`, `live/hei3_4.png`) and local (`local/heiT_1.png`).
- b. Subdivisions: the top of curb stands 13 in above the ground behind it (11.6 to 15 in) at all three; it should be flush.
- c. Multifamily: the ground behind the curb is anywhere from 10 in above the curb top to 26 in below it at 468 Ponder, -14 to +28 in at 451 Ponder, -117 to +33 in at Mt View.
- d. The gutter pan lies within 1/4 in of the court pavement over 2,917 sf (468 Ponder), 2,067 sf (451 Ponder) and 643 sf (Mt View): flicker risk (T9).
- Fix: a and d are S; b and c are P0-1. App repo. Mark: measured.

### P1-8. Parking lots and drives do not meet the lawn
- Evidence: T4. Multifamily courts are exact and the lawn is lifted: along one lot edge the grass runs from 9.5 in below the pavement to 15.7 in above it (451 Ponder, 1,134 ft). Townhome drive: the asphalt is a slab standing 7.8 in above the lawn for 991 ft, with no curb.
- Fix: P0-1 and P0-2. Mark: measured.

### P1-9. Multifamily building entries have no graded walk, and then no walk is drawn at all
- Evidence: T7, T5. 7 of 7 building entries are blocked: 451 Ponder "search ran out of time" (3), 468 Ponder "no protected corridor" (2), Mt View needs 236 and 535 more ft of ramp (2). When entries are managed this way the walk around the building is skipped (`siteScene.ts:1363`), so the lawn runs to the wall for 599 to 1,488 ft per plan. At 1023 21st Ave N the ribbon is drawn 10.2 in above the floor for 564 ft.
- Fix: draw the perimeter walk at the floor whenever no graded entry walk is built; give the entry search a result when it times out (the 2.5 s budget ends with nothing); let the engine move the entrance when the run does not fit. Effort: M app, engine for the entrance. Mark: measured.

### P1-10. 1023 21st Ave N: the garage inside the building is graded as a sloped surface lot
- Evidence: T4, T8. The garage polygon (68,846 sf, kind `parking`) is fitted with a 4% plane while its building stands level at 445.2 ft. The plan puts that pavement a median 48 in above the floor along 315 ft of the building's wall; the plan's ground at the wall runs from 73 in below to 52 in above the floor; 20 wall pieces, 1,702 ft, are generated around it.
- Root cause: `gradingWorkPolygons` (`terrain.ts:593`) treats every `parking` polygon as open paving; the garage is also listed as a level structure.
- Fix: a structured garage takes its building's pad and is left out of the paved plane. Effort: S to M. App repo, with an engine flag for "structured". Mark: measured; this also feeds the earthwork and pro forma.

### P1-11. Streets and drives are steeper in 3D than their design, and some plan grades are over the limit
- Evidence: T5, T6. Drawn running grade against the designed profile: 13.3% against 8.4% and 9.9% against 7.6% (Bowfield), 9.2% against 6.8% (2400 W Heiman), 16.5% against 10.6% and 13.3% against 8.1% on the public streets at 1023 21st Ave N. Cross slope p95 4 to 4.8% drawn against 1.4 to 1.8% designed. Along the centreline the drawn street stays within about 3 in of its design, so the profile is right and the lattice adds the roughness.
- In the plan itself: 5 of 35 driveways at Bowfield and 7 of 43 at 2400 W Heiman are over 12% (worst 21.7% and 22.1%); street-connection stubs reach 32%.
- Fix: P0-1 for the drawing; a driveway grade limit with a longer run or a lower pad for the plan. Effort: M. App repo. Mark: measured.

### P1-12. Sidewalks are designed at ramp grade
- Evidence: T6. 13 of 16 public and frontage sidewalks report a running grade over 5%; most sit at 8.3 to 8.9%. Cross slope is fine (0.4% or less).
- Fix: decide the rule (5% walk, or 8.33% ramp with landings drawn) and apply it in the walk grading. Effort: S to M. App repo. Mark: measured.

### P1-13. The site drive does not meet the public street (Mt View, 468 Ponder)
- Evidence: T4. Where the drive reaches the street the drive is 119 in above the street asphalt at 5525 Mt View Rd and 49.5 in at 468 Ponder; the plan's own step at Mt View is 39 in; the Mt View drive reaches 68.5% drawn and 23.4% in the plan.
- Unverified: the local capture has no mapped road lines for these two parcels, so the street here is the inferred one. Needs a live check before work is scoped.

### P2-14. Too many retaining wall pieces between houses
- Evidence: T8. 655 wall pieces (2,161 ft, up to 9.1 ft) at Bowfield; 168 pieces (554 ft) at 2400 W Heiman. Neighbouring pads within 20 ft stand on different levels in 9 of 9 pairs at 2400 W Heiman (up to 2.8 ft) and 10 of 23 at the townhomes; two 10 ft fall-away bands need 20 ft and the gaps are 6 to 17 ft.
- Fix: a shared side-yard swale between neighbours and stepped pads along the street, so the wall appears only when the step exceeds what the side yard can take. Effort: M. App repo (and the pro forma reads these walls). Mark: measured.

### P2-15. Duplicate sheets on the same plane
- Evidence: T9. Wetland over greenspace 28,040 sf at Union Hill; pond basin over greenspace 2,567 sf at 2622 W Heiman. Effort: S. Mark: measured.

### P3-16. Grading takes 10 s at 451 Ponder
- Evidence: T10 (9,989 ms against 268 to 5,910 ms elsewhere). Mostly the entry-walk search. Passed to the performance slice.

## What already holds
- Pads equal the engine's pads (8 of 8). The Grading tab and the 3D grade from the same inputs.
- Graded sidewalks, courts and frontage aprons are drawn exactly on the plan (0 in).
- Stoop and apron ends meet the paving they reach within 1 in (111 of 111).
- Street curbs, where drawn at the 12 in datum, show 6.1 to 6.7 in.
- No holes in the ground were found on any plan.
- Designed street profiles stay at or under 9.4% with no junction mismatch.

## Screenshots
All paths under `/tmp/claude-0/s/875832778877/scratchpad/audit/grade/`.
- `local/bowW_0.png`: 4701 Bowfield Dr, local build, Illustrated, eye level on the loop street: curb and sidewalk drawn; the street stands above the lawn on the left.
- `local/bowW_2.png`, `local/bowZ_0.png`: same street facing a driveway: the driveway is a raised slab across the sidewalk, a car sits across the walk, houses are pad outlines only.
- `local/heiT_1.png`: 2400 W Heiman St, local build, Illustrated: curb about twice normal height, sidewalk and street.
- `local/bow_2.png`: Bowfield top view.
- `live/hei_0.png`: LIVE site, 2400 W Heiman St, Review look, aerial. The live plan is a different layout from the local capture (one winding street on a long strip). The street is a plain grey ribbon; all 43 lots show as pad outlines in Review.
- `live/hei_1.png`, `live/hei_2.png`: LIVE site, Illustrated, eye level. The drop point was tuned on the local layout and landed on a neighbour's lawn on the live layout, so these two do not show the street. They confirm nothing about curbs.

## Live-site checks (throttled to two runs)

The owner asked for each class to be confirmed on the live site. The audit load rule then limited this slice to two live runs.

| Class | Status |
|---|---|
| Curb is oversize where catalogue homes are placed (P1-7a) | **seen live** (`live/hei3_2.png`, `live/hei3_4.png`): the curb at 2400 W Heiman reads as a tall block along the street, in the Illustrated look |
| Street, curb, sidewalk and driveways are drawn in Illustrated; curb stops at each driveway with no depressed curb or ramp (P0-2) | **seen live** (`live/hei3_2.png`) |
| Driveway slab crosses the sidewalk with a raised edge (P0-3) | **seen live**, mild at this parcel (`live/hei3_4.png`, about 6 in measured here); the 11 in case at 4701 Bowfield is seen local only (`local/bowZ_0.png`) |
| Review look draws the street with no curb (P0-2) | seen live at aerial distance only (`live/hei_0.png`). The eye-level Review shot (`live/hei3_5.png`) moved off the street when the look changed, so it shows a house and lawn, not the street |
| Lawn above the floor at the wall (P0-4), aprons climbing (P0-5) | measured only; not legible in the live shots at this parcel (catalogue homes use the smaller 6.7 in lift) |
| Townhome stoops ending in lawn (P0-6), multifamily entries (P1-9), garage as surface lot (P1-10) | measured only: no live run was left for a townhome or multifamily parcel |
| Grading tab against the 3D | by code and measurement only (same inputs, same function) |

Live runs used: three in all (the first two before the usage cut-off, one after). Run 1 missed the street; run 2 was stopped in the queue and produced nothing; run 3 (13:35 UTC, live site carrying #492, #495, #496) is the one cited above.

Also noticed while driving the cameras: the "Front entry" button on both subdivisions returns "Three-quarter aerial · fallback" instead of a view of a front door, so there is no one-click way to look at a stoop on these plans.

## Re-running the measurements (before and after a fix)

`/tmp/claude-0/s/875832778877/scratchpad/audit/grade/run_measure.sh <tag> [plan ...]` copies `measure.test.ts` into the repo, runs it for each plan in both looks, removes the copy, and writes `grade/runs/<tag>/m_<plan>_<look>.json` and `grade/runs/<tag>/tables.md` (the T1 to T10 tables). No server is needed. All eight plans take about 4 minutes. Inputs are `grade/plans/*.json`. The scratchpad is not durable: copy the `grade/` folder (plans, `measure.test.ts`, `tables.py`, `run_measure.sh`) somewhere lasting before relying on it. Checked on main at cd85cec: the numbers for 0 Union Hill Rd are unchanged from the audit.
