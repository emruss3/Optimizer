# Handoff: Batches waiting on engine, ground mesh, or owner decisions

Index for a cold session. Details live in `docs/handoff/2026-12-10/CURSOR_SCOPE.md` (batches + §4 owner decisions)
and `docs/SITE_AUDIT_LEDGER.md`. Do not start blocked work; list what each waits on in your report.

## Goal and max-units rule

Keep the queue honest: nothing here may cap homes by preference, merge past a red `solver-floors`, or apply engine SQL
without the owner. When a blocker lifts, fix the lower of disagreeing counts upward.

## Snapshot (verified 2026-12-11; ownership update afternoon CT)

- Ground mesh steps **1–7 on `main`**; step **8** is owned by the **owner's other session** (not Cursor). See
  `01-ground-mesh-step8-streets.md` — Cursor must not pick it up; `cursor/ground-mesh-step8-streets-9dd7` is not the
  plan of record.
- CAP-4 steps **1–5** app work landed; step **6** engine → `07-cap4-step6-engine-bundle.md`.
- Ports from 12-10 patches: on `main` (worker rules). Scope "waits on a port" notes are stale for those four.
- Live engine **A** / **B** in [#551](https://github.com/emruss3/Optimizer/pull/551): wait on owner's yes; **one
  session only** to apply.
- Parking: [#507](https://github.com/emruss3/Optimizer/pull/507) (snapshot) **merged**; parking-count / reach fixes
  still in flight (e.g. [#548](https://github.com/emruss3/Optimizer/pull/548)) — **confirm together on live**.

---

## A. Waiting on the engine (owner or engine session only)

| Item | Needs | App status |
|---|---|---|
| Engine handoff A (#551) | Garage budget without a negative line (`fn_plan_proforma`) | Written, **unapplied**, off by default — **owner yes**; one apply session |
| Engine handoff B (#551) | Mapped census street / rail lines (`fn_planner_neighbors`) | Written, **unapplied**, off by default — **owner yes**; one apply session |
| CAP-4 step 6 | Bundled light-lookup RPC + flag | Not started — **do not apply** without OK |
| CAP-2 stored plans | Store + refresh | Not started |
| CAP-6 job queue | Jobs table + workers | Not started |
| MAX-1 / PROC-2 floors | Timeout robustness; homes floor | Reporting merged; engine timeouts still possible |
| MAX-6 / MF-3 rework call | `rework_to_fit: {pending}` + `engine-long` allow-list | App warning merged; call not built |
| MF-1 / MF-2 engine halves | Squaring / per-floor schedule return | App parts merged |
| MF-4 engine per-arm counts | Engine | App garage layout Done on live |
| MF-7 surface over-park | Engine | Other session |
| LIVE-2 468 Ponder routes | Engine | Other session |
| LIVE-3 switch on | Owner turns `sale_price_by_product.on` | App `home_mix` merged (#519); switch **off** |
| LIVE-4 / GP-2 basement on Grading tab | App half of excavation display | Engine garage cost **on** (#547); GP-2 Investigating |
| LIVE-7 land price | Owner land rule then engine | Owner decision 13 |
| GRD-6 / GRD-8 engine halves | Mews walks; move entrance | App can proceed partially |
| NEW-2 engine access | Street access for 550510 | App notice moved; reading still wrong |
| NUM-10(c) stormwater fee | Engine accepts `impervious_sf` | App sends quantity; engine still flags missing |
| PARK-1 follow-ups | 669448 / timeouts; live confirm with #507 + count fixes | Engine #546 landed; not seen on live |

Cursor: write app halves only when the brief says so; never apply SQL from Cursor without the engine procedure.
Do **not** apply #551 A/B without Eric's yes.

---

## B. Waiting on ground mesh

| After step | Items (CURSOR_SCOPE Batch 39+) |
|---|---|
| Step 7 (done on main) | SPD-5 step 2; GRD-5 re-measure; 3D-5 height; GP-8 step 2 |
| Step 8 (**owner session**) | Street ribbons; street subdivisions; street-hill clip; Mt View court; 1011 21st; 3D toolbar; garage display; then GRD-12 / 3D-6; 3D-1; SPD-7/8 deletion path |
| Step 9 | GRD-14 duplicate sheets gate |
| Step 10 (optional) | SPD-3 stage B worker; tighter lawn |
| `terrain.ts` free | GRD-10 plan part; GRD-11 grade; GRD-13 walls between houses; GP-5 plan part; SPD-6 wall scan |

**Cursor must not edit mesh step 8 files** while the owner session owns them. Capture Osage into the harness when
that session needs it.

---

## C. Owner decisions called out in the assignment (3, 8, 12) and neighbors

From CURSOR_SCOPE §4 (numbers are the decision table IDs):

| # | Decision | Blocks |
|---|---|---|
| **3** | Single-family product (lot widths / new front-load designs) | SF-4; helps SF-8. Note: a different "decision 3" line in §4 also says the **pro forma home count is already settled** (max out, price what is drawn) — do not re-litigate NUM-1 policy |
| **8** | Turn on `sale_price_by_product.on` (`dense_then_widen` still open in RELEASES) | LIVE-3 on live; SF-5 auto mix uses price |
| **12** | Exit travel-distance limit (250 ft vs other; `apartmentCore.ts` has 125 ft elsewhere) | MF-6 |
| 1 | Sidewalk grade 5% vs 8.33% ramps | GRD-11 |
| 2 | Walk level on steep streets | GRD-10 plan part |
| 4 | Who owns surface parking + townhome mews engine work | MF-7, LIVE-2, GRD-6 engine |
| 5 / 6 | DB size Large; research off production | CAP-8, CAP-7 |
| 7 | CAP-5 quiet window | Load test run |
| 9 | Garage cost switch — **done on** 12-11 (LIVE-4) | Was blocking; verify any remaining app UI |
| 10 | `solver-floors` required check; raise 488278 floor | MAX-1, PROC-2 |
| 11 | Market parking outside overlay / frontage drafter | MAX-2 remnants |
| 13–17 | Land price; TH library; stock Apply; reload; ledger bookkeeping | LIVE-7, TH-4, SF-11, UI-2 |

**Branch cleanup owner gates** (also in `08-…`): migration-parity remote; greenway/commercial-truth remote.

---

## D. Lower-priority batches (can start when unblocked / idle)

From CURSOR_SCOPE §3 — not the owner's ground-mesh priority:

| Batch | Contents |
|---|---|
| 15 | GP-7 / 3D-7 after grade-once |
| 16 | LIVE-5 remainder (parking/built-area zeros; "not evaluated") |
| 26–29 | Homes-panel follow-ons, SF-8 fill, UI-1/2 screen share & state |
| 30–33 | After switches/decisions: SF-5, SF-4, MF-6, MF-9/10 |
| 34–37 | UI-4 hedges; Look materials (after mesh 7–8); SPD-10 bundle/trees; NUM-8 manual edit; CAP-5 script |
| 38 | App halves for CAP-2/6 and CAP-4 step 6 **after** engine |

Also still open on ledger without a batch number focus: NUM-8, NUM-13, CAP-3 Bowfield abort reopen, LIVE-1 Mt View
sentence, MF-5 live look, etc. Prefer ledger + brief over inventing scope.

---

## How a session should pick work

1. If Eric assigns a batch ID — do only that; one branch/PR.
2. If "anything unblocked" — prefer Batch 21–25 (handoffs 03–06) or cleanup ports (08), not engine apply.
3. Before branching: `gh pr list`, `git branch -r 'origin/cursor/*'`, reuse an existing topic branch.

## Serialization / what not to touch

- Live DB: one automated run at a time; no parallel plan generation.
- No keys. No silent merge. Report `solver-floors` on every PR.
- Do not start Batch 39 mesh-dependent items until the named step is on `main` and measured.

## Open decisions for Eric (short list)

1. Yes/no to apply engine **A** and **B** ([#551](https://github.com/emruss3/Optimizer/pull/551)) — one session only.
2. Decisions **3 / 8 / 12** above (products; sale-comps switch; exit travel limit).
3. Cleanup blocked remotes (migrations; commercial plate).
4. CAP-4 step 6 / CAP-8 / CAP-5 window.
5. Priority among Batch 21–25, NUM-1 PR, and waiting on the owner step 8 session (Cursor must not take 01).
6. Close or supersede Cursor PR #552 once the owner step 8 branch is the record.

## Verified vs inferred

| Main tip, mesh through step 7, CAP-4 1–5, open decisions table text | Verified from repo docs + git/gh |
| "Lower priority" ordering | From CURSOR_SCOPE; not a new owner ranking |
| LIVE-4 switch on | Verified PR #547 merged |
