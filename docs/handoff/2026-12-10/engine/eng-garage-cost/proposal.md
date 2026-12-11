# Structured parking priced as structured parking (LIVE-4, NUM-4)

Status: proposal only. Nothing was applied, created or changed. All figures are from read-only calls on 2026-12-10
unless marked "estimate". Queries are in `tests.sql` (sections A and B, with the values returned).

## Corrections to the brief, first

1. **"The garage has no cost" is half right.** There is no garage line and no structured-parking rate anywhere in the
   cost set. But the podium building rate ($277.28 per GSF, cost input MF-01) is an all-in GC contract for a wood-frame
   building over a podium garage, so it already contains a garage: the contract it comes from carries a $3,882,000
   concrete subcontract, $710,970 of "Masonry, parking garage area B", $272,560 of deck coating, $254,000 of rock
   anchors, $318,000 of micropiles, $246,500 of foundation wall shoring and $1,796,960 of site grading. Applied to
   306,033 GSF the garage rides inside the $74.0M building line. What is wrong is that it is invisible, that it scales
   with apartment floor area and not with the garage drawn, and that a second level is not counted. Adding a full
   price for every level on top of the rate would count the first garage twice.
2. **1023 21st Ave N has a below-grade level too.** The audit left this unverified. The engine's stored plan for
   553602 has `levels_below_grade: 1`, 151 stalls on the ground level and 202 below. Every one of the 14 podium plans
   in the engine's plan store has one level above and one below.
3. **The 24,863 CY of cut on 553602 is surface grading, not the basement.** The app's earthwork has no basement term
   (no code path in `render3d` adds one). A 74,798 sq ft level 10 ft deep is another 27,703 CY.
4. **The paving branch does not remove all of the $499K.** `s1-paving-takeoff` takes the garage plate out of
   `pave_sf` (asphalt and stone, $269,696). The 9 inlets, 837 ft of storm pipe and 11 light poles ($229,095) come from
   `planUtilities`, which still treats the garage plate as a parking lot to drain and light.

## Diagnosis, with the numbers

### How the engine prices an apartment plan

| Step | Where | What it does |
|---|---|---|
| Product | `fn_plan_takeoff` | podium product if the generator is podium or wrap, or structured parking, or 5+ stories. Reads units, GSF, stories, stalls. No garage area, levels or excavation |
| Building | `fn_plan_proforma` | GSF x `hard_cost_psf` ($277.28, all in). If the plan sends `site_takeoff = 'plan'`: GSF x $277.28 x `vertical_share` 0.8725 = $241.93, and the site is priced by `fn_site_cost` from the plan's quantities |
| Site | `fn_site_cost` | asphalt and stone from `metrics.pave_sf`; inlets, storm pipe, light poles, walks, utilities from the metrics the app sends; cut at $32.25 per CY and export at $500 per 12 CY from `earthwork_cut_cy` and `earthwork_fill_cy` |
| Cash flow | `fn_plan_financials` | spends only budget lines whose `input` it knows (building: `hard_cost_psf`, `hard_cost_psf x vertical_share`, `elevator_cars`; site: `site:%`). A line with any other input is in the budget and missing from uses, debt and returns |

Is there a structured-parking rate, per stall or per sq ft? **No.** `cost.v_uw_input` has no parking, garage or stall
input; the podium product has six keys (developer fee, efficiency, financing, hard cost, soft cost, vertical share).
Is the garage inside the vertical rate? **Yes, implicitly** (point 1). Is it applied? Only as part of GSF x rate.

GSF excludes the garage: 306,033 = 5 residential floors x 61,207 sq ft. Whether the source project's 115,803 GSF
includes its garage floor is not recorded in the cost set.

### What the app sends

