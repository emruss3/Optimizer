# Handoff for ChatGPT Codex: Optimizer, 2026-12-12

> Fact-checked independently on 2026-12-12 against git, the ledger, `RELEASES.md` and the live-check reports.

Written 2026-12-12 at about 03:30 UTC (Friday 9:30 PM CT, 12-11) from `origin/main` at **`193440cd`** (the merge of
PR #589). Read it top to bottom once. It assumes you have this repository, a shell and git, the `gh` CLI with REST
access, and **no database access**, no access to any other agent's scratch folders, and no memory of earlier sessions.
Every path below is in this repository unless it says otherwise.

Read `CLAUDE.md` at the repository root before anything else. It is the owner's standing rules. Where this file and
`CLAUDE.md` disagree, `CLAUDE.md` wins; tell the owner about the disagreement.

Status words used throughout, as in `CLAUDE.md`:

- **live-seen**: merged to `main`, deployed, and someone looked at it on the live site and wrote down what they saw.
- **merged**: on `main` (so deployed), but nobody has looked at it on live yet. Not done.
- **in progress**: on a branch, in a patch, or being worked in another session. Not on `main`.
- **waiting**: blocked on an owner decision or an engine switch.

---

## 1. Who is who and what is live

### The product in five lines

1. Optimizer is a site planner for housing development. A user opens a parcel on a map of Nashville.
2. The app reads the zoning and draws the most homes the parcel can hold by right: single-family lots on a new street,
   townhome rows, courts, or apartment buildings with surface or structured parking.
3. It grades the site (a grading plan: street profiles, pads, walks, tie-in slopes, walls, cut and fill) and shows the
   plan in 2D and 3D, with the 3D ground drawn from that grading plan.
4. It measures the site work from the grading plan (earthwork, walls, paving, curb, walks, utilities) and prices the
   plan in a pro forma and a 19-tab Excel workbook.
5. The plan engines are Postgres functions in the owner's live Supabase project; the app is React + Vite in this repo.

### Where things live

- **Live site:** https://optimizer-omega-three.vercel.app. Vercel builds and deploys every push to `main`. The page
  shows a build stamp of the form `<7-hex commit> · YYYY-MM-DD HH:MM UTC`; after a merge, check that the stamp moved to
  your commit (or say plainly that it has not).
- **`main` head at writing:** `193440cd` (Merge PR #589, 2026-12-12 03:17 UTC). CI on that commit when checked
  (about 03:45 UTC): `solver-floors` success (553450 at 110 homes, 98.5% capture, app plan call 17.5 s), `git-hygiene`
  success, `build-test` still running. `fixture-gate` runs on pull requests and is not listed on the `main` push. The
  live build stamp read `193440c · 2026-12-12 03:17 UTC` in Cursor's live look for #590, so #589 is deployed.
- **App code:** `src/features/site-plan/` holds most of it. `SiteWorkspace.tsx` is the planner (about 7,600 lines);
  `api/` engine calls and plan mapping; `render3d/` grading and 3D; `finance/` pro forma; `housing/` home selection;
  `ui/` panels.
- **Engines:** Postgres functions in the live Supabase project (`fn_generate_mf_site_plan_v2_app`,
  `fn_sf_v1_plan_app`, `fn_generate_th_site_plan_v3_app`, `fn_plan_proforma`, `fn_max_buildout`, and others). There
  is **no staging copy**. Engine switches live in the table `training.ai_config`. Every engine change is recorded in
  `docs/handoff/2026-12-10/engine/RELEASES.md`.

### The other workers and what each owns

The owner (Eric) runs several agents at once. The split he set:

| Worker | Branch | Owns now | May Codex touch it? |
|---|---|---|---|
| **Main Claude session** | `claude/eager-bell-SSYei` (plus local branches `gm-speed`, `drain`, `g487b` that are not pushed) | Ground mesh (the 3D ground built from the grading plan), street hills (off-parcel streets drawn with humps), 1011 21st Ave N (home count, parking wording, its ground), 5525 Mt View Rd, the 3D toolbar, the garage display, **drainage away from homes**, **mesh speed**, vertical circulation (stairs and elevators on the floor plates) | **No**, unless the owner says so in writing |
| **Claude engine thread** | `claude/project-thread-4q3tn3` | Applies engine changes to the live database and records them. It has applied every engine change so far (A, B, C, CAP-4 step 6, MF-2, MAX-6, MF-1, NUM-10(c), MF-4, the garage option) | No. Codex has no database access and must not apply SQL |
| **Claude parking thread** | `claude/project-thread-r38p64` | Engine parking: MF-7 (surface lots over-parked), LIVE-2 (468 Ponder stalls with no route), GRD-6 engine half (townhome mews walks) | No |
| **Cursor** (several agents, suffixes `-86be`, `-17d6`, `-ebd1`, `-7445`, `-03da`) | `cursor/*` | The scope briefs in `docs/handoff/2026-12-10/CURSOR_SCOPE.md` and handoffs `docs/handoff/2026-12-11/02` to `09`. Active right now: SF-8 (`-86be`, open ledger PR #590), UI-1 plan screen share (`-86be`, branch `cursor/ui1-plan-screen-share-86be`, pushed 03:33 UTC), GRD-8 frontage gap PR #576 (`-ebd1`) | Only items marked free in section 5 below; check open PRs first |
| **Codex (you)** | `codex/<topic>` | The items in section 5 marked "Codex: yes". Your earlier PRs #484 and #487 are still open (see 4.3) | - |

**Running in the main Claude session as of writing (do not start, do not duplicate):**

- **Mesh speed** (branch `gm-speed`, saved as `docs/handoff/2026-12-12/codex/patches/gm-speed.patch`).
- **Drainage away from homes**, GRD-16 (branch `drain`, round 4 in progress; the patch is round 3 only).
- Also owned there, not running this minute: 1011 21st Ave N floor plates (raise 109 drawn to 127), the 1011 ground
  (GRD-15), drive mouths and curb returns (GRD-12), street-subdivision ground defects (GRD-13), off-parcel street hills
  (needs the app side of engine change B), Mt View.

**What Codex may take now without asking:** the items in section 5 marked "Codex: yes": item 9(a) (the ninth harness
plan), item 11 (trace the 500), item 13 app halves (CAP-4 step 6 behind its switch), and item 15 (ledger catch-up,
MF-9, MF-10, NUM-8, NUM-12, SPD-10 bundle split, UI-2 tab part, UI-4, CAP-3, the non-ground half of Look, the MAX-6 app
half behind its switch, branch hygiene for already-merged branches). UI-1 is not free: Cursor `-86be` started it at
03:33 UTC. Live looks are also free, but only one live run at a time across all agents (see 3.7), so tell the owner
before you start one.

**What Codex must not start without the owner's word:** anything in the main Claude session's list above; applying or
switching any engine change (A to D, p487850-max, any `training.ai_config` key); any owner decision in
`CURSOR_SCOPE.md` section 4; merging the patches in `docs/handoff/2026-12-12/codex/patches/` (they are there so you
can read them, and so the main session's work is not lost; see `patches/README.md`).

---

## 2. The owner's rules

Quoted from `CLAUDE.md` on `main` at `193440cd`. Do not change them.

### Max out units

> Owner, 2026-12-10: "The goal is to max out units on the site." ... "Save that in memory. We keep changing it."
>
> - Every engine and every view works toward the most homes the site can hold by right.
> - When two numbers for one plan disagree (drawn, fitted, priced), fix the lower one upward: make the plan draw and fit
>   the maximum, then price what is drawn. Do not tie numbers out by accepting the lower count.
> - A preference never caps homes. Only what the code or the physical site requires may limit the count: zoning and
>   the legal unit cap, required parking, fire and building code, floor plates that really fit, grading that can be
>   built.
> - Multifamily plans are parked, even where the code requires no parking (owner, 2026-12-11: "For multifamily, the
>   reality is that you need parking."). Where parking limits the homes, say so, how many homes it costs, and what a
>   garage would allow.
> - When something does limit the count, say what it is and how many homes it costs.

The multifamily-is-parked ruling (12-11) reverses the old premise of MAX-2 ("parking caps homes where the code
requires none") **for multifamily**. Older docs, including parts of `CURSOR_SCOPE.md` and `p487850-max/ENGINE.md`
item 3, still argue the old way. The ruling wins.

### Work goes to live, and is checked on live

> - Finished work is pushed to `main`, which deploys the live site (optimizer-omega-three.vercel.app). Work sitting on
>   a branch or in a scratch folder is not done.
> - Audit and verify on the live site, not only in the code or a local copy. After a change deploys, look at it on
>   live and say what was seen.
> - A check that tests the live engine (CI `solver-floors`) is not noise: read it on every pull request and report a
>   failure or a change in its numbers.
> - The live database is small and shared with the owner's own use. Automated runs against live go one at a time;
>   never several agents generating plans at once.
> - Say plainly what is on live, what is merged but not yet seen on live, and what is only in progress.

### The grading plan is the basis

> Owner, 2026-12-10: "The grading plan should be the basis for the 3D model ground." ... "If the grading plan doesn't
> align with somethign, we need to fix it. Tht's what should drive the sitework cost in the financials."
>
> - One grading plan per site: street profiles, pads, walks, tie-in slopes, walls, cut and fill.
> - Every project type uses it: multifamily, townhome, court, single-family and street subdivisions (owner,
>   2026-12-11: "The grading plan should be the ground for all project types - multi, single family, neighborhoods,
>   etc").
> - The 3D ground is that plan. A surface drawn off it (lifted, smoothed, stitched between points) is a defect.
> - Site-work cost comes from that plan and the quantities drawn on it ... An allowance is used only where nothing is
>   drawn, and is labelled as one.
> - When the Grading tab, the 3D, the takeoff or the financials disagree with the grading plan, fix the thing that
>   disagrees. If the grading plan itself is wrong ..., fix the grading plan, and the rest follows.

> **The current priority.** Owner, 2026-12-10: "The groung using the graded plan is the main priority to fix."

### Drainage (owner, 2026-12-11, a hard rule)

> "We can't have water graded into homes."

Every home's ground falls away from it. This is GRD-16, owned by the main Claude session (section 5, item 2).

### One branch and one PR per task (owner, 2026-12-11)

> - One task owns one branch and one pull request. Push follow-ups to that same branch; do not open a second branch or
>   PR for the same task.
> - Before you start, search open and recently merged PRs and existing `cursor/*` (or task) branches for the same
>   topic. Reuse the branch that already owns it.
> - Finished means merged to `main`, then checked on the live site. A push to GitHub on a feature branch is not "on
>   main" and is not done.
> - After the PR merges: confirm `origin/main` has the commit, confirm the production build stamp ... moved (or say
>   when it has not), then delete the merged task branch on the remote.
> - Do not leave superseded or already-landed `cursor/*` branches hanging. ...

### Other rules from `CLAUDE.md`

- Text people read uses **feet, inches and sq ft** (and CY for earth, $ for money). No metres on screen, in PR text or
  in reports to the owner.
- The engines: one change at a time, drift check before and after, patch with anchors, new behaviour behind a
  parameter, test through the browser's path, record the release. **Never read, print or store a key.**
- When several agents work at once, each works in its own git worktree, and only reviewed work is merged.

---

## 3. How to work

### 3.1 Before you start a task

1. `git fetch origin && git log -1 origin/main` and read `CLAUDE.md` again (the owner edits it).
2. Find the item in `docs/SITE_AUDIT_LEDGER.md` and in `docs/handoff/2026-12-10/CURSOR_SCOPE.md` section 5 (the brief is
   in Part 2 of that file). Check its Status: if it names another worker, stop.
3. Search for an existing branch or PR on the same topic:
   `gh api 'repos/emruss3/Optimizer/pulls?state=open&per_page=50' --jq '.[]|"\(.number) \(.head.ref) \(.title)"'`
   and `git ls-remote --heads origin | grep -i <topic>`. (GitHub GraphQL is refused in some environments, so `gh pr`
   may fail; `gh api` REST works.)
4. Make a worktree: `git worktree add ../opt-<topic> -b codex/<topic> origin/main`.

### 3.2 Branches and PRs

- One task, one branch `codex/<topic>`, one PR. Follow-ups go to the same branch.
- The PR must pass **`build-test`** and **`fixture-gate`** to merge. Wait for them:
  `gh api repos/emruss3/Optimizer/commits/<sha>/check-runs --jq '.check_runs[]|"\(.name) \(.status) \(.conclusion)"'`
  (`docs/handoff/2026-12-12/codex/tools/waitci.sh.txt` polls this every 30 s for up to 30 minutes).
- **Read `solver-floors`** on every PR and quote it in the PR body. It runs the live engine on parcel 553450 and checks
  floor-area capture and homes against committed floors. Last known (on `193440cd`): 553450 at 110 homes, 98.5% capture, app plan call 17.5 s (limit 20 s). A
  failure or a change in its numbers is a max-units regression; report it, do not merge past it. If its summary says
  "did not run: the battery's secrets are not set", it checked nothing; say so.
- `git-hygiene` also runs (no tracked symlinks or `node_modules`).
- Do not merge someone else's PR. Merge your own only when the owner has said you may; otherwise report "ready, green".
- End the PR body with what is live, what is merged but not seen, and what is not done.

### 3.3 Type gate

- `npm run typecheck:gate` (runs `scripts/typecheck-gate.mjs` against `scripts/typecheck-baseline.txt`). The baseline is
  **2,241** existing errors (sum of the first column of the baseline file). The gate fails if you add any.
- `npx tsc --noEmit -p .` and `npm run typecheck` check **no files**: do not trust a green from them. The real check
  is `npx tsc --noEmit -p tsconfig.app.json`; compare the files you touched before and after.

### 3.4 Lint

- `npm run lint` is `eslint .` and covers `docs/` too. Keep any script you put under `docs/` as `.txt`
  (`foo.test.ts.txt`, `run.cjs.txt`), as the harness and the tools folder do.

### 3.5 Tests per area

`npm run test` runs all of vitest (CI runs it). Faster, by area (`npx vitest run <path>`):

| Area | Run |
|---|---|
| Grading plan | `render3d/terrain.test.ts`, `parcelLineTie.test.ts`, `entryWalkParcelReplay.test.ts`, `frontageGrade.test.ts`, `planGrade.test.ts`, `walkProfile.test.ts`, `walkDrop.test.ts`, `streetWalk.test.ts`, `streetGrading.test.ts`, `streetDesign.test.ts`, `gradingReport.test.ts` |
| 3D ground | `render3d/groundMesh.test.ts`, `groundMeshWalls.test.ts`, `groundRegions.test.ts`, `groundStats.test.ts`, `curbLines.test.ts`, `curbTopScene.test.ts`, `inferredStreetCurbs.test.ts`, `streetGaps.test.ts`, `streetDetails.test.ts` (there is no `siteScene.test.ts`; these import `siteScene.ts`) |
| Floor plates | `render3d/floorSchedule.test.ts`, `scene/buildingCodeGuard.test.ts` (it also covers `verticalCirculation.ts`, which has no test of its own), `render3d/apartment*.test.ts` |
| Counts and wording | `api/countLimits*.test.ts`, `api/planBasisText*.test.ts`, `api/parkingRecord*.test.ts`, `ui/overviewLimits*.test.ts` |
| Finance | `finance/*.test.ts` (tie-out tests from NUM-12 included) |

Paths are under `src/features/site-plan/` (checked at `193440cd`). Use `ls src/features/site-plan/<dir> | grep test`
for the rest.

### 3.6 The grade harness (any change to grading, the 3D ground, curbs, walls, walks)

Folder: `docs/audit/2026-12-10/grade-harness/`. It measures the drawn ground against the grading plan on captured plans,
in both looks.

```bash
# from the repo root of the worktree you are measuring
REPO=$PWD OUT=/tmp/gh bash docs/audit/2026-12-10/grade-harness/run_measure.sh before            # all eight plans
REPO=$PWD OUT=/tmp/gh bash docs/audit/2026-12-10/grade-harness/run_measure.sh after sf682644 mf553602   # some plans
# mesh-only numbers:
REPO=$PWD OUT=/tmp/gh bash docs/audit/2026-12-10/grade-harness/run_mesh.sh <tag> [plans]
# results: /tmp/gh/runs/<tag>/m_<plan>_<look>.json and /tmp/gh/runs/<tag>/tables.md
```

- It copies `measure.test.ts.txt` into `src/features/site-plan/__audit_tmp__/grade/` and removes it after. Never commit
  `__audit_tmp__`.
- The script sets `GRADE_DIR` (where `plans/` is) and `GRADE_OUT`. If you run the test by hand, set both: the test's
  default folder is another agent's scratch path that does not exist for you.
- **The eight plans** (`plans/*.json`): `sf682644` 4701 Bowfield Dr, `sf550510` 2400 W Heiman St, `sf680001` 0 Union
  Hill Rd (the three street subdivisions, graded by `gradeDesigned`); `th667574` 2622 W Heiman St townhomes, `mf553602`
  1023 21st Ave N, `p659461` 468 Ponder Pl, `p659512` 451 Ponder Pl (very slow, about 75 s a look), `mf660125` 5525 Mt
  View Rd (graded by `gradeSite`). `plans/sf672526.json` exists but is not in the default list.
- **The ninth plan** `mf487850` (1011 21st Ave N) is not in the repo yet; it comes with commit 01 of `g-487.patch`.
  Porting that commit alone is a free small task (section 5, item 9). It adds the plan file and two lines of
  `tables.py` only; `run_measure.sh`'s default list stays at eight, so pass `mf487850` by name.
- Measure **before and after in the same session**, alternating rounds (main, branch, main, branch). Timing tables
  (T10, T11 times, mesh stage times) are noise on a busy machine: earlier runs saw load up to 21 on 4 cores. Use warm
  medians of 5 with fresh plan data, and say the machine load next to any time you report.
- Put the before/after tables (or the rows that moved) in the PR body. The key gate is **T1b** (drawn ground against
  the plan). Measure **both** plan groups every time: a fix in `gradeSite` does not reach `gradeDesigned`, and the
  reverse.

### 3.7 Live checks

- One automated run against live **at a time across all agents**. The other agents hold their lock in their own
  container, which you cannot see, so **tell the owner before a live run** and keep each run under 9 minutes.
- **View only.** Open a parcel and read what the page shows. Never press Generate, never save a plan, never run several
  parcels at once.
- Pattern: `docs/handoff/2026-12-12/codex/tools/live_common.cjs.txt` (Playwright, Chromium). Copy it out of `docs/` to
  a scratch folder as `common.cjs`, `npm i -D playwright` there or use the repo's, `npx playwright install chromium`. It
  opens the planner, dispatches `openParcelDrawer` with `{ ogc_fid, address, zoning }` (for example
  `{ ogc_fid: 487850, address: '1011 21ST AVE N', zoning: 'MUG' }`), clicks Site Planner, waits for the engine to
  finish, reads the build stamp, and logs failed requests and console errors with tokens replaced by `REDACTED`. Keep
  that redaction: the map token appears in request URLs. `live_run.sh.txt` is the lock wrapper (its paths are another
  container's; adapt them).
- Test parcels (fid): 1023 21st Ave N 553602; 1011 21st Ave N 487850; 2700 Charlotte Ave 558613; 2400 W Heiman St
  550510; 4701 Bowfield Dr 682644; 451 Ponder Pl 659512; 468 Ponder Pl 659461; 5525 Mt View Rd 660125; 2622 W Heiman St
  667574; 0 Martingale Dr 680719; 0 Delk Ave 675423; 0 Union Hill Rd 680001.
- **451 Ponder Pl now opens as 156 apartments**, not 58 townhomes (the engine changed its default). Any live look
  written against its townhome or Neighborhood scheme (3D-5 alley aprons, LIVE-5, GRD-6 walks) must pick that scheme
  first.
- Write what you saw in the ledger row and the PR: build stamp, parcel, what the page said, numbers, screenshots by
  name. If the network blocks the live site from your environment, say so; do not report a live look you did not make.

### 3.8 Ledger and scope status, in every PR

- `docs/SITE_AUDIT_LEDGER.md`: one row per item. Update the row in the same PR. An item is **Done** only when it is on
  `main`, re-measured, and seen on live where it shows.
- `docs/handoff/2026-12-10/CURSOR_SCOPE.md` section 5: keep the Status column current in the same PR (format: merged /
  live-seen / in progress / waiting / not started, then "verified" or "inferred", with the PR or evidence).
- **Ledger merge conflicts are near certain** (every agent edits it). Resolve by keeping `main`'s rows and re-adding or
  rewriting yours. `docs/handoff/2026-12-12/codex/tools/ledger_merge.py.txt` (copy it out as `ledger_merge.py`, then
  `python3 ledger_merge.py docs/SITE_AUDIT_LEDGER.md`) keeps every row of the `<<<<<<<` side of each conflict block and
  adds the rows only the `>>>>>>>` side has. During `git rebase origin/main` or `git am`, the `<<<<<<<` side is `main`,
  so it keeps `main`'s rows and drops your edits to rows that `main` also has. During `git merge origin/main`, the
  `<<<<<<<` side is your branch, so it would keep your copies over `main`'s newer ones: rebase, do not merge. Either
  way, rewrite your own rows by hand afterwards and reread them.

### 3.9 Engine rule

You have no database access. For anything that needs an engine change: write a handoff (what, why with numbers, the
function and anchor, the switch name, the SQL as a proposal, the tests, expected results) under
`docs/handoff/<date>/engine/<name>/`, and stop. **Do not apply.** The owner names one session to apply engine changes;
so far that has been the Claude engine thread. Build the app half behind the engine's switch so it does nothing until
the switch is on.

---

## 4. What was done in the last two days (12-11 and 12-12)

### 4.1 Merged to `main`, with live status

"Live-seen" means a recorded live look; the evidence is in the ledger or the named PR. Engine records are PRs that
only document a live database change.

| PR | What | Live |
|---|---|---|
| #515 | MAX-6 / MF-3 app: a rework-to-fit the engine did not run is said on the sheet | merged, not seen |
| #516 | MF-2 app: compare engine homes per floor with the floor plates | merged |
| #517 | PROC-2: `solver-floors` numbers on the run summary; no merging past red | merged |
| #518 | Say what limits the home count on the header (MAX-2 app, MAX-5) | live-seen on 553602 (MAX-2); Martingale (MAX-5) not seen |
| #519 | LIVE-3 app: send the home mix so sale comps are by product | merged; engine switched on 12-11 |
| #520 | NUM-12 tie-out tests | merged (tests) |
| #521 | A plan with no access fails its checks (LIVE-1, NEW-2 app) | live-seen |
| #522 | Townhome site work from the drawn site (NUM-6, GP-4, TH-2) | live-seen (#532) |
| #523 | MF-1 floor plates follow the real facade | live-seen (#531) |
| #524 | Signed-out visitors make no session-only reads (NEW-3, CAP-4 step 1) | live-seen (#534) |
| #525 | Batch 14 site-work numbers (GP-3, GP-5 report, GP-6, NUM-10 a/b/d, GRD-10 screen) | live-seen (#533) |
| #526 | MF-4 app: connected garage arms, ring aisles, ramp | live-seen (#530) |
| #527 | Ground mesh step 6 behind the switch | superseded by step 7 and 8 |
| #535 | CAP-4 steps 2 to 5: fewer engine calls per parcel open | merged; look kept it Merged (#536) |
| #537 | MAX-3: one home count, ground-floor rooms named | live-seen (#538) |
| #539 | Ground mesh step 6b behind the switch (slits 0) | superseded by step 7 and 8 |
| #540 | `CLAUDE.md`: grading plan is the ground for every project type | rule |
| #541 | SF-12: Homes panel finds homes between the 4 ft trial positions | live-seen: 2400 W Heiman Lot 1, 3 of 18 fit |
| #542 | NUM-9: one parking record on the apartment page | live-seen |
| #544 | Ground mesh step 7: on by default for court, townhome and apartment plans; 468 Ponder court meets its street | live-seen: drives flush, the 4 ft face gone |
| #545 | `CLAUDE.md`: one branch, one PR | rule |
| #546, #507, #548 | Parking thread: redraw on every surface plan, compact lot in the overlay; keep the drafter's lot; reach check for rows in a drive hole | engine on live; LIVE-2 not re-seen |
| #547 | Garage priced from DELUX below-grade costs (LIVE-4): $95.63/sq ft garage level, $106.50 below grade, basement dig $236.12/CY | live-seen |
| #549, #550 | Cursor docs: 12-11 handoffs; CURSOR_SCOPE Status column | docs |
| #551 | Engine handoffs A and B; street-hill diagnosis `docs/audit/2026-12-11/street-hill.md` | docs |
| #553 | Engine record: A and B on live and on; CAP-4 step 6, MF-2, MAX-6, MF-1, NUM-10(c) engine halves on live, off | engine |
| #554 | No negative budget lines (garage credit folded); 3D toolbar in one row | live-seen |
| #555 | Price the drawn apartment mix only when the plan draws the maximum (NUM-1) | live-seen: 349 at build `1b4cd85` (#566) |
| #556 | Yield between grading and building the model (SPD-3 stage A) | merged; 2400 W Heiman not opened |
| #557 | One length, one view: driveway services, lot schedule, street-view drop (LIVE-8, LIVE-10, 3D-9) | merged, not seen |
| #558 | Grade once per plan revision (SPD-5 step 1) | live-seen (#562, build `c41a7f0`) |
| #559 | Townhome front walks reach pavement; alley aprons as asphalt (GRD-6 app, 3D-4, 3D-5) | merged; 451 alley look not done |
| #560 | Entry-walk search keeps a budget (SPD-9, GRD-8 search part) | live-seen with #573 |
| #561, #563, #564 | Branch-cleanup ports: Mapbox token names; CRS strip; dead legacy planner files deleted | merged |
| #565 | 1011 21st Ave N: one unit maximum on its basis; one parking record on surface plans | live-seen |
| #567 | GP-7 / 3D-7: Grading tab and 3D share one walk measure | live-seen (#575) |
| #568 | Townhome mews walks in the engine (GRD-6 engine half); `th_walks.live` switched ON 23:05 UTC by the owner | engine on |
| #569 | Ground mesh step 8: mesh on for designed-street subdivisions; curbs on inferred streets off; `CLAUDE.md` multifamily parked | live-seen: no holes, spikes or flicker at Heiman, Bowfield, Union Hill (defects listed in section 5) |
| #570 | Engine record: MF-4 garage bays, garage-parking option, handoff C, all on live and **off**; NEW-2 checked | engine |
| #571 | 1011 reads one way (plan basis, test fit, unit program, NOI note); handoff C | live-seen |
| #572, #581 | MF-6 exit travel (250 ft sprinklered); fewest stairs to 250 ft | live-seen (#578, #584, build `674c527`) |
| #573 | Entry-walk search checks its deadline every step: 451 Ponder grading about 74 s to 6 s | live-seen: no minute freeze; one 5.45 s stall on first 3D open |
| #574 | Sale comps by product on (decision 8); SF-5 `price_by_plan` | merged, not seen |
| #577 | LIVE-5: not-evaluated utilities; townhome Built SF | live-seen (#580) |
| #579 | Plates draw the stairs and elevator the plan's stories need; engine handoff D | live-seen: 1011 Building A/B R2 shows 2 stairs and an elevator; plates draw 109 of 127 |
| #582 | NEW-1 one empty-lot count; SF-11 height and Homes tab | live-seen (#585, build `b2229d4`) |
| #583 | Label "Concept grading plan, not a construction drawing" | **merged, not seen** |
| #586, #587, #588 | SF-8 Fill all lots from a target mix; starter designs; all-lots replace scope | merged; Cursor's open ledger PR #590 records a live look at build `193440c`: 2400 W Heiman, Fill placed 5 of 5, 43 homes. Not in the ledger on `main` yet |
| #589 | Multifamily is parked: the surface lot is the limit, said the same way on every view (1011 and 1023 21st Ave N) | **merged 03:17 UTC; deployed (stamp `193440c` seen in #590); the wording not seen on live** |
| #470, #512, #528 to #534, #536, #538, #543, #562, #566, #575, #578, #580, #584, #585 | Codex parcel-lookup bound (#470); ledger-only PRs | - |

Closed unmerged: #552 (Cursor ground mesh step 8; folded into #569).

### 4.2 Engine state (from `docs/handoff/2026-12-10/engine/RELEASES.md`; you cannot check it yourself)

Keys are `training.ai_config` key and field.

- **On:** `mf_parking_binds.only_where_required` (MAX-2, since 12-10; see section 5 item 14), `mf_garage_cost.enabled`
  (LIVE-4) and `mf_garage_cost.fold_credit` (A), `planner_street_lines.on` (B; `merge_into_roads` false),
  `sale_price_by_product.on` (LIVE-3; `dense_then_widen` false), `th_walks.live` (GRD-6 engine half),
  `mf_capture_basis.objective_aware` (MAX-1).
- **On live but switched off:** `mf_court_drive_tie.on` (C), `parcel_open_bundle.on` (CAP-4 step 6),
  `mf_floor_schedule.on` (MF-2), `mf_rework_pending.on` (MAX-6), `mf_square_ring.on` (MF-1),
  `proforma_impervious_fee.on` (NUM-10(c)), `mf_garage_bays.on` (MF-4), `max_buildout_garage_option.on` (1011 garage
  option).
- **Not applied:** D (`mf_building_program.stories_from_floors`), and p487850-max items 1, 2, 4, 5.

### 4.3 Open PRs (not yours to merge)

- **#590** Cursor `-86be`, "Ledger: SF-8 Done, Heiman Fill placed 5 of 5" (`cursor/sf8-fill-all-lots-86be`), opened
  after the snapshot. **#591** is this handoff (`claude/eager-bell-SSYei`).

- **#576** Cursor, GRD-8 frontage gap (`cursor/entry-walk-frontage-gap-ebd1`): conflicts with `main`, no check runs.
  It edits `render3d/entryWalk.ts`, the same area as #573 and as `g-487.patch` commit 02.
- **#487** Codex, "Reopen Meharry Option 20 from its immutable captured plan" (`codex/meharry-immutable-replay`):
  clean and green, waiting since 12-11. Ask the owner whether it is still wanted.
- **#484** Codex, "Keep public parcel and pricing reads on the app origin" (`codex/public-planner-reliability`):
  conflicts, checks green before. Ask the owner; if wanted, rebase on `main` in the same branch.

---

## 5. Open work, ranked

Ranked by the owner's order: the ground from the grading plan first, then max units, with drainage a hard rule. Each
item: what is wrong (live evidence), where, what has been tried, the patch, the gates, who owns it, the first step.
"Codex: no" means do not start it; read it so you do not collide with it.

### 1. Ground mesh speed (GRD-1 stage B, SPD-5 step 2, SPD-6). Owner: main Claude session, RUNNING. Codex: no

- **Wrong:** building the 3D ground is slow. On live (build `45247a1`, the #579 merge) 451 Ponder's Grading tab is ready in 0.5 s,
  but the first 3D open has a 5.45 s main-thread task and the 3D is ready at 10.7 s. Plan loads on live take 15 to 256
  s on the subdivisions. T11 at 2400 W Heiman was about 301,000 triangles (gate 200,000).
- **Where:** `render3d/groundMesh.ts` (`buildGroundMesh` :360), `render3d/terrain.ts` (plan reads, the 1 cm memo,
  `stepWalls` :770), `render3d/modelPark.ts`.
- **Tried:** `gm-speed.patch`, 12 commits on `bd0a0e66`: cheaper reads (flat arrays, `CentimetreMemo`), `stepWalls` on
  arrays, the last three plans kept, designed-ground reads only near items, street station pruning, mesh passes at
  module level, a 4 m (13 ft) candidate grid. Output equal bit for bit (hash of every mesh read); the harness equal
  except two new stat fields. Round 2: whole Review build Bowfield 3,054 to 1,733 ms, Heiman 6,359 to 3,052 ms; T11
  Heiman 190,807 triangles. **The gate "mesh stage at most 1.15 times step 5" is not met** (Bowfield 1.41x to 1.88x,
  Heiman 1.13x to 1.23x, noisy).
- **Gates:** mesh stage at most 1.15x step 5 at Bowfield and Heiman on fresh-data warm medians; T11 at 2400 W Heiman
  under 200,000; T10 no worse than `runs/final`; all other harness output equal on all eight plans.
- **First step (if the owner hands it to you):** `git am -3` the patch onto `main` in a new worktree, drop the two ledger
  commits (07, 12), run the harness on all eight plans against `main` in the same session.

### 2. Drainage away from homes (GRD-16). Owner: main Claude session, RUNNING (round 4). Codex: no

- **Wrong:** the grading plan grades water toward homes on many lots. The rule exists (`SLOPE_AWAY_M` 10 ft and
  `SLOPE_AWAY_GRADE` 5%, `terrain.ts` :282-283, used in `padTieIn` :286, `gradeDesigned` :1353, `gradeSite`
  :1639/:1646) but the drive and street tie-ins override it on subdivision lots.
- **Tried:** `drain.patch`, 6 commits on `f8ac1ca0` (round 3). New `render3d/drainAway.ts`, harness T15 (rays every 2
  ft round each wall, 10 ft out), Grading tab check "Ground falls away from homes". Round 3 rules: lawn 6 in below the
  floor at the wall (IRC R404.1.6), falling 5% for 10 ft; side yards under 20 ft drain to a 2% swale; pads stand their
  yard's fall over walk and street; pads never lowered; a townhome row below the paving beside it is raised up to 3
  ft; where the ground cannot fall, a trench drain, swale or area drain is drawn. T15 share draining, main to branch:
  Bowfield 89.1 to 96.5%, 2400 W Heiman 83.2 to 93.8%, Union Hill 94.6 to 96.1%, 2622 W Heiman 31.0 to 73.8%, 1023
  21st 0% with 83.4% drawn exceptions and **16.6% open** (an amenity building inside the hull is not read).
- **Regressions in round 3:** 2622 W Heiman drive curb max 6.6 to 10.5 in; 1023 21st T1b over 1 in 0.2 to 0.4%; build
  time Union Hill +25 to 33%, 2622 W Heiman +16 to 64%.
- **Owner cost decision pending:** raising pads adds import. Bowfield 13,972 to 24,345 CY ($1.47M to $1.92M site work);
  2400 W Heiman 1,318 to 6,116 CY ($472K to $618K). The other way is a front swale with area drains.
- **The patch is not the latest:** round 4 is an uncommitted change in the main session's worktree. Do not use the patch
  as the plan of record.

### 3. Street-subdivision grading-plan defects (GRD-13 and the gradeDesigned path). Owner: main Claude session. Codex: no

- **Wrong (live after step 8, #569):** Bowfield has a 3 to 4 ft untextured face where a curved wall ends square, and a
  dark wedge 12 to 17 in past wall 157's end, and a double step at (25.8, -120.9) in plan metres; thin black lot-line
  wall blades; Union Hill lane has no curb or walk and a jog at the parcel corner; a brown wedge by Heiman's north
  cul-de-sac (maybe a rain garden). Bowfield draws 34 lots against a 58 maximum (max-units item, not yet explained).
- **The 1 cm memo bug (pitfall 1 in section 7):** two reads within 1 cm of a step return whichever was read first;
  Bowfield (73.39, -81.25) read -1.25 m or -1.99 m (4 ft 1 in or 6 ft 6 in below datum).
- **Tried:** `gp-st.patch`, 7 commits on `fadb79dc`. Patch 1 `exactMemo` (`planMemo.ts`) gives exact reads; patch 4
  tests it; patch 5 rewrites `stepWalls` to trace walls through the real step points; patch 6 works walls out lazily;
  patches 2 and 3 cancel out. Heights, earthwork and homes unchanged on all eight plans; wall takeoff Bowfield $381,212
  to $341,452, 2400 W Heiman $56,374 to $63,683, Union Hill $8,591 to $7,566. **Failed review:** near-wall p95 at
  Bowfield 0.37 to 0.38 in (Review) and 0.48 to 0.50 in (Illustrated); Union Hill T1b max 12.4 to 14.9 in at the parcel
  corner.
- **Plan:** after `gm-speed` lands, fold the exact read into `CentimetreMemo` (check the stored point, not only the key)
  as its own PR; then the `stepWalls` rewrite as another, measured on the three subdivisions.

### 4. Drive mouths, curb returns, the 1023 drive crossing (GRD-12, 3D-6). Owner: main Claude session. Codex: no

- **Wrong (live after step 7 and 8):** drive mouths have no curb returns and no sidewalk across the drive; at 1023 21st
  the drive crossing tears the street and sidewalk, with grass through the apron; 2622 W Heiman has a lawn strip
  between two mapped street pieces; 451 Ponder's east street has no curb.
- **Where:** `render3d/streetDetails.ts` (`seatDriveApron` :778, `approachGeometry` :206), `render3d/curbLines.ts`,
  `render3d/groundRegions.ts`.

### 5. Off-parcel streets drawn with hills; the app side of engine B. Owner: main Claude session. Codex: no

- **Wrong (live):** a rail corridor paved as a street at 1011 and 1023 21st Ave N and at 2400 W Heiman; an 11.9 ft hump
  on a street at Bowfield. Diagnosis: `docs/audit/2026-12-11/street-hill.md`.
- **Fix designed:** pave outside the parcel only within 31 ft of a mapped street centre line, never within 50 ft of a
  rail; harness gate T14 (designed in street-hill.md section 6, **not yet in `tables.py`**); then turn
  `INFERRED_STREET_CURBS` (`siteScene.ts` :46) back on.
- **State:** engine B is on and returns `mapped_streets` and `rails`, but **no file under `src` reads `mapped_streets`**.
  #552 was closed into #569 without that part. The ledger row "GRD-1 street lines (engine)" still says "#552, not on
  main"; that is stale.

### 6. 1011 21st Ave N: ground beside the buildings (GRD-15). Owner: main Claude session. Codex: no

- **Wrong (owner screenshots, 12-11):** sawtooth ridges at the north faces, building bases standing above the lawn,
  gaps along the frontage walk.
- **Tried three times, failed review each time:** `g-487.patch` (11 commits; changed other plans: Mt View walls 115 to
  287 ft, Ponder regressions, a walk cross-slope of 119%, grass shards) and `g487b.patch` (3 commits on `801e69c1`;
  seven plans equal `main`; 1011 T1b max 26.2 to 15.1 in, 16 new walls 247 ft long, tallest 4 ft 4 in, $35,220; 468
  Ponder T1b max 30.6 to 4.4 in). Still open in g487b: a ragged band at the north faces, a dark channel along the east
  frontage walk (walk 4 to 7 in above the street's ground at the line), a grass shard at the new wall's end, north
  faces 3 ft 5 in to 4 ft 4 in above the street walk (engine placement).
- **Plan:** redo after drainage lands, grading plan only, from g487b, plus small pieces of g-487 (item 9).

### 7. 1011 21st Ave N: floor plates draw 109 of 127 homes (MAX-3). Owner: main Claude session. Codex: no

- **Wrong (live, build `45247a1`):** the plan holds 127 homes; the floor plates, with stairs and elevator cores in
  place since #579, draw 109. At 1023 21st the plates draw 305 of 349. The owner's rule: raise the drawn count to the
  plan's, do not accept the lower one.
- **Where:** `render3d/floorSchedule.ts` (`floorScheduleCheck` :110, `homeCountReading` :214),
  `render3d/apartmentFitTakeoff.ts`, `render3d/apartmentFloorArea.ts`, `scene/buildingCodeGuard.ts`.
- **Waits on:** the MF-2 engine switch (`mf_floor_schedule.on`, off) for the per-floor counts. The app's comparison
  (#516) is merged; reading and drawing the engine's schedule once the switch is on is not started. Coordinate with the
  main session before touching it.

### 8. Mt View court (5525 Mt View Rd). Owner: main Claude session and the engine. Codex: no

- **Wrong:** the court's drive meets the street at 20.1%; the limit is 12%.
- **Tried in the app:** `gp-mtv.patch`, lowers the court 9.4 ft; moved Building 1's floor 9.4 ft off the engine's (620.5
  to 611.0 ft), walls $59,254 to $170,641, cut/fill from 4,948 CY import to 8,407 CY export. Failed review rounds 3
  and 4. **Discard.**
- **The engine fix (C) is applied and off.** It lowers the court 8.5 ft (drive 11.9%). Blocker: fresh app plans end
  their drive 3.0 ft inside the parcel line, and C looks for a drive mouth within 2 ft, so it finds `no_street_mouth`
  and changes nothing. Either the app draws the drive to the line or the engine tolerance is widened; the owner decides
  and turns C on. LIVE-1 (the Mt View first-layout sentence) belongs here too.

### 9. Small ports from g-487 (each its own PR). Codex: yes, with care

None of these is on `main`. Port each as a small PR on current `main`, measured with the harness on all plans:

- (a) commit 01: the ninth harness plan `mf487850` (1011 21st). Applies alone. **Free now.**
- (b) commit 05: frontage walk on the street edges (`api/parcelFrontage.ts`, `streetFrontageLine`): uses the planner
  context's `streets_geom_2274` when `fn_parcel_frontage` fell back to the parcel fabric (frontage breaks 10 to 4).
  Touches 1011, so ask the main session first.
- (c) commit 10's ribbon clip: street ribbons stop 3/4 in off buildings and the property line. Main session's area.
- (d) commit 02: entry-walk budget counted in work, not clock (40,000 checks, 2,500 points, 200 profiles; designed once
  per site, not once per balancing pass). Conflicts with #573 and #576. Reconcile with Cursor (`-ebd1`) first.

### 10. Entry walks depend on the clock (GRD-8, SPD-9). Owner: Cursor `-ebd1` (#576). Codex: no

- **Wrong:** the door-walk search runs on a 2,500 ms budget (`render3d/entryWalk.ts`, `ENTRY_WALK_BUDGET_MS` :143). A
  slow or busy machine draws fewer walks: 1011 showed 0 of 2 on the owner's screen and 2 of 2 in another run. #576 says
  451 Ponder connects 0 of 3 on live. `balanced()` grades 2 to 3 times, so the search runs 2 to 3 times.
- **State:** #576 has conflicts and no CI. g-487 commit 02 is the work-counted alternative (item 9d).

### 11. 451 Ponder Pl opens as 156 apartments; `fn_engine_call` returns HTTP 500 once per load. Codex: yes (investigate)

- **Seen on live** (build `45247a1`, `live_v579/ponder.log` in the main session): the engine changed this parcel's plan
  type from 58 townhomes to 156 apartments; the same one 500 also shows at 468 Ponder. Nobody has traced the 500.
- **First step:** find which call returns 500 (`api/` callers of `fn_engine_call`) from the app side; write what it is
  and whether it costs anything on screen. If it is an engine fault, write an engine handoff, do not fix the database.

### 12. Live-seen 3D items after step 8. Owner: main Claude session. Codex: no, except the Views menu

- The Garage and Driveway crossing views are missing from the Views menu outside Present mode. That is a UI item and
  may be free: ask the main session (it owns the 3D toolbar).

### 13. Capacity (CAP-2 stored plans, CAP-5 load test, CAP-4 step 6 app half). Codex: app halves only

- CAP-2 (stored plans for apartments and townhomes) needs the engine first: write the engine handoff, do not apply.
- CAP-5 waits on owner decision 7 (quiet window).
- CAP-4 step 6: the engine's one-call bundle (`fn_parcel_open_bundle`) is on live, off. The app half (call it when the
  switch is on, fall back otherwise) is free; build it behind the switch.

### 14. Engine D and the multifamily parking switch. Owner decision. Codex: no

- Apply D, turn C on, and whether `mf_parking_binds` (binds only where the code requires parking) still fits the
  multifamily-is-parked ruling. The app wording follows the ruling since #589; the engine switch may now disagree.
  Raise it with the owner; do not change it.

### 15. Free app items (Codex: yes)

Each is a brief in `CURSOR_SCOPE.md` Part 2. None is claimed by another worker as of writing; check open PRs first.

- **Ledger catch-up** (`codex/ledger-catchup`). Rows that lag `main`: MAX-5 says Built (merged #518); MAX-7, NUM-14
  and NUM-9s say "Built, branch mu-3 / pk-2" (merged #565); MF-11 "Built, branch vcirc" (merged #579); LIVE-4 "app side
  on branch garage-cost" (merged #547, live-seen; #554 live-seen); LIVE-8, LIVE-10, 3D-9 "Built (in review)" (merged
  #557); SPD-9 "In PR" (#560, #573 merged, #573 live-seen); 3D-4 / 3D-5 "In PR" (merged #559); GRD-1 stage B lists
  steps 1 to 6 (6b, 7 and 8 merged as #539, #544, #569); "GRD-1 street lines (engine)" names #552 (closed; #569); LIVE-11
  says engine part open (#570 found the engine correct). Only fix the words to match git; do not mark anything Done
  that has not been seen on live. Leave rows owned by the main session (ground, 1011, Mt View, drainage) to it.
- **Live looks** (one at a time, view only, tell the owner first): MAX-5 (0 Martingale header reason), LIVE-8 (0
  Martingale driveway), LIVE-10 (2400 W Heiman Schedule tab, 43 rows; Martingale same-address search), 3D-9, SPD-3 stage
  A (2400 W Heiman does not freeze), NEW-3 (553602 and the Saved Plans line), MAX-3 (2700 Charlotte), 3D-5 (451 Ponder
  alley, townhome scheme), #583 label, #589 wording at 1011 and 1023. (SF-8 5 of 5 was seen by Cursor, open PR #590: do not repeat it.)
- **MF-9** Building summary for a developer. **MF-10** legend, plan basis and wording (rebase on #589: it changed
  `api/planBasisText.ts`, `ui/overviewLimits.ts`, `api/countLimits.ts`). **NUM-8** a manual edit changes nothing
  downstream. **NUM-12** extend tie-out tests (Batch 14). **SPD-10** split the 3.5 MB first bundle (the far-trees part
  touches `siteScene.ts`: ask first). (UI-1, the plan's share of the screen, is **not free**: Cursor `-86be`
  pushed `cursor/ui1-plan-screen-share-86be` at 03:33 UTC.) **UI-2** state lost on a tab switch (the reload part waits on decision 16). **UI-4** too many hedges,
  internal tags on show (do not reword the #589 multifamily limit lines). **CAP-3** price once per plan, reopened on the
  Bowfield abort. **Look**: non-ground materials. **MAX-6** app half (call rework on the long path, behind the engine
  switch; multifamily is parked).
- **Branch hygiene:** remote `cursor/*` branches whose work is on `main`: `cursor/ground-mesh-step8-streets-9dd7` (#552
  closed, covered by #569), `cursor/price-drawn-homes-03da` (#555), `cursor/page-does-not-freeze-03da` (#556),
  `cursor/ledger-seen-553602-03da` (#566). For the three `-03da` branches, confirm `git rev-list --count origin/main..origin/<branch>` is 0 (it was at writing).
  `-9dd7` has 3 commits not on `main` (PR #552 was closed, not merged); #569 drew mapped public streets as mesh regions
  its own way (`GroundPlan.roads` / `aprons` in `groundRegions.ts`), so its code is covered; name #569 as the covering
  PR. Then delete the remote ref and record the covering PR in the ledger. Your own old `codex/*` branches
  (`home-package-completion`, `meharry-35-unit-egress-ledger`, `original-non-lanes-houses`, `parcel-lookup-latency`,
  `photoreal-cycles-surface-fix`, `west-heiman-turning`) are on GitHub too: list what each holds that is not on `main`
  and ask the owner before deleting any. Leave `cursor/db-migration-parity-...-035b` and
  `cursor/p0-greenway-...-f6ab` (blocked on the owner) and `cursor/entry-walk-frontage-gap-ebd1` (open #576).

---

## 6. Engine handoffs (read; do not apply)

All under `docs/handoff/2026-12-11/engine/`. The folders for A to D each have `proposal.md` (why and how),
`proposal.sql` (a DO block that checks its own anchors and md5 and rolls back on a failed check) and `tests.sql` (anon
PostgREST tests); the other folders hold only the SQL. The
release record is `docs/handoff/2026-12-10/engine/RELEASES.md`. **Codex must not apply any of them.**

`engine/HANDOFF.md` contradicts itself: line 7 says A, B and C are applied; the heading for C further down still says
"in review: not ready". The release record is right: C is applied and off.

| | What it does | State on live | App work waiting on it |
|---|---|---|---|
| **A** `eng-garage-net` | Folds the garage credit into the building line, so no budget line is negative ($241.93 - $45.11 = $196.82 / GSF at 1023 21st); totals equal to the cent | Applied, **on** (`mf_garage_cost.fold_credit` true). Do not apply again | `finance/budgetCredits.ts` `foldBudgetCredits` should now do nothing for garage lines; not checked on live. Re-record `pricedAnswer553602.ts` fixture if it drifts |
| **B** `eng-street-lines` | `fn_planner_neighbors` returns Census TIGER street centre lines (`mapped_streets`) and `rails`; new `fn_planner_street_lines` | Applied, **on** (`planner_street_lines.on` true, `merge_into_roads` false) | Item 5: read `mapped_streets`, clip off-parcel paving to 31 ft of a centre line and 50 ft off rail, add T14, turn `INFERRED_STREET_CURBS` back on (main session) |
| **C** `eng-court-floors` | Sets a court plane and its floors together so the drive meets the street at 12% or less (Mt View 20.1% to 11.9%, court down 8.5 ft, 32 homes) | Applied, **off** (`mf_court_drive_tie.on` false) | Turning it on needs the drive-mouth tolerance fixed (app drives end 3.0 ft inside the line). Item 8 |
| **D** `eng-building-code-stories` | `fn_mf_building_code` reads `floors`, so 6-story bars stop being coded as 1 story (199 buildings on the 55 stored `mf_max_gsf_v1` plans; emulated with it on: exit stairs 0 to 398, elevator buildings 0 to 65) | **Not applied** (no release). Switch would be `stories_from_floors` | The app already guards (`scene/buildingCodeGuard.ts`, #579). Once D is on, the guard's finding should disappear |

Other folders there (`eng-floor-schedule`, `eng-rework-pending`, `eng-square-ring`, `eng-stormwater-fee`,
`eng-open-bundle`, `eng-garage-bays`, `eng-garage-option`) are the sources of changes already on live and off (see
4.2).

**`docs/handoff/2026-12-11/p487850-max/ENGINE.md`** (1011 21st Ave N unit maximum, engine side):

1. `fn_max_buildout_base` should read the Urban Zoning Overlay (switch `max_buildout_uzo`, off). Not applied. It
   was written before the parked ruling: its `frontier_basis` `'no_parking_required'` and 320-home maximum assume
   unparked multifamily, so the owner must re-decide it under the ruling.
2. Publish `units_max` at the top level (the app reads `program_frontier.units_max_option` today). Not applied.
3. **Superseded** by the parked ruling. Its replacement, the garage-parking option (homes, GSF, stalls, garage levels
   beside the surface option), is on live and off (`max_buildout_garage_option`, #570). With it on, 1011 shows a garage
   option of 240,240 GSF (floor-area ratio binds), 320 homes at 750 sq ft, 410 stalls.
4. Height: the zoning table says 5 stories / 75 ft; the ladder uses 6 stories x 11 ft = 66 ft. Check the code
   (17.12.020C) before either side changes. If 5 stories binds, the header must say height costs homes.
5. `plan_basis` text: the engine should stop writing an empty feedback object and "clamp parking_land" where parking
   does not limit homes. The app strips it today (`api/planBasisText.ts`).

---

## 7. Known pitfalls

1. **The 1 cm memo returns whichever point was read first.** `terrain.ts` :1383 (`gradeDesigned`), :1790 (`gradeSite`)
   and `parcelLineTie.ts` :310 key reads by `Math.round(x*100)*4_000_037 + Math.round(y*100)`. Two points in one 1 cm
   square read whichever was asked first, so within 1 cm of a step the plan can read either side (Bowfield read 4 ft 1
   in or 6 ft 6 in below datum at one point). The fix is `exactMemo` in `gp-st.patch`; `gm-speed`'s `CentimetreMemo`
   keeps the same key and so keeps the bug.
2. **Two plan types, two code paths.** `gradeMassingSite` (`terrain.ts` :836) sends plans with `data.streetLines` to
   `gradeDesigned` (:1151; Bowfield, 2400 W Heiman, Union Hill) and everything else to `gradeSite` (:1457). A fix in one
   does not reach the other. Measure both groups every time.
3. **Everything inside the grader runs 2 to 3 times.** `balanced()` (:998) grades repeatedly to balance cut and fill.
   An expensive step inside (the entry-walk search was one) costs 2 to 3 times.
4. **Clock budgets make results depend on the machine.** The entry-walk search is on a 2,500 ms deadline. A busy CI
   runner or the owner's laptop draws fewer walks than your machine. Prefer work-counted budgets.
5. **Plan reads double off the property.** `gradeDesigned`'s `shaped` calls `street()` and then the plan asks the same
   point again (about 226,000 reads at Bowfield against about 105,000 at step 5).
6. **V8 recompiles the mesh passes on every build.** About 80 passes are closures inside `buildGroundMesh`; one 49 KB
   function recompiled 58 times in 7 builds. `gm-speed` patch 9 moves them to module level.
7. **Timing under load is noise.** Never judge T10 or mesh stage times from a busy machine.
8. **Ledger conflicts on nearly every merge.** See 3.8.
9. **`tsc -p .` checks nothing.** See 3.3.
10. **451 Ponder Pl changed plan type** (now apartments). Old live-look scripts that assume townhomes will measure the
    wrong scheme.
11. **Docs are linted.** A `.ts` or `.js` file under `docs/` breaks `npm run lint`.
12. **Old docs argue for unparked multifamily.** Follow `CLAUDE.md`.
13. **The ground mesh is never used** under `referenceGrade`, `flatDisplayGround` or `existingGround` (`siteScene.ts`
    :952), so a check made in those modes says nothing about the mesh.

---

## 8. Code map

Paths are under `src/features/site-plan/` unless they start with `docs/`. Line numbers are at `193440cd`.

### Ground mesh (main session's area)

| File | Anchors | What |
|---|---|---|
| `render3d/groundMesh.ts` (1,909 lines) | `buildGroundMesh` :360; passes `paintTops` :478, `refine` :599, `cutCell` :749, `cornerPiece` :1023, `weldPoint(s)` :1359/:1397, `emitLeaf` :1578, `sewGaps` :1742; `GroundStats` :133; `PLAN_NO_LINE`, `PLAN_OFF_LINE`, `PLAN_SQUARES` :120-131 | One mesh from `plan(x,y)`, the regions and the crease lines |
| `render3d/groundRegions.ts` (868) | `groundRegions` :131; `relook` :404; `groundShapeKey` :436; `wallLines` :526; `mappedRoadOutline` :90 | Cuts the plan into finish regions (lot, street, curb, walk, basin, hazard) and lines |
| `render3d/groundMeshEdges.ts` | `openTopEdges` :32 | Open edges and slits (harness T12) |
| `render3d/siteScene.ts` (3,079) | `INFERRED_STREET_CURBS = false` :46; `groundMeshSwitch` :110; `buildSiteModel` :899; mesh build and reuse :1474-1537 | The scene |
| `render3d/curbLines.ts`, `render3d/streetDetails.ts` | `streetDetails.ts`: `CURB_HEIGHT_M` (6 in) :512, `seatDriveApron` :778, `approachGeometry` :206 | Curbs, ribbons, aprons. Mapped public streets are still ribbons, not mesh regions |
| `render3d/modelPark.ts` | `createModelPark` :23 | Parked 3D models |

Mesh switch order (`groundMeshSwitch`): the `opts.groundMesh` option; `GROUND_MESH=1/0` in node (tests, harness);
`?groundMesh=1/0` in the page address; `VITE_GROUND_MESH=1/0` at build; otherwise on for every plan graded by
`gradeSite` or `gradeDesigned`.

### Grading plan (`render3d/terrain.ts`, 1,813 lines)

- Constants: `GRADE_MAX` 4% :261, `TIE_IN_RUN` 3 (3:1) :264, `SLOPE_AWAY_M` 10 ft and `SLOPE_AWAY_GRADE` 5% :282-283,
  `TIE_IN_REACH_M` 60 ft :293, `BALANCE_MAX_FT` 2 :940, `TERRACE_STRIP_M` :1023.
- Entry `gradeMassingSite` :836 (cached per data object), `balanced()` :998, `gradeDesigned` :1151 (`stepWalls`
  :770 / :1402), `gradeSite` :1457 (`tiePublicFrontage` from `frontageGrade.ts`; `tieAtParcelLine` from
  `parcelLineTie.ts`; `designEntryWalking` from `entryWalk.ts` :1590).
- Walks `walkGrading.ts`; public streets `streetGrading.gradePublicStreets`; designed streets `streetDesign`.
- Takeoff: `planTakeoff.ts:26` is the one reading of quantities for the pro forma (called from `SiteWorkspace.tsx`
  :4822-4855); Grading tab checks `gradingReport.ts:228` (`gradingReport`); `retainingWallTakeoff` is `terrain.ts:533`.

### Entry walks (`render3d/entryWalk.ts`)

`ENTRY_WALK_BUDGET_MS` 2500 :143, grace 250 :146; `designEntryWalking` :183 (deadline checked each pop, :307);
`designRoute` :148; `chooseEntryFace` :50.

### Floor plates and circulation

`scene/buildingCodeGuard.ts` (`guardedCodeProgram` :64: the app-side workaround for engine D);
`render3d/verticalCirculation.ts`; `render3d/floorSchedule.ts` (`floorScheduleCheck` :110, `homeCountReading` :214,
tolerance 1 home :16); `render3d/apartmentFitTakeoff.ts`, `render3d/apartmentFloorArea.ts`.

### Counts and parking (what limits the count, and how many homes it costs)

`api/countLimits.ts` (`mfCountLimitsOf` :102, `marketParkingShortfall` :160, `mfCountLimitLine` :208);
`ui/overviewLimits.ts` (`unitCap` :42, `parkingByCode` :100, `apartmentCeilings` :135); `api/parkingRecord.ts` (one
parking record per plan); `api/planBasisText.ts` (`readablePlanBasis` :12). #589 just changed these.

### Finance

`finance/costLedger.ts` (`rentalCostLedger` :60); `finance/budgetCredits.ts` (`foldBudgetCredits` :87, no negative
lines); `finance/FinancialsV5.tsx` (budget :580-601, `GarageCard` :550); `finance/excelExport.ts` (the 19-tab
workbook). Site-work quantities come from `planTakeoff`.

### Docs

- `docs/SITE_AUDIT_LEDGER.md`, `docs/SITE_AUDIT_SCOPE_2026-12-10.md`, `docs/handoff/2026-12-10/CURSOR_SCOPE.md` (briefs
  and section 5 status), `docs/handoff/2026-12-10/HANDOFF.md`, `docs/handoff/2026-12-10/ground-mesh/build-plan.md`
  (the ten mesh steps; step 9 ponds and display yards, step 10 off the main thread), `docs/handoff/2026-12-11/`
  (per-item handoffs, engine handoffs, p487850-max), `docs/audit/2026-12-10/` (audit reports and the grade harness),
  `docs/audit/2026-12-11/street-hill.md`, `docs/handoff/2026-12-10/engine/RELEASES.md`.
- This folder: `docs/handoff/2026-12-12/codex/` (this file, `patches/` with its README, `tools/`).

---

## 9. Glossary

| Term | Meaning |
|---|---|
| **Grading plan** | The one designed ground per site: heights everywhere (`grade.terrain.heightAt(x,y)`), pads, walks, walls, tie-in slopes. Everything else (3D, takeoff, costs) reads it |
| **gradeSite / gradeDesigned** | The two grading code paths in `terrain.ts`. `gradeDesigned` for plans with new designed streets (the three subdivisions); `gradeSite` for the rest (apartments, courts, townhomes). The plan's `gradedBy` is `'designed'` or `'site'` |
| **Ground mesh** | The 3D ground built as one triangle mesh cut from the grading plan (`groundMesh.ts`), replacing the old lattice. Steps 1 to 10 in `ground-mesh/build-plan.md`; 1 to 8 are on `main` |
| **GRD-1 stage B** | The ledger row for the ground-mesh build |
| **Looks: Review / Illustrated** | The two 3D looks. Review is the plain look (`review` in code and harness); Illustrated is the rendered look (`rendering` in code and harness) |
| **Harness tables T1 to T15** | The grade harness's tables. T1 a 20 ft lattice against the plan; T2 height seen above the plan; T3 curbs (share curbed, reveal); T4 edge steps; T5 street and walk slopes; T6 walks and paving; T7 stoops and aprons; T8 buildings against the ground 1 ft out; **T9 flicker** (two surfaces within 1/4 in, which shimmer); T10 build time; **T1b** the key gate, drawn ground against the plan (share of points over 1 in and over 6 in, p99, max); T11 triangles and `stats`; T12 ground drawn twice, holes, open edges, slits; **T13** curbs at their own line, pad rings, walls; T14 off-parcel paving in the mapped right-of-way (designed, not built); T15 water away from homes (only on branch `drain`) |
| **Slits** | Thin gaps between two mesh pieces that should share an edge; you see the sky or black through them. Gate: 0 |
| **Open edges** | Mesh edges used by only one triangle where two should meet. Gate: 0 |
| **Near-wall points** | Points of the drawn ground within 3 ft of a wall, checked against the plan; a gate on wall work (p95 in inches) |
| **stats.steps** | The mesh's list of places where the plan steps 6 in or more inside a small cell on no line the mesh was given (no wall there), so the mesh draws a ramp. Labels say why: `PLAN_NO_LINE`, `PLAN_OFF_LINE`, `PLAN_SQUARES` (the 1 cm memo) |
| **1 cm memo** | The cache of plan reads keyed to 1 cm squares (pitfall 1) |
| **Tie-in** | The 3:1 slope from a pad, walk or street to the existing ground, reaching at most 60 ft |
| **Pad** | The flat graded area a building stands on; its floor height comes from the engine |
| **Drive mouth** | Where a site drive meets the public street |
| **Frontage** | The parcel's edge along a public street; the frontage walk is the public sidewalk there |
| **Engine** | The Postgres functions that make the plan. "Engine half" of an item is the database part |
| **Switch** | A `training.ai_config` key that turns an engine change on or off |
| **Release** | A recorded engine change (name like `court_drive_tie_off_2026-12-11`) in `RELEASES.md` |
| **solver-floors** | The CI job that runs the live engine on parcel 553450 and checks floors |
| **fixture-gate** | The CI job that runs the app against committed engine answers (a mock database) |
| **Plates draw N of M** | The floor plates fit N homes where the plan holds M. The rule: raise N to M |
| **UZO** | Nashville's Urban Zoning Overlay (it removes the code parking requirement in its area) |
| **MUG, RM40, R6, ...** | Nashville zoning districts |
| **Batch N** | A group of scope items in `CURSOR_SCOPE.md` built together |
| **Decision N** | An owner decision in `CURSOR_SCOPE.md` section 4 |
| **Main session, engine thread, parking thread** | The three Claude workers (section 1) |
| **live_vNNN** | The main session's live-check reports after PR NNN (in its scratch folder, not in the repo; findings are copied into the ledger) |

---

## 10. How to report back to the owner

- Plain words, short. Feet, inches, sq ft, CY, dollars. No internal tags without saying what they are.
- Always three lists: **on live and seen** (with the build stamp and what you saw), **merged but not yet seen on
  live**, **in progress** (branch or PR, what is left).
- Say what limits the home count and how many homes it costs whenever a count is involved.
- For grading or 3D changes, give the harness before and after on every plan (or say which plans and why not).
- Quote `solver-floors` (passed or failed, homes and seconds at 553450).
- If you could not do something (no live access, a check you could not run, an engine change needed), say so plainly
  and say who can.
- Ask before: any live run, anything owned by another worker, any engine change, any owner decision.
