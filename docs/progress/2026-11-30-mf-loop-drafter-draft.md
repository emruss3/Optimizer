# Apartments: loop drafter, draft (training only), 2026-11-30

Step 3 of the strategy in `2026-11-30-mf-strategy-and-parking-layout-study.md`. Nothing here is live.

## What it draws

`training.fn_mf_loop_plan` (snapshot: `supabase/engine_snapshots/training_mf_loop_drafter_v3_2026-11-30.sql`):

- a row of buildings on every street run at the front setback, either side of one entry drive;
- behind them, a drive loop laid out on a simplified outline of the buildable area, stalls both sides of it, buildings
  outside and inside the loop;
- clubhouse and pool together on the inner side of the loop where the entry drive arrives; dog park in the far green;
- homes follow stalls under the pavement share; when zoning caps the homes, buildings are lowered and shortened evenly
  round the loop before any is dropped.

Settings in `training.ai_config mf_loop_drafter`. Building length (131 to 205 ft) and typical building share of the
site (17.9%) are measured from 511 buildings on the 81 built complexes over 4 acres.

## Corrections made on the way

- Draft 1 placed buildings only on long straight runs and kept stalls only beside a building: 100 buildings on 29 sites.
- The first street-row attempt was tested against the wrong outline (the loop's, which excludes the street band), so
  every street building was thrown away. Fixed; street frontage failures fell from 21 of 29 plans to 5 of 30.
- The first test group (40 sites) was mostly low-density zoning: 19 of 29 plans were already at their by-right count.
  `training.mf_garden_cohort2`: 37 sites of 4 to 15 acres whose by-right count is at least 15 homes an acre.

## Result on the 13 sites zoned about 20 homes an acre (RM20, OR20)

| | A: street-and-rows drafter (live) | B: loop drafter (draft) |
|---|---|---|
| Sites with a plan | 11 | 10 |
| Homes (by-right on those sites: 1,639) | 1,629 | 1,354 |
| Failed checks | 4 | 18 |

On the 24 mixed-use and RM40 sites (by-right about 59 an acre) neither reaches by-right on surface parking:
A 4,181, B 3,073 of 7,933.

![sites 1 to 6](img/2026-11-30-garden20-A-vs-B-1.png)
![sites 7 to 11](img/2026-11-30-garden20-A-vs-B-2.png)

A reaches the allowed homes with clean checks but packs buildings and parking into rows on part of the site.
B spreads buildings round a loop with every street built on, at fewer homes on about half the sites.

## Not done

- One loop only; the middle of large sites is unused.
- Stall runs separated from buildings at loop corners (`parking_attached`, 14 of 30 plans).
- Owner review of A against B, site by site, is the acceptance test.
