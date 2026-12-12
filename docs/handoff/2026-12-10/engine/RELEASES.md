# Engine handoff: what went live on 2026-12-10

All four items are on the live database. Two are **switched off** (LIVE-3, LIVE-4); MAX-2 (parking) and MAX-1 (gate basis) were turned on later the same day at the owner's word. With the switches off, every output checked is the
same as before. Engine drift was empty before the first change and after the last release.

| Item | Migration (UTC) | Release recorded | Switch (off) | Who turns it on |
|---|---|---|---|---|
| LIVE-3 for-sale prices by product and size | `sale_price_by_product_off_2026_12_10` (22:10); on 2026-12-11 | `sale_price_by_product_off_2026-12-10`; `sale_price_by_product_on_2026-12-11` (release 86) | `sale_price_by_product.on`: **ON since 2026-12-11, owner yes (decision 8)**; `dense_then_widen` still **false** (open) | Done. Bowfield blended $214 → $170/sf (98 detached sales); by-plan gdv ~$18.3M; Ponder $544,832/home; apartments path unchanged. Anon PostgREST 200. |
| MAX-2 parking caps homes only where the code requires parking | `mf_parking_binds_only_where_required` (22:11, applied by another session) | captured by `proforma_garage_levels_off_2026-12-10` (recorded after it) | `mf_parking_binds.only_where_required`, `.report`: **ON since 2026-12-10, owner: "yes, turn on the parking switch"** | Done. Through PostgREST as anon, 553602 now returns 349 homes, building area binding |
| LIVE-4 garage cost from the drawn garage | `proforma_garage_levels_off_2026_12_10` (22:12); 12-11: `proforma_garage_delux_2026_12_11`, `mf_garage_cost_on_2026_12_11` | `proforma_garage_levels_off_2026-12-10`; 12-11: `proforma_garage_delux_2026-12-11` (release 84) | `mf_garage_cost.enabled`: **ON since 2026-12-11, owner: "Yes ... We went below grade for Delux, so you can get some pricing for earthwork and concrete package, etc. there"** | Done, with DELUX rates (eng-garage-cost/rates-delux.md) |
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

