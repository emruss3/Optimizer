# Handoff: Ground mesh step 8 — street ribbons and surroundings

For a fresh Claude Code session. Read `CLAUDE.md`, then `docs/handoff/2026-12-10/ground-mesh/build-plan.md` §5 step 8,
then this file. Priority: the grading plan is the basis; the 3D ground must be that plan.

## Goal and max-units rule

Build the off-parcel and public-street part of the one-mesh ground: inferred streets, mapped road ribbons and verges,
frontage apron bands — heights from the grading plan (rule 1 in the build plan), not lifted sheets. Delete the old
`put()` road/contact path for graded plans once the mesh covers them. This does not change home counts; it must not
introduce grading that would force dropping lots or homes. If a grading defect shows up (trench, double curb, mound that
is not in the plan), fix the plan or list it in `stats.steps` — never blend it away.

## Current state (verified 2026-12-11 ~11:50 AM CT)

| What | State |
|---|---|
| Steps 1–5 | Merged: PRs #505, #506, #508 |
| Step 6 + 6b | Merged behind / then with switch: #527, #539 |
| Step 7 | Merged #544: mesh **on by default** for `gradeSite` plans (court / townhome / apartment); designed-street plans (`gradeDesigned`: Bowfield, 2400 W Heiman, Union Hill) stay on the old ground until their own step |
| Step 8 | **Not started.** No commits. Branch name reserved by this handoff: `cursor/ground-mesh-step8-streets-9dd7` — **not on the remote** at write time (`git ls-remote` empty). Create from current `origin/main` |
| Open PR for step 8 | None |
| Ledger | GRD-1 stage B / GP-9: step 7 recorded; T9 flicker remaining attributed to public street curb → **this step** |

**Inferred (not re-measured this session):** live production stamp after #546/#547 tip `4561c6d`. Confirm the page header
stamp before a live look.

## Exact files and anchors

Paths under `src/features/site-plan/` unless noted.

| File | Why |
|---|---|
| `render3d/groundRegions.ts` | Add regions for inferred streets, mapped ribbons, verges, frontage aprons |
| `render3d/groundMesh.ts` | Mesh lines / finishes for those regions; height rule 1 |
| `render3d/siteScene.ts` | `streetSurface` (~692); inferred street strips (~1345); surroundings road ribbons (CURSOR_SCOPE cited ~1572–1574 — **re-find**; lines move); `put()` `road` / `contact` branches (~1001–1015 in build-plan; confirm); `GROUND_DATUM_M` / lowered ground (~941–957); delete old path for graded/`meshed` plans |
| `render3d/streetDetails.ts` | Seat mapped-street curb and walk solids on `mesh.heightAt` |
| `render3d/groundLayers.ts` | Only if step 8 still needs `GROUND_DATUM_M` / paint offset |
| `ui/massingData.ts` | Optional data clip of `contextRoads` for 3D-1 (one frontage) — prefer after mesh owns ribbons |
| `docs/SITE_AUDIT_LEDGER.md` | GRD-1 / GP-9 / 3D-1 / GRD-12 rows |
| Designs | `docs/handoff/2026-12-10/ground-mesh/build-plan.md` step 8; `design-fast.md` surroundings; `design-exact.md` off-parcel |

**Do not touch:** live Postgres / `training.ai_config`. Engine. Unrelated batches. Do not start step 9 (ponds /
satellite / delete lattice) in this PR.

## How to measure

```bash
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh step8-before   # on main, all 8 plans
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh step8-after    # on branch
```

**Step 8 gates (build-plan, verified text):**

- T5 public-street rows at **1023 21st Ave N** (`mf553602`): drawn running grade equals the plan's (today cited 16.5%
  drawn vs 10.6% plan — fix toward plan); "3D above plan" under 0.5 in (was up to 28.6 in).
- T4 `drive / drive[streets]` equals the plan's own step and is listed in `stats.steps` (5525 Mt View: 39 in, the plan's).
- T9 `graded-walk / streets` pairs **0**.
- T11 total triangles at 2400 W Heiman under **200,000**.
- Hole count 0; T10 not above prior step baselines; switch/`groundMesh=0` path still equals the pre-step-8 old ground
  where required.

Also: `npx vitest run` on `render3d` ground tests you touch; `npx tsc --noEmit -p tsconfig.app.json` (no new errors in
touched files); eslint 0. On the PR: `build-test`, `fixture-gate`, read and report **`solver-floors`** figures (a red
is a max-units regression).

## Live-check steps (hand to the live-looks worker; one parcel at a time)

1. Confirm production build stamp moved after merge.
2. **1011 21st Ave N (fid 487850)** — owner-named check for this step: open 3D Review and Illustrated. Look at
   **off-parcel street ribbons** and any **mound** beside the parcel that is not in the grading plan. Record whether
   streets sit on plan height, whether a mound remains, and home count unchanged. (PARK-1 parking redraw is separate —
   engine #546; do not conflate.)
3. **1023 21st Ave N (553602):** walk from building to street — one walk, one curb/gutter, then street (closes 3D-1
   symptom). No double asphalt ribbon.
4. **2601 Osage St (488157)** if time: entrance trench / sidewalk wall (GRD-12 / 3D-6) — step 8 unblocks the fix;
   capture into harness if still missing.
5. Optional: 468 Ponder frontage double curb; 5525 Mt View drive/street step.

## Serialization

- One agent on ground-mesh files. Rebase on `origin/main` before ask-for-merge.
- No live plan generation from parallel agents. Harness needs no server.
- Do not apply engine changes.

## What not to touch

- Steps 9–10 scope in the same PR.
- Designed-street default-on unless this PR explicitly finishes their street-ribbon path and gates pass.
- Home counts, parking redraw, NUM-1 pricing.
- Keys / secrets.

## Open decisions for Eric

1. Mt View court 13 ft over street with nothing drawn — owner ruling or court-plane fix (noted open after step 7).
2. Build-plan owner Qs still open: driveway mouths earth move (Q1), court curb proud (Q2), pad hulls (Q3), house walks
   graded (Q4), lawn tolerance (Q5).
3. Whether 487850 needs a harness capture for regression (inferred need; not in the eight-plan set today).

## Verified vs inferred

| Claim | |
|---|---|
| Steps 1–7 merged; tip `4561c6d` | Verified via `gh pr list` / `git log` |
| Branch `cursor/ground-mesh-step8-streets-9dd7` absent | Verified `git ls-remote` |
| Line numbers in `siteScene.ts` | **Inferred** from build-plan / CURSOR_SCOPE — re-grep before edit |
| Live mound on 487850 | Named by assignment; **not re-looked** in this docs session — treat as the live gate |
