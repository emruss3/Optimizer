# Handoff: One length, one view (Batch 21)

CURSOR_SCOPE Batch 21: LIVE-8, LIVE-10, 3D-9. Read `CLAUDE.md` and the Part 2 briefs for those IDs.

## Goal and max-units rule

One physical length and one visual story per fact. A one-lot plan must not show three driveway/service lengths. The
Schedule tab must list lots/homes. Street / Front entry / parking-pad views must not put the camera inside a home or
across a pond. Never drop lots to "fix" a length. If access length limits buildable area, say so and how many homes
it costs.

## Current state (verified)

| ID | Ledger | Branch / PR |
|---|---|---|
| LIVE-8 | Not started | None |
| LIVE-10 | Not started | None |
| 3D-9 | Not started (under 3D-6 to 3D-10) | None |

Suggested branch: `cursor/one-length-one-view-b4cc` (or your agent suffix). Search first; open one PR covering the batch
or one PR per ID if diffs are unrelated — prefer **one PR for the batch** per coordinator practice.

## Exact files and anchors (CURSOR_SCOPE; re-grep)

### LIVE-8 — one driveway / service length (0 Martingale Dr, fid 680719)

| File | Role |
|---|---|
| `api/sfV1Plan.ts` | Drawn `driveway` element (~960) |
| `render3d/utilitiesPlan.ts` | `onExisting` / `service()` (~278); `MAX_SERVICE_FT` (~35) — services follow nearest street point, not the drive |
| `render3d/gradingReport.ts` | Drive lengths |
| Inspector / engine notes | "626-ft driveway" text not found in `src/` — likely engine note; show plan length and flag conflict |

**Fix:** for one-lot plans, services and grading use the drawn driveway to the street it meets.

### LIVE-10 — Schedule tab + same-address search

| File | Role |
|---|---|
| `ui/TabulationPanel.tsx` | Returns null without apartment mix (~168) |
| `SiteWorkspace.tsx` | Dock tabulation (~7220) |
| `src/lib/parcelSearch.ts` | `searchParcels` / `ParcelHit` |
| `ParcelSearchBox.tsx`, `CommandPalette.tsx` | UI |

**Fix:** lot schedule for SF/TH from sheet + `housePricingTakeoff()`; search rows show acres (largest first). Acres via
read-only `parcels` select when session allows — **no new grants**. Engine acres on `find_planner_parcels` is
owner/engine only.

### 3D-9 — street view / Front entry / parking pad

| File | Role |
|---|---|
| `render3d/RenderView.tsx` | View modes / Front entry note |
| Related camera / orbit helpers | Keep camera outside homes; pad not across pond |

Read the full 3D-9 brief in CURSOR_SCOPE before editing (line numbers drift).

## How to measure

```bash
npx vitest run src/features/site-plan/ui/TabulationPanel.test.ts   # add if missing
# LIVE-8: fixture test — service length ≈ driveway length within a few feet
npx tsc --noEmit -p tsconfig.app.json
```

No grade harness required unless you touch grading geometry. PR: `build-test`, `fixture-gate`, report
`solver-floors`.

## Live-check steps (one at a time)

1. **0 Martingale Dr (680719):** Inspector, Grading, Utilities — one driveway/service length; cost follows it.
2. **2400 W Heiman (550510):** Schedule tab lists **43** lots; search "0 Martingale Dr" shows acres, 70.73 ac first.
3. **3D-9:** confirm on a named parcel from the brief (street view not inside a home; Front entry; pad not across pond).

## Serialization

App-only. No live DB writes. Do not generate Martingale fill (147 lots) against live without the live-looks slot.

## What not to touch

- Ground mesh / `terrain.ts` / `siteScene` ground.
- Engine access reading (NEW-2 engine half).
- MAX-5 header copy (already merged #518) except if you share files — rebase.

## Open decisions for Eric

None blocking LIVE-8/10 app work. If acres cannot be selected signed-out, show acres only when signed in (brief allows).

## Verified vs inferred

| Ledger Not started | Verified |
| File line numbers | Inferred from CURSOR_SCOPE — re-find |
