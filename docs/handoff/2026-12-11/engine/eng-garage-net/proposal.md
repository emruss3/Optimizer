# Engine change A: the garage budget without a negative line

Owner, 2026-12-11, on the live budget line "Garage inside the building rate, taken out ... 306,033 GSF −$45.11
−$13,805,149": "Why would we ever have negative costs?"

Status: proposal only. Nothing was applied, created or changed on the live database. Every figure below is from
read-only calls on 2026-12-11 (owner channel). Files: `proposal.sql` (the migration), `tests.sql` (the calls, with the
values before), this document.

## Short answer

- The negative line is a credit against the building line. The podium rate ($277.28 per GSF, from DELUX) already
  carries DELUX's garage; once each garage level is priced on its own line, the engine takes $45.11 per GSF back out on
  a separate line (release `proforma_garage_delux_2026-12-11`). Its dollars are right; showing it as a negative cost is
  not.
- The change folds it into the building line: on 1023 21st Ave N the building line becomes 306,033 GSF × $196.82 =
  $60,232,356 (was $241.93 and $74,037,505, plus the −$13,805,149 line). The label is "Building hard cost, garage priced
  by level below (vertical; sitework priced separately)", the same text the app's fold helper prints (branch `garage-net`, commit 1f6f58a4, not yet on `main` or live). No budget
  line is negative, and every total is the same to the cent: the patch moves dollars between two lines and does not
  touch the running hard cost.
- It sits behind `training.ai_config` `mf_garage_cost.fold_credit` (false as delivered). With it off the function
  returns the same bytes as today. The migration checks itself on the 553602 request and undoes itself if anything moves.
- When it flips, the app needs no change: its fold helper (branch `garage-net`) finds no negative line and returns the
  budget as given, and `main`'s `costLedger.ts` without the helper files the folded line as the building line by its
  label and input. The flip and the `garage-net` merge can land in either order.
- I found two other ways a budget line can go negative today, both from browser input that is out of range, not from a
  credit (section 4). They are not part of this change.

## Corrections and surprises, first

1. **`fn_engine_drift` does not watch the pro forma.** It covers `fn_sf_v1_*`, `fn_th_v3_*` and eleven named functions (site inputs, parcel access, the multifamily site generator, the site priors and replay).
   `training.engine_function_hash` has no row for `fn_plan_proforma` or `fn_plan_financials`. The md5 check in the DO
   block is the only guard against an edit made between this reading and the apply.
2. **The live md5 is the one release 84 left**: `7dbf7bbd8127311b33351b137a74a39a` (35,193 characters). Drift is empty.
   The last recorded release is `proforma_garage_delux_2026-12-11`.
3. **Something else reads `budget[0]`.** `fn_mf_money_v2` reads `budget[0].rate` as "hard_cost_psf". It is not affected:
   it sends a plan with only GSF and homes, so no garage level is drawn and there is nothing to fold. After the flip,
   `budget[0].rate` on a podium plan with a garage is the net rate ($196.82 or $232.17), not the podium rate. The
   gross rate stays on the line as `gross_rate` (owner channel).
4. **Townhome and subdivision pro formas are not separate functions.** On live they are the non-multifamily branch of
   `fn_plan_proforma` (products `th` and `sfd`). No other function returns budget lines (searched every schema for
   functions that build `'line'` and `'amount'` objects: `fn_plan_proforma`, `fn_site_cost`, `fn_dev_fees`,
   `fn_plan_financials_app` (pass-through), `fn_mf_operations`, `fn_mf_budget_template`, `cost.fn_mf_other_income`,
   `cost.fn_mf_payroll`).
5. **One process slip.** To record the md5s for B2 and B3 I sent two heavy reads against live at the same time. Both
   were reads and both returned normally. The rule is one at a time; the tests in `tests.sql` are written as single
   calls.

## 1. What the live engine returns today

