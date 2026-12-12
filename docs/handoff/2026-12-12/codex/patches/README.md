# Patches of unmerged branches, 2026-12-12

Six `git format-patch` series from the main Claude session's local branches. **None of these branches exists on
GitHub**; these files are the only copy outside that session. They are here so the work is not lost and so another
worker can read it. **Do not merge any of them without the owner's word.** Mesh speed (`gm-speed`) and drainage
(`drain`) were still being worked in the main Claude session when this was written, and `drain`'s latest round is not
in its patch.

The patches do not record their base commit; the bases below were checked by applying each series in a throwaway clone.
All of them stop on conflicts with a plain `git am -3` onto `main` at `193440cd`:

- ledger-only conflicts: `gm-speed`, `gp-st`, `g487b`, `gp-mtv`;
- code conflicts: `drain` (`gradingReport.ts`, `terrain.ts`) and `g-487` (`entryWalk.ts`).

For a ledger-only conflict, keep `main`'s ledger and write the row again by hand:

```bash
git checkout HEAD -- docs/SITE_AUDIT_LEDGER.md && git add docs/SITE_AUDIT_LEDGER.md && git am --continue
```

(or resolve the conflict blocks with `../tools/ledger_merge.py.txt`). To read a series without applying it:
`grep '^Subject:' <file>.patch`, or apply it on its base in a scratch worktree
(from the repo root: `git worktree add /tmp/p <base> && git -C /tmp/p am "$PWD/docs/handoff/2026-12-12/codex/patches/<file>.patch"`).

