# MAX-1: parcel 553450 at 76.3% against a 96% floor

Status: diagnosis and proposal. Nothing was applied, saved, or edited. All database calls were read-only.
Measured on live 2026-12-10. The queries and the values they returned are in `tests.sql` (referenced below as A1, B2 and so on).

## 1. Answer

**The brief's premise is wrong in one respect: there is no lost capture for an engine change to restore.**
The engine draws 110 homes on 553450 today, which is the by-right maximum of 110 (A5). The gate still measures
floor area against the corner of the frontier that holds 87 large homes. Two deliberate releases moved the engine
away from that corner:

| When (UTC) | Release | Effect on 553450 in the gate |
|---|---|---|
| 2026-09-13 16:07 and 16:08 | migrations `search_court_pattern_lean_path_20260913` and `search_court_lean_require_capture_floor_20260913` | 96.5% to 79.2% (130,190 to 106,776 sq ft, 4 buildings) |
| 2026-12-08 18:33 | `mf_units_objective_live_20261208` (owner: "Turn it on") | 79.2% to 76.3% (106,776 to 102,911 sq ft, 3 buildings) |

The only engine scheme that clears 96% today is tuck-under parking with the old floor-area objective:
131,161 sq ft (97.3%), **87 homes**, with 87 of its 157 stalls counted under the buildings and no aisle drawn to
them (B2). That is 23 fewer homes than the plan drawn today, and the scheme was rejected for release on 12-09
(`docs/progress/2026-12-09-catalog-and-solver-release-gates.md`). I do not propose it.

What I propose is to make the gate measure what the owner asked for (most homes), with the 96% figure unchanged,
through one new read-only engine function that is off until checked. Section 5.

**Said plainly (added in review): this is a change to the gate, not to the engine, and in sq ft it lowers the bar on this
parcel.** 96% of 134,850 is 129,456 sq ft; 96% of 104,500 is 100,320 sq ft. No plan changes. The progress note of 12-09
(`docs/progress/2026-12-09-om-financials-release-qa.md`) says "Do not lower the floors", so turning the parameter on is a
decision for the owner or the main session, taken together with the homes floor in section 6 (at least 110 homes on 553450).
The trade is 23 more homes (110 against 87) for 28,250 sq ft less floor area (102,911 against 131,161).

## 2. What the battery calls

Script: `scripts/db-battery/run.mjs`, run by job `solver-floors` in `.github/workflows/ci.yml`. Floors: `scripts/db-battery/floors.json`
(`"553450": 96.0`, `"488278": 83.0`). It calls the live project through PostgREST with the anon key, per parcel:

1. `fn_compile_planner_context(p_ogc_fid, p_use 'multi_family', p_user_intent null)` and takes `context_id`.
2. `fn_generate_mf_site_plan_v2_search(p_ogc_fid, 'multifamily', p_seed 1, p_pins null, p_parent null, p_persist false, p_context_id)`.
   It reads `metrics.gfa_sqft` and the number of buildings.
3. `fn_max_buildout(p_ogc_fid, 'multifamily')` and reads `max_gsf`.
4. capture = `gfa_sqft / max_gsf`. Fails when below the floor.

It also calls `fn_generate_mf_site_plan_v2` with the same arguments for a shape check; that capture is advisory.

The app does not call the search function directly. It calls `fn_generate_mf_site_plan_v2_app`, which for a court-pattern
parcel such as 553450 takes the search plan and then applies the units-first pick, the parking field and the market unit program.

## 3. What the engine returns for 553450 now

| | Search function (what the gate calls, A4) | App plan (what people see, A5) |
|---|---|---|
| Buildings | 3 | 3 |
| Floors | 5 each | 5 each |
| Footprints | 7,469 / 7,470 / 5,943 sq ft (20,882) | same |
| Gross floor area | 102,911 sq ft | 102,911 sq ft |
| Homes | 86 estimated (average 1,197 sq ft) | **110** (37 + 37 + 36) |
| Stalls | 129 required | 158 drawn |
| Scheme | free pack (lean court path) | surface:free_pack, picked by the units-first rule over a 68-home plan |
| Time | about 3 s | 16.7 s |

What binds:

- **The engine's own target.** Under the units objective it aims at the most-homes corner: 110 homes x 950 sq ft = 104,500 sq ft,
  a 20,900 sq ft footprint on 5 floors. The plan is at 98.5% of that; 18 sq ft of footprint and 0 floors remain (A4).
