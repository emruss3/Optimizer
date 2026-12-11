# MAX-2: parking limits homes only where the code requires parking

Date: 2026-12-10. Read-only work on the live project; nothing was applied, created or changed there.
Files: `proposal.sql` (the change), `tests.sql` (the calls and the values before), this document.

## Short answer

- 1023 21st Ave N draws 310 homes because `public.fn_mf_unit_mix` divides a stall figure of 388.5 by the market
  stalls per home of the mix it picks (1.2524). Take the stall figure out and the same call returns 349.
- The brief is right about the function and wrong on three details:
  1. **The 388.5 is not the plan's parking.** The plan draws 353 stalls. The figure is
     `greatest(353, 280 generator homes × 1.3875)`, the generator's own home count times the market default ratio.
     The page's "353 modeled" is a different number from the one that binds.
  2. **The parking code plays no part today.** `training.ai_config` `parking_code.live` is `false`, so
     `fn_parking_code(553602)` returns null and every ratio is the plain market ratio from `public.unit_spec`
     (studio 1, one-bedroom 1.25, two-bedroom 1.5, three-bedroom 1.75). Nothing is "raised to the minimum" or "held
     under the maximum" at present.
  3. **Turning the parking code on would not fix it.** In the overlay the code entry is minimum 0, maximum 1 / 1 / 1.5 /
     1.5. `fn_parking_code_type_ratio` returns `least(max, greatest(min, market))`, which is still 1 / 1 / 1.5 / 1.5, so
     parking would still cap homes where the code requires none.
- The proposed change is one parameter, one small new function and four edits in `fn_mf_unit_mix`. It is off as
  delivered.
- Measured on the 58-parcel multifamily cohort's stored plans: 14 parcels change, all in the Urban Zoning Overlay,
  1,349 to 2,029 homes (+680). No parcel loses homes. The townhome cohort does not change.

## 1. Where the 310 comes from

Path on the site engine: `fn_generate_mf_site_plan_v2_app` → `fn_mf_unit_program_feedback` → `fn_mf_apply_unit_mix` →
`fn_mf_unit_mix`. The plan drawn is `podium_v1`: 306,033 gross sq ft, 6 stories (5 over 1), 280 generator homes, 353
stalls (151 at grade, 202 on one level below). The generator itself records `stalls_required 0`, "Urban Zoning Overlay:
no minimum", and the flag `parking_below_market_ratio_no_legal_minimum_uzo`. The unit program then ignores that.

Inside `fn_mf_unit_mix`:

| Step | Value | Source |
|---|---|---|
| Net area | (306,033 − 598) × 0.85 = 259,620 sq ft | measured (`net_sf`) |
| Market default ratio `def_pr` | 0.10×1 + 0.40×1.25 + 0.35×1.5 + 0.15×1.75 = 1.3875 stalls a home | `public.unit_spec`, read |
| Stall figure `park` | greatest(353, 280 × 1.3875) = 388.5, reported as `parking_stalls_basis` 389 | measured |
| Mix picked | 65 studio, 180 one-bedroom, 62 two-bedroom, 3 three-bedroom; 1.2524 stalls a home, 748 net sq ft | measured |
| Parking allows | floor(388.5 ÷ 1.2524) = 310 | arithmetic on the measured values |
| Building area alone | 349 homes at 744 net sq ft (73 / 207 / 66 / 3) | measured (same call without stalls) |
| Legal unit cap | none on this parcel (`max_units` null, source "missing") | read from the current context snapshot |
| Returned | 310, `binding: "parking"` | measured |

What the parking code returns for this parcel: `public.fn_parking_code(553602, 'multifamily')` = **null** (the key is
not live). The parcel is base district MUG, inside the Urban Zoning Overlay (the only overlay it intersects). The code
entry held in `parking_code` for that overlay is minimum 0 for every home type, maximum 1 / 1 / 1.5 / 1.5, source
"17.20.040.G: no parking required within the UZO".

The pro forma reaches the same function through `fn_plan_financials`. The app sends no stalls, so `park` is null and
the count is the building-area count, 349. Both numbers come from one function with and without one input.

Queries (all in `tests.sql`): section A reproduces 310 and 349 (0.078 s a call); section C gives the code status;
section E the configuration.

## 2. What limits what today