| Patch | Commits | Base (applies cleanly there) | Dates (UTC) | Onto `main` `193440cd` | Verdict |
|---|---|---|---|---|---|
| `gm-speed.patch` | 12 | `bd0a0e66` (a #569 commit) | 12-11 22:51 to 12-12 02:12 | ledger only (commits 07, 12) | **Continue, then apply first** (main session) |
| `drain.patch` | 6 | `f8ac1ca0` (the #569 merge) | 12-12 00:50 to 02:47 | code conflicts + ledger | **Continue round 4, apply after gm-speed** (main session) |
| `g487b.patch` | 3 | `801e69c1` (the #585 merge) | 12-12 00:23 to 02:43 | ledger only (commit 3) | **Basis of the 1011 redo, after drainage**; do not merge as is |
| `gp-st.patch` | 7 | `fadb79dc` | 12-11 17:09 to 20:40 | ledger only (commit 7); after gm-speed, code conflicts in `terrain.ts` | **Take in pieces**: exact read, then `stepWalls` |
| `gp-mtv.patch` | 6 | `1d79fa53` (the #507 merge) | 12-11 17:18 to 20:41 | ledger only (commits 2, 4, 6) | **Discard** (engine change C replaces it) |
| `g-487.patch` | 11 | `1d79fa53` | 12-11 19:17 to 22:31 | code conflict at commit 02 (`entryWalk.ts`, 8 hunks) | **Discard as a branch; port four pieces** |

Combinations tried: gm-speed then gp-st conflicts in `terrain.ts` (both rewrite the memo and the reads); gm-speed then
drain conflicts in `terrain.ts` and `gradingReport.ts`; drain then g487b conflicts in `terrain.ts`, `gradingReport.ts`,
`terraceStrip.test.ts` and the ledger.

Suggested order (each one branch, one PR, measured with the grade harness on all plans before and after):
1. gm-speed; 2. the exact read from gp-st folded into gm-speed's memo; 3. drain (round 4); 4. gp-st `stepWalls`;
5. the 1011 redo from g487b plus the g-487 pieces; 6. the app side of engine change B (`mapped_streets`, harness T14,
`INFERRED_STREET_CURBS` back on).

Paths below are under `src/features/site-plan/`.

---

## gm-speed: ground mesh speed (GRD-1 stage B, SPD-5 step 2, SPD-6)

Owner: main Claude session, running at writing.

What it does, by commit:
- 01 cheaper plan reads: flat-array station lookup; `CentimetreMemo` (open addressing, key and value side by side,
  sized to the graded window); edge pruning in `awayFrom`.
- 02 the wall scan reads each metre square from arrays, not Maps (`stepWalls`). This is SPD-6.
- 03 a plan shown again after another keeps its grading and its ground mesh (the last three plans, `modelPark`). This
  is SPD-5 step 2. Checked by a unit test only, not in a browser.
- 04 `readsBy` / `wallChecks` stats.
- 05 a read of the designed ground looks only at near items (8 m, about 26 ft, squares).
- 06, 08, 10 street distance and street station pruning, with an exact-tie fix (fuzz: 0 of 240,000 differ); only
  candidate segments from a 4 m (13 ft) grid.
- 09 the mesh's passes are written once, at module level (stops V8 recompiling them every build).
- 11 a read of the designed ground costs about one lookup (caches the last point; stops the double read off the
  property).
- 07, 12 ledger rows (drop them; write one new row).

Claims: every plan read is bit for bit `main`'s (hash of all mesh reads); the harness output is equal apart from the two
new stat fields.

Last numbers (round 2): plan reads Bowfield 340 to 255 ms, 2400 W Heiman 335 to 260 ms; whole Review build Bowfield
3,054 to 1,733 ms, Heiman 6,359 to 3,052 ms; T11 2400 W Heiman 190,807 triangles (gate 200,000); T10 under `runs/final`
on every plan. **Not met:** mesh stage at most 1.15 times step 5 (Bowfield 1.41x to 1.88x, Heiman 1.13x to 1.23x).

Open: fewer triangles in emit; a Web Worker (blocked: the plan function cannot cross to a worker); the three-plan cache
unchecked in a browser; the memo keeps the 1 cm read-order bug.

Use: the safest of the six (changes no output). Apply first, dropping both ledger commits; gate on the harness being
equal on all eight plans.

## drain: water away from every home (GRD-16)

Owner: main Claude session, round 4 running (an uncommitted change in its worktree, **not in this patch**). GRD-16 is
not yet a row in the ledger on `main`; commit 6 adds it.

What it does: new `render3d/drainAway.ts`; harness T15 (rays every 2 ft round each wall, 10 ft out); a Grading tab
check "Ground falls away from homes" (`gradingReport.ts`, `GradingPanel.tsx`). Round 3 rules: the lawn meets a wall
with no walk 6 in below the floor (IRC R404.1.6) and falls 5% for 10 ft; side yards under 20 ft drain to a 2% swale; a
pad stands its yard's fall over the walk and the street or paving beside it; pads are never lowered; a townhome row
below the paving beside it is raised, at most 3 ft; round 2's paving warp removed and the drive rule back to the 12%
limit; where the ground cannot fall, a trench drain, swale or area drain is drawn. Apartment plans keep walks level
with the floor, drawn as trench drains (405 to 1,239 ft a plan).

T15, main to branch (drains / drawn exceptions / open): Bowfield 89.1 to 96.5% / 3.5% / 0%; 2400 W Heiman 83.2 to
93.8% / 6.3% / 0%; Union Hill 94.6 to 96.1% / 3.9% / 0%; 2622 W Heiman 31.0 to 73.8% / 26.2% / 0%; 1023 21st 0% /
83.4% / **16.6%** (an amenity building inside the hull is not read).

Regressions: 2622 W Heiman drive curb max 6.6 to 10.5 in; 1023 21st T1b over 1 in 0.2 to 0.4%; build time Union Hill
+25 to 33%, 2622 W Heiman +16 to 64%.

Owner cost decision: raising pads adds import. Bowfield 13,972 to 24,345 CY ($1.47M to $1.92M site work); 2400 W
Heiman 1,318 to 6,116 CY ($472K to $618K). The alternative is a front swale with area drains.

Conflicts onto `main`: commit 2 `gradingReport.ts` (main added `alleyPolys` / `drivePolys` where the patch adds
`drainCheck`: keep both blocks); commit 6 `terrain.ts` (moves the `drainage?` field in `Grade`: trivial); the ledger.

## g487b: 1011 21st Ave N lawn, grading plan only (GRD-15, round 3)

Owner: main Claude session. Failed review (with g-487) three times.

What it does: `terraceStrip` and `stripWalls` in `terrain.ts`, used by `gradeSite`. Round a building whose doors walk
to the frontage, the lawn is one 3:1 plane per face from the floor down to the frontage walk; a low wall (up to 3 ft)
takes the rest, and a retaining wall where the walk is up to a storey (10 ft) off the floor; beyond a storey nothing is
drawn and the Grading tab check fails. Steps round a building are drawn as walls.

Numbers: seven plans equal `main`. 1011: T1b over 1 in 278 to 262 stations, max 26.2 to 15.1 in; walls 0 to 16 (247 ft,
tallest 4 ft 4 in, $35,220). 468 Ponder: T1b max 30.6 to 4.4 in.

Still open: a ragged band at the north faces (the mesh's contact face); a dark channel along the east frontage walk (the
walk is 4 to 7 in above the street's ground at the line); a grass shard at the new wall's end; the north faces stand 3
ft 5 in to 4 ft 4 in above the street walk (engine placement).

Use: do not merge as is. Redo after drainage lands. Expect heavy `terrain.ts` and `gradingReport.ts` conflicts once
drain is in.

## gp-st: street-subdivision grading-plan defects

Owner: main Claude session. Failed review.

What it does, by commit:
- 1 `exactMemo` (new `planMemo.ts`): exact reads at `gradeDesigned`, `gradeSite` and the parcel-line tie. Keeps the
  last point per 1 cm square and checks the point itself, which fixes the 1 cm read-order bug. Also a faster `awayFrom`.
- 2 the tie-in conflict rule; 3 reverts it (drop both).
- 4 tests that both graders read the plan exactly.
- 5 `stepWalls` traces each wall through the actual step points, follows bends and the property line, and walls steps
  down to 8 in where tie-ins cannot meet and where a tie-in is cut off at the line.
- 6 walls worked out when first read.
- 7 ledger.

Numbers: plan heights, earthwork and homes unchanged on all eight plans. Wall takeoff: Bowfield $381,212 to $341,452;
2400 W Heiman $56,374 to $63,683; Union Hill $8,591 to $7,566.

Gates missed: near-wall p95 at Bowfield 0.37 to 0.38 in (Review) and 0.48 to 0.50 in (Illustrated); Union Hill T1b max
12.4 to 14.9 in at the parcel corner.

Still open: steps where tie-ins begin to conflict (77 at Bowfield, 106 at Heiman, 26 at Union Hill); the ends of the 60
ft reach; the Bowfield parcel corner (17.5, -115.9 in plan metres); the Bowfield dark wedge (12 to 17 in past wall 157)
and the double step at (25.8, -120.9), which commit 5 walls but no reviewed run has seen.

Use: commits 1 and 4 first, as their own PR on top of gm-speed, ported into gm-speed's `CentimetreMemo` (check the
stored point, not only the key) rather than adding a second memo. That is a real `terrain.ts` conflict: merge by
hand. Then commits 5 and 6 as a separate step, measured on the three subdivisions.

## gp-mtv: Mt View court lowered on the app side

Owner: none (superseded). Failed review rounds 3 and 4; round 5 not merged.

What it does: `refitCourtToStreet` in `parcelLineTie` and `gradeSite` lowers the court 9.4 ft so the drive is 12%. It
moves Building 1's floor 9.4 ft off the engine's (620.5 to 611.0 ft), adds about 51 walls ($59,254 to $170,641), and
turns the cut/fill balance from 4,948 CY import to 8,407 CY export.

Use: **discard.** The engine owns this: engine change C is applied and off. Its blocker is the drive-mouth tolerance
(app drives stop 3.0 ft inside the parcel line; C looks within 2 ft).

## g-487: 1011 21st Ave N, first attempt (GRD-15)

Owner: main Claude session. Failed review; superseded by g487b.

What it does, by commit: 01 adds the ninth harness plan `mf487850`; 02 door walks budgeted by work, not the clock (40,000
checks, 2,500 points, 200 profiles), designed once per site rather than once per balancing pass; 03 a building's strip
falls 3:1 to a lower walk; 05 frontage walk on the street edges (`api/parcelFrontage.ts` `streetFrontageLine`: uses the
planner context's `streets_geom_2274` when `fn_parcel_frontage` fell back to the parcel fabric; frontage breaks 10 to
4); 06 door walks join earlier walks; 07 drops the property-line band; 09 walls round building-walk corners and
`grade.plinths`; `walkBends` fold lines passed to the mesh as creases; 10 street ribbons stop 3/4 in off buildings and the
property line (the north-face sawtooth); 04, 08, 11 ledger.

Why it failed: it changed other plans (Mt View walls 115 to 287 ft, Ponder regressions, a walk cross-slope of 119%,
grass shards).

Use: discard the branch. None of `streetFrontageLine`, `walkBends`, `plinths` or the work-counted budget is on `main`.
Port as small PRs on current `main`:
- (a) commit 01, the `mf487850` harness plan (applies alone; free for any worker);
- (b) commit 05, frontage on the street edges (ask the main session: 1011 is its area);
- (c) commit 10's ribbon clip at buildings and the property line (main session's area);
- (d) commit 02, the work-counted entry-walk budget. Conflicts with #573 and Cursor's open #576: reconcile with #576's
  owner first.