- **Home count: the density cap.** 110 homes by right; the app plan is at 110.
- **Floor area beyond that: land for parking.** The frontier allows 90,385 sq ft of impervious cover (75% of the 120,514 sq ft lot)
  and charges 420 sq ft of land per stall. Larger homes need more stalls each (1.41 per home at 950 sq ft, 1.73 at 1,550 sq ft, B8).

### What "max 134850" is

`fn_max_buildout.max_gsf`: the most floor area the surface-parking frontier allows, which is 87 homes x 1,550 sq ft on 5 floors
(26,970 sq ft footprint, 151 stalls, bound by impervious cover). It has been 134,850 since 2026-09-03, when the height rule
allowed a fifth floor; before that it was 125,550 at 4 floors (B4). The same frontier has a second corner: 110 homes x 950 sq ft
= 104,500 sq ft, 155 stalls (A3).

### Where the 96% floor came from

`floors.json` records it: measured live 2026-07-21 at 98.3%, re-based 2026-09-04 from 98 to 96 when the plan gave up area for an
access lane, "130190/134901 = 96.5 measured live". The job last passed on 2026-09-09 at 23:03 UTC (commit 4a9b7dc; also green
at 21:43 and 22:42 that day and on 09-04). GitHub has expired those logs, so the capture printed at the last pass cannot be read;
96.5% is the 09-04 figure. The next run on main, 2026-09-16 02:56 UTC, printed 79.2% (106,776 sq ft, 4 buildings), and every
run I sampled from then to 2026-12-08 17:58 UTC printed the same. From 2026-12-08 18:34 UTC every sampled run prints 76.3%
(102,911 sq ft, 3 buildings). I sampled about 35 runs and did not count the exact 27 of 30.

## 4. Which release dropped it, and why

**The release log does not show the first one.** `training.fn_engine_record_release` writes `training.engine_function_hash`,
but its function list leaves out `fn_generate_mf_site_plan_v2_search` and `fn_mf_solve_core`. The September change is in
`supabase_migrations.schema_migrations` only, and in no file under `supabase/migrations` (B5).

**Drop 1, 2026-09-13: the lean court path.** (Review note: seven migrations changed the search function for court-pattern
parcels that afternoon, 15:39 to 16:08 UTC, and CI did not run between 09-09 23:03 and 09-16 02:56, so the CI record cannot
separate them. The lean path is named because it is the one that today returns before the ladder: its text first appears in
migration 20260913160757 and the 55% test in 20260913160837, checked in review.) The migration put a short path at the top of the search function for parcels whose
plan pattern is a court scheme (553450 is `court_scheme_perpendicular_bars`): solve free pack and courtyard only, and if free pack
reaches 55% of the target, return it and skip the rest of the ladder. Its own comment gives the reason: "CI / latency ... Full
ladder is too heavy once court parcels always enter search." Before it, the ladder went on to the tuck-under scheme whenever the
best plan was marked incomplete. Free pack on this parcel gives 106,776 sq ft and is marked incomplete (B1); tuck-under gives
131,161 (B2). I infer that the 130,190 sq ft measured on 09-04 was the tuck-under scheme, since nothing else on this parcel comes
within 20,000 sq ft of it. That is an inference: no stored plan from September survives to confirm it.

**Drop 2, 2026-12-08: the units objective.** `training.ai_config` `mf_objective` was set to `units` with the owner's approval.
`fn_mf_solve_core` then targets the most-homes corner when it holds more homes than the floor-area corner. Measured the same day
on 52 apartment parcels through the app path: homes 4,384 to 4,759, more on 30 parcels and fewer on none; floor area lower on
none (B6). On 553450 the direct search call went from 106,776 sq ft and 70 estimated homes to 102,911 sq ft and 86 estimated
homes (B1 against A4), and the app plan went from 64 homes to 110.

