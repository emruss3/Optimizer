> **Codex and any new worker:** start with `docs/handoff/2026-12-12/codex/CODEX_HANDOFF.md` (current as of
> 2026-12-12 03:30 UTC, `main` at `193440cd`); this file's Status column is updated to the same point. Rows marked
> "in progress (main Claude session, ...) - do not pick up" belong to the owner's main Claude session.

# Cursor scope: the open audit items, 2026-12-10

For Cursor, to clean up the open items on the 12-10 audit list. Written from `main` at `8d4fcc1` (PR #511) on
2026-12-10. Sources: `CLAUDE.md`, `docs/SITE_AUDIT_SCOPE_2026-12-10.md`, `docs/SITE_AUDIT_LEDGER.md`,
`docs/handoff/2026-12-10/HANDOFF.md`, `docs/handoff/2026-12-10/engine/`, the ten reports in `docs/audit/2026-12-10/`,
and the code under `src/`.

Status column rule: keep the Status column in section 5 current in the same pull request that finishes an item (merged / live-seen / in progress / waiting / not started, and whether verified or inferred).

How this file is laid out. Part 1 is what you need before you start: the rules, what not to touch, the order of work,
the owner decisions, and one table of every item. Part 2 has one brief per item, grouped by workstream. Each brief says
what is wrong (with the evidence), where it lives in the code, the fix, what not to do, and what "done" means (the
checks). The last section says how to report back.

---

# Part 1

## 1. Read this first

### What the product is

Optimizer is a site planner for housing development. A user opens a parcel on the map. The app reads its zoning and
draws the most homes the parcel can hold: single-family lots on a new street, townhome rows, or apartment buildings
with surface or structured parking. It shows the plan in 2D and 3D, grades the site, measures the site work (earthwork,
walls, paving, curb, walks, utilities), and prices the plan in a pro forma and an Excel workbook.

- The app is React and Vite, in this repository. `src/features/site-plan/` holds most of it: `SiteWorkspace.tsx` (the
  planner, about 7,600 lines), `api/` (engine calls and plan mapping), `render3d/` (grading and the 3D),
  `finance/` (the pro forma), `housing/` (home selection), `ui/` (panels).
- The plan engines are Postgres functions in the live Supabase project (`fn_generate_mf_site_plan_v2_app`,
  `fn_sf_v1_plan_app`, `fn_generate_th_site_plan_v3_app`, `fn_plan_financials_app` and others). There is no staging
  copy. **Cursor has no database access.**
- Live site: https://optimizer-omega-three.vercel.app. Pushing to `main` deploys it.

### The owner's standing rules (from `CLAUDE.md`; do not change them)

1. **Max out homes by right.** Every engine and every view works toward the most homes the site can hold by right.
   When two numbers for one plan disagree (drawn, fitted, priced), fix the lower one upward: make the plan draw and fit
   the maximum, then price what is drawn. Never tie numbers out by taking the lower count. A preference never caps
   homes. Only zoning and the legal unit cap, required parking (not a market target where the code requires none), fire
   and building code, floor plates that really fit, and buildable grading may limit the count. When something does
   limit it, say what it is and how many homes it costs.
2. **Work goes to live, and is checked on live.** Finished work is pushed to `main`, which deploys the live site. Work on
   a branch is not done. After a change deploys, look at it on live and say what you saw. Say plainly what is on live,
   what is merged but not yet seen on live, and what is still in progress. The live database is small and shared with
   the owner's own use: automated runs against live go **one at a time**, never several plan runs at once.
3. **The grading plan is the basis.** One grading plan per site: street profiles, pads, walks, tie-in slopes, walls,
   cut and fill. The 3D ground is that plan; a surface lifted, smoothed or stitched off it is a defect. Site-work cost
   comes from the quantities drawn on that plan. An allowance is used only where nothing is drawn, and is labelled as
   one. When the Grading tab, the 3D, the takeoff or the financials disagree with the plan, fix the one that disagrees.
   If the plan itself is wrong, fix the plan.
4. **The current priority** is the 3D ground as one mesh cut from the grading plan (ledger GRD-1 stage B, GP-9).
   Another agent is building it now. It is not yours; see section 2.

Text people read uses feet, inches and sq ft.

### How work is checked here

- Pull requests merge when **`build-test`** and **`fixture-gate`** pass.
- Read **`solver-floors`** on every pull request. It tests the live engine's floor-area capture and home count. A
  failure, or a drop in its numbers, is a max-units regression, not noise. On `main` at `8d4fcc1` it passes: parcel
  553450 captures 98.5% against a 96% floor (102,911 of 104,500 sq ft, most-homes basis) and draws 110 homes against a
  floor of 110; 488278 captures 97.2% against 83%. (`HANDOFF.md` still says it fails; that was before PR #509.)
- Type check: **`npx tsc --noEmit -p tsconfig.app.json`**. `main` has about 2,250 existing errors. Run it before and
  after, compare the files you touched, and add none. `npx tsc --noEmit -p .` and `npm run typecheck` check no files
  at all.
- **`npm run lint`** (eslint) covers `docs/` too. Keep any script you add under `docs/` as `.txt`.
- **`npm run test`** (vitest). Each fix adds a test, and each numbers fix adds a row to the tie-out test (NUM-12).
- **The grade harness** for anything that touches grading or the 3D: `docs/audit/2026-12-10/grade-harness/`.
  `run_measure.sh <tag> [plans]` runs the app's own grading and 3D build in vitest on eight captured plans and writes
  tables T1 to T10. It needs no server and does not touch live. Run it with tag `before` on `main` and `after` on your
  branch, and put both tables in the pull request.
- Update **`docs/SITE_AUDIT_LEDGER.md`** in every pull request (see "How to report back" at the end).
- Several agents work at once here. Work in your own branch or git worktree, rebase often (four patches are landing on
  `SiteWorkspace.tsx` now), and merge only reviewed work.

### Test parcels used throughout

| Parcel | fid | What it is |
|---|---|---|
| 1023 21st Ave N | 553602 | MUG, Urban Zoning Overlay, podium apartments: 349 homes since MAX-2 (was 310) |
| 2700 Charlotte Ave | 558613 | MUI apartments: 454 drawn, 96 fit, 515 financed |
| 2400 W Heiman St | 550510 | R6, 43 single-family lots on one new street |
| 4701 Bowfield Dr | 682644 | R8, 34 to 35 lots on a loop street |
| 451 Ponder Pl | 659512 | RM: 156 apartments, or 58 townhomes |
| 468 Ponder Pl | 659461 | RM40: 117 apartments, or 40 townhomes (mews) |
| 5525 Mt View Rd | 660125 | Apartments; the fallback-plan case |
| 2622 W Heiman St | 667574 | RM40, 32 townhomes |
| 0 Martingale Dr | 680719 | One lot on 70.73 acres; the 147-lot fill scenario |
| 0 Delk Ave | 675423 | RS5, the overlap case |
| 0 Union Hill Rd | 680001 | Subdivision with wetland |

Screenshots named in the briefs (for example `Lmv_10_plan.png`) were kept in the audit session's scratch folder and are
not in the repository. The reports in `docs/audit/2026-12-10/` quote their figures; use those.

### Stale ledger rows (fix these in the first pull request)

The ledger (last updated about 22:40 UTC on 12-10) is behind `main` on these rows. Each is on `main` and needs only its
live look:

| Row | Ledger says | Truth on `main` |
|---|---|---|
| CAP-3, SPD-4 | In PR #503 | Merged in PR #503 (`8a0f0ab`, `caf4ced`, `3e47eec`) |
| GRD-9, GP-1 | In PR #503 | Merged in PR #503 (`7184df5`) |
| MAX-4 | Built, in review | Merged in PR #504 (`95de85d`, `73e0379`) |
| LIVE-1, LIVE-9 | Built (in progress) | Merged in PR #504 (`891fb46`, `8ae19b5`); LIVE-1 has one part left |
| MAX-1 | Confirm on the next `solver-floors` run | That run passed on `8d4fcc1` (figures above) |

---

## 2. Do not touch

Another agent owns these right now. Do not edit them. You may import from the ground files. Where a brief needs one of
them, it is marked **Blocked** with the build-plan step it waits for.

| Item or files | Why |
|---|---|
| GRD-1 stage B and GP-9: the one-mesh ground. Files under `src/features/site-plan/render3d/` named `groundMesh*`, `groundRegions*`, `groundLayers*`, `curbLines*`, and `terrain.ts`, `walkGrading.ts`, `streetDetails.ts`, and the ground parts of `siteScene.ts` (inside `buildSiteModel`, from line 880) | The owner's top priority. Steps 6 to 10 of `docs/handoff/2026-12-10/ground-mesh/build-plan.md` are being built now (steps 1 to 5 are merged: PRs #505, #506, #508). Step 7 also changes the model key in `render3d/RenderView.tsx` (line 835) |
| SPD-7 (cutting the ground under paving: `cutGround`) and SPD-8 (every surface laid separately: `drape`, 722,046 lawn triangles on the 147-lot plan) | Build-plan steps 8 and 9 delete this code. Do not optimise code that is about to go |
| SPD-3 stage B (the 3D build in a web worker) | Build-plan step 10. Only stage A (main-thread staging) is yours |
| TH-3 (no curb on townhome drives; asphalt 7.8 in above the lawn for 991 ft) | GRD-2 is merged (curb on 62% of townhome drive edge). What remains is curbs as mesh lines, build-plan step 6 |
| GRD-14 (duplicate sheets) and the drawing side of 3D-1 (frontage drawn twice) | Inside the mesh build: the step 9 gate and step 8. Briefed below as Blocked |
| Patch `docs/handoff/2026-12-10/patches/s2-typecheck-gate.patch` | Being ported now. Closes **PROC-1**. Touches `.github/workflows/ci.yml`, `package.json`, `scripts/typecheck-gate.mjs`, `scripts/typecheck-baseline.txt` |
| Patch `s1-screen-fixes.patch` | Being ported now. Closes **MF-8** and **UI-3** (Compare options empty state, Escape closes only the top panel, Garage levels link, working bar on a failed context). Touches `SiteWorkspace.tsx`, `api/generateMfPlan.ts`, `api/parkingFacility.ts`, `ui/SchemesRail.tsx`, `ui/PlanFeedback.tsx`, `ui/plannerEscape.ts`, `ui/EngineWorkingBar.tsx`, `scene/garageLevels.ts`, `scene/sheetSvg.ts` |
| Patch `s2-one-checks-list.patch` | Being ported now. Closes **LIVE-6** (one list of checks for every tab). Adds `api/planChecks.ts`; touches `api/accessFinding.ts`, `ui/KpiStrip.tsx`, `ui/FlagsPanel.tsx`, `ui/GradingPanel.tsx`, `ui/UtilitiesPanel.tsx`, `SiteWorkspace.tsx` |
| Patch `s2-homes-panel.patch` | Being ported now. Closes **SF-6, SF-7, SF-9, SF-10** and the "four plain states" part of **SF-11** (one Homes button, a table of homes, zoom to the lot, refusals with numbers, Empty / Suggested / Chosen / Locked). Touches `housing/HomeStudio.tsx`, `housing/homeFacts.ts`, `housing/placement.ts`, `housing/catalogFit.ts`, `housing/starterHomes.ts`, `HomeModelNotice.tsx`, `SfV1Panel.tsx`, `components/EnterpriseSitePlannerShell.tsx`, `SiteWorkspace.tsx` and about 30 more |
| Patches `s2-keep-plan-on-overlap.patch` and `s2-fallback-plan.patch` | Already on `main` (PR #504). Do not re-apply them |
| Sending `metrics.unit_mix_drawn` to the pro forma (NUM-1) before MAX-3 is done | The pro forma would price the drawn count while the floor plates do not yet hold it (scope 6.1) |
| **The live Supabase database and every Postgres engine function or `training.ai_config` row** | Cursor has no database access. Items that need the engine are briefed anyway and marked **"Engine: owner or engine session only"**, with what the app side would need. Never read, print or store a key |

Wait for a port before you edit its files. The dependency column in section 3 says which port each batch waits on.

**Port overlaps, checked against the patch files (`git diff --stat` of each patch in `docs/handoff/2026-12-10/patches/`).**
Two files are touched by nearly every batch and by the ports: `SiteWorkspace.tsx` and `api/generateMfPlan.ts`. Keep
diffs there narrow and rebase; do not wait for them. Every other file a port touches waits for that port. These "now"
batches touch a port's file, so the named part waits:

| Batch | Item | File | Port it waits on | What can go now |
|---|---|---|---|---|
| 2 | MAX-5 | `ui/SfV1Panel.tsx`, `api/sfV1Plan.ts` | `s2-homes-panel` | The header line in `ui/ProjectPages.tsx` and `SiteWorkspace.tsx` `overviewFacts`; call the existing flood override handler through a prop, without editing `SfV1Panel.tsx` |
| 3 | NEW-3 step 3 | `api/generateMfPlan.ts` `listMfCandidates` / `enrichCandidatesWithMoney` (the patch's hunk at line 2103) and `ui/SchemesRail.tsx` | `s1-screen-fixes` | Steps 1, 2 and 4 (`sitePlanStorage.ts`, `planPattern.ts`, the session helper) |
| 4 | CAP-4 step 2 | same hunk of `api/generateMfPlan.ts`; `ui/SchemesRail.tsx` | `s1-screen-fixes` | Steps 3 to 5 |
| 8 | MAX-3 | `ui/KpiStrip.tsx` ("Concept fit") | `s2-one-checks-list` | The one-count logic and its fixture test |
| 10 | MAX-6 / MF-3 | `ui/EngineWorkingBar.tsx` | `s1-screen-fixes` | Step 3 (the sheet warning) |
| 11 | MF-4 | `api/parkingFacility.ts` | `s1-screen-fixes` | `api/connectedGarageLayout.ts` and its test |
| 22 | TH-1 step 6 | `scene/sheetSvg.ts` | `s1-screen-fixes` | The walk-to-door module and its test |
| 36 | NUM-8 | `scene/buildScene.ts`, `SiteWorkspace.test.tsx` | `s1-screen-fixes` and `s2-homes-panel` | The local reproduction |

---

## 3. Order of work

Dependencies first, then by rank (MAX and CAP rank 1, NUM 2, GRD 3, SF 4, MF 5, SPD 6, TH 7, UI 8; P0 before P1 before
P2). Each batch is one pull request unless it says otherwise. Effort: S is under a day, M is 1 to 3 days, L is a week or
more. Batches 1 to 12 can start now. Later batches wait on a port, an owner decision, the engine or the mesh, as listed.

### Now: no port or decision needed

**Batch 1. Ledger catch-up and live looks (no code; S).** One live run at a time.
1. MAX-1: record the passing `solver-floors` run; ask the owner whether it becomes a required check (S).
2. MAX-4: look at 0 Delk Ave on live (S).
3. CAP-3: count pricing calls on live at 2400 W Heiman and 1023 21st Ave N (S).
4. SPD-4, with SPD-2: draw calls and the model-reuse time on live (S).
5. GRD-9 / GP-1: look at the garage pad on 1023 21st Ave N (S).
6. LIVE-9: the working bar on 2700 Charlotte Ave (S).
7. LIVE-1, live-check part: 5525 Mt View Rd (S).
8. Look-only rows (merged, not yet seen on live): SF-1, SF-2, SF-3 (briefed in the SF group); NUM-2, NUM-3, NUM-4,
   NUM-5, NUM-7 (briefed in the NUM group); 3D-2 (no blue band beside the sidewalk, PR #499).

**Batch 2. Say what limits the count (S to M).** MAX-5's `SfV1Panel.tsx` part waits on `s2-homes-panel` (section 2,
port overlaps).
9. MAX-2, app part: show the engine's `limits` line next to the home count (S to M).
10. MAX-5: 0 Martingale Dr header says why 1 lot against "307 max" (S).

**Batch 3. Signed-out visitors make no session calls (S).** The `listMfCandidates` guard and the schemes-rail sentence
wait on `s1-screen-fixes`; the rest goes now.
11. NEW-3 with CAP-4 step 1: no `site_plans`, `fn_list_mf_candidates` or `fn_plan_pattern` call without a session (S).

**Batch 4. Fewer engine calls per parcel open (M).** Step 2 (the schemes-rail money calls) waits on `s1-screen-fixes`,
which rewrites the same hunk of `enrichCandidatesWithMoney`; steps 3 to 5 go now. After batch 3.
12. CAP-4 steps 2 to 5: a fixed number of money calls for the schemes rail, shared in-flight calls, Financials-only
    reads loaded on their tab, no blind retry on heavy calls (M).

**Batch 5. The tie-out test (M).** Build it now; every later numbers fix adds a row.
13. NUM-12 (M).

**Batch 6. Floor plates fit the real facade (M).**
14. MF-1, app part (M).

**Batch 7. One per-floor schedule (L).**
15. MF-2, app part: the fixture test now (step 3); drawing the engine schedule when the engine returns it (L).

**Batch 8. One home count (L).** After batches 6 and 7, and the `KpiStrip.tsx` edit after `s2-one-checks-list`.
16. MAX-3: one count read by the header, KPI bar, Financials and Excel (L).

**Batch 9. Price what is drawn (M).** After batch 8 only.
17. NUM-1: send the drawn mix, guarded so it never prices fewer homes than fit (M).

**Batch 10. Rework-to-fit is never silent (M).** The working-bar message waits on `s1-screen-fixes`
(`EngineWorkingBar.tsx`); the sheet warning goes now.
18. MAX-6 / MF-3, app part: the warning now (step 3); the rework call when the engine returns `pending` (M).

**Batch 11. The garage holds what the plate holds (L).** The `parkingFacility.ts` edits wait on `s1-screen-fixes`;
`connectedGarageLayout.ts` can start now. Must land before batch 18 (LIVE-4 sends the garage quantities this draws).
19. MF-4, app part: arms on their own axes, ring aisle, ramp with landings (L).

**Batch 12. Townhome site work from the drawn site (M).**
20. NUM-6 = GP-4 = TH-2: send the townhome takeoff instead of the per-lot allowance (M).

### After `s2-typecheck-gate` (PROC-1) lands

**Batch 13.**
21. PROC-2: the `solver-floors` reporting change in CI (S).

### After `s2-one-checks-list` (LIVE-6) lands

**Batch 14. Small site-work number fixes (S each; may be one PR or several).**
22. GP-6: earthwork cost on the Grading tab when a plan has no walls (S).
23. GP-3: disturbed area no larger than the site (S).
24. NUM-10, the rest: one acreage, the stormwater fee (S each).
25. GP-5, report half: report floors below existing ground and their cuts (S).
26. GRD-10, unblocked part: one driveway grade limit on the screen and the panel (S).

**Batch 15.** If batch 24 has landed, re-measure first: one grade per revision may change the Grading tab's figures.
27. GP-7 / 3D-7: the Grading tab and the 3D evidence panel read the same grade (S to M).

**Batch 16.** On top of batch 12.
28. LIVE-5: townhome utilities, parking and built area stop reading zero (M).

**Batch 17. A plan with no access fails its checks (S to M).**
29. LIVE-1, last part: a kept plan with no drive to the street shows a failing check and is flagged on Financials (S).
30. NEW-2, app part: "No street access on record" on a parcel that fronts a street; move the notice off the 3D and the
    Grading table (S to M).

### After `s1-screen-fixes` (MF-8, UI-3) lands

**Batch 18.**
31. LIVE-4 = GP-2, app part: send garage levels and basement excavation quantities; show the basement on the Grading
    tab (M). The engine switch stays off until the owner turns it on.

**Batch 19.**
32. LIVE-3, app part: send `home_mix` so sale comps are by product (M). The engine switch stays off until the owner
    turns it on.

**Batch 20.**
33. NUM-9: one parking line instead of five counts (M). After batch 18.

### Now, lower rank (no port needed)

**Batch 21. One length, one view (S each).**
34. LIVE-8: one driveway and service length on a one-lot plan (S to M).
35. LIVE-10: the empty Schedule tab; the same-address search (S each).
36. 3D-9: street view inside a home, the Front entry view, a parking pad across the pond (S each).

**Batch 22. Townhome front walks (M).** Drawing the walks on the 2D sheet (`scene/sheetSvg.ts`) waits on
`s1-screen-fixes`.
37. GRD-6 = TH-1 = 3D-4, app part: the walk-to-door module and its test; wiring into the ground waits for mesh step 7 (M).
38. 3D-5, now part: garage apron finish and width in the alley (S).

**Batch 23. Entry walks (S to M).**
39. SPD-9: the entry-walk search keeps its time budget (S to M).
40. GRD-8, search part: a usable result when the search times out; the perimeter fallback (M).

**Batch 24. Grade once per plan (S to M).**
41. SPD-5 = NUM-11 = GP-8, step 1: one grade per plan revision in the workspace. Passing it into the 3D waits for mesh
    step 7 (batch 39) (S to M).

**Batch 25. The page does not freeze in one task (M).**
42. SPD-3 stage A: yield between grading and the model build (M).

### After `s2-homes-panel` (SF-6 to SF-11) lands

**Batch 26. Small home-panel follow-ons (S each).**
43. NEW-1: one count of unassigned lots in both looks (S to M).
44. TH-4: no home buttons on townhome plans where no design can be chosen (S).
45. SF-11, the rest: homes without a height limit, the panel remembers its tab, stock plans Apply (S to M each).

**Batch 27.**
46. SF-8: fill all lots with a mix (M to L).

**Batch 28.**
47. UI-1 = 3D-10: the plan gets the larger share of the screen (M).

**Batch 29.**
48. UI-2: state kept across tab switches; reload keeps unsaved home choices (S to M).

### After an owner decision or engine switch

**Batch 30.** After the owner turns on LIVE-3's engine switch.
49. SF-5: the automatic mix uses price (M).

**Batch 31.** After owner decision on products.
50. SF-4: lots and catalogue designed for each other (M code; L for new designs).

**Batch 32.** After batch 6 and the owner's travel-distance limit.
51. MF-6: exit travel distance checked (M).

**Batch 33.** After batch 11.
52. MF-9: building summary for a developer (M).
53. MF-10: legend, plan basis and wording read from the plan (S each).

### Lower priority, any time

**Batch 34.** After `s2-one-checks-list` (it rewrites `KpiStrip.tsx`).
54. UI-4: fewer hedges; no internal tags on screen (M).
55. Look: the rendered look's materials (S to M). Check after mesh steps 7 and 8 first.

**Batch 35.**
56. SPD-10: a smaller first bundle; flat far trees (M).

**Batch 36.** After `s1-screen-fixes` and `s2-homes-panel` (both touch `scene/buildScene.ts`).
57. NUM-8: a manual edit flows downstream (M to L).

**Batch 37.** Write now; run on live only in a quiet window the owner agrees.
58. CAP-5: the load-test script and a load view (S to M).

### After the engine half exists (engine: owner or engine session only)

**Batch 38. App halves (one PR each).**
59. CAP-2, app part: show "Updating to the current engine" for a stored plan (S to M).
60. CAP-6, app part: one job queue for long work (L).
61. CAP-4 step 6: use the bundled light-lookup function behind a flag (S).

### After the ground-mesh steps land (one PR each)

**Batch 39.**
62. SPD-5 = NUM-11 = GP-8, step 2: pass the workspace's grade into the 3D build (after step 7) (S to M).
63. GRD-5: re-measure aprons and front walks; fix what still climbs (after step 7) (S).
64. 3D-5, height part (after step 7) (S).
65. GRD-12 = 3D-6: the site drive meets the public street (after step 8) (M).
66. 3D-1: frontage drawn once (after step 8) (M).
67. GRD-14: duplicate sheets (inside step 9; check its gate) (S).
68. GRD-10, plan part: driveways at or under 12% in the plan (after the mesh releases `terrain.ts`; owner decision on
    walk level) (M).
69. GRD-11: sidewalks to the owner's grade rule (owner decision first) (S to M).
70. GRD-13: retaining-wall pieces between houses (M).
71. GP-5, plan part: walls or lower pads where floors sit below ground (M to L).
72. SPD-6: a faster wall scan, same walls (M).

### Engine: owner or engine session only (no Cursor code; briefs say what the app needs)

- LIVE-2 (468 Ponder stalls with no route), MF-7 (surface lots over-parked), LIVE-7 (no land price), CAP-7 (research
  off production), CAP-8 (database size), and the engine halves of CAP-2, CAP-4, CAP-6, MAX-2, MAX-6, MF-1, MF-2, MF-4,
  MF-6, LIVE-3, LIVE-4, GRD-6, GRD-8 and NEW-2.

---

## 4. Owner decisions

These block or shape items. Ask the owner; do not decide them in code.

| # | Decision | The choice | Effect | Blocks |
|---|---|---|---|---|
| 1 | Sidewalk grade rule | Walks at 5% or less, or 8.33% ramps with landings drawn | Sets the walk check limit and how walks are graded; 13 of 16 public walks run 8.3 to 8.9% today | GRD-11 |
| 2 | Walk level on steep streets | Keep walks at the street profile, or lower them to meet driveways | Since the driveway-mouth fix, walks at 4701 Bowfield sit about 31 in high and the worst driveway is 40.9% | GRD-10 plan part |
| 3 | Single-family product | Which lot widths to design for (40, 50, 60 ft front-load; alley product), and whether to commission new front-load designs | Products fitted to by-right lots; never widen lots and cut the count | SF-4; helps SF-8 |
| 4 | Engine work in other sessions' areas | Who fixes surface parking and the townhome mews walk | Surface lots stop at the requirement (468 Ponder near 161 stalls, not 216); townhome doors get walks | MF-7, LIVE-2, GRD-6 engine half |
| 5 | Database size | Large (2 dedicated cores, about $110 a month) now, XL for launch; about 2 minutes down | More engine slots; changes every load-test number | CAP-8; then CAP-5 |
| 6 | Research off production | A second Supabase project for training and experiments (about $15 to $110 a month) | Removes about half the top database load | CAP-7 |
| 7 | Load test on live | A quiet window on live, or a test on a copy | CAP-5 can run | CAP-5 run |
| 8 | Turn on sale comps by product (`sale_price_by_product.on`) | **On** (2026-12-11, owner yes); `dense_then_widen` still open/false | Detached homes priced from detached sales (Bowfield $214 to $170 a sq ft) | SF-5; LIVE-3 on live |
| 9 | Turn on garage cost (`mf_garage_cost.enabled`) and load a garage rate | On after the app sends the quantities | The garage and the basement get cost lines (553602 basement 27,703 CY, about $893,421 plus $1,154,500 export) | LIVE-4 / GP-2 on live; NUM-9 structured count |
| 10 | Make `solver-floors` a required check; raise 488278's floor (97.2% against 83%) | Yes or no | A red check blocks merges; floors only ratchet up | MAX-1, PROC-2 |
| 11 | Market parking outside the overlay, and the frontage drafter | Keep the market ratio as a stand-in for the code minimum, or use the code; fix the drafter that sizes buildings to stalls | 468 Ponder draws 101 to 117 homes against a legal cap of 134 | MAX-2 engine parts |
| 12 | Exit travel-distance limit | **Answered 2026-12-11** (owner: "Just whatever the code is."): IBC 2024 Table 1017.2 Group R — **250 ft** sprinklered (NFPA 13/13R), **200 ft** unsprinklered. Dead ends Table 1020.4: 50 / 20 ft. The 125 ft in `apartmentCore.ts` is the single-exit path limit (1006.3.3 / Metro local), not this case. | Stairs added where travel is too long; say how many homes they cost | MF-6 |
| 13 | Land price | Ground-up targets and one land rule; NUM-2 currently keeps $0 land and labels it | The residual shows as a number; land comps listed | LIVE-7 |
| 14 | Attached townhome library | Commission designs by width, or hide the home buttons | Offer designs instead of hiding the buttons | TH-4 |
| 15 | Stock plans Apply | Wire it as an outline study, or delete the dead path (S) | | SF-11 rest |
| 16 | Reload recovery | A browser convenience, or a saved draft on the server | | UI-2 reload part |
| 17 | New ledger rows | Add NEW-1 to NEW-3 as LIVE rows; add rows for the unnumbered report findings listed at the end of the SF, TH and UI group | Tracked like the rest | Bookkeeping |

Already settled: the pro forma home count (scope decision 3). The owner said "max out units" on 12-10: the plan is
raised to the maximum and the pro forma prices what is drawn. Anonymous sign-in: the owner does not want it (NEW-3).

---

## 5. Every item

One row per item. Items that appear under several IDs are one row, with the other IDs in brackets; close all of them in
the ledger together. Status values: **merged** (PR number); **live-seen** (PR number, date); **in progress** (branch or
PR); **waiting on owner** (which decision); **waiting on engine**; **waiting on ground mesh**; **not started**. Mark each
as **verified** or **inferred**. Filled from `docs/SITE_AUDIT_LEDGER.md`, merged PRs on `main`, and open PRs/branches;
where the ledger lags `main`, git wins. "Engine" means the item needs the live database: owner or engine session only.
Snapshot date: 2026-12-12 (~03:30 UTC, 9:30 PM CT 12-11), `main` at `193440cd` (PR #589); earlier snapshot 2026-12-11 at `4561c6dd`. Not rows here, both main Claude session: GRD-15 (1011 21st Ave N ground) and GRD-16 (water away from homes). Engine rows updated 2026-12-12 ~04:50 UTC at `c2b19a01` (#594). Also not rows here, Claude engine thread: MF-11 engine half (building code counts real stories) **ON** and live-seen 2026-12-12 (#594; 1011 21st Ave N Checks "All 6 checks pass"); GRD-1 court tie engine half **ON** 2026-12-12 (#594); MAX-7 engine garage-parking option on live, switched off (#570).

| ID | Title | Priority | Effort | Status | Batch |
|---|---|---|---|---|---|
| MAX-1 | `solver-floors` gate on parcel 553450 | P0 | S | waiting on owner (decision 10); `solver-floors` green on main `193440cd` (553450 at 110 homes, 98.5% capture, app plan call 17.5 s); homes floor reopened on timeouts — verified (check runs + ledger); claimed: Claude engine thread (branch `claude/project-thread-4q3tn3`) | 1 |
| MAX-2 | Parking caps homes where the code requires none | P0 | M (app S to M) | live-seen (#518 app on 553602, 2026-12-11; engine 2026-12-10). Owner ruling 2026-12-11 "multifamily plans are parked" replaces its premise for multifamily; limit wording redone in #571 (live-seen) and #589 (merged 2026-12-12, not live-seen); engine switch `mf_parking_binds` still on per ledger and may now disagree with the ruling (owner) — verified (git + CLAUDE.md); wording: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up; engine: Claude engine thread | 2 (engine parts: Engine) |
| MAX-3 | Floor plates fit fewer homes than the building holds | P0 | L | live-seen (#537, 2026-12-11); not Done: plates draw 305 of 349 at 1023 21st and 109 of 127 at 1011 21st (build `45247a1`, the #579 merge); 2700 Charlotte not opened; 1011 raise: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up; waits on MF-2 switch — verified (ledger + live look) | 8 |
| MAX-4 | 0 Delk Ave draws nothing: one overlap rejects the plan | P0 | S | live-seen (#504, 2026-12-10) — verified (ledger Done); rechecked 2026-12-12 at `193440cd`, no change | 1 |
| MAX-5 | 0 Martingale Dr: 1 lot of "307 max" with no reason | P1 | S | merged (#518, 2026-12-11); 0 Martingale live look not recorded; ledger row still says Built — verified (git) | 2 |
| MAX-6 (MF-3) | Rework-to-fit skips silently | P0 | M | merged (#515 app); not live-seen; engine `pending` + `fn_mf_rework_to_fit_app` on live, switched off (`mf_rework_pending_off_2026-12-11`, #553); app half (call it on the long path) not started — verified (ledger + RELEASES.md); engine: Claude engine thread | 10 |
| MF-1 | Fit study rejects 232 of 310 homes | P0 | M app + M engine | live-seen (#523/#531, 2026-12-10); Not Done (building stack floors); engine squaring on live, switched off (`mf_square_ring_off_2026-12-11`, #553), not a clear win yet — verified (ledger); engine: Claude engine thread | 6 |
| MF-2 | Engine and floor plate count homes per floor separately | P0 | L | merged (#516 app); engine `mf_floor_schedule.on` on live, switched off (`mf_floor_schedule_off_2026-12-11`, #553); app half (read and draw it) not started, overlaps the 1011 plate raise (main Claude session): coordinate first — verified (ledger); engine: Claude engine thread | 7 |
| MF-4 | Garage counted at 303 sq ft a stall, drawn at 392; no ramp | P0 | L app + M engine | live-seen (#526/#530, 2026-12-11 app); engine per-arm bays on live, switched off (`mf_garage_bays`, #570); waiting on owner switch — verified (RELEASES.md) | 11 |
| MF-6 | Exit travel distance not checked | P1 | M | live-seen: exit travel (#572, seen #578) and stair density (#581, seen #584), build `674c527`, 553602 R2 180 ft vs 250, +2 stairs, 1 home/floor; engine half pending — verified (ledger) | 32 |
| MF-7 | Surface lots over-parked | P1 | M | in progress, engine on live: long double-loaded bays (#483), compact lot and stall target in the UZO, drawn lot kept where a redraw paves 40%+ more (#546); 53-parcel battery 379 to 337 sq ft per stall, no homes lost — verified (ledger); claimed: Claude parking thread (branch `claude/project-thread-r38p64`) | Engine |
| MF-9 | Building summary for a developer | P2 | M | not started — verified (ledger); free (Codex handoff) | 33 |
| MF-10 | Legend, plan basis and wording | P2 | S each | not started; wording files (`planBasisText`, `overviewLimits`, `countLimits`) changed by #565, #571, #589: rebase on #589 — verified (ledger + git); free (Codex handoff) | 33 |
| CAP-2 | Stored plans | P0 | M engine; S to M app | not started; waiting on engine first — verified (ledger) | 38 (engine first) |
| CAP-3 | Price once per plan | P1 | S | live-seen (#503, 2026-12-10); reopened (Bowfield abort) — verified (ledger); free (Codex handoff) | 1 |
| CAP-4 | Fewer engine calls per parcel open | P1 | M | live-seen (#524 step 1, 2026-12-11); merged (#535 steps 2–5), not Done; step 6 engine function on live, switched off (`parcel_open_bundle_off_2026-12-11`, #553); app half not started (free, behind the switch) — verified (RELEASES.md); engine: Claude engine thread | 3, 4, 38 |
| CAP-5 | Load test and a load view | P1 | S to M | waiting on owner (decision 7: quiet window / copy) — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | 37 |
| CAP-6 | One job queue for long work | P1 | L | not started; waiting on engine first — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | 38 (engine first) |
| CAP-7 | Research off the production database | P1 | M | waiting on owner (decision 6: research off production) — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | Engine |
| CAP-8 | Database size | P0 | Minutes | waiting on owner (decision 5: database size) — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | Owner |
| SPD-3 | Page freezes while the 3D model builds (stage A) | P0 | M | stage A merged (#556, 2026-12-11), not live-seen (2400 W Heiman not opened); stage B (mesh step 10): in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up — verified (git + ledger) | 25 |
| SPD-4 | Instanced homes | P0 | S | live-seen (#503, 2026-12-10) — verified (ledger Done); rechecked 2026-12-12 at `193440cd`, no change | 1 |
| SPD-5 (NUM-11, GP-8) | Grading computed twice from two data objects | P1 | S to M | step 1 live-seen (#558, seen #562, build `c41a7f0`); step 2 (hand the grading to the 3D): in progress (main Claude session, branch `gm-speed`, not pushed; patch `docs/handoff/2026-12-12/codex/patches/gm-speed.patch` commit 3) - do not pick up — verified (ledger + patch) | 24, then 39 |
| SPD-6 | Wall scan is two thirds of grading | P1 | M | in progress (main Claude session, branch `gm-speed`, not pushed; patch commit 2, wall scan from arrays) - do not pick up — verified (patch) | 39 |
| SPD-9 | Entry-walk search takes most of 10 s at 451 Ponder | P1 | S to M | live-seen (#560 + #573, build `45247a1`): 451 Ponder Grading ready in 0.5 s, no minute freeze; one 5.45 s task on first 3D open remains (mesh speed: main Claude session); ledger row still says In PR — verified (live look) | 23 |
| SPD-10 | 3.5 MB first bundle; far trees a third of triangles | P2 | M | not started — verified (ledger); bundle split free (Codex handoff); far-trees part touches `siteScene.ts`: ask the main Claude session | 35 |
| NUM-1 | Drawn, fitted and priced home counts differ | P0 | M | live-seen (#555; 349 at build `1b4cd85`, recorded #566) — verified (ledger Done) | 9 |
| NUM-6 (GP-4, TH-2) | Townhome pro forma ignores the drawn site | P1 | M | live-seen (#522, 2026-12-10) — verified (ledger Done); rechecked 2026-12-12 at `193440cd`, no change | 12 |
| NUM-8 | A manual edit changes nothing downstream | P1 | M to L | not started — verified (ledger); free (Codex handoff) | 36 |
| NUM-9 | Five parking counts on one page | P2 | M | live-seen (#542, 2026-12-11); surface-plan record merged (#565, ledger row NUM-9s still says Built); garage pricing closed by #547 — verified (git + ledger) | 20 |
| NUM-10 | Acreage, disturbed area, stormwater fee, earthwork without walls | P2 | S each | live-seen (#525 a/b/d, 2026-12-11); (c) app merged (sends `impervious_sf`); engine fee on live, switched off (`proforma_impervious_fee_off_2026-12-11`, #553) — verified (ledger); engine: Claude engine thread | 14 |
| NUM-12 | Tie-out tests | P1 | M | merged (#520, #565, #589). Batch 14 extension in progress (`codex/num12-tieouts`). Verified locally on 550510 and 667574 for impervious area, subdivision pricing mix and townhome earthwork without walls. Live checks pending | 5 |
| LIVE-1 | Fallback plan shown, priced and exported | P0 | S | live-seen (#504/#521, 2026-12-10); reopened on the Mt View first-layout sentence: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up — verified (ledger) | 1, 17 |
| LIVE-2 | 468 Ponder: 117 of 216 stalls with no route | P0 | M | in progress: engine draws 161 stalls on long bays (cohort cmp3_1211); reach check reads drive holes (#548 merged); not yet re-seen on live — inferred; claimed: Claude parking thread (branch `claude/project-thread-r38p64`) | Engine |
| LIVE-3 | Detached homes priced from townhome sales (app side) | P0 | M | engine **ON** live 2026-12-11 (release `sale_price_by_product_on_2026-12-11`); app merged (#519); SF-5 `price_by_plan` merged (#574); `dense_then_widen` still false — verified (RELEASES.md + git) | 19 |
| LIVE-4 (GP-2) | Garage has no cost line; basement not excavated | P0 | M | live-seen garage cost (#547) and no negative line (#554), 2026-12-11; engine fold on (`proforma_garage_fold_on_2026-12-11`, #553); ledger row still names branch garage-cost; GP-2 basement on the Grading tab not started, garage display: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up — verified (git + live looks) | 18 |
| LIVE-5 | Townhome utilities, parking and built area read zero | P0 | M | partial live-seen (#577, seen #580, 2026-12-11): Built SF 139,200 and Utilities 58 homes / not-evaluated outfall on 451 Ponder Neighborhood, build `1f536cb`; parking ratio still open; 451 Ponder now opens as 156 apartments, so pick the Neighborhood scheme to repeat the look — verified (ledger) | 16 |
| LIVE-7 | No land price returned | P1 | M | waiting on owner (decision 13: land price) — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | Engine |
| LIVE-8 | One house, three distances to the street | P1 | S to M | merged (#557, 2026-12-11); 0 Martingale live look not done; ledger row still says Built (in review) — verified (git) | 21 |
| LIVE-9 | "Queued" bar with no outcome | P1 | S | live-seen (#504, 2026-12-10) — verified (ledger Done); rechecked 2026-12-12 at `193440cd`, no change | 1 |
| LIVE-10 | Empty Schedule tab; same-address search | P1 | S each | merged (#557, 2026-12-11); live look (2400 W Heiman Schedule tab, 43 rows; Martingale same-address search) not done; ledger stale — verified (git) | 21 |
| GRD-5 | Aprons and front walks climbing from the door | P0 | S | merged (#501 partly); remaining part in the ground mesh: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up — verified (ledger) | 39 |
| GRD-6 (TH-1, 3D-4) | Townhome front walks end in the lawn | P0 | M app + M engine | app half merged (#559); engine half on live, `th_walks.live` ON 2026-12-11 23:05 UTC by owner decision (#568); next: the app reads `walks` (not built) — verified (RELEASES.md); claimed: Claude parking thread (branch `claude/project-thread-r38p64`) | 22 (wiring 39) |
| GRD-8 | Apartment entries with no walk | P1 | M | search part merged (#560, live-seen with #573); frontage-gap fix in progress (PR #576, `cursor/entry-walk-frontage-gap-ebd1`: conflicts with main, no check runs); #576 reports 451 Ponder 0 of 3 entries connected on live — verified (gh) | 23 |
| GRD-9 (GP-1) | Garage inside a building graded as a sloped lot | P1 | S | live-seen (#503, 2026-12-10) — verified (ledger Done); rechecked 2026-12-12 at `193440cd`, no change | 1 |
| GRD-10 | Driveways over 12% in the plan | P1 | M | live-seen screen (#525, 2026-12-11); plan half in the ground mesh: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up; walk level waiting on owner (decision 2) — verified (ledger) | 14, 39 |
| GRD-11 | Sidewalks at ramp grade | P1 | S to M | waiting on owner (decision 1: sidewalk grade rule) — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | 39 |
| GRD-12 (3D-6) | Site drive not meeting the street | P1 | M | in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up; step 8 merged (#569); seen on live: no curb returns and no walk across drive mouths, 1023 21st drive crossing torn (grass through the apron) — verified (live look); engine court drive tie (handoff C) **ON** 2026-12-12 (#594, 5 ft drive-mouth tolerance): as anon, 5525 Mt View Rd drive 17.4% -> 11.5%, court down 5.5 ft, homes kept; 468 Ponder, 2622 W Heiman, 1023 21st unchanged (met by the drive) — verified (RELEASES.md); app side needs no change | 39 |
| GRD-13 | Retaining wall pieces between houses | P2 | M | in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up; wall work in patch `gp-st` failed review (`docs/handoff/2026-12-12/codex/patches/`) — verified (patch) | 39 |
| GRD-14 | Duplicate sheets | P2 | S | not started; main Claude session's area (ground mesh step 9) - do not pick up — verified (ledger + section 2) | 39 |
| GP-3 | Disturbed area larger than the site | P2 | S | live-seen (#525, 2026-12-11) — verified (ledger Done); rechecked 2026-12-12 at `193440cd`, no change | 14 |
| GP-5 (3D-8) | Floors below existing ground, cuts to 6 ft, no walls | P1 | S report; M to L plan | live-seen report (#525, 2026-12-11); plan half in the ground mesh: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up — verified (ledger) | 14, 39 |
| GP-6 | No earthwork cost on the Grading tab without walls | P2 | S | live-seen (#525, 2026-12-11) — verified (ledger Done); rechecked 2026-12-12 at `193440cd`, no change | 14 |
| GP-7 (3D-7) | Grading tab and 3D evidence panel disagree | P1 | S to M | live-seen (#567, 2026-12-11); 553602 walk.steps 0 on Grading and Grade evidence, build `e88d8f5` — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | 15 |
| 3D-1 | Frontage drawn twice | P0 | M | main Claude session's area (the drawing side is inside the ground mesh; step 8 merged #569); no separate fix started - do not pick up — verified (section 2 + ledger) | 39 |
| 3D-5 | Garage aprons read as a sidewalk in the alley | P0 | S to M | asphalt aprons merged (#559), not live-seen (451 Ponder alley: pick the townhome scheme, the parcel now opens as apartments); ledger still says In PR; lip and height part in the ground mesh: in progress (main Claude session, `claude/eager-bell-SSYei`) - do not pick up — verified (git) | 22, 39 |
| 3D-9 | Street view inside a home; empty Front entry; pad across the pond | P1 | S each | merged (#557 app parts 1–2); live look not done; pond pad is engine — verified (git) | 21 |
| SF-4 | Lots and catalogue not designed for each other | P1 | M code; L designs | waiting on owner (decision 3: SF product / lot widths) — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | 31 |
| SF-5 | Auto mix ignores price | P1 | M | merged (#574, 2026-12-12): engine switch on, Homes panel uses `price_by_plan`, starter margin ranking; auto-mix not yet rewired to pass margins at solve; not live-seen — verified (git); last owner Cursor (`-7445`) | 30 |
| SF-8 | Fill all lots with a mix | P1 | M to L | merged (#586, #587, #588; last 2026-12-12 03:05 UTC): All-lots fill from a target mix, starter designs, all-lots replace scope; Cursor's open PR #590 records 2400 W Heiman Fill 5 of 5 (43 homes) on live at build `193440c`; not yet in the ledger on main — verified (gh); in progress: Cursor (`-86be`) | 27 |
| SF-11 (rest) | No homes without a height limit; panel forgets its tab; stock Apply | P2 | S to M each | panel session **Done** on live (#582, Heiman `b2229d4`); height fallback **Merged** only (not live-seen — needs a no-height parcel); stock Apply waiting on owner (decision 15); reload waiting on owner (decision 16) — verified (ledger + decisions); rechecked 2026-12-12 at `193440cd`, no change | 26 |
| TH-4 | Home buttons on townhome plans with no design to choose | P2 | S | waiting on owner (decision 14: attached townhome library) — inferred (no ledger row; decisions table); rechecked 2026-12-12 at `193440cd`, no change | 26 |
| UI-1 (3D-10) | The plan gets under a quarter of the screen | P1 | M | in progress: Cursor (`-86be`, branch `cursor/ui1-plan-screen-share-86be`, 1 commit 2026-12-12 03:33 UTC, no PR yet) — verified (git); the 3D toolbar is the main Claude session's (#554): coordinate | 28 |
| UI-2 | State lost on a tab switch; reload drops home choices | P1 | S to M | not started; reload part waiting on owner (decision 16) — inferred (no ledger row; decisions table); tab-switch part free (Codex handoff); rechecked 2026-12-12 at `193440cd`, no change | 29 |
| UI-4 | Too many hedges; internal tags on show | P2 | M | not started — inferred (no ledger row); do not reword the #589 multifamily limit lines | 34 |
| Look | The rendered look's materials | Unranked | S to M | merged (#499 partly); materials not started — verified (ledger); non-ground materials free (Codex handoff), ground materials are the main Claude session's; rechecked 2026-12-12 at `193440cd`, no change | 34 |
| PROC-2 | `solver-floors` fails and is merged past | Process (tied to MAX-1, P0) | S | merged (#517); waiting on owner (decision 10, with MAX-1) — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | 13 |
| NEW-1 | Two looks give two counts of empty lots (2400 W Heiman) | P1 (suggested) | S to M | **Done** LIVE-13 (#582); live `b2229d4` Review=Illustrated **"5 lots are empty…"** — verified (ledger); rechecked 2026-12-12 at `193440cd`, no change | 26 |
| NEW-2 | "No street access on record" on a parcel that fronts a street | P1 (suggested) | S to M | live-seen app (#521, 2026-12-11 as LIVE-11); engine checked in #570: "no street access" is correct (W Heiman St is 820 ft away, across another owner's lot), so no engine change; ledger LIVE-11 marked Done (2026-12-12) — verified (#570) | 17 |
| NEW-3 | Signed-out visitors get 401s on every parcel | P2 | S | live-seen (#524, 2026-12-11 as LIVE-12 / CAP-4 step 1); 553602 and the Saved Plans line not yet seen — verified (ledger) | 3 |

70 items. Also checked in batch 1, with no brief of their own: SF-1, SF-2, SF-3, NUM-2, NUM-3, NUM-4, NUM-5, NUM-7,
3D-2 and SPD-2 (live-seen 2026-12-10 per ledger). Not for Cursor: GRD-1 stage B, GP-9, SPD-7, SPD-8, TH-3, PROC-1, MF-8,
UI-3, LIVE-6, SF-6, SF-7, SF-9, SF-10 (section 2; several of these are now on main — see ledger).

---

# Part 2: the briefs

The briefs are grouped by workstream. Each group's opening paragraph keeps its own suggested order for context;
**section 3 is the order to follow.** All paths are under `src/features/site-plan/` unless they start with `src/`,
`docs/`, `scripts/` or `supabase/`. Line numbers were read on `main` at `8d4fcc1`; check them before you edit.

Some items were briefed by two or three groups (NUM-6 / GP-4 / TH-2; SPD-5 / NUM-11 / GP-8; LIVE-4 / GP-2;
GRD-6 / TH-1 / 3D-4; NUM-10 / GP-3 / GP-6). The briefs are kept as written, because each adds evidence or checks. Read
all of them before you start, build the item once, and close every ID in the ledger together. Where they disagree,
this rule settles it: for SPD-5 / NUM-11 / GP-8, step 1 (one grade per plan revision inside the workspace, no change to
`terrain.ts`, `siteScene.ts` or `RenderView.tsx`'s model key) can go now as batch 24; handing that object to the 3D
waits for mesh step 7 (batch 39), because step 7 changes the model key and how the 3D keeps its graded arrays.

---

## MF (multifamily) and MAX (the most homes the site can hold)

This group is about one thing: the plan must draw, fit and price the most homes the site can hold by right, and
show one count for them. Today an apartment plan has three counts: homes drawn by the engine, homes the floor
plates show to fit, and homes the pro forma finances (1023 21st Ave N: 310 / 78 / 349; 2700 Charlotte Ave:
454 / 96 / 515, `docs/audit/2026-12-10/live_mf.md` section 2). The owner's rule (`CLAUDE.md`) is to fix the
lower number upward: make the floor plates and the garage hold what the building holds, then price what is drawn.
Never settle the count by taking the lower figure, and never let a preference (a market parking target, a tidy
layout) cap homes. Order of work: (1) close the bookkeeping on what is already done or nearly done (MAX-1, MAX-4,
MAX-2 app side); (2) MAX-5, a small header fix; (3) the core: MF-1 and MF-2, which together are MAX-3; (4) MF-3
(same item as MAX-6); (5) MF-4 garage layout; (6) MF-6 exits; (7) MF-9 and MF-10 screen work. Engine items are
written up so the app side is ready, but Cursor has no database access: those parts are for the owner or an engine
session only.

### Before you start

- Read `CLAUDE.md`, `docs/SITE_AUDIT_SCOPE_2026-12-10.md` sections 4.5 and 6.1, `docs/SITE_AUDIT_LEDGER.md`
  (MAX and MF tables), `docs/audit/2026-12-10/mf.md` and `docs/audit/2026-12-10/live_mf.md`.
- The figures below are quoted from those files. Several were measured before the parking switch (MAX-2) was turned
  on at about 22:11 UTC on 12-10. After it, 1023 21st Ave N draws 349 homes, not 310 (ledger MAX-2). Re-measure
  before you quote a "before" number in a pull request.
- Type check: `npx tsc --noEmit -p tsconfig.app.json` (about 2,250 errors on `main`). Compare the files you touched
  before and after; add none. `tsc -p .` and `npm run typecheck` check nothing.
- Pull requests merge when `build-test` and `fixture-gate` pass. Read `solver-floors` on every pull request: it
  tests the live engine. On `main` at 8d4fcc1 (PR #511) it passes: 553450 capture 98.5% against 96% (102,911 of
  104,500 sq ft, most-homes basis), 553450 homes 110 against a floor of 110, 488278 97.2% against 83% (read from
  the job log on 12-10). A drop in those numbers is a max-units regression.
- Live site: optimizer-omega-three.vercel.app. The live database is small and shared with the owner. Run live
  checks one at a time, never several plan runs at once. Text people read uses feet, inches and sq ft.
- Update `docs/SITE_AUDIT_LEDGER.md` in every pull request. An item is Done only when it is on `main`, re-measured,
  and seen on the live site where it shows.

### MAX-1: `solver-floors` gate on parcel 553450

- Priority P0, rank 1 (scope 6.1; PROC-2 points here). Ledger: "Switched on 2026-12-10 at the owner's word ...
  Confirm on the next `solver-floors` run". Effort S (what remains).
- What was wrong: the CI check `solver-floors` failed on 27 of the last 30 commits. Parcel 553450 (RM40, 110 homes
  by right; no street address in the reports) captured 76.3% of buildable floor area (102,911 of 134,850 sq ft)
  against a 96% floor (scope MAX-1). The diagnosis (`docs/handoff/2026-12-10/engine/eng-solver-floors/proposal.md`
  section 1) found nothing lost: the engine draws 110 homes, the by-right maximum, and the gate was measuring against
  the corner of the frontier that holds 87 large homes. The fix measures against the most-homes corner (104,500 sq ft)
  and adds a homes floor.
- What is done: engine function `fn_mf_capture_basis` live, switch `mf_capture_basis.objective_aware` on
  (`docs/handoff/2026-12-10/engine/RELEASES.md`). `scripts/db-battery/run.mjs` reads `fn_mf_capture_basis` (lines
  118 to 132) and checks `floors.json` `homes` (lines 232 to 259); `scripts/db-battery/floors.json` has
  `"homes": {"553450": {"minHomes": 110}}`. The check passed on `main` at 8d4fcc1 (figures in "Before you start").
- What remains:
  1. Update the ledger row MAX-1 (and PROC-2) to Done, quoting the passing run: 98.5% (102,911 / 104,500 sq ft,
     `[most_homes]`), homes 110 against 110.
  2. Ask the owner whether `solver-floors` should be a required check on `main` (scope: "treat the check as a
     gate"). `.github/workflows/ci.yml` lines 87 to 93 still say a PR that cannot affect the solver may merge over a
     red. Do not change that policy without the owner.
  3. Optional, with the owner's yes: 488278 measures 97.2% against a floor of 83%. Floors only ratchet up
     (`floors.json` `_rules`); raising it is a reviewed change.
- Do not: lower any floor; remove the homes floor; call the check green on a retry alone.
- Done means: ledger row Done with the run's job link and figures; no code change needed. Nothing to see on the live
  site (it is a CI check).
- Depends on: nothing. Owner decision: required check or not.

### MAX-2: parking caps homes where the code requires none

- Priority P0, rank 1 (scope 6.1). Ledger: "Live on the engine 12-10 (release 84
  `mf_parking_binds_only_where_required` ...)". Not yet: "a fresh end-to-end cohort run, and a look at a redrawn
  plan on the live site". Effort M (app part S to M; engine parts M).
- What was wrong: 1023 21st Ave N (fid 553602, MUG, Urban Zoning Overlay) drew 310 homes where the building area
  holds 349. `fn_mf_unit_mix` divided a stall figure of 388.5 (`greatest(353, 280 x 1.3875)`) by the mix's market
  stalls a home (1.2524), although the overlay requires no parking
  (`docs/handoff/2026-12-10/engine/eng-parking-cap/proposal.md` section 1). Now on: 553602 returns 349 homes,
  binding "building area", "the code requires no parking here". On the stored cohort run `bp3_1209`, 14 overlay
  parcels go from 1,349 to 2,029 homes, none fewer (proposal section 4).
- The owner's rule also says: "When something does limit the count, say what it is and how many homes it costs."
  The engine now returns that as a `limits` object (proposal section 3: `homes`, `binding`,
  `homes_on_building_area_alone`, `parking.limits_homes`, `parking.basis`, `homes_if_parking_limited`,
  `homes_kept_by_not_limiting`, and `binding_limit_costs_homes` when a limit binds). The app does not read it.
- Where it lives in the code (checked):
  - `src/features/site-plan/api/generateMfPlan.ts` line 204: type `unit_program_feedback` has `units`,
    `units_generator`, `binding`, `unit_mix`, `by_type`; no `limits`. The proposal says `limits` rides in
    `metrics.unit_program`. Confirm the real path in one captured response before you code it.
  - `src/features/site-plan/finance/inputs.ts` lines 101 to 104: `programNote` names `fin.unit_program?.binding`
    only. `src/features/site-plan/ui/FinancialsPanel.tsx` line 104: same.
  - No file in `src/` reads `limits`, `binding_limit_costs_homes` or `homes_if_parking_limited` (grep on 12-10).
- The fix (app):
  1. Add `limits` to the response type and map it in the MF mapper (`mfPlanToElements`, which already reads
     `resp.plan_basis` at `generateMfPlan.ts` line 458).
  2. Show one line near the home count on the planner and on Financials: what limits the count and what it costs,
     e.g. "349 homes, limited by building area. Parking does not limit homes here: the code requires none (Urban
     Zoning Overlay). 39 more homes than a market parking target would allow." Where a limit binds, say "the legal
     unit cap costs N homes" or "required parking costs N homes".
  3. Fixture test from a captured 553602 response: the line reads 349 and building area.
- The fix (Engine: owner or engine session only):
  1. Run the fresh cohort with the switch on (`eng-parking-cap/tests.sql` section D), one parcel per call; test:
     no parcel ends below today's count.
  2. Second place that still caps homes on market parking (proposal section 6, point 4): the frontage drafter sizes
     the building to the homes its stalls carry (`fn_mf_units_for_program` through `fn_parking_ratio_for_unit_gsf`).
     468 Ponder Pl (659461, RM40) draws 101 to 117 homes against a legal cap of 134. Generator work, larger than this
     item.
  3. Outside the overlay the limit is a market ratio standing in for the code minimum (point 5). Owner decision.
- Do not: put a parking target back into the app's count; cap homes in the app on stalls drawn.
- Done means: the line shows on live for 1023 21st Ave N with 349 homes and "building area"; the ledger row says
  the cohort run result (from the engine session) and what was seen on live.
- Depends on: nothing for the app part. Blocks: MAX-3 numbers (the plates are now asked to hold 349, not 310).
  Owner decisions: points 2 and 3 above.

### MAX-3: floor plates fit fewer homes than the building holds

- Priority P0, rank 1 (scope 6.1). Ledger: Not started. Effort L. This is the umbrella for MF-1 and MF-2; do those
  and then make one count.
- What is wrong: 2700 Charlotte Ave (fid 558613, MUI): 454 homes drawn, 96 fit the floor plates, 515 financed.
  1023 21st Ave N (553602): 310 / 78 / 349 (scope MAX-3; `live_mf.md` section 2, "Homes, area, mix"; screenshots
  `Lch_10_plan.png`, `loc602_25_tab_financials.png`, kept in the session scratch folder, not in the repository).
  Both measured before MAX-2 went on; 553602 now draws 349.
- Where it lives (checked):
  - Fit count: `src/features/site-plan/render3d/apartmentFitTakeoff.ts`, `apartmentFitTakeoff(scene, planUnits)`
    (line 24), called from `SiteWorkspace.tsx` line 4692. It sums fitted modules per floor from `makeUnitStudy`
    and `makeGroundFloorStudy` (`render3d/unitStudy.ts` lines 196 and 328) and returns `programGap` and `canPrice`.
  - Shown as "Concept fit N / M" in `src/features/site-plan/ui/KpiStrip.tsx` line 202 and "N scheduled units are
    not demonstrated" in `src/features/site-plan/ui/ApartmentFitLedger.tsx` line 13.
  - Pro forma: `src/features/site-plan/finance/inputs.ts` line 93 uses the fitted mix only when its total equals
    the engine's financed count; otherwise the engine's program.
- The fix: MF-1 (plates fit homes to the real facade), MF-2 (one per-floor schedule), then one home count read by
  the headline, KPI bar, Financials and Excel. If after MF-1 and MF-2 the plates still fit fewer, the site is
  reworked upward (MF-3 / MAX-6 path) or the gap is shown as a blocking state with its cause, never priced at the
  lower count.
- Do not: price the 78 or 96; lower the engine's count to the plate's; send `unit_mix_drawn` before this is done.
- Done means: a fixture test on 553602 and 558613 where drawn, fitted and financed differ by no more than one home a
  floor; on live, 1023 21st Ave N and 2700 Charlotte Ave show one count on the planner header, "Concept fit", the
  Financials tab and the Excel "Units" line.
- Depends on: MF-1, MF-2, MAX-2. Blocks: NUM-1 (send the drawn mix).

### MAX-4: 0 Delk Ave drew nothing: one overlap rejected the whole plan

- Priority P0, rank 1. Ledger says "Built ... In review". That is out of date: the patch
  `s2-keep-plan-on-overlap` is on `main` (commits 95de85d and 73e0379, merged in PR #504). Effort S (what remains).
- What was wrong: 0 Delk Ave (fid 675423, RS5, 1.49 ac): "By-right subdivision rejected: building overlaps building
  (105 m²). Nothing was drawn" (`live_sf.md` section 1.2, `live_delk_04_plan2d.png`).
- Where it lives (checked): `src/features/site-plan/housing/homeOverlap.ts` (moves or leaves off one home);
  `src/engine/validatePlan.ts` lines 180 and 191 to 192 report the overlap in sq ft on the ground (the 105 m² was
  736 sq ft); `SiteWorkspace.tsx` `gateNonGesturePlan` (about line 2183) still rejects any other overlap; tests in
  `SiteWorkspace.test.tsx` near line 678 and `housing/homeOverlap.test.ts`.
- What remains: open 0 Delk Ave on live (one run). Look for the plan drawn with its lots, the one-line note
  (`data-testid="home-overlap-status"`, e.g. "1 home moved ... ft on lot N: it overlapped its neighbour by ... sq
  ft"), and no "rejected" card. Then set the ledger row to Done, or Reopened with what was seen.
- Do not: re-apply the patch from `docs/handoff/2026-12-10/patches/`.
- Done means: on live, 0 Delk Ave (fid 675423) draws its lots with the `home-overlap-status` note and no "rejected"
  card; the existing tests (`housing/homeOverlap.test.ts`, the overlap case in `SiteWorkspace.test.tsx`) pass on
  `main`; the ledger row says Done with the lot count seen, or Reopened with what was seen.
- Depends on: nothing.

### MAX-5: 0 Martingale Dr shows 1 lot against "307 max" with no reason on the header

- Priority P1, rank 1 (scope 6.1). Ledger: Not started. Effort S.
- What is wrong: 0 Martingale Dr (fid 680719, R10, 70.73 ac) draws 1 lot by right; 97.7% is held out as flood
  hazard. Header: "Lots 1 / 307 max"; KPI "All 14 checks pass, 1.4 ac not planned". The "Fill scenario (floodway
  only)" button is the last item in a 2,822 px Inspector (`live_sf.md` section 1.3 and finding 13a;
  `live_mart2_03_plan2d.png`). Note: search returns four "0 MARTINGALE DR" parcels; use fid 680719 (finding 10).
- Where it lives (checked):
  - Header facts: `src/features/site-plan/ui/ProjectPages.tsx` `ProjectContextRow` (line 130); its facts map (lines
    162 to 172) prints "/ N max" at line 172; the reason exists only as a hover `title` (`f.detail`, line 166).
  - Facts built in `SiteWorkspace.tsx` `overviewFacts` (line 5908; the units fact about lines 5925 to 5937, using
    `unitCap(...)`), passed at line 6086.
  - Flood data: `SfV1Summary` in `src/features/site-plan/api/sfV1Plan.ts` (`floodHold`, `heldAcres` line 459,
    `held_acres` read at line 1089).
  - Fill scenario control: `src/features/site-plan/ui/SfV1Panel.tsx`, two buttons with
    `data-testid="sfv1-override-floodway"` (lines 712 to 724 and 775 to 792). `s2-homes-panel` edits this file: do not
    edit it before that port lands; reach the same `onOverride` handler from the header through `SiteWorkspace.tsx`.
- The fix:
  1. When the drawn count is under half the max and the summary holds land out, add a visible line under the lot
     count: "1 lot by right: 69 of 70.7 acres are in the flood hazard area." (wording from `live_sf.md` 13a; use the
     summary's own acres).
  2. Put the fill scenario button beside that line (same handler as `sfv1-override-floodway`). Label it an
     override, not by right.
  3. Generalise: the line names whatever holds land out (flood, hillside, wetland), with acres.
- Do not: change the by-right count; hide the "307 max".
- Done means: a test that renders the header with a summary of 1 lot and held-out flood land and finds the line and
  the button; on live, 0 Martingale Dr (fid 680719) shows the line and button on the header without scrolling.
- Depends on: nothing. Rebase after `s2-homes-panel` lands if it touches `SfV1Panel.tsx`.

### MAX-6 and MF-3: rework-to-fit skips silently when the call runs out of time

- Priority P0 (MF-3, scope 4.5) and P1 (MAX-6, scope 6.1); one item. Ledger: both Not started. Effort M.
- What is wrong: the stored 12-09 plan for 468 Ponder Pl (fid 659461, RM40) carries
  `rework_to_fit: {"skipped": "no time left in this call for a redraw"}`. The page showed 101 homes with 95 fitted
  and no sign a rework was due (`mf.md` finding 3; code/local only; the rework field on the live 12-10 plan was not
  captured).
- Where it lives (checked):
  - `src/features/site-plan/api/generateMfPlan.ts` `generateMfSitePlanV2` (line 1860). Model to copy: the leveling
    loop at lines 1896 to 1912 using `needsLeveling` (line 1835) and `LEVELING_MAX_REQUESTS` (line 1832).
  - Long path: `src/features/site-plan/api/engineLong.ts` `engineLong` (line 16) calls the `engine-long` edge
    function, which has an allow-list of engine functions.
  - Working bar text: `src/features/site-plan/ui/EngineWorkingBar.tsx` `engineWorkText` (line 40).
  - No file in `src/` reads `rework_to_fit` (grep on 12-10).
- The fix:
  1. Engine: owner or engine session only. The engine returns `rework_to_fit: {pending: true, target_homes: N}` in
     place of `skipped`, and a function that does the rework from a plan (like `fn_mf_level_site_app`), on the
     `engine-long` allow-list.
  2. App: `needsRework(plan)` like `needsLeveling`; when true, call the rework through `engineLong`, put the result
     on the sheet, and show "Reworking the site to fit N homes…" in the working bar until it ends. If it fails, say
     so on the sheet; never drop it silently.
  3. Until the engine returns `pending`, show the existing `skipped` text as a warning on the sheet.
- Do not: lower the count to the fitted count when the rework does not run.
- Done means: unit tests in `generateMfPlan.test.ts` (pending triggers one long call; skipped shows a warning); on
  live, a parcel with a fit gap shows the working bar message and then the reworked plan. Pick the parcel with the
  engine session.
- Depends on: engine function and allow-list entry for the full fix; step 3 is app only. Related: MF-2.

### MF-1: the fit study rejects 232 of 310 homes on the podium plan

- Priority P0, rank 5 (scope 4.5). Ledger: Not started. Effort M (app) + M (engine).
- What is wrong: 1023 21st Ave N (553602), plan revision fa40af98: "Concept fit 78 / 310", "232 scheduled units are
  not demonstrated". On each upper floor 16 of 60 outlines pass; 14 fail "Part of the module falls outside its floor
  plate", 30 fail "This module does not have a clear exterior side for the template". 63% of each floor (38,330 of
  61,211 sq ft) is unassigned (`mf.md` finding 1 and "Floor area on a typical floor"; screenshots `M602_03_fit.png`,
  `t602_s_r1.png`). The engine's podium ring is 43 points with sliver edges of 0.1 to 0.5 ft and walls 6.8 to 9.5
  degrees apart on one face. On the rectangular bars at 468 Ponder the same test passes 95 of 95.
- Where it lives (checked):
  - `src/features/site-plan/render3d/unitStudy.ts` `fitStudyUnit` (line 124). Lines 153 to 154 reject a module
    that is not a true rectangle. Lines 155 to 178 allow at most 4/32 ft (1.5 in) of trim on the facade and each
    side wall. Lines 182 to 186 sample five points for "clear exterior side".
  - `src/components/site-planner/unitLayout.ts` `computeFloorplate` (line 238) and `layoutFloorplate` (line 255):
    one frame for the whole plate from `longestEdgeAngle(coords)` (line 287), then `decomposeBars`. A U-shaped
    plate with skewed arms gets one axis for all arms.
- The fix:
  1. App: decompose the plate into arms and give each arm its own axis from its own long walls (snap to the arm's
     wall, drop edges under 1 ft) before laying out modules.
  2. App: in `fitStudyUnit`, fit the module to the real facade: let the outside wall trim or extend within a set
     depth range (the rulebook's template depths), not the 1.5 in limit. Keep the entry edge and corridor fixed.
  3. Engine: owner or engine session only. Square the podium ring before it is returned (snap wall directions to
     the block's two axes, drop edges under 1 ft). The podium drafter, not the parking function.
  4. One fit number in one place (`apartmentFitTakeoff`), read by KPI bar, Site Planner, Financials and Code
     Compliance.
- Do not: shrink the schedule to what fits; pass a module that pokes outside the footprint.
- Done means: a test with the stored 553602 footprint (`buildings[0].geom_2274` in the stored plan; capture it as a
  fixture) where fitted homes on a typical floor rise from 16 to within one home a floor of the plate's outlines
  (60) and unassigned area drops from 63% to under the corridor and core share; 468 Ponder stays at 95 of 95. On
  live, 1023 21st Ave N: "Concept fit" near the drawn count, Building stack upper floors mostly coloured homes.
- Depends on: nothing to start. Blocks: MAX-3. The engine squaring makes the app's job easier but is not needed first.

### MF-2: engine and floor plate count homes per floor separately

- Priority P0, rank 5. Ledger: Not started. Effort L.
- What is wrong: engine against drawn per floor: 62 against 60 (50 on the ground floor) at 1023 21st; 21 against 20
  and 14 against 13 at 468 Ponder; 32 against 28 at 5525 Mt View Rd (fid 660125) with no three-bedroom drawn though
  four are scheduled. Live 468 Ponder: 117 shown, 111 drawn; mix drawn 23 / 65 / 23 against 19 / 70 / 28. The engine
  reserves 598 sq ft of non-home area on the podium ground floor; the app takes 10 homes there for lobby, leasing and
  amenity; on walk-ups the engine reserves 0 and the app takes 4 (`mf.md` finding 2).
- Where it lives (checked): two implementations: engine `fn_mf_floor_fit` (SQL) and the app's `computeFloorplate`
  (`unitLayout.ts` line 238; comment at line 274 says the depth test matches the engine). Ground floor in
  `unitStudy.ts` `groundFloorPlate` (line 285) with `AMENITY_SF_PER_HOME = 20` (line 225), `AMENITY_MIN_SF`
  1,000, `AMENITY_MAX_SF` 5,000. The app reads none of `homes_per_floor`, `floor_fit`, `rework_to_fit` (grep on
  12-10: the only hit is that comment).
- The fix:
  1. Engine: owner or engine session only. Return the per-floor schedule (homes by type per floor, ground-floor
     rooms) and count the ground-floor programme the app uses (lobby, leasing, amenity at 20 sq ft a home, back of
     house).
  2. App: read that schedule into the scene and draw it; where the plate cannot draw it, report the floor and type
     that fall short and send the plate's count back for a rework (MF-3 path).
  3. Until the engine returns it: a fixture test that compares the engine's `homes_per_floor` in stored plans with
     `computeFloorplate` and fails past one home a floor.
- Do not: make the engine take the app's lower count; fix the gap by dropping homes.
- Done means: the fixture test passes on 553602, 659461 and 660125; on live the Building stack and the schedule show
  the same homes per floor.
- Depends on: engine schedule for steps 1 and 2. Blocks: MAX-3.

### MF-4: garage counted at 303 sq ft a stall and drawn at 392; no ramp

- Priority P0, rank 5. Ledger: Not started. Effort L (app) + M (engine).
- What is wrong: 1023 21st Ave N: 353 stalls reported (151 at grade, 202 below), 307 drawn (P1 151 / 151, B1
  156 / 202). Below grade counted at 303 sq ft a stall, drawn at 392. At 330 sq ft a stall the two levels would hold
  about 370; about 63 stalls (20,800 sq ft) lost to layout: one bay direction across a U plate, a blank block of
  about 7,000 sq ft in the west arm, single rows left in the east arm, no ramp (`mf.md` "Parking" table and finding
  4). 2700 Charlotte: 378 reported, 324 drawn (P1 162 / 162, B1 216 / 162) (`live_mf.md` section 2). "No modeled
  ramp or landings. Inter-level access is unresolved." Owner: "You're waisting a ton of garge space."
- Where it lives (checked):
  - `src/features/site-plan/api/connectedGarageLayout.ts` `connectedGarageLayout` (line 18): constants `W=9, D=18,
    A=24` ft; one orientation from the longest segment (lines 24 to 30); bays across the whole plate.
  - `src/features/site-plan/api/parkingFacility.ts` `parkingFacilityFromElements` (line 716) calls it at line 849;
    ramps at lines 989 to 1009 ("Ramp and landings are not modeled", line 1006).
  - Messages: `src/features/site-plan/render3d/garageReview.ts` line 36; "reported for this level" in
    `render3d/BuildingStackView.tsx` line 224.
- The fix:
  1. App: lay out each arm of the plate on its own axis; join arms with a ring aisle; fill strips of 42 ft or more
     with single-loaded bays; reserve a ramp bay with both landings, and the stair and elevator cores; then report
     the count.
  2. Engine: owner or engine session only. Count garage stalls from a per-arm bay count at a stated sq ft a stall
     (330 to 350), not a flat ratio. Not the surface parking function (another session).
  3. Homes are sized to stalls only where the code requires parking (MAX-2). In the overlay the garage count does
     not limit homes.
- Do not: draw stalls that do not fit to match the reported count; reduce homes to match a smaller garage where no
  parking is required.
- Done means: a test on the stored 553602 garage slab: drawn stalls at or above 360 on two levels (scope estimate
  about 370 at 330 sq ft a stall), a ramp with both landings, every stall linked in the access graph. On live,
  Building stack P1 and B1 for 1023 21st Ave N show stalls in both arms and a ramp, and "drawn / reported" agree.
- Depends on: nothing to start the app part. Related: LIVE-4 (garage cost, engine switch `mf_garage_cost.enabled`
  off until the app sends garage quantities; `RELEASES.md`), which needs this count.

### MF-6: exit travel distance not checked; two stairs 896 ft apart pass

- Priority P1, rank 5. Ledger: app Done / live-seen (#572); engine half pending. Effort M.
- What is wrong: the engine's building check on 553602 returns `exit_stairs: 2`, `stair_separation_ft: 896`,
  `ok: true` for a 61,207 sq ft floor with 62 homes; it tests minimum separation (303 ft) only. Middle homes are
  roughly 450 ft from a stair (auditor's estimate); the code allows 250 ft in a sprinklered apartment building
  (`mf.md` finding 13a; code/local only). The floor needs about four stairs, each costing about one home a floor.
- Where it lives (checked):
  - App plate: `unitLayout.ts` — stair target starts from the engine exit count and is raised for IBC Table 1017.2
    travel; mid-span inboard stairs fill the gaps. Measurement: `code/apartmentExitTravel.ts` on the corridor
    network. Shown in `BuildingStackView.tsx` (Egress geometry: worst travel vs limit, homes cost).
  - `apartmentStudyEgress.ts` now measures multi-corridor plates (not only a single straight hall).
- The fix:
  1. App (this PR): measure travel along the corridor network; place stairs until every home is within the limit;
     show worst travel, the 250 ft limit, and homes cost on the Building stack.
  2. Engine: owner or engine session only. Add travel distance and dead-end length to the building check (still
     pending; do not apply from Cursor).
  3. Show the measured worst travel and the limit on the Building stack.
- Do not: leave the count unchanged when stairs are added (say how many homes the stairs cost, per the owner's
  rule); cap homes for anything but the code.
- Done means: a test on the 553602 plate: worst travel at or under 250 ft after placement, with the stairs and homes
  counted; on live, the stack shows travel against 250 ft.
- Depends on: MF-1 (the plate's corridors). Owner decision 12: **answered** — use IBC Table 1017.2 (250 ft
  sprinklered). The 125 ft in `apartmentCore.ts` is the single-exit case, not this.

### MF-7: surface lots over-parked and about 400 sq ft of paving a stall

- Priority P1, rank 5. Ledger: "Other session", Engine. Effort M.
- Engine: owner or engine session only (the surface parking function `fn_mf_apply_parking_field`, another
  session's area; scope section 7, item 5).
- What is wrong: 468 Ponder (659461), stored plan: 74,879 sq ft of bays and drives for 188 stalls, 398 sq ft a stall,
  31 over the 157 required; engine metric said 304 and `parking_ratio_provided` 1.54 where 188 / 101 is 1.86. Live
  plan: 216 drawn, 161 required (34% over). 5525 Mt View Rd: 408 sq ft a stall (`mf.md` finding 10).
- The fix (engine: owner or engine session only): stop the surface pass at the required stalls plus any market
  target outside the overlay, recompute `parking_ratio_provided` and the stall metric after the parking pass, and
  give the freed paving to homes or green. Nothing for Cursor to build.
- App side: once the engine stops adding stalls, the app needs nothing new; check the parking line on the planner and
  Results reads the refreshed metrics (`ResultsPanel.tsx` line 65, `TabulationPanel.tsx` lines 241 to 246).
- Done means (engine): stalls stop at requirement plus market target; freed paving goes to homes or green; metrics
  recomputed after the parking pass. On live, 468 Ponder stalls near 161.
- Depends on: the other session. Related: LIVE-2 (117 of 216 stalls with no route), same function.

### MF-9: Building summary for a developer

- Priority P2, rank 5. Ledger "MF-9, 10": Not started. Effort M.
- What is wrong: developer figures missing or hidden (`mf.md` finding 19, ranked): net rentable and efficiency (the
  engine has 259,620 sq ft, 85%; the page shows "Corridor-only ratio 90%"); parking ratio provided, required and
  market (0.00 on a garage plan); garage sq ft a stall and stalls by level; homes per floor by type; construction
  type; stair and elevator count (engine: 2 stairs, 3 cars); amenity area; average home size; coverage ("not
  reported" though the engine returns 59.6%).
- Where it lives (checked):
  - `src/features/site-plan/ui/TabulationPanel.tsx`: "Corridor-only ratio" line 211; parking ratio
    `stallsProvided / totalUnits` line 246 (0 for a garage); "PKG REQ" from `PARKING_RATIO_DEFAULTS` line 89 to 95
    unless the engine gives a requirement (lines 103 to 115).
  - `src/features/site-plan/ui/ResultsPanel.tsx` line 65 `metrics.parkingRatio`.
  - Engine fields mapped today: `engineExitStairs`, `engineElevatorCars` (`generateMfPlan.ts` lines 64 to 66).
- The fix: one "Building summary" table per building and for the project, from fields the engine already returns.
  Garage stalls count as provided. Move "bay-fit estimate" and "surface screen" counts into a details view (`mf.md`
  finding 7).
- Done means: a component test from a stored 553602 plan showing net rentable 259,620 sq ft and 85%, the garage
  stalls as provided with a non-zero ratio, 2 stairs and 3 cars; on live, the table on 1023 21st Ave N.
- Depends on: MF-4 for the drawn garage count. Coordinate with LIVE-6 (checks list) if you touch Code Compliance.

### MF-10: legend, plan basis and wording read from the plan

- Priority P2, rank 5. Ledger "MF-9, 10": Not started. Effort S each (four parts; one is engine).
- What is wrong and where (checked):
  1. Legend sizes fixed: `src/components/site-planner/SitePlanCanvas.tsx` lines 1558 to 1561 ("Studio · 550 SF",
     "1 Bed · 700 SF", "2 Bed · 1,100 SF", "3 Bed · 1,600 SF"). The plan's sizes are 524, 695, 1,097 and 1,501, and
     the legend lists types the plan does not have (`mf.md` finding 15, seen live). Fix: read sizes and types from
     the buildings' unit mix; write "sq ft".
  2. "280 units @ ~960 GSF" in the plan basis of a 310-home plan (`mf.md` finding 16, seen live; Charlotte "409
     units" on 454). The text is the engine's `plan_basis` (`generateMfPlan.ts` line 458), set at
     `SiteWorkspace.tsx` line 1476. App fix: rebuild the count part from the plan's final count, or append it.
     Engine: owner or engine session only, write the line after the unit program runs.
  3. Walk-up ground floor wording: `src/features/site-plan/ui/ApartmentFitLedger.tsx` line 30 says "lobby and
     resident spaces in place of the homes nearest the elevators" on buildings with no elevator (`mf.md` finding
     14). Fix: use the building's elevator flag.
  4. No garage-to-home route: `render3d/garageReview.ts` line 45 "Resident route unresolved" and
     `BuildingStackView.tsx` line 809 "Stair or elevator connection to apartments not modeled" (`mf.md` finding 18).
     Fix: link the garage level to the residential core when the cores line up (`transferPoints`, line 220).
- Done means: tests for each part; on live, 1023 21st Ave N legend shows the plan's own sizes, the plan basis count
  matches the headline, the garage level names its route to the core.
- Depends on: nothing. Do not touch the Escape or "Garage levels" link (MF-8, being ported).

---

## CAP (the site stays up, database load) and SPD (3D speed)

This group covers two things. CAP is about the live database: a 2-core database runs sign-in, the map and every plan engine, and on 12-10 a handful of heavy plan runs at the same moment knocked out sign-in (504) and the map. The engine gate (CAP-1, PR #495) now limits heavy runs to one slot. What is left is to make far fewer engine calls, and to stop recomputing plans that were already made. SPD is about the browser: building the 3D model freezes the page for 7 to 20 s, and the same site is graded more than once. Most CAP fixes need the engine (Postgres functions in the live Supabase project). Cursor has no database access, so those briefs say what the app side needs and are marked "Engine: owner or engine session only". Order of work: (1) close the two rows that are already merged but not checked on live (CAP-3, SPD-4) and ask the owner for CAP-8 (minutes, owner only). (2) App-side call cuts in CAP-4: signed-out calls, the per-scheme pricing loop, duplicate calls. (3) SPD-5 (one model data object, one grading), then SPD-3 stage A (split the long build task). (4) SPD-9 (entry-walk search). (5) Write the CAP-5 load-test script, but run it against live only in a quiet window the owner has agreed. (6) SPD-10. (7) The app halves of CAP-2 and CAP-6, once their engine halves exist. (8) SPD-6, only after the ground-mesh work has landed in `terrain.ts`.

### Notes for this group

None of the four patches closes a CAP or SPD row.

One stale fact to know first: the ledger still says CAP-3 and SPD-4 are "In PR #503". PR #503 is merged (`2a6b8fb Merge pull request #503`; commits `8a0f0ab` and `caf4ced` for pricing, `3e47eec` for instanced homes). Treat both rows as "Merged, not yet checked on live".

### CAP-2: Stored plans (do not recompute multifamily and townhome plans on every open)
- Priority P0. Workstream rank 1 (CAP). Scope order of work: stage 1, step 3. Ledger: Not started, Engine. Effort: M (engine), S to M (app).
- **Engine: owner or engine session only.**
- What is wrong: `fn_generate_mf_site_plan_v2_app` and `fn_generate_th_site_plan_v3_app` read no stored result, so every open of a parcel runs the engine again. The single-family plan already reads one (`training.sf_ai_cache`). Measured cost of one run (`pg_stat_statements`, capacity strategy section 2): multifamily plan 7.0 s on average and 127 s at worst; single-family plan 4.9 s average and 98 s worst. Source: `docs/operations/capacity-strategy-2026-12-10.md`, section 2 and Phase 2. The strategy calls this the largest load cut (rank 3 in its section 7). The handoff says: "stored plans (the largest load reduction) are not started".
- Where it lives in the app (verified):
  - `src/features/site-plan/api/generateMfPlan.ts`, `generateMfSitePlanV2` (line 1860). It calls `engineRpc('fn_generate_mf_site_plan_v2_app', args)` at line 1880. On a statement timeout it falls back to `engineLong(...)` with `p_persist: false` at line 1884. Then up to `LEVELING_MAX_REQUESTS` calls to `fn_mf_level_site_app`.
  - `src/features/site-plan/api/thV3Plan.ts` lines 433 to 434: `fn_generate_th_site_plan_v3_app_opt` / `fn_generate_th_site_plan_v3_app`.
  - Multifamily plans are already saved as `siteplanner_candidate` rows when `p_persist` is true (see `listMfCandidates`, line 2106, and `readRecoveredOption`, line 2066). The engine session may be able to build the store on those rows.
- The fix:
  1. Engine (owner or engine session): one table keyed by engine function, parcel, a hash of every argument, the engine release and the parcel's data version. It holds the result and how long it took. The `_app` wrappers read it first. When a release changes the answer, serve the stored plan marked "updating" and compute the new one through the gate (strategy Phase 2.1 and 2.2). Follow the engine procedure: check drift before and after, put it behind a parameter in `training.ai_config`, test through the browser's path, record the release.
  2. App, once the engine returns a "stored" or "updating" marker: show "Updating to the current engine" on the working bar (`src/features/site-plan/ui/EngineWorkingBar.tsx`) and swap the plan in when the fresh one arrives. Do not build a device-side cache keyed on anything less than the engine release. The app does not know the release today, so a device cache could show a plan the engine would no longer draw.
  3. Not to do: never serve a stored plan with fewer homes than a fresh run would give. A stored plan is valid only for the exact engine release, because the release is what raised homes to the maximum (for example MAX-2, release 84: 553602 now draws 349 homes, up from 310). A stale entry that brings back 310 breaks the owner's first rule.
- Done means: engine test that two identical calls give the same body and the second one runs no engine work. App test: an "updating" answer shows the state and then replaces the plan. Number: the share of parcel opens that start no engine run, target above 70% (strategy Phase 2, "Measure"). Reopen time for a parcel already generated is under 2 s (strategy section 3 target). Live: open 1023 21st Ave N (fid 553602) twice, a few minutes apart, and capture the network. The second open has no `fn_engine_call` that runs for seconds, and the plan shows the same homes (349 at the time of writing).
- Depends on: engine session. Blocks: the device cache (strategy Phase 2.4). Owner decision: none beyond the engine procedure.

### CAP-3: Price once per plan (merged; live check and ledger remain)
- Priority P1. Workstream rank 1. Scope order of work: stage 1, step 3. Ledger: "In PR #503" (stale: merged as `8a0f0ab` and `caf4ced`). Effort: S (what is left).
- What was wrong: "One parcel open prices the plan up to nine times, including a superseded plan" (`docs/audit/2026-12-10/tieout.md`, finding 9, seen live). 2400 W Heiman St (fid 550510): six `fn_plan_financials_app` calls and three `fn_plan_land_value_app` calls; three of them priced a 10-home plan that the 43-lot plan had already replaced. 1023 21st Ave N (fid 553602): priced once without the takeoff ($139.4M) and again with it ($131.5M).
- What was built (verified): `src/features/site-plan/api/usePlanPricing.ts`, `usePlanPricing` (line 24). A plan is sent only when it is final and its takeoff is in, after `PLAN_SETTLE_MS` = 900 ms without a change. An input edit goes out after `INPUT_EDIT_MS` = 250 ms. `SiteWorkspace.tsx` keeps a `takeoffBasis` / `takeoffMeasured` pair (line 4630) that the pricing waits on. Tests: `src/features/site-plan/api/usePlanPricing.test.tsx` (six cases). Ledger figure, measured locally: one open of 2400 W Heiman went from 5 + 2 pricing calls to 2 + 1.
- What remains:
  1. Check on live (one run). Open 2400 W Heiman St (fid 550510) and, separately, 1023 21st Ave N (fid 553602). Count `fn_plan_financials_app` and `fn_plan_land_value_app` requests in the network log from open until the plan settles. Expected at Heiman: 2 and 1, as in the ledger. Expected at 21st Ave N: 1 pricing call, made after the takeoff. Report whatever you see.
  2. The `live_fin.md` health table reports one aborted `fn_plan_financials_app` (status 0) on each Bowfield open (4701 Bowfield Dr, fid 682644). Check that this is gone.
  3. Update the ledger row to Merged, or to Done if it was seen on live, and quote the counts.
- Not to do: do not drop the takeoff wait to save time. The takeoff is the grading plan's quantities, and those drive site-work cost.
- Done means: the live counts above, recorded in the ledger. If live shows more calls than local did, add a `usePlanPricing` test case that reproduces the extra call, then fix it.
- Depends on: nothing. Blocks: nothing.

### CAP-4: Fewer engine calls per parcel open
- Priority P1. Workstream rank 1. Scope order of work: stage 4, step 3. Ledger: Not started, Both. Effort: M.
- What is wrong: opening one parcel fires 20 to 31 separate calls: 20 for 1023 21st Ave N (multifamily), 31 for 2400 W Heiman, 24 for a third parcel (capacity strategy, section 2, "captured calls"). Target: 6 or fewer calls to the first plan (strategy Phase 1.3). `docs/audit/2026-12-10/live_fin.md`, section 5 and F13: every parcel open sends `site_plans` GET and `fn_list_mf_candidates` POST (twice), plus `fn_plan_pattern` POST twice on Bowfield. All of these return 401 for a visitor who is not signed in, and they leave three or four red console errors per open.
- Where it lives (verified):
  - Signed-out calls: `src/lib/sitePlanStorage.ts` (`.from('site_plans')` at lines 101, 133, 166, 193); `src/features/site-plan/api/generateMfPlan.ts` `listMfCandidates` (line 2106, `fn_list_mf_candidates` at 2110); `src/features/site-plan/api/planPattern.ts` line 88 (`fn_plan_pattern`).
  - Pricing loop: `SiteWorkspace.tsx` `refreshCandidates` (line 1053) calls `listMfCandidates(fid)` (up to `limit = 20` schemes) and then `enrichCandidatesWithMoney` (`generateMfPlan.ts` line 2090). That function makes one `fn_mf_money` call per scheme (`fetchMfMoney`, `fn_mf_money` at line 2004). For a signed-in user with 20 saved schemes, that is 20 calls just to rank the schemes rail.
  - Loaded on every open whatever tab is showing: `fetchRezoneOptions` (`api/rezoneOptions.ts` line 28, run from the `SiteWorkspace.tsx` effect around line 3708). Financials-only reads: `finance/sources.ts` line 47 (`fn_proforma_sources_app`), `finance/BudgetDetail.tsx` line 21 (`fn_mf_budget_template`), `finance/SaleComps.tsx` line 40 (`fn_new_home_comps`). Check whether each one is already lazy, before you move it.
  - Light lookups that the strategy wants bundled into one call: `fn_parcel_frontage` (`api/parcelFrontage.ts:35`), `fn_parcel_buildability` (`api/parcelBuildability.ts:41`), `fn_resolve_permitted_uses` (`api/designContext.ts:382` and `services/hbuAnalysis.ts:186`), `fn_zoning_unit_caps_app` (`api/zoningCaps.ts:23`), `fn_rules_for_parcel` (`api/heightLimit.ts:12`), `fn_planner_neighbors` (`api/neighbors.ts:61`), `fn_parcel_topo` (`api/parcelTopo.ts:95`).
  - Planner context: `fn_compile_planner_context` (`api/plannerContext.ts:368`). The strategy says three uses are compiled on some parcels. The compile is driven by the `SiteWorkspace.tsx` effect from line 3716 (`compileUse`), and also by `api/prefetch.ts` while the parcel drawer is open.
  - Blind retry: `src/lib/rpcRetry.ts` `withRpcRetry` makes one more try after 1.5 s on a 57014, 503 or 504. It wraps `fn_compile_planner_context` and the pricing call (`api/planFinancials.ts:152`) as well as the light reads. Under load this doubles the load exactly when the database is full (strategy section 2).
- The fix:
  1. App, now: make no call that needs a session when there is none. Guard `listMfCandidates`, `sitePlanStorage` reads and `planPattern` on a signed-in session.
  2. App, now: rank the schemes rail without one engine call per scheme. Either price only the schemes on screen, or price them when the rail is opened, or (engine) return margin from `fn_list_mf_candidates` itself. Keep the call count fixed, whatever the number of saved schemes.
  3. App, now: share identical calls that are in flight. A second request for the same function and arguments, made while the first is still open, gets the first one's promise. `prefetch.ts` already keeps a module cache for some of them; extend the same idea to the lookups listed above.
  4. App, now: load the Financials-only reads and the rezoning options when their tab or panel opens. Keep the one pricing call that feeds the header (CAP-3).
  5. App, now: keep `withRpcRetry` only on light reads. Take it off `fn_compile_planner_context` and pricing, or retry those only through the gate's queue.
  6. **Engine: owner or engine session only.** One bundled light-lookup function (parcel, rules, frontage, buildability, permitted uses, unit caps, neighbours). The app then replaces the separate calls with that one, behind a flag, and falls back to the separate calls if the bundle is missing (the same pattern `engineGate.ts` uses for a missing `fn_engine_call`).
  - Not to do: do not drop a lookup that feeds the unit cap, the envelope or the parking requirement. Bundle such a lookup or defer its display, but never let a missing answer lower the home count.
- Done means: a vitest per change (signed out: no `fn_list_mf_candidates`, `site_plans` or `fn_plan_pattern` call; a list of 20 schemes makes a fixed number of money calls; two identical calls in flight make one request). Number: calls from open to first plan, captured on live for 1023 21st Ave N (was 20) and 2400 W Heiman (was 31), going toward the strategy's target of 6 or fewer. App-only steps will not reach 6; report the count after them. Live: open both parcels signed out. The console shows no 401s. Report the request count.
- Depends on: the engine bundle for the last part. Blocks: CAP-5 numbers (measure after this). Owner decision: none.

### CAP-5: Load test and a load view
- Priority P1. Workstream rank 1. Scope order of work: stage 4, step 3. Ledger: Not started, Both, "Needs a quiet time". Effort: S to M.
- What is wrong: every capacity number is an estimate. The size table in the strategy (section 6) says "Estimates from the call statistics, to be replaced by the load test". The engine gate was "Not re-tested with ten sessions" (ledger CAP-1). Source: capacity strategy Phase 6.1 and 6.2.
- Where it lives: nothing exists yet. There is no load script in `scripts/`. The closest existing tools are `scripts/live-check/*.mjs` (Playwright against a deployed app, run by hand from `.github/workflows/live-check.yml`) and `scripts/db-battery/run.mjs`. App-side timing marks already exist: `window.__ppTimeline` (`src/lib/timeline.ts`), with marks such as `3d-building` and `3d-first-frame` in `RenderView.tsx`.
- The fix:
  1. App (Cursor): `scripts/load-test/` (keep any docs-only copy as `.txt`, because eslint runs over `docs/`). It plays 2, 4, 8, 16 and 32 users (open parcel, wait for plan, switch tabs, open another) against `APP_URL`. It records, per step, the sign-in and parcel-lookup times, plan time, how many "busy" answers came back, and any 5xx or 57014. Default target is the local app. The script must refuse to run against optimizer-omega-three.vercel.app unless a flag such as `LOAD_TEST_LIVE_WINDOW=<owner-approved time>` is set.
  2. **Engine: owner or engine session only.** The load view: active heavy runs, queue length, slowest calls today, timeouts today, in one query (strategy Phase 6.2). Alert when the queue wait passes 60 s or a timeout reaches a user.
  3. Not to do: do not run it on live outside an owner-agreed quiet time. Never run it alongside another agent's live run.
- Done means: the script runs against the local app with a table of results. Then, at the owner's chosen time, one live run at 2, 4 and 8 users. Pass mark from the strategy (Phase 1, "Measure"): with 8 simulated users, sign-in and parcel lookup stay under 2 s and no call returns a timeout. Put the measured numbers into the strategy's section 6, in place of the estimates.
- Depends on: CAP-4 (measure after it), CAP-8 (database size changes the result). Owner decision: a quiet window for live, or approval to test on a copy (strategy section 8, item 4).

### CAP-6: One job queue for long work
- Priority P1. Workstream rank 1. Scope order of work: stage 4, step 3. Ledger: Not started, Both. Effort: L.
- **Engine: owner or engine session only** for the queue itself.
- What is wrong: heavy work runs inside a 20 s web request. On a timeout the app calls the `engine-long` edge function (140 s). Light calls get a blind retry. Seen in `live_fin.md` section 5, at 04:28 under audit load: `fn_generate_mf_site_plan_v2_app` returned 500 after 20.5 s, the app fell back to `engine-long`, which took 117.7 s, and the plan was on screen after 143 s. Scope LIVE-9: the working bar clears at 20 s while the long path runs to 67 s.
- Where it lives (verified): `src/features/site-plan/api/engineGate.ts` (`engineRpc`, `whileEngineBusy`, `ENGINE_QUEUE_MAX_MS` = 180,000); `src/features/site-plan/api/engineLong.ts` (`engineLong`, `isStatementTimeout`); the fallback pattern at `generateMfPlan.ts` lines 1880 to 1886. The same pattern is in `sfV1Plan.ts` and `thV3Plan.ts` (both import from `engineGate`). The working bar is `src/features/site-plan/ui/EngineWorkingBar.tsx`.
- The fix:
  1. Engine: a jobs table (kind, arguments, status, stage, position, result reference, who asked, timings); submit returns a job id at once; workers claim with `for update skip locked`; at most 2 jobs in flight per person; long searches split into jobs that each stay under the 2-minute limit (strategy Phase 3).
  2. App (Cursor, once the engine exists): one `useEngineJob`-style client that submits, polls every 2 s (or uses a realtime channel), shows position, stage and a Cancel button on the working bar, and returns the result. Put it behind a flag, per engine, beside the current path. Then remove the 20 s call, the `engineLong` fallback and the retry for that engine.
  3. Not to do: do not shrink the search budget so far that a plan loses homes. The strategy allows budgets to shrink when the queue is long. Any shrink must be checked against `solver-floors` and the homes floors in `scripts/db-battery/floors.json`.
- Done means: app tests for submit, position, cancel and result. Number from the strategy: no browser call over 5 s, and 95% of first plans within 45 s at the target number of people (measured with CAP-5). Live: open 451 Ponder Pl (fid 659512), a large plan that went past 20 s on 12-09 (`generateMfPlan.ts` comment at line 1882). The bar shows queue position and stage, with no fallback.
- Depends on: engine queue. It is best built after the `s2-fallback-plan` patch (LIVE-1, LIVE-9; HANDOFF.md says "Built; review not finished"), which another group owns. Owner decision: none listed.

### CAP-7: Research off the production database
- Priority P1. Workstream rank 1. Ledger: "Owner decision". Effort: M.
- **Engine: owner or engine session only.** Not code work for Cursor.
- What is wrong: about half of the top time consumers in `pg_stat_statements` are research batches (`fn_mf_objective_batch` 50 s each, `fn_sf_ai_cohort_batch` 46 s, `fn_mfgen_full_test` 85 s). A training batch was running during the incident. Source: capacity strategy, section 2 and Phase 4.
- The fix: a second Supabase project for training, cohort scoring, replay and experiments, refreshed from production. Only recorded releases go to production. Until that exists, batch functions refuse to start during working hours unless forced. Cost given in the strategy: about $15 to $110 a month.
- App side: none. Cursor should not add batch calls to the app.
- Done means: the owner decides, then the engine session does the work. Re-run CAP-5 after it.
- Owner decision needed: strategy section 8, item 3. It also touches other sessions' training pipelines.
- Live check: none on the site; after the move, `solver-floors` still passes and CAP-5's numbers are re-taken.
- Depends on: owner decision 6 (section 4). Blocks: CAP-5's final numbers. Cursor: nothing to build.

### CAP-8: Database size
- Priority P0. Workstream rank 1. Ledger: "Owner"; "Still the Small size". Effort: minutes.
- **Owner only** (Supabase billing). Not for Cursor.
- What is wrong: the database is the Small size (2 shared cores, 2 GB). This is inferred from settings (512 MB shared buffers, 90 connections), not read from the billing page (strategy section 2).
- The fix: Large (2 dedicated cores, about $110 a month) now, and XL (4 dedicated cores, about $210 a month) for launch. About 2 minutes of downtime. Afterwards, raise `training.ai_config` `engine_gate.slots` to cores minus one (strategy header; `supabase/migrations/20261210120000_engine_gate.sql` line 6). Slot changes are engine work.
- Done means: the owner confirms the new size. The engine session raises the slots. Re-run CAP-5.
- Owner decision needed: strategy section 8, item 2.
- Live check: after the resize, sign-in and one parcel open on live work, and `solver-floors` passes on the next run.
- Depends on: owner decision 5 (section 4). Blocks: CAP-5 (load numbers change with the size). Cursor: nothing to build.

---

### SPD-3: The page freezes while the 3D model builds
- Priority P0. Workstream rank 6 (SPD). Scope order of work: stage 4, step 1. Ledger: Not started, App. Effort: M (stage A, here), then L (worker, owned elsewhere).
- What is wrong: one main-thread task of 7.7 s (2400 W Heiman, fid 550510) and 9.3 s (1023 21st Ave N, fid 553602) on the live site while the model builds. The 147-lot plan (0 Martingale Dr, fid 680719, fill scenario, local only) takes 20 s for the first build. A click on "3D Massing" waited 8.0 s and 9.7 s on live. Source: `docs/audit/2026-12-10/perf.md`, finding 1, and the "Live site" timing table. Where the time goes (perf.md, CPU-profile table): grading `gradeMassingSite` is 38% (small plan), 12% (multifamily) and 40% (large plan) of `buildSiteModel`; `drape` is 28 to 52%; `cutGround` is 9 to 27%.
- Where it lives (verified): `src/features/site-plan/render3d/RenderView.tsx`. The build effect starts at line 823 (dependency list at line 1193). It calls `buildSiteModel(data, ...)` synchronously at line 849, then `createStage(...)` at line 853. `buildSiteModel` is `siteScene.ts` line 880. It grades at line 898 (`gradeMassingSite(data)`) and runs to `lap('done')` at line 2620 in one go. A second synchronous build is in the effect at line 1285 (the render export). Parked models (SPD-2, `modelPark.ts`) already skip the build on a return visit, and `mark('3d-model-reused')` records that.
- Line numbers in perf.md have moved: it cites `RenderView.tsx:818` to `844` and `siteScene.ts:794`. They are now 823 to 853 and 880 / 898.
- The fix (stage A, Cursor):
  1. In the `RenderView.tsx` build effect, make the work async with an `active` guard. First yield one frame so the "building" state paints. Then call `gradeMassingSite(data)` on its own. It is exported from `terrain.ts` and cached per data object in a `WeakMap` (`terrain.ts` line 812), so calling it early costs nothing extra. Yield again, then call `buildSiteModel`. This splits one long task into two without editing `terrain.ts` or the ground code in `siteScene.ts`.
  2. Show the stage on the existing 3D loading state ("Grading the site", then "Building the model").
  3. If SPD-5 lands first, the grading is usually already done by the workspace before 3D opens, and step 1 then mostly removes it from the 3D task.
  4. Not to do: do not split `buildSiteModel` itself into ground, buildings and details yet. Its ground half is being rewritten (build plan steps 6 to 9). Do not build a worker (build plan step 10 owns that). Do not lower ground detail, tree counts or lattice size to save time. perf.md's options table says a coarser lattice is "not recommended before finding 9".
- Done means: a vitest that the effect yields between grading and build (mock `gradeMassingSite` and `buildSiteModel` and check the order across a tick). Number: on live, the longest main-thread task while 3D opens on 1023 21st Ave N and on 2400 W Heiman, measured with a `PerformanceObserver('longtask')` in one Playwright run. Before: 9.3 s and 7.7 s (perf.md). After: no single task longer than the larger of the grading part and the scene part. Record both numbers. The report's end goal, "first picture in 1 to 3 s", needs the worker and is not the target for stage A. Use `window.__ppTimeline` marks `3d-building` and `3d-first-frame` for the time to first picture.
- Depends on: SPD-5 helps. Stage B (worker) depends on build plan step 10. Owner decision: none.

### SPD-4: Instanced homes (merged; measurement on live remains)
- Priority P0. Workstream rank 6. Scope order of work: stage 1, step 5. Ledger: "In PR #503" (stale: merged as `3e47eec`). Effort: S (what is left).
- What was wrong: catalog homes were deep copies of the model file, never merged or instanced. Live, 2400 W Heiman, Rendering look: 16,623 draw calls and 15,950 shadow-casting meshes. One model, `mj01`, is 1,360 meshes for 19,272 triangles. Source: perf.md, finding 3 and the "Live site" table.
- What was built (verified): `siteScene.ts` lines 2483 to 2486 now call `mesh.instancePortfolioMesh(mesh.mergePortfolioMesh(source), placements.map(...))`, from `render3d/portfolioExteriorMesh.ts`. Test: `render3d/instancedHomes.test.ts`. Ledger, local: 16,622 meshes to 205 at 2400 W Heiman; "not measured on a graphics card".
- What remains:
  1. One live run: open https://optimizer-omega-three.vercel.app with `?debug=render` (`RenderView.tsx` line 976), open 2400 W Heiman St (fid 550510), go to 3D, Rendering look. In the console, read `window.__ppRender.info().scene.drawCalls` and `.shadowCasters` (from `stage.ts` `diagnostics()`, line 381 onward). Before: 16,623 and 15,950. Expected: about 205 meshes (the ledger's local figure), close to the scope's "about 80 draws" with instancing. Check that every placed home still shows (none falls back to a bare pad) and that the console has no "Exterior mesh unavailable" warning.
  2. If a machine with a graphics card is at hand, record the orbit frame rate before and after. Otherwise say it was not measured.
  3. Update the ledger to Merged or Done, with the numbers.
- Done means: the live draw-call and shadow-caster counts at 2400 W Heiman (Rendering look) recorded in the ledger,
  every placed home drawn, no "Exterior mesh unavailable" warning; `render3d/instancedHomes.test.ts` passes.
- Optional, not a scope row: perf.md finding 15 (147 unassigned pads are 147 meshes) and finding 14 (a new `WebGLRenderer` on every rebuild, `stage.ts`). Do them only if the owner asks.
- Depends on: nothing. Blocks: nothing.

### SPD-5: The site is graded at least twice per plan (one model data object, one grading)
- Priority P1. Workstream rank 6. Scope order of work: stage 2, step 4 (with NUM-11). The same item appears as NUM-11 and ledger GP-8 ("Grading computed twice from two data objects"). Ledger: Not started, App. Effort: S to M.
- Coordinate with whoever owns NUM-11 / GP-8 so it is built once. It also probably fixes 3D-7 / GP-7 (the Grading tab reports 198 steps in walks and 61.3% cross-slope on 1023 21st Ave N, while the 3D evidence panel says none).
- What is wrong: the workspace builds its own model data and grades it as soon as the plan and terrain exist, with 3D closed: 9.9 s of main-thread time on the large plan, 6.3 to 6.8 s on Heiman, 1.2 s on 21st Ave N (a 1.5 s long task on live). The 3D view then builds a second data object from the same inputs and grades again: 10.5 s on the large plan. Source: perf.md finding 5 (cited there as `SiteWorkspace.tsx:4564, 4631`).
- Where it lives (verified, lines moved):
  - Workspace: `SiteWorkspace.tsx` `sheetModelData` (useMemo at line 4561) calls `buildMassingData(displayElements, {...})` at line 4573. It is graded in `readDesignedStreets` (line 4605, `gradeMassingSite(data)` at 4606) and in the takeoff effect (line 4638, grading at 4645). That takeoff feeds walls, earthwork, utilities, driveway grades and pricing.
  - 3D: `RenderView.tsx` `data` useMemo (lines 148 to 170) uses `keptModelData('render-view', [...])` (`createKeptMemo`, `modelPark.ts` line 62) around its own `buildMassingData` call. Its inputs differ slightly from the workspace's: it adds `scene`, `referenceStudy` and `suppressIllustrativeGarageRamps`, and takes `accessBreak` from a prop, where the workspace reads `routeBreakRef.current`.
  - The grading cache is a `WeakMap<MassingData, Grade>` (`terrain.ts` line 812), so two data objects mean two gradings.
  - A third build: `ui/Massing3D.tsx` line 111 (perf.md: cheap, 0.1 s).
- The fix:
  1. Move the model-data construction into one function in a new module, for example `src/features/site-plan/render3d/planModelData.ts`, that takes every input both callers use and returns a kept (memoised) object via `createKeptMemo`.
  2. The workspace builds it once per plan revision and passes the same object down: `Massing3D` to `RenderView`, through a new prop. Do not reuse `studyData`: that prop forces the Review look and stops Plan lines being remembered (`RenderView.tsx` lines 133 to 135).
  3. `RenderView` uses the passed object when present and keeps its own memo only for callers that pass none (studies, exports).
  4. Not to do: do not change `terrain.ts`. Make no change to what is graded. The walls, cut, fill and pads must come out identical, because they drive site-work cost.
- Done means: a vitest that renders the workspace path with a spy on `gradeMassingSite` and counts calls that miss the cache for one plan revision, with the takeoff run and 3D opened: 2 before, 1 after. Run the grade harness (`docs/audit/2026-12-10/grade-harness/run_measure.sh before` and `... after`) and confirm T1 to T9 are identical. Live: on 1023 21st Ave N, open the planner, wait for the takeoff, then open 3D. Compare the long tasks with perf.md (1.5 s workspace task plus the 3D build). Also check that the Grading tab and the 3D evidence panel now report the same walk steps (3D-7).
- Depends on: nothing. Blocks: SPD-3 is lighter after it. Owner decision: none.

### SPD-6: The wall scan is two thirds of grading on street plans
- Priority P1. Workstream rank 6. Scope order of work: stage 4, step 1. Ledger: "SPD-5 to 10 ... Not started". Effort: M.
- **Blocked for Cursor until the ground-mesh build is merged**, because the code is in `terrain.ts`, which the ground-mesh agent owns.
- What is wrong: `stepWalls` walks a 1 m (3.3 ft) grid over every work area, using number-keyed Sets and Maps, and reads the surface at every cell. It takes 2.3 of 3.4 s of grading at 2400 W Heiman and 7.9 of 11.7 s on the 147-lot plan. Local and code only. Source: perf.md finding 7 and the CPU-profile table.
- Where it lives (verified): `src/features/site-plan/render3d/terrain.ts`, `function stepWalls` at line 759 (perf.md says 748), called at line 1374 inside the street-plan grading. The build plan notes that `stepWalls` runs only on street plans, and that its fast design's claim that sharing the lattice with `stepWalls` would halve grading is "unmeasured; kept as the last, optional step with no number promised" (`build-plan.md` section 3).
- The fix (after the ground mesh lands, and checked with that agent):
  1. Scan a typed-array grid (for example `Float32Array` heights, `Uint8Array` flags) limited to the tie-in reach of pads and paving.
  2. Reuse heights already sampled. Or scan at 2 m (6.6 ft) and refine at 1 m (3.3 ft) only where a step is found.
  3. Not to do: walls are a site-work cost line, and the grading plan is the basis. The scan must find the same walls.
- Done means: a vitest on the harness plan `sf550510` that the wall list (count, lengths, heights) is identical before and after. The harness T8 (walls) must be unchanged on all eight plans, and T10 grading at `sf550510` must fall (5,910 ms in grade.md's T10 table). Live: the Grading tab at 2400 W Heiman shows the same wall face area and cost as before.
- Depends on: ground-mesh build plan steps 6 to 10 merged, and the owner of `terrain.ts` agreeing.

### SPD-9: The entry-walk search takes most of 10 s of grading at 451 Ponder
- Priority P1. Workstream rank 6. Ledger: "SPD-5 to 10 ... Not started". Effort: S to M.
- What is wrong: grading takes 9,989 ms at 451 Ponder Pl (fid 659512), against 268 to 5,910 ms on the other seven harness plans. The report says it is "Mostly the entry-walk search". Source: `docs/audit/2026-12-10/grade.md`, table T10 and finding P3-16. Related, grade.md P1-9: 7 of 7 multifamily building entries end blocked, 3 of them at 451 Ponder with "search ran out of time".
- Where it lives (verified): `src/features/site-plan/render3d/entryWalk.ts` (not on the do-not-touch list). `designEntryWalking` is at line 171 and `ENTRY_WALK_BUDGET_MS = 2500` is at line 134. The deadline is checked only inside the per-door search (lines 209 and 220). Before the first check, the function builds a grid of up to 18,000 points and runs `graph.map(wideFree)` (line 189). Each `wideFree` call tests 9 points against every building, hazard and vehicle polygon. It also builds the `terminal` list (line 199). `spanClear` samples every 0.54 m (1.8 ft). None of this setup counts against the budget, so the budget can be met while the whole function runs much longer. This is a likely cause, read from the code. Profile it before you fix it. The caller is `terrain.ts` line 1548. Do not edit the caller.
- The fix:
  1. Profile `designEntryWalking` on the harness plan `p659512` (vitest plus `performance.now()` around the setup and the search).
  2. Count the setup against the budget. Compute `free` lazily: test a grid point only when the search reaches it, and remember the answer. Prefilter barriers by bounding box before running the point-in-polygon tests.
  3. When the search times out, return a usable result, not nothing. grade.md P1-9 asks for this ("give the entry search a result when it times out (the 2.5 s budget ends with nothing)"). The perimeter-walk part of that finding is GRD-8, which another group owns. Coordinate with them; only the search speed is SPD-9.
  4. Not to do: do not make the grid coarser or drop doors so that the search looks faster. The number of connected entries (harness T7) must not fall.
- Done means: a vitest on `p659512` that `designEntryWalking` returns within the budget plus a small margin. Harness: T10 grading at 451 Ponder falls well below 9,989 ms (record the number); T7 connected entries are the same or more on all eight plans; T1 to T9 are otherwise unchanged. Live: open 451 Ponder Pl, go to 3D, and record the longest task and the Grading tab's entry list.
- Depends on: nothing. Overlaps GRD-8. Owner decision: none.

### SPD-10: First page load ships a 3.5 MB main bundle; distant trees are a third of the triangles
- Priority P2. Workstream rank 6. Ledger: "SPD-5 to 10 ... Not started". Effort: M.
- What is wrong:
  - Bundle: `index-DVCJQ7Zi.js` is 3,471 KB unpacked and 1,073 KB sent, before any parcel is opened. Seen live (perf.md, finding 12). The 620 KB `terrain` chunk (which carries three.js) loads when the planner opens.
  - Trees: `far-trees` 434,640 and `surrounding-trees` 337,280 of 2.3 million triangles on Heiman (Rendering); 773,440 of 3.7 million on the large plan. Local only (perf.md, finding 13).
- Where it lives (verified):
  - `vite.config.ts` `manualChunks` (line 45) splits only react, lucide, supabase and zustand. Routes in `src/App.tsx` (lines 40 to 48) are already `React.lazy`, so the 3.5 MB has some other cause. Find it with a bundle report (no visualiser is installed; add one as a dev dependency, or use `vite build --mode production` with `build.rollupOptions.output` stats).
  - `terrain` loading at planner open is on purpose: the takeoff effect in `SiteWorkspace.tsx` (line 4638) imports `./render3d/terrain` to grade the site for the takeoff, and pricing waits on that takeoff (CAP-3). Do not defer it. The scope's "load terrain only when grading is needed" is already true: grading is needed at open.
  - Trees: `siteScene.ts` lines 2420 to 2436, `scatter(...)` for `nearby` and `beyond` (`opts.light ? 5000 : 11000`), then `plant(beyond, 'far-trees', false)` or `stand(...)`. This is surroundings code, not ground, but `siteScene.ts` is shared with the ground-mesh agent. Keep the diff inside this block and tell that agent.
- The fix:
  1. Bundle: produce the report, find what is eager in `index`, and move it behind the lazy route that uses it. Report the before and after sizes.
  2. Trees: flat cards for trees beyond the site, with their count capped by distance (perf.md, finding 13).
  3. Not to do: do not remove trees on the site itself or the site's own planting. Those are priced (`plantingTakeoff`).
- Done means: a build-size check: `index-*.js` unpacked size before (3,471 KB) and after, recorded in the pull request. A vitest that the far-tree triangle count at 2400 W Heiman, Rendering, falls (record the number; the report's estimate is about 30% fewer triangles in Rendering). Live: the network tab on first load shows the new `index` size. In 3D, the far trees still read as trees from the default aerial.
- Depends on: nothing. Owner decision: none.

---

### Left out on purpose (status Merged)
- CAP-1 (engine gate): Merged, PR #495. The ledger notes it was "Not re-tested with ten sessions"; that test is part of CAP-5.
- SPD-1 (striping from the air): Merged, PR #496, seen on live. The ledger notes "Review aerial on subdivisions still a pale wash". That is a look issue, not speed, and has no row of its own.
- SPD-2 (model reuse): Merged, PR #496. The ledger says "Not timed on live". Check it in the same live run as SPD-4: leave 3D for the 2D plan and come back. Look for the `3d-model-reused` mark in `window.__ppTimeline`; the time back should be well under perf.md's 10.0 s and 12.5 s. Note that the first Plan lines toggle on a look still builds a new model, because `planLines` is part of `modelKey` (`RenderView.tsx` line 835). Only the second toggle reuses the model.

---

## NUM (one set of numbers: drawn, fitted, priced) and LIVE (wrong or missing on live today)

This group is about one thing: every screen, the pro forma and the Excel workbook must read the same homes, mix, floor
area, stalls, site quantities and land basis for one plan, and the live site must not show, price or export a number the
plan does not support. The owner's rules in `CLAUDE.md` govern every item. The goal is the most homes the site holds by
right. When two counts for one plan disagree, fix the lower one upward: never accept the lower count to make numbers tie,
and never cap homes on a preference. The grading plan is the basis for site-work cost: quantities come from what is drawn
on it, and an allowance is used only where nothing is drawn and is labelled as one. Finished work goes to `main`, which
deploys optimizer-omega-three.vercel.app, and is checked there. Order of work: (1) correct the ledger for LIVE-1 and LIVE-9
(already on `main`, see below) and do their live checks; (2) the small NUM-10 fixes (earthwork cost with no walls,
stormwater fee, disturbed area, one acreage), each S; (3) the townhome takeoff, which is NUM-6 and LIVE-5 done as one
piece; (4) the app side of LIVE-4 (garage and basement) and LIVE-3 (home mix for sale prices), which let the owner switch
on two engine changes already live but off; (5) NUM-1 (send the drawn mix, guarded so it never prices fewer homes than
fit); (6) NUM-9 (one parking line); (7) LIVE-8 and LIVE-10; (8) NUM-11 and NUM-8, which wait on the ground-mesh work
and are larger. Build NUM-12 (the tie-out test) from the start and add one row to it with every fix above.

### Notes for this group

- Screenshots and captures named below (for example `live1_mf602_planner2d.png`) were kept in the audit session's
  scratch folder. They are not in the repository. The reports in `docs/audit/2026-12-10/` quote their figures; use those.

All paths below are under `src/features/site-plan/` unless they start with `src/` or `docs/`.

### Merged on `main` but not yet seen on live (check only, no build)

These ledger rows are "Merged", so they are not briefed here. Each still needs its live look before the ledger can say
Done: NUM-2 (headline returns say "at $0 land"; PR #502), NUM-3 (no third pro forma on the Results tab; PR #500), NUM-4
(garage floor not priced as asphalt; PR #500), NUM-5 (curb priced from the curb drawn; PR #501), NUM-7 (site work listed
once; PR #500). Open 1023 21st Ave N (fid 553602) on live and look at the KPI strip, the dock's Results tab, the
Financials tab's Development Budget and the downloaded workbook's `05 Capex & Basis` sheet.

---

### NUM-1: Drawn, fitted and priced home counts differ

- Priority P0; NUM workstream, rank 2 in the scope (section 4.2); scope section 6.1 says it follows MAX-2 and MAX-3.
  Ledger: "Engine side merged (inert), app side waits on MAX-2 and MAX-3". MAX-2 has since been switched on (ledger
  MAX-2 row: 553602 returns 349 homes through the browser's path). MAX-3 is "Not started". Effort M.
- What is wrong: 1023 21st Ave N (fid 553602) showed 310 homes drawn, 349 priced and 78 shown to fit on one screen
  (`docs/audit/2026-12-10/tieout.md`, finding 1, screenshot `live1_mf602_planner2d.png`; confirmed in `live_fin.md`
  table "Confirmed from the tie-out slice"). Priced gross rent was $9,103,644 a year; the drawn mix (65 / 180 / 62 / 3) at
  the same rents is $8,126,868, so revenue was 12% above the drawing. 2700 Charlotte Ave (fid 558613): 454 drawn, 96 fit,
  515 financed (`live_mf.md` F1). The cause then was parking capping the drawing at 310 while the pro forma re-sized the
  mix to the building area. With MAX-2 on, the engine now plans 349 on 553602; whether the live plan on screen draws 349
  has not been seen yet (ledger MAX-2: "Not yet: ... a look at a redrawn plan on the live site").
- Where it lives:
  - `api/planFinancials.ts` `financialsPlan()` (line 85 on): for `kind === 'mf'` it sends only `units`, `gsf`,
    `stories`, `stalls` and the site takeoff (line 122). No mix is sent.
  - `SiteWorkspace.tsx` `financialsSheet` (`useMemo`, line 4703; the apartment branch is line 4718) and
    `financialsDrawnMix` (line 4722), which already builds the drawn mix from `reconcileUnitMix` (`ui/unitMixReconcile.ts`)
    for display only.
  - The engine can already hold a drawn mix: `metrics.unit_mix_drawn`, release `mf_unit_mix_hold_drawn`
    (`docs/handoff/2026-12-10/HANDOFF.md`, "Merged to main on 12-10"; scope section 6.1).
  - The fit count shown ("78 / 310") is `render3d/apartmentFitTakeoff.ts` `apartmentFitTakeoff()`, used in
    `SiteWorkspace.tsx` line 4692.
- The fix:
  1. Open 553602 on live first and record what the header, the Financials banner and "Concept fit" read now that MAX-2 is
     on. Write it in the ledger.
  2. In `financialsPlan()` add the drawn mix to `metrics.unit_mix_drawn` for apartment plans (pass `financialsDrawnMix`
     through `financialsSheet`). Send it only when the drawn count is at least the engine's maximum for the plan
     (`unit_program.units_engine` from the last pricing answer, or the plan's own max-buildout figure). When the drawn
     count is lower, do not send it: show the gap on the Financials banner with the cause and how many homes it costs
     (for example "349 fit the building area; 310 drawn: parking"). This keeps the owner's rule: the lower number is
     fixed upward, never priced as the answer.
  3. Do not hide the fit gap (78 of 310). That is MAX-3 / MF-1 / MF-2 (another group, both app and engine). Until it is
     fixed, label the fit figure as a concept study, as `SiteWorkspace.tsx` line 4695 already does, and do not let it cap
     the priced count.
  - Do not: price the fit count, cap homes at 78, or send the drawn mix while it is below the maximum.
- Done means: a vitest in `api/planFinancials.test.ts` that `financialsPlan()` carries `unit_mix_drawn` equal to the
  drawn rows when drawn >= engine max, and leaves it out (and returns the gap reason) when drawn < max. A NUM-12 row:
  homes and mix equal across plan summary, `financialsSheet`, pricing request and workbook. On live, 1023 21st Ave N:
  header units, Financials banner and workbook `08 Rent Roll Audit` show one count (349 if the redrawn plan holds 349);
  the banner no longer says "The plan draws 310 units; the proforma finances 349".
- Depends on: MAX-2 (on), MAX-3 (not started, another group) for the fit number. Owner decision: settled 12-10, "max out
  units" (scope section 7, item 3).

### NUM-6: Townhome pro forma ignores the drawn site (same as GP-4, TH-2; build with LIVE-5)

- Priority P1; NUM workstream rank 2 (scope 4.2; stage 4 in section 5). Ledger: Not started. Effort M.
- What is wrong: townhome site work is a per-lot allowance, not a takeoff. 2622 W Heiman St (fid 667574, 32 townhomes):
  "$39,097 per lot allowance ('priced per lot, not from takeoff')" (`tieout.md`, finding 6 and the 2622 table). 468 Ponder
  Pl (fid 659461, 40 townhomes): site work $1,639,133 ($40,978 a home), which the workbook's `07 Assumptions` calls "Priced
  per lot, not from a takeoff" while `05 Budget & Basis` calls the same line "Engine site takeoff" (`live_fin.md` 2b and
  F7). The alley, guest stalls, walks and utilities are not taken off; water and sewer line fees are skipped; the grading
  permit is priced on the whole site (141,134 sq ft) while Grading says 2.22 acres (`tieout.md` finding 6).
- Where it lives:
  - `render3d/siteTakeoff.ts` `siteTakeoff()` line 99: returns `null` unless the grade has designed street profiles or
    the utilities plan has sewer laterals. A mews or alley plan has neither, so no takeoff is sent.
  - `render3d/utilitiesPlan.ts` `utilitiesPlan()`: mains are laid only along designed street profiles
    (`const streets = input.profiles...`, line 171; `sewerMains`, line 180). Townhome alleys are polygons of kind `alley`
    (`api/thV3Plan.ts` line 252) with no profile, so no mains, so no laterals.
  - `api/planFinancials.ts` `financialsPlan()` townhome branch, line 132: sends `units`, `unit_w_ft`, `street_ft`,
    `site_acres` and the takeoff if one exists.
  - `SiteWorkspace.tsx` townhome sheet, line 4711.
- The fix:
  1. In `utilitiesPlan.ts` (not on the do-not-touch list), when a plan has alleys and no designed street profile, lay the
     water, sewer and conduit mains along each alley's centreline (from the alley polygon), with heights read from the
     grade the caller passes in. Do not add alley profiles inside `terrain.ts` (do-not-touch).
  2. In `siteTakeoff.ts` let the takeoff run when there are alley mains or laterals; take alley paving, guest stalls,
     walks, stoop walks and services from what is drawn.
  3. In `financialsPlan()` let townhome plans send the same site keys a subdivision sends (paving, curb, sidewalk,
     utilities, disturbed area), so the engine prices sitework from the plan (`site_takeoff: 'plan'`).
  4. Fix the label: the workbook must say "from the plan's takeoff" or "allowance", never both
     (`finance/forSaleExcel.ts`).
  - Do not: keep the per-lot allowance where the plan draws the work. The grading plan is the basis.
- Done means: a vitest on a townhome fixture (there is no townhome takeoff fixture in the repository today; capture one
  for 2622 W Heiman or 451 Ponder from a local run) that
  `siteTakeoff()` returns non-null with water main, sewer main, laterals equal to the home count and alley paving above
  0. On live, 451 Ponder Pl (fid 659512, 58 townhomes): the for-sale budget's Site work is itemized (no "Priced per lot"),
  the workbook label agrees, and the grading permit is priced on the Grading view's disturbed area.
- Depends on: none in the app. Blocks LIVE-5. GP-4 and TH-2 are the same item: close all three together in the ledger.

### NUM-8: A manual edit changes nothing downstream

- Priority P1; NUM rank 2 (stage 4). Ledger: Not started. Effort M to L.
- What is wrong (local only, not seen on live): on 1023 21st Ave N, deleting the only parking element (74,798 sq ft) in
  Edit mode and clicking Done left the revision at `fa40af98`, the headline at "353 modeled", sent no new pricing request
  and showed no "out of date" notice (`tieout.md` finding 8, screenshot `edit602c_done.png`). Not tested: adding a
  building, changing stories, or any edit on live.
- Where it lives: the revision is `scene/buildScene.ts` `planRevision()` (line 170), a hash of `sceneRevision()` (line
  199: id, type, floors and coordinates of every element) and `sceneQuantityRevision()` (line 152). By that code a deleted
  element should change the revision, so first find out why it did not: whether the edit removes the element from the
  `elements` list the scene is built from, or whether the garage is re-made from plan metadata (a synthesized plate). Edit
  mode is the `editMode` state in `SiteWorkspace.tsx` (line 327; button at line 6425). Pricing follows
  `planRevisionForPricing` (line 4730) through `usePlanPricing` (`api/usePlanPricing.ts`).
- The fix: reproduce locally with the 553602 fixture (`render3d/__fixtures__/21st-ave-n-553602-podium.json`). Make an
  accepted edit produce a new revision, recompute the metrics and takeoff, and mark pricing stale ("Figures are for the
  plan before your edit. Re-price.") until re-priced. Then test the other edits: add a building, change stories.
- Done means: a workspace test (in the style of `SiteWorkspace.test.tsx`) that deleting the parking element changes
  `scene.identity.planRevision`, the stall count, and triggers one new pricing call. On live, one edit on one parcel (no
  save) shows the stale notice and a new revision id.
- Depends on: none. Owner decision: none.

### NUM-9: Five parking counts on one page

- Priority P2; NUM rank 2 (stage 4). Ledger: Not started. Effort M.
- What is wrong: 1023 21st Ave N: 389 required (typology defaults), 353 modeled, 151 drawn on P1, KPI "not evaluated",
  ratio 0.00, nothing in the pro forma or workbook (`tieout.md` finding 10). 468 Ponder Pl, 117 apartments: "216 drawn ·
  99 reachable from the street · 57 in the bay-fit estimate · 14 meet the surface screen · 161 required"; KPI "14 / 161",
  Schedule "0.85/u", Results "216 / 161 · Parking ratio 1.85" (`live_fin.md` 2a). 451 Ponder: the pro forma is sent 200
  while the KPI shows 3 (`tieout.md` finding 10).
- Where it lives: a shared reader exists, `ui/parkingCounts.ts` (`parkingCounts()`, `parkingCountsLine()`), used by
  `ui/KpiStrip.tsx`, `ui/BuiltHeadline.tsx`, `ui/TabulationPanel.tsx` and `SiteWorkspace.tsx` line 67. But:
  `ui/TabulationPanel.tsx` still computes a requirement from typology defaults (`PARKING_RATIO_DEFAULTS`, lines 89 to 95,
  used when the engine gives none) and its own ratio (line 246); `ui/ResultsPanel.tsx` prints `metrics.parkingRatio` and
  `stallsProvided / stallsRequired` raw (lines 55 to 67); the pricing request sends `metrics.stallsProvided`
  (`SiteWorkspace.tsx` line 4718); the workbook has no parking count (`live_fin.md` F14).
- The fix: one parking record (required with its source, provided by kind: surface drawn, reachable, structured garage
  by level, townhome garages; status) built once per revision from `parkingCounts()`. Every panel, the pricing request and
  the workbook read it. Garage stalls count as provided. An unknown requirement says "not evaluated", never a typology
  guess. The pricing request sends the provided count the record states.
  - Do not: let a parking figure lower the home count where the code requires no parking (owner rule; MAX-2).
- Done means: a test that KPI, Schedule, Results, pricing request and workbook show the same provided, required and
  ratio for the 553602 and 468 Ponder fixtures. On live, 468 Ponder Pl apartments: one parking line on every tab.
- Depends on: LIVE-4 (garage levels) for the structured count; LIVE-5 for townhome garages. Watch for `s1-screen-fixes`
  touching `api/parkingFacility.ts`: rebase after it lands.

### NUM-10: Acreage, disturbed area, stormwater fee, earthwork cost without walls (same as GP-3 and GP-6)

- Priority P2 (scope 4.2); GP-3 and GP-6 are the same work in the GP table. Ledger: Not started. Effort S each, four parts.
- What is wrong, part by part:
  - **(a) Acreage differs by view.** 1023 21st Ave N: 2.90 deeded, 2.89 header, 2.88 Grading, 2.8859 workbook. 2400 W
    Heiman (fid 550510): 13.18 header, 13.15 Grading, 10.99 pro forma; the header's "3.91 du/ac gross" divides by the 10.99
    net acres (`tieout.md` finding 11). 0 Martingale Dr (fid 680719): 70.73 header, 70.58 Grading, "the 1.59 ac site" in
    the Inspector (`live_sf.md` 1.3).
  - **(b) Disturbed area larger than the site.** 4.65 acres on a 2.88-acre site; the Grading view itself reports 1.73
    acres graded off the property; the 202,554 sq ft feeds the grading permit, sod and silt fence (`tieout.md` finding 12,
    screenshot `live1_mf602_grading.png`).
  - **(c) Stormwater capacity fee never priced.** Every engine response says "fees not priced, missing quantity:
    mws_sw_capacity (impervious_sf)"; the app never sends `impervious_sf` (`tieout.md` finding 13).
  - **(d) No earthwork cost on the Grading tab without walls.** 2622 W Heiman: the engine priced $36,959 + $4,000; the
    Grading tab shows "no quantity-based price applied" (`tieout.md` finding 14). Same on 468 and 451 Ponder (`live_th.md`
    numbers table) and 0 Martingale Dr (`live_sf.md` 1.3).
- Where it lives:
  - (a) `SiteWorkspace.tsx` uses `mappedAcres ?? parcel.deeded_acres` at lines 4094, 4534, 5795, 5912, 6089, 7295; the
    subdivision's net `sfV1Summary.siteAcres` at lines 4236, 4710, 5953; `ui/GradingPanel.tsx` line 263 prints
    `r.site.acres` from the parcel ring; the engine returns its own `site_acres`.
  - (b) `render3d/streetProfileReport.ts` `earthworkTakeoff()` (line 204) counts every changed cell inside the plan's
    extent plus the tie-in reach as disturbed (`disturbedAcres`, line 242), on or off the parcel. It is called by
    `gradedEarthwork()` in `render3d/terrain.ts` (do-not-touch). `SiteWorkspace.tsx` line 4670 turns it into `disturbed_sf`
    for pricing, and `render3d/siteTakeoff.ts` `plantingTakeoff()` uses it for sod.
  - (c) `api/planFinancials.ts` `financialsPlan()` never puts `impervious_sf`. `render3d/siteTakeoff.ts` already has the
    de-overlapped `footprint_sf`, `pave_sf` and `sidewalk_sf`.
  - (d) `SiteWorkspace.tsx` `gradingRates` (`useMemo`, lines 4766 to 4775) returns `undefined` unless both an earthwork
    rate and a retaining-wall rate exist (`excavationCy != null && wallFaceSf != null`), so a plan with no walls gets no
    rates and `render3d/gradingReport.ts` line 241 leaves `costs.earthwork` null.
- The fix:
  - (a) One site record per parcel with three labelled figures: deeded, mapped, and planning (net of held land). Every
    view picks one by name and says which. Density says its basis ("3.27 du/ac on 13.15 ac gross; 3.91 on 10.99 ac net").
  - (b) Add an optional parcel ring to `earthworkTakeoff()` in `streetProfileReport.ts` and return on-parcel and
    off-parcel disturbed area separately. Since `gradedEarthwork()` is in `terrain.ts`, call `earthworkTakeoff()` with the
    ring from a small wrapper outside `terrain.ts` (for example in `render3d/gradingReport.ts`), or leave a note for the
    ground-mesh agent to pass it through. Price the permit, sod and silt fence on the on-parcel area; show off-parcel
    grading as its own line.
  - (c) Send `impervious_sf = footprint_sf + pave_sf + sidewalk_sf` from the same takeoff (already de-overlapped, so the
    garage under the building is not counted twice).
  - (d) Accept the earthwork rate alone in `gradingRates`; the wall rate is optional.
  - Start (a) and (d) after `s2-one-checks-list` is on `main` (it edits `ui/GradingPanel.tsx`).
- Done means: tests: `gradingRates` with no wall line gives an earthwork cost; `financialsPlan()` carries
  `impervious_sf`; disturbed area on the 553602 fixture is at most the parcel area. On live: 1023 21st Ave N Grading shows
  disturbed on-parcel at most 2.88 ac with off-parcel listed apart, and the engine budget has a stormwater capacity fee
  line; 451 Ponder Pl Grading shows an earthwork cost equal to the budget's earthwork lines ($167,926 + $60,000 per
  `live_th.md`, or whatever the current plan prices); 2400 W Heiman shows one acreage per label.
- Depends on: (b) touches the edge of the ground-mesh work; coordinate before editing anything the mesh reads. GP-3 and
  GP-6 close with this item.

### NUM-11: Grading computed twice from two data objects (same as GP-8, SPD-5)

- Priority P1; stage 2 item 4 in the scope. Ledger: Not started. Effort S to M.
- What is wrong: the site is graded more than once per plan from different data objects, so the Grading tab, the takeoff
  and the 3D can disagree. On 1023 21st Ave N the Grading tab reports 198 steps in walks and 61.3% cross-slope; the 3D
  evidence panel says none (scope 3D-7, `live_3d.md`).
- Where it lives: `gradeMassingSite()` (`render3d/terrain.ts` line 815) is called in `SiteWorkspace.tsx` at line 4606
  (`readDesignedStreets`), line 4645 (takeoff for pricing), line 4808 (Grading and Utilities views) and line 4931
  (`readSectionGround`); again in `render3d/siteScene.ts` line 898 (the 3D build) and in `render3d/RenderView.tsx` line
  176 (dev only). Each workspace call runs on `sheetModelData()` (`useMemo`, line 4561).
- The fix: step 1 (now): one cached grade per plan revision in the workspace (a memo keyed on the `sheetModelData`
  result and `scene.identity.planRevision`), used by the four workspace calls. Step 2 (after the ground mesh lands): pass
  that same grade into the 3D build instead of `siteScene.ts` grading again. Do not edit `siteScene.ts` until steps 6 to 10
  of the ground-mesh build plan are merged; ask the owner or that agent first.
- Done means: a test that counts `gradeMassingSite` calls on one revision in the workspace (one). Grading tab and 3D
  evidence panel agree on walk steps and cross-slope for 553602. Re-run the grade harness
  (`docs/audit/2026-12-10/grade-harness/run_measure.sh`) before and after: no change in the eight plans' numbers.
  Live: on 1023 21st Ave N, the browser profiler shows one grading long task per plan open (was two), and the Grading
  tab's walls, cut and fill are unchanged from before the change.
- Depends on: GRD-1 stage B for step 2. Blocks 3D-7 and SPD-5.

### NUM-12: Tie-out tests

- Priority P1; stage 2 item 4. Ledger: Not started. Effort M.
- What is wrong: nothing fails when views drift (scope 4.2). The audit found the drift by hand.
- Where it lives: some single-pair tests exist: `finance/siteWorkOnce.test.tsx`, `finance/returnsLandBasis.test.tsx`,
  `render3d/siteTakeoffPaving.test.ts`, `api/usePlanPricing.test.tsx`. Fixtures: `render3d/__fixtures__/21st-ave-n-553602-podium.json`
  (apartments), `api/__fixtures__/heiman-550510.json` (subdivision). No townhome fixture with a takeoff yet.
- The fix: one test file per product (apartments, subdivision, townhomes) that builds the plan summary, the floor-plan
  count, the takeoff, the pricing request and the workbook input from one fixture and asserts equal homes, mix, gross floor
  area, stalls, paving, curb, sidewalk, earthwork and walls. Mark known gaps as `it.todo` with the ledger id and remove the
  `todo` as each item closes. Add the file to the `build-test` job's normal `npm run test`.
- Done means: the test runs in CI and fails if any one view's figure changes alone. Each NUM and LIVE fix in this group
  adds its row. Live check: the test itself does not show on the site; for each row added, open the fixture's parcel on
  live (553602, 550510, and 667574 once the townhome fixture exists) and confirm the header, Financials and the
  downloaded workbook show the figure the test asserts. Record any live figure that differs in the ledger.
- Depends on: grows with every item here.

---

### LIVE-1: Fallback plan shown, priced and exported

- Priority P0; scope 6.2. Ledger says "Built (in progress)". **The ledger is out of date: the work is on `main`.**
  Commits `891fb46` and `8ae19b5` (the `s2-fallback-plan` patch) were merged in PR #504 ("Keep a subdivision when one home
  overlaps; never price a fallback plan; handoff material"). Effort S for what remains.
- What was wrong: 5525 Mt View Rd (fid 660125) showed, priced ($9.50M, 2.31%) and exported a first layout with 44 stalls
  and no drive to the street; the engine's answer 55 s later changed nothing; Utilities read "all pass" (`live_mf.md` F3,
  screenshot `Lmv_10_plan.png`).
- Where it lives now: `api/firstLayout.ts` (`isPlaceholderLayout`, `FIRST_LAYOUT_LABEL`, `FIRST_LAYOUT_EXPORT_BLOCK`,
  `compareOutcome`); `SiteWorkspace.tsx` lines 299 to 303 (state), 4016 to 4020, 4732 (`designDrawing` includes
  `placeholderOnSheet`, so nothing prices it), 4893 (impact card), 6126 on (the notice), 7323 (Results gets no metrics);
  tests in `SiteWorkspace.firstLayout.test.tsx` and `api/firstLayout.test.ts`.
- What remains: (1) the live check; (2) the scope's third point, "a plan with no access fails its checks": a kept layout
  whose parking has no route (`api/accessFinding.ts` `NO_DRIVE_TO_STREET`, `PARKING_NOT_REACHABLE`) is still priced; in
  `SiteWorkspace.tsx` line 5070 the finding only draws the route-break mark. The `s2-one-checks-list` patch edits
  `accessFinding.ts`; after it lands, check whether it already makes this a failing check, and if not, add it there, and
  have a failing access check say so on the Financials banner.
  - Do not: block a plan that has a route; do not drop homes to fix access.
- Done means: a test that a kept plan with `NO_DRIVE_TO_STREET` shows a failing check on every tab. On live, 5525 Mt View
  Rd: "First layout, not the final plan" while the comparison runs; after it ends, the sheet says unchanged or replaced;
  if the plan still has no drive, the checks say so. Update the ledger to "Merged, PR #504" with what was seen.
- Depends on: `s2-one-checks-list` (do not touch until ported).

### LIVE-2: 468 Ponder Pl: 117 of 216 stalls with no route to the street

- Priority P0; scope 6.2. Ledger: "Other session", Engine. Effort M. **Engine: owner or engine session only.**
- What is wrong: live 468 Ponder Pl (fid 659461) draws 117 of 216 stalls with no route to the street ("Drive stops here,
  14 ft short") (scope 6.2; `live_fin.md` 2a lists "216 drawn · 99 reachable from the street").
- Where it lives: the surface-parking engine function (another session's area; scope section 7 item 5). App side that
  already reports it: `api/accessFinding.ts`, `ui/parkingCounts.ts` (`reachable`).
- What the app side needs: nothing new to build; once the engine is fixed, the reachable count must equal the drawn count
  on this parcel. Add a NUM-12 row (reachable = drawn for an accepted apartment plan) once it is.
- Done means (for whoever fixes the engine): on live, 468 Ponder Pl apartments show every stall reachable; no "Drive stops
  here" callout.
- Depends on: the other session's surface-parking work and owner decision 4 (section 4). Related: MF-7 (same function).
  Cursor: only the NUM-12 row, after the engine fix.

### LIVE-3: Detached homes priced from townhome sales (app side)

- Priority P0; scope 6.2. **Status (2026-12-11):** engine **ON** (release `sale_price_by_product_on_2026-12-11`, 86;
  `dense_then_widen` still false). App `home_mix` on main (#519). Bowfield verified $214 → $170.09/sf. Effort M (app).
  Prior ledger (off): "Built, switched off: live 2026-12-10 (release `sale_price_by_product_off_2026-12-10`,
  `sale_price_by_product.on` false). App side (send `home_mix`, comps by product) not built."
- What is wrong: at 4701 Bowfield Dr (fid 682644) all 42 comps are townhomes (716 to 2,124 sq ft); their $214 per sq ft
  median is applied to a blended 3,049 sq ft home; every home shows a loss; a 1,364 sq ft and a 4,683 sq ft home both
  price at $214 per sq ft (`live_fin.md` F2, screenshots `fs-home-mix-sales.png`, `fs-summary.png`). The engine fix is
  live but off; with it on for one transaction: Bowfield $170 per sq ft from 99 detached sales, by plan $18,342,243
  (ledger LIVE-3 row; `docs/handoff/2026-12-10/engine/RELEASES.md`). Note from the engine proposal: correct comps make
  Bowfield's loss larger, not smaller (`engine/eng-sale-comps/proposal.md`, "1.").
- Where it lives (app):
  - `api/planFinancials.ts` `priceInventory()` sends one blended `home_sf` (line 195 to 198).
  - `housing/pricingTakeoff.ts` `housePricingTakeoff()` already returns `byDesign` (line 23, built at line 69).
  - `finance/SaleComps.tsx` calls `fn_new_home_comps` with only `p_ogc_fid` (line 40).
  - `finance/ForSaleFinancials.tsx` line 58 takes `revenue.gross_sales` from the engine.
- The fix (from `engine/eng-sale-comps/proposal.md`, "App work this needs"):
  1. Send `home_mix` from `byDesign`, plus one row for homes on the allowance so the homes add up to the plan. Values must
     be JSON numbers (text is ignored with `home_mix_not_used`).
  2. `SaleComps.tsx`: call `fn_new_home_comps` with `p_opt {product, sizes}`; show the product in the summary line; use
     `price_by_size` for "Use $X a home".
  3. Home Mix & Sales: one row per plan from `revenue.price_by_plan`.
  4. Show `too_few_new_home_sales_of_this_product` as a warning beside the price.
  - These work with the switch off (the engine ignores `home_mix` then). Do not switch it on; that is the owner's call.
- Done means: a vitest that the pricing request carries `home_mix` summing to the plan's homes. On live with the switch
  still off: Bowfield's Financials unchanged, comps table shows product. After the owner switches on: Home Mix & Sales
  shows a price per plan and the comps are detached homes.
- Depends on: owner decision to switch on, and on `dense_then_widen` (RELEASES.md "Open before switching on").
  **Switching on is engine work: owner or engine session only.** Also SF-5 (mix for margin) builds on this.

### LIVE-4: Garage has no cost line; basement not excavated (app side; same as GP-2)

- Priority P0; scope 6.2. Ledger: "Engine built, switched off ... App side (send garage quantities, ledger category,
  basement on Grading tab) not built; no garage rate loaded." Effort M (app).
- What is wrong: 1023 21st Ave N: the podium garage has no cost line, while $498,791 of surface-lot work the plan does not
  have is priced (asphalt, stone, 9 inlets, 837 ft of storm pipe, 11 light poles) (`live_fin.md` F3). 2700 Charlotte Ave
  (fid 558613): B1 level 55,874 sq ft, total cut 2,828 CY; a 10 ft level is about 20,700 CY (`live_mf.md` F8 and the
  table at line 93).
- Where it lives (app):
  - `api/planFinancials.ts` `financialsPlan()`, apartment branch line 122: no garage keys.
  - `render3d/siteTakeoff.ts` `planUtilities()` line 92: `parking` includes polygons that are inside a structure, so
    inlets, storm pipe and light poles are sized for a surface lot under the building. `siteTakeoff()` already removes
    those polygons from paving (the `inStructure` set, after line 99); `planUtilities()` does not.
  - `finance/costLedger.ts`: categories at line 3; unknown inputs fall to `unclassified` (line 44) and raise "Confirm
    accounting category" (line 80).
  - Grading view: `ui/GradingPanel.tsx` and `render3d/gradingReport.ts`.
- The fix (from `engine/eng-garage-cost/proposal.md`, "App (not in this deliverable)"):
  1. Send `garage_levels_above`, `garage_levels_below`, `garage_sf_above`, `garage_sf_below` (plate area times levels,
     from the drawn garage element), `garage_stalls_above`, `garage_stalls_below`, and `garage_levels`. Zero as zero. Send
     the drawn area (the proposal notes 74,798 sq ft plate against 61,211 under the building; use what is drawn).
  2. In `planUtilities()` leave structure polygons out of `parking`.
  3. Grading view: show the basement volume (garage area below grade times 10 ft) as its own line beside surface cut and
     export. Do not add it to `earthwork_cut_cy` (it would be priced twice).
  4. `costLedger.ts`: file `garage_above_psf`, `garage_below_psf`, `garage_in_building_rate` under the building.
  - Do not: invent a garage rate. None is loaded; the engine flags it unpriced until the owner loads one.
- Done means: tests that `financialsPlan()` sends the garage keys for the 553602 fixture and that `planUtilities()` on it
  gives 0 inlets and 0 light poles for the structure. On live, 1023 21st Ave N: no inlets, storm pipe or light poles for a
  surface lot; Grading shows the basement line. After the owner switches `mf_garage_cost.enabled` on: a garage line (or
  "structured parking unpriced" with its area) in the budget.
- Depends on: switching on and loading a rate are **engine: owner or engine session only**. Feeds NUM-9.

### LIVE-5: Townhome utilities, parking and built area read zero

- Priority P0; scope 6.2. Ledger: Not started. Effort M (the utilities part is NUM-6; parking and built area are S).
- What is wrong: 468 Ponder Pl (fid 659461) and 451 Ponder Pl (fid 659512), townhomes: Utilities shows sewer 0 ft, water
  0 ft, "0 homes", "0 of 0" drain, and "CHECKS · ALL PASS"; Results "Built SF 0" and "Parking Ratio 0.00"; Compliance "No
  parking counted" though every home has a two-car garage (`live_th.md` numbers table and P0 findings 2, 3, 4; screenshots
  `live_p468_12_view_utilities.png`, `live_p451_12_view_utilities.png`, `live_p468_17_dock_results.png`). Home size reads
  2,400 sq ft on the plan basis and 2,064 sq ft in Financials (finding 4).
- Where it lives:
  - Utilities: see NUM-6 (mains only along designed street profiles). The checks pass on nothing: in
    `render3d/utilitiesPlan.ts`, `sewer.gravity` passes when `pumped.length === 0` (line 471) and `water.hydrants` passes
    when no home is served (`!servedNew.length`, line 478). `ui/UtilitiesPanel.tsx` line 167 prints "all pass" when no
    check failed.
  - Results: `ui/ResultsPanel.tsx` prints `metrics.parkingRatio` (line 66) and `metrics.totalBuiltSF` (line 82) as given.
    It is rendered from `SiteWorkspace.tsx` line 7321.
- The fix: utilities from NUM-6. A check with nothing to measure says "not evaluated", never pass (add a third state to
  the check type at `utilitiesPlan.ts` line 97). Count each townhome's garage stalls as provided parking in the townhome
  metrics and pass them to Results and Compliance. Results shows homes times one home size, the same size the pro forma
  prices; label the plan basis figure as the zoning envelope.
  - Edit `UtilitiesPanel.tsx` only after `s2-one-checks-list` is on `main`.
- Done means: tests: a check with 0 homes is "not evaluated"; Results on a townhome fixture shows built area = homes x
  home size and a parking ratio above 0. On live, 451 Ponder Pl: Utilities lists 58 services and mains in the alley, no
  "all pass" on zeros; Results shows built area and parking.
- Depends on: NUM-6; `s2-one-checks-list`.

### LIVE-7: No land price returned

- Priority P1; scope 6.2. Ledger: Owner decision, Engine. Effort M. **Engine: owner or engine session only.**
- What is wrong: "No supported bid" on four of four plans; the rental target's source reads "Owner's target on a
  distressed acquisition. A ground-up target has not been set"; the engine's land figures use three bases ($27,253,000
  on 553602 from widened comps; $4,130,000 on 468 Ponder, the assessed land; $7,826,000 on Bowfield from a wide comp
  range); existing buildings and demolition are ignored (468 Ponder assessed total $19,736,000) (`live_fin.md` F4, F5).
- Where it lives: engine pricing; app side `finance/supportedLand.ts`, `finance/LandAcquisition.tsx`,
  `finance/inputs.ts`.
- What the app side would need once the owner sets ground-up targets: show the residual as a number even when negative
  ("supports -$5.4M"), list the land comps behind the engine's figure, and show improvements and demolition when the
  engine returns them. No app change before the owner's decision.
- Done means (after the decision and the engine change): a test on `finance/supportedLand.ts` that a negative residual
  shows as a number; on live, 553602, 468 Ponder and 4701 Bowfield show a land figure with its basis named, or a
  negative residual as a number, never "No supported bid" with no figure.
- Depends on: owner decision 13 (section 4), then the engine (owner or engine session only). Related: NUM-2 (land basis
  label, merged).
- Owner decision needed: ground-up targets and one land rule (scope section 7, item 2 is related).

### LIVE-8: One house, three distances to the street

- Priority P1; scope 6.2. Ledger: Not started. Effort S to M.
- What is wrong: 0 Martingale Dr (fid 680719, one lot on 70.73 acres): the Inspector says "a 626-ft driveway"; Grading
  models and prices a 128.2 ft driveway; Utilities prices a 1,970 ft water service and a 1,970 ft sewer lateral, $257,598,
  23% of the $1.10M cost (`live_sf.md` 1.3 table and finding 3a). Which is right is unverified.
- Where it lives: the "626-ft driveway" text is not in `src/` (searched for "ft driveway"); it most likely comes from the
  engine's notes on the sf_v1 plan. Utilities services: `render3d/utilitiesPlan.ts`, the `onExisting` rule (line 278 on)
  ties a home to the existing street by the nearest point (`service()`), not along the drawn drive; `MAX_SERVICE_FT` is
  150 (line 35) but applies only to new mains. Grading drives: `render3d/gradingReport.ts` (`drives`).
- The fix: for a one-lot plan, take the drawn driveway (the `driveway` element from `api/sfV1Plan.ts`, line 960) as the
  access line; run the water, sewer and electric services along it from the house to the street it meets; Grading and the
  budget use the same length. If the engine's note gives another length, show the plan's and flag the engine note.
- Done means: a test on a one-lot fixture that service length equals driveway length within a few feet. On live, 0
  Martingale Dr: Inspector, Grading and Utilities give one length, and the services cost follows it.
- Depends on: none. Related: MAX-5 (Martingale's "307 max" header) is another group's.

### LIVE-9: "Queued" bar with no outcome

- Priority P1; scope 6.2. Ledger says "Built (in progress)". **Out of date: merged in PR #504** with LIVE-1 (same
  commits). Effort S (check only).
- What was wrong: with the engine gate, a plan and its prices showed under "Queued" and nothing reported the outcome; on
  2700 Charlotte Ave the bar cleared at 20 s while the long path ran to 67 s (`live_mf.md` F10).
- Where it lives now: `ui/EngineWorkingBar.tsx`, `api/engineGate.ts`, `SiteWorkspace.tsx` (first-layout notice, line 6126
  on). UI-3 (working bar stops on a failed context) is in `s1-screen-fixes`, being ported.
- Done means: on live, 2700 Charlotte Ave: the bar stays up until the last engine call ends and then says "plan unchanged"
  or what changed. Update the ledger to "Merged, PR #504" with what was seen.
- Depends on: nothing (check only). The failed-context bar (UI-3) comes with `s1-screen-fixes`; do not edit
  `EngineWorkingBar.tsx` before it lands.

### LIVE-10: Empty Schedule tab; same-address search

- Priority P1; scope 6.2. Ledger: Not started. Effort S each.
- What is wrong: on 2400 W Heiman (43 lots) and 0 Martingale Dr the Schedule tab is empty and "Full schedule" only
  scrolls the side panel (`live_sf.md` finding 9, screenshots `live_heiman_11_full_schedule.png`,
  `live_heiman_05_dock_tabulation.png`). Search for "0 MARTINGALE DR" returns four rows that differ only by parcel number
  and zoning; the first is a 1,913 sq ft sliver that draws 0 lots (`live_sf.md` finding 10).
- Where it lives: `ui/TabulationPanel.tsx` builds rows from buildings' unit mix and returns `null` when there are none
  (line 168); subdivision houses carry no apartment mix. The link is `SiteWorkspace.tsx` line 7220 (`setDockTab('tabulation')`).
  Search: `src/lib/parcelSearch.ts` `searchParcels()` and `searchTerm()` (the `find_planner_parcels` RPC); `ParcelHit`
  has only `ogcFid`, `address`, `parcelNumber`, `zoning` (line 5). Shown by `src/components/ParcelSearchBox.tsx` and
  `src/components/CommandPalette.tsx`.
- The fix: Schedule: for a subdivision or townhome plan, a lot schedule (lot, width by depth, area in sq ft, home plan,
  heated sq ft, price) from the lots on the sheet and `housePricingTakeoff()`. Search: show acres and parcel number in
  each row, largest first. The RPC does not return acres; either fetch `deeded_acres` for the returned `ogc_fid`s with a
  read-only select on `parcels` (as the legacy path already selects from that table; app code only, through the
  visitor's own session, with no new grant, table or function), or ask the engine session to add acres to
  `find_planner_parcels` (engine: owner or engine session only). If the select is refused for a signed-out visitor, do
  not ask for a grant: show acres only when signed in.
- Done means: tests: the Schedule tab lists 43 rows on the Heiman fixture (`api/__fixtures__/heiman-550510.json`);
  search rows include acres. On live: 2400 W Heiman Schedule tab shows 43 lots; searching "0 Martingale Dr" shows four
  rows with acres, the 70.73-acre parcel first.
- Depends on: none.

---

## GRD, GP and 3D-n items (grading and the 3D), excluding the ground mesh items listed as not for Cursor

This group covers three things. First, the grading plan: one set of finished heights per site, computed in the browser by `gradeMassingSite` (`src/features/site-plan/render3d/terrain.ts:815`). Second, the site-work numbers that come from that plan: the Grading tab, the takeoff and what goes to the pro forma. Third, the 3D, which must draw that plan and nothing else. The owner's rule (`CLAUDE.md`, "The grading plan is the basis") decides every fix here. If the 3D, the Grading tab, the takeoff or the financials disagree with the grading plan, fix the one that disagrees. If the plan itself is wrong, fix the plan and let the rest follow. Never smooth or lift a surface to hide a mismatch. Never drop a home to avoid a wall, a cut or a steep drive: a preference never caps homes.

A big constraint: another agent is building the one-mesh ground right now (steps 6 to 10 of `docs/handoff/2026-12-10/ground-mesh/build-plan.md`). It owns `terrain.ts`, `walkGrading.ts`, `streetDetails.ts`, `curbLines*`, `groundMesh*`, `groundRegions*`, `groundLayers*` and the ground parts of `siteScene.ts`. Several items below need those files. They are marked **Blocked** with the step they wait for. Do not start them until that step is on `main`. Four reviewed patches are also being ported now, and two of them touch files used here (`SiteWorkspace.tsx`, `ui/GradingPanel.tsx`, `api/parkingFacility.ts`, `api/generateMfPlan.ts`). Rebase on them before you edit those files.

**Order of work.**
1. Now, small and unblocked: GP-6, GRD-9/GP-1 (verify on live and close), GP-7/3D-7, 3D-9, GP-3, and the report half of GP-5.
2. After the `s1-screen-fixes` and `s2-one-checks-list` ports land: the app side of GP-2, then GP-4 (do it once with whoever owns NUM-6).
3. Townhome and entry walks that do not need the grading files: GRD-6/3D-4 (app part), 3D-5 (finish and width only), GRD-8 (the search fallback).
4. After the mesh steps land: GP-8 (after step 7), the GRD-5 re-measure (after step 7), GRD-12/3D-6 and 3D-1 (after step 8), then GRD-10, GRD-11 and GRD-13 (they need `terrain.ts`, and two need an owner decision).

### Notes for this group

**How every item here is measured.** Use the ground harness in `docs/audit/2026-12-10/grade-harness/`. `run_measure.sh <tag> [plans]` runs the app's own grading and 3D build in vitest on captured plans and writes tables T1 to T10. It needs no server and does not touch the live site. The plans are `sf682644` (4701 Bowfield Dr), `sf550510` (2400 W Heiman St), `sf680001` (0 Union Hill Rd), `th667574` (2622 W Heiman St, townhomes), `mf553602` (1023 21st Ave N), `p659461` (468 Ponder Pl), `p659512` (451 Ponder Pl) and `mf660125` (5525 Mt View Rd). A ninth capture, `sf672526.json`, is in `plans/` but not in the default list. Run it with tag `before` on `main` and tag `after` on your branch, and put both tables in the pull request. Also run `npx tsc --noEmit -p tsconfig.app.json` before and after, and add no errors in the files you touched (about 2,250 already exist on `main`). Update the item's row in `docs/SITE_AUDIT_LEDGER.md` in the same pull request. An item is Done only when it is on `main`, re-measured, and seen on optimizer-omega-three.vercel.app. Automated runs against the live site go one at a time, because the database is small and the owner uses it too.

### GRD-9 (same as GP-1): A garage inside a building is graded as a sloped surface lot
- Priority: P1. Scope 4.3, workstream rank 3. Ledger status: "In PR #503". **That is out of date: PR #503 is merged** (merge commit `2a6b8fb`, fix commit `7184df5`). What remains is to check it on live and close the row. Effort: S.
- What was wrong: at 1023 21st Ave N (fid 553602) the 68,846 sq ft garage polygon was fitted with a 4% plane while its building stood level at 445.2 ft. That put paving a median 48 in above the floor along 315 ft of wall and produced 20 wall pieces, 1,702 ft (`docs/audit/2026-12-10/grade.md`, P1-10, tables T4 and T8). Ledger check after the fix: "1,702 ft of wall to none; paving at the wall level with the floor."
- Where it lives (verified): `render3d/terrain.ts:599` `gradedPaving` now leaves out polygons with `building` or `structured`. `conceptCourt` (`:601`) and `gradingWorkPolygons` (`:604`) do the same. Test: `render3d/garagePad.test.ts:34` (`mfgen-garage` is `{ kind: 'parking', structured: true }`).
- The fix: nothing more to build. Do not edit `terrain.ts`, which is on the mesh session's list.
- Done means:
  1. Run the harness on `mf553602` and confirm T8 still shows 0 retaining wall pieces for that plan's garage.
  2. On live, open 1023 21st Ave N, Site Planner, Grading tab. The audit read "20 walls, tallest 6.3 ft" there (`live_3d.md`, "Grading tab against the 3D"). Note the new wall count, the cut and fill, and whether the earthwork cost changed. The audit read 24,863 CY cut and 24,132 CY export.
  3. Note that the parking switch (MAX-2) went on 12-10, so the live plan may now draw 349 homes, not 310. Say which plan you looked at.
  4. Move GRD-9 and GP-1 to Done in the ledger with what you saw.
- Depends on: nothing. Blocks: an honest earthwork number for GP-2.

### GP-2: A below-grade level adds no excavation
- Priority: P0 (as LIVE-4, scope 6.2). Ledger: "Investigating (LIVE-4)". The engine side is built and switched off (`docs/handoff/2026-12-10/engine/RELEASES.md`: release `proforma_garage_levels_off_2026-12-10`, switch `mf_garage_cost.enabled` false). The app side is not built. Effort: M (app). Overlaps LIVE-4's app side: do it once.
- What is wrong:
  - 2700 Charlotte Ave (fid 558613) has a 55,874 sq ft B1 parking level and only 2,828 CY of cut in total. A 10 ft level is about 20,700 CY (`docs/audit/2026-12-10/live_mf.md`, F8 and the "Earthwork, walls, utilities" table).
  - The engine proposal adds that 1023 21st Ave N (fid 553602) also has one level below grade. Its 24,863 CY of cut is surface grading only, and "the basement is in nobody's earthwork" (`docs/handoff/2026-12-10/engine/eng-garage-cost/proposal.md`, items 2 to 4).
  - The proposal priced the 553602 basement at 27,703 CY, $893,421 to dig plus 2,309 loads ($1,154,500) to haul. For Charlotte at the drawn area it gives 20,694 CY and $1,529,884 of hard cost, which it calls arithmetic, not a call.
  - `planUtilities` still drains and lights the garage plate like a parking lot: 9 inlets, 837 ft of storm pipe and 11 light poles, $229,095 on 553602 (proposal, item 4).
- Where it lives (verified):
  - `api/planFinancials.ts:84` `financialsPlan`: the apartment branch sends units, gsf, stories and stalls, and nothing about garage levels.
  - The garage element already carries `belowGradeLevels` and `belowGradeStallsPerLevel` (`api/generateMfPlan.ts:1515-1537`). `api/parkingFacility.ts:748` reads them into levels.
  - `render3d/siteTakeoff.ts:81` `planUtilities` passes `parking:` as every non-building `PARKING_KINDS` polygon (`siteTakeoff.ts:59`), structured plates included. `siteTakeoff` itself already leaves structure plates out of paving (`siteTakeoff.ts:100-104`).
  - The Grading tab tiles are in `ui/GradingPanel.tsx:259-266`. There is no basement row.
  - `finance/costLedger.ts` has no garage inputs (searched: no match).
- The fix (app side, as the proposal's "App" section lists it):
  1. In `financialsPlan`, for an apartment plan with a structured garage, send `garage_levels_above`, `garage_levels_below`, `garage_sf_above`, `garage_sf_below` (plate area times levels) and `garage_stalls_above`, `garage_stalls_below`. Send zero as zero. Also send `metrics.garage_levels`.
  2. In `planUtilities`, leave polygons that belong to a structure (`data.structures`) out of `parking`, the same way `siteTakeoff` does for paving.
  3. On the Grading tab, show the basement volume (plate area times levels times 10 ft, divided by 27) as its own row beside cut and export. **Do not also add it to `earthwork_cut_cy`**, or it is priced twice. The engine prices it from the garage quantities.
  4. In `finance/costLedger.ts`, file `garage_above_psf`, `garage_below_psf` and `garage_in_building_rate` under the building.
  - Do not invent a garage rate. The proposal leaves it empty on purpose.
- Engine: owner or engine session only. Turning on `mf_garage_cost.enabled` and loading a garage rate are engine changes. The proposal says to turn it on only after the app sends the quantities.
- Done means:
  - A vitest on `financialsPlan` with a podium plan fixture: the six `garage_*` metrics are present and equal the garage element's levels and area.
  - A `planUtilities` test: no inlets or poles inside a structure plate.
  - A `GradingPanel` test: the basement row shows the CY. For 553602 at the 74,798 sq ft plate, expect about 27,703 CY (proposal, B3).
  - On live, after the owner switches the engine on: the 553602 Financials show a basement excavation line near $893,421 and an export line near $1,154,500 (proposal, "What the 553602 budget becomes"). The Grading tab basement row shows the same CY. The Utilities view has no inlets or poles on the garage plate.
- Depends on: the `s1-screen-fixes` port (same files). Owner decision: turning on the engine switch, and a garage rate.

### GP-3: Disturbed area larger than the site
- Priority: P2 (as part of NUM-10, scope 4.2). Ledger: Not started. Effort: S.
- What is wrong: 1023 21st Ave N (fid 553602) shows "Disturbed 4.65 ac of 2.88 ac site". The Grading view also reports 1.73 ac graded off the property. The 202,554 sq ft drives the grading permit, sod and silt fence quantities (`tieout.md` finding 12; `live_fin.md` line 73, "202,554 disturbed_sf × 1.73% = $3,500"; `live_mf.md` F13, seen live). The parcel is 125,453 sq ft (`live_fin.md` line 238).
- Where it lives (verified):
  - `render3d/streetProfileReport.ts:205` `earthworkTakeoff` counts every changed cell over the plan's extent plus the tie-in reach, inside the property or not. That count becomes `disturbedAcres` (`:242`).
  - `SiteWorkspace.tsx:4670` turns it into `disturbed_sf` for pricing, and `plantingTakeoff` (`render3d/siteTakeoff.ts:62`) puts sod on disturbed area minus paving, walks and footprint.
  - `render3d/gradingReport.ts:253-267` already counts `site.offsiteAcres` (cells off the property and not near a street) for the "Grading stays on the property" check.
  - The tile is at `ui/GradingPanel.tsx:263`.
- The fix:
  1. Give `earthworkTakeoff` an optional property ring and return the disturbed area inside it separately from the area outside.
  2. Price sod on the planted part of the property only.
  3. Report the off-property area as its own figure. It is a grading defect under the owner's rule (grading stays on the property), not something to hide or average away. Most of it on 553602 is likely the frontage built twice (3D-1).
  4. Keep the grading permit on what is really disturbed, inside the property plus the street right-of-way the plan builds in, and label it in plain words, not `disturbed_sf`.
  5. Do not change cut and fill.
- Done means:
  - A unit test on `earthworkTakeoff` with a ring: on-site plus off-site equals the old total.
  - On 553602, the Disturbed tile reads 2.88 ac or less on the property, with the off-property acres shown beside it.
  - The pricing request's disturbed area is 125,453 sq ft or less plus the right-of-way.
  - Live: the Grading tab on 1023 21st Ave N and the permit line in Financials.
- Depends on: the `s2-one-checks-list` port (`SiteWorkspace.tsx`, `GradingPanel.tsx`). Related: 3D-1.

### GP-4 (same as NUM-6, TH-2; LIVE-5 is the screen side): Townhome site work is a per-lot allowance
- Priority: P1. Ledger: Not started. Effort: M.
- What is wrong:
  - 2622 W Heiman (fid 667574): "sitework is a $39,097-per-lot allowance; the alley, guest stalls, walks and utilities are not taken off ... the grading permit is priced on the whole site (141,134 SF) while the Grading view says 2.22 acres" (`tieout.md`, lines 124-125).
  - Live at 468 Ponder (fid 659461): "$40,978 a home ... Priced per lot, not from a takeoff" (`live_fin.md` line 133).
  - Utilities reads "0 homes, 0 LF water and sewer ... ALL PASS" (`live_th.md`, finding 2).
- Where it lives (verified):
  - `render3d/siteTakeoff.ts:96` `siteTakeoff` returns null unless `grade.profiles` has entries or there are sewer laterals.
  - `render3d/utilitiesPlan.ts:168` `utilitiesPlan` lays mains, inlets and lights only along `input.profiles` (designed street profiles, `:171`). A mews plan has only alleys and no profiles, so everything is zero.
  - `financialsPlan` already sends a `th` takeoff when one exists (`api/planFinancials.ts:129-131`).
- The fix:
  1. Give `utilitiesPlan` a service corridor for plans with no designed street: the alley centrelines (from the alley polygons, or `data.streetLines` if they carry them).
  2. Lay mains along them, a service to each townhome, and hydrants at the spacing rule.
  3. Let `siteTakeoff` return quantities when that corridor exists.
  4. A check with nothing to measure must say "not evaluated", never PASS.
  - Do not change `terrain.ts` to make alley profiles. That file is the mesh session's.
- Engine: confirm that `fn_plan_financials_app` itemizes `th` site work when `site_takeoff: 'plan'` is sent (it does for `sfd`). If it does not, that is an engine change: owner or engine session only.
- Done means:
  - A test on the `th667574` capture: `siteTakeoff` is not null, `water_main_lf` and `sewer_main_lf` are above 0, and the `water_service_lf` count matches 32 homes.
  - On live, 468 Ponder (open Site Planner, click "Inspector" on the drawing, choose Neighborhood for the townhome plan, as `live_th.md` section 1 describes): the Utilities view shows mains and services, not 0. The Financials site-work line no longer reads "Priced per lot".
- Depends on: whoever owns NUM-6. Do it once. Blocks: LIVE-5.

### GP-5 (same as 3D-8): Floors below existing ground, cuts to 6 ft, and no walls reported
- Priority: P1 (scope 6.3). Ledger: Not started. Effort: S for the report half, M to L for the plan half. The plan half is **Blocked** (needs `terrain.ts`).
- What is wrong: live, 451 Ponder Pl (fid 659512), 58-townhome plan. "14 floors are below the lowest existing ground under them (Townhomes 10 to 17, by 0.6 to 3.4 ft; 26 to 31, by 0.3 to 2.1 ft) ... deepest 6.0 ft (Townhome 50) ... RETAINING WALLS 0". The south row sits at the foot of a yard that rises a few yards from the doors (`live_th.md`, section 2 pad schedule, section 4, finding 10; pictures `live_p451_11_view_grading.png`, `sheet2_451_s_front.png`).
- Where it lives (verified):
  - Townhome and court plans are graded by `gradeSite` (`terrain.ts:1429`). Its only walls are on paved edges that face a pad (`terrain.ts:1619-1660`). The step-wall scan `stepWalls` (`terrain.ts:759`) is called only from the street-plan grader (`terrain.ts:1374`). So a pad cut into rising lawn gets no wall on a court plan.
  - The report side is `render3d/gradingReport.ts`: pads (`PadReading`, `:40`) and checks (`:268-289`).
- The fix:
  1. Report half (now, in `gradingReport.ts`): add a check that fails when a pad's floor is below the surrounding finished ground by more than the tie-in can take inside its yard and no wall is listed there. Name the homes and the depth. This makes the defect visible on the Grading tab today.
  2. Plan half (after the mesh steps land, with the mesh session's agreement): on court plans, put a wall where the cut exceeds the 3:1 tie-in reach. Report it in `grade.walls` so the takeoff and the pro forma price its face.
  - Do not raise or drop homes to avoid walls. Do not soften the ground in the 3D.
- Done means:
  - A test on a fixture with one pad cut 4 ft into a slope: the new check fails and names it.
  - After the plan half, the same fixture has a wall whose face equals cut times length.
  - Live on 451 Ponder (townhome layout): the Grading tab lists the cut homes. After the plan half it shows walls above 0, and the budget has a retaining-wall line.
- Depends on: the `s2-one-checks-list` port for how checks show. The plan half waits for the mesh session to release `terrain.ts`.

### GP-6: No earthwork cost on the Grading tab when a plan has no walls
- Priority: P2 (part of NUM-10). Ledger: Not started. Effort: S.
- What is wrong: 2622 W Heiman (fid 667574): the engine priced $36,959 + $4,000, while the Grading tab shows "— no quantity-based price applied" (`tieout.md` finding 14). Seen live too: at 468 Ponder the card shows "—" while the budget has $70,563 + $4,675, and at 451 Ponder "—" while the budget has $167,926 + $60,000 (`live_th.md`, section 2, "Earthwork cost" row).
- Where it lives (verified): `SiteWorkspace.tsx:4766-4775` `gradingRates` returns rates only when both an earthwork line and a retaining-wall line exist (`excavationCy != null && wallFaceSf != null`). The scope cited `:4813-4821`; it has moved. `render3d/gradingReport.ts:229` and `:241` use `rates.wallFaceSf`. The label is at `ui/GradingPanel.tsx:265`.
- The fix: make `wallFaceSf` optional in the rates type. Return rates when the earthwork line exists. Wall costs stay null when there is no wall rate.
- Done means:
  - A unit test: `gradingReport` with rates that have no `wallFaceSf` returns a number for `costs.earthwork`.
  - On live 468 Ponder (townhome layout): the Earthwork cost tile equals the budget's earthwork lines. The audit's figures add to $75,238. At 451 Ponder they add to $227,926.
- Depends on: the `s2-one-checks-list` port (`SiteWorkspace.tsx`).

### GP-7 (same as 3D-7): The Grading tab and the 3D evidence panel disagree on one plan
- Priority: P1 (scope 6.3). Ledger: Not started. Effort: S to M.
- What is wrong: on 1023 21st Ave N (fid 553602), plan revision fa40af98, live:
  - The Grading tab reports "Steps in walks and sidewalks: 198 found", cross-slope 61.3% steepest, running 17.8%.
  - The 3D's Grade evidence panel says the frontage sidewalks are "8.5% running, 0.0% cross, no modeled steps".
  - The street view matches the Grading tab (`live_3d.md`, "Grading tab against the 3D").
  - On 451 Ponder and 468 Ponder the tab says 0 steps while the 3D shows stacked slabs, and "Street grade: not evaluated" for every drive and alley (same table).
- Where it lives (verified):
  - `render3d/gradingReport.ts:174-198` measures steps on the plan's other walks (the building walk ribbon among them) and the frontage walks.
  - `gradingReport.ts:200` sets `steps: 0` for every exact graded walk without measuring.
  - The 3D panel `render3d/RenderView.tsx:1617` lists only `finishedWalks` and prints "no modeled steps" as fixed text.
  - The 198 likely come from the building walk ribbon at 553602 (harness T5: `walk-ribbon mfgen-bldg-1:0`, 1,950 ft, 120 grade reversals in the plan). That ribbon ran around the garage graded as a lot, which #503 fixed.
- The fix:
  1. Re-measure first: the #503 garage fix may have changed the 198.
  2. Make one function in `gradingReport.ts` that returns the walk readings (running, cross, steps, where). Measure exact walks with it too instead of writing 0.
  3. Call it from both the Grading tab and the 3D panel, so both list the same walks with the same numbers. Remove the fixed "no modeled steps" text.
  4. Add "not evaluated" rows for drives and alleys with no profile, as the tab does for streets.
  - Do not touch how walks are drawn (`walkGrading.ts`, `streetDetails.ts`).
- Done means:
  - A vitest on the `mf553602` capture: the panel's walk list and the tab's walk list are the same set with equal step counts.
  - On live 553602: the Grading tab's step count equals the count in the 3D Grade evidence panel.
- Depends on: the `s2-one-checks-list` port (GradingPanel). The same item as NUM-11's tie-out goal.

### GP-8 (same as NUM-11, SPD-5): Grading computed twice from two data objects
- Priority: P1. Ledger: Not started. Effort: S to M. **Blocked until build-plan step 7 is merged**, because step 7 changes how the 3D keeps its graded arrays (a `WeakMap<Grade, ...>` beside `gradedModels`, `terrain.ts:812`) and the model key in `RenderView.tsx`.
- What is wrong: the workspace grades the plan as soon as it exists: 9.9 s of main-thread time on the 147-lot plan, 6.3 to 6.8 s on 2400 W Heiman, 1.2 s on 1023 21st Ave N. The 3D then builds a second data object and grades again: 10.5 s on the large plan (`perf.md` finding 5, seen live as long tasks).
- Where it lives (verified):
  - `SiteWorkspace.tsx:4561` `sheetModelData` builds one `MassingData`. `RenderView.tsx:151` builds its own through `keptModelData('render-view', ...)` (`RenderView.tsx:1757`).
  - `gradeMassingSite` caches by object (`gradedModels`, `terrain.ts:812`; `gradeMassingSite` at 815 calls the private `gradeMassingSiteOnce` at 822 on a miss), so two objects mean two gradings.
  - The two input sets are close but not equal. RenderView also passes `suppressIllustrativeGarageRamps` and `referenceStudy.decorate(...)`.
- The fix: build `MassingData` once per plan revision in the workspace and pass that object to `Massing3D`/`RenderView`. Handle the two extra options so the shared object is the same one or a provable superset. Keep the `modelPark` key correct (build-plan rule: a parked model of one kind must never be handed to a view that wants the other).
- Done means:
  - A test that one plan revision grades once (one cache miss) across the Grading tab, the takeoff and the 3D. `gradeMassingSiteOnce` is not exported, so count misses through a spy on `gradeMassingSite` keyed by data object, or a test-only miss counter in `terrain.ts` agreed with the mesh session.
  - Harness T10 grading time unchanged per plan. The live page shows one grading long task per plan open, not two (browser profiler).
- Depends on: mesh step 7.

### GRD-5: Aprons and front walks climb from the door (partly done)
- Priority: P0. Ledger: "Merged, PR #501 (partly)". Remaining: aprons still climb at 11 of 35 at 4701 Bowfield and 3 of 32 townhomes (ledger; it was 32 of 35 and 32 of 32). Effort: S. **Blocked until mesh step 7.**
- Evidence: `grade.md` P0-5 and table T7 (Bowfield median 8.2 in, worst 19.7 in in a 3.4 ft apron; 30 of 35 steeper than 8.33%).
- Where it lives (verified): `render3d/streetDetails.ts:205` `approachGeometry`. The door end is `pad + approach.threshold` and the far end is `heightAt(end) + approach.pavement`. The pads come from `terrain.ts`. Both files are the mesh session's.
- The fix (scope): after the mesh is on, re-measure T7. Where an apron still climbs, set the garage slab 2% above the driveway end in the plan (the pad or the slab threshold), not in the drawing.
- Done means: T7 "climbs UP from the door" is 0 for garage aprons on `sf682644`, `sf550510` and `th667574`, and every apron end stays within 1 in of what it meets. Live: a street-view drop at a Bowfield driveway shows the apron falling to the drive.
- Depends on: mesh step 7.

### GRD-6 (same as 3D-4, TH-1): Townhome front walks end in the lawn
- Priority: P0. Ledger: Not started. Effort: M (app) + M (engine).
- What is wrong:
  - 2622 W Heiman (fid 667574): of 28 front walks, 4 reach the drive, 7 stop 3.1 ft short of the frontage sidewalk, and 17 have nothing hard within 39 ft. 4 walks pass through another home (homes 17, 18, 23, 24). 5 of 32 garage aprons face no drive (`grade.md` P0-6, T7).
  - Live, current build: 451 Ponder Pl (fid 659512) south row, Townhomes 50 to 58, 0 of 9 doors reach a walk. Each has a landing, and about 5 ft out in the lawn a detached block of two or three stepped slabs (`live_th.md` section 3; `live2_p451_3d_23_s_front_b.png`). Mews rows on 451 and 468 Ponder have "rungs" from each door to the building opposite and no walk along the mews.
- Where it lives (verified):
  - `ui/architecture/town.ts:37` `entry()`. A walk goes straight to pavement within `TOWN_WALK_MAX_M` (30 m, `:34`). Otherwise a 3.3 m stub plus a per-home path along the row (`:52-62`), which stops where `sideReach` is over 7 m. This code was live during the 451 Ponder run, so it does not fix the problem.
  - What the stoop can aim at: `ui/massingData.ts:422-424` builds `pavement` from `circulation` and `parking-aisle` elements only. Walks and the graded frontage sidewalk are not targets. `reachOf` is at `ui/architecture/house.ts:83`. `rowHome` is at `town.ts:253`, called from `ui/architecture/index.ts:62`.
- The fix:
  1. App: put a court walk in the plan's walks (`MassingData.walks`, built in `ui/massingData.ts`) along each row of doors that fronts a green or mews, tied at its ends to the frontage sidewalk or an alley.
  2. Add walks and the graded frontage sidewalk to what the stoop targets.
  3. Refuse a stoop path that crosses another building.
  4. Remove the per-home floating stub when the court walk exists.
  - The walk must be a plan element so the grading plan carries it. Do not draw it only in the architecture kit. Do not edit `walkGrading.ts` or `streetDetails.ts`.
- Engine: owner or engine session only (townhome engine). Emit the mews walk, and never face a garage where no drive runs. The app needs a `walk` element per mews in the plan answer.
- Done means:
  - Harness T7 on `th667574`: front walks "end on a hard surface" 28 of 28 (was 4), "crosses another building" 0 (was 4).
  - A unit test in `ui/architecture/townWalk.test.ts` for a row facing a green.
  - Live on 451 Ponder (townhome layout): from above, every south-row door has a walk joined to pavement.
- Depends on / owner decision: the scope (section 7, item 5) lists the townhome engine's mews walk as an owner decision on engine work in another session's area.

### GRD-8: Apartment entries have no walk
- Priority: P1. Ledger: Not started. Effort: M (app); the entrance move is engine.
- What is wrong: 7 of 7 building entries are blocked. 451 Ponder (3): "search ran out of time". 468 Ponder (2): "no protected corridor". 5525 Mt View Rd (2): needs 236 and 535 more ft of ramp. Then no walk is drawn, and lawn runs to the wall for 599 to 1,488 ft per plan (`grade.md` P1-9, T7). Live at 451 Ponder: landings that stop in the lawn; the app says "Protected modeled door-to-frontage walks: 0 of 3 connected" (`live_3d.md` finding 7).
- Where it lives (verified):
  - `render3d/entryWalk.ts:134` `ENTRY_WALK_BUDGET_MS = 2500`. On timeout it fails with "Not evaluated: the protected-walk search ran out of time on this site." (`:209`, `:268`) and returns nothing usable.
  - The perimeter walk is skipped when entries are managed: `render3d/siteScene.ts:908` `skippedWalk`. That is a ground part of `siteScene.ts`, owned by the mesh session.
- The fix:
  1. Now, in `entryWalk.ts`: return the best route found so far when time runs out (a fallback result), and tighten the search. This is the same work as SPD-9: the entry search is most of the 9,989 ms grading time at 451 Ponder, `grade.md` T10.
  2. After the mesh steps, with the mesh session: keep the perimeter walk at floor level whenever no graded entry walk is built.
- Engine: owner or engine session only. Move the entrance when the ramp cannot fit.
- Done means:
  - A unit test: a search with a 1 ms budget returns a route or a named partial result, not only "Not evaluated".
  - Harness T7 "building entries with a graded walk" above 0 on `p659461`, `p659512` and `mf660125` (all 0 today), and T10 grading at 451 Ponder below 9,989 ms.
  - Live 451 Ponder (apartment layout): the Grading tab's "connected" count is above 0.
- Depends on: the second half waits for the mesh steps.

### GRD-10: Driveways over 12% in the plan
- Priority: P1. Ledger: "Open; made visible by this PR". Effort: M. **Blocked** (`terrain.ts`), and needs an owner decision.
- What is wrong: 5 of 35 driveways at Bowfield and 7 of 43 at 2400 W Heiman are over 12% in the plan (worst 21.7% and 22.1%), and street-connection stubs reach 32% (`grade.md` P1-11, T6). The ledger adds: since the step 5 driveway-mouth fix, walks on steep streets at 4701 Bowfield sit about 31 in high, and the worst driveway went from 21.7% to 40.9%. Over 12%: 5 to 7.
- Where it lives (verified): driveway and street grading is in `terrain.ts` `gradeDesigned` (`:1123`). The check is in `gradingReport.ts:270` (`drive.grade`). The screen value `limitPct: 12` is at `SiteWorkspace.tsx:4659`, while `ui/GradingPanel.tsx:258` uses `driveLimit = 12.5`: two limits for one rule.
- The fix: a driveway grade limit in the plan, met with a longer run or a lower pad. Never by dropping the lot. Now (unblocked): make the screen and the panel use the one limit, `STREET_STANDARDS.driveMaxGrade` (0.12, `render3d/streetDesign.ts:50`).
- Done means: T6 "over 12% in the plan" for driveways 0 on `sf682644` and `sf550510`. The Grading tab's driveway check passes, or names each lot that fails. The lot count is unchanged. For the now part: a test that the screen and `GradingPanel` both read 12% from `STREET_STANDARDS.driveMaxGrade`. Live: on 4701 Bowfield Dr and 2400 W Heiman St the Grading tab and the panel show one limit (12%), and after the plan part, no driveway over it with 34 to 35 and 43 lots still drawn.
- Depends on / owner decision: the ledger says "Owner decision needed on walk level on steep streets". Waits for the mesh session to release `terrain.ts`.

### GRD-11: Sidewalks at ramp grade
- Priority: P1. Ledger: Owner decision. Effort: S to M.
- What is wrong: 13 of 16 public and frontage sidewalks report a running grade over 5%, most at 8.3 to 8.9% (`grade.md` P1-12, T6). The Grading tab passes them against "10% (the street's)" (`live_th.md`, "Walk grade test" row).
- Where it lives (verified): the check is `gradingReport.ts:282` (`walk.running`, limit `std.maxGrade`, the street's grade). Walk grading is in `terrain.ts` (`sidewalkRamps`, `SIDEWALK_RAMP_GRADE`, `:1018-1034`) and `walkGrading.ts`. Both are the mesh session's.
- The fix: after the owner picks the rule (5% walks, or 8.33% ramps with landings drawn; scope section 7, item 1), set the check's limit to it. Then, when the grading files are free, grade walks to it.
- Done means: T6 "over 5%" count drops to the rule. The check reads the owner's limit. Live: the Grading tab's walk check shows that limit.
- Depends on: owner decision 1 (section 4). Setting the check's limit (`gradingReport.ts`) can go after the decision; grading the walks waits for the mesh session to release `terrain.ts` and `walkGrading.ts` (build-plan steps 6 to 10).
- Owner decision needed first.

### GRD-12 (same as 3D-6): The site drive or new street does not meet the public street
- Priority: P1. Ledger: Not started ("Osage trench seen on live"). Effort: M. **Blocked until build-plan step 8** ("The surroundings and the public street tie").
- What is wrong:
  - At 2601 Osage St (fid 488157) the new street enters in a trench, and the public sidewalk is carried across its mouth at about eye level on a dark wall. Confirmed on live after #496 (`live_3d.md` finding 6; `crops/live_osage_entrance_north_after496.jpg`).
  - Harness: the drive stands 119 in above the street asphalt at 5525 Mt View Rd and 49.5 in at 468 Ponder (`grade.md` T4, P1-13). This part is unverified, because the capture has no mapped road lines there.
- Where it lives (verified): `render3d/frontageGrade.ts:46` `tiePublicFrontage`, `render3d/streetGrading.ts:112` `gradePublicStreets`, `render3d/conceptDriveTie.ts:5`, and the designed-street grading in `terrain.ts`.
- The fix: the street meets the public street at its gutter line, the sidewalk drops to the street on ramps at a crossing, and the two pavements match. Fix it in the plan. Now: capture 2601 Osage St into the harness (one live run) so step 8 has a measurement.
- Done means: T4 `drive / drive[streets]` equals the plan's own step on `mf660125` (build-plan step 8 gate). On live at 2601 Osage St, the entrance street view shows no trench.
- Depends on: step 8.

### GRD-13: Retaining wall pieces between houses
- Priority: P2. Ledger: Not started. Effort: M. **Blocked** (`terrain.ts`).
- What is wrong: 655 wall pieces (2,161 ft, up to 9.1 ft) at Bowfield and 168 (554 ft) at 2400 W Heiman. Neighbouring pads within 20 ft stand on different levels in 9 of 9 pairs (up to 2.8 ft) at 2400 W Heiman (`grade.md` P2-14, T8).
- Where it lives (verified): `terrain.ts:759` `stepWalls`, called at `:1374`.
- The fix: a shared side-yard swale between neighbours and stepped pads along the street, so a wall appears only when the step exceeds what the side yard takes. The pro forma reads these walls, so report the wall face before and after. Never drop a lot to remove a wall.
- Done means: T8 wall pieces and length go down on `sf682644` and `sf550510`, with T8 "drawn ground over 2 in above the pad" not worse and the lot count unchanged. On the live Grading tab, the Retaining walls tile at 2400 W Heiman is lower.
- Depends on: the mesh session releasing `terrain.ts`.

### GRD-14: Duplicate sheets
- Priority: P2. Ledger: Not started ("Wetland over greenspace still 28,102 sq ft at Union Hill"). Effort: S. **Blocked: it is inside build-plan step 9**, whose gate is `pavement / stormwater` (2,567 sq ft at 2622 W Heiman) and `pavement / wetland` (28,102 sq ft at 0 Union Hill Rd) both at 0 sq ft.
- Evidence: `grade.md` P2-15 and T9.
- Where it lives: the overlapping sheets are laid by the ground code in `render3d/siteScene.ts` (`buildSiteModel`) and the
  mesh regions (`groundRegions*`), both the mesh session's; the measurement is the harness table T9
  (`docs/audit/2026-12-10/grade-harness/`).
- The fix: none for Cursor. Build-plan step 9 lays each spot of ground once, so the overlaps go.
- Do not start it. Check it after step 9: T9 on `sf680001` and `th667574` reads 0 for those pairs, and the ledger row can close.
- Done means: harness T9 `pavement / stormwater` and `pavement / wetland` both 0 sq ft; on live, 0 Union Hill Rd (fid
  680001) shows no paving drawn over the wetland in 3D.
- Depends on: build-plan step 9 (mesh session).

### 3D-1: Frontage drawn twice
- Priority: P0 (scope 6.3). Ledger: Not started. Effort: M. **Blocked until build-plan step 8.**
- What is wrong: along both public streets at 1023 21st Ave N (fid 553602), a 6 ft ribbon of asphalt runs between the site walk and the public sidewalk, with three curb lines. At 468 Ponder there are two parallel curbs about 2 ft apart (`live_3d.md` finding 1; `crops/live_mf602_walk0_east_frontage.jpg`, `crops/live_468th_frontage_double_curb_blue_strip.jpg`). `perf.md` (line 143) measured the surroundings' streets and the plan's street both drawn: 1,558 sq m and 6,318 sq m within 0.5 to 2 cm.
- Where it lives (verified): the surroundings' road ribbons are drawn in `render3d/siteScene.ts:1572-1574` (verge, verge, asphalt). That is a ground part of `siteScene.ts`, rebuilt by step 8.
- The fix (scope): one frontage. Clip the surroundings' street, verge and sidewalk where the plan draws its own. If the mesh session hands it back after step 8, do it as a data clip (in `ui/massingData.ts`, on `contextRoads`), not by lifting one layer over the other.
- Done means: harness T9 `graded-walk / streets` 0 (step 8 gate). On live 1023 21st Ave N, walking out from the building you cross one walk, one curb and gutter, then the street.
- Depends on: build-plan step 8 (mesh session). Related: GP-3 (the off-property acres).

### 3D-5: Garage aprons read as a sidewalk in the alley
- Priority: P0 (scope 6.3). Ledger: Not started. Effort: S to M. Part can be done now, part is Blocked.
- What is wrong: on 451 and 468 Ponder (townhome layouts), aprons are drawn in sidewalk concrete, raised above the alley with a stepped lip and grass slivers between them, so they read as a sidewalk down the alley (owner's report; `live_th.md` section 4; `live_p451_3d_32_walk_w_a.png`, `live_p468_3d_17_walk_n_a.png`).
- Where it lives (verified):
  - `ui/architecture/town.ts:74` (in `rear()`): `k.approach(back, W / 2, 0, r.driveGap, gw + 0.4, 0.04, 'apron', WALK, 0.305)`. The material is `WALK` (sidewalk concrete, `house.ts:17`) and the width is the door plus 0.4 m.
  - The heights of both ends are set by the renderer in `streetDetails.ts` `approachGeometry` (mesh session's).
- The fix:
  1. Now, in `town.ts`: give aprons the alley or driveway finish, not the sidewalk one, and clip each apron to its door, so a row reads as separate aprons.
  2. After mesh step 7: confirm the aprons sit at alley grade with no lip (heights come from the mesh). Fix any remaining step in the plan, not by lifting.
- Done means: a unit test that a townhome apron uses the drive material. Live on 451 Ponder: the east-west alley street view shows no continuous light strip.
- Depends on: mesh step 7 for the height part.

### 3D-9: Street view inside a home; Front entry frames an empty lot; a parking pad across the pond
- Priority: P1 (scope 6.3). Ledger: Not started. Effort: S each.
- What is wrong:
  - 4 of 16 accepted street-view drops landed inside a townhome (`live_p451_3d_28_walk_n_a.png`, `live2_p451_3d_14_n_front_a.png`, `live_p468_3d_21_walk_w_a.png`; `live_th.md` finding 14).
  - "Front entry" at 2601 Osage reported "House 20: 99% visible" over an empty lot (`live_3d.md` finding 14).
  - A grey parking pad lies across the end of the pond at 451 Ponder (`live2_p451_3d_05_topz_west_pond.png`).
- Where it lives (verified):
  - The drop is in `render3d/RenderView.tsx:384-420` (`walkMoveRef.pointAt`). It only moves the person if the ray hits a pick mesh before the ground. The pick meshes are prisms built in `siteScene.ts:2596-2615`, so a ray can miss a home whose pick prism does not cover it.
  - The Front entry button is at `RenderView.tsx:1541-1543` (`frame('approach')`).
- The fix:
  1. Test the drop point against building footprints (`data.polygons` with `building`), with a margin, and move it to the nearest open ground.
  2. Make Front entry choose a lot that has a home.
  3. The pond pad is a townhome engine placement: Engine: owner or engine session only. The app needs a pond keep-out respected by guest parking pockets.
- Done means: a unit test that a drop inside a footprint is moved outside it. Live: 10 drops on 451 Ponder townhomes with none inside a home, and Front entry on 2601 Osage shows a house.
- Depends on: nothing for parts 1 and 2 (`RenderView.tsx` only; stay clear of the model key at line 835, which mesh step 7 changes). Part 3 is engine work (owner or engine session only).

### 3D-10 (same as UI-1): The 3D view gets 386 to 460 px of a 950 px window
- Priority: P1. Ledger: Not started. Effort: M.
- Evidence: `live_3d.md` and scope 6.3. It is the planner-screen layout, not grading. Leave it to whoever owns UI-1, and do it once there. Done means the 3D canvas height at 1500 by 950 is above 460 px with no banner over it, seen on live.
- Depends on: UI-1 (batch 28, after `s2-homes-panel`). Close 3D-10 in the ledger when UI-1 closes.

---

## SF (single-family), TH (townhome) and UI (the planner screen), plus any Look items

This group is about what the owner sees and touches while planning homes. SF covers picking houses for single-family lots and pricing them. TH covers townhome plans: walks that go nowhere and a pro forma that ignores the drawn site. UI covers the planner screen, where the drawing gets a small share of the window. Look covers the materials of the rendered 3D. Most of the single-family panel work (SF-6, 7, 9, 10 and part of 11) and one UI item (UI-3) are already built as patches that another agent is porting right now. So the order is: first do the items that touch none of those files (TH-2, UI-2, Look, UI-4, the TH-1 module). Then, once the homes-panel port is on `main`, do the items that build on it (TH-4, the rest of SF-11, SF-8, UI-1). Last come the items that wait on an engine switch or an owner decision (SF-5, SF-4). `src/features/site-plan/SiteWorkspace.tsx` (7,597 lines) is changed by all four patches being ported. Until they merge, keep your edits to it small and rebase often.

Line numbers below were read on `main` at `8d4fcc1` (2026-12-10).

### Test parcels for this group

Test parcels used by the audit (fid is the parcel id; open by address or by id):

| Parcel | fid | What it is |
|---|---|---|
| 2400 W Heiman St | 550510 | R6, 43 single-family lots on one new street (55 x 110 ft lots) |
| 4701 Bowfield Dr | 682644 | R8, 34 lots live (35 in the local capture), 65 x 125 ft, loop street |
| 451 Ponder Pl | 659512 | RM, opens on 156 apartments; Neighborhood gives 58 townhomes |
| 468 Ponder Pl | 659461 | RM, opens on 117 apartments; Neighborhood gives 40 townhomes (mews) |
| 2622 W Heiman St | 667574 | RM40, 32 townhomes (audit seen on a local replica only) |

### Merged, waiting only for a look on live (no code work; do the look when you next run live)

| ID | What merged | What to look at on live |
|---|---|---|
| SF-1 | PR #498: one name, floor plan, facts and price per home on every tab | 2400 W Heiman: the 16 homes the audit saw as "Belmont Terrace" in the planner and "Compact Terrace (two-story)" in Financials > Home Mix must read the same name, beds and sq ft in the left rail, the home panel, the floor plan, 3D and Home Mix. |
| SF-2 | PR #498: a lot's list always offers its own home | 2400 W Heiman: step through all 43 lots in the home panel. Ledger figure: 38 of 38 placed homes offered locally (was 18). |
| SF-3 | PR #498: the panel opens on homes that fit | It must not open on an empty "Plans that fit" / "0 verified placements" tab. |

When seen, change these ledger rows to Done.

---

### TH-2: The townhome pro forma ignores the drawn site (same as NUM-6 and GP-4; carries LIVE-5)

- **Priority and rank:** P1. TH ranks 7th of 8 workstreams. NUM-6 is in NUM, rank 2. LIVE-5 (P0) names this as its fix. **Status:** Not started (ledger NUM-6, GP-4, LIVE-5). **Effort:** M.
- **What is wrong:**
  - `docs/audit/2026-12-10/tieout.md` finding 6 and its 2622 W Heiman table (fid 667574, 32 townhomes, local app with live engine answers). Site work is "$39,097 per lot allowance ("priced per lot, not from takeoff")". The alley, guest stalls, walks and utilities are not taken off. The water and sewer line fees are skipped for lack of a quantity. The grading permit is priced on 141,134 sq ft (the whole site) while the Grading view says 2.22 acres.
  - `docs/audit/2026-12-10/live_th.md` section 2 and P0 findings 2 to 4, seen live on 468 Ponder (fid 659461, plan 69c7b000) and 451 Ponder (fid 659512, plan c1b9152c). Utilities shows sewer 0 LF, water 0 LF, "0 homes" and "CHECKS · ALL PASS". Results shows "Parking Ratio 0.00" and "Built SF 0" although every home has a two-car garage. Built area is 0 on Results, 82,560 / 119,828 sq ft in the budget, and an "upper bound" of 164,300 / 190,650 GSF. Home size is "20 x 40 ft, three stories" (2,400 sq ft) on the plan basis and 2,064 / 2,066 heated sq ft in Financials. Screenshots `live_p468_12_view_utilities.png`, `live_p451_12_view_utilities.png`, `live_p468_17_dock_results.png` (kept in the audit's scratch folder, not in the repo).
- **Where it lives (checked):**
  - `src/features/site-plan/render3d/siteTakeoff.ts:98` `siteTakeoff()`. Line 99 returns `null` unless the plan has designed street profiles (`grade.profiles`) or sewer laterals. A mews plan has neither, so nothing is sent and the engine falls back to its per-lot allowance.
  - `src/features/site-plan/render3d/utilitiesPlan.ts:168` `utilitiesPlan()`. Mains are laid only along `input.profiles` (lines 171 to 182: `sewerMains = centre`, water and conduit offset from it). Alleys are passed in as `streets` but are only used to read a half width. No profile means 0 LF of mains.
  - `src/features/site-plan/render3d/siteTakeoff.ts:73` `utilityHomes()`. It keeps buildings that are not a `siteSurface`, or are `detached`, or have an id ending `-pad-N`. Townhome rows may fall through this filter, which would explain "0 homes". This is not verified: check it with a 451 Ponder fixture before you rely on it.
  - `src/features/site-plan/render3d/siteTakeoff.ts:59` `PARKING_KINDS` and `:62` `plantingTakeoff()`, used for the paving and sod lines.
- **The fix:**
  1. Write a fixture test first. Use a captured townhome plan (look in `src/features/site-plan/render3d/__fixtures__/` for 2622 W Heiman / 667574 or 451 Ponder / 659512). It should assert that the takeoff is not null, that `curb_lf` and `pave_sf` cover the alleys and guest pockets, and that there is one service per home.
  2. In `utilitiesPlan()`, when there are no profiles, use the alley centrelines as the service corridor: sewer and water mains along each alley, tied to the public main at the frontage (`existingStreets`). Read alley heights from the grading plan (`grade.terrain.heightAt`). Do not invent a profile.
  3. Make `utilityHomes()` return one home per townhome unit (one service each), so "0 homes" becomes the drawn count.
  4. Let `siteTakeoff()` return quantities when either profiles or alley mains exist.
  5. Results and Compliance: count garage stalls (2 per home where the 3D draws a two-car door) plus guest stalls as provided parking. Built area = homes x one home size. Use one home size everywhere: the size the pro forma prices. Label the 164,300 / 190,650 GSF figure as the zoning envelope, not built area.
  6. Never show PASS when nothing was measured. Show "not evaluated". (Coordinate with the checks-list port: `s2-one-checks-list.patch` touches `UtilitiesPanel.tsx`.)
  - Do not: keep the $39,097-per-lot allowance where a quantity is drawn. Do not price the grading permit on the whole site when the grading plan says 2.22 acres. Do not change the townhome count.
- **Done means:**
  - The new fixture test passes. Existing `siteTakeoffPaving.test.ts`, `siteTakeoffAllowances.test.ts` and `utilitiesPlan.test.ts` still pass.
  - On live, 451 Ponder > Neighborhood (58 townhomes): Utilities shows 58 homes and non-zero water and sewer LF, and no "ALL PASS" on zero. Results shows a parking ratio above 0 and built area equal to 58 x the priced home size. The Financials budget shows site-work lines taken from the plan, not "priced per lot". Read the same on 468 Ponder (40 townhomes).
  - Ledger: NUM-6, GP-4, LIVE-5 updated, with the before and after figures.
- **Depends on / blocks / owner:** None to start. The engine must accept the quantities. It already prices `curb_lf`, paving and utilities for subdivisions, so no engine change is expected. If the engine still applies the allowance when quantities arrive: Engine, owner or engine session only. The app side then needs the engine to prefer sent quantities over the per-lot allowance for product `th`. This unblocks NUM-12 (tie-out tests) for townhomes.

### TH-1: Townhome front walks end in the lawn (same as GRD-6 and 3D-4)

- **Priority and rank:** P0. TH rank 7. The scope's order of work puts GRD-6 / TH-1 in Stage 2, step 2. **Status:** Not started (ledger GRD-6: "0 of 9 doors on the 451 Ponder south row reach a walk (live, 12-10)"). **Effort:** M app + M engine.
- **What is wrong:**
  - `docs/audit/2026-12-10/grade.md` P0-6 (harness table T7, 2622 W Heiman, fid 667574). Of 28 front walks, 4 reach the drive, 7 stop 3.1 ft short of the frontage sidewalk, and 17 have nothing hard within 39 ft. 4 walks pass through another home (homes 17, 18, 23, 24). 5 of 32 garage aprons face no drive.
  - `docs/audit/2026-12-10/live_th.md` section 3, seen live on 451 Ponder (fid 659512). South row, Townhomes 50 to 58: 0 of 9 doors reach a walk. Each has a landing and a detached block of steps about 5 ft out in the lawn (`live2_p451_3d_23_s_front_b.png`). On the mews (451 and 468 Ponder) walks run straight across from each door to the building opposite "like rungs", and no walk runs along the mews (`live_p468_3d_05_illus_top_zoom_se.png`). The 2D plan does not draw walks at all.
- **Where it lives (checked):**
  - `src/features/site-plan/render3d/entryWalk.ts:171` `designEntryWalking()`. The only receiving walks for a door are the frontage walks: `terminal` (about line 199) is built from `front`, the output of `frontageWalks()`. A mews door has nothing to reach unless a path to the street frontage is clear. That is why walks end in the lawn or run across the mews. The budget is `ENTRY_WALK_BUDGET_MS = 2500` (line 134).
  - It is called from `src/features/site-plan/render3d/terrain.ts:1548`. **`terrain.ts` is on the do-not-touch list.** The walks are drawn into the ground by the mesh code, which is also do-not-touch.
  - `src/features/site-plan/render3d/entrySteps.ts:16` `entryStepSlabs()` builds stairs and ramps for the engine's entry route. The detached step blocks in the lawn may come from here or from the stoop parts in `siteScene.ts` (not traced).
- **The fix:**
  1. In `entryWalk.ts` only, add a court walk builder. For each row of townhome doors, lay one walk along the row fronts (or down the mews centre where two rows face each other). Tie it at its ends to the nearest frontage walk, alley or drive.
  2. Add these court walks to the receiving set beside `front`, so each door targets the nearest walk of any kind.
  3. Refuse any door path that crosses a building. The `barriers` set already exists; make sure the receiving walk itself is clear of other buildings.
  4. Unit-test the module on the 2622 W Heiman and 451 Ponder fixtures, with no change to `terrain.ts`.
  5. Wiring into `terrain.ts` and the ground waits until the ground-mesh owner reaches build-plan step 7 or later. Hand them the function and its test, or do it yourself once that work has merged.
  6. Draw the same walks on the 2D sheet (`src/features/site-plan/scene/sheetSvg.ts`) so plan and 3D agree.
  - Do not: lift walks to hide the lawn (the grading plan is the basis; heights come from the plan). Do not drop or move a home to make room for a walk: that would cut homes on a preference.
  - **Engine part: owner or engine session only.** The townhome engine should emit the mews walk and never face a garage where no drive runs (scope 4.3 GRD-6; owner decision 5 in scope section 7). The app needs a walk line per mews in the plan answer. Until then the app builds it as above.
- **Done means:**
  - The grade harness (`docs/audit/2026-12-10/grade-harness/run_measure.sh <tag> th667574`), table T7: front walks that reach pavement go from 4 of 28 to 28 of 28, and walks through another home from 4 to 0.
  - On live, 451 Ponder > Neighborhood > 3D: the south row, Townhomes 50 to 58, 9 of 9 doors reach a walk that reaches pavement. Mews rows have one walk along the mews. Check with street view at those doors. Read the same on 468 Ponder.
  - Ledger GRD-6 updated.
- **Depends on / blocks / owner:** The wiring depends on the ground mesh (do not touch). The engine mews walk depends on the owner. Blocks 3D-4.

### TH-4: Home buttons show on townhome plans where no design can be chosen

- **Priority and rank:** P2. TH rank 7. **Status:** No ledger row (not started). **Effort:** S.
- **What is wrong:** `docs/audit/2026-12-10/sf.md` finding 14 (code only, unverified on screen). None of the offered designs is attached, yet the gate still shows the home buttons for townhome plans. `live_th.md` section 5 confirms the live effect on 468 Ponder: "Building & unit plans" lists Townhome 1 to 40 with "0 verified placements · Provisional pad · no home plan selected" for each (`live_p468_20_building_unit_plans.png`).
- **Where it lives (checked):**
  - `src/features/site-plan/housing/homeDesignsGate.ts:22` `schemeAllowsHomeDesigns()`. Line 30: `if (opts.product === 'townhomes') return true;`.
  - `src/features/site-plan/SiteWorkspace.tsx:4319` `homesAvailable = schemeAllowsHomeDesigns(...)` drives the toolbar buttons (line 6455 onward: "Buildable plans" and "Plans workspace"), the left rail (6850) and the inspector link (7224).
  - Offered designs: `src/features/site-plan/housing/originalDesigns.ts:681` `OFFERED_HOME_IDS` (the portfolio and West Heiman designs) and `:685` `SELECTABLE_HOME_DESIGNS`. The only attached design, `tn-alley-row-v1` (line 419, `attached: true`), is a pilot design and is not offered.
  - `src/features/site-plan/housing/starterHomes.ts:94` skips every townhome pad ("an attached townhome pad: the suggested homes are detached").
- **The fix:** Hide the Homes control on a townhome plan when no offered design is attached (`typologyEligibleHomeDesigns`, `homeDesignsGate.ts:40`, already filters by `attached`). Show it again automatically once an attached design is offered. Add a unit test in `homeDesignsGate.test.ts`.
  - Do not: offer the unoffered pilot `tn-alley-row-v1` without the owner (owner 12-07: "Get rid of the houses that aren't in our middle TN pack or Heiman", quoted at `originalDesigns.ts:678-679`).
- **Done means:** The test passes. On live, 468 Ponder > Neighborhood: no Homes button and no "Building & unit plans" list of 40 provisional pads. 2400 W Heiman still shows the Homes control.
- **Depends on / blocks / owner:** **Wait for the homes-panel port.** That patch replaces the two toolbar buttons with one Homes button, so do this on top of it. Owner decision: whether to commission an attached townhome library (`live_th.md` #23: "A townhome plan library by width, applied to a row", effort L). If yes, offer the designs instead of hiding the button.

### SF-11 (the rest): No homes without a height limit; the panel forgets its tab; stock plans cannot be applied

- **Priority and rank:** P2. SF ranks 4th. **Status:** Ledger row "SF-6, 7, 9, 10, 11 Built (in progress)". The patch covers only SF-11's "six words for one state" (patch commit 5/9: four states). The other three parts are not in the patch. **Effort:** S to M each.
- **What is wrong** (`docs/audit/2026-12-10/sf.md` findings 10, 11, 12):
  - Height limit missing: local Bowfield (fid 682644, mock store) got 0 of 35 homes. The reason sits only inside the collapsed left rail. Not reproduced live: live Bowfield placed homes on 33 of 34 lots.
  - The panel returns on its default tab after Financials and back. The chosen design and the view are reset (local, `s6.cjs`).
  - Stock plans: `HomeStudio` declares `onApplyStock` / `onApplyStockMany` and never calls them. The tab says "Apply and neighborhood assignment are unavailable".
- **Where it lives (checked):**
  - `src/features/site-plan/housing/starterHomes.ts:69`: with neither a height in feet nor in stories, mode `starter` returns `skipped`. The stories limit is already fetched (`SiteWorkspace.tsx:4239` to `4248`, `fetchHeightLimitStories`). So the gap is only when both are missing.
  - `src/features/site-plan/housing/HomeStudio.tsx:54` and `:56` declare `onApplyStock` and `onApplyStockMany`. No other line in the file uses them. `SiteWorkspace.tsx:6530` and `:6531` do pass them now, to `handleHousingDesignMany` (`:2819`), which calls `applyStockDesignToHouses` (`housing/apply.ts:259`). The report's "unreachable from the screen" still holds, because `HomeStudio` never calls the props.
  - Panel mode: `HomeStudio.tsx:162` `useState<StudioMode>(...)` is local, so it resets on every mount.
- **The fix:**
  1. Height: when no limit is recorded, fall back to the district's story limit from the zoning context. If none exists either, place homes and mark the lot "height not verified" in the Suggested state. Show the reason and a "Place homes" action on the headline, not only in the left rail. Print a dash for an unknown footprint, not "0 sf".
  2. Keep the panel's mode, chosen design and target lot in `SiteWorkspace` state keyed by parcel and plan revision. Pass them in as props.
  3. Stock plans: wire Apply as an outline study through the existing props, or delete the dead props and path. Ask the owner which; deleting is the S option.
  - Do not: leave lots empty because a preference or missing datum blocks them. Empty lots are priced as allowances and hide homes (owner rule: only the code or the site may limit the count).
- **Done means:** Unit tests: `starterHomes.test.ts` gets a case with no height limit that places homes. A `HomesPanel` test shows that the mode survives an unmount. On live, 2400 W Heiman: open Homes, go to Financials and back, and the panel is where it was left.
- **Depends on / blocks / owner:** **Wait for the homes-panel port** (it rewrites `HomeStudio.tsx`). Owner: wire or delete stock Apply.

### SF-8: Fill all lots with a mix

- **Priority and rank:** P1. SF rank 4; Stage 3, step 1 of the scope's order of work. **Status:** Not started. **Effort:** M to L.
- **What is wrong:** `docs/audit/2026-12-10/sf.md` finding 7 (seen live, 2400 W Heiman, fid 550510). The only bulk route is "Check compatibility on other lots" and then tick boxes; on Heiman it found nothing for Gladeview. The mixed batch editor needs about 130 selections for 43 lots. There is no target mix, no "apply to this street", and no rule against the same home side by side. The quickest fill, 3D "Preview compatible homes" then "Apply these N homes", placed 29 of 35 on Bowfield in 29 s (local only) but cannot be reached from the home panel.
- **Where it lives (checked):**
  - `src/features/site-plan/housing/NeighborhoodMixEditor.tsx` (96 lines): one lot, one design, "Queue design", one commit.
  - `src/features/site-plan/housing/starterHomes.ts:146` `placeStarterHomesWithReport()` and `:175` `previewStarterHomesInBackground()`. Order of choice is at lines 99 to 104: engine pick, then tier, then least used. Up to 24 lots run at solve time (`MAX_PILOT_LOTS`, line 28).
  - `src/features/site-plan/housing/carry.ts:55` `commitConceptBatch()` and `:81` `commitConceptsWhereTheyFit()`: the batch commit, one undo step.
  - Patch commit 6/9 in `s2-homes-panel.patch` makes the empty-lot preview reachable from the Homes panel ("5 empty lots: preview a home on each in 3D").
- **The fix:**
  1. Add "Fill all lots" to the Homes panel. Inputs: a target mix as percentages by design, a "no repeats side by side" rule, and a scope (all lots, a street, or the current selection).
  2. Reuse the starter's screening (`placeHome`), but drive the order from the targets instead of tier-then-least-used. Adjacent lots are read from the plan's lot order along the street.
  3. Commit with `commitConceptsWhereTheyFit` as one undo step. Report "placed N of M; K lots: nothing in the mix fits" with the reason per lot (the patch's numeric refusal).
  4. Show a live count by design next to the targets.
  - Do not: leave a lot empty when a home outside the mix fits. Fill it with the nearest fitting home and say so. Never reduce the lot count to hit a mix.
- **Done means:** Unit test on the 2400 W Heiman fixture: 40/40/20 targets give counts within one home of target on the lots where those designs fit, no two neighbours alike, and every lot that had a home still has one. On live, 2400 W Heiman: Fill all lots with a three-design mix in one action. Home Mix in Financials shows the same counts, and the pro forma changes once (one pricing call; check the Network tab).
- **Depends on / blocks / owner:** **Wait for the homes-panel port.** Works better after SF-5 (price per plan) and SF-4 (products that fit the lots).

### SF-5: The automatic mix ignores price

- **Priority and rank:** P1. SF rank 4; Stage 3, step 3. **Status:** Partial (2026-12-11). Engine switch **on**; Homes
  panel prefers `price_by_plan`; starter accepts optional margins (tests); auto-mix not yet passing margins at solve.
  **Effort:** M.
- **What is wrong:**
  - `docs/audit/2026-12-10/sf.md`, Bowfield live run (4701 Bowfield Dr, fid 682644). With the homes the app suggested, Financial impact reads cost $26.26M, net sales $20.86M, profit ($5.41M), (20.6%) on cost. The starter took the widest home that fits (9 Gladeview at 3,309 sq ft, 8 Belmont, 8 Dogwood) and never looked at price.
  - `docs/audit/2026-12-10/live_sf.md` #23: one sale price for every home ($680,243 at 2400 W Heiman, for a 1,364 sq ft two-bedroom and a 2,884 sq ft four-bedroom).
  - `docs/handoff/2026-12-10/engine/eng-sale-comps/proposal.md` section 5: priced from detached sales by plan, Bowfield's homes run $340,452 (Compact Terrace, 1,364 sq ft) to $549,758 (Gladeview, 3,309 sq ft); total by plan $18,342,243. Section 5a says this figure depends on which sales are used. The loss comes from cost and home size, not the comps.
- **Where it lives (checked):**
  - `src/features/site-plan/api/planFinancials.ts`, inside `priceInventory()`: lines 194 to 198 send one blended `home_sf` to the engine.
  - `src/features/site-plan/housing/pricingTakeoff.ts` already groups homes by design (`byDesign`: design id, version, name, beds, heated sq ft, homes), about lines 40 to 70.
  - `src/features/site-plan/housing/starterHomes.ts:99-104`: the order of choice, with no price term.
  - Engine release `sale_price_by_product_on_2026-12-11`; switch `sale_price_by_product.on` **true**; `dense_then_widen`
    still **false** (`docs/handoff/2026-12-10/engine/RELEASES.md`).
- **The fix (app):**
  1. Send `home_mix` from `byDesign`, plus one row for homes on the allowance, so homes add up to the plan (proposal.md "App work this needs", item 1). Values must be JSON numbers; text falls back with `home_mix_not_used`. **Done (#519).**
  2. Home Mix & Sales: one row per plan from `revenue.price_by_plan` (design, homes, heated sq ft, price, price per sq ft, sales used, basis). Show the `too_few_new_home_sales_of_this_product` warning (items 3 and 4). **Homes panel prefers `price_by_plan` in this PR.**
  3. Starter: among the homes that fit a lot, rank by margin per home (price by plan minus cost by sq ft) instead of widest first. Show revenue, cost and margin by plan in the Homes panel. **Optional margins API + tests in this PR; not wired at auto-solve yet.**
  4. Guard the new code behind the engine's answer. If `revenue.price_by_plan` is absent (switch off), keep today's behaviour.
  - Do not: let margin ranking leave a lot empty or swap to fewer homes. Margin only chooses among homes that fit. Do not send `home_mix` for apartments (MAX rule: the pro forma must not price fewer homes than drawn).
  - **Engine:** switch is on; `dense_then_widen` remains the owner's call (`RELEASES.md`).
- **Done means:** Unit tests: `planFinancials` sends `home_mix` whose homes sum to the plan's homes, and `starterHomes` picks the higher-margin fitting home when two fit. On live after the owner turns the switch on, 4701 Bowfield: Home Mix shows a different price per plan (not one price for every home), and the suggested mix's profit is no worse than the widest-first mix. Quote both figures in the ledger. **Remaining:** wire margins into the auto-mix solve path; live UI confirm after deploy.
- **Depends on / blocks / owner:** LIVE-3 on. Blocks the margin strip in SF-8 until margins reach the solve path.

### SF-4: The lots and the catalogue are not designed for each other

- **Priority and rank:** P1. SF rank 4; Stage 3, step 3. **Status:** Not started. "Owner decision on products" (ledger). **Effort:** M code, L designs.
- **What is wrong:** `docs/audit/2026-12-10/sf.md` finding 4 and "The catalogue against the lots" table, seen live. Of 18 offered designs, 10 need an alley, 4 are 80 to 141 ft wide (estate side-load), and only 4 are front-load (35.1 to 50.9 ft wide). A 55 ft lot with 5 ft side setbacks has 45 ft buildable. On 2400 W Heiman (43 lots) no design fits on 21 lots and 5 lots are left as a bare pad.
- **Where it lives (checked):**
  - `src/features/site-plan/housing/originalDesigns.ts:681-685` (`OFFERED_HOME_IDS`, `SELECTABLE_HOME_DESIGNS`).
  - `src/features/site-plan/housing/starterHomes.ts:16-24` (`STARTER_TIERS`).
  - `src/features/site-plan/housing/placement.ts:217` `placeHome()`: the only width test is placing the whole footprint.
  - `src/features/site-plan/api/sfV1Plan.ts:244` `SfV1Options.lot_w_ft` / `lot_d_ft`. Setting a lot module makes the answer an **override**; only `pattern`, `module_by_right` and `th_budget_ms` are by-right (lines 240 to 265).
- **The fix (app, after the owner chooses products):**
  1. Add a product table keyed by buildable lot width: front-load for 40, 50 and 60 ft lots; alley product for 20 to 26 ft. Each lot gets the product whose house width is at most the lot width less both side setbacks.
  2. Show "fits N of M lots" per product. Name what fails on each lot (from the patch's numeric refusal).
  3. Add new front-load designs for 40 and 50 ft lots (30 and 40 ft wide, 1,600 to 2,600 sq ft per the report) only with the owner's go-ahead.
  - Do not: make the lot module follow the chosen product if that widens lots and cuts the lot count. That caps homes on a preference, which the owner forbids. Fit products to the by-right lots, not lots to products. If a product needs a wider module, show how many homes it costs and leave it as an explicit, labelled override.
  - **Engine: owner or engine session only** for any change to how `fn_sf_v1_plan_app` chooses the lot module.
- **Done means:** A unit test: on the 2400 W Heiman fixture, every lot with buildable width of at least 30 ft is offered at least one product. On live, 2400 W Heiman: lots with no fitting design go from 21 toward 0, and bare pads from 5 toward 0, with the lot count still 43.
- **Depends on / blocks / owner:** **Owner decision 4 in scope section 7:** which lot widths, and whether to commission new front-load designs. Better after the homes-panel port.

### UI-1: The plan gets under a quarter of the screen (also 3D-10)

- **Priority and rank:** P1. UI ranks 8th of 8; Stage 4. **Status:** No ledger row for UI-1 (not started). Ledger 3D-10 ("view size") is Not started. **Effort:** M.
- **What is wrong:**
  - The scope says nine stacked rows sit above the drawing, and at 1280 x 800 the plan gets about 23% of the screen. The "nine rows" and "23%" figures are in the scope only; I did not find them in a report.
  - Report figures: `live_sf.md` #7 (2400 W Heiman, live): at 1280 x 800, six rows of headers take 340 px, the plan area is about 400 px tall, and the plan itself is a 200 x 330 px strip, with the title block, legend and a notice over it (`live_heiman_60_w1280_plan.png`).
  - `sf.md` #9: while choosing homes at 1280 x 800, the plan gets 694 x 319 px starting 529 px down.
  - `live_th.md` section 5: at 1500 x 950 the 2D sheet is about 860 x 490 px under five strips, and the title block covers the north-east rows of 451 Ponder (`live_p451_03_th_plan.png`).
  - `live_mf.md` F11 (= 3D-10): the 3D gets 386 to 460 px of a 950 px window, and 111 px with "Plan basis details" open.
  - `live_sf.md` #6: notices ("No street access on record", "Front entry view requested, showing the aerial instead") sit over the plan, the 3D buttons and the Grading table.
- **Where it lives (checked):** the stack in `src/features/site-plan/SiteWorkspace.tsx`:
  - `ProjectHeader` (6081), `ProjectTabsBar` (6083), `option-replay-status` (6098), `plan-feasibility` details (6109), `EngineWorkingBar` (6125), `first-layout-notice` (6128) and `first-layout-outcome` (6140).
  - `CensusBanner` (6149; development builds only, see `ui/CensusBanner.tsx:36`), `sp-ordinance` (6175), `lanes-reference` (6185), `unsupported-use` (6215), `server-plan-error` (6257).
  - `planner-toolbar` (6286), `planner-edit-bar` (6433), `home-change-status` (6585), `KpiStrip` (7156).
  - The title block is drawn on every frame: `src/components/site-planner/SitePlanCanvas.tsx:2280` calls `renderTitleBlock` (defined at 1937) unconditionally. The legend is drawn at line 2278 whenever `analysis` is set.
- **The fix:**
  1. One header row: address, key facts, option and saved state.
  2. One toolbar row: views, actions, Homes.
  3. One status line that expands into a list. Fold the amber notices (6098, 6109, 6128, 6175, 6185, 6215) and the home-change bar into it. Notices never overlay the plan or the 3D.
  4. Title block and legend off the drawing by default, with a toggle. They stay on in exports and the document package.
  5. The 3D fills the area below the toolbar. The Grade evidence panel docks at the side and closes on camera change (`live_mf.md` F11).
  - Do not: remove a notice's content. Every notice moves into the status list, so nothing the owner relies on disappears.
- **Done means:** A layout test (React Testing Library or the visual battery in `scripts/visual-battery/`) shows at most two rows plus one status line above the canvas. On live at 1280 x 800, 2400 W Heiman: measure the plan canvas height in DevTools. It should be at least about 2 x the audit's 400 px, and no title block over the lots. 3D at 1500 x 950 on 451 Ponder: the view is taller than the audit's 472 px.
- **Depends on / blocks / owner:** **Wait for the homes-panel port** (commit 3/9 changes `EnterpriseSitePlannerShell.tsx` so the plan keeps the larger share while the panel is open) and the s1 screen-fixes port (working bar). Blocks 3D-10.

### UI-2: State is lost on a tab switch; a reload drops unsaved home choices

- **Priority and rank:** P1. UI rank 8. **Status:** No ledger row (not started). **Effort:** S to M.
- **What is wrong:**
  - `live_sf.md` #4 (2400 W Heiman, live): after Financials and back, the 3D look goes back to Review (it was Illustrated), the camera returns to default, and the model is rebuilt (`live_heiman_47_3d_plan_lines_aerial.png` before, `live_heiman_59_back_planner.png` after).
  - `sf.md` #11 (local): a reload drops unsaved home choices; after a reload Lot 1 was back to Dogwood Craftsman.
- **Where it lives (checked):**
  - `src/features/site-plan/render3d/RenderView.tsx:132`: `look` is local `useState`. The camera is held in refs in the same component.
  - `src/features/site-plan/SiteWorkspace.tsx:7000`: the 3D renders `null` when `projectTab !== 'planner'`, so `RenderView` unmounts and its state resets. The built model itself is parked and reused (`RenderView.tsx:846-847`, `modelPark.take`; SPD-2, PR #496).
  - Plan lines are already remembered in `sessionStorage` (`RenderView.tsx:1760-1764`). Use the same pattern.
  - There is no draft recovery in the app today. `src/components/StartPanel.tsx:52` tells the user so: "It does not restore the exact drawing you last had open." The scope's "include home choices in draft recovery" names something that does not exist. Home choices can be serialised with `src/features/site-plan/housing/carry.ts:261` `assignmentsFromElements()` and re-fitted with `:277` `restoreHomeAssignments()` and `:303` `carryAssignments()`.
- **The fix:**
  1. Remember the look and the camera per parcel and plan revision. Either lift them to `SiteWorkspace` as props, or store them in `sessionStorage` as plan lines are. Wrap every storage call in try/catch.
  2. Reload: store the assignments ledger per parcel and base plan revision in `localStorage` on each home change. On reopening the same plan, offer "Restore your unsaved home choices (N lots)". Restore through `carryAssignments` so each choice is re-fitted, and a choice that no longer fits shows as a conflict, never silently placed.
  - Do not: restore choices onto a different plan revision without re-fitting. Do not auto-save to the database (that is a product decision).
- **Done means:** Unit tests: look and camera survive an unmount of `RenderView`; a stored ledger restores on the same revision and is refused on another. On live, 2400 W Heiman: set Illustrated, orbit, go to Financials and back, and the look and camera are unchanged. Change Lot 1 to Gladeview, reload, accept the restore, and Lot 1 is Gladeview.
- **Depends on / blocks / owner:** None for the 3D part. The reload part touches the home-change flow; do it after the homes-panel port. Owner: whether reload recovery should be a browser convenience (as proposed) or a saved draft on the server.

### UI-4: Too many hedges on one screen; internal tags on show

- **Priority and rank:** P2. UI rank 8. **Status:** No ledger row (not started). **Effort:** M.
- **What is wrong:**
  - `mf.md` #20 and #25: "Buildings & Parking · stub" in the edit toolbar, a "dev only" census line, a "fin_v4" tag in the dock, and hedges on one screen ("Conditional pricing", "Known, modeled and needs verification", "context not verified", "Concept grade", "public tie-in not verified", "needs verification").
  - `live_th.md` section 5: "All tests pass", "Every required test passes", "Pedestrian grade & frontage unresolved", "Frontage gap remains" and "Conditional pricing" on one screen.
  - `live_sf.md` #17: engine vocabulary in the Inspector ("block · length · limit 1,600 · value 2,020", "fn_sf_v1_params").
- **Where it lives (checked):**
  - "Conditional pricing": `src/features/site-plan/api/planFeasibility.ts:44`.
  - "· Known, modeled and needs verification": `SiteWorkspace.tsx:6110`.
  - "Concept grade · public tie-in not verified" and "Frontage gap remains": `SiteWorkspace.tsx:5195`.
  - "Parking needs verification": `src/features/site-plan/ui/KpiStrip.tsx:216`, `:309`, `:313`. "Conditional · …" badge: `KpiStrip.tsx:321-325`.
  - "context not verified": `src/features/site-plan/ui/ContextLineage.tsx:130`.
  - "Buildings & Parking · stub": `SiteWorkspace.tsx:6484-6496` (shown for apartment plans in Edit mode).
  - "fin_v4": not in `src/` as text. The dock's Financials prints the engine's model name and version (`src/features/site-plan/ui/FinancialsPanel.tsx:93` `f.model`, `:100` `f.version`), so the tag comes from the engine answer.
  - "dev only": `ui/CensusBanner.tsx` returns null outside development builds (lines 29, 36). It should not show on live; confirm it does not.
  - "fn_sf_v1_params": not found in any `.tsx` now. Confirm on live whether the Inspector still shows it.
- **The fix:**
  1. One status chip in the header (Ready / Review / Blocked) with a list behind it that holds every hedge and its reason.
  2. Remove the "· stub" button, or hide it outside development builds.
  3. Move `f.model` / `f.version` into a tooltip or the document package.
  4. Replace engine field names in the Inspector with plain words.
  - Do not: delete a warning that carries a real finding. Move it into the list.
- **Done means:** A test that the planner header renders one status chip, and that none of the strings "stub", "fin_v4" or "fn_" appear in the rendered planner. On live, 1023 21st Ave N and 451 Ponder: one chip, and the list opens with the hedges inside.
- **Depends on / blocks / owner:** Coordinate with the checks-list port (`s2-one-checks-list.patch` rewrites `KpiStrip.tsx`, and "All tests pass" / "Every required test passes" belong to that list). Do UI-4 after it lands, or limit this PR to the strings outside `KpiStrip.tsx`.

### Look: The rendered look's materials (partly done)

- **Priority and rank:** Not ranked in the scope. Ledger row "Look: Parcels open in the rendered look". **Status:** Merged, PR #499. "Live at reduced quality: lawn flat with little texture, sidewalk a thin pale band. Materials still to do." **Effort:** S to M.
- **What remains:**
  - Ledger: the live check was made at reduced quality (a device without graphics acceleration gets the `light` path). The lawn reads flat with little texture, and the sidewalk reads as a thin pale band.
  - `live_sf.md` #18: two look selectors in the 3D toolbar ("Review" and a second "Illustrated / Google 3D" picker), so it can read "Review ... Illustrated" at once.
  - `live_sf.md` #19: changing the look gives no feedback (the view froze about 10 s with no GPU).
  - SPD-1's ledger note: "Review aerial on subdivisions still a pale wash".
  - `live_th.md` #28: lawn drawn in two greens with hard straight edges (`live_p468_3d_11_aerial_zoom_c.png`).
- **Where it lives (checked):**
  - Opening look: `src/features/site-plan/render3d/RenderView.tsx:128-133`. A device whose `renderQuality()` (`render3d/quality.ts`) is `light` opens in Review.
  - The look select: `RenderView.tsx:1506-1510` (`data-testid="render-display-mode"`, Review / Illustrated). The surroundings select: `RenderView.tsx:1525-1534` (`render-surroundings`, Illustrated / Google 3D).
  - Ground materials: `render3d/photoSurfaces.ts:5-13` (`GROUND_LOOK`: grass, asphalt, concrete) and `:17` `groundPhotoFinish()`. These are applied in `render3d/textures.ts:594` inside `class Surfaces` (line 400). The grass bump and polygon offset are at `textures.ts:584-593`.
  - "Building 3D view…" overlay: `RenderView.tsx:1460-1462`, shown only until first paint.
- **The fix:**
  1. Rename the surroundings select so it no longer says "Illustrated" (for example "Surroundings: Map / Google 3D"), so only one control names the look.
  2. Show a "Rendering…" state while a look change rebuilds.
  3. Tune the `light` grass and concrete so the lawn has visible texture and the walk reads as concrete at its real width. Change materials only (`photoSurfaces.ts`, `textures.ts`). The sidewalk's width and the two-green edges are geometry: if they come from the ground, they belong to the ground-mesh owner.
  4. Check on a machine with a graphics card before calling it done.
  - Do not: lift or offset ground pieces to make them read better. Heights come from the grading plan. Do not touch `groundMesh*`, `groundRegions*`, `groundLayers*`, `terrain.ts` or the ground parts of `siteScene.ts`.
- **Done means:** `initialLook.test.ts` and `photoreal.test.ts` still pass. Add a test that the two selects have distinct labels. On live, 2400 W Heiman, on a machine with a graphics card and with `window.__renderQuality = 'light'` (supported by `quality.ts`): the lawn shows texture, the sidewalk reads as a band of concrete, there is one look control, and a look change shows "Rendering…". Record screenshots in the ledger row.
- **Depends on / blocks / owner:** The sidewalk band and lawn seams may be fixed by the ground mesh (build-plan steps 7 and 8). Check after it ships before you change materials for them.

---

### Found in the reports for this group, not in the scope or the ledger

These are in the live reports but have no scope ID. I did not check them in the code. Ask the owner whether to add ledger rows.

| Report and number | Finding | Fix the report suggests |
|---|---|---|
| `live_th.md` #12 | An RM parcel always draws apartments first (18 s on 468 Ponder, 48 s on 451). The townhome choice is behind an "Inspector" button on the drawing | Choose the product before the engine runs; remember the last product |
| `live_th.md` #17, #18 | The Layout card's townhome count differs from the drawing (52 then 58 on 451). The header compares townhomes with the apartment cap ("58 / 156 max" where the rezoning panel says 113 townhomes) | Show the drawn count; use the townhome cap |
| `live_th.md` #16 | Height limit shown as 60 ft, 45 ft and blank on one plan | One zoning source |
| `live_th.md` #21 | On a townhome plan, "Public street", "Site drive" and "Grade evidence" all fall back to the aerial; "Garage" is nose to the door | Aim them at the alley, a front, and a garage from 25 ft back |
| `live_th.md` #25 | Documents takes nine 3D views unasked and holds the page about 9 s | Take views when the deck is requested |
| `sf.md` #13, #18, #19 | The workspace library leads with homes that cannot be placed; two undo systems (partly merged already, see `SiteWorkspace.tsx:5566`); unstyled workspace | One list filtered to what fits; one undo stack; styling |

---

## PROC (process) and three new findings from the live site (NEW-1 to NEW-3)

This group is small. It covers how work is checked (the CI checks) and three faults seen on the live site on 12-10 that no ledger row covers yet. In the ledger (`docs/SITE_AUDIT_LEDGER.md`, last updated about 22:40 UTC on 12-10) the only row whose prefix is outside the listed groups is **PROC-1**. Another agent is porting it right now, so it is in the "do not touch" table, not briefed. The scope (`docs/SITE_AUDIT_SCOPE_2026-12-10.md`, section 6.4) also has **PROC-2**. It has no ledger row of its own; its fix is "See MAX-1". The three live findings have no IDs. This handoff calls them **NEW-1**, **NEW-2** and **NEW-3**. When you open the pull request for each one, add a ledger row for it under "Live findings", with the next free LIVE number. Rename it there, not here.

Work in this order:
1. **NEW-3** (signed-out calls). It is small, touches only the API layer and one panel, and runs into none of the ports in progress.
2. **NEW-2** (the wrong "No street access" notice). Do the app side after `s2-one-checks-list` lands on `main`, because that patch turns this same notice into a failed check on every tab. Send the engine side to the owner now.
3. **NEW-1** (two counts of empty lots). Start it after `s2-homes-panel` lands, because that patch rewrites the same notice text and the starter-home screening.
4. **PROC-2**. It is mostly done. What remains is a small CI and reporting change, and it can go in at any time.

Every claim below was checked against `main` at commit `8d4fcc1`. Line numbers are from that commit.

---

### PROC-2: `solver-floors` fails on most commits and is merged past

- **Priority and rank:** process item, scope section 6.4. No severity given; it is tied to MAX-1 (P0, rank 1). **Status now:** no ledger row. Its MAX-1 work is "Switched on 2026-12-10 at the owner's word" and the ledger says "Confirm on the next `solver-floors` run". **Effort:** S.
- **What is wrong, with the evidence:**
  - Scope, MAX-1: "CI `solver-floors` has failed on 27 of the last 30 commits: parcel 553450 captures 76.3% of its buildable floor area against a 96% floor."
  - Checked now through the GitHub API (check runs per commit on `main`): `solver-floors` **passed** on the last three commits (`fb8b81a`, `fd8565b`, `8d4fcc1`). It **failed** on the six before them (`fdc1731`, `b883e56`, `c5086ca`, `5f1f3f1`, `e17eced`, `2889cbe`). The log of the passing run on `8d4fcc1` reads: `553450 — capture 98.5% ≥ floor 96% (gfa 102911 / target 104500 [most_homes], 3 bars)`, `553450 homes — 110 ≥ floor 110`, `488278 — capture 97.2% ≥ floor 83%`, `550510 subdivision — lots ≥ 33, hazards held out ≥ 20%`. No RETRY line.
  - Two process faults remain:
    1. The policy comment in `.github/workflows/ci.yml` (lines 88 to 93) still says a pull request "whose diff cannot affect solver outcomes MAY merge over a PRE-EXISTING red". That is how 27 of 30 reds got merged past. `CLAUDE.md` now says: "a failure is a max-units regression, not noise".
    2. Commit `fd8565b` made the homes check retry once after a statement timeout (`scripts/db-battery/run.mjs`, the `RETRY ${fid} homes` branch near line 250). Its message says the 553450 app plan "takes 16.0 s ... against the browser role's 20 s limit". That is 4 s of headroom on the plan the owner's browser runs. A retry can hide a slowdown that later becomes a timeout for real users.
  - Nothing outside the Actions log records the battery's numbers. `run.mjs` prints to the console and exits 1 or 2 (lines 32 and 340), and does not write to `$GITHUB_STEP_SUMMARY`. A reviewer cannot see a change in the numbers without opening the log.
- **Where it lives in the code:** `.github/workflows/ci.yml` job `solver-floors` (line 94 on); `scripts/db-battery/run.mjs`; `scripts/db-battery/floors.json` (553450 capture floor 96.0, homes floor 110 under `"homes"`, with its `_basis` note "Measured live 2026-12-10 through PostgREST as anon: 110 homes, 102,911 sq ft"). There is no `.github/pull_request_template.md`.
- **The fix:**
  1. Wait for PROC-1 (`s2-typecheck-gate`) to land, because it also edits `ci.yml`. Then rebase.
  2. In `ci.yml`, replace the "MAY merge over a PRE-EXISTING red" text with the owner's rule: a red `solver-floors` is a max-units regression. It is reported on the pull request and fixed or explained before merge, never merged past in silence.
  3. In `run.mjs`, write a short Markdown table to `$GITHUB_STEP_SUMMARY` when it is set: per parcel, the capture % and its floor, homes and their floor, the elapsed seconds of the app plan call, and whether a retry was used. Keep the console lines as they are.
  4. Report the retry as a warning (`::warning::`) with the elapsed time. The run then still passes but the reviewer sees it. Do not remove the retry. Do not lower any floor: floors only ratchet up (`floors.json` `_rules`).
  5. Add `.github/pull_request_template.md` with a line "solver-floors: pass/fail, numbers changed (553450 capture %, homes)" and a line "ledger row updated". `CLAUDE.md` asks for both on every pull request.
  6. Do not make the check required in branch protection yourself. That is a GitHub setting for the owner (the integration token gets 403 on the protection API).
- **Done means:**
  - Test: add a small unit test next to `scripts/db-battery/refusal.test.mjs` (same style) for the summary formatter: given two parcel results, one of them retried, it prints both rows and marks the retried one.
  - Number: on the pull request's own `solver-floors` run, the job summary shows 553450 at 98.5% against 96% and 110 homes against 110, or the current values if they changed. Say so in the pull request.
  - Live check: this item does not show on optimizer-omega-three.vercel.app. Its live check is the CI run against the live engine. Report the summary table in the pull request.
  - Update the ledger: add a PROC-2 row. You may note under MAX-1 that `solver-floors` has passed on three `main` commits since the switch (`fb8b81a`, `fd8565b`, `8d4fcc1`), but do not change MAX-1's status; it belongs to another group.
- **Depends on / blocks / owner decision:** depends on PROC-1 landing (same file). Owner decision: whether to make `solver-floors` a required status check in branch protection. If the 553450 app plan's time approaches 20 s, that is engine work (owner or engine session only): the app plan has to get faster. Do not raise the timeout from the app.

---

### NEW-1: Two looks give two counts of empty lots on one plan (2400 W Heiman St)

- **Priority and rank:** not in the scope. Suggested P1: a wrong count of homes on screen works against the owner's goal and makes the 3D look untrustworthy. **Status now:** not in the ledger; live finding, 12-10. **Effort:** S to M.
- **What is wrong, with the evidence:**
  - On 2400 W Heiman St (fid 550510, R6, 13.18 acres, 43 lots on one new street; `docs/audit/2026-12-10/live_sf.md`), the Review look's notice read "43 lots are unassigned and show a pad outline only". The Illustrated look's notice read "5 lots are unassigned" for the same plan (the 12-10 live finding given with this task; no screenshot in the repository).
  - Other reports agree that 5 lots were empty on that plan. `live_sf.md` finding 11: the Front entry camera "picked 'House 16', one of the 5 unplaced lots". Finding 12: "The same 5 lots are priced as full homes in Financials (2,003 sq ft each)". `live_3d.md` finding 14 lists P7 (2400 W Heiman) with 5 unassigned lots.
  - Checked in the code: **both looks render the same component from the same data**, so the look itself cannot change the count. The count depends on *which elements* reached the 3D view, and *when*. See the cause below.
- **Where it lives in the code (verified):**
  - Notice text: `src/features/site-plan/ui/HomeModelNotice.tsx`, line 14 (`unassignedCount` counts issues with `kind === 'unassigned'`).
  - Issues are built in `buildMassingData`, `src/features/site-plan/ui/massingData.ts` lines 584 to 592. A house gets `kind: 'unassigned'` when `isProvisionalPad(el)` is true and no authored model was drawn.
  - `isProvisionalPad`: `src/features/site-plan/housing/starterHomes.ts` line 32. It is a house, single-family house or townhome with no `housingDesignId`.
  - Both looks are one `RenderView` (`src/features/site-plan/render3d/RenderView.tsx`). `look` is state, `'review' | 'rendering'` (line 132; "Illustrated" is the label of `'rendering'`, line 1509). The notice is drawn once at line 1468 from `data.homeModelIssues`, and `data` (line 149) does not depend on `look`. `Massing3D.tsx` line 683 is only the degraded deck.gl view.
  - What feeds `elements`: `SiteWorkspace.tsx` line 7018: `elements={homePreviewScene && screenedHomes ? screenedHomes.elements : displayElements}`.
  - Two ways the elements change under the same plan:
    1. **Background starter homes.** Plans over 24 lots (`MAX_PILOT_LOTS`, `starterHomes.ts` line 28) are screened in slices after the plan lands (`SiteWorkspace.tsx` lines 4264 to 4282, `placeStarterHomesInBackground`). Until that finishes, all 43 lots are provisional. When it finishes, 38 get a starter home and 5 stay empty. It gives up if the plan changes while it runs (`isCurrent` needs `elementsRef.current === base`). On Heiman the deep search changed the plan for 71 s (`live_sf.md` 1.1, step 6), so the screening can be dropped and the 43 stay. Review is the default look on a light-quality device (line 133), and the audit device had no graphics card. So the Review notice was probably read before the screening finished and the Illustrated one after.
    2. **The catalog preview.** "Preview compatible homes" (`SiteWorkspace.tsx` lines 4322 to 4362 and the strip at 6626 to 6650) passes `screenedHomes.elements`. In those elements the previewed lots carry a `housingDesignId`, so only the leftover lots count as "unassigned". The strip above then says "38 of 43 unassigned lots show catalog models for preview only", while the notice says 5 are unassigned. On one screen, that is two counts of empty lots.
  - Not confirmed: which of the two caused the 12-10 reading. Reproduce first (see "Done means").
- **The fix:**
  1. Wait for `s2-homes-panel` to land. It rewrites this sentence to "N lots are empty and show their building pad only" (`HomeModelNotice.tsx`) and changes `starterHomes.ts`. Build on its wording.
  2. Give the notice one source of truth: the plan's own home schedule (`homesSchedule(baseElements)`, `SiteWorkspace.tsx` line 4316), not whatever elements the 3D happened to get. Pass `HomeModelNotice` a count of empty lots from the base plan, and separately a count of previewed lots when the preview is on. Example: "5 of 43 lots are empty. 38 show catalog homes for preview only."
  3. While the background screening is running (`starterReport?.pending` is set), say so ("Choosing homes for 43 lots…") instead of "43 lots are empty". When it is dropped because the plan changed (the `skipped` message at line 4273), say that the homes were not chosen and give the way to choose them. Do not show 43 as if it were the answer.
  4. Do not hide empty lots or count them as homes, and do not reduce the lot count to make the numbers agree. Empty lots still count as lots and homes (the owner's rule: max out units). The pro forma already prices them as an allowance (`planFinancials.ts` lines 185 to 195). Keep that, and keep it labelled.
- **Done means:**
  - Tests: in `src/features/site-plan/ui/HomeModelNotice.test.tsx`, (a) the same base plan with `look` Review and Illustrated gives the same sentence. Render `RenderView` twice, or test the count function you extract. (b) With the preview on, 38 previewed and 5 empty gives one sentence naming both counts. (c) With screening pending, it says homes are still being chosen.
  - Number: on 2400 W Heiman, both looks show the same count of empty lots, and it equals the empty-lot count in Financials (`live_sf.md`: 5 at the time) and the Homes panel.
  - Live check: on optimizer-omega-three.vercel.app, open 2400 W Heiman St (fid 550510) in Site Planner. Wait until the "comparing street layouts" bar clears. Open 3D, read the notice in Review, switch to Illustrated and read it again. Then press "Preview compatible homes" and read both the strip and the notice. Report the four sentences. Only one live run at a time.
- **Depends on / blocks / owner decision:** depends on `s2-homes-panel` landing (same files). Related to SF-6 to SF-11 (homes panel) and SF-8 (fill all lots), which belong to another group. No owner decision needed.

---

### NEW-2: "No street access on record" on a parcel that fronts W Heiman St, drawn over the 3D view and the Grading table

- **Priority and rank:** not in the scope as a row. `live_sf.md` finding 6 (P1) covers the placement ("Notices sit on top of the controls and the content"); the wrong reading itself is new. Suggested P1. Once `s2-one-checks-list` lands it becomes a failing check on every tab, which would be P0. **Status now:** not in the ledger. **Effort:** app side S; engine side, owner or engine session.
- **What is wrong, with the evidence:**
  - `live_sf.md` finding 6: "'No street access on record' stays over the middle of the 2D plan, the 3D view and the Grading earthwork table (it hides the 'Lots, pads and drives' row). `live_heiman_04_plan2d.png`, `live_heiman_28_grading_plan.png`" (screenshots kept in the audit session's scratch folder, not in the repository). Parcel: 2400 W Heiman St, fid 550510. The plan on that parcel draws a new public street with 43 lots off it (`live_sf.md` parcel table).
  - Checked in the code: the full sentence "No street access on record — no street, right-of-way or mapped lane on the boundary." comes only from `accessBanner()` when the **engine's** access reading is `type === 'none'` (`src/features/site-plan/api/sfV1Plan.ts` line 1443). The fallback from the frontage layer reads "No street frontage — access via easement assumed." So on live, the single-family engine's answer for 550510 carried `access.type = 'none'`.
  - The wrong reading has effects beyond the notice:
    - `SiteWorkspace.tsx` line 4030 sets `noStreetAccess`.
    - `noStreetAccess` turns off the curb cut in the 2D plan (`suppressCurbCut={noStreetAccess}`, line 7056) and sets `frontageLandlocked` on the side panel (line 6843).
    - `accessFinding()` (`src/features/site-plan/api/accessFinding.ts` line 62) drops the frontage line and label, and marks the parcel "needs_verification" with an easement and a survey as what clears it.
    - In `s2-one-checks-list.patch` this headline becomes the constant `NO_STREET_ACCESS`, and "the plan's checks list fails street access on it". That would put a failed check on a parcel with 43 lots on a street.
- **Where it lives in the code (verified):**
  - Reading: `parseAccess`, `isNoStreetAccess`, `accessBanner` in `src/features/site-plan/api/sfV1Plan.ts` lines 1424 to 1448. `access` is parsed from the engine answer at lines 1142 and 1671.
  - `engineAccess = sfV1Summary?.access ?? sfV1Competition…access` at `SiteWorkspace.tsx` line 4029. `accessNote` is at 4031. The finding is built at 5056.
  - Placement: `SiteWorkspace.tsx` lines 6962 to 6966. It is an absolute, centred box at `top-28` in 3D and `top-14` otherwise, `z-20`, rendering `AccessCard`. Other planner notices sit in full-width strips that push the view down (for example `home-overlap-status` and `home-carry-status` at about lines 6620 to 6625).
- **The fix:**
  1. **Engine: owner or engine session only.** Find why the single-family engine (`fn_sf_v1_plan` and its competition and deep-search paths) returns `access.type = 'none'` for fid 550510, which fronts W Heiman St. The code comment at `sfV1Plan.ts` lines 1436 to 1439 says the engine reading is trusted over the frontage layer (`fn_parcel_frontage`) because the layer reads railroads as streets. So the fix belongs in the engine reading, not in overriding it in the app. What the app needs back: `access.type` = `public_street` for 550510, and a `message` naming the street.
  2. **App, placement (do now):** move the access card out of the drawing. Render it as a full-width strip in the same stack as the other status strips, above the 2D, 3D and Grading views, never over them. It keeps its "show frontage" highlight button. This also does `live_sf.md` finding 6's first half for this notice; the "Front entry view requested" notice is the same pattern and can move in the same change.
  3. **App, contradiction (do after `s2-one-checks-list` lands):** when the engine reads `none` but the frontage layer reports frontage (`frontage.landlocked === false` and `total_frontage_ft > 0`) **and** the plan on the sheet draws a public street that meets the parcel line, do not state "No street access on record" as fact. Show "The engine reads no street access, but the parcel map shows N ft on <street> and the plan draws a street to it. The access reading needs checking." Mark it as a data conflict, not a failed code check. Do not turn off the curb cut in that case.
  4. Do not do this by dropping lots or blocking the plan. Access that is really missing may limit the count; a misreading may not. If access does limit homes, say so and say how many it costs (owner's rule).
- **Done means:**
  - Tests:
    - In `src/features/site-plan/api/accessFinding.test.ts`: engine `none` + frontage 400 ft + a plan street on the line gives the conflict state, not `needs_verification` with "No street access on record".
    - In `sfV1Plan.test.ts` (near line 625): `accessBanner` with the same inputs gives the conflict text.
    - A render test that the access card is in the strip stack (not `absolute`), so it cannot cover the 3D or Grading view.
  - Number: for fid 550510, `data-access-type` on `[data-testid="landlocked-banner"]` reads `public_street` once the engine is fixed, or the card shows the conflict state before that. The Grading table's "Lots, pads and drives" row is visible.
  - Live check: on optimizer-omega-three.vercel.app, open 2400 W Heiman St (fid 550510). In 2D, 3D and Grading, nothing covers the drawing or the earthwork table, and the curb cut at the new street's mouth is drawn in 2D. Report what the card says. Also open 262 Martingale Dr (cited in the `sfV1Plan.ts` comment as a parcel that "fronts" 404 ft of railroad) and confirm it still reads no access. Only one live run at a time.
- **Depends on / blocks / owner decision:** the engine reading is owner or engine session only. The app contradiction rule depends on `s2-one-checks-list` (same file, `accessFinding.ts`). Placement can go first, but it touches `SiteWorkspace.tsx`, which three ports also touch, so rebase after they land. No owner decision.

---

### NEW-3: Signed-out visitors get 401s from `site_plans`, `fn_list_mf_candidates` and `fn_plan_pattern` on every parcel

- **Priority and rank:** reported as `live_sf.md` finding 20 (P2), `live_mf.md` F24 (S), `live_fin.md` F13 (S), `live_th.md` item 30. Not a scope row. **Status now:** not in the ledger. **Effort:** S.
- **What is wrong, with the evidence:**
  - `live_sf.md` 1.1: "Four failed with 401 on every open (`site_plans`, `fn_list_mf_candidates`, `fn_plan_pattern` twice)". `live_fin.md` section 5: "Three or four red console errors per open ... The app should not call them when signed out". `live_mf.md` line 115: "`site_plans` 401 (permission denied) and `fn_list_mf_candidates` 401". `live_3d.md` line 151: the same in all three live runs.
  - The owner does not want anonymous sign-in, so the fix is to stop calling member-only reads when nobody is signed in. It is not to sign visitors in, and not to open the tables to `anon`.
  - **What the page does today (checked in the code):**
    - `site_plans`: `useSitePlans(parcelIdStr)` (`SiteWorkspace.tsx` line 807) calls `listSitePlans` (`src/lib/sitePlanStorage.ts` line 152) on every parcel. There is no session check before it. On a 401 the error is not the missing-table case, so it is thrown. `useSitePlans` (`src/hooks/useSitePlans.ts` line 51) stores the message, and `ParametersPanel.tsx` lines 277 to 279 shows it **in red** inside "Saved Plans" when that dropdown is opened, next to "No saved plans yet". The comment at `sitePlanStorage.ts` line 143 ("an anonymous session legitimately gets [] (a 200)") is wrong for live, where there is no session at all and the call gets 401. The save path already checks first (`saveSitePlan` line 93: "Fail BEFORE the network call when no one is signed in").
    - `fn_list_mf_candidates`: `listMfCandidates` (`src/features/site-plan/api/generateMfPlan.ts` line 2106) swallows the error and returns `[]` (or the recovered option). It is called from `refreshCandidates` (`SiteWorkspace.tsx` lines 1052 to 1065; triggered at 1486 and 3806). The schemes list is simply empty, and `mf.md` line 162 notes "nothing says why". There is a red console error per call, and no page error.
    - `fn_plan_pattern`: `fetchPlanPattern` (`src/features/site-plan/api/planPattern.ts` line 81) swallows the error and returns `null`. It is called on every parcel change (`SiteWorkspace.tsx` line 3449) and again on Generate lots (line 2559). It always asks for `typology = 'multifamily'` (the default argument), even on single-family land (`live_sf.md` finding 20). With `null`, the Plan pattern panel is hidden (line 6749), and the by-right route falls back to `parcel.zoning` (lines 2566 to 2569). The plan still draws.
- **Where it lives in the code:** above. There is no shared session hook. `src/components/Guard.tsx` uses a mock user. The working patterns are `supabase.auth.getSession()` (as in `ForSaleFinancials.tsx` line 275 and `usePlanScenario.ts` line 21) and the sign-in listener in `src/features/site-plan/api/plannerFeedback.ts` lines 28 to 46 (`armAuthListener`).
- **The fix:**
  1. Add one small helper, for example `src/lib/authSession.ts`, with `hasSession(): Promise<boolean>` and a subscription. Model it on `plannerFeedback.ts` lines 28 to 46: cache "no session" and clear it on `onAuthStateChange` when a user signs in, so a mid-visit sign-in works.
  2. `listSitePlans`: return `[]` with no network call when there is no session. In `useSitePlans`, refresh when the session appears. In `ParametersPanel`, show "Sign in to see saved plans" (grey, with the existing `AuthChip`) instead of the red error when signed out. Also treat an RLS or 401 error on the list like `saveSitePlan` does (`isRlsDeniedError`, `sitePlanStorage.ts` line 74), as "sign in", not red.
  3. `listMfCandidates`: skip the RPC when signed out and still return the recovered option if any (`readRecoveredOption`, line 2066). Where the schemes list is empty because the visitor is signed out, say so ("Sign in to see saved options"). That empty state is in `SchemesRail.tsx`, which `s1-screen-fixes` changes, so add the sentence after that patch lands.
  4. `fetchPlanPattern`: skip when signed out (return `null` without caching it, so a later sign-in fetches). Pass the parcel's own use instead of the default `'multifamily'` on single-family parcels if the function supports it. If it does not, skip the call on single-family land; only the multifamily panel reads the pattern there (`live_sf.md` finding 20).
  5. Do not add `signInAnonymously` (the only use is a test stub in `planFeedback.test.ts`). Do not ask for grants to `anon`. Make sure the plan a signed-out visitor sees is the same plan: the by-right route already falls back to `parcel.zoning`, so confirm that a test covers it.
- **Done means:**
  - Tests:
    - `src/lib/sitePlanStorage.test.ts` (or next to it): with no session, `listSitePlans` makes no request and returns `[]`.
    - A `planPattern` test: with no session, no `rpc` call, and the result is not cached.
    - A `generateMfPlan` test: with no session, `fn_list_mf_candidates` is not called.
    - A `ParametersPanel` render test: signed out shows the grey sign-in line, not red text.
  - Number: signed-out network log per parcel open goes from 3 to 4 failing 401 calls (`live_sf.md`, `live_fin.md`) to **0**. Console errors drop by the same count.
  - Live check: on optimizer-omega-three.vercel.app, signed out, open 2400 W Heiman St (fid 550510) and one multifamily parcel (1023 21st Ave N, from `live_mf.md`). Record the network log. There should be no 401 on `site_plans`, `fn_list_mf_candidates` or `fn_plan_pattern`. Open "Saved Plans" and see the sign-in line. Check that the plan's lot count matches before and after (Heiman: 43 lots on the 12-10 run). Only one live run at a time.
- **Depends on / blocks / owner decision:** the empty-state sentence for the schemes list waits for `s1-screen-fixes` (`SchemesRail.tsx`). Related to CAP-4 ("Fewer calls per parcel open", another group): this removes 3 to 4 calls per open. Owner decision already given: no anonymous sign-in. Engine: none needed. Whether `fn_plan_pattern` should be readable by `anon` is a database grant, owner or engine session only. Do not assume it.

---

# How to report back

- **Update `docs/SITE_AUDIT_LEDGER.md` in every pull request.** Change the item's row: its status, the check you made
  and its numbers (before and after), and what you saw on live. For an item with several IDs (for example NUM-6, GP-4
  and TH-2), update every row. For NEW-1 to NEW-3, add a row under "Live findings" with the next free LIVE number.
- Status words (from the ledger): **Not started**, **Investigating**, **Built** (on a branch, in review), **Merged** (on
  `main`, not yet checked on live), **Done**, **Reopened** (checked and found still wrong).
- **An item is Done only when it is on `main`, its original measurement has been taken again, and, where it shows on
  screen, it has been seen on the live site** (optimizer-omega-three.vercel.app). Short of that, say what is missing.
- In each pull request description, say plainly: what is on live, what is merged but not yet seen on live, and what is
  still in progress. Include the type-check comparison for the files you touched, the `solver-floors` result (and any
  change in its numbers), and, for grading or 3D work, the grade harness tables before and after.
- When a limit costs homes, the pull request and the screen both say what the limit is and how many homes it costs.
- Live checks go one at a time. Never run several plan generations against live at once.
- If a brief here turns out to be wrong (a line moved, a cause misread, a number changed after MAX-2), say so in the
  pull request and correct the ledger. Do not change the owner's rules in `CLAUDE.md`.
