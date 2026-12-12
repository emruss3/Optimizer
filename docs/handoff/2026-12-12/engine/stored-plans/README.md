# CAP-2. Reuse completed apartment and townhome plans

**Proposal for the engine owner. No SQL has been applied.** Prepared against `a55fb871` on 2026-12-12. Keep the
proposed `training.ai_config` switch `stored_site_plans.on` off until versioning, access and the app checks below pass.
The app work in Batch 38 item 59 waits for the engine contract.

## Why and how to know it worked

The [capacity strategy](../../../../operations/capacity-strategy-2026-12-10.md) reports a 7.0 s average and
127 s worst multifamily solve on a two-core database. Reopening an unchanged plan should take under 2 s. Over 70% of
parcel opens should start no engine work.
Track solver starts through the last comparison, redraw and leveling pass. Count an open only once, even if it
launches several jobs. Report the CAP-4 light lookup count separately. A bundle hit alone cannot establish plan reuse.
Do not count a browser memory hit, a refused request or a busy reply as a successful engine store hit.

An exact, complete hit can skip the solver. An old release cannot safely predict the new maximum. At 1023 21st Ave N
the old 310-home answer would lose 39 of the 349 homes recorded after MAX-2. A version mismatch may show **Updating to
the current engine**, but must never restore that old count to the active plan, budget or export. The new engine must
still price and display the parked plan it can actually draw.

## Where to make the change

The file references below are anchors in this checkout. The engine owner must first capture current function definitions,
grants and release fingerprints, and stop on any drift. No production function fingerprint was available to Codex.

| Entry | Contract to preserve |
|---|---|
| `supabase/migrations/20261210120000_engine_gate.sql`, `public.fn_engine_call(text,jsonb)` | Read after the existing allow-list and parcel checks, before `gate := public.fn_engine_gate(p_fn)`. Apply the same argument validation, access checks and row visibility as the underlying wrapper **before** returning a hit. Keep every miss behind the existing gate. |
| `api/generateMfPlan.ts`, `generateMfSitePlanV2` | `fn_generate_mf_site_plan_v2_app` receives `p_ogc_fid`, `p_typology`, `p_seed`, `p_pins`, `p_parent`, `p_persist`, `p_context_id`. The browser defaults persistence to true. The gate defaults a missing persistence argument to false. Include the actual value. |
| `supabase/functions/engine-long/index.ts`, multifamily allow-list entry | A timeout can retry the same function directly with `p_persist=false`. This path already gates the solve. Share the wrapper’s eligible read/write logic here without taking a second slot. Never promote an unsaved retry to a saved candidate. The edge function checks the caller’s role. Unless the database path can also establish the viewer scope, bypass private entries. |
| `api/thV3Plan.ts`, `fetchThV3Plan` | `fn_generate_th_site_plan_v3_app` takes `p_ogc_fid` and `p_budget_ms` (normally 12000). `fn_generate_th_site_plan_v3_app_opt` also takes `p_params`. Keep these namespaces separate. Leave the older `fn_generate_th_site_plan` and all single-family paths unchanged. |

App paths are relative to `src/features/site-plan/`. Treat the current engine wrappers as the authority for permissions,
feedback, saved choices, final validation and side effects. The gate only dispatches. An early lookup there must call the
same authorization and key builder as the wrappers. Where this cannot be guaranteed, keep the original gated path.

## Identity and safe writes

1. Build the key on the server from the exact function, positive parcel ID, full canonical JSON arguments, immutable
   engine release, effective configuration version and parcel input version. Keep array order and every argument,
   including pins, parent, budget, context, overrides and persistence. Verify the stored inputs on a hash match.
   Never accept a caller-supplied version or hash. Bypass combined sites until every member version is covered.
2. Derive a visibility partition from the authenticated principal and current permissions. Anonymous sharing is safe
   only for proven public, read-only results. Never store a user’s feedback, candidate IDs or private context for
   another reader. Recheck authorization before each hit. Bypass private or unversioned dependencies.
3. The input version must change with geometry, zoning, overlays, access, terrain, feedback, selected designs and
   compiler inputs. Include effective switches even when a release number did not change. Recheck versions before
   publishing. Treat missing versions as misses. Measure context ID churn before projecting a hit rate.