`fn_mf_unit_mix` takes, over every mix inside the rent comps' share range, the least of:

1. building area: net area ÷ average net sq ft of the mix;
2. the legal unit cap, when the context has one;
3. parking: `greatest(stalls drawn, generator homes × market default ratio)` ÷ market stalls a home of the mix, whenever
   the plan carries any stalls.

The third applies on every parcel, whatever the code says. Because it uses the generator's home count when that
is larger than the stalls drawn, it also acts where little parking is drawn at all: on 408219 the plan has 19 stalls,
the figure is 69, and the count is 56 where the building area holds 105.

## 3. The change

`proposal.sql`, three parts:

1. **Parameter** `training.ai_config` key `mf_parking_binds`, value `{"only_where_required": false, "report": false}`.
   Session overrides for testing one call: `mf.parking_binds` = `required_only` | `always`, and
   `mf.parking_binds_report` = `on` | `off`.
2. **New function** `public.fn_parking_required(ogc_fid, typology)`: does the code require parking here? It reads the
   code entries already stored in `parking_code` (the overlay and district lists) without depending on that key's
   `live` switch. Returns `required: false` in an overlay whose minimum is 0 for every home type or in a district
   listed as none required (DTC); `true` where the jurisdiction's base table sets a minimum; `null` where there is no
   entry. No overlay or district name is written in the function; like `fn_parking_code` it falls back to the
   Nashville entries when a parcel's zoning row has no municipality name.
3. **Four edits in `fn_mf_unit_mix`** (DO block, each anchor checked to occur exactly once, refuses a second run):
   - declarations;
   - after the stall figure is computed: when the switch is on, `required` is false and the objective is most homes
     (`fn_mf_objective() = 'units'`, the live setting), the figure is set aside and does not enter the least();
   - after the mix is chosen: when the report is on, or parking was set aside, one more pass over the same mixes gives
     the most homes with each limit lifted;
   - the result gains a `limits` object.

`limits` as returned on 553602 with the switch on (local run of the patched live source with the live inputs):

```
"limits": {"homes": 349, "binding": "building area",
  "homes_on_building_area_alone": 349, "homes_without_parking_limit": 349,
  "parking": {"limits_homes": false, "code_requires_parking": false,
    "basis": "the code requires no parking here; stalls do not limit homes",
    "code": {"overlay": "Urban Zoning Overlay", "district": "MUG", "source": "17.20.040.G ..."},
    "stalls_drawn": 353, "stalls_basis": 389,
    "homes_if_parking_limited": 310, "homes_kept_by_not_limiting": 39}}
```

With the switch off and the report on, the count stays 310 and the object reads `binding: "parking"`,
`binding_limit_costs_homes: 39`, `parking.basis: "market parking target; the code requires no parking here"`. Where the
legal cap binds it reports the homes the cap costs (`homes_without_legal_unit_cap` − homes).

Why this is the smallest change that works:

- One function decides the count for the site engine (`fn_mf_unit_program_feedback`, `fn_mf_floor_fit_program`) and
  the pro forma (`fn_plan_financials`). Changing it there moves all three together; `limits` rides in
  `metrics.unit_program`, which those callers already pass through. No caller is edited.
- `fn_parking_code` could not be reused: it returns null until `parking_code.live` is on, and turning that on changes
  other things (stall maximums, the drafter's ratios) that are a separate decision.
- Where the code is unknown the behaviour is today's. Only a known "none required" lifts the limit.
- `fn_mf_apply_parking_field` and its cores are not touched.

What it deliberately does not do: where the code does require parking (outside the overlay), the count still uses the
market ratio by home type, not the code's own minimum. The code minimums are stored (`base_min_by_type_off`: 1 / 1 / 2
/ 2.5) but the owner's 12-10 instruction is to apply the code only inside the overlay for now. Under the strict
reading of "required parking may cap, a market target may not", that is a second step; see section 6.

## 4. What changes on other parcels

**Multifamily cohort** (the 58 parcels of stored run `bp3_1209` in `training.mf_bldg_scale_run`, drawn 2026-12-09 by
`fn_generate_mf_site_plan_v2_app`). 52 have a plan with a unit program; 6 stored `planner_context_required`. For each
I put the stored plan back to what the unit program saw and called the live `fn_mf_unit_mix` twice: as today, and
without the stalls (which is exactly what the patched function computes when it sets parking aside). "Today"
reproduced the stored home count on 52 of 52. Measured:

