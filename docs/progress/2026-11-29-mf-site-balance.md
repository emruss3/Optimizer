# Apartments: site balance (g64), 2026-11-29

Owner, on 5500 Centennial Blvd: "it's not just about jamming the max number of parking spaces on the lot, it's about
optimizing the lot's potential (units, parking, greenspace, amenities, curb appeal)."

## What approved plans do

`training.mf_approved_measures_v2`: 56 approved Metro specific-plan apartment sites (non-holdout) whose traced plan has
both drives and parking. Drive centrelines widened to a 24-ft aisle.

| Share of the site | 10th | median | 90th | extreme |
|---|---|---|---|---|
| Drives and parking | 12% | 20% | 25% | 36% (most) |
| Buildings | 10% | 19% | 27% | |
| Neither (open land) | 50% | 61% | 78% | 39% (least) |
| Street zone (60 ft) that is paved | 0% | 3% | 13% | |

It holds at every size (9 plans under 1 acre: most paved 36%, least open 39%) and every density. Above 30 homes an acre
pavement per home drops from about 600 sf to about 130 sf: the parking goes into a structure, the pavement share does not rise.

Limits: 56 plans, one city, traced geometry. Amenity space is not traced, so nothing here measures amenities.

## What changed (live, `training.ai_config mf_site_balance`, enabled)

1. Two design checks: `pavement_share` (at most the most any approved plan paves) and `open_land_share`
   (surface-parked plans keep at least the least open land any approved plan keeps).
2. The frontage drafter stops adding stalls at the pavement share; homes follow the stalls.
3. A plan never replaces another while failing more checks (first plan and background pick).
4. An engine plan that breaks a site-balance check gives way to a frontage plan that breaks none and fails fewer checks,
   even with fewer homes (`default_replaced.site_balance_swap`).

Off switch: `mf_site_balance.enabled = false`.

## Test: 68 parcels, first plan, both scored with the new checks

| | Before | After |
|---|---|---|
| Homes | 3,967 | 3,919 |
| Floor area | 5,041,138 | 4,875,490 |
| Stalls | 5,068 | 4,949 |
| Failed checks | 127 | 98 |
| Plans paving more than any approved plan | 16 | 7 |
| Plans keeping less open land than any approved plan | 20 | 11 |
| Average paved share | 24% | 22% |
| Average programmed green | 16% | 20% |
| Plans with no failed check | 29 | 29 |
| Average time | 2.6 s | 2.5 s |

Eleven first plans changed. Seven lost homes, all on lots of 1.25 acres or less (worst: 18 to 9, 31 to 22).
A tighter limit (the 90th percentile, 25% paved) cost 117 homes and was not adopted.

## 5500 Centennial Blvd

![before and after](img/2026-11-29-centennial-before-after.png)

Before: 193 homes, 50% paved, no green. After (anon, first plan and background pick): 205 homes, 263 stalls, 34% paved.

## Not done

- The after plan is still two bars around a parking field. Half the long street has no building on it and the green is
  leftover land, not a designed space. No check measures that yet.
- The remaining 11 and 7 failing plans are old-engine plans on lots where the drafter draws nothing.
- Amenities are not drawn or checked.
