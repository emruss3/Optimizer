# Connection check: does every piece talk to the next? (2026-12-01)

Owner: "Double check that everything is connected correctly and is working. All of the pieces should communicate."

## How it was checked

- **No direct look at the live site.** This session's network does not allow the live app's host or the database's public API, and the Vercel connector here cannot see the Optimizer project. The owner declined widening the session's network.
- **Every function the app calls was tested.** On the database, each one was run as the same roles the browser uses (signed out, signed in, and the owner's account), which is what PostgREST enforces.
- **The rest was read from the code.** That covers every call the app makes and the Vercel functions.

## What talks to what, and what was found

| Link | Result |
|---|---|
| GitHub → Vercel | Main (354ccb21) built and deployed to production ("Deployment has completed"). |
| App → database functions (59 called) | 55 exist. 43 run for everyone; 12 need sign-in (feedback ×6, financials, MF candidates, MF feedback realize, the townhome settings run, combined sites, the access check). The 4 missing (`get_buildable_area_exact`, `get_buildable_envelopes`, `get_exact_buildable_area`, `score_building_design`) are only in modules nothing imports. Signed out, the MF candidate list comes back empty instead of failing. |
| App → tables (11) | 9 exist with row-level security and policies (or are public map data). `parcel_cost_overrides` and `planner_join` do not exist. The only code that reads them never runs: the cost-override hook is given no project, and the demo page has no route. |
| App → edge functions | `engine-long` v5 allows all five long engine calls the app makes. `fn_plan_optimize` needs sign-in, the rest run for everyone. `mvt-parcels`, `pdf-export`, `batch-pdf-export` and `send-invite` are deployed. `import-roads-from-mapbox` is not deployed, and nothing imports its caller. |
| App → `/api/plan-feedback` (Vercel) → Claude | The live panel got past sign-in, so the function reaches Supabase auth with the right project. It then refused everyone (no Vercel list). **Fixed earlier today:** it now admits accounts on the database's trusted list. |
| App → `/api/photoreal` (Vercel) → image model | **Same broken gate:** it read only `PHOTOREAL_ALLOWED_EMAILS`, which is not set, so it would refuse everyone. **Fixed:** it now uses the same database trusted list. The check lives in `api/_trusted.js`, shared by both functions. |
| Notes → engines (apartments, townhomes) | Each default plan reads the trusted notes: `fn_generate_mf_site_plan_v2_app` through `fn_mf_feedback_steer_plan`, and `fn_generate_th_site_plan_v3_app` directly. |
| Notes → engine (single-family) | **Gap, fixed.** The sheet's first plan comes from `fn_sf_v1_plan_app`, which does not read notes. The note-shaped plan came from the competition (`fn_sf_v1_candidates_app`) afterwards, but took the sheet only when it drew at least as many lots. A note like "bigger lots" steered the engine while the sheet kept the plan without it. Now a parcel's own trusted note always puts the engine's note-shaped plan on the sheet (owner, 11-30: "that is the owner's call on that parcel"). So does a lesson that won the competition, and the panel says which. |

## Live run of the loop (owner's account, rolled back)

On 5535 Blue Hole Rd (RS10, fid 315221):

1. `fn_plan_feedback_save` stored "Lay this out on a street grid" as the owner. This is the function the panel calls.
2. `fn_plan_feedback_set_status` marked it kept, as the panel does when a parcel note is applied.
3. `fn_sf_v1_candidates_app` returned `feedback.pinned = true`, `own_pattern = grid`, best = "yours", 41 lots on the grid.
4. The same two steps as another account: the note was stored, but `feedback` is null and the best is the engine's own neighborhood plan. Only the owner's notes steer.

Engine drift is 0 before and after. The access check `fn_plan_feedback_allowed()` returns true for the owner and false for another account, and anonymous callers cannot run it.

## Still unverified from here

- **Whether Vercel has model access.** That needs `ANTHROPIC_API_KEY`, or the AI Gateway (`AI_GATEWAY_API_KEY`, or the project's OIDC identity). If it is missing, feedback says "The model service is not set up for this deployment" and photoreal says "The image service is not set up for this deployment."
- **A click-through of the live site.** Neither the session's network nor the Vercel connector reaches it.
