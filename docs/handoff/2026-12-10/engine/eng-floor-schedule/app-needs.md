# MF-2: what the app needs from the engine for one per-floor schedule

Date: 2026-12-11. Written from the app side (Cursor scope batch 7). No engine function, `training.ai_config` row or
database row was read or changed: the engine facts below come from the copies in this repository
(`supabase/migrations/20261209230000`, `20261209233000`, `20261209234500`, `20261209235500` and
`supabase/engine_snapshots/mf_building_program_2026-12-09.sql`), not from the live functions. Check them against live
before building on them.

## Where it stands

The app now has one comparison of the two counts, `src/features/site-plan/render3d/floorSchedule.ts`
(`floorScheduleCheck`), and a fixture test on the three plans the audit read (`floorSchedule.test.ts`). Measured on
those stored plans:

| Plan | Homes scheduled | Homes the plates draw | Short | Floors more than one home apart |
|---|---|---|---|---|
| 1023 21st Ave N (553602), plan fa40af98, before MAX-2 | 310 | 290 | 20 | 5 of 5: ground floor 62 against 50, four upper floors 62 against 60 |
| 468 Ponder Pl (659461), plan 47fbb32c stored 12-09 | 101 | 95 | 6 | 1 of 6: building A ground floor 21 against 16 |
| 5525 Mt View Rd (660125), plan stored 12-08 | 32 | 28 | 4 | 1 of 6: building A ground floor 9 against 6 |

Every home short is one of two things:

- **The ground-floor rooms, 16 of the 30 homes.** 1023 21st: 10 (1 along buried wall, 1 lobby and leasing office,
  8 resident amenity). 468 Ponder building A: 4 (1 leasing office, 3 amenity). Mt View building A: 2 (1 leasing office,
  1 amenity).
- **The typical floor, 14 of the 30.** 1023 21st: 62 a floor scheduled, 60 drawn, 10 homes over five floors. 468
  Ponder: 1 in each building. Mt View: 1 in each building.

By type the plates also draw a different mix: 1023 21st draws 156 one-bedrooms of 180 scheduled; Mt View draws no
three-bedroom of 4 scheduled; 468 Ponder draws 8 studios of 16.

The test's done condition (no floor more than one home apart on all three plans) fails today and is marked as expected
to fail. It cannot pass from the app side alone without dropping homes, which the owner's rule forbids.

## What the engine returns today

- `buildings[i].homes_per_floor` and `building_code.buildings[].homes_per_floor`: `ceil(homes / stories)` for the
  structure (`fn_mf_building_code`). An average, the same on every floor, written on every bar of a structure. It is
  not a count of what a floor holds: 62 x 5 is the 310 scheduled, with nothing given to the ground-floor rooms.
- `rework_to_fit` (frontage drafter path only, `fn_mf_frontage_plan_fitted`): totals only (`homes_planned`,
  `floor_fit_first_draw`, `floor_fit`, `held`, `site_at_limit`), or `skipped`. The podium plan at 1023 21st carries
  none.
- `fn_mf_floor_fit` already works out, per bar, `typical_floor`, `ground_floor` and `ground_floor_given`
  (`lobby_or_leasing`, `amenity`, `buried_wall`). The plan handed to the app does not carry it (only inside
  `unit_program_feedback.window_fit.floor_fit` when the floor-fit cap is on, and the cap is off).
- The unit program that sets `units` works on 85% of gross floor area less `nonunit_sf` (598 sq ft at 1023 21st). It
  does not take the ground-floor rooms off.

## What the app needs

1. **A schedule on every bar of every apartment plan** the app receives (the podium path and the frontage path, and a
   stored plan when it is reopened). The shape, with example values:

   ```json
   "floor_schedule": {
     "version": "mf_floor_schedule_v1",
     "floors": [
       { "story": 1, "homes": 16, "unit_mix": { "studio": 1, "1br": 10, "2br": 5 },
         "rooms": [ { "use": "leasing", "homes": 1, "sf": 726 }, { "use": "amenity", "homes": 3, "sf": 2020 } ] },
       { "story": 2, "homes": 20, "unit_mix": { "studio": 2, "1br": 12, "2br": 6 } },
       { "story": 3, "homes": 20, "unit_mix": { "studio": 2, "1br": 12, "2br": 6 } }
     ]
   }
   ```

   - `story` counts floors with homes from 1; garage levels under the building are not counted. One entry per
     residential floor (`residential_levels`, else `stories`).
   - Per bar, not per structure: the app draws one plate per bar.
   - `rooms` on the ground floor only. `use` is one of `lobby`, `leasing`, `amenity`, `back_of_house`, `below_grade`;
     `homes` is the home positions the room takes; `sf` its floor area.
2. **Sums that close.** The floors' `homes` add up to the bar's `units`; each type across the floors adds up to the
   bar's `unit_mix`; the bars add up to `metrics.units`. The pro forma prices `metrics.units`, so this is what makes
   drawn, fitted and priced one number (MAX-3, NUM-1).
3. **The ground-floor rooms counted the way the plate draws them**, so both land on the same homes:
   - a lobby in a building with an elevator, 1 home; the leasing office in the building with the largest footprint,
     sharing the lobby's home where there is one;
   - one resident amenity in that same building: 20 sq ft a home on the site, no less than 1,000 and no more than
     5,000 sq ft, taken as whole homes until the area is reached (so rounded up), and never more than half the floor's
     homes less one. `fn_mf_floor_fit` rounds to the nearest home;
   - a home with 4 ft or more of its wall along `buried_wall_geom_2274` becomes a below-grade room.
     `fn_mf_floor_fit` takes `floor(buried_wall_ft / average home width)`.
4. **The schedule is the count the plan is held to.** Where the floors hold fewer homes than the unit program planned,
   the engine reworks the site upward (more floor area for the same homes, the `rework_to_fit` path), on the podium
   path as well. It does not lower `units` to the plate. Where the site is at its limit, `rework_to_fit` says so with
   the homes it costs, and the schedule still adds up to the `units` returned.
5. **A way to take the plate's count back** (brief step 2, the MF-3 path): a parameter on the rework call carrying,
   per bar and floor, the homes by type the app's plate draws, so the engine reworks to a count the plate can hold.
   Shape for the engine session to settle; the app can send
   `[{ "structure_id": 1, "floors": [{ "story": 1, "homes": 16, "unit_mix": { ... } }] }]`.

`homes_per_floor` can stay as it is; the app will read `floor_schedule`.

## What the app does once it is there (not built)

- Read `floor_schedule` onto the building element next to the engine's stairs and elevator (`engineEntryProps` in
  `api/generateMfPlan.ts`), then onto the scene building (`scene/buildScene.ts`).
- Draw each floor's plate from that floor's homes by type instead of the building's mix divided by its floors
  (`computeFloorplate`, `groundFloorPlate`), and show the engine's rooms on the ground floor.
- Where a plate cannot draw its floor, show the floor and type that fall short (already worked out by
  `floorScheduleCheck`) and send the plate's count back for a rework.
- Replace the three fixtures with plans that carry the schedule and take `.fails` off the three "not yet" tests in
  `floorSchedule.test.ts`.
