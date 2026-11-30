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

## Update, same day (g66c, g66d, g67)

- **Threshold (g66c).** Owner: "a full program above 175 for garden style." `garden.min_homes` 101 (provisional) -> 176.
  No surface-parked first plan in the 68-parcel set reaches it, so that set does not measure this rule.
- **Signed-out failure fixed (g66d).** Apartment plans failed for anon with `permission denied for table _pcomps`
  whenever the planner context was compiled in the same request: `fn_local_pricing` created its temp table under the
  definer context compile and reused it under the caller's role. It now runs as its owner. Found on 5500 Centennial
  Blvd during anon verification; three anon calls pass after the fix.
- **Clubhouse at the entry (g67).** Owner: "The clubhouse is also the leasing office, so needs to be one of the
  welcoming buildings." It now takes the end of the street-front row beside the driveway; the first apartment bar
  gives up that width plus one bar gap, and homes follow the footprint if it can no longer carry them.

![clubhouse at the entry](img/2026-11-30-centennial-g67.png)

5500 Centennial Blvd (anon): 205 homes and 263 stalls unchanged; clubhouse on the street at the driveway.

Still not done: the pool area is across the parking from the clubhouse, not beside it; the clubhouse is not counted
as a building by the street-frontage check (it reads 77% there); pool and dog park sizes are still provisional.