4. The default apartment open in `SiteWorkspace.tsx` (`autoPlanMf`) may persist. Cache the shareable computation
   separately from the wrapper’s normal authorized candidate operation. On a hit perform that operation with the same
   ownership and idempotency guarantees. If this split is unavailable, bypass persistence requests and record their
   share as a blocker to the target. Never replay another candidate row or suppress a requested save.
5. Store only a final, valid, positive-home answer that passes the same checks as a fresh result. Exclude timeouts,
   errors, refusals, busy replies, first layouts still competing, `leveling.pending`, pending or skipped
   `rework_to_fit`, and incomplete townhome searches. Follow-up calls such as `fn_mf_level_site_app` must not populate
   the original key from an unverified browser-supplied plan. Store only server-verified final results.
6. On a miss take the normal gate and recheck the key before solving. If multiple slots ever exist, coalesce matching
   misses with a transaction-scoped per-key lock and return the existing busy response to other callers. Publish in
   the transaction that verifies the final result, after any required comparison. Do not overwrite a higher valid result with a lower result for the
   same key. If equivalent inputs can still yield different home counts, exclude that path pending a deterministic
   solve or a proven maximum. A fresh higher count invalidates a lower entry. Expire unreachable versions in small
   batches outside peak hours.

## When a plan is final

**Forced redraws (MAX-6).** Bypass reads and writes whenever the effective transaction setting
`mf.rework_force` is on. Check inside the apartment wrapper, including nested calls. The
[redraw function](../../../2026-12-11/engine/eng-rework-pending/proposal.sql) sets that override, then calls
`fn_generate_mf_site_plan_v2_app` with `p_persist=false`. Its ordinary arguments can match a timeout retry even
though the redraw has a different time budget. An ordinary hit must never suppress a requested redraw. Neither the
forced answer nor its subsequent leveling passes may populate the ordinary key. The MAX-6 app must enforce the target count,
validate the geometry and keep the original drawing if the redraw fails.

**Design comparisons.** The first wrapper call cannot establish the winner of a later comparison. When the app
would compare designs, the engine owner must verify completion on the server before publishing a reusable plan.
Tie the comparison outcome, chosen design revision and final validated drawing to the same input versions, model,
ranking rules and viewer scope. Record whether the original won or a replacement won. In either case store only
the winner, after rechecking all versions. A comparison that changed the selected design needs the resulting
version. If no authoritative completion record exists, leave the original flow in place. Do not accept a browser
claim that the comparison ended.

## SQL sketch for review only

This is a proposed private relation and an exact lookup predicate. The engine owner still needs to verify version
sources, authorization, comparison records and save behavior. No migration, new public RPC, table grant or
database change is included. Use a restricted internal owner for the store. Keep existing browser wrappers running with
the caller’s rights. Do not expose a raw read/write helper that accepts arbitrary plan bodies or viewer identities.

```sql
-- Proposal only. Scope, versions and args are derived inside the trusted engine path.
create table training.stored_site_plans (
  engine_fn text not null,
  parcel_id integer not null check (parcel_id > 0),
  viewer_scope text not null,
  release_id text not null,
  config_version text not null,
  data_version text not null,
  args_sha256 bytea not null,
  args jsonb not null,
  plan jsonb not null,
  homes integer not null check (homes > 0),
  solve_ms integer not null check (solve_ms >= 0),
  created_at timestamptz not null default now(),
  primary key (engine_fn, parcel_id, viewer_scope, release_id, config_version, data_version, args_sha256)
);
revoke all on training.stored_site_plans from public, anon, authenticated;
alter table training.stored_site_plans enable row level security;

-- Inside a permission-checked helper only, after the switch and eligibility checks.
select s.plan into v_plan
from training.stored_site_plans as s
where s.engine_fn = v_fn and s.parcel_id = v_fid and s.viewer_scope = v_scope
  and s.release_id = v_release and s.config_version = v_config and s.data_version = v_version
  and s.args_sha256 = pg_catalog.sha256(pg_catalog.convert_to(v_args::text, 'UTF8'))
  and s.args = v_args;
```

Preserve old responses byte for byte with the switch off. A missing flag or unavailable store follows the existing
solver path. A failed permission check remains a denial. The engine owner should pin the search path of any privileged
helper, revoke default execution, and verify access as each supported role before release. Disable the switch to roll
back reads and writes without deleting plans.

## Contract for the app after the engine lands

