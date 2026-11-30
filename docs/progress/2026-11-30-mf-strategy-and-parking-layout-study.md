# Apartments: strategy reset and parking-layout study, 2026-11-30

Owner: "I feel like we're going in the wrong direction here. The two new designs are terrible layouts." and
"come up with a detailed strategy and let's execute."

## Corrections

- The generative model does not clean up layouts. It suggests a building count; the engine draws everything. Of the
  last 73 background picks, 7 were labelled the model's and those are engine drawings too.
- The study of 433 real plans (2026-11-28) was never used: the drafter draws one arrangement (parallel bars, 11% of
  real plans) and the last day went into rules on that one template.
- Parking had been studied for amount only (56 approved plans), never for arrangement. The OpenStreetMap pull for the
  285 built complexes had failed twice on 2026-11-29 and was left as "offered".

## Strategy

1. Parking and drives for the built complexes from OpenStreetMap; report coverage. **Done, below.**
2. Measure how parking and drives are arranged on real plans. **First pass done, below.**
3. Build the arrangements the data ranks highest, most common first, each carrying the agreed rules (pavement limit,
   clubhouse and pool together, buildings on the street, full amenity program above 175 homes). Ship a pattern only
   when the owner accepts a contact sheet of every test site (40 large sites, 68-site set).
4. Checks that fail bad layouts: homes far from parking, unused land on a site under its allowed homes, dead ends.
   The two rejected plans must fail.
5. Retrain the model on full plans to choose the pattern and its settings per site; prove against the engine with
   equal tries on unseen sites. Needs an owner spend cap.

## Step 1: what OpenStreetMap has (285 built complexes)

Tables: `training.mf_osm_pull`, `mf_osm_feat` (4,986 features), `mf_osm_site`. Mirror: maps.mail.ru Overpass.

| | All 285 | The 81 over 4 acres |
|---|---|---|
| Internal drives mapped (300 ft or more) | 120 | 72 |
| Parking lots mapped as areas | 48 | 15 |
| Pool mapped | 57 | 22 |
| Neither drives nor parking | 105 | |

Drives are well covered on large sites; parking lots as areas are not. On garden-style sites the stalls line the
drives, so the drive network carries most of the arrangement.

## Step 2: how large built complexes are arranged (72 sites over 4 acres, `training.mf_parking_layout`)

| Measure | Real complexes | Frontage drafter today |
|---|---|---|
| At least one drive loop | 57 of 72 (79%) | never |
| Typical building to nearest drive | 33 ft | |
| Farthest building from a drive, typical site | 43 ft (125 ft at the 90th percentile) | about 300 ft on parcel 681249 |
| Long buildings parallel to their drive | 54% (19% perpendicular) | all parallel to the street |
| Drive length | about 250 ft per acre | one driveway plus aisles |
| Street entries | 2 or more on most sites (count is noisy) | always 1 |
| Pool (24 pools, 19 sites) | 13 ft from a building, 214 ft in from the nearest entry, none within 100 ft of one | at the street |

![eight built complexes](img/2026-11-30-built-complexes-osm.png)

Reading: the dominant large-site arrangement is an internal drive loop with buildings along both sides of it and the
pool inside the site beside a building. That is the first pattern to build.

Limits: one data source, volunteers' mapping, 72 sites; the entry count over-counts where a drive line crosses the
boundary more than once; clubhouses cannot be told from other buildings in this data.

## Open question for the owner

Real pools sit inside the site, about 200 ft from the entry. The owner's rule is clubhouse (leasing) as a welcoming
building with the pool beside it. Proposed reading: the pair sits on the entry drive as the first thing reached,
inside the site rather than on the street edge.
