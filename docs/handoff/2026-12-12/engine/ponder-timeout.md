# 451 Ponder Pl — the first multifamily call times out

## What the user sees

On production build `a55fb87 · 2026-12-12 03:42 UTC`, a signed-out open of 451 Ponder Pl (659512) ended with a plan for **156 apartments in three five-story buildings**, 145,782 sq ft. The legal unit cap cost one home. The plan showed 173 stalls against a market target of 234, a shortfall of 61. The timeout did not leave an empty sheet.

The read-only check started at the landing page. Times below include navigation and the wrapper's waits. They are elapsed times from the start of the check, not individual request durations.

| Elapsed | Evidence |
|---|---|
| 32 s | The browser's POST to `fn_engine_call` with `p_fn=fn_generate_mf_site_plan_v2_app` returned HTTP 500. The response contained PostgreSQL code `57014` and a timeout message. |
| 81 s | The separate gated `fn_sf_v1_candidates_app` request returned 200. |
| 87 s | The wrapper found the planner ready and read the figures above. |

## Why it recovers

`src/features/site-plan/api/engineGate.ts` sends the function name and arguments to the gate. In `api/generateMfPlan.ts`, `generateMfSitePlanV2` handles a statement timeout by sending the same function and arguments through `engineLong` with `p_persist: false`. The initial path has a 20 s statement limit. The second path queues for an engine slot and can run for up to 140 s. The user waits through the unsuccessful attempt first.

The trace recorded the gated calls only. The recovery path is established by the code and the test in `api/generateMfPlan.test.ts` under “past the 20 s limit”, which simulates a timeout on parcel 659512 and checks that the unsaved retry returns the mocked 156-home result. It also checks that an unrelated failure gets no retry. The trace alone does not time the long call or isolate the slow SQL statement.

## Engine follow-up

1. On the next coordinated open, time the short call and the long call separately under the same seed, context and engine settings. Compare the entry and exit times of the generator stages on parcel 659512 with a fast parcel. Check 468 Ponder separately before attributing its reported 500 to the same cause.
2. Determine which stage exhausts the direct call's budget. Keep the slot limit, statement limit and existing timeout recovery in place. No engine change or switch is proposed without that profile.
3. Verify through the browser path, one parcel at a time. For this capture, the target is one successful plan request within the short budget, no 500 or repeat solve, and no reduction from 156 homes or the recorded floor area. Confirm the limit and parking explanation on the sheet.

No SQL was run and no engine settings changed.
