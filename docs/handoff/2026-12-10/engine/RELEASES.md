# Engine handoff: what went live on 2026-12-10

All four items are on the live database. Two are **switched off** (LIVE-3, LIVE-4); MAX-2 (parking) and MAX-1 (gate basis) were turned on later the same day at the owner's word. With the switches off, every output checked is the
same as before. Engine drift was empty before the first change and after the last release.

| Item | Migration (UTC) | Release recorded | Switch (off) | Who turns it on |
|---|---|---|---|---|
| LIVE-3 for-sale prices by product and size | `sale_price_by_product_off_2026_12_10` (22:10) | `sale_price_by_product_off_2026-12-10` | `training.ai_config` `sale_price_by_product.on` | Owner (see below) |
| MAX-2 parking caps homes only where the code requires parking | `mf_parking_binds_only_where_required` (22:11, applied by another session) | captured by `proforma_garage_levels_off_2026-12-10` (recorded after it) | `mf_parking_binds.only_where_required`, `.report`: **ON since 2026-12-10, owner: "yes, turn on the parking switch"** | Done. Through PostgREST as anon, 553602 now returns 349 homes, building area binding |
| LIVE-4 garage cost from the drawn garage | `proforma_garage_levels_off_2026_12_10` (22:12) | `proforma_garage_levels_off_2026-12-10` | `mf_garage_cost.enabled` | After the app sends garage quantities |
| MAX-1 gate basis for `solver-floors` | `mf_capture_basis_off_2026_12_10` | `mf_capture_basis_off_2026-12-10` | `mf_capture_basis.objective_aware`: **ON since 2026-12-10, owner: "turn on the solver-floors switch"** | Done. 553450 target 104,500 sq ft (110 homes) through PostgREST |

## Checks made

**LIVE-3.** Sources matched the reviewed md5s. The four whole-output md5s of `tests.sql` A7 were taken before and again
after applying: identical (Bowfield `3eceda…`, 335 Carp Ct `3c5800…`, apartments `92921f…`, comps `39fe7e…/c897a8…`).
With the switch on inside one rolled-back transaction, every B3 and B4 value matched the review: Bowfield blended
$170.10 per sq ft from 99 detached sales, gross $17,636,072; by house plan $18,342,243 with the six plan prices; a
home mix that does not add up and text in `home_mix` both fall back with `home_mix_not_used`; a caller price wins;
335 Carp Ct falls back to $175 with both flags; apartments unchanged; comps list 99 detached at 4 mi. Through
PostgREST as anon: `fn_new_home_comps` and `fn_plan_financials_app` return 200.

**LIVE-4.** Before and after, flag off: the 553602 app plan (B1) and the stored engine plan (B4) give byte-identical
outputs ($131,537,902 and $138,186,736 total uses). Flag on for one transaction: C3 P1 56,099 sq ft inside the
building rate, B1 74,798 sq ft no rate loaded, basement 27,703 CY $893,421 and export 2,309 loads $1,154,500, budget
$126,765,209, uses $133,467,103 (within $1 of the review); C4 with a $100 test rate reaches uses.building $81,517,305;
C5 the stored plan gains $0 lines and the all-in flag; C8 a garden-rate plan is not "inside the building rate". Anon
`fn_plan_financials_app` returns 200 and $131,537,902. Grants unchanged.

**MAX-2** (applied by another session during this work; rechecked here). Off: 553602 gives 310 homes, binding parking.
On for one call: 349, binding building area, `homes_if_parking_limited` 310. `fn_parking_required` is not callable
by anon. Not done: the fresh cohort run (`tests.sql` section D), which is the measurement for turning it on.

**MAX-1.** The function's own check passed (off, target equals `fn_max_buildout.max_gsf` on 553450). Through
PostgREST as anon: 553450 target 134,850 sq ft (homes corner 104,500 sq ft, 110 homes; by-right 110); 488278 54,250
both ways. A fresh app plan on 553450 through PostgREST holds 110 homes in 102,911 sq ft (16 s). The repo change in
this PR points `scripts/db-battery/run.mjs` at `fn_mf_capture_basis` (falls back to `max_gsf` if the call fails) and
adds a homes floor of 110 on 553450 against the app plan. With the parameter off, `solver-floors` still fails on
553450 at 76.3%, as on `main`.

## Open before switching on

- LIVE-3: the Bowfield figure rests on one cluster of sales 3.5 to 4 mi away (`eng-sale-comps/proposal.md` 5a);
  `dense_then_widen` is the owner's call; the app does not yet send `home_mix`, so plans are priced at one blended size.
- LIVE-4: the app must send the garage quantities, file the three inputs under the building in `costLedger.ts`, and
  show the basement on the Grading tab. No garage rate is loaded; `levels_in_building_rate` 1 is an assumption.
- MAX-2: run the cohort (control and test, one parcel per call) before switching on.
- MAX-1: switching on lowers the bar on 553450 from 129,456 to 100,320 sq ft and keeps 96%; the homes floor holds 110.
