# Mt View parking surface replay

5525 Mt View Road, Nashville. Parcel `660125`, apartment drawing `c2129126`. The user's live image showed `77b03fe`. Its grading and scene sources did not change from `b807aac` in the affected modules. The check uses the captured 32-home, 34,560 GSF, 48-stall program, its terrain and its available mapped road lines. It does not rewrite an option or deploy a design.

The Grading view already had a proposed paving plane. The old renderer re-sampled it from a six-metre ground lattice, including cells from the higher ground beside the paved edge. At the worst of 1,061 replay samples the lattice elevated the surface by about 13.9 feet relative to the proposed court. Several paving polygons and an illustrative connection to the parcel edge were rendered independently. The latter made a fake ramp when there was no mapped road to tie to.

The renderer now unions the drawn surface bays and lanes at grade, triangulates that outline on the exact proposed pavement function, removes overlapping lawn and ground sheets inside it, and seats striping and vehicle tires on the same finish. Rendered curb/gutter geometry on these drives meets the pavement datum. A verified-in-the-model mapped tie can transition from it; an unsupported illustrative apron is omitted from the model, grading outline and pavement quantities. Existing terrain remains available for comparison, and the retaining faces remain visible where modeled.

The Meharry crossing exercise also exposed a second display problem: a strip of asphalt inferred from a parcel gap was bleeding through the mapped street verge, and the curb and sidewalk were both being cut where the driveway crossed. The local inferred asphalt and its curb now yield to the mapped corridor. The defined sidewalk continues flush across the apron, with the vehicle surfaces starting and stopping at its edges.

## Acceptance observed in the candidate

- Mt View's matched 2D and 3D readouts show one **4% concept drainage plane**, not 0% and not an accessible-parking determination. Geometry checks read the rendered mesh at the largest old errors and distributed locations, account for the terrain behind it, and compare the stripe heights to the same plane. The 32 homes, 48 stalls and geometry revision are unchanged.
- The same candidate still reports 15 groups of concept retaining faces and a maximum of **17.4 ft**. That is a reason to check another court placement and grading strategy, not something to hide in a view. The software change does not make a site or investor release recommendation.
- Meharry has one concrete crossing at the sampled width, no duplicate asphalt beneath it, and matching elevations on the two apron halves. These are checks of proposed geometry, not a survey or a verified route to either building.
- A parking and access plan for construction still needs designed spot elevations, drainage, accessible aisles and routes, retaining and driveway tie-ins. Do not treat appearance or the existing modeled-fit counts as verifying those items.

![Actual candidate render with court on the proposed surface](img/2026-12-08-mt-view-finished-court.jpg)

## Repeat

Run the `mtViewDec08Court`, `meharryDec08Frontage`, `terrain`, `streetDetails`, `frontageGrade`, `gradingReport`, and `referenceGrade` regressions and the production build. The browser replay is `scripts/visual-battery/mt-view-court-audit.mjs`. Run it against the candidate with the captured parcel inputs. `MT_COURT_BASELINE=1` omits the two new slope readouts for the old-build comparison.
