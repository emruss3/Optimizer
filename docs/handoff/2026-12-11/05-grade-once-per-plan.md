# Handoff: Grade once per plan (Batch 24 / SPD-5 = NUM-11 = GP-8)

CURSOR_SCOPE Batch 24 item 41, then Batch 39 item 62 (step 2). Read `CLAUDE.md` and SPD-5 / NUM-11 / GP-8 briefs —
build **once**.

## Goal and max-units rule

One `MassingData` object and one grading per plan revision. Duplicate grading wastes 1.5–10 s and can make the Grading
tab disagree with the 3D evidence panel (GP-7 / 3D-7). Walls, cut, fill and pads must come out **identical** — they
drive site-work cost and must not silently change in a way that would pressure dropping homes.

## Current state (verified)

| ID | Ledger |
|---|---|
| SPD-5 / NUM-11 / GP-8 | Not started |
| GP-7 / 3D-7 | Not started (Batch 15; re-measure after this) |

Mesh step 7 is on `main`, so Batch 39 step 2 (pass workspace grade into 3D) is **unblocked after** step 1 lands.
No branch/PR. Suggested: `cursor/grade-once-per-plan-b4cc`.

## Exact files and anchors (re-grep; perf.md lines moved)

| File | Role |
|---|---|
| `SiteWorkspace.tsx` | `sheetModelData` / `buildMassingData` (~4561–4573); `readDesignedStreets` grades (~4605–4606); takeoff effect grades (~4638–4645) |
| `render3d/RenderView.tsx` | Own `data` memo (~148–170) via `keptModelData` — second `buildMassingData` |
| `render3d/terrain.ts` | `WeakMap` grade cache (~812) — two data objects ⇒ two grades. **Do not change what is graded** |
| New e.g. `render3d/planModelData.ts` | One builder + `createKeptMemo` for all inputs both callers need |
| `ui/Massing3D.tsx` | Pass shared data through (~111 cheap third build) |

**Step 1 (this batch):** share one data object per revision in the workspace; pass into 3D.  
**Step 2 (after step 1 + mesh step 7):** ensure 3D uses that pre-graded object (Batch 39).

**Do not** reuse `studyData` (forces Review look). **Do not** edit grading math in `terrain.ts`.

## How to measure

```bash
# Spy test: gradeMassingSite cache misses for one revision with takeoff + 3D — 2 before, 1 after
npx vitest run src/features/site-plan/...   # your new test
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh grade-once-before
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh grade-once-after
# T1–T9 identical
```

PR: `build-test`, `fixture-gate`, report `solver-floors`.

## Live-check steps

1. **1023 21st Ave N (553602):** open planner, wait for takeoff, open 3D. Long tasks: workspace + 3D should not each
   re-grade from scratch (compare `docs/audit/2026-12-10/perf.md`).
2. Grading tab vs 3D evidence: walk steps should agree (GP-7 / 3D-7) — record even if a follow-up PR closes the row.

## Serialization

App-only. Harness offline. Coordinate with anyone editing `SiteWorkspace.tsx` / `RenderView.tsx` (rebase).

## What not to touch

- Ground mesh region/mesh modules except consuming shared grade.
- Coarsening lattice or dropping walls to "save" time.
- SPD-3 stage B worker (step 10).

## Open decisions for Eric

None for step 1.

## Verified vs inferred

| Not started; step 7 merged | Verified |
| Exact line numbers | Inferred from CURSOR_SCOPE / perf.md |
