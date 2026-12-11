# Apartment parking held to Metro's UZO maximum (2026-12-10)

**Owner ask:** "Is that a parking code?" about about 190 stalls for 134 homes at 468 Ponder Pl, then "Push to main", then
the choice "Only inside the UZO for now".

**What the engine did before:** parking came from market ratios (unit_spec 1.0 / 1.25 / 1.5 / 1.75 per studio / 1 / 2 / 3
bedroom, and the brief's 1.5 per home), not from code.

**What Metro requires:** inside the Urban Zoning Overlay no parking is required (17.20.040.G) and the UZO column of Table
17.20.030 is a *maximum*: 1 per studio or 1-bedroom, 1.5 per 2-bedroom or larger.

**What changed** (snapshot: `supabase/engine_snapshots/mf_parking_code_uzo_2026-12-10.sql`):

- `training.ai_config` key `parking_code` holds the Nashville entries with their code sections; `live` switches it.
- `fn_parking_code(fid)` finds the parcel's overlay (public.jurisdiction_overlay) and returns the code min / max per home type.
- Each entry point sets guc `mf.parking_code` (`fn_parking_code_set`); `fn_parking_ratio_for_unit_gsf` and `fn_mf_unit_mix`
  hold the market ratio under the code maximum while it is set, so homes, parking and the pro forma agree.
- `fn_mf_apply_parking_field_core_v7` searches for the code maximum from the start and keeps the redraw within it;
  `fn_mf_parking_code_fit` shortens the farthest rows on the final plan when later steps drop a home or two.

**Trial** (`training.mf_parking_code_trial`, tag `c7_1210`, fresh app plans; stalls / cap @ sf per stall):

| Parcel | Code off | Code on |
|---|---|---|
| 488068 | 100 homes, 194 @ 321 | 100 homes, 110 / 112 @ 489 |
| 554431 | 46 homes, 85 @ 311 | 46 homes, 54 / 54 @ 459 |
| 659461 (468 Ponder) | 101 homes, 177 @ 308 | 116 homes, 130 / 130 @ 401 |
| 659512 (451 Ponder) | 130 homes, 258 @ 316 | 134 homes, 150 / 150 @ 494 |
| 660004 | 56 homes, 116 @ 391 | 56 homes, 63 / 65 @ 366 |
| 667574 | 129 homes, 208 @ 322 | 129 homes, 144 / 144 @ 366 |

Every plan is within the maximum with no fewer homes. The smaller lots pave more per stall, because the entry drive and
aisles serve fewer cars, so `live` stays **false** until the capped layout is reworked (owner's choice pending).

**Open:** pave capped lots near 330 sf per stall (a compact lot near the entry, with the freed land returned to homes or green
space); the transit 10% reduction needs a transit route layer.
