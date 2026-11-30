# Apartments: start from a real plan (precedent fit), training only, 2026-11-30

Owner, on the street-and-rows drafter and the loop drafter side by side: "Almost none of these would be what a developer /
civil builds." On the first precedent-fit sheet: "Yes, the bottom is closer, but not 100%."

## What it does

`training.fn_mf_precedent_fit` (snapshot `supabase/engine_snapshots/training_mf_precedent_fit_v1_2026-11-30.sql`):

1. Library `training.mf_precedent_lib`: 169 real plans with buildings and drives. 120 built complexes (drives and pools
   from OpenStreetMap) and 49 approved Metro specific plans (the civil's traced drives and parking lots). 73 have five
   or more buildings; 66 carry real parking lots. Holdout plans are excluded.
2. For a site, the plans of similar size are turned, mirrored and scaled (0.85 to 1.2) onto it and scored on how much
   building lands inside the buildable area, how much of the drive network stays on the lot, and whether the plan's
   street side meets the site's street.
3. The best four are laid out in full: buildings wholly inside the envelope are kept; drives are clipped to the lot and
   joined to the street without crossing a building; the plan's own parking lots are placed where they land clear, and
   head-in stalls are added along the drives; homes are counted with the engine's program rules and pavement share.
   The one carrying the most homes is returned.

## Result on the 37 test sites (`training.mf_garden_cohort2`, by-right at least 15 homes an acre)

| | Precedent fit | Street-and-rows drafter (live) |
|---|---|---|
| Sites with a plan | 35 | 32 |
| Sites zoned about 20 an acre: homes (1,967 allowed on the 12 with a plan) | 1,391 | 1,643 |
| Denser mixed-use sites: homes (9,014 allowed on the 23 with a plan) | 2,324 | 4,191 |
| Average time | 1.7 s (slowest 6.1 s) | 4.5 s |

On the 20-an-acre sites the fit reaches the allowed count on 4 of 12 and uses 8 different real plans.

![sites 1 to 6](img/2026-11-30-precedent_fit_round2_1.png)
![sites 7 to 12](img/2026-11-30-precedent_fit_round2_2.png)

## What is wrong with it

- It is another site's plan: where the shapes differ, part of the site is left empty and about 40% of the precedent's
  buildings fall outside and are dropped.
- Stalls along drives are added by rule; only the approved plans carry real parking lots, and only 1 of the 12 fits
  on the 20-an-acre sites came from an approved plan.
- No clubhouse is identified; pools come across only where mapped.
- The denser mixed-use sites need structured parking; garden-style precedents do not reach their allowed count.
- Two test parcels (483781, 675602) already have buildings on them and should leave the test set.
- Year built is not recorded for the built complexes, so the owner's 15-year rule could not be checked.
- Existing design checks were written round the drafters' own patterns and are not a fair judge of these plans.