`planFinancials.ts` sends, for apartments, `metrics.units, gsf, stories, stalls`, the site takeoff, `generator_version`
and `plan_pattern`. It sends nothing about the garage: no levels, no area, no stalls by level (on 553602 `stalls` is
not sent at all: the app's supply count is empty). The engine plan it was drawn from does carry them
(`parking.levels_below_grade`, `ground_level_stalls`, `stalls_per_level`, `buildings[].podium_levels`), and the app
keeps them on the garage element (`levels`, `belowGradeLevels`, `groundLevelStalls`, `belowGradeStallsPerLevel`).

### 1023 21st Ave N (553602), measured

| Case | Hard cost | Sitework | Budget lines | Total uses |
|---|---|---|---|---|
| B1. Plan as the live app sent it | $78,578,244 | $4,540,739 | $124,879,103 | $131,537,902 |
| B2. Surface-lot quantities corrected (app) | $78,064,087 | $4,026,583 | $124,246,834 | $130,891,186 |
| B3. B2 plus the basement excavation | $80,112,009 | $6,074,505 | $126,765,210 | $133,467,104 |
| B4. Engine's stored plan, priced all in (what the drafters and the optimizer see) | $84,856,739 | none | $132,485,806 | $138,186,736 |

B1 reproduces the audit to the dollar. Surface-lot lines in B1: asphalt $166,137, stone base $103,559, storm pipe
$116,443, inlets $51,268, light poles, foundations and luminaires $61,384: **$498,791**.
B2 uses `pave_sf` 842 (the paving branch's result in the audit ledger), inlets, pipe and poles 0; sod 10,718 SY and
bioretention 393 CY are my arithmetic from the branch's formulas (estimate of what the app will send).
B3 adds 27,703 CY: excavation +$893,422, export +2,309 loads = +$1,154,500. On this plan $1 of hard cost is $1.2297 of
budget and $1.2578 of uses (developer fee, soft cost, financing, permit, interest).

### 2700 Charlotte Ave (558613)

Stored engine plan: 9 stories (8 over 1 podium), 446,956 GSF, 162 stalls on the ground level and 216 below. The app
draws B1 at 55,874 sq ft (audit); the engine's stall count implies 216 x 370 = 79,920 sq ft. At the drawn area:
20,694 CY, $667,384 excavation + 1,725 loads $862,500 = **$1,529,884 of hard cost** (arithmetic at the cost set's
rates, not a call), about $1.9M of budget (estimate, using the 553602 multiplier). At the engine's area: 29,600 CY,
$2,188,100. The app plan for Charlotte was not replayed, so I have no before and after totals for it.

## What limits what

1. **No garage quantities reach the pro forma.** Until the app sends them, the engine can only price plans that come
   straight from a generator. This is the first limit.
2. **No rate with a source.** The cost set cannot say what a garage level costs: the one podium project is loaded as
   whole trade lines with no garage area, level count or stall count. The garage-labelled trades alone are $1,114,930;
   concrete and foundations ($4,604,000) serve the whole building. Without the project's garage area the split cannot be
   made honestly. This limits pricing a level beyond the one the rate carries.
3. **`fn_plan_financials` drops lines it does not know.** Any new line needs its input added there.
4. **The basement is in nobody's earthwork.** Not in the app's cut, not in the engine.

## The change

### Engine (`proposal.sql`), off by default

One parameter row, `training.ai_config` key `mf_garage_cost`:
`{enabled: false, levels_in_building_rate: 1, above_grade_psf: null, below_grade_psf: null, level_height_ft: 10, excavate: true}`.
Trial switch for one transaction: `set_config('mf.garage_cost', 'on', true)`.

`fn_plan_proforma`, apartment branch, when on and the plan has garage levels:

- **One line per garage level**, P1 upward then B1 downward: quantity = that level's garage floor area in sq ft, rate =
  $ per sq ft of garage. The first `levels_in_building_rate` levels read "inside the building rate", amount $0 (the
  contract rate built them). A level beyond that with no rate reads "no rate loaded", amount $0, and raises the flag
  `structured_parking_unpriced` with its area. With a rate (the parameter, or `overrides.garage_below_psf` /
  `garage_above_psf` from a caller) it is sq ft x rate, added to hard cost, so developer fee, soft cost, financing and
  permits follow.
- On a garden-rate plan (product `mf_garden`) no level is "inside the building rate": the garden rate built no garage
  (added in review).
- **Basement excavation**, when the site is priced from the plan: below-grade area x level height / 27 at the cost
  set's excavation rate, and its export by the load, each on its own line. Line names start "Earthwork excavation" and
  "Export surplus" so the app's cost ledger files them without a change. When the plan is priced all in, no line and
  the flag `basement_excavation_inside_all_in_rate` (that contract paid for its own excavation and shoring).
- Quantities: from `metrics.garage_*` when the app sends them; otherwise from the engine plan (podium: 1 level at
  `ground_level_stalls`, below-grade levels at `stalls_per_level`, area = stalls x 370 from `mf_podium`; wrap:
  `parking.garage.levels x area_sqft`).

`fn_plan_financials`: the three garage inputs join the building bucket (one anchor). Inert until a garage line exists.

Why this is the smallest that works: two functions, three anchors, no new function, no table change, no change to
`fn_plan_takeoff` (immutable, so it cannot read a parameter) or `fn_site_cost`. The rate is a parameter and stays
empty: I did not invent one. Stalls x rate was not chosen because the stall count is the least reliable number here
(the audit finds B1 claims 202 stalls on a plate that holds 151); area is drawn.

### App (not in this deliverable; for the app session)

1. `planFinancials.ts` `financialsPlan`: for an apartment plan with a structured garage send
   `garage_levels_above`, `garage_levels_below`, `garage_sf_above`, `garage_sf_below` (plate area x levels, from the
   garage element), `garage_stalls_above`, `garage_stalls_below`. Zero is sent as zero.
2. `siteTakeoff.ts` `planUtilities`: leave polygons that are in a structure out of `parking`, as `siteTakeoff` already
   does for paving on `s1-paving-takeoff`. This removes the inlets, storm pipe and light poles ($229,095 on 553602).
3. Grading view: show the basement volume beside the surface cut and export, from the same area and the 10 ft level
   height, so the tab and the pro forma agree. Do not also add it to `earthwork_cut_cy`, or it is priced twice.
   Also send `metrics.garage_levels` (above + below): `fn_plan_takeoff` already reads it and prices the plan at the
   podium rate when it is above zero. Without it a drawn plan of 4 stories or fewer with a garage and no podium
   generator is priced at the garden rate (added in review; check which app plans this moves before shipping).
4. `finance/costLedger.ts`: file inputs `garage_above_psf`, `garage_below_psf`, `garage_in_building_rate` under the
   building (today they would land in "unclassified"). The Excel export follows the ledger.

## What the 553602 budget becomes

With the app changes and the parameter on, no garage rate loaded (measured by emulation, B3; the patched function was
not run):

| | Today | After |
|---|---|---|
| Asphalt, stone, storm pipe, inlets, light poles | $498,791 | $3,002 (842 sq ft of drive apron) |
| Structured parking, level P1 (151 stalls) | no line | 56,099 sq ft, inside the building rate, $0 |
| Structured parking, level B1 (202 stalls) | no line | 74,798 sq ft, no rate loaded, $0, flagged |
| Basement excavation | none | 27,703 CY x $32.25 = $893,421 (the patch prices 27,702.96 CY; the emulation in B3 added a whole 27,703 and read $893,422) |
| Basement export | none | 2,309 loads x $500 = $1,154,500 |
| Sod, bioretention (follow the corrected areas) | $194,204 | $175,837 (estimate of app quantities) |
| Sitework | $4,540,739 | $6,074,505 |
| Hard cost | $78,578,244 | $80,112,009 |
| Budget lines | $124,879,103 | $126,765,210 |
| Total uses | $131,537,902 | $133,467,104 |

Each $10 per sq ft put on B1 adds $747,980 of hard cost, about $919,800 of budget and $940,800 of uses (estimate from
the measured multipliers). If the app sends the plate as 61,211 sq ft instead of 74,798 (the audit quotes both), the
basement is 22,671 CY and $1,676,140.

## Other parcels

- Flag off: no change anywhere (the block is skipped; the cash-flow filter gains three inputs no line carries).
- Flag on, no rate: plans with no garage are untouched. The 14 stored podium plans and 1 wrap plan gain $0 lines and
  flags only when priced all in, so the drafters' plan pickers and `fn_plan_optimize` rank as before. App plans with
  site quantities gain the basement lines: by the stored plans' areas, $425,617 (fid 411573) to $3,697,597 (fid 488614)
  of hard cost, 553602 $2,046,228, Charlotte $2,188,100 (arithmetic on stored plans, not calls).
- Flag on with a rate: every podium plan costs more against garden plans, in the app and in the pickers
  (`fn_mf_frontage_plan_by_program`, `fn_mf_ai_design_ctx`, `fn_plan_optimize`). Not measured. Run the 58-parcel cohort
  before enabling a rate.

## Risks and open points

1. **Double count.** `levels_in_building_rate: 1` is an assumption. The source project's change orders mention "PG2",
   which may mean it has two garage levels; if so the right value is 2 and no level on these plans is outside the rate.
   Owner or drawings to confirm before any rate is loaded.
2. **Excavation rate.** $32.25 per CY is a statewide highway average marked proxy; the region's own average in the
   same feed is $83.48 on 632 CY. Nashville basements meet limestone. Rock, shoring, dewatering and waterproofing are
   not priced and are named in the flag. The basement lines are likely low.
3. **All basement spoil is exported.** On a site that imports fill the basement spoil would be used first; the lines
   here do not net against the surface balance.
4. **Area fallback.** When no area is sent the engine uses stalls x 370 sq ft; for Charlotte that is 79,920 sq ft
   against 55,874 drawn. The app's drawn area should be the one sent.
5. **Untested code.** The patched functions were never compiled. The quantity expressions were run as a plain query on
   the stored plans (tests A4 values); the plpgsql block was not. Apply and run section C in the same session.
6. **Browser path.** `fn_plan_proforma` is security definer and already reads `training.ai_config` through other
   helpers; the anon call (test C7) still has to be made after applying.
7. Charlotte is a 9-story plan priced at the wood-over-podium rate. That is a separate pricing error, not addressed.

## Independent review, 2026-12-10 (read-only; nothing applied)

**Verdict: the diagnosis holds; the patch is safe to apply with the flag off; four small defects were corrected in
place.** It is not yet a priced garage: with the flag on it shows the levels and prices the basement, and a level
beyond the first stays at $0 until the owner supplies a rate. That is the honest limit of the cost set, not a flaw in
the patch.

Re-checked against the live database:

| Claim | Result |
|---|---|
| Fingerprints, anchors | Same md5s (3b68... and e0a6...), each of the three anchors exactly once, no `mf_garage_cost` row, one overload of each function |
| No parking, garage or stall input in `cost.v_uw_input`; six `mf_podium` keys | Confirmed |
| Podium rate is an all-in contract with a garage in it | Confirmed from `cost.line` (project DELUX): concrete $3,882,000, masonry parking garage area B $710,970, deck coating $272,560, rock anchors $254,000, micropiles $318,000, shoring $246,500 (sitework), site grading $1,796,960 (sitework). `vertical_share` 0.8725 is vertical trades over vertical plus sitework, so with the site priced from the plan the contract's grading and shoring are out of the building line |
| Stored plans: 553602 151 at grade + 202 below, 1 level below; 558613 162 + 216, 9 stories | Confirmed. 14 podium plans all have 1 podium level and 1 level below; 1 wrap plan |
| Excavation $32.25 per CY (statewide highway proxy), haul $500 per 12 CY (owner placeholder) | Confirmed |
| `planUtilities` on `s1-paving-takeoff` still counts the garage plate as a parking lot | Confirmed: the branch changes `siteTakeoff` only; `planUtilities` filters on kind and `!building` |
| The app sends no garage quantities | Confirmed in `planFinancials.ts` (units, gsf, stories, stalls only) |
| B1 to B4 totals | Not re-run (four heavy calls on a live 2-core database to re-read figures that tie to the audit's $4,540,739 and $131,537,902 to the dollar). The arithmetic between them was re-derived |

Another explanation that fits the same numbers was looked for and not found. The one thing no query can settle is
whether the source project's 115,803 GSF counts its garage floor, and how many garage levels it has ("PG2" appears in
two change orders). If its GSF includes the garage, the $277.28 rate is spread over more area than the plans' GSF
(which excludes the garage) and the first level is under-recovered, not fully inside the rate. Both readings keep the
proposal's rule (do not add a full price for level one) but they change what a loaded rate should be.

Defects found and corrected in the files:

1. `proposal.sql`: "inside the building rate" was applied to any apartment product. A garden-rate plan that sends a
   garage would have read that its first level was paid for by a rate that never built a garage. Now
   `levels_in_building_rate` counts only on `mf_podium`.
2. `proposal.sql`: level counts, stalls and areas from the plan were not clamped. A negative value from a browser gave
   mislabelled levels. Clamped at zero.
3. `proposal.sql`: the basement lines had no source. They now carry the cost set's source, basis and date.
4. `proposal.sql`: the all-in flag stated that the contract "carries excavation". Whether that project had a basement
   is not on record; the flag now says it is taken to.
5. `tests.sql`: the header said to run every statement on its own. C3 and C5 are a `set_config(..., true)` followed by
   the query; sent as two calls the switch is gone and the test measures the flag-off path. Header corrected, and C3
   now says what that failure looks like.
6. `tests.sql` C3 and the budget table above: the excavation line will read $893,421, not $893,422, and totals differ
   from B3 by up to about $2. An exact-match check would have failed a correct patch.
7. `tests.sql`: added A5 (the quantity expressions run on a podium, wrap, garden and app plan, with results), C8 (the
   garden-rate case) and C9 (drift and grants after the release).

Safety review of the patch as it would be applied:

- **Off until set.** With no GUC and `enabled: false` the new block is one indexed read of `training.ai_config` and a
  false `if`. `fn_plan_financials` gains three input names no line carries.
- **Home count and floor area.** The patch writes cost lines only; it touches no generator, no unit count, no GSF.
  With the flag on and no rate, none of the 61 latest stored plans gets a dollar (none carries `site_takeoff = 'plan'`,
  so no basement line; the level lines are $0), so `fn_plan_optimize` and the plan pickers rank as today. With a rate
  loaded every podium and wrap plan costs more against garden plans and the pickers can move to a plan with fewer
  homes. That is the one way this can break the owner's rule to max out units, and it is why the rate must not be
  loaded before the cohort is run with it.
- **Speed.** Flag off: one key lookup per pro forma. Flag on: one more `cost.fn_assumptions` call when a basement is
  priced. Nothing a time-budgeted search would notice.
- **Other sessions' objects.** Does not touch `fn_mf_apply_parking_field`, the tracing tables,
  `training.parcel_plan_pairs` or `training.site_features`.
- **Data.** One `insert ... where not exists`. No update, delete or truncate. `create or replace` keeps owner and
  grants.
- **Browser path.** Only `fn_plan_financials_app` is callable by anon. It passes no overrides (a browser cannot set a
  rate) and strips each budget line to six fields.

Still open after review (for whoever applies it):

- **The plpgsql block has never been compiled or run.** plpgsql does not parse the expressions inside `if g_on` until
  they execute, so applying it and passing C2 (flag off) proves nothing about them. C3 and C5 must pass in the same
  session before the release is recorded. Only the quantity expressions have been executed (A5).
- **Wrap plans.** The wrap plan's garage area is levels x plate: 197,682 sq ft for 278 stalls (370 sq ft per stall
  would be 102,860). A per-sq-ft rate would price nearly twice the garage the stall count needs. And a wrap garage is
  a free-standing deck, so "the first level is inside the building rate" is a weaker assumption there than on a
  podium. Decide both before a rate is loaded.
- **Order of release.** Enable only after the app sends the garage quantities, files the three inputs under the
  building in `costLedger.ts` (today they would show "Confirm accounting category"), and shows the basement volume on
  the Grading tab. If the flag goes on first nothing breaks (an app plan with no garage quantities gets no line), but
  once the app sends them and the Grading tab does not show the basement, the tab and the pro forma disagree by the
  basement, which is the tie-out complaint this item came from.
- **553602's "after" budget depends on the area the app sends.** The table uses the 74,798 sq ft plate; the building
  stack reports B1 at 61,211 sq ft. At 61,211 the basement is 22,671 CY and about $1.68M instead of $2.05M.
- Sitework stays listed twice in the Excel export (the reference project's site lines inside the building split, and
  the separate site construction block; audit live_fin). The basement lines add to the second block only. Not this
  item, but the reader will see it beside these lines.
