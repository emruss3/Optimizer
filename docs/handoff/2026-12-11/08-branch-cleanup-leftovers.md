# Handoff: Branch cleanup leftovers

Read `CLAUDE.md` (one branch / one PR), project store
`/cursor/stores/bc-6e9a1b3e-9468-4ff7-aa21-470bf19ed0fa/internal/branch-cleanup-inventory.md` and
`branch-cleanup-progress.md`.

## Goal and max-units rule

Clear stale `cursor/*` remotes without merging wholesale stacks that rewrite today's planner or lower honesty /
unit counts. Port only small, proven deltas onto current `main`. Anything that could force commercial→MF or change
live flags waits on Eric.

## Current state (verified 2026-12-11 ~11:50 AM CT)

`origin/main` at inventory time was `1d79fa53`; at this handoff tip is **`4561c6d`** (includes #545–#547).

### Done since inventory

| Item | Evidence |
|---|---|
| Six superseded/landed remotes deleted | `branch-cleanup-progress.md` |
| Workflow hygiene rules | **PR #545 merged** (`cursor/branch-hygiene-rules-aeeb`) — text now in `CLAUDE.md` |

### Remote `cursor/*` still present (verified `git branch -r`)

| Branch | Classification | Action |
|---|---|---|
| `cursor/fix-mapbox-token-warning-784b` | Still useful (small) | **Port** multi-name Mapbox token + DEV-only quieter warn onto main; then delete remote. Old PR #106 closed |
| `cursor/fix-parcel-408571-667574-battery-failures-deec` | Mixed | **Port CRS strip only** in `seedTo3857`. **Do not** port force-`multi_family` for commercial-only. Old PR #107 closed |
| `cursor/delete-legacy-planner-variants-6915` | Still useful | **Port** dead-code delete (`SetbackOverlay`, `scorePad`, `useMouseHandlers`, `site-planner/types`, `store/sitePlan` + `DebugSelection` if sole importer). Old PR #103 closed |
| `cursor/db-migration-parity-commercial-typology-rezone-gate-035b` | **Blocked** | Leave remote. Do not merge or apply SQL. Owner decision |
| `cursor/p0-greenway-and-commercial-truth-f6ab` | **Blocked** | Leave remote. Commercial plate / honesty — product decision; wholesale merge undoes current SiteWorkspace |
| `cursor/price-drawn-homes-03da` | Active product work (NUM-1) | **Not** cleanup — see `02-price-what-is-drawn-num1.md` |

### Open app PRs at write time

Only Codex #484 and #487 — unrelated to cleanup ports.

## Exact files for the three ports (from inventory)

1. **Mapbox:** `src/lib/mapbox.ts` (main still only `VITE_MAPBOX_TOKEN` + `console.warn`).
2. **CRS strip:** wherever `seedTo3857` lives (inventory: still spreads `crs` through on main).
3. **Legacy delete:** files listed above; confirm no importers with ripgrep before delete.

One focused PR **per** port (or one PR with three clear commits if coordinator prefers — default **one port = one
branch/PR**). Suggested names:

- `cursor/port-mapbox-token-warn-b4cc`
- `cursor/port-crs-strip-seedto3857-b4cc`
- `cursor/port-legacy-planner-delete-b4cc`

After each merges: confirm `origin/main` has the tip, production stamp moved (or say it has not), delete the **original**
stale remote when covered.

## How to measure

```bash
npx vitest run   # suites that touch mapbox / seed / deleted imports
npx tsc --noEmit -p tsconfig.app.json
# PR: build-test, fixture-gate, report solver-floors
```

No grade harness. No live plan generation for ports.

## Live-check steps

Mapbox: open live map/satellite without a console warn spam in production (DEV-only info). CRS: no user-visible live
check required beyond CI. Legacy delete: planner still opens 2400 W Heiman / 1023 21st.

## Serialization

Do not delete blocked remotes. Do not apply migration SQL. Do not merge `p0-greenway…` wholesale.

## What not to touch

- Live `training.ai_config` / production migrations.
- Force commercial → multifamily compile.
- Meharry Option 20 / Mt View original lanes (decision gate in inventory).

## Open decisions for Eric (the two waiting branches)

1. **`db-migration-parity-…`:** keep as historical SQL only in repo (never re-apply), or delete remote and drop?
2. **`p0-greenway-and-commercial-truth-f6ab`:** which commercial-plate behaviors to rebuild on current main (and any
   unit-count implications), vs abandon the branch?

## Verified vs inferred

| Remote list and #545 merged | Verified |
| Inventory classifications | Verified from store inventory (subagent `bc-3fda56be-…`); re-check `git cherry` before delete |
| Progress file still listed #545 "CI in progress" | **Stale** relative to merge — trust `gh pr view 545` |
