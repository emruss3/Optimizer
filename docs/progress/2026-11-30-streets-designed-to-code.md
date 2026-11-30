# Streets designed the way they are built

2026-11-30 · owner requests:
- "The streets can be on a slope, they just have to be graded so there aren't hills/bumps on the roads."
- "Think about how a street is built/designed. There are probably codes for this."

## What the 3D view, section and 4K export now do

Every plan that carries its street centrelines (the engine's `street_lines_wkt`) gets designed streets. The code is `render3d/streetDesign.ts` and `render3d/terrain.ts` `gradeDesigned`. It works in four steps.

1. **Profile.**
   - Stations every 5 m along each centreline read the existing ground.
   - The design follows the ground's trend (a 60 m running mean), not its bumps, so a street may slope with the land.
   - It is held to the grade limit (10% public, 15% private lane), and each grade change is rounded by a vertical curve no sharper than AASHTO's K for the design speed.
   - Where the land is too steep for both ends to meet the ground within that limit, the street holds its grade and its free end meets the ground in cut or fill. A junction end always holds.
   - The longest street is designed first. A street that meets it takes its elevation at the junction. Any other end meets the existing ground.
2. **Section.**
   - The pavement is crowned 4 in at the centreline.
   - A 6 in curb sits behind the gutter.
   - The walk and strip behind the curb slope 2% toward it.
3. **Pads.**
   - Each pad is set from the street at its frontage, 12 in plus 2% above it.
   - Where the ground already stands above that, the pad follows the ground, no steeper than a 12% driveway from the street.
   - A pad more than 3 ft below the rule is set to its own ground.
4. **Tie-in.** Every other point is the existing ground, held within 3:1 of what was built beside it: cut where the street is below the ground, fill where it is above. Where two tie-ins disagree a wall would stand, and the picture takes the middle.

Plans without street centrelines, such as apartment sites with drive aisles, keep the even-surface grading (4% max).

## Standards and sources

| Rule | Value | Source |
| --- | --- | --- |
| Steepest street grade | 10%, residential local street (minor local up to 12%) | Metro Public Works Subdivision Street Design Specifications; engine `street_grade_max_pct` |
| Steepest private lane or shared drive | 15% (17% allowed for 100 ft, not drawn) | engine `private_drive_grade_max_pct`; confirmed by the owner 2026-11-30: lanes 15%, public streets 10% |
| Flattest grade | 1%, reported where the design is flatter, not forced | Metro Stormwater Management Manual (curb-and-gutter grades) |
| Vertical curves | parabolic; K 19 at crests, 37 at sags (30 mph) | Subdivision Regulations require K and design speed on the plans to AASHTO; AASHTO Green Book stopping-sight-distance K |
| Design speed | 30 mph local street | Metro Public Works specifications |
| Crown | 4 in at the centreline above the edge of pavement | Metro Stormwater Manual; standard sections E-300 to E-302 |
| Tie-in slopes | 3:1 | engine `grading_tie_in_slope_run` |
| Pad above the street | 12 in + 2% | IRC R403.1.7.3, as the engine applies it (edition to confirm against Metro's adoption) |
| Driveway | 12% max | engine `grading_drive_max_pct`, confirmed by the owner |

**To confirm against the current documents.** This session's network blocks nashville.gov, so the values above come from the documents' search excerpts and the engine's recorded parameters, not from reading the PDFs. Check them against:
- the current Public Works Subdivision Street Design Specifications;
- the adopted Subdivision Regulations, Chapter 3;
- the E-300 series standard drawings.

The engine's own grading (`fn_plan_grading`) records its vertical-curve smoothing as an assumption to confirm. The view now uses AASHTO K values instead.

![Before and after, same camera, 4701 Bowfield Dr](evidence/streets-designed-before-after.jpg)

**Tests** (`render3d/streetDesign.test.ts`):
- On a 6% fall with 1.5 m humps, the street keeps the fall and loses the humps, holds 10%, and meets K 19 / 37.
- A street on 16% land is held to 10%.
- A side street meets the through street at its elevation.
- The crown is 4 in.
- Pads are set from the street, or on their own ground when far below it.
- Tie-ins hold 3:1.

## Profile tab and a solver that holds every limit (audit 99ebcc9, item 3)

The audit found that Bowfield's Profile tab showed existing grade only, while 3D drew a designed street. Its order: "show existing and proposed station lines together, revisions and design assumptions, tie-in/junction checks and cut/fill limits. Match 3D and civil profile on the same accepted geometry."

**One design, read three ways.** The Profile tab now reads the grading the 3D view and the section stand on: `terrain.gradeMassingSite` on the same model data the section uses, via `render3d/streetProfileReport.ts`. For each centre line, the tab shows:
- **Chart:** existing grade (dashed) and finished grade together, with cut and fill shaded between them, and junction marks.
- **Checks:**
  - grade ≤ 10% public or 15% lane;
  - crest K ≥ 19 and sag K ≥ 37;
  - drainage: 1% beyond a vertical curve's level point;
  - junctions: the side street holds the through street's elevation (Δ in ft);
  - cut and fill: the deepest of each, against what a 3:1 tie-in reaches in 60 ft.
- **Station table:** 50-ft stations plus the deepest cut and fill, giving EG, FG, cut or fill, and the grade to the next station.
- **Context:** the plan revision and the assumptions the design is drawn to, labelled "not a construction drawing".
- **Download:** "Download stations (CSV)" gives the same table and checks for the civil.

**The checks found a real defect, now cured.** On Bowfield, the longest street (970 ft) came out at sag K 21.3 against 37.
- The alternating projections had not converged, and the exact grade pass run after them put kinks back.
- A stress test of 40 rolling, stepped profiles broke the curve limits on 26.
- **Fix:** the profile is now the closest design to the ground's trend that holds every limit at once, solved as a small quadratic programme (`solveProfile`, ADMM over a five-band system). It covers the pins, the grade limit, and the crest and sag K. The stress test now passes all 40 and is a permanent test.
- **Drainage, cured too.** Where the ground leaves a level run longer than a vertical curve's level point (2·K·1%, about 74–90 ft), the run is aimed at a 1.2% fall toward its lower end and solved again within the same limits. Bowfield's level runs of 121–195 ft are now at most 82 ft.

**Bowfield after the fix,** all six centre lines:

| Check | Result |
| --- | --- |
| Grade ≤ 10% | yes |
| Crest K ≥ 19, sag K ≥ 37 | yes |
| Drainage beyond the level point | yes |
| Junctions | hold, Δ 0.00 ft |
| Deepest cut | 0.6 to 4.0 ft |
| Deepest fill | 0.1 to 5.4 ft |
| Tie-in reach | far inside |

The 3D view draws the same, corrected profiles.

![Bowfield, the longest street: existing and designed, checks and stations](evidence/bowfield-designed-profile.jpg)

**Earthwork, from the same grading** (`earthworkTakeoff` in `render3d/streetProfileReport.ts`):
- **Method:** the finished surface the 3D view and the section stand on, minus the existing ground, summed on a 2 m (7 ft) lattice over the plan and its 60 ft tie-in reach.
- **Reported:** cut, fill, net (import or export), the part inside the streets, and the acres regraded. Changes under 2 cm are lattice noise and are left out.
- **Where it appears:** the Profile tab, whether or not the plan has designed streets, and the CSV.
- **Limits, stated on the tab:** a feasibility quantity, with no topsoil strip, swell or shrink.

**Bowfield:**

| Quantity | Cubic yards |
| --- | --- |
| Cut | 10,578 |
| Fill | 17,250 |
| Net import | 6,672 |
| In the streets | cut 6,344, fill 10,688 |

7.09 ac are regraded. A civil would rebalance the import, by lowering pads or streets where the limits allow.

**Sheet A-04, Street profiles,** in the exhibit set (Export → Full exhibit set, or the sheets dialog). It shows:
- the four longest designed streets: existing and designed grade, cut and fill shaded, junctions, and each street's check summary;
- the earthwork of the same grading;
- the assumptions, and "not a construction drawing".

Shorter streets are counted on the sheet and listed in full in the Profile tab and the CSV. A-04 reads the same data the Profile tab does (`readDesignedStreets` in the workspace), so the tab, the sheet and the 3D view are one design.

![Bowfield, sheet A-04](evidence/bowfield-sheet-a04.jpg)

**Still open:**
- Confirming the standards against the current Metro documents, still blocked by the network.