**Why the floor cannot be met at 110 homes** (calculated from the frontier's formula and the ratios in B8, not drawn):
with 110 homes, impervious cover runs out at an average home of about 1,035 sq ft, which is about 114,000 sq ft, or about 84%
of 134,850. Reaching 96% (129,456 sq ft) on surface parking leaves room for at most about 93 homes.

### Comparison with 488278 (passes at 97.2%)

| | 553450 | 488278 |
|---|---|---|
| By-right homes | 110 | 35 |
| Floor-area corner | 87 homes x 1,550 = 134,850 sq ft | 35 homes x 1,550 = 54,250 sq ft |
| Most-homes corner | 110 homes x 950 = 104,500 sq ft | the same point: 35 homes, 54,250 sq ft |
| What binds the frontier | parking land (impervious cover) | the density cap |
| Plan pattern | court scheme: lean path | bar on frontage: full ladder |
| Search result today | 102,911 sq ft, 3 buildings, 5 floors | 52,726 sq ft, 2 buildings, 4 floors (A6) |
| Gate | 76.3% | 97.2% |

On 488278 the density cap binds even at the largest home, so most homes and most floor area are the same plan and neither
release touched it. On 553450 they are different plans, and the gate is scoring one while the engine builds the other.
620 of the 10,723 parcels with a stored frontier are in the same position as 553450 (B7).

## 5. Proposed change

**One new read-only function, `public.fn_mf_capture_basis(p_ogc_fid, p_typology)`, and one parameter,
`training.ai_config` `mf_capture_basis` = `{"objective_aware": false}`.** `proposal.sql`.

It returns the floor area the engine is trying to build on a parcel, by the same rule `fn_mf_solve_core` uses to pick its target.
Off, it returns `fn_max_buildout.max_gsf`, so nothing changes. On, it returns 104,500 sq ft for 553450.

Why this is the smallest change that works:

- It replaces no engine function, so no plan changes on any parcel. I checked this matters: `fn_mf_engine_md5()` hashes
  `fn_mf_solve_core` and the search function, and the stored default picks (`training.mf_ai_design_cache`) are keyed on that hash,
  so any edit to either one discards them. `fn_max_buildout` output is stored inside every compiled context, so I did not add keys to it.
- The 96% figure is kept, but it is measured against the plan the engine is asked to draw, which on 553450 is a smaller
  number of sq ft (100,320 in place of 129,456; see section 1). On parcels where the two corners are the same nothing moves.
- The denominator still comes from the frontier, not from the plan's own report, so the engine cannot pass by lowering its own target.

**A smaller alternative with no database change (added in review).** The anon role can already call both `fn_max_buildout`
and `fn_mf_objective` (checked in review with the role set to anon: the same frontier and `units` come back), so `run.mjs`
could apply the same rule itself: when the objective is `units` and `program_frontier.units_max_option.units` is greater than
`units_at_max`, divide by `units_max_option.max_gsf`. That needs no new function and no parameter. The function is still the
better home for the rule because the anchors tie it to the engine's own text and other callers can read it, but the main
session should know the function is a convenience, not a necessity.

Because nothing is replaced, the DO block has no replace step. It checks eight anchors (each present exactly once on live, C0)
so that it fails if the engine's target rule has moved, refuses to run if the function already exists, and verifies in the same
call that with the parameter off the result equals `fn_max_buildout.max_gsf`.

## 6. What the main session would change in the repo (not done; I did not edit the repo)

In `scripts/db-battery/run.mjs`, `solveParcel`: read `target_gsf` from `fn_mf_capture_basis` in place of `max_gsf` from
`fn_max_buildout`. In `floors.json`, add a homes floor for 553450 so the gate holds the owner's rule directly: the app plan
(`fn_generate_mf_site_plan_v2_app`, `metrics.units`) must hold at least 110 homes, which is `by_right_units` from the new function.
Then turn the parameter on.

## 7. Effect on other parcels

| Parcel | Gate today | With the parameter on | Basis |
|---|---|---|---|
| 553450 | 102,911 / 134,850 = 76.3%, fails | 102,911 / 104,500 = 98.5%, passes at the same 96% floor | measured (A4, C1) |
| 488278 | 52,726 / 54,250 = 97.2% | unchanged | measured (A6, C1) |
| 480089 | refusal floor | unchanged; the function is not used for a refusal | measured (C1: 10,850 both ways) |
| Daily rotating cohort parcel | advisory, no floor | advisory figure rises where the corners differ | estimate; not run |
| Any plan the engine draws | | no change | by construction; hashes to be confirmed with A2 after applying |

## 8. Risks and what I did not verify

- **Not called through PostgREST as anon.** This session reads no keys. The function is `security definer` like
  `fn_mf_objective` so the anon role can read the two parameters; C5 must be run before the gate depends on it.
- **The DO block has not been executed.** Its SELECT body was run as a plain query for four parcels, off and on (C1).
- **A floor-area gate on the most-homes corner is weaker on its own**: 98.5% of 104,500 says nothing about home count.
  That is why section 6 adds the homes floor. Without it, I would not turn the parameter on.
- **The home count is the app's, not the search function's.** The search call returns 86 estimated homes; the 110 comes from the
  parking field and unit program in the app wrapper. Whether the floor plates hold 110 homes is MAX-3 and was not checked here.
- **The app call took 16.7 s** over the owner channel. A 2026-12-08 CI run hit a statement timeout on the lighter
  `fn_generate_mf_site_plan_v2` call for this parcel, so the homes check may need the long path. Review: the anon role's
  statement timeout is 20 s, and the 17 stored app-path runs for this parcel (`training.mf_objective_run`, objective
  `units+field`) took 10.1 to 12.7 s, all at 110 homes and 102,911 sq ft. A homes floor called straight through PostgREST
  therefore has 3 to 10 s of margin on a quiet database and will fail at times on a busy one.
- **The search plan the gate scores is not the plan people see.** It reports 86 estimated homes and `metrics.stalls` 20
  against 129 required (re-measured in review). The 110 homes and 158 stalls exist only on the app path. Until the homes
  floor reads the app path, the gate with the parameter on proves floor area only.
- **The most-homes corner is coarse.** It is 110 homes at 950 sq ft; the frontier's own arithmetic (footprint plus 420 sq ft
  per stall within 90,385 sq ft of impervious cover) allows 110 homes at about 1,040 sq ft, roughly 114,000 sq ft. So 98.5%
  of 104,500 is a reading against the engine's target, not against the most floor area that 110 homes could have. Calculated, not drawn.
