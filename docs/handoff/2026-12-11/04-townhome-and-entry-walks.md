# Handoff: Townhome front walks and entry walks (Batches 22–23)

CURSOR_SCOPE Batches 22–23: GRD-6 (= TH-1 = 3D-4), 3D-5 (finish/width now), SPD-9, GRD-8 (search fallback).
Read `CLAUDE.md` and those briefs.

## Goal and max-units rule

Every townhome door and every apartment entry that can connect must reach hard paving on a walk that is in the
**grading plan**, not a floating architecture stub. Do not drop homes or rotate garages off drives to dodge a walk.
Engine half (mews walk emission, entrance move when ramp cannot fit) is owner/engine — app must still refuse walks
through buildings and aim stoops at real pavement.

## Current state (verified)

| ID | Ledger | Blocker notes |
|---|---|---|
| GRD-6 | Not started | Live 12-10: 0 of 9 south-row doors on 451 Ponder reach a walk |
| 3D-5 | Not started | Finish/width of garage aprons in the alley can start now; height part after mesh step 7 |
| SPD-9 | Not started (SPD-5 to 10 bucket) | Entry search eats grading time at 451 Ponder (~9,989 ms T10) |
| GRD-8 | Not started | 7 of 7 MF entries blocked; timeout returns nothing usable |

**Mesh step 7 is on `main` (#544)** — CURSOR_SCOPE "wiring into the ground waits for mesh step 7" is **unblocked** for
app wiring that does not fight the mesh agent. Still **do not** edit mesh-owned ground drawing in `siteScene` /
`walkGrading` / `streetDetails` without coordinating; put walks in **plan data** (`MassingData.walks`) so grade carries
them.

No branch/PR for this batch at write time. Suggested: `cursor/townhome-entry-walks-b4cc` — one PR for the batch, or
split GRD-6 app vs SPD-9/GRD-8 search if needed, but **one topic ownership**.

## Exact files and anchors

### Townhome front walks (GRD-6)

| File | Role |
|---|---|
| `ui/architecture/town.ts` | `entry()` (~37); `TOWN_WALK_MAX_M` (~34); floating stub (~52–62) |
| `ui/massingData.ts` | `pavement` targets (~422–424) — add walks + frontage sidewalk |
| `ui/architecture/house.ts` | `reachOf` (~83) |
| `ui/architecture/index.ts` | `rowHome` (~62) |
| New: `ui/architecture/townWalk.test.ts` | Row facing a green |

**Do not** draw only in the architecture kit. **Do not** edit `walkGrading.ts` / `streetDetails.ts` for this.

### Entry walks (SPD-9 + GRD-8 search)

| File | Role |
|---|---|
| `render3d/entryWalk.ts` | `ENTRY_WALK_BUDGET_MS` (~134); `designEntryWalking` (~171); timeout fails hard (~209, ~268) |
| Caller `terrain.ts` ~1548 | **Do not edit the caller** (mesh ownership) |

**Fix:** count setup against budget; lazy `wideFree`; on timeout return best partial route, not only "Not evaluated".
Perimeter fallback in `siteScene` waits on mesh session.

### 3D-5 now part

Garage apron finish and width in the alley — see CURSOR_SCOPE 3D-5 brief; height later.

## How to measure

```bash
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh walks-before th667574 p659512 p659461 mf660125
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh walks-after  th667574 p659512 p659461 mf660125
```

Gates:

- T7 `th667574`: front walks end on hard surface **28/28** (was 4); crosses building **0** (was 4).
- T7 MF entries with a graded walk **&gt; 0** on `p659461`, `p659512`, `mf660125`.
- T10 grading at 451 Ponder **below 9,989 ms**; T7 connected entries same or better on all eight plans.
- Unit tests: town row facing green; 1 ms budget returns a named partial route.

PR: `build-test`, `fixture-gate`, report `solver-floors`.

## Live-check steps

1. **451 Ponder Pl (659512)** townhome layout: every south-row door has a walk joined to pavement (aerial).
2. Same parcel apartment layout: Grading "connected" entries &gt; 0.
3. **2622 W Heiman (667574)** if open: walks reach frontage/drive, no through-building paths.

## Serialization

App fixtures + harness only until live look. Engine mews walk / entrance move: **do not apply**. Owner decision 4
(scope) covers who owns townhome engine mews work.

## What not to touch

- Mesh ground internals except importing heights.
- Garage parking redraw (PARK-1).
- Dropping `skippedWalk` perimeter behavior without mesh agreement.

## Open decisions for Eric

1. Scope decision **4**: who fixes townhome mews walk on the engine (blocks GRD-6 engine half).
2. Entrance relocation when ramp cannot fit (GRD-8 engine).

## Verified vs inferred

| Step 7 on main; GRD-6/8 Not started | Verified ledger + PRs |
| Line numbers | Inferred from CURSOR_SCOPE |
