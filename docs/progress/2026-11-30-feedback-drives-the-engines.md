# Plan feedback drives the engines

2026-11-30 · owner: "I want the note to make live changes and help drive the parcel engine. It should stay for that specific parcel next time you open it … and help drive context for how other parcels show up." Then: "The entire point is for it to reach the engine and drive change for other parcels."

## What happens to a note

1. **On the sheet, at once.** Claude reads the note into settings (a pattern, lot or unit sizes, building count and so on), and the plan is redrawn with them. Undo puts the plan back. This works without signing in: the app opens an anonymous session for it (`startFeedbackSession`).
2. **Stored with its scope.** The note is kept in `planner.plan_feedback`. Its scope is one of:
   - the parcel;
   - its zoning district;
   - its product;
   - every site.
3. **In the engine, every time a plan is drawn.** Each engine reads `planner.fn_feedback_steer(fid, product)`, which returns two things:
   - **own:** the parcel's own kept notes, the latest setting for each lever;
   - **guidance:** the lessons from other parcels whose scope reaches this one.

## The rule, the same for all three engines

- **The parcel's own notes always apply.** They are what the owner asked for on that parcel.
- **Lessons from other parcels compete.** They are built as a second plan, and the engine keeps that plan only if it has at least as many homes and no more failed checks than the plan without them. Otherwise the lessons are reported as tried and not used, with the reason.
- **A plan shaped by hand** (pins, another option, a pattern picked on the sheet) is returned as the engine drew it.
- **No notes:** the engine's answer is exactly what it was before.

The workspace shows the engine's report in one line (`data-testid="feedback-engine"`), for example:

> In the engine's plan: your 1 note on this parcel (the street bar parking behind pattern is on the sheet); 1 lesson from other parcels tried and not used (7 failed checks against 6)

The app no longer replays notes itself for any product.

## Releases

| Product | Release | The app calls | What it wraps |
| --- | --- | --- | --- |
| Single-family (by-right subdivision) | `feedback-steer-sf-1` | `fn_sf_v1_candidates_app` | the competition, with `pin` and `guided` options |
| Townhomes | `feedback-steer-th-1` | `fn_generate_th_site_plan_v3_app` | `_core` (the old body) and `_app_opt` (settings) |
| Apartments | `feedback-steer-mf-1` | `fn_generate_mf_site_plan_v2_app` | `fn_generate_mf_site_plan_v2`, then `fn_mf_feedback_steer_plan` |

For apartments:
- `fn_generate_mf_site_plan_v2` itself is unchanged. Training, replay and evaluation keep measuring the engine without notes.
- `fn_mf_plan_feedback_realize` keeps its sign-in gate, because it builds arbitrary changes sent from the sheet. Its body now lives in `fn_mf_plan_feedback_realize_core`, which only the engine can call.
- `fn_mf_feedback_steer_plan` takes no changes from the caller, only the stored notes.

Migrations:
- `supabase/migrations/20261130050000_feedback_steers_sf_engine.sql`
- `supabase/migrations/20261130140000_feedback_steers_th_engine.sql`
- `supabase/migrations/20261130190000_feedback_steers_mf_engine.sql`

Each release is recorded with `training.fn_engine_record_release`, and drift is 0. `planner.plan_feedback` held 0 rows at each release.

## Checked live, in tests rolled back so no data stayed

| Product | Parcel | Notes | Result |
| --- | --- | --- | --- |
| Single-family | test parcel | own: grid pattern; lesson from elsewhere | own grid pinned; the lesson lost (3 homes against 4) |
| Townhomes | 1710 Meharry Blvd | none | 29 homes, 0 failures, unchanged |
| Townhomes | 1710 Meharry Blvd | own: 24 ft units; lesson: rows of 8 | own applied (26 homes); the lesson won (same homes, no failures) |
| Apartments | fid 561936 | none | 205 homes (frontage drafter), no feedback key, 7.5 s, unchanged |
| Apartments | fid 561936 | own: street bars 60 ft deep; lesson: four bars | own applied (99 homes); the lesson lost (96 homes against 99), 13 s |
| Apartments | fid 561936 | same own; lesson: 300 ft bars | the lesson lost (193 homes but 7 failed checks against 6) |

The apartment test notes were made up to exercise the rule. A note the owner keeps on a parcel always applies, even when it draws fewer homes than the engine's own plan; that is the owner's call on that parcel.

## Owner settings for notes from the live site (superseded 2026-12-01)

- Anonymous sign-in stays off (owner ruling). Feedback needs a signed-in account.
- No Vercel list is needed for access: the service admits any account on the database's `feedback_trusted` list (see `2026-11-30-feedback-trusted-authors.md`). `PLAN_FEEDBACK_ALLOWED_EMAILS` still works if set.
- Vercel still needs model access for the service: `ANTHROPIC_API_KEY`, or the AI Gateway (`AI_GATEWAY_API_KEY`, or the project's OIDC token).