- **Security definer.** The function runs `fn_max_buildout` as its owner. Review checked that the anon role gets the same
  `fn_max_buildout` result on the four test parcels, so nothing new is exposed there; C5a in `tests.sql` repeats the check on the function itself.
- **The rule is a copy.** The anchors are checked when the block is applied, not afterwards. A later change to the target
  rule in `fn_mf_solve_core` will not fail anything; C6 in `tests.sql` (basis equals the plan's own reported target) is the check to keep running.
- **One difference from the core's rule:** when `units_at_max` is missing the core falls back to floor area divided by home
  size; the function then stays on the floor-area corner. 0 of 10,723 stored frontiers lack it.
- **A copy of these three files is in the repo** at `docs/handoff/2026-12-10/engine/eng-solver-floors/` (commit 35403ad). It
  was identical before this review and does not have the review's corrections.
- **Alternative, not recommended:** keep the floor-area gate as it is. Meeting it needs the floor-area objective and the
  tuck-under scheme on this parcel: 87 homes instead of 110, with 87 stalls not drawn. That is an owner decision, and it
  runs against the 12-10 rule.

## 9. Found on the way, not part of this proposal

- `fn_engine_record_release` does not hash the search function or `fn_mf_solve_core`, so `fn_engine_drift()` cannot see a change to either.
- The search function reports `metrics.stalls` = 20 on 553450 beside 129 required and a provided ratio of 1.55. I did not trace it.
- The search function's ladder thresholds still compare against the floor-area corner (its receipt says `target_gsf` 134,850 while
  the plan targets 104,500). On a parcel where the most-homes corner is under 90% of the floor-area corner, an exact plan that hits its target still reads as more than 10% short
  and triggers two further solves. Fixing that changes which schemes are tried, so it needs a cohort run; it is not in `proposal.sql`.

## 10. Review, 2026-12-10

Re-run read-only on live and matching the figures above: the eight anchors (1 each), no existing function or parameter of
this name, the three source hashes in A2, `fn_max_buildout` for the four parcels, the function body off and on (C1), the gate
call A4 (3 buildings, 102,911 sq ft, engine target 104,500, 76.3% at the gate), migration and release times (B5), and the
stored app-path runs (110 homes). The search source was read to confirm the lean path returns free pack at 55% of 134,850
and that the tuck-under step sits inside the skipped ladder. The 93-home and 114,000 sq ft figures were recomputed from
the impervious limit and the parking ratios and hold. One heavy call was made (A4). Nothing was applied.