| fid | District | Plan type | Stalls | Homes today | Homes after | Gain | Stalls a home after |
|---|---|---|---|---|---|---|---|
| 408219 | MUG-A | seed_v2 | 19 | 56 | 105 | +49 | 0.18 |
| 408769 | MUL-A | seed_v2 | 20 | 16 | 25 | +9 | 0.80 |
| 409518 | MUI-A | seed_v2 | 37 | 41 | 77 | +36 | 0.48 |
| 410796 | ORI | seed_v2 | 33 | 32 | 59 | +27 | 0.56 |
| 411573 | MUG | seed_v2 | 23 | 24 | 44 | +20 | 0.52 |
| 469303 | MUG-A | wrap_v1 | 231 | 188 | 268 | +80 | 0.86 |
| 487850 | MUG | wrap_v1 | 137 | 109 | 155 | +46 | 0.88 |
| 488614 | MUG | wrap_v1 | 369 | 297 | 418 | +121 | 0.88 |
| 558613 | MUI | wrap_v1 | 277 | 222 | 310 | +88 | 0.89 |
| 664082 | MUG-A | seed_v2 | 25 | 26 | 48 | +22 | 0.52 |
| 668663 | ORI | seed_v2 | 68 | 55 | 81 | +26 | 0.84 |
| 669046 | RM40 | seed_v2 | 99 | 77 | 94 | +17 | 1.05 |
| 691527 | MUG-A | seed_v2 | 98 | 123 | 220 | +97 | 0.45 |
| 696187 | MUG | seed_v2 | 102 | 83 | 125 | +42 | 0.82 |
| **14 parcels** | | | | **1,349** | **2,029** | **+680** | |

All 14 are inside the Urban Zoning Overlay. On 669046 the legal unit cap (94) becomes the limit. The other 38 plans do
not change: 23 more overlay parcels are already limited by building area or the legal cap, and 15 are outside the
overlay.

Outside the overlay two parcels are parking-bound and stay as they are, because the code requires parking there:
659493 (MUG, 459 homes; 476 without the limit) and 659499 (MUG-A, 46; 49 without).

Not in the cohort: 553602 itself, 310 → 349 (+39), 353 stalls, 1.01 stalls a home after.

**Townhome cohort** (`training.th_v3_cohort`, 50 parcels): no change. `fn_mf_unit_mix` returns null for a product that
is not multifamily, and no townhome function calls it (checked by searching every function body for its callers). One
of the 50 lies in the overlay; it does not matter.

**Estimates, not measured:**

- The table is the unit program's count on plans drawn yesterday. It is not a fresh end-to-end run. With the switch on,
  `fn_mf_units_first_pick` compares schemes on this same count, so the engine may pick a different scheme on some of
  these parcels and the final homes may differ from the table in either direction. I expect the same 14 parcels to
  gain and the total to be near the table's, but that is an estimate until the cohort is re-run (section D of
  `tests.sql`); the test there is that no parcel ends below today's count.
- Whether the drawn floor plates hold the added homes is MAX-3 (310 drawn against 78 shown to fit today). This change
  does not improve or worsen that ratio; it raises the number the plates are asked to hold.
- Cost of the extra work per call when on: one parcel lookup against 7 overlay rows (0.0055 s a parcel, measured as
  111 parcels in 0.61 s) plus one more pass over at most a few hundred mixes (not timed on live; under 0.01 s is an
  estimate). Off, the only added work is one read of the parameter row by its key on each call.

## 5. Tests done

- Live, read-only: sections A, B, C, E and F of `tests.sql`, values recorded there. 106 calls of
  `fn_mf_unit_mix` in total (0.078 s each measured on 553602; about 8 s of one core, estimated). No plan was generated
  and no heavy engine call was made.