Through `fn_plan_financials_app` (the browser's function), owner channel, 2026-12-11. These match the expected figures
in the brief to the dollar.

| Plan | Homes | Total uses | Budget lines sum | Hard cost | Building (uses) | The negative line |
|---|---|---|---|---|---|---|
| 553602, the app's request (tie-out fixture) | 349 | $140,299,393 | $133,444,877 | $85,543,864 | $75,351,074 | line 23, 306,033 GSF × −$45.11 = −$13,805,149 |
| 553602, the engine's stored plan (all in) | 349 | $138,798,849 | $131,978,134 | $84,354,249 | $84,354,248 | line 4, −$13,805,149 |
| 558613, stored plan, cold path (all in) | 515 | $189,703,929 | $175,573,321 | $118,013,184 | $118,013,184 | line 4, 446,956 GSF × −$45.11 = −$20,162,185 |

On the app request, building uses $75,351,074 = building line $74,037,505 + P1 $7,152,837 + B1 $7,965,881 − $13,805,149.
`fn_plan_financials` builds `uses.building` by adding the amounts of every line whose input is `hard_cost_psf`,
`hard_cost_psf x vertical_share`, `elevator_cars`, `garage_above_psf`, `garage_below_psf` or `garage_in_building_rate`,
so moving the credit's dollars into the building line keeps the building figure exact.

The tie-out request (the one recorded with release 84; 310 drawn homes, 306,033 GSF,
P1 and B1 each 74,797 sq ft, 157 and 196 stalls, 10 ft level height) is written out in full in `tests.sql` B1.

## 2. The change

One migration (`proposal.sql`): a DO block that patches `public.fn_plan_proforma(integer,jsonb,jsonb)` at two anchors,
then one update to the configuration row.

| Anchor | Where (live source, md5 7dbf7bbd…) | Occurrences | Replaced by |
|---|---|---|---|
| a0 `g_dig numeric; g_cr numeric;` | declarations, line 28 | 1 | the same plus `g_fold boolean; g_b jsonb;` |
| a1 the two lines that append "Garage inside the building rate, taken out …" with `'rate', -round(g_cr, 2), 'amount', -round(gsf * g_cr)` | garage block, lines 162 to 163 | 1 | the fold (below), with the original append kept as the else branch |

The DO block also refuses to run if the md5 is not `7dbf7bbd8127311b33351b137a74a39a` or if `fold_credit` or
`garage_fold` already occur in the source.

What the replacement does, only where the take-out is emitted today (podium product, every garage level priced,
`building_rate_garage_psf_gsf` loaded, garage area above zero):

- Switch: `mf_garage_cost.fold_credit` (absent or false = off), or `set_config('mf.garage_fold', 'on' | 'off', true)`
  for one transaction (tests).
- When on, and `budget[0]` is the building line (input `hard_cost_psf x vertical_share` or `hard_cost_psf`) and it
  stays at zero or above after the credit, `budget[0]` becomes:

  | Key | Site priced from the plan | All in |
  |---|---|---|
  | `line` | Building hard cost, garage priced by level below (vertical; sitework priced separately) | Hard cost (GC contract, all in), garage priced by level below |
  | `rate` | 241.93 − 45.11 = 196.82 | 277.28 − 45.11 = 232.17 |
  | `amount` | old amount − round(GSF × 45.11) | same |
  | `input` | unchanged | unchanged |
  | new: `gross_rate`, `gross_amount`, `garage_taken_out` {qty, qty_unit, rate, amount, source}, `note` | | |

  The note reads: "DELUX's garage ($45.11 per GSF) is taken out of the podium building rate ($241.93 per GSF), and each
  garage level is priced by its area on its own line, so the garage is counted once." A flag
  `structured_parking_credit_folded: the building line is at 196.82 per GSF, the podium building rate 241.93 less 45.11
  per GSF of DELUX's garage (13,805,149 taken out); …` is added. The existing flag
  `structured_parking_out_of_building_rate` is unchanged.
- The line `hard := hard - gsf * g_cr;` right after the anchor is not touched, so hard cost, developer fee, soft costs,
  financing, permit fees (they are priced on hard cost), total cost, and everything `fn_plan_financials` derives are the
  same to the cent. The folded amount is the old building amount minus the old credit amount, both already rounded, so
  the sum of budget amounts is the same to the cent too.
- When it cannot fold (no building line first, or the credit would take it below zero), the take-out is emitted as
  today with the flag `structured_parking_credit_not_folded`. That cannot happen with today's rates: the building rate
  is 5.4 times the credit on the vertical path and 6.1 times on the all-in path.

Emulated on today's output with the patch's own expressions (tests.sql B4, the 553602 request through
`fn_plan_proforma` directly): budget sum $133,334,627 before and after, 39 lines to 38, no negative line, building line
306,033 GSF × $196.82 = $60,232,356.

The configuration update adds `"fold_credit": false` to `mf_garage_cost` and appends one sentence to its `source`.

### The self-check inside the migration

The DO block prices the 553602 app request through `fn_plan_proforma` before the patch, then after it with the switch
forced off and forced on, all in one transaction. It raises, and the whole migration rolls back, unless: off is
identical to before; on has the same `hard_cost`, `cost_ex_land`, `total_cost` and sum of budget amounts, no negative
amount, one line fewer, and `budget[0]` equal to the old building amount less the credit. This matters because
`fn_plan_financials` passes a pro forma error through as "not available", which the app would show as missing
financials, not as an error.

## 3. What the app must do when the switch flips

Nothing has to change for the app to keep working, either way.

- `foldBudgetCredits` (`src/features/site-plan/finance/budgetCredits.ts`, branch `garage-net`) finds no negative line and
  returns the budget as given: `folded` and `unmatched` empty, no `issues`. The labels it would have printed are the
  labels the engine now sends, and the rate it computed ($60,232,356 / 306,033 = $196.8166) prints as $196.82, as the
  engine sends.
- `costLedger.ts` files the folded line by its label and input: "Building hard cost…" with input
  `hard_cost_psf x vertical_share` is the vertical building line; "Hard cost (GC contract, all in), …" with input
  `hard_cost_psf` is the all-in line. Neither input is in `GARAGE_INPUTS`, so it is not mistaken for a garage line.
- `garagePricing` (`api/parkingRecord.ts`) reads only the "Structured parking, level …" lines and the
  `structured_parking_unpriced` flag; both are unchanged.
- `lpInstitutional.ts` takes the first GSF line as the hard-cost line: it is the building line at the net rate either
  way.
- Keep the helper. After the flip it is a no-op on the garage, and it still catches any other negative line and lists
  it as budget evidence to verify (section 4 lists the ways one can appear).
- After the flip, re-record `src/features/site-plan/tieout/__fixtures__/pricedAnswer553602.ts` from the browser path:
  38 lines, the folded building line, the same `uses`. Until then the fixture still carries the old three-line form and
  the tie-out tests still pass, because the helper folds it to the same result.
- The note and the `garage_taken_out` detail do not reach the browser: `fn_plan_financials_app` ships only `line`,
  `qty`, `qty_unit`, `rate`, `amount` and `input` for each line. The flag does reach it. If the page should print the
  note from the engine rather than its own wording, `fn_plan_financials_app` needs `'note', l->'note'` added to its
  budget object; that is a separate, small change to a function the browser calls, and it is not in this migration.

## 4. Every place a budget line can be negative

Read from the live source of every function that returns budget lines (line numbers are in `fn_plan_proforma` md5
`7dbf7bbd…`). "Browser" means reachable through `fn_plan_financials_app` as anon, which passes no `overrides`,
`land_price` or `home_sf` options, only the plan.

| # | Function, line | Budget line | Can it be negative? When | From the browser? | A credit against another line? |
|---|---|---|---|---|---|
| 1 | `fn_plan_proforma` 162 | Garage inside the building rate, taken out | **Always, when emitted**: podium product, every garage level priced, `building_rate_garage_psf_gsf` loaded. On live on every podium and wrap plan with a garage since 2026-12-11 | Yes | **Yes, against the building line (budget[0]).** This change folds it |
| 2 | 82 | Building hard cost (vertical; sitework priced separately) | Only with a negative caller override of `hard_cost_psf` or `vertical_share` | No | No |
| 3 | 89 | Hard cost (GC contract, all in) | Only with a negative caller override of `hard_cost_psf` | No | No |
| 4 | 92 | Retaining wall (CIP construction) | No: only when face area > 0, rate from the cost set | | |
| 5 | 98 | Elevators (garden rate has none) | No: only when cars > 0 | | |
| 6 | 145, 148 | Structured parking, level …: inside the building rate / no rate loaded | No: amount 0 by design (shown, not priced) | | |
| 7 | 152 | Structured parking, level … | Only with a negative caller override of `garage_above_psf` or `garage_below_psf`; areas and stalls are clamped at 0 (line 129) | No | No |
| 8 | 187, 196 | Earthwork excavation (basement …), Export surplus (basement spoil …) | No: only when the volume > 0 | | |
| 9 | 214 | Developer fee (multifamily) | Only if hard cost is below zero, which needs rows 2, 3 or 7 | No | No |
| 10 | 234, 237 | Sitework (per lot), Retaining wall | No | | |
| 11 | 246 to 249 | Earthwork excavation (cut, …), townhome and subdivision plans priced per lot with `cut_and_borrow` | **Yes, when the plan sends `metrics.earthwork_cut_cy` below zero**: the value is not clamped (the multifamily path through `fn_site_cost` is guarded by `ew_cut > 0`). The import line (269) is then overstated by the same volume | **Yes** (a plan with `earthwork_cy` > 0 and no pavement, so `fn_site_cost` is not used) | No, a defect: out-of-range input |
| 12 | 257, 269, 276 | Export surplus, Import fill (borrow), Earthwork (cut/fill model) | No: each only when its quantity > 0 | | |
| 13 | 282 | Vertical construction (townhome and subdivision) | **Yes, when the home size is below zero**: `home_sf` comes from the plan's `home_sf` (through `fn_plan_takeoff`) or the caller, and only a null is checked | **Yes** (`home_sf` in the plan) | No, a defect: out-of-range input |
| 14 | 283 | GC fee | No: only when homes > 0 | | |
| 15 | 288, 289 | Soft costs and design, Financing | Only if hard cost is below zero (as row 9) | Through rows 11 and 13 | No |
| 16 | 322 | Land | Only with a negative caller `land_price` (`fn_plan_land_residual` passes 0 or more); comps and county values are not negative (0 parcels with a negative appraised value) | No | No |
| 17 | `fn_site_cost` | 25 takeoff lines, earthwork, borrow, export | No: every line requires quantity > 0; no cost input is negative (0 in `cost.v_uw_input`) | | |
| 18 | `fn_dev_fees` | permit and capacity fees | No: a line is added only when its amount > 0 | | |
| 19 | `fn_plan_financials`, `_app` | (no lines of their own; they return the pro forma's budget) | Only what the pro forma returns | | |
| 20 | `fn_mf_budget_template` | DELUX actual cost lines | No today: no DELUX site, vertical or markup line is negative | | |
| 21 | `fn_mf_operations` (operating statement, not the development budget) | Vacancy loss; Credit loss and bad debt | **Always negative, by design** | Yes (`operations.revenue`) | **Yes, deductions from gross potential rent.** Not budget lines; not changed |

The only negative line a correct plan produces in the development budget is row 1. Rows 11 and 13 need a plan that
sends a negative quantity; a later change can clamp `ew_cut`, `ew_fill` and `home_sf` at zero the way the garage block
clamps its inputs (line 129). That change is not in this proposal.

## 5. Tests and release

`tests.sql`:

- A: fingerprint and anchors, drift, grants, who reads `budget[0]` (free).
- B: the three plans before, with the md5 of `uses`, `budget` and `returns` for each (values recorded), and the fold
  emulated on today's output (B4).
- C: after the apply, owner channel: switch off gives the same bytes (all md5s equal); switch on for one call gives the
  same totals, `uses` md5 and `returns` md5, no negative line, one line fewer, the building line at $196.82 (app
  request) or $232.17 (stored plans).
- D: through PostgREST as anon with the switch still off: HTTP 200 and the B values.
- E: after the flip, through PostgREST as anon including the cold path (558613): the C values; then the live site,
  Financials tab of 1023 21st Ave N.

Expected after the flip, as anon:

| Plan | Homes | Total uses | Budget | Hard cost | Building | Lines | Building line |
|---|---|---|---|---|---|---|---|
| 553602 app request | 349 | $140,299,393 | $133,444,877 | $85,543,864 | $75,351,074 | 38 | 306,033 GSF × $196.82 = $60,232,356 |
| 553602 stored | 349 | $138,798,849 | $131,978,134 | $84,354,249 | $84,354,248 | 17 | 306,033 GSF × $232.17 = $71,051,590 |
| 558613 stored (cold) | 515 | $189,703,929 | $175,573,321 | $118,013,184 | $118,013,184 | 17 | 446,956 GSF × $232.17 = $103,769,642 |

Release steps (skill `optimizer-engine-work` section 5):

1. Before: `select * from training.fn_engine_drift();` empty, and the A1 md5 is `7dbf7bbd8127311b33351b137a74a39a`.
2. `apply_migration` `proforma_garage_fold_off_2026_12_11` with `proposal.sql` (it raises a notice with the new md5).
3. `select training.fn_engine_record_release('proforma_garage_fold_off_2026-12-11');` then, in a separate call,
   `fn_engine_drift()` empty. It will stay empty whatever happens to `fn_plan_proforma`, so also record the new md5.
4. `tests.sql` C and D. If they pass, `apply_migration` `mf_garage_fold_on_2026_12_11` (the one-line update in
   `proposal.sql`), record `proforma_garage_fold_on_2026-12-11`, run E.
5. Export the new source (`pg_get_functiondef`) next to this file as `fn_plan_proforma_<md5>.sql`, add a row to the
   releases record, and update the ledger row for this item. The item is done when it is on live and seen on the
   Financials tab.

Undo: set `fold_credit` back to false. The function then returns exactly what it returns today.

## Open

- Whether the app should show the engine's note (needs `note` added to `fn_plan_financials_app`'s budget object).
- Rows 11 and 13 of section 4: clamp out-of-range plan quantities in the townhome and subdivision branch.
- `fn_engine_drift` does not cover the pro forma, the financials or the multifamily functions. Adding them to its list
  would make the md5 guard unnecessary for future changes; that is its own change.
