# Claude handoffs, 2026-12-11

One file per open work item so a fresh Claude Code session can pick it up cold. Match the tone of
`docs/handoff/2026-12-10/HANDOFF.md`. Read `CLAUDE.md` first (max out units; work goes to live and is checked on
live; the grading plan is the basis; one branch and one PR per task).

**Codex and new workers (2026-12-12):** start with [`../2026-12-12/codex/CODEX_HANDOFF.md`](../2026-12-12/codex/CODEX_HANDOFF.md) (current as of 03:30 UTC, `main` at `193440cd`); it supersedes the State column below.

**Snapshot when first written (verified):** `origin/main` at `4561c6d` (2026-12-11, ~11:50 AM CT).  
**Ownership update (2026-12-11 afternoon CT):** handoff **01 is not for Cursor**. The owner's other session owns
ground mesh step 8, street subdivisions, the street-hill clip, the Mt View court, 1011 21st Ave N (home count,
parking, ground), the 3D toolbar, and the garage display. Do **not** describe `cursor/ground-mesh-step8-streets-9dd7`
(or PR #552) as the plan of record.

Live engine changes **A** and **B** in [#551](https://github.com/emruss3/Optimizer/pull/551) wait on the owner's
yes and must be applied by **one session only**. Engine change **C** (a court and its floors set so the drive meets
the street within 12%, 5525 Mt View Rd) is in `engine/eng-court-floors/`, in review, **not ready to apply**.

**Owner ruling, 2026-12-11:** multifamily plans are parked even where the code requires no parking ("For
multifamily, the reality is that you need parking."). Where parking limits homes, say how many and what a garage
would allow. `p487850-max/ENGINE.md` item 3 is superseded. PR [#507](https://github.com/emruss3/Optimizer/pull/507) (parking
snapshot) and the parking-count fixes still in flight must be **confirmed together on live**.

| # | Item | File | State |
|---|---|---|---|
| 1 | Ground mesh step 8 / streets / 1011 / Mt View / toolbar / garage display | [01-ground-mesh-step8-streets.md](./01-ground-mesh-step8-streets.md) | **Owner session — Cursor must not pick up.** Toolbar and garage display live (#554); 1011 counts live (#565); step 8 (ground on for street subdivisions, owner OK 12-11) shipping from the owner session with curbs on inferred streets off; mesh speed in progress (branch `gm-speed`); 1011 ground and Mt View app fix did not pass review |
| 2 | Price what is drawn (NUM-1) | [02-price-what-is-drawn-num1.md](./02-price-what-is-drawn-num1.md) | Built on `cursor/price-drawn-homes-03da`; open PR if still needed |
| 3 | One length, one view (Batch 21) | [03-one-length-one-view.md](./03-one-length-one-view.md) | Not started |
| 4 | Townhome front walks and entry walks (Batches 22–23) | [04-townhome-and-entry-walks.md](./04-townhome-and-entry-walks.md) | Not started; mesh step 7 on `main` |
| 5 | Grade once per plan (Batch 24) | [05-grade-once-per-plan.md](./05-grade-once-per-plan.md) | Not started |
| 6 | Page does not freeze (Batch 25 / SPD-3 A) | [06-page-does-not-freeze.md](./06-page-does-not-freeze.md) | Not started |
| 7 | Fewer engine calls, CAP-4 step 6 | [07-cap4-step6-engine-bundle.md](./07-cap4-step6-engine-bundle.md) | Engine only; **do not apply** without owner OK |
| 8 | Branch cleanup leftovers | [08-branch-cleanup-leftovers.md](./08-branch-cleanup-leftovers.md) | Hygiene #545 merged; three ports + two blocked remotes |
| 9 | Batches waiting (engine / mesh / owner / lower) | [09-batches-waiting.md](./09-batches-waiting.md) | Includes #551 A/B and parking live-confirm |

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