- LIVE-3: **switched on 2026-12-11** (`sale_price_by_product.on` true, release 86). The Bowfield figure still rests on one
  cluster of sales 3.5 to 4 mi away (`eng-sale-comps/proposal.md` 5a); `dense_then_widen` remains **false** (owner's call,
  still open). App sends `home_mix` (#519).
- LIVE-4: the app must send the garage quantities, file the three inputs under the building in `costLedger.ts`, and
  show the basement on the Grading tab. No garage rate is loaded; `levels_in_building_rate` 1 is an assumption.
- MAX-2: run the cohort (control and test, one parcel per call) before switching on.
- MAX-1: switching on lowers the bar on 553450 from 129,456 to 100,320 sq ft and keeps 96%; the homes floor holds 110.

## 2026-12-11: LIVE-4 switched on with rates from DELUX WeHo

Drift was empty before. `fn_plan_proforma` (md5 fc12c9... to 7dbf7b...) gained two things in its garage block: when every
garage level of a podium plan is priced, a negative line takes DELUX's own garage out of the podium rate
(`building_rate_garage_psf_gsf` $45.11 per GSF); and a below-grade level's dig is priced at `basement_dig_cy` $236.12 per
CY (DELUX actual: rock, haul-off and shoring) with no separate export line. Rates: P1 and above $95.63, below grade
$106.50 per sq ft of garage; `levels_in_building_rate` 0. Derivation with every line cited:
`eng-garage-cost/rates-delux.md`; applied SQL: `eng-garage-cost/release-delux.sql`.

Tested before switching on, in one transaction (owner channel): the 553602 app plan priced P1 $7,152,837, B1
$7,965,881, the credit -$13,805,149 and the basement 27,703 CY $6,541,136; a garden-rate plan with a garage priced its
level with no credit. Then on, through PostgREST as anon (`fn_plan_financials_app`, 200 each), before -> after: 553602
app plan uses $130,891,186 -> $140,770,989; 553602 stored plan $139,430,890 -> $138,798,849; 558613 stored plan (cold)
$197,390,731 -> $189,703,929. Homes financed unchanged: 349, 349, 515. Release recorded (84); drift 0 after; grants
unchanged (anon: `fn_plan_financials_app` only).

## 2026-12-11: changes A and B from the 12-11 engine handoff (`docs/handoff/2026-12-11/engine/`)

Applied by one session, at the owner's word ("continue with both"). Before each: drift empty, no engine run active, and
the latest migrations were the garage-rate pair above, so nothing else had changed the engine. `fn_engine_drift` does
not cover these three functions, so their md5s are recorded here and their sources are in `exports-2026-12-11/`.

| Release | Function | md5 before | md5 after |
|---|---|---|---|
| `proforma_garage_fold_off_2026-12-11`, then `proforma_garage_fold_on_2026-12-11` | `fn_plan_proforma` | `7dbf7bbd8127311b33351b137a74a39a` | `4d1c1af54732982468d26ce8aa8ab663` |
| `planner_street_lines_off_2026-12-11`, then `planner_street_lines_on_2026-12-11` | `fn_planner_neighbors` | `ce15d406a5b51bf12488a758d9ec6416` | `61c97eadaadbc40ce41da6a7a114ee3b` |
| (same) | `fn_planner_street_lines` (new) | none | `7bda679dbfdbc9a81efce80f552e0330` |

**A. Garage budget without a negative line** (`mf_garage_cost.fold_credit` now true). Off, the 1023 21st Ave N app
request was byte-identical to before. On, through PostgREST as anon: 1023 21st Ave N 349 homes, total uses
$140,299,393 (unchanged), budget $133,444,877, hard $85,543,864, 38 lines (was 39), none negative; line 1 "Building
hard cost, garage priced by level below" 306,033 sq ft x $196.82 = $60,232,356. Cold path 2700 Charlotte Ave (558613):
515 homes, $189,703,929 (unchanged), 17 lines, none negative, $232.17 per sq ft. Drift 0 after.

**B. Mapped street lines for the planner** (`planner_street_lines.on` now true; `merge_into_roads` false, so `roads`
is unchanged). Off, all ten test parcels returned byte-identical output (owner channel and anon, md5 per parcel equal
to the handoff's B1). On, through PostgREST as anon: every status 200, the existing keys byte-identical, no
`street_lines_error`; TIGER streets / rails: 1011 21st Ave N (487850) 14 / 1 (the Nashville & Eastern RR), 1023 21st
Ave N 12 / 1, 2400 W Heiman 16 / 9, 4701 Bowfield (682644) 16 / 0, 2700 Charlotte Ave (cold) 20 / 8; 92 to 215 ms a
call, up to 7 KB more. Error paths unchanged. Anon may call `fn_planner_street_lines` (null while off);
`transport_line_2274` still answers 401. Drift 0 after. The app does not read `mapped_streets` yet (ground mesh step 8).

## 2026-12-11: CAP-4 step 6, one call for a parcel open's light lookups (off)

Owner chose this item on 12-11. New functions only: `fn_parcel_open_bundle(p_ogc_fid, p_parts, p_radius_ft 500,
p_rules_product 'single_family', p_typology 'multifamily')` (security invoker, md5 `f64aa0bf8a94b12aa67580ffd5d41049`)
and the switch reader `fn_parcel_open_bundle_on()` (security definer, returns a boolean only, md5
`19f406f0ed6accd0fc9491c524465fae`). Switch: `training.ai_config` `parcel_open_bundle.on` false; session override
`parcel.open_bundle`. Release `parcel_open_bundle_off_2026-12-11`; drift 0 before and after. SQL:
`docs/handoff/2026-12-11/engine/eng-open-bundle/proposal.sql`.

It returns `parts` (frontage, buildability, permitted_uses, unit_caps, rules, neighbors, topo), each run exactly as the
app calls it today, plus `errors` and `ms`. Off, through PostgREST as anon: 200, `null`. On for one transaction as the
anon role (owner channel): 553450, 550510 and 553602, all seven parts equal (as JSON) to the separate calls, no errors,
107 to 290 ms for all seven. The on-path through PostgREST is not tested yet because it needs the switch on; nothing
calls the bundle until the app half (CURSOR_SCOPE Batch 38 item 61) lands.

## 2026-12-11: MF-2 engine half, the per-floor schedule of homes (off)

Owner yes (12-11) to the queue MF-2, MAX-6/MF-3, MF-1, NUM-10(c). New `fn_mf_floor_schedule(plan)` (md5
`797b8e40ef701ad460e538dc84a97f2b`) and the switch-guarded `fn_mf_attach_floor_schedule(plan)` (security definer, md5
`c3e8af3629c2bd863a85d4b2cf36806d`). `fn_generate_mf_site_plan_v2_app` returns its plan through the attacher on both
return paths (md5 `00928a6792ee28d42e2c5506f41c16d7` to `32d079220da35074dc0ccb31313ff825`). Switch
`mf_floor_schedule.on` false; session override `mf.floor_schedule`. Release `mf_floor_schedule_off_2026-12-11`; drift
0. SQL: `docs/handoff/2026-12-11/engine/eng-floor-schedule/proposal.sql`.

The app plan is not byte-stable run to run (two identical runs on 659461 differed in md5 at the same size and homes),
so "off is unchanged" was checked on the attacher: off, through PostgREST as anon, it returns its input unchanged
(200). On for one transaction, 468 Ponder Pl: 117 homes placed, capacity 111, 6 short, ground floor 1 lobby and 3
amenity homes (2,340 sq ft); 20.8 s, the same as the plan without it.

## 2026-12-11: MAX-6 / MF-3 engine half, rework-to-fit asked for instead of skipped (off)

`fn_mf_frontage_plan_fitted` md5 `c5c856aefba2c8e009970b2e12cb5d6f` to `c5d47dfaf1018b9f2cfd96de1826d613`: with
`mf_rework_pending.on` (or `mf.rework_pending` for a session) it returns `rework_to_fit.pending` with `target_homes`
where it used to say `skipped`, when the floors hold fewer homes than planned; with `mf.rework_force` on (set only by
the new function) its time check is 100 s and its redraw budget 40 s. New `fn_mf_rework_to_fit_app` (security definer,
never saves, md5 `549e47ff31b1aca790b4307ab7ed46b5`). Edge function `engine-long` v11 allows it (source
`supabase/functions/engine-long/index.ts`). Release `mf_rework_pending_off_2026-12-11`; drift 0. SQL:
`docs/handoff/2026-12-11/engine/eng-rework-pending/proposal.sql`.

On for one transaction, 468 Ponder Pl: pending, target 117, floors hold 113. The long-path redraw ran: the site is at its
buildable limit at these stories, the floors hold 113 of 117, and the plan keeps 117 homes. Through engine-long as anon:
the new entry 200 and "the rework switch is off" while off; without `p_rework` 400; the apartment entry still 200
(117 homes, 20.1 s).

## 2026-12-11: MF-1 engine half, squaring the podium ring (off)

New `fn_mf_square_ring_pass` (md5 `ad430b154de70fdec3cdfb7c33ac13f0`) and `fn_mf_square_ring` (two passes, md5
`18c64ea4240a158c1fec0fdf41ba5084`); `fn_generate_podium_site_plan` md5 `b6c452f06f275fcbb186dfbd83243125` to
`02e72a5dd05feaa619fb562f644e0cb1`, behind `mf_square_ring.on` false (session override `mf.square_ring`). Release
`mf_square_ring_off_2026-12-11`; drift 0. SQL: `docs/handoff/2026-12-11/engine/eng-square-ring/proposal.sql` (the
final form; it went on in two migrations, `mf_square_ring_off_2026_12_11` then `mf_square_ring_outward_off_2026_12_11`).

The first form snapped walls inward and cost homes on 1023 21st Ave N (280 to 273), so within the hour, with the switch
still off and nothing calling it, it was changed to snap outward, clip to the podium, and keep the squared ring only when
no floor is lost and the courtyard stays at least `court_min` across. Measured on the drafter alone, off against on:
1023 21st Ave N rejected by that guard (unchanged); 2700 Charlotte Ave squared, 409 to 411 homes, but the engine's floor
fit 462 to 430. Not switched on: the measure that matters is the app's module fit on a squared ring.

## 2026-12-11: NUM-10(c), the stormwater capacity fee from the plan's impervious area (off)

`fn_plan_proforma` md5 `4d1c1af54732982468d26ce8aa8ab663` to `be496e0f7da22433d0f73a4de243623d`: with
`proforma_impervious_fee.on` (session override `proforma.impervious_fee`) it passes `metrics.impervious_sf` to
`fn_dev_fees`, which prices `mws_sw_capacity` at $0.71 per sq ft (unverified in `cost.fee_schedule`). Release
`proforma_impervious_fee_off_2026-12-11`; drift 0. SQL: `docs/handoff/2026-12-11/engine/eng-stormwater-fee/proposal.sql`.
Off: a test plan for 1023 21st Ave N gives md5 `b7c6971cae351e1594796f4ff99eeb45` before and after; through PostgREST as
anon `fn_plan_financials_app` 200 and the fee still flagged. On for one transaction: the flag is gone and the cost
before land rises $70,123 (98,765 sq ft x $0.71).

### 2026-12-11 PR 553 review follow-up: PUBLIC execute revoked (MF-1 functions)

Migration `mf_square_ring_revoke_public_2026_12_11`: `revoke execute ... from public` on `fn_mf_square_ring_pass`, `fn_mf_square_ring` and `fn_generate_podium_site_plan`. anon, authenticated and service_role keep their explicit grants (checked in `pg_proc.proacl` after), so no caller changes and no function body changed (md5s as recorded above). `fn_generate_podium_site_plan` search_path ("public, extensions", no pg_temp) is left for the next time that function is patched, as the review asked.

### 2026-12-11 (evening) MF-4 engine half: garage counted from bays (off)

Files: `docs/handoff/2026-12-11/engine/eng-garage-bays/` (01 new function, 02 floor of 330 sq ft a stall, 03 podium patch).
Switch: `training.ai_config` `mf_garage_bays.on` false (opts: 9 x 18 ft stalls, 24 ft aisle, 10 ft rise at 12%, 24 ft
landings, 2 stairs + 1 elevator bank, `min_sf_per_stall` 330); `set_config('mf.garage_bays','on',true)` for one
transaction.

- `fn_mf_garage_bays(geometry, jsonb)` new, md5 `fc6d4295...`, security invoker, search_path pinned, PUBLIC revoked.
- `fn_generate_podium_site_plan` md5 `02e72a5d...` to `b278d875...`. When on, the garage level (`stalls_per_level`) is
  the bay count instead of plate / 370, and `parking.garage_bays` carries the count, losses, sq ft a stall and the flat
  number it replaced. Flag `garage_counted_from_bays_v1`.
- Off: 553602, 558613 and 659461 podium plans byte-identical before and after (md5 `6b43eba8`, `4b646dc5`, `42615958`).
  Anon through PostgREST: 200, same md5.
- On (one transaction): 1023 21st Ave N 202 -> 218 a level (343 sq ft a stall), 353 -> 381 stalls; 2700 Charlotte 216 ->
  243 (330), 378 -> 425; 468 Ponder 237 -> 265 (held to 330 from 310 bays), stalls stay 186 (the target). Homes
  unchanged on all three (UZO: parking does not limit homes). 330 to 870 ms a call.
- Release `mf_garage_bays_off_2026-12-11`. Drift 0.

### 2026-12-11 (evening) Garage-parking option in fn_max_buildout (off)

File: `docs/handoff/2026-12-11/engine/eng-garage-option/proposal.sql.txt`. Owner ruling 12-11: the engine keeps the
parking (supersedes `p487850-max/ENGINE.md` item 3) and returns the garage option so Compare options can price it.
Switch: `max_buildout_garage_option.on` false (`garage_sf_per_stall` 340); `set_config('mf.garage_option','on',true)`.

- `fn_max_buildout_attach_garage(jsonb, text)` new, md5 `05db1688...`, security definer, search_path pinned, PUBLIC
  revoked. `fn_max_buildout` md5 `26bb430a...` to `85692a82...` (one line: the attacher after the base call).
- Off: `fn_max_buildout` 487850, 553602, 659461 byte-identical (md5 `4324fdcf`, `c4c3a71a`, `9a4f3d28`); anon 200, same md5.
- Incident: the first version ran as the caller, and anon cannot read `training.ai_config`, so `fn_max_buildout` returned
  401 through PostgREST for about 22 s (22:59:09 to 22:59:31 UTC) until the attacher was made security definer.
- On, 1011 21st Ave N: `garage_parking_option` 240,240 GSF (FAR binds), 320 homes at 750 sq ft (410 stalls, 2 garage
  levels under a 72,072 sq ft plate), 274 at 875 (373 stalls, 2 levels), 154 at 1,550; surface maximum 108, so +212.
- Release `max_buildout_garage_option_off_2026-12-11`. Drift 0.

## 2026-12-11: GRD-6 engine half, townhome mews walks to every door (off)

New `fn_th_v3_walks` (md5 `c245ef77cbc2b7b30a30fc3ca6b7d252`) and its switch `fn_th_v3_walks_apply` (md5
`6cec91e98ac7081de3857af9bb9462b6`), both with EXECUTE revoked from public, anon and authenticated.
`fn_generate_th_site_plan_v3_app` md5 `36a7f49f280caaee0bc48db50143a990` to `28bfcb55c3377d802bd59d6741d16075` and
`fn_generate_th_site_plan_v3_app_opt` `f29ce0cb70d1cdd7d7637d59c8b17fdf` to `57087e1343bf7987a942b4e8e0fb05dd`
(anchored patch, md5 checked first), behind `th_walks.live` false (session override `th_walks.live`). Release
`th_walks_off_2026-12-11`; drift 0. SQL and measurements: `supabase/engine_snapshots/th_walks_2026-12-11.sql`.
Off, as anon with a 20 s limit: 468 Ponder app answer has no `walks`, 40 homes (unchanged). On for one transaction, as
anon: 2622 W Heiman 44 of 44 doors reach a hard surface, 4 of 4 mews walks tied, 0 garages facing no drive.
Tests: `select * from training.fn_test_th_walks()` 21 of 21 pass on 451 Ponder, 468 Ponder and 2622 W Heiman.
Note: release `max_buildout_garage_option_off_2026-12-11` (22:59 UTC, another session) captured an earlier draft of
`fn_th_v3_walks`; this release supersedes it.

### 2026-12-11 23:05 UTC: th_walks.live switched ON (owner decision)

Owner chose "Switch it on now" on the decision card. `training.ai_config th_walks.live` = true; no function changed
(drift 0, release `th_walks_off_2026-12-11` still current). Checked as anon with a 20 s limit and no session override:
451 Ponder app answer carries walks, 58 of 58 doors reach a hard surface, 0 garages facing no drive, 58 homes.
To switch off: `update training.ai_config set value = jsonb_set(value, '{live}', 'false') where key = 'th_walks';`

## 2026-12-11: LIVE-3 switched on (`sale_price_by_product.on`)

Owner yes to decision 8 (chat 2026-12-11): turn on sale comps by product. `dense_then_widen` left **false** (still open
in this file). No function body change: the 12-10 release already carried the behaviour behind the parameter.

**Before.** Drift empty. Config `on: false`, `dense_then_widen: false`. Bowfield (682644) blended: **$214** per sq ft,
42 sales (mixed product), gdv $22,187,434.

**After** (`update … jsonb_set(value, '{on}', 'true')` only). Config `on: true`, `dense_then_widen: false` unchanged.
Bowfield blended: **$170.09** per sq ft, **98** detached sales at 4 mi / 12 months, gdv $17,634,644; with the audit
home_mix, by-plan gdv $18,313,012 (six plan prices). 468 Ponder: $544,832 a home, 14 attached sales. Through PostgREST
as anon: `fn_new_home_comps` (product sfd) 200, 98 comps all `sfd`; `fn_plan_financials_app` with home_mix 200 and
`revenue.price_by_plan`. Release `sale_price_by_product_on_2026-12-11` = **86** (function-hash count); drift empty after.
Home counts are not read by this path (proposal risk 8b): no change to site-plan engines; `solver-floors` floors
unchanged by this switch.

### 2026-12-11 (late) Handoff C: court and floors so the drive meets the street (off)

Source: `docs/handoff/2026-12-11/engine/eng-court-floors/proposal.sql` at commit `3bf75291` on main, applied as one
migration (`eng_c_court_drive_tie_off_2026_12_11`): the migration fetched the file byte for byte (72,976 bytes, md5
`e1b1d10a...`), checked its md5 and ran it, so its own DO block ran too. Switch `training.ai_config mf_court_drive_tie.on`
false; `set_config('mf.court_drive_tie','on',true)` for one transaction.

- Before (tests.sql A1): every live md5 and anchor count as the handoff states; drift 0.
- After: `fn_mf_entry_grading_core` `fa4b8ef3...` -> `ff89248c...`; `fn_mf_apply_entry_grading` `66ae2059...` -> `c39a2993...`;
  new `fn_mf_court_drive_tie` `fb83e678...` (definer), `fn_mf_drive_ramp_grade` `e8392f4d...`, `fn_mf_grading_cost_prep`
  `f8e5920b...`, `fn_mf_grading_cost_eval` `9a279524...`, `fn_mf_court_drive_keeps` `a56a784d...` (the local md5s, the same
  on live's PostgreSQL 15); anon cannot execute the five new functions (direct PostgREST call 401).
- Off (B1): the gate on the four stored plans byte-identical before and after (660125 `5bd3506f`, 659461 `826fc90e`,
  659512 `12f371a1`, 667574 `9393cb68`); as anon (C2) 200, same md5; a fresh Mt View app plan as anon (C0/C1) 200,
  body md5 `83dd87ef` before and after.
- On (B2, one transaction): 5525 Mt View Rd stored plan `set`: court -8.5 ft, drive 20.1% -> 11.9%, floors 620.5 / 641.6
  -> 612.0 / 641.6 ft, 32 homes, non-unit 0, one `drive_ramp` terrace on Mount View Rd, estimate $110,680 -> $115,658,
  1 core call, **1,200 ms on live**. 468 Ponder `met_by_drive` (6.4%), 451 Ponder `met`, 2622 W Heiman `met_by_drive`
  (2.9%), all unchanged. B7: a second pass is reused (203 ms, same floors); a 4-story layout is searched again (1,879 ms).
- **Open, before it goes on: fresh app plans have no drive mouth.** On today's app plans (owner channel, switch on) 5525
  Mt View Rd, 468 Ponder and 1023 21st Ave N all return `no_street_mouth`: their access drives stop 3.0 ft inside the
  parcel line, and the mouth test needs a drive within 2 ft of it. The stored 12-09 plan the handoff tested reached the
  line. So switched on today, nothing moves on the live app path. The fix belongs to the handoff's authors (the mouth
  tolerance, or drives drawn to the line).
- Release `court_drive_tie_off_2026-12-11` (86). Drift 0.

### 2026-12-12 Change D: the building code counts the stories the plan draws (on)

Owner go-ahead 2026-12-12. Source: `docs/handoff/2026-12-11/engine/eng-building-code-stories/proposal.sql` at `a55fb871`
(md5 `c3d4a49c...`), fetched byte for byte and run by migration `mf_building_code_floors_off_2026_12_11`; its own DO block
checked the live md5 and ran its self-checks. Switched on by `mf_building_code_floors_on_2026_12_11`
(`mf_building_program.stories_from_floors` true; `set_config('mf.bc_floors','off',true)` overrides for one transaction).

- Before: drift 0; `fn_mf_building_code` `c54d5aac...`. After: `f6476c34cb2d226c85aaa629b615a0ef` (the handoff's local
  compile). Drift 0 after each step. Not covered by `fn_engine_drift`.
- C2: off gives the old building code byte for byte (`8da9e253...`); on gives the 487850 fixture 6 stories, 2 exit stairs,
  an elevator with 1 car and 11 homes a floor per building. C3 (55 stored `mf_max_gsf_v1` plans, 14 parcels): 199 buildings
  read as 1 story -> 0, exit stairs 0 -> 398, elevator buildings 0 -> 65, cars 0 -> 69, plans `ok` 35 -> 35, homes 8,270 -> 8,270.
- D1 as anon, off: 200, `8da9e253...`. E2 as anon, on, the browser path (`fn_engine_call`, 487850, the app's context):
  200, `mf_max_gsf_v1`, 127 homes, both buildings 6 floors and 6 coded stories, 2 stairs, an elevator, 1 car, 11 a floor;
  plan cars 2, `ok`, no issues. E3 cold path, 1000 21st Ave N (659626): 200, `podium_v1`, 226 homes, 5 stories coded 5,
  2 stairs, elevator, 0 wrong bars.
- Live site (build `a55fb87`), 1011 21st Ave N, Checks: "All 6 checks pass"; the "Engine code program" finding is gone.
  The test-fit sentence now says the plates draw 109 of 127 (was 121): the cores now take floor area. Count stays 127.
- Releases `mf_building_code_floors_off_2026-12-11`, `mf_building_code_floors_on_2026-12-11` (86).

### 2026-12-12 Change C: the drive mouth within 5 ft, then mf_court_drive_tie on

Owner go-ahead 2026-12-12 ("Make the drive reach the parcel line, or have C treat a drive end within about 5 ft of the
line as the mouth"). Chosen: the tolerance (`docs/handoff/2026-12-12/engine/eng-court-mouth/proposal.sql.txt`).

- `eng_c_court_mouth_tol_2026_12_12`: `fn_mf_court_drive_tie` `fb83e678...` -> `c67bad3e7035d6752426a6776942011a`; the
  fixed 2 ft in the mouth test became `mf_court_drive_tie.mouth_tol_ft` (absent = 2). Still definer; anon cannot execute it.
  `eng_c_court_mouth_tol_5ft_2026_12_12` set it to 5. Off: the four stored plans byte-identical (`5bd3506f`, `826fc90e`,
  `12f371a1`, `9393cb68`).
- On for one transaction, stored plans: Mt View `set`, 20.2% -> 11.9%, court -8.5 ft, floors 612.0 / 641.6 ft, 32 homes;
  468 Ponder `met_by_drive` 6.4%; 451 Ponder `met`; 2622 W Heiman `met_by_drive` 2.9%, unchanged.
- On, fresh app plans (owner channel, app context): Mt View (today one 3-story building, `seed_v2`) `set`, drive
  15.5% -> 10.6%, court -4.5 ft, pad 620.1 -> 615.6 ft, 32 homes; 468 Ponder `met_by_drive` (3.9%), 134 homes, plan
  identical to off apart from `court_drive_tie`; 2622 W Heiman `met_by_drive` (2.9%), 129, identical; 1023 21st Ave N
  `met_by_drive` (1.2%), 252, identical. No plan returned `no_street_mouth`.
- `mf_court_drive_tie_on_2026_12_12` turned it on. As anon through `fn_engine_call`, Mt View: 200, `set`, drive
  17.4% -> 11.5%, court -5.5 ft, pad 616.2 ft, one `drive_ramp` terrace on Mount View Rd (93.8 ft), 32 homes, 705 ms in
  the gate. (App plans are not byte-stable between calls; the stored 2-building plan gives the handoff's 20.1 -> 11.9.)
- Release `mf_court_drive_tie_on_2026-12-12` (86). Drift 0.
