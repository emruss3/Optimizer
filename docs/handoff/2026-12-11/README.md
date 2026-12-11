# Claude handoffs, 2026-12-11

One file per open work item so a fresh Claude Code session can pick it up cold. Match the tone of
`docs/handoff/2026-12-10/HANDOFF.md`. Read `CLAUDE.md` first (max out units; work goes to live and is checked on
live; the grading plan is the basis; one branch and one PR per task).

**Snapshot when these were written (verified):** `origin/main` at `4561c6d` (2026-12-11, ~11:50 AM CT). Open app PRs
on GitHub were only #484 and #487 (Codex). Live site: https://optimizer-omega-three.vercel.app. Remote `cursor/*`
branches left: six (five cleanup leftovers + `cursor/price-drawn-homes-03da`). Branch
`cursor/ground-mesh-step8-streets-9dd7` did **not** exist on the remote yet — create it from current `main` when
starting step 8.

| # | Item | File | State at write |
|---|---|---|---|
| 1 | Ground mesh step 8: street ribbons and surroundings | [01-ground-mesh-step8-streets.md](./01-ground-mesh-step8-streets.md) | Steps 1–7 on `main` (#505–#508, #527, #539, #544). Step 8 not started |
| 2 | Price what is drawn (NUM-1) | [02-price-what-is-drawn-num1.md](./02-price-what-is-drawn-num1.md) | Built on `cursor/price-drawn-homes-03da`; **no open PR** |
| 3 | One length, one view (Batch 21) | [03-one-length-one-view.md](./03-one-length-one-view.md) | Not started |
| 4 | Townhome front walks and entry walks (Batches 22–23) | [04-townhome-and-entry-walks.md](./04-townhome-and-entry-walks.md) | Not started; mesh step 7 now on `main` |
| 5 | Grade once per plan (Batch 24) | [05-grade-once-per-plan.md](./05-grade-once-per-plan.md) | Not started |
| 6 | Page does not freeze (Batch 25 / SPD-3 A) | [06-page-does-not-freeze.md](./06-page-does-not-freeze.md) | Not started |
| 7 | Fewer engine calls, CAP-4 step 6 | [07-cap4-step6-engine-bundle.md](./07-cap4-step6-engine-bundle.md) | Engine only; **do not apply** without owner OK |
| 8 | Branch cleanup leftovers | [08-branch-cleanup-leftovers.md](./08-branch-cleanup-leftovers.md) | Hygiene #545 merged; three ports + two blocked remotes |
| 9 | Batches waiting (engine / mesh / owner / lower) | [09-batches-waiting.md](./09-batches-waiting.md) | Index of blocked and lower-rank work |

## Shared rules for every session

- One task → one branch → one PR. Search open/recent PRs and `cursor/*` before branching. Push follow-ups to the same
  branch. Do not merge; report when `build-test` and `fixture-gate` are green and quote `solver-floors`.
- Update `docs/SITE_AUDIT_LEDGER.md` in the same PR. Done = on `main`, re-measured, seen on live where it shows.
- Live DB is Small and shared: automated live runs go **one at a time**. Never generate several plans at once. Never
  read, print or store a key.
- Type check: `npx tsc --noEmit -p tsconfig.app.json` (compare touched files; ~2,250 errors already on `main`).
  `npx tsc --noEmit -p .` and `npm run typecheck` check nothing. eslint covers `docs/` — keep scripts as `.txt`.
- Grade / 3D changes: `docs/audit/2026-12-10/grade-harness/run_measure.sh <tag> [plans]` before and after.
- Worker rules: project store `internal/cursor-scope-worker-rules.md`. Scope briefs:
  `docs/handoff/2026-12-10/CURSOR_SCOPE.md`. Ground designs: `docs/handoff/2026-12-10/ground-mesh/`.

## Max-units rule (every item)

When two numbers for one plan disagree (drawn, fitted, priced), fix the lower one upward. Never tie out by accepting
the lower count. A preference never caps homes. When something limits the count, say what it is and how many homes it
costs.
