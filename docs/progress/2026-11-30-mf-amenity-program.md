# Apartments: amenity program (g66), 2026-11-30

Owner: "If you have garden style, you should have at least a 4-5k SF amenity building plus pool area, dog park, etc."
and "For urban building, the amenity will be inside the same building as the apartments."

## What changed (live, `training.ai_config mf_amenity_program`, enabled)

- Garden style (surface-parked, frontage drafter) at or above `garden.min_homes`: a clubhouse of 5,000 sf (4,000 if that
  is all that fits) placed in the open land nearest the drive, a pool area beside it, a dog park in the far green.
  Clubhouse and pool area are one building-bar deep. They take leftover land, not homes or stalls.
- Urban (structured parking, podium drafter): no separate building; the check reports the amenity as inside the building.
- New design check `amenity_program`.

| Setting | Value | Source |
|---|---|---|
| Clubhouse | 4,000 to 5,000 sf | owner, 2026-11-30 |
| Urban amenity | inside the building | owner, 2026-11-30 |
| Applies from | 101 homes | provisional: Lehi UT code table 37.070 |
| Pool area | 5,000 sf | provisional: no source, set equal to the clubhouse |
| Dog park | 2,000 sf, 20 ft wide | provisional: Bakersfield CA objective design standards |

## Test: 68 parcels, first plan

Homes unchanged (3,967), stalls unchanged, no plan worse, time unchanged. Only four surface-parked first plans in the
set reach 101 homes: two now carry the full program, one is an old-engine plan the drafter does not replace, one
drafter plan has no room left for it (it reports `amenity_program` as failed).

## 5500 Centennial Blvd

![amenity](img/2026-11-30-centennial-g66.png)

## Not done

- The clubhouse sits behind the rear parking row. A developer puts it at the entry on the street as the leasing office.
- The podium drafter does not yet set aside floor area for the in-building amenity.
- Three of the five settings are provisional.
