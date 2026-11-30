# Apartments: pool beside the clubhouse, tested on a garden-style cohort (g68), 2026-11-30

Owner: "The pool and the clubhouse should be next to each other. Let's focus on engine design, not just this parcel."

## Correction

The earlier note proposed putting the pool behind the clubhouse by giving up parking stalls. That would cut the parking
aisle off from the driveway, because the clubhouse sits at the driveway end of the row. Not built.

## A cohort that can measure garden-style rules

`training.mf_garden_cohort`: 40 parcels, apartment or mixed-use zoning, 4 to 15 acres, no building on record, picked by
a fixed hash order (not by hand). The 68-parcel set has no surface-parked plan above 175 homes, so it cannot measure
these rules. Results in `training.mf_garden_test` (drafter run directly; modes `off` and `on3`).

## What changed (live)

- The street-front row gives one slot beside the driveway to the clubhouse and, next to it, the pool area, then the
  first apartment building. If that building cannot keep its minimum length, and other buildings remain, the pair takes
  its place.
- A pool placed in open land is tried first against each side of the clubhouse, one walk away.
- Whether a plan carries the program is decided once, on the homes the layout holds before the amenity takes its place.
- Check `amenity_program` also needs the pool within one walk of the clubhouse (`garden.pool_adjacent_ft`), and the
  clubhouse counts as a building facing the street.

## Result on the cohort

| | Amenity off | Amenity on |
|---|---|---|
| Parcels where the drafter draws a plan | 26 of 40 | 26 of 40 |
| Plans above 175 homes | 6 | 6 carry the full program |
| Pool one walk from the clubhouse | | 6 of 6 |
| Clubhouse in the street-front row | | 6 of 6 |
| Clubhouse within 30 ft of the driveway | | 5 of 6 |
| Homes on those 6 | 1,315 | 1,263 |
| Stalls on those 6 | 1,877 | 1,801 |
| Failed checks on those 6 (amenity check counted both sides) | 13 | 7 |
| The other 20 plans | | unchanged |
| Average time | 2.1 s | 2.2 s |

Three faults found and fixed on the way: pool 11, 12 and 276 ft from the clubhouse on three plans; two plans gave up a
street building, fell under the threshold and then drew no amenity at all.

![three live plans](img/2026-11-30-garden-amenity-g68.png)

## What the cohort shows about the engine (not fixed)

1. The drafter draws nothing on 14 of 40 large sites: 5 have no street edge on record, 5 cannot fit a building on the
   street, 4 find no layout.
2. On deep or irregular sites it separates buildings from parking (parcel 681249: apartments 300 ft from the stalls,
   `fire_reach` failed, half the site unused). It has no internal drive with buildings around parking courts.
3. One clubhouse is 115 ft from its driveway.
4. Pool and dog park sizes are still provisional.
