# Standing rules for this project

These are the owner's rulings. Do not change them without the owner saying so.

## The goal is to max out units on the site

Owner, 2026-12-10: "The goal is to max out units on the site." ... "Save that in memory. We keep changing it."

- Every engine and every view works toward the most homes the site can hold by right.
- When two numbers for one plan disagree (drawn, fitted, priced), fix the lower one upward: make the plan draw and fit the
  maximum, then price what is drawn. Do not tie numbers out by accepting the lower count.
- A preference never caps homes. Only what the code or the physical site requires may limit the count: zoning and
  the legal unit cap, required parking, fire and building code, floor plates that really fit, grading that can be built.
- Multifamily plans are parked, even where the code requires no parking (owner, 2026-12-11: "For multifamily, the
  reality is that you need parking."). Where parking limits the homes, say so, how many homes it costs, and what a
  garage would allow.
- When something does limit the count, say what it is and how many homes it costs.

## Work goes to live, and is checked on live

Owner, 2026-12-10: "continue and push to main"; "You need to be looking at the live site, not just the code";
"Add 'to live' advice to memory."

- Finished work is pushed to `main`, which deploys the live site (optimizer-omega-three.vercel.app). Work sitting on a
  branch or in a scratch folder is not done.
- Audit and verify on the live site, not only in the code or a local copy. After a change deploys, look at it on live and
  say what was seen.
- A check that tests the live engine (CI `solver-floors`) is not noise: read it on every pull request and report a
  failure or a change in its numbers.
- The live database is small and shared with the owner's own use. Automated runs against live go one at a time; never
  several agents generating plans at once.
- Say plainly what is on live, what is merged but not yet seen on live, and what is only in progress.

## The grading plan is the basis

Owner, 2026-12-10: "The grading plan should be the basis for the 3D model ground." ... "If the grading plan doesn't
align with somethign, we need to fix it. Tht's what should drive the sitework cost in the financials."

- One grading plan per site: street profiles, pads, walks, tie-in slopes, walls, cut and fill.
- Every project type uses it: multifamily, townhome, court, single-family and street subdivisions (owner, 2026-12-11:
  "The grading plan should be the ground for all project types - multi, single family, neighborhoods, etc").
- The 3D ground is that plan. A surface drawn off it (lifted, smoothed, stitched between points) is a defect.
- Site-work cost comes from that plan and the quantities drawn on it: earthwork, walls, excavation for below-grade
  levels, paving, curb, walks, utilities, disturbed area. An allowance is used only where nothing is drawn, and is
  labelled as one.
- When the Grading tab, the 3D, the takeoff or the financials disagree with the grading plan, fix the thing that
  disagrees. If the grading plan itself is wrong (a garage graded as a surface lot, a floor below ground with no
  wall), fix the grading plan, and the rest follows.

## The current priority

Owner, 2026-12-10: "The groung using the graded plan is the main priority to fix."

Build the 3D ground as one mesh cut from the grading plan: every point drawn once in its finish, every edge shared by
both sides, heights from the plan, a real 6 in curb face and real wall faces. Designs and the build plan are in
`docs/handoff/2026-12-10/ground-mesh/`. Measure every step with `docs/audit/2026-12-10/grade-harness/` on its eight
plans and report before and after.

## Where the work is recorded

- `docs/SITE_AUDIT_SCOPE_2026-12-10.md`: the ranked scope from the 12-10 audit.
- `docs/SITE_AUDIT_LEDGER.md`: one row per scope item with its status and the check made. Update it with every pull
  request. An item is done only when it is on `main`, re-measured, and seen on the live site where it shows. Keep the
  row in GitHub issue #608 (the one live audit checklist; it replaced the Status column in
  `docs/handoff/2026-12-10/CURSOR_SCOPE.md`) current when an item lands: read it before starting, claim a row before
  working, never edit a row someone else owns.
- `docs/handoff/2026-12-10/HANDOFF.md`: where everything stood at the end of that day, including built fixes saved as
  patches and engine diagnoses not yet applied.
- `docs/audit/2026-12-10/`: the ten audit reports.

## How work is checked here

- Pull requests merge when `build-test` and `fixture-gate` pass. Read `solver-floors` too: it tests the live engine's
  floor-area capture, and a failure is a max-units regression, not noise.
- `npx tsc --noEmit -p .` and `npm run typecheck` check no files. The real check is
  `npx tsc --noEmit -p tsconfig.app.json`; `main` has about 2,250 existing errors, so compare the files you touched
  before and after and add none.
- `eslint` runs over `docs/` too: keep scripts there as `.txt`.
- The engines are Postgres functions in the live Supabase project; there is no staging copy. One change at a time: check
  drift before and after, patch with anchors, keep new behaviour behind a parameter, test through the browser's path,
  record the release. Never read, print or store a key.
- Text people read uses feet, inches and sq ft.
- When several agents work at once, each works in its own git worktree, and only reviewed work is merged.

## One branch and one PR per task

Owner, 2026-12-11: clean up the Cursor branches that left finished work off `main`.

- One task owns one branch and one pull request. Push follow-ups to that same branch; do not open a second branch or PR
  for the same task.
- Before you start, search open and recently merged PRs and existing `cursor/*` (or task) branches for the same topic.
  Reuse the branch that already owns it.
- Finished means merged to `main`, then checked on the live site. A push to GitHub on a feature branch is not "on main"
  and is not done.
- After the PR merges: confirm `origin/main` has the commit, confirm the production build stamp on
  optimizer-omega-three.vercel.app moved (or say when it has not), then delete the merged task branch on the remote.
- Do not leave superseded or already-landed `cursor/*` branches hanging. If the useful change is already on `main`,
  delete the remote ref and record the covering PR or commit; if a small useful piece remains, port it onto current
  `main` in a focused PR rather than merging the old branch wholesale.
