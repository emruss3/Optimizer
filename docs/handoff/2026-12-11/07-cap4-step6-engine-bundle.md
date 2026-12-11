# Handoff: Fewer engine calls per parcel open — CAP-4 step 6

**Engine work. Needs owner OK. New Postgres function. Do not apply.**

Read `CLAUDE.md`, capacity strategy Phase 1.3, CURSOR_SCOPE CAP-4 step 6 / Batch 38 item 61.

## Goal and max-units rule

Bundle light lookups into one RPC so a parcel open moves toward ≤6 calls to first plan — without dropping any lookup
that feeds the unit cap, envelope, or parking requirement. A missing answer must never lower the home count; fall back
to the separate calls if the bundle is absent (same pattern as `engineGate` for a missing `fn_engine_call`).

## Current state (verified)

| Step | State |
|---|---|
| 1 Signed-out session guards | **Done** on live (build `7864e30`); LIVE-12 |
| 2–5 Money calls, share in-flight, Financials-only, retry trim | **Merged** (`57aed24`, PR #535); live look recorded; not fully **Done** (553450 still one `fn_mf_money` on the sheet before Schemes) |
| 6 Bundled light-lookup function | **Not started** — engine |

No app PR should invent the SQL. No Cursor agent applies to production without the owner's engine procedure.

## What the engine must provide (proposal only until OK)

One function (name TBD; strategy: parcel + rules + frontage + buildability + permitted uses + unit caps + neighbours),
behind a **parameter / flag**, returning the union of today's answers for:

| Today's call | App file (approx) |
|---|---|
| `fn_parcel_frontage` | `api/parcelFrontage.ts` |
| `fn_parcel_buildability` | `api/parcelBuildability.ts` |
| `fn_resolve_permitted_uses` | `api/designContext.ts`, `services/hbuAnalysis.ts` |
| `fn_zoning_unit_caps_app` | `api/zoningCaps.ts` |
| `fn_rules_for_parcel` | `api/heightLimit.ts` |
| `fn_planner_neighbors` | `api/neighbors.ts` |
| `fn_parcel_topo` | `api/parcelTopo.ts` |

Follow existing engine procedure (HANDOFF / CLAUDE.md): drift check before/after; DO block with anchors; parameter off
by default; test through browser path; record release. **Never read/print/store a key.**

## App half (only after function exists and owner turns flag path on)

CURSOR_SCOPE Batch 38 item 61: replace separate calls behind a flag; fall back if missing. Suggested later branch:
`cursor/cap4-step6-light-bundle-b4cc` — **not** now.

## How to measure

- Engine: anon PostgREST before/after md5 / field equality on a fixed parcel set; `solver-floors` unchanged or better.
- App (later): vitest that one bundle call replaces N; live open 553602 / 550510 call count toward 6.
- Capacity strategy Phase 1 measure still needs CAP-5 quiet window (owner decision 7).

## Live-check steps

None until applied. After release + app flag: signed-out open of 2600 W Heiman (553450) and 2400 W Heiman — count
requests; confirm unit cap / 110 homes / 43 lots unchanged.

## Serialization

**One engine change at a time** on the live Small DB. No parallel agents generating plans. Do not combine with CAP-2 /
CAP-6 / other releases in one apply.

## What not to touch / do not apply

- Do **not** write migration files into an apply PR without owner OK.
- Do **not** turn the flag on in production from a Cursor session.
- Do **not** drop lookups to shrink the call list.
- Do **not** raise `engine_gate.slots` here (CAP-8).

## Open decisions for Eric

1. **Approve** design of the bundled function (name, payload, grants, flag key).
2. Who applies (owner vs engine session) and release tag naming.
3. Whether CAP-8 (Large DB) should precede measuring "6 calls" under load.
4. CAP-5 quiet window (decision 7) for final call-count proof.

## Verified vs inferred

| Steps 1–5 status from ledger | Verified |
| Exact SQL shape | **Not written** — inferred from strategy + CURSOR_SCOPE only |
| "Do not apply" | Explicit assignment constraint |
