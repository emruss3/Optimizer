# Handoff: Page does not freeze in one task (Batch 25 / SPD-3 stage A)

CURSOR_SCOPE Batch 25 item 42. Read `CLAUDE.md` and the SPD-3 brief.

## Goal and max-units rule

Split the 3D build so the main thread yields between grading and `buildSiteModel`. The page must stay responsive enough
to paint "Grading the site" / "Building the model". Do **not** reduce lattice, trees, or ground detail to fake speed —
that would hide grading defects and can change earthwork. Do not drop homes. Stage B (web worker) is build-plan step 10
— out of scope.

## Current state (verified)

| ID | Ledger |
|---|---|
| SPD-3 | Not started |
| SPD-2 / SPD-4 | Done on live (model reuse / instancing) — helps return visits only |

Audit baseline (`perf.md`): longest main-thread task ~7.7 s (2400 W Heiman), ~9.3 s (1023 21st) while 3D builds.
No branch/PR. Suggested: `cursor/spd3-yield-build-b4cc`.

SPD-5 (grade once) helps but is **not** required to start stage A.

## Exact files and anchors

| File | Role |
|---|---|
| `render3d/RenderView.tsx` | Build effect (~823–853, deps ~1193): today calls `buildSiteModel` synchronously then `createStage`. Export/build effect ~1285 also sync |
| `render3d/siteScene.ts` | `buildSiteModel` (~880+); grades inside via `gradeMassingSite` |
| `render3d/terrain.ts` | `gradeMassingSite` exported; WeakMap cache — call early then yield |
| Loading UI in RenderView | Show stage strings |

**Fix (stage A only):**

1. Async effect with `active` guard; yield one frame so loading paints.
2. Call `gradeMassingSite(data)` alone; yield; then `buildSiteModel`.
3. Do not split `buildSiteModel` into ground/buildings/details (mesh rewrite owns ground).
4. Do not build a worker.

## How to measure

```bash
# Vitest: mock gradeMassingSite + buildSiteModel; assert order across a tick / yield
npx vitest run src/features/site-plan/render3d/...  # your new test
npx tsc --noEmit -p tsconfig.app.json
```

Live (Playwright / one run): `PerformanceObserver('longtask')` on 553602 and 550510 — after: no single task longer than
the larger of grading vs scene parts. Also `window.__ppTimeline` marks `3d-building` / `3d-first-frame`. First picture
in 1–3 s needs the worker — **not** the stage A bar.

PR: `build-test`, `fixture-gate`, report `solver-floors`.

## Live-check steps

1. 1023 21st Ave N → 3D Massing: loading text stages visible; page accepts a click/scroll during build.
2. 2400 W Heiman: same; record longest longtask before/after.
3. Confirm parked model reuse still logs `3d-model-reused` on second visit (SPD-2).

## Serialization

App-only. Do not fight ground-mesh PRs on the same hunks of `RenderView` model key — rebase. No live engine load test.

## What not to touch

- `terrain.ts` grading math / wall scan.
- Tree counts, lattice pitch, `cutGround` / `drape` "optimizations" (deleted in mesh steps 8–9).
- Stage B worker.

## Open decisions for Eric

None.

## Verified vs inferred

| SPD-3 Not started | Verified |
| Timing numbers from perf.md | Verified as audit figures; not re-profiled this session |
| Line numbers | Inferred — re-find |
