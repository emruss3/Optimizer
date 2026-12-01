# Plan feedback: account only, and only the owner's notes steer the engine (2026-11-30)

The owner's rulings:
- "I don't want to open up my database to anonymous sign in."
- "Yes, only my notes steer the engine."

## What changed

- **No guest sessions.** The app never starts an anonymous session. Feedback, the Financials tab and Compare plan types go with the signed-in account, and offer sign-in when no one is signed in. Anonymous sign-in stays off on the database.
- **Trusted authors.**
  - `training.ai_config` key `feedback_trusted` lists the accounts whose notes steer the engine. Today that is the owner's account only.
  - `planner.fn_feedback_is_trusted(user)` answers for one account.
  - `planner.fn_feedback_steer` reads only trusted accounts' notes, both for a parcel's own notes and for the lessons that reach other sites. It is the function the apartment, townhome and single-family engines call for their default plans.
  - `fn_plan_feedback_context` follows the same rule for the notes and lessons it counts and passes to Claude as prior context. It also reports `author_steers` for the signed-in account.
- **What everyone else sees.** Every note is still stored, and any user still sees their own change live in their session. A note from an account that is not trusted does not shape anyone's default plan. The panel tells that user so.

## Verified (live database, rolled back)

- A district-scoped note from another account on parcel 553073 (RM9): stored, but parcel 316590 (RM9) keeps its default 20-ft townhomes, and the steering returns nothing.
- The same note from the owner's account: parcel 316590 redraws with 24-ft townhomes, and the lesson beat the default ("won").
- Engine drift is 0 before and after.

To trust another account, add its user id to `feedback_trusted.user_ids`.

## Who can use the feedback service (2026-12-01)

The live panel showed "Plan feedback is not turned on for this deployment": the service only read a Vercel list (`PLAN_FEEDBACK_ALLOWED_EMAILS`), which was never set. Now:

- `public.fn_plan_feedback_allowed()` answers true when the signed-in account is on `feedback_trusted`. Signed-in accounts can call it; anonymous callers cannot.
- `api/plan-feedback.js` admits an account on the Vercel list, or one the database says is trusted. It asks the database as that user, with the user's own token and the public key.
- Any other account gets "Plan feedback is not turned on for this account." The model is never called for it.

So one list decides both who can send notes to Claude and whose notes steer the engine. Verified live (rolled back): the owner's account → true, another account → false, anonymous → no execute. Engine drift is 0 before and after.
