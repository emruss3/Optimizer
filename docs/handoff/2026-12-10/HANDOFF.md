# Handoff, 2026-12-10 (about 16:45 UTC)

For whoever continues this work: the owner, or a new session. Read `CLAUDE.md` first (three standing rules: max out
units; work goes to live and is checked on live; the grading plan is the basis).

## Where everything is

| What | Where |
|---|---|
| Ranked scope | `docs/SITE_AUDIT_SCOPE_2026-12-10.md` |
| Item-by-item status and the check made | `docs/SITE_AUDIT_LEDGER.md` |
| The ten audit reports | `docs/audit/2026-12-10/` |
| Ground measurement harness and its eight plans | `docs/audit/2026-12-10/grade-harness/` (`run_measure.sh <tag> [plans]`) |
| Capacity strategy | `docs/operations/capacity-strategy-2026-12-10.md` |
| Ground-mesh designs (and the build plan once written) | `docs/handoff/2026-12-10/ground-mesh/` |
| Engine diagnoses with proposed patches, NOT applied | `docs/handoff/2026-12-10/engine/` |
| Scope handoff for Cursor: every open audit item with evidence, code location, fix and checks, in order | `docs/handoff/2026-12-10/CURSOR_SCOPE.md` |
| Built fixes not yet merged, as patches | `docs/handoff/2026-12-10/patches/` |

## The priority

Owner, 12-10: "The groung using the graded plan is the main priority to fix." Build the ground as one mesh cut from
the grading plan (scope GRD-1 stage B, ledger GP-9). Two designs are in `ground-mesh/`: `design-exact.md` (one set of
lines, constrained triangulation, heights read per side of each line; prototype within 1/4 in of the plan on 99.0 to
99.8% of the parcel) and `design-fast.md` (one height grid, cells split only where the plan bends or finishes meet). A
third design and a judged build plan were still being written at the time of this note; if `build-plan.md` is not in
that folder, choose between the two and build in small steps, measuring each with the harness.

What is already merged for it: fixed lifts removed (PR #501), a garage inside a building graded on its pad (PR #503).
What remains is the 20 ft lattice: lawns several inches off the plan between points, streets drawn up to 13.3% where the
design is 8.4%.

## Merged to main on 12-10

#491 pond photoreal with Plan lines; #492 ground falls away from buildings; #495 engine gate; #496 striping fix and
model reuse; #497 scope, reports, a failed plan says why; #498 single-family: one house per lot, a lot offers its own
home; #499 rendered look on open, no blue band; #500 garage floor not asphalt, one pro forma, site work once; #501 curbs
and gutters, ground on the grading plan; #502 land basis labels; #503 garage pad, price once, instanced homes (merge
once its checks pass, if it has not).

Engine (live Supabase project, recorded releases): `engine_gate_fn_engine_call` (gate on, 1 slot);
`mf_unit_mix_hold_drawn` (the pro forma can hold a drawn mix; nothing sends it yet, and it must not be sent until the
plan draws the maximum). `engine-long` edge function is at version 10.

## Built, reviewed or in review, not merged: apply from `patches/`

Each file is `git format-patch` output; apply with `git am` on a branch from `main` and resolve conflicts.

| Patch | Scope | State |
|---|---|---|
| `s1-screen-fixes.patch` | MF-8, UI-3: Compare options empty state, Escape, Garage levels link, working bar on a failed context | Ported to main 2026-12-10 (branch `port-patches`, conflicts in `EngineWorkingBar.tsx` and `SiteWorkspace.tsx` resolved by intent), in review |
| `s2-homes-panel.patch` | SF-6, 7, 9, 10, 11: one Homes panel, table of homes, reasons, states | Ported to main 2026-12-11 (branch `port-patches`, 9 commits squashed to 4; import conflicts in `SiteWorkspace.tsx` and the motor-court check in `placement.ts` resolved by intent, keeping main's `placedHome()` and Warwick revision 8), in review |
| `s2-keep-plan-on-overlap.patch` | MAX-4: a subdivision is kept when one home overlaps | Built; review not finished |
| `s2-one-checks-list.patch` | LIVE-6: one list of checks for every tab | Ported to main 2026-12-10 (branch `port-patches`, conflict in `SiteWorkspace.tsx` takeoff failure path resolved by intent), in review |
| `s2-typecheck-gate.patch` | PROC-1: type check in CI against a baseline | Ported to main 2026-12-10 (branch `port-patches`, baseline regenerated from 8d4fcc1), in review |
| `s2-fallback-plan.patch` | LIVE-1, LIVE-9: a fallback plan is not priced or exported; the working bar follows the whole request | Built; review not finished |

## Engine diagnoses, not applied

`engine/eng-solver-floors/` (parcel 553450 at 76.3% against a 96% floor: diagnosis, proposed patch, tests) and
`engine/eng-parking-cap/` (parking should cap homes only where the code requires it; APPLIED AND ON 12-10, release 84, see ledger MAX-2). Apply one at a
time with the engine procedure: drift check before and after, patch in a DO block with anchors, behind a parameter,
test through the browser's path, record the release. Two more are finished, each with `proposal.md`, `proposal.sql`
and `tests.sql`: `engine/eng-sale-comps/` (for-sale homes priced from sales of the same product and size, not detached
homes from townhome sales; reviewed) and `engine/eng-garage-cost/` (structured parking shown and priced by the garage
drawn, including the level below grade, without counting the garage already inside the podium rate twice).

The ground mesh (build plan steps 1 to 6) is all in the browser (`render3d`); it needs nothing from the engine.

## Known and unresolved

- `solver-floors` fails on every pull request with the one parcel above. It tests the live engine.
- Nothing merged since #498 has been confirmed on the live site: one look at 1023 21st Ave N could not establish which
  build was being served.
- Live 468 Ponder Pl: 117 of 216 stalls with no route to the street; 5525 Mt View Rd: a fallback plan with no drive
  priced and exported. Both in the ledger.
- The database is still the Small size; stored plans (the largest load reduction) are not started.
- Type-check commands `tsc -p .` and `npm run typecheck` check nothing; use `npx tsc --noEmit -p tsconfig.app.json` and
  compare against main (about 2,250 existing errors).
- Live-site automation goes one run at a time.
