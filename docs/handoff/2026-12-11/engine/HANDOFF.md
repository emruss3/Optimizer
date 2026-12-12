# Live engine handoff, 2026-12-11

Changes for the live engine (Supabase project `okxrvetbzpoazrybhcqj`). Neither is applied. Both were written read-only against the live source on 2026-12-11 and independently reviewed (verdict: ready). Both are off by default behind a parameter, and with the parameter off the output is unchanged.

Apply them one at a time, by the procedure in the `optimizer-engine-work` skill: drift check, md5 check of the function, the DO block (it checks its own anchors and md5 and rolls back on any failed check), the anon PostgREST tests in `tests.sql` including the cold path, then record the release. `fn_engine_drift` does not cover `fn_plan_proforma`, `fn_planner_neighbors` or `fn_planner_street_lines`: record their md5s in `docs/handoff/2026-12-10/engine/RELEASES.md` by hand and export the sources.

**Status on live (Claude engine thread, recorded in `docs/handoff/2026-12-10/engine/RELEASES.md`): A, B and C are all applied.**
- A applied 2026-12-11 and **on** (`mf_garage_cost.fold_credit` true; `fn_plan_proforma` md5 `4d1c1af5...`, since patched again by NUM-10(c) to `be496e0f...`). Releases `proforma_garage_fold_*_2026-12-11`.
- B applied 2026-12-11 and **on** (`planner_street_lines.on` true; `fn_planner_neighbors` md5 `61c97ead...`, `fn_planner_street_lines` `7bda679d...`). Releases `planner_street_lines_off/on_2026-12-11`.
- C applied 2026-12-11 23:3x UTC, **off** (`mf_court_drive_tie.on` false), byte for byte from `eng-court-floors/proposal.sql` at `3bf75291`. Release `court_drive_tie_off_2026-12-11`. See RELEASES.md for the measurements and the open point (fresh app plans have no drive mouth on the parcel line).
- C **on** 2026-12-12 (owner go-ahead) after the drive-mouth fix: `mf_court_drive_tie.mouth_tol_ft` 5 (`fn_mf_court_drive_tie` `c67bad3e...`). Release `mf_court_drive_tie_on_2026-12-12`.
- D (`eng-building-code-stories`) applied and **on** 2026-12-12 (owner go-ahead): `fn_mf_building_code` `f6476c34...`, `mf_building_program.stories_from_floors` true. Releases `mf_building_code_floors_off/on_2026-12-11`. Do not apply C or D again.
Do not apply A, B or C again.

| | A. Garage budget without a negative line | B. Mapped street lines for the planner |
|---|---|---|
| Folder | [`eng-garage-net/`](eng-garage-net/proposal.md) | [`eng-street-lines/`](eng-street-lines/proposal.md) |
| Why (owner, 12-11) | "Why would we ever have negative costs?" on the line "Garage inside the building rate, taken out ... −$13,805,149" | "a street that's not part of the parcel w/ a huge hill in the middle"; "something I have seen a bunch of" |
| Function | `public.fn_plan_proforma`, md5 now `7dbf7bbd8127311b33351b137a74a39a` | `public.fn_planner_neighbors`, md5 now `ce15d406a5b51bf12488a758d9ec6416`; new `public.fn_planner_street_lines` |
| Change | The garage take-out is folded into the building line (rate $241.93 − $45.11 = $196.82 / GSF on 1023 21st Ave N); garage levels stay positive lines; no budget line is negative; every total equal to the cent | New response keys `mapped_streets` (Census TIGER street centre lines, de-duplicated against OpenStreetMap), `rails`, counts and basis; `roads` unchanged unless `merge_into_roads` is set |
| Parameter | `training.ai_config` `mf_garage_cost.fold_credit` (false); `set_config('mf.garage_fold','on',true)` for one transaction | `training.ai_config` key `planner_street_lines` (off) |
| Expected after | 1023 21st Ave N app request: total uses $140,299,393, budget $133,444,877, hard cost $85,543,864, homes 349 (unchanged); 39 → 38 lines, none negative | 1011 21st Ave N: 14 TIGER streets kept, 1 rail (Nashville & Eastern RR, 49 ft off the parcel); 4701 Bowfield: 16 streets, no rail |
| App side | Branch `garage-net` folds the line for display already; it becomes a no-op when the engine folds. Re-record `pricedAnswer553602.ts` after the flip | Feed the app's roads from `mapped_streets`; pave outside the parcel only within 31 ft of a mapped centre line, never within 50 ft of rail; grade harness gate T14 (diagnosis: `docs/audit/2026-12-11/street-hill.md`) |

Other negative budget lines found while reading the source (not in these changes): `metrics.earthwork_cut_cy` below zero on the townhome and subdivision per-lot path, and `home_sf` below zero on "Vertical construction", both unclamped browser inputs. Vacancy and credit loss are negative by design.

## C. A court and its floors set so the drive meets the street (`eng-court-floors/`), in review: not ready

Owner, 2026-12-11: lower 5525 Mt View Rd's court so its drive meets the street at 12% or less, by the engine (the app-side attempt, branch `gp-mtv`, failed review: it moved Building 1's floor 9.4 ft off the engine's and added 51 walls). The engine change sets the court plane and the floors that open onto it together in `fn_mf_entry_grading_core` behind `training.ai_config` `mf_court_drive_tie` (off). On a local copy of the live functions it lowers Mt View's court 8.5 ft: drive 20.1% to 11.9%, Building 1 at 612.0 ft, Building 2 kept, 32 homes, estimated earthwork plus walls about the same. First review: not ready, because its cost estimate takes 1.8 s a call on live, so the search times out before it grades and the request would hit the 20 s limit. A second round (faster estimate, fall back to today's output on any timeout) is in progress. Do not apply until `proposal.md` says ready.

## D. The building-code check counts a building's real stories (`eng-building-code-stories/`), reviewed: ready

Owner, 2026-12-11, on 1011 21st Ave N's Building stack: "You have to have vertical circulation. Is this you or the engine?" `fn_mf_building_code` reads `coalesce(residential_levels, stories, metrics.stories, 1)`; bars from `mf_max_gsf_v1` carry only `floors`, so each 6-story bar was coded as 1 story: 0 exit stairs, no elevator. Read-only over stored plans: 55 plans on 14 parcels, 199 buildings read 1 story. The fix reads `floors` behind `training.ai_config` `stories_from_floors` (off); with it on, 1-story readings go 199 to 0, exit stairs to 398, 65 buildings get an elevator (69 cars); homes cannot move on the engine path. The app already guards against it (plates use the plan's stories and show a finding) since the PR that adds this handoff.

## Owner ruling that affects these handoffs

Multifamily plans are parked even where the code requires no parking (owner, 2026-12-11). `../p487850-max/ENGINE.md` item 3 (target the no-parking ceiling) is superseded: keep the parking, and return the garage option so the page can say what a garage would allow.