- Local scratch database (PostgreSQL 16, removed afterwards): the live source of `fn_mf_unit_mix` loaded unchanged,
  with the live rent comps and assumptions for 553602. It returned the live answer exactly (310, NOI $6,692,941).
  `proposal.sql` was then applied to it:
  - switch off, report off: output identical to before the patch (compared as whole JSON);
  - switch on by session setting and by the parameter: 349, building area, `limits` as shown above;
  - parameter on, session `always`: 310 again;
  - `required: true` and `required: null`: 310, parking still limits, reported with its basis;
  - a legal cap of 300: 300, `binding_limit_costs_homes` 49;
  - no stalls sent (the pro forma path): 349, unchanged;
  - a drawn mix held (`metrics.unit_mix_drawn`): unchanged, no `limits` key;
  - applying twice: refused with "not patched twice".
  The local run could not execute `fn_parking_required` itself (no PostGIS there); its body was run on live as a plain
  query over 111 parcels instead (section C).
- Not done: a fresh cohort run with the switch on (section D of `tests.sql`). It writes to a run table and costs one
  whole plan per parcel, so it belongs to the main session after applying.

## 6. Risks and open points

1. **Plans with very little parking will now carry many more homes.** 408219 would show 105 homes on 19 stalls. That
   is legal in the overlay and is what the owner's rule says, but it is a large visible change and the lender's or the
   market's view of parking is then nowhere in the count. `limits.parking` reports stalls drawn against the market
   figure so the page can say it. Suggest the owner sees the table in section 4 before the switch goes on.
2. **Scheme choice shifts in the overlay.** With parking no longer limiting, schemes with the most floor area win the
   homes comparison even with few stalls. Needs the cohort run (layout-rule fails must not rise).
3. **The surface parking function (another session).** `fn_mf_apply_parking_field_core*` calls
   `fn_mf_unit_program_feedback` to size its stall target and has a comment relying on "the pro forma counts at least
   the plan's homes at the default parking ratio". With the switch on in the overlay the home count no longer depends
   on stalls, so its trim cannot cut homes; but its stall target grows with the homes. That session should check the
   interaction before the switch goes on. No change to its function is proposed.
4. **A second place still caps homes on market parking, not covered here.** The frontage drafter sizes the building to
   the homes its stalls carry (`fn_mf_units_for_program` through `fn_parking_ratio_for_unit_gsf`, market ratios while
   `parking_code` is off). On surface-parked overlay parcels the building is therefore already small when the unit
   program sees it, and this change gains nothing there (the 23 unchanged overlay parcels include these; 659461, 468
   Ponder Pl, draws 101 to 117 against a legal cap of 134). That is generator work, larger than this item.
5. **Outside the overlay the limit is still a market ratio standing in for the code minimum.** For the default mix
   the market figure is 1.39 stalls a home and the stored code minimum 1.58 (computed from the two stored tables), so
   today's count is looser than the code there, not tighter. Moving to the code's own minimum would lower counts on
   some parcels and needs the owner's decision; it is not in this change.
6. **`parking_code.live` later.** If that key is turned on, `fn_parking_code` and `fn_parking_required` read the same
   entries and agree. If the base table is ever moved from `base_min_by_type_off` to `min_by_type`, the new function
   reads either.
7. **One overlay per parcel.** Like `fn_parking_code`, the new function uses the first configured overlay the parcel
   lies in. Only one overlay is configured today.
8. **Stored plans.** Plans saved before the switch keep their old count until redrawn. The pro forma for 553602
   already finances 349, so turning the switch on makes the drawn count meet it; it does not move the pro forma.
9. **Drift and release.** `training.fn_engine_drift()` returned no rows before this work. After applying, record the
   release and check drift again (noted at the end of `proposal.sql`).

## 7. Review, 2026-12-10 (independent check; nothing applied)

Re-run and confirmed on live, read-only:

- 553602 with the stored plan's inputs: 310 homes, binding parking, basis 389; without stalls 349, building area.
  `fn_parking_code(553602)` is null; the takeoff reads 280 homes and 353 stalls; the four market ratios and the default
  mix give 1.3875; the parcel is MUG in the Urban Zoning Overlay and no other configured overlay.
- The cohort table: read from the 52 stored unit programs (16 say parking binds), and the function called without
  stalls on those 16. All 14 "after" values, the two outside the overlay (476 and 49) and the totals 1,349 and 2,029
  match.
