# Handoff: Price what is drawn (NUM-1)

For a fresh Claude Code session. Read `CLAUDE.md`, CURSOR_SCOPE NUM-1 brief, then this file.

## Goal and max-units rule

The pro forma must price the homes the plan **draws**, not a resized mix above the drawing, and never a fit-study
count below it. Send `metrics.unit_mix_drawn` only when the drawn count is at least the engine's maximum for that plan.
When drawn is lower, leave the mix off and name the gap (what limits it, how many homes it costs). Do not price 78 of
310. Do not keep financing 349 while the sheet shows 310.

Owner settled (scope decision on pro forma count, 12-10): raise the plan to the maximum, then price what is drawn.

## Current state (verified 2026-12-11 ~11:50 AM CT)

| What | State |
|---|---|
| Engine hold for drawn mix | Live / inert: release `mf_unit_mix_hold_drawn` (HANDOFF 12-10). Nothing on `main` sends it yet |
| MAX-2 | Engine on; app limits line merged (#518). Live 553602 draws **349** |
| MAX-3 | Merged (#537); live: header/Concept fit show **349**; plates still draw **305** — fit gap labeled, count not lowered |
| App NUM-1 | **Built** on branch `cursor/price-drawn-homes-03da` tip `10094cc4` — **1 commit ahead of `origin/main`**, 1 behind (needs rebase onto `4561c6d`) |
| Open PR | **None** (`gh pr list --head cursor/price-drawn-homes-03da` empty). Open one from this branch; do not open a second |
| Ledger on `main` | Still says "nothing sends it yet" — branch updates the row to Built |

**Branch already changes (verified `git show`):**

- `api/planFinancials.ts` — send `unit_mix_drawn` only when mix accounts for every drawn home and count ≥ max from
  `countLimits.homes` (or higher of last answer `unit_program.units` / `units_engine` when no limit line).
- `SiteWorkspace.tsx` — pass drawn mix through the sheet path.
- `ui/FinancialsPanel.tsx` — banner for the gap.
- `api/planFinancials.test.ts` — gate tests.
- Ledger NUM-1 row text.

**Do not** use `units_at_max` / header legal max (429 on 553602) as the gate — that sits above building-area limit and
would refuse to price the 349 the plan draws (stated in the branch ledger text).

## Exact files and anchors (re-find after rebase)

| File | Notes |
|---|---|
| `src/features/site-plan/api/planFinancials.ts` | `financialsPlan()` (~158 on main); MF branch must carry `metrics.unit_mix_drawn` |
| `src/features/site-plan/SiteWorkspace.tsx` | `financialsDrawnMix` (~4815); sheet / impact path (~5007); FinancialsPanel props (~7504) |
| `src/features/site-plan/ui/unitMixReconcile.ts` | Source of drawn mix |
| `src/features/site-plan/ui/FinancialsPanel.tsx` | Gap banner |
| `src/features/site-plan/tieout/apartments.tieout.test.ts` | NUM-1 known gap (310 vs 349 financed) → turn into a tie when a 349 fixture exists |
| `docs/SITE_AUDIT_LEDGER.md` | NUM-1 |

## How to measure

```bash
npx vitest run src/features/site-plan/api/planFinancials.test.ts
npx vitest run src/features/site-plan/tieout/apartments.tieout.test.ts
npx tsc --noEmit -p tsconfig.app.json   # no new errors in touched files
```

PR checks: `build-test`, `fixture-gate`, report **`solver-floors`**. Homes floors must not drop.

## Live-check steps (after merge; one parcel)

1. Open **1023 21st Ave N (553602)** signed out. Header units, Financials banner, workbook `08 Rent Roll Audit`:
   **one** home count (expect **349** on the redrawn plan). Banner must not say "draws 310; finances 349".
2. Confirm plates/fit still report the shortfall in words without lowering the priced count (MAX-3).
3. Optional: 2700 Charlotte Ave (558613) if a current plan is available — audit had 454 drawn / 515 financed.

## Serialization

- Reuse **`cursor/price-drawn-homes-03da`** only. Rebase onto `origin/main`, push, open **one** PR.
- No engine apply. No live generation beyond the post-merge live look (coordinate with live-looks worker).
- Do not race other `SiteWorkspace.tsx` editors — rebase last.

## What not to touch

- Engine switches / Postgres.
- Lowering priced homes to the plate fit (305).
- Sending mix when drawn &lt; max.
- Ground mesh files.

## Open decisions for Eric

1. Refresh the apartment fixture from a live **349** plan so NUM-12 can tie mix/homes (today the stored 310 fixture
   correctly sends no mix and still records 349 financed — known gap).
2. Confirm live stamp after merge before calling NUM-1 Done.

## Verified vs inferred

| Claim | |
|---|---|
| Branch tip, diff stat, no PR | Verified |
| Gate rule in branch ledger text | Verified from commit message / ledger hunk |
| Live 349 still on production for 553602 | Verified earlier in ledger MAX-3 look; **not re-opened** this session |
