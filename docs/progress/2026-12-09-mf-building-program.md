# Apartment buildings: no small one-offs, code stairs and elevators, walk-up vs elevator by value (2026-12-09)

Owner, 12-09, on 468 Ponder Pl #100-121 (fid 659461, RM40): "You wouldn't build a small one-off building like this; you
would just make the original larger or do a couple of 3-story buildings to avoid the elevator costs. The second building has
like 15 units, an elevator and no stairs. None of which is admissible by codes or would ever get built."

## Why it happened

- The frontage drafter trims floor area the homes don't need from the rear bars, down to the bar minimum (40 ft). At 468
  Ponder Pl that left a 54 x 67 ft, 5-story, 20-home rear building with an elevator.
- The floor plate orients on the longest edge, so the 54 x 67 ft bar ran its corridor across the 67 ft side. The banks were
  24 ft deep, too shallow for the 25 ft stair core, so the 2D plate drew the elevator and no stairs.
- Nothing priced an elevator on a garden-rate plan, so the cost of a car per building never entered a decision.

## What changed (engine, live; training.ai_config `mf_building_program`, enabled)

- **`fn_mf_building_code(plan)`** writes the code program onto every building and the plan (`building_code`):
  - A building is a structure: touching bars (`structure_group`) are one building, so a wrap's legs share stairs, elevator
    and home count.
  - Exit stairs: none at one story. One stair only up to 3 stories with at most 4 homes a story (IBC 2024 Table
    1006.3.4(1)). Otherwise two (IBC 1006.3.3), at least a third of the diagonal apart (IBC 1007.1.1, sprinklered).
  - Elevator at 4+ stories (the interior rulebook). Cars at up to 120 homes a car.
  - Issues: `small_elevator_building` (< 40 homes), `small_walkup_building` (< 12 homes), `stairs_and_elevator_do_not_fit`,
    `exit_stairs_too_close`, `bar_shorter_than_its_proportion` (a bar under 1.5 x its depth).
  - Each building carries `exit_stairs`, `elevator`, `elevator_cars` and `homes_per_floor`.
- **Frontage drafter trim:** on a multi-building site, no bar is cut below the length that holds the minimum homes for its
  type (and 1.5 x its depth). The rest of the cut comes off the bars in front. A rear bar whose row can't reach the minimum
  isn't drawn.
- **`fn_mf_frontage_plan_by_program`:** when the drafted plan has elevator buildings, it also drafts the walk-up plan
  (3 stories) and, from 5+ stories, 4 stories. Each plan is checked and priced (`fn_plan_financials`, market unit
  program). It keeps the best profit among plans that meet the code and carry at least 97% of the most homes. The plan
  records every option in `building_program.options`.
- **Elevators in the pro forma:** a garden-rate plan with elevator buildings carries `Elevators` at $170,400 a car
  (DELUX final draw: $305,800 elevators + $35,000 shaft scaffolding, two cars). The podium rate already includes its
  elevators.

Minimum homes (40 elevator, 12 walk-up), the 1.5 proportion and the 3% tolerance are planning choices, sourced in the
config row.

## Measured: 58-parcel cohort, fresh live plans, one try each

`training.mf_bldg_scale_run`, `ctl_1209` (off) vs `bp3_1209` (on):

| | off | on |
|---|---|---|
| Parcels failing the building code | 14 | 6 |
| Code issues | 24 | 8 |
| Homes | 4,788 | 4,779 |
| Elevator cars | 35 | 30 |
| Errors | 6 | 6 |
| Mean time (full app call) | 8.6 s | 9.5 s |

- **468 Ponder Pl:** five stories with a 20-home elevator stub, 104 homes, 3.2% yield (a −$11.2M profit at the podium
  rate) → two 3-story walk-ups of 61 and 40 homes, 101 homes, 5.0% yield, +$2.2M. The 4-story option was 104 homes at
  4.96% and +$2.1M.
- **489333:** one 5-story building (70 homes, 4.4%) → three 3-story walk-ups (72 homes, 6.8%).
- **691065:** 9 stories (303 homes, 5.0%) → 4 stories (297 homes, 7.4%). Two of its six bars hold 34 and 39 homes,
  below the 40-home elevator minimum (the market unit program sizes homes larger than the drafter assumed).
- **408061:** the 6-home rear building isn't drawn: 69 → 62 homes. It now fails `units_vs_by_right`.
- **411573:** with the 6-story single bar failing the stair fit, the app kept the seed engine's 24-home plan, which
  breaks three more layout rules than the drafter's 20-home plan.
- The 6 parcels still failing are mostly other generators (`mf_max_gsf_v1`, five of them). The rules check their plans,
  but they don't draw to them yet.
- Checked as anon through PostgREST on 659461, cold: 101 homes, two 3-story walk-ups, code ok.

## Caveat on the value comparison

`fn_plan_takeoff` prices any plan of 5+ stories at the podium rate (DELUX, $277/GSF), even when it's surface parked. A
5-story surface-parked building is Type III wood, cheaper than a podium. That makes 5+ stories lose most comparisons.
The financials need a Type III rate before that's fair.

## Not done

- Parking at 468 Ponder Pl (a module with no drawn route to the street, 24 ft short) is the parking-field rewrite in the
  "Make surface parking layouts efficient" thread (`fn_mf_parking_field_v7`, not live yet).
- The frontend still decides elevators by stories and always draws two stairs. That matches the engine, but it doesn't
  yet read `exit_stairs` from it.

Release `mf_building_program_2026-12-09`; `fn_engine_drift()` empty. Snapshot:
`supabase/engine_snapshots/mf_building_program_2026-12-09.sql`.
