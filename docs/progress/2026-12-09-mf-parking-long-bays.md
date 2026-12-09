# Multifamily surface parking: long double-loaded bays (2026-12-09)

Owner feedback: 451 Ponder Pl ("like 60% of it is drive aisles") and 468 Ponder Pl ("Why would you have drive aisles in the
middle of stalls like this?").

## What changed (live in Supabase; snapshot in `supabase/engine_snapshots/mf_parking_efficiency_v7_2026-12-09.sql`)

- `fn_mf_parking_field_v7` + `fn_mf_parking_pick`: per orientation and offset, keep only the pavement the stalls use (each
  aisle from the spine to its last stall, the spine from the street entry to the farthest aisle, a cross aisle only where two
  or more aisles pass it) and pick the candidate with the least paving per stall among those within 3% of the most stalls.
  Trimming to the requirement keeps whole double-loaded runs, nearest the buildings first.
- `fn_mf_apply_parking_field` (live entry point) now draws the earlier field (`fn_mf_apply_parking_field_v6`, unchanged) and
  the long-bay field (`fn_mf_apply_parking_field_v7`) and keeps the one that holds the required stalls with less paving per
  stall. The result says which in `parking_field.chosen`.
- A redraw is never applied with fewer stalls than required and than the plan drew before.
- The trim never draws fewer stalls than the pro forma's basis (homes x default parking ratio, `fn_mf_unit_mix`).
- Time budget: `mf_parking_field.total_budget_ms` 3500 and `budget_ms` 3000; `v7_phase_steps` 12 (the earlier field keeps
  `phase_steps` 4).

## Results

| | Earlier field | Long bays |
|---|---|---|
| Cohort, 33 parcels with surface parking: paving per stall | 352 sf | 333 sf |
| Cohort aisle share | 53.8% | 51.1% |
| 468 Ponder (fresh app plan) | 188 stalls, 398 sf/stall | 177 stalls, 308 sf/stall |
| 451 Ponder (fresh app plan) | 243 stalls, 347 sf/stall | 258 stalls, 316 sf/stall |

10 parcels improve, none get worse, no parcel loses homes, no new layout-rule failures, about 2.8 s per parcel.

## Known limits

- The search is time-boxed, so on a busy server the chosen offset can vary between runs.
- Where the gate refuses the long-bay field, the earlier field is kept.
