# Capacity strategy: many people on the site at once

Date: 2026-12-10. Status: Phase 1.1 and 1.2 are built (engine gate: `fn_engine_gate`, `fn_engine_call`, engine release 84,
`engine-long` v10, the app's queued wait). The gate is on with 1 slot, sized for the current 2-core database; raise
`training.ai_config` `engine_gate.slots` to cores minus one when the database size goes up. Everything else is proposed.

## 1. The problem

On 2026-12-10 ten audit agents opened parcels on the live site at the same time. The owner, using the site normally,
got a sign-in refresh error (504), a planner context statement timeout (500) and a map that only partly loaded. Ten
agents are heavier than ten people (they do not pause between parcels), but the wall they hit is low: three or four
people generating plans at the same moment would reach it.

## 2. What was measured

All figures are from the live database (project `okxrvetbzpoazrybhcqj`) and the app code on 2026-12-10.

| Fact | Evidence |
|---|---|
| The database has 2 shared cores and 2 GB of memory (Supabase "Small") | Inferred from settings: 512 MB shared buffers, 90 connections. Not read from the billing page. |
| Opening one parcel fires 20 to 31 separate engine calls | Captured calls: 20 for 1023 21st Ave N (multifamily), 31 for 2400 W Heiman, 24 for a third parcel. |
| One plan generation holds one core for seconds to minutes | `pg_stat_statements`: multifamily plan 7.0 s average, 127 s worst; single-family plan 4.9 s, 98 s worst; single-family layout options 4.6 s, 97 s worst. |
| Multifamily and townhome plans are recomputed on every open | `fn_generate_mf_site_plan_v2_app` and `fn_generate_th_site_plan_v3_app` read no stored result. The single-family plan does (`training.sf_ai_cache`). |
| Nothing limits how many heavy runs go at once | The browser role has a 20 s limit per call; past it the app calls the `engine-long` function (140 s limit, up to 4 database connections per function instance, no overall cap). |
| The app repeats a call that timed out | `src/lib/rpcRetry.ts`: one more try after 1.5 s on a statement timeout, 503 or 504. Written for a cold cache; under load it doubles the load exactly when the database is full. |
| Research and training batches run on the same database | About half of the top time consumers in `pg_stat_statements` are batches (`fn_mf_objective_batch` 50 s each, `fn_sf_ai_cohort_batch` 46 s, `fn_mfgen_full_test` 85 s, and similar). A training batch was running during the incident. |
| A scheduled job competes all day | `terrain_fill_queue` runs every 2 minutes for up to 115 s whenever its queue has work (451 parcels queued during the incident). |
| Sign-in and the map share those 2 cores | Seen in the incident: auth 504 and failed map tiles while plan runs filled the database. How the map tiles are served and cached still needs to be traced (see 5.4). |

## 3. Targets

Proposed; the owner sets the first number.

| Target | Value |
|---|---|
| People working at the same time at launch | 25 (assumption, to be confirmed) |
| Sign-in, map and parcel lookup while plans are generating | Never fail because of plan load; under 2 s |
| Reopening a parcel whose plan was already generated | Under 2 s, no engine run |
| First plan for a new parcel | Half within 10 s, 95% within 45 s, always with visible progress |
| "Statement timeout" or 5xx shown to a user | None; a busy system says "queued, about N seconds" |

## 4. Root causes, ranked

1. No admission control: heavy runs are unlimited and share the cores with sign-in and the map.
2. Results are thrown away: multifamily and townhome plans are recomputed on every open.
3. The parcel open is chatty: 20 to 31 calls, several of them heavy, all fired at once.
4. Production shares its database with research batches and background jobs.
5. Heavy work is synchronous inside a web request with a 20 s limit, so slow sites need a retry and a fallback path.
6. The database is small.

Raising the database size fixes only cause 6. Causes 1 to 5 are what make the site fall over rather than slow down.

## 5. The plan

Six phases. Each engine change follows the engine procedure: behind a parameter in `training.ai_config`, measured before
and after, tested through the browser's path, recorded as a release.

### Phase 0. Same day, no code (owner)

| Step | Why |
|---|---|
| Raise the database to Large (2 dedicated cores, about $110/month) now; XL (4 dedicated cores, about $210/month) for launch | Shared cores slow down under sustained work. About 2 minutes of downtime; billed by the hour. |
| No training or research batches on the production database during working hours, until Phase 4 | They take a core each for 40 to 90 s per call. |
| Audit and test agents use the live site one at a time | Already in force for the current audit. |

### Phase 1. Keep the site up under load (about 1 week)

The rule: light requests always win. A full system queues plan runs; it does not time out sign-in.

1. **Engine gate.** A small function takes one of N slots (advisory locks) before a heavy engine run. N is a parameter,
   set to cores minus one. If no slot is free the call returns at once with `{status: "busy", retry_after_s}` and
   computes nothing. Applies to the browser-facing wrappers: multifamily, townhome and single-family plan, layout
   options, deep search, rework-to-fit, and to `engine-long`.
2. **App: queue, do not retry.** On "busy" the working bar shows "Queued" and tries again after the wait it was given.
   The blind second try in `rpcRetry.ts` stays for light calls only. Identical calls in flight are shared, not repeated.
   Leaving a parcel stops waiting for its calls.
3. **Fewer calls per open.** Bundle the light lookups (parcel, rules, frontage, buildability, permitted uses, unit caps,
   neighbors) into one call. Load by tab: financial calls when the Financials tab opens, layout options when asked for,
   planner context only for the use being planned (today three uses are compiled on some parcels). Target: 6 or fewer
   calls to first plan.
4. **Background jobs yield.** The terrain fill job takes a gate slot at low priority and works in 20 s slices, so it
   stops when people are generating plans.

Measure: with 8 simulated users on a copy of the database, sign-in and parcel lookup stay under 2 s and no call returns
a timeout.

### Phase 2. Stop recomputing (1 to 2 weeks)

1. **Stored plans.** One table keyed by engine function, parcel, a hash of the inputs, the engine release and the
   parcel's data version, holding the result and how long it took. The browser-facing wrappers read it first.
2. **Refresh, do not block.** When an engine release changes the answer, the stored plan is served marked "updating"
   and the new one is computed through the queue, then swapped in.
3. **Warm ahead.** A low-priority job fills the store for parcels in saved projects and recently opened parcels, using
   the same pattern as the existing `sf_v1_prefetch_queue`.
4. **In the browser.** Keep the last plan per parcel on the device so going back to a parcel is instant.

Measure: share of parcel opens that start no engine run (target above 70%), and reopen time.

### Phase 3. One job queue for long work (2 to 3 weeks)

Replaces three paths (20 s call, retry, `engine-long` fallback) with one.

1. A jobs table: kind, arguments, status, stage, position, result reference, who asked, timings.
2. Submitting returns a job id at once. Workers claim jobs (`for update skip locked`); the number of workers is the cap.
   Each job stays inside the 2-minute statement limit; longer searches run as several jobs that pick up where the last
   stopped.
3. The app follows the job (poll every 2 s or a realtime channel): position in queue, stage, a cancel button, and the
   result when ready. The working bar already exists on every tab.
4. Fairness: at most 2 jobs in flight per person; interactive jobs ahead of warm-up and background jobs.
5. Search budgets shrink when the queue is long (the rework-to-fit loop already has a time budget).

Measure: no browser call over 5 s; 95% of first plans within 45 s at the target number of people.

### Phase 4. Separate production from research (owner decision, 1 to 2 weeks)

1. Training, cohort scoring, replay and experiments move to a second Supabase project refreshed from production on a
   schedule. Only recorded releases are applied to production. This also gives the engines the staging copy they do not
   have today.
2. Cost: a second project's compute (about $15 to $110/month depending on size).
3. Until then: batch functions refuse to start during working hours unless forced by a flag.

This touches other sessions' work (the training and tracing pipelines), so it needs the owner's ruling and their
cooperation.

### Phase 5. Scale past 25 people (when needed)

1. **Map tiles off the database.** Trace how parcel tiles are served today (`mvt-parcels` function, `docs/PARCEL_TILES.md`)
   and make sure tiles are cached at the edge or prebuilt, so the map never waits on the database. If tiles already
   bypass the database, the incident's map failure has another cause and needs its own fix. To verify first.
2. **Read replica** for lookups and tiles, so reads keep working whatever the engines are doing.
3. **Engines on their own machine.** Either an engine replica that runs the read-only plan functions (needs the
   functions checked for temp tables and writes), or workers outside the database. This is the step that lets engine
   capacity grow without growing the main database.

### Phase 6. Measure and guard (starts with Phase 1, continues)

1. **Load test.** A script that plays 2, 4, 8, 16 and 32 users (open parcel, wait for plan, switch tabs, open another)
   against a copy of the database, or against production at an agreed quiet time. It reports timeouts, sign-in and
   lookup times, and plan times. It replaces the estimates in section 6 with measured numbers and is re-run after each
   phase.
2. **A load view.** Active heavy runs, queue length, slowest calls today, timeouts today, in one query, plus the CPU
   report in the Supabase dashboard. Alert when the queue wait passes 60 s or any timeout reaches a user.
3. **A rule for new engine work.** Every function the browser can reach has a time budget, goes through the gate, and
   is tested under the load script before its release is recorded.

## 6. Database size after each phase

Estimates from the call statistics, to be replaced by the load test.

| People at once | Today's design | After Phases 1 to 3 |
|---|---|---|
| 5 | Large, 2 dedicated cores, about $110/month | Small or Medium |
| 10 | XL, 4 cores, about $210/month | Large |
| 25 | 2XL, 8 cores, about $410/month | XL |
| 50 | 4XL, 16 cores, about $960/month | XL or 2XL |

## 7. Order and effort

| Rank | Work | Effort | Removes |
|---|---|---|---|
| 1 | Phase 0: raise the size, keep batches off working hours | Minutes | The immediate risk |
| 2 | Phase 1.1 and 1.2: engine gate and "Queued" in the app | 3 to 4 days | Site falling over under load |
| 3 | Phase 2.1: stored multifamily and townhome plans | 3 to 4 days | Most engine runs |
| 4 | Phase 6.1: load test | 2 days | Guessing |
| 5 | Phase 1.3: fewer calls per open | 3 to 5 days | Chatter, slow opens |
| 6 | Phase 3: job queue | 2 to 3 weeks | The 20 s limit, retries, the fallback path |
| 7 | Phase 4: research on its own project | 1 to 2 weeks | Batches competing with users |
| 8 | Phase 5: tiles, replica, engine machine | When needed | The next ceiling |

## 8. Decisions for the owner

1. The number of people to plan for at launch (this document assumes 25).
2. Raise the database size now (Large) and at launch (XL)?
3. A second Supabase project for research and training (Phase 4)?
4. A quiet time when a load test may run against production, or approval to test on a copy.

## 9. Risks

- A gate set too low makes plans wait when the machine has room. It is a parameter and is tuned from the load test.
- A stored plan can go stale if its key misses an input. The key includes the engine release and a hash of every
  argument; a release bumps it.
- The job queue changes how every plan is requested. It is built beside the current path and switched on per engine
  behind a flag.
- Moving research off production changes how other sessions work. Until agreed, the working-hours guard is the fallback.