- Preserve the existing plan body for an exact hit. Record hit/miss and solve duration in server instrumentation or
  response headers, outside the plan. A second identical read must return the same plan. Leave old clients on ordinary
  synchronous responses unless they explicitly opt into refresh states.
- In `SiteWorkspace.tsx`, a default apartment answer without `ai_pick` can still start `fn_mf_ai_design`
  (`freshDefault`). The townhome path starts `fn_th_ai_design` once per parcel per session (`thAiAskedRef`).
  For opted-in clients, return the verified comparison outcome and winning revision alongside the exact hit,
  outside the plan body. Only a matching completed outcome may suppress the corresponding background call.
  Preserve the winner label and normal pricing and export checks. Missing or mismatched evidence leaves the
  existing comparison and placeholder behavior intact. A failed comparison never qualifies.
- For a release change, apply the maximum-homes rule in [CAP-2](../../../2026-12-10/CURSOR_SCOPE.md#cap-2-stored-plans-do-not-recompute-multifamily-and-townhome-plans-on-every-open)
  by showing only the updating state until a fresh result arrives. This narrows the earlier suggestion to display
  an older plan while refreshing. Once the refresh transport exists, the proposed opt-in response is
  `{"plan_store":{"state":"updating","request_id":"<opaque>","release":"<current>"}}`.
  It contains no stale plan. A matching request must either return the current validated plan or a terminal error.
  Reuse the authorized queue’s result lookup when available. Until then run a normal gated miss and send no
  `updating` response. Do not substitute a poll loop that repeatedly starts the solver.
- Handle that state **before** the existing plan mappers. In `ui/EngineWorkingBar.tsx` show “Updating to the current
  engine”. Keep pricing, save and export blocked for the pending request. In `SiteWorkspace.tsx` honor
  `stale()` for apartments and `planRequests.isCurrent` for townhomes. Discard late answers after edits, another
  parcel, another scheme or a newer run. On failure clear the bar, explain the failure and offer Retry.
- `api/thV3Plan.ts` already keeps completed drawings in `thCache` keyed only by parcel and parameters. Before enabling
  the store, restrict that cache to in-flight requests, including budget in its key, or key results by all server
  versions and visibility scope. Test with a fresh page so the existing map cannot masquerade as a server hit.
  Keep `forgetThV3Plan` invalidation on a changed choice. Do not add a browser plan store.

## Acceptance evidence for the engine owner

Run one case at a time through the app path. Capture the request count, solver starts, elapsed time, homes and plan
hash. Record the release, drift checks and rollback test in `docs/handoff/2026-12-10/engine/RELEASES.md`.

| Check | Expected |
|---|---|
| Switch off, store empty or populated | Same grants, output, persistence and busy behavior as the existing wrappers. No cache operations while off. |
| Same read twice, then a repeat with the gate occupied on a test copy | One cold solve, identical second plan, no extra solve on either warm read. Miss while busy stays queued. |
| Change one argument, release, switch, viewer, parcel version or chosen design | Miss or denial as appropriate. No stale answer, no cross-user candidate IDs, no older lower home count. |
| Resumable search, timed-out retry, failed validation, revoked access and save | No incomplete result is stored. Retry remains unsaved. Compare candidate ownership and writes to the uncached path. |
| Ordinary unsaved retry followed by a forced redraw with identical wrapper arguments, then the reverse order from an empty store | Forced redraw always runs. It never reads or publishes the ordinary entry. A pending or skipped response cannot satisfy the next open. |
| Fresh-page opens after a comparison kept the original or chose a replacement, for both products | A verified final hit draws the winner without another comparison. Remove the completion record or change the chosen design and confirm the normal comparison path still runs when applicable. Count any background jobs against the no-solve target. |
| App tests for updating, failure, navigation and late replies | Bar shows and clears. Only the current request can replace the drawing and release pricing. No stale plan reaches export. |
| Signed-out 1023 21st Ave N (553602) and a completed townhome case at 2622 W Heiman St (667574) | Reopen each a few minutes apart, on a fresh page, comparing with that release’s fresh solve. Verify counts, correct product, parking and checks. Report any change from the historical 349 and 32 homes respectively. |

The target is under 2 s for a warm reopen, with the same maximum as the fresh plan. Report the proportion of all opens
that avoided a solve, including bypasses in the denominator. No live, database or load tests were run for this proposal.