- Section C (the new function's body as a query): 41 false and 17 true on the multifamily cohort, 1 / 48 / 1 on the
  townhome cohort, false on 553602, null for a parcel that does not exist.
- Anchors against the live source (md5 `720cd2adecddaa6b33e0a86068a0a22c`): each of the four occurs exactly once;
  `mf_parking_binds` does not occur; no function named `fn_parking_required` exists; `training.ai_config` has the
  columns the insert names.

Changed in review:

1. **A case that could lower homes is closed.** Under an objective other than most homes, lifting the limit lets the
   highest-income pick choose larger homes and end with fewer. The set-aside now applies only when
   `fn_mf_objective() = 'units'` (the live setting; other objectives are reached by a session setting in comparison
   runs). There the count can only stay or rise: every mix holds at least as many homes with one limit fewer, and the
   most homes wins.
2. **The patch now checks itself while it applies.** `fn_mf_unit_program_feedback` catches every error from the unit
   program and returns the plan with the generator's homes and a flag, so a runtime fault in this function would not
   show as an error on the site; it would show as 280 homes instead of 310. The DO block now calls the function on
   553602 before and after the patch and raises (undoing the insert, the new function and the patch together when
   applied as one migration) unless the result with the parameter off is identical and the result with the switch on
   for one call answers, has no fewer homes and reports parking as set aside. This is also the first real run of
   `fn_parking_required`.
3. **Wording.** "Off, the function does no extra work" was not exact: it reads the parameter row once per call.
4. **Tests.** `tests.sql` gained B2 (the cohort with the switch on, as one query with pass and fail stated), G (the
   function the browser calls, and who may execute what) and H (the new function alone).

Tested in review on a local scratch database (PostgreSQL 16, removed afterwards) loaded with the live source (same
md5) and the live inputs for 553602. Unlike the first local run, the real `fn_parking_required` was created and run,
against stand-in tables and stand-in spatial functions (no PostGIS locally), with the live code entries:

- `proposal.sql` applied in one transaction; its own check reported 310 with the parameter off and 349 with the switch
  on. A second apply was refused.
- `fn_parking_required`: overlay parcel false; Nashville parcel outside the overlay true; DTC false (district stored in
  lower case); another municipality null; no zoning row, outside the overlay, true; unknown parcel null.
- Switch on: overlay 349; outside the overlay 310; DTC 349; other municipality 310; unknown parcel 310; objective not
  most homes: today's result. Report on outside the overlay: parking binds, costs stated, basis "the code requires
  parking; counted at the market ratio by home type".
- anon and authenticated cannot execute `fn_parking_required`.

Still open for whoever applies and turns it on (none of it blocks applying with the parameter off):

- **The stall figure is not a physical limit on garage plans either.** 488614 (wrap) counts 369 stalls in a garage the
  plan itself records as holding 796 (2 levels of 398). The stall count there was sized to the generator's 203 homes,
  then used to cap the unit program at 297. This supports the change in the overlay. Outside the overlay the same
  circle still caps homes (659493: 459 homes on a figure of 605 that is 436 generator homes x 1.3875, with 119 stalls
  drawn), and this change leaves it alone.
- **The parking check on the page.** `fn_mf_design_checks` reports `parking_meets_need` as stalls against
  `metrics.stalls_required`. The surface parking function sets its requirement from the unit program's homes at
  market ratios, so with the switch on more overlay plans may show that check failing although the code requires
  none. It is not one of the layout rules the scheme pick counts (`parking_attached`, `no_pavement_in_front`,
  `pavement_per_stall`), so it does not change which scheme wins. It belongs to the other session's function; tell
  that session before the switch goes on.
- **Wording in the result.** With parking set aside, `unit_program.basis` still reads "... the plan parking and the
  legal unit cap", and `parking_stalls_basis` is absent (it moves to `limits.parking.stalls_basis`). The app reads
  only `unit_program.binding` today (`FinancialsPanel.tsx`, `finance/inputs.ts`), so nothing breaks.
- **Time.** When on, each call adds the parcel lookup (about 0.006 s) and one more pass over the mixes (at most 2,550
  mixes on the cohort). The function is called inside two time-budgeted steps (the rework-to-fit loop through
  `fn_mf_floor_fit_program`, and the surface parking redraw through `fn_mf_unit_program_feedback`). Against 0.08 s a
  call this is under a tenth more; the fresh cohort run (section D) should confirm no parcel loses a rework step.
- **The browser role.** Section G3 (the call as anon, or through the API) was written but not run: it is not a plain
  SELECT and needs the app's public key.
- **The end-to-end effect is still unmeasured.** The +680 is the unit program on stored plans. Section D is the
  measurement that decides.
