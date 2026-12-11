# Handoff: Ground mesh step 8 — street ribbons and surroundings

**OWNERSHIP (2026-12-11 afternoon CT): the owner's other Claude session owns this work.** A Cursor
worker must **not** pick up this handoff. Do **not** treat `cursor/ground-mesh-step8-streets-9dd7`
(or open PR #552 on that branch) as the plan of record — the owner session has its own step 8 branch
in progress.

This file remains as context for coordinators and for whoever continues after the owner session lands
its work. It is not a kickoff for Cursor.

Read `CLAUDE.md`, then `docs/handoff/2026-12-10/ground-mesh/build-plan.md` §5 step 8, then this file.
Priority: the grading plan is the basis; the 3D ground must be that plan.

## Goal and max-units rule

Build the off-parcel and public-street part of the one-mesh ground: inferred streets, mapped road ribbons and verges,
frontage apron bands — heights from the grading plan (rule 1 in the build plan), not lifted sheets. Delete the old
`put()` road/contact path for graded plans once the mesh covers them. This does not change home counts; it must not
introduce grading that would force dropping lots or homes. If a grading defect shows up (trench, double curb, mound that
is not in the plan), fix the plan or list it in `stats.steps` — never blend it away.

## What the owner session owns (do not start on Cursor)

| Area | Notes |
|---|---|
| Ground mesh **step 8** | Street ribbons, surroundings, public-street tie; own branch (not the Cursor `…-9dd7` name as plan of record) |
| **Street subdivisions** | Designed-street / subdivision ground path that still sits on the old ground after step 7 |
| **Street-hill clip** | Diagnosis at `docs/audit/2026-12-11/street-hill.md` (also referenced from engine handoff #551) |
| **Mt View court** | Court standing over its street with nothing drawn — owner ruling or court-plane fix |
| **1011 21st Ave N (fid 487850)** | Home count, parking, and ground (off-parcel street / mound) together |
| **3D toolbar** | Owner session |
| **Garage display** | Owner session |

## Current state

| What | State |
|---|---|
| Steps 1–5 | Merged: PRs #505, #506, #508 (**verified**) |
| Step 6 + 6b | Merged: #527, #539 (**verified**) |
| Step 7 | Merged #544: mesh on by default for `gradeSite` plans; designed-street plans stay on old ground until their step (**verified**) |
| Step 8 | **In progress on the owner session's branch.** Cursor branch `cursor/ground-mesh-step8-streets-9dd7` / PR #552 exists but is **not** the plan of record (**ownership ruling**) |
| Ledger | GRD-1 stage B / GP-9: step 7 recorded; remaining public-street flicker → step 8 |

## Related: live engine changes A and B (issue / PR #551)

PR [#551](https://github.com/emruss3/Optimizer/pull/551) records two **unapplied**, off-by-default live engine
changes (full text in `docs/handoff/2026-12-11/engine/HANDOFF.md` on that PR):

- **A.** Garage budget without a negative line (`fn_plan_proforma`).
- **B.** Census street centre lines and rail lines for the planner (`fn_planner_neighbors`), so the 3D paves only
  mapped streets.

**Waiting on the owner's yes.** Apply with **one session only** (live Small DB; engine procedure: drift check,
anchors, parameter off by default, browser-path test, record release). Never read, print or store a key. Cursor
must not apply A or B.

## Related: parking snapshot and parking-count fixes — confirm together on live

| Piece | State |
|---|---|
| PR [#507](https://github.com/emruss3/Optimizer/pull/507) parking snapshot / keep drafter's lot when shorter | **Merged** to `main` |
| PARK-1 compact UZO redraw | Engine live via #546; not yet seen on live site (ledger) |
| Parking-count / reach fixes in flight | e.g. open PR [#548](https://github.com/emruss3/Optimizer/pull/548) (reach check: parking row in a hole of the drive) |

**Live look must confirm #507's snapshot behavior together with the parking-count fixes** (NUM-9 / PARK-1 /
reach), one parcel at a time — do not call parking Done from one without the other.

## Exact files and anchors (for the owner session; Cursor: do not edit)

Paths under `src/features/site-plan/` unless noted.

| File | Why |
|---|---|
| `render3d/groundRegions.ts` | Regions for inferred streets, mapped ribbons, verges, frontage aprons |
| `render3d/groundMesh.ts` | Mesh lines / finishes; height rule 1 |
| `render3d/siteScene.ts` | `streetSurface`; inferred strips; surroundings ribbons; `put()` road/contact; `GROUND_DATUM_M` |
| `render3d/streetDetails.ts` | Seat mapped-street curb and walk solids on `mesh.heightAt` |
| `docs/SITE_AUDIT_LEDGER.md` | GRD-1 / GP-9 / 3D-1 / GRD-12 |
| Designs | `docs/handoff/2026-12-10/ground-mesh/build-plan.md` step 8 |

## How to measure (owner session)

```bash
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh step8-before
REPO=$(pwd) docs/audit/2026-12-10/grade-harness/run_measure.sh step8-after
```

Step 8 gates: build-plan T5 on `mf553602`; T4 `drive / drive[streets]`; T9 `graded-walk / streets` = 0; T11 at
2400 W Heiman under 200,000 triangles; holes 0. PR checks: `build-test`, `fixture-gate`, report **`solver-floors`**.

## Live-check steps (one parcel at a time; after owner merge)

1. Production stamp moved.
2. **1011 21st Ave N (487850):** home count, parking, and ground (street / mound) in one look.
3. **1023 21st Ave N (553602):** one frontage (walk → curb → street).
4. **5525 Mt View Rd:** court vs street.
5. Parking: #507 snapshot + in-flight count/reach fixes together (see above).

## Serialization

- Owner session only for step 8 and the 1011 / Mt View / toolbar / garage-display scope above.
- Engine A/B: one apply session after Eric's yes.
- No parallel live plan generation.

## What Cursor must not touch

- This entire handoff's implementation.
- Creating or advancing `cursor/ground-mesh-step8-streets-9dd7` as if it owned the topic.
- Applying engine A/B from #551.
- Keys / secrets.

## Open decisions for Eric

1. Yes/no to apply engine **A** and **B** (#551) — one session.
2. Mt View court ruling vs court-plane fix (if not settled in the owner step 8 branch).
3. Whether Cursor PR #552 should be closed as superseded once the owner branch is the record.

## Verified vs inferred

| Claim | |
|---|---|
| Steps 1–7 merged | Verified |
| Owner session owns step 8 + listed siblings; Cursor must not pick up 01 | **Ownership ruling** (this update) |
| `cursor/…-9dd7` / #552 not plan of record | **Ownership ruling** |
| #551 A/B unapplied, need owner yes | Verified from #551 body |
| #507 merged; #548 open | Verified `gh` |
| Owner session's exact branch name | **Not verified here** — ask that session / Eric |
