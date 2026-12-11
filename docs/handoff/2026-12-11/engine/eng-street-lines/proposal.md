# ENG-B: mapped street lines for the planner

Date: 2026-12-11. This was read-only work on the live project (okxrvetbzpoazrybhcqj). Nothing was applied, created or
changed there. The only part of the new code that has run is its query, run as a plain SELECT.

Files:
- `proposal.sql`: the change. Apply it as one migration.
- `tests.sql`: the calls to run before and after, with the values measured before.
- This document.

The diagnosis this follows is in `audit/p487850/street-hill.md` in the session scratch folder. Its sections 4 and 7 set
out the app fix and the T14 gate.

## Short answer

- **What the owner sees.** The owner sees "a street that's not part of the parcel w/ a huge hill in the middle", "a bunch"
  of times. The app paves any gap of up to 105 ft between the parcels that `fn_planner_neighbors` returns, and nothing
  checks that a street is mapped there. At 1011 and 1023 21st Ave N and at 2400 W Heiman St, the gap is the Nashville &
  Eastern rail corridor, on an embankment about 20 ft high.
- **The app fix needs mapped streets the database does not hand over today.** The fix is to pave outside the parcel only
  inside a mapped right-of-way, within 31 ft of a mapped centre line. But `fn_planner_neighbors.roads` reads OSM
  `public.roads` only. That table holds **68 lines, all in one box of about 1.7 by 1.0 miles round Meharry Blvd and 21st
  Ave N**, loaded 2025-10-10. So 8 of the 10 harness parcels have no OSM street within 1,000 ft. The Census TIGER lines
  in `public.transport_line_2274` cover all ten.
- **The change.**
  - One parameter, off by default.
  - One new function: `public.fn_planner_street_lines`.
  - Three edits to `public.fn_planner_neighbors`.
  - With the parameter on, the response gains `mapped_streets` (TIGER street centre lines not already in `roads`) and
    `rails`, plus a count and a one-line basis.
  - `roads` is unchanged unless a second flag asks for the merge. Only new keys are added.
  - With the parameter off, the output is byte-identical. The patch checks this on three parcels while it applies, and
    raises if not.
- **Measured on the ten parcels.** The new query was run as a SELECT:
  - 2 to 16 TIGER street pieces kept per parcel, and every rail corridor in the diagnosis found.
  - 1.4 to 7.0 KB added to a response that is 16.8 to 60.1 KB today.
  - 29 to 102 ms of execution, plus about 35 ms of planning on a connection's first calls.
  - The call today takes 6 to 26 ms warm.
  - Budget: at most 150 ms and 10 KB added.
- **Surprise: the browser cannot read the new data through today's function.** `fn_planner_neighbors` runs as the caller
  (SECURITY INVOKER). The browser calls it as anon, and anon can read neither `transport_line_2274` (RLS on, no policy,
  no grant) nor `training.ai_config`. A patch that read them inline would return nothing, or fail, in the browser while
  passing on the owner channel. That is why the new function is SECURITY DEFINER.
- **No effect on home counts.** This changes no home count, no plan and no cost. It only changes the context the 3D and
  the grading draw outside the parcel.

## 1. What the function does today

`public.fn_planner_neighbors(p_ogc_fid integer, p_radius_ft numeric default 500)`:

| Property | Value |
|---|---|
| Language and volatility | plpgsql, STABLE |
| Security | SECURITY INVOKER |
| search_path | `pg_catalog, public, extensions` |
| Source | md5 `ce15d406a5b51bf12488a758d9ec6416`, 3,372 characters |
| EXECUTE granted to | anon, authenticated, service_role, postgres |
| Called by | no other database function (searched `pg_proc.prosrc`). The browser calls it from `api/neighbors.ts` with `p_radius_ft` 500. |

It returns `parcel_ogc_fid`, `radius_ft`, `basis`, and three lists:

- `parcels`: within `p_radius_ft`, capped by perimeter at 60 to 200.
- `buildings`: capped at 150 to 400.
- `roads`: OSM `public.roads` within 1,500 ft, `LIMIT 40` with no `ORDER BY`. Each road has `geom` (GeoJSON in EPSG:4326),
  `name` and `highway`.

The app reads `roads` into `contextRoads` and then into `data.roads`:
- `terrain.ts:855` profiles each one as a public street (`gradePublicStreets`).
- `neighbors.ts` keeps LineStrings only.

Today, on the owner channel (`tests.sql` B1):

| Parcel | OSM roads | Nearest OSM road | Response | ms (first / warm) |
|---|---|---|---|---|
| 487850 1011 21st Ave N | 34 | 20 ft | 47.5 KB | 78 / 12 |
| 553602 1023 21st Ave N | 37 | 4 ft | 49.6 KB | 18 / 14 |
| 550510 2400 W Heiman St | 3 | 1,083 ft | 60.1 KB | 23 / 18 |
| 682644 4701 Bowfield Dr | 0 | none | 53.2 KB | 26 / 21 |
| 660125 5525 Mt View Rd | 0 | none | 24.0 KB | 10 / 7 |
| 672526 0 Hickory Bend Dr | 0 | none | 59.3 KB | 22 / 18 |
| 680001 0 Union Hill Rd | 0 | none | 33.6 KB | 10 / 9 |
| 659512 451 Ponder Pl | 0 | none | 18.4 KB | 6 / 6 |
| 659461 468 Ponder Pl | 0 | none | 16.8 KB | 6 / 6 |
| 667574 2622 W Heiman St | 2 | 1,151 ft | 36.6 KB | 10 / 10 |

The md5 of each response is recorded in `tests.sql` B1.

## 2. The change (`proposal.sql`)

### 2.1 The parameter

`training.ai_config` key `planner_street_lines`. The value as inserted:

```json
{"on": false, "merge_into_roads": false,
 "street_mtfcc": ["S1100","S1200","S1400","S1630","S1640","S1730"],
 "dedup_ft": 30, "min_piece_ft": 10, "max_lines": 120}
```

There is also an optional `radius_ft`. When it is unset, the search runs to `p_radius_ft` + 200 ft, at least 700 ft and
at most 2,000 ft.

For a test on the owner channel there is a session override: `planner.street_lines` = `on` | `off`, for one
transaction. PostgREST cannot set it, so the browser only ever follows the row.

### 2.2 The new function

`public.fn_planner_street_lines(p_ogc_fid integer, p_radius_ft numeric default 500, p_osm_roads jsonb default '[]')`
returns jsonb.

How it is set up:
- plpgsql, STABLE, SECURITY DEFINER, with a fixed search_path (`pg_catalog, public, extensions, pg_temp`: pg_temp last, as a definer function should have it).
- It reads the parameter row. When the parameter is off it returns null at once, so the large query is not even planned.
- EXECUTE is granted to anon, authenticated and service_role, and revoked from PUBLIC. Anon needs it because
  `fn_planner_neighbors` runs as anon.
- Anyone with the public key can call it directly. It returns only public Census lines, or null while off. The radius is
  capped at 2,000 ft. `p_osm_roads` is read up to 60 elements.

What it does, when on:

1. **Candidates.** It takes every line in `transport_line_2274` whose MTFCC is in `street_mtfcc`, or whose kind is
   `rail`, within the search distance of the parcel. The search uses the GiST index on `geom_2274` (section 4).
2. **Clip.** It clips each candidate to the parcel's envelope grown by the search distance, with `ST_ClipByBox2D`.
   TIGER keeps long roads as single rows (one row of US Hwy 431 is 93,224 ft long). It then splits each result into
   LineStrings, because TIGER stores MultiLineStrings and the app drops anything that is not a LineString. Pieces under
   10 ft are dropped.
3. **De-duplication.** See 2.4.
4. **Output.** For each kept piece, nearest first and at most 120 per list:
   - `mapped_streets[]`: `{geom, name, highway, class, mtfcc, source: "tiger", distance_ft}`. `geom` is simplified to
     3 ft and written in EPSG:4326 to 6 decimals, the same form as `roads`. `highway` is an OSM-style tag, so a merged
     road looks like the ones the app already reads.
   - `rails[]`: `{geom, name, mtfcc, source, distance_ft}`.
   - `street_lines_counts`: `osm_roads`, `tiger_pieces`, `tiger_kept`, `tiger_dropped_on_osm`,
     `tiger_dropped_duplicate`, `rails`.
   - `street_lines_basis`: the rule in words.
   - `merge_into_roads`.

### 2.3 Which TIGER classes, and why

| MTFCC | TIGER meaning | Included | `class` / `highway` given |
|---|---|---|---|
| S1100 | Primary road (limited access) | yes | primary / motorway |
| S1200 | Secondary road (US and state highways) | yes | secondary / primary |
| S1400 | Local neighbourhood street | yes | local / residential |
| S1630 | Ramp | yes | ramp / motorway_link |
| S1640 | Service drive along a limited-access highway | yes | service_drive / tertiary |
| S1730 | Alley | yes | alley / service |
| S1500 | Vehicular trail (4WD) | no: unpaved | |
| S1710, S1720 | Walkway, stairway | no: not a street | |
| S1740 | Private road for service vehicles | no: not public right-of-way | |
| S1750 | Internal Census use | no | |
| S1780 | Parking lot road | no: not right-of-way | |
| S1820, S1830 | Bike path, bridle path | no | |
| R-class (R1011 here) | Railroad | own list `rails`, never in roads | |

Why these classes:
- The included classes are public right-of-way that is paved and has a centre-line profile. That is what the app may
  pave between parcels.
- Alleys are included because Nashville alleys are public right-of-way. At the two 21st Ave N parcels, alleys are the
  only lines TIGER adds. The app should use an alley's narrower right-of-way, by `class`.
- The list lives in the parameter, so it can change without a release.

Counts in the table today: S1400 18,836, S1730 1,547, S1630 778, S1740 521, R1011 885, S1200 357, S1640 242, S1780 172,
S1750 65, S1100 55, S1500 9, S1710 4. One S1400 row is sourced from OSM, as "road missing from TIGER", and is kept with
the rest.

### 2.4 The de-duplication rule

- **What "coincides" means.** A TIGER piece *coincides* with a line when its two ends, and its points at a quarter, a
  half and three quarters of its length, all lie within 30 ft of that line.
- **When a piece is dropped.** A piece is left out when it coincides with either of these:
  - the OSM lines this same call returns in `roads`. OSM wins, because the app already draws those.
  - a TIGER street piece ranked above it. The rank order is:
    1. MTFCC, in the order S1400, S1200, S1100, S1640, S1630, S1730;
    2. named before unnamed;
    3. a local name before a route number (names beginning "US Hwy", "State Hwy", "State Rte" or "I-");
    4. id.
- **A partial overlap keeps the piece whole.** The app unions right-of-way bands, so the overlap costs nothing.
- **Why 30 ft.** TIGER and OSM centre lines differ by a few feet to a few tens of feet, and a local street's half
  right-of-way is about 25 to 31 ft.

What it removed on the ten parcels (`tests.sql` B2):
- 6 and 7 TIGER pieces lying on OSM's 21st Ave N, Albion St, Alameda St, Meharry Blvd, Morena St and 24th Ave N.
- TIGER's concurrent routes. At 451 and 468 Ponder Pl, five coincident lines (Rosa L Parks Blvd, Metrocenter Blvd,
  US Hwy 41 Alt, US Hwy 41 (Alt) Scn, State Hwy 12) collapse to one, named Rosa L Parks Blvd.
- A misspelled copy: "Bowlfield Dr" lying on Bowfield Ct, at 4701 Bowfield.

I first wrote this rule as "80% of the length within a 30 ft buffer". It gave the same counts on all ten parcels but cost
several times more, so the five-point rule replaced it.

### 2.5 The edits to `fn_planner_neighbors`

The DO block checks the md5 of the live source first (it raises if the function changed since it was read), checks each anchor, and refuses a second run.

| Anchor | Text (exact, from the live source) | Count | Becomes |
|---|---|---|---|
| A1 | `  v_building_limit int;\nBEGIN\n` | 1 | adds `  v_extra jsonb;` |
| A2 | `  RETURN jsonb_build_object(\n    'parcel_ogc_fid', p_ogc_fid,\n` | 1 | first calls the new function, then the same RETURN |
| A3 | `    'roads', v_roads\n  );\nEND\n` | 1 | `    'roads', v_roads\n  ) \|\| coalesce(v_extra - 'merge_into_roads', '{}'::jsonb);\nEND\n` |

At A2, the call sits in its own `BEGIN ... EXCEPTION WHEN others` block. A fault in the new code is reported as
`street_lines_error` and never takes away the parcels, buildings or roads. When `merge_into_roads` is true,
`mapped_streets` is also appended to `roads`. The default is false.

After applying, the source should read md5 `61c97eadaadbc40ce41da6a7a114ee3b`, 4,154 characters. I computed this locally
from the exact live source (the bytes I fetched matched md5 `ce15d4...`) with the three replacements. `tests.sql` A1
confirms it.

The DO block checks itself, in this order:
1. It calls the function on 487850, 682644 and 660125 before the patch.
2. It applies the patch.
3. With the parameter off, the output must be identical as text on all three.
4. With `planner.street_lines = on` for the transaction:
   - each response must carry `mapped_streets` and `rails`, with no `street_lines_error`;
   - every existing key, `roads` included, must be unchanged;
   - 487850 must show at least 1 rail line (measured: the Nashville & Eastern RR, 49 ft off its line);
   - 682644 must show at least 10 mapped streets (measured: 16).

If any check fails, it raises, and the whole migration (row, new function and patch) rolls back.

## 3. Measured: what the new query returns (`tests.sql` B2)

The query is exactly the one in `proposal.sql`, with every parameter at its default. It ran as a plain SELECT, twice on
the ten parcels, with the same result both times (md5 of each object is in `tests.sql`).

| Parcel | OSM roads | TIGER kept (class) | Dropped on OSM | Dropped duplicate | Rails (distance) | Added | ms (1st / 2nd) |
|---|---|---|---|---|---|---|---|
| 487850 1011 21st Ave N | 34 | 14 (alley 11, local 3) | 6 | 0 | Nashville & Eastern RR 49 ft | 4.2 KB | 102 / 54 |
| 553602 1023 21st Ave N | 37 | 12 (alley 7, local 4, primary 1) | 7 | 0 | Nashville & Eastern RR 44 ft | 3.8 KB | 71 / 65 |
| 550510 2400 W Heiman St | 3 (over 1,000 ft) | 16 (local 13, alley 3) | 0 | 0 | 9 pieces: unnamed 20 ft, N&E RR 49 ft, seven more to 304 ft | 7.0 KB | 81 / 76 |
| 682644 4701 Bowfield Dr | 0 | 16 (local) | 0 | 2 | none | 6.4 KB | 96 / 92 |
| 660125 5525 Mt View Rd | 0 | 2 (local) | 0 | 0 | Csx Transportation 110 ft | 1.4 KB | 32 / 29 |
| 672526 0 Hickory Bend Dr | 0 | 14 (local) | 0 | 0 | none | 5.0 KB | 79 / 76 |
| 680001 0 Union Hill Rd | 0 | 9 (local 8, secondary 1) | 0 | 2 | none | 3.2 KB | 42 / 39 |
| 659512 451 Ponder Pl | 0 | 6 (local 5, secondary 1) | 0 | 4 | none | 2.8 KB | 35 / 35 |
| 659461 468 Ponder Pl | 0 | 7 (local 6, secondary 1) | 0 | 4 | none | 2.8 KB | 33 / 33 |
| 667574 2622 W Heiman St | 2 (over 1,000 ft) | 11 (local 7, alley 4) | 0 | 1 | none | 3.4 KB | 42 / 41 |

The streets nearest each parcel, all now mapped:

| Parcel | Nearest mapped streets |
|---|---|
| 4701 Bowfield | Bowfield Dr, Bowfield Rd and Richards Rd at 16 ft; Dowdy Dr at 42 ft; Bowfield Ct at 57 ft |
| 451 Ponder Pl | Athens Way at 16 ft; Ponder Pl at 21 ft |
| 468 Ponder Pl | Ponder Pl |
| 5525 Mt View Rd | Mount View Rd at 33 ft |
| 0 Hickory Bend Dr | Lakeland Dr at 45 ft |
| 0 Union Hill Rd | Chase Point Pl at 25 ft |
| 2622 W Heiman St | W Heiman St |

The 21st Ave N parcels:
- Their near streets are already in OSM. TIGER adds the alleys behind the block, from 121 ft out.
- Nothing is mapped along the rail side. That is correct: the gap there is the rail corridor.

2400 W Heiman is a rail-yard parcel:
- Its nearest street is Burch St, at 138 ft.
- Its address street, W Heiman St, is 820 ft away.

Not measured: the T14 numbers with these lines in the scene. That needs the app work in section 7. The diagnosis's T14
already counted TIGER lines as mapped, and still found 69,926 to 137,949 sq ft of paving outside any mapped
right-of-way, and 77,876 to 127,902 sq ft within 50 ft of rail, at the three rail sites. That is the paving the app clip
removes.

## 4. Indexes and time budget

**Indexes.** `transport_line_2274` has `transport_line_2274_gix` (GiST on `geom_2274`), the primary key, and a unique
index on `geom_hash`. The parcel lookup uses `idx_parcels_ogc_fid`, and the parcel geometry has `idx_parcels_geom_2274`.

The plan of the candidate search at 4701 Bowfield (`tests.sql` A5):
- Index Scan using `transport_line_2274_gix`.
- 16 rows kept, 19 removed by the distance filter.
- 106 shared buffers.
- 12.5 ms execution and 34.8 ms planning.

No new index is needed. The table is 23,436 rows and 14 MB.

Where the rest of the time goes:
- Reading and clipping long TIGER rows.
- The GeoJSON output.

The de-duplication is a small share. The 80%-buffer version cost about the same in total, because the time is in the
candidate read and the output, not the comparison.

**Budget**, from the owner channel:

| Case | Time | Size |
|---|---|---|
| Today | 6 to 26 ms warm, 78 ms on the session's first call | 16.8 to 60.1 KB |
| Off, after applying | today's, within noise: one keyed read of `training.ai_config` and one call that returns null (estimated; it cannot be timed before the function exists) | unchanged |
| On, measured on the ten parcels | 29 to 102 ms of execution added, plus about 35 ms of planning on each of a connection's first five calls (plpgsql custom plans) | 1.4 to 7.0 KB added |
| On, budget | at most 150 ms added and at most 250 ms per call in all | at most 10 KB added |

Over budget on some other parcel, lower `radius_ft` or `max_lines` in the parameter. Do not drop rails.

The browser calls this once per parcel opened, and caches the result (`neighbors.ts`). It is not in any time-budgeted
engine search.

The timings through PostgREST as anon have not been measured: see section 6.

## 5. Grants and the browser's path

| Object | anon can | Why it matters |
|---|---|---|
| `fn_planner_neighbors` | execute | SECURITY INVOKER: its queries run with anon's rights |
| `public.parcels` | select (policy `optimizer_parcels_read`) | today's lists work |
| `public.roads` | select (no RLS) | today's roads work |
| `public.transport_line_2274` | **nothing** (RLS on, no policy, no grant) | an inline TIGER query would return nothing or fail for the browser |
| `training.ai_config` | **nothing** (RLS on, no policy) | an inline parameter read would fail for the browser |
| `fn_planner_street_lines` (new) | execute (granted) | SECURITY DEFINER: reads both tables as its owner |

This repeats the 2026-11-17 and 2026-11-23 failure mode, where a change passed as the owner and failed in production.
`tests.sql` section C therefore calls the function through PostgREST with the publishable key.

## 6. Tests

Done, read-only, on live:
- `tests.sql` A1 to A5 and B1, B1b and B2, with the values recorded there.
- The anchor counts (1, 1, 1) were run as a query against the live source.
- The source bytes were fetched and their md5 matched.

Not done, because they need the apply or the publishable key:

| Test | What it checks |
|---|---|
| B3 | on for one transaction after applying |
| B4 | error paths unchanged |
| C1 | anon through PostgREST, off: body md5 before equals after, on all ten |
| C2 | cold path: parcels never called, as the first calls on a fresh connection |
| C3 | after turning on: roads all OSM, `mapped_streets` and `rails` as B2, within budget |
| C4 | anon may call the new function, and still cannot read the TIGER table |

The plpgsql wrapper and the DO block have not been compiled. A local PostgreSQL 16 was tried and could not be started
inside the scratch folder's permissions, and it has no PostGIS anyway. They are short, and the DO block refuses to
finish unless its own checks pass, so a mistake rolls the whole migration back.

## 7. What the app must then do, and where

The lane is **GRD-1 stage B, step 8** ("the surroundings and the public street tie", `ground-mesh/build-plan.md`). It is
on branch `gm-8` (worktree `gm/s8`), whose 8b adds `inferredStreetCurbs` along the same unmapped surfaces. This work
must land in step 8, before 8b's curbs go on, so that no curb is drawn along a rail corridor. The API change below rides
with it.

1. **`api/neighbors.ts`.**
   - Read `mapped_streets` (LineStrings, with `name`, `class`, `highway`, `source`) and `rails`.
   - Add `mappedStreets` and `rails` to `PlannerNeighbors`.
   - When the keys are absent (parameter off), behave exactly as today.
2. **Feed `data.roads` from `contextRoads` plus `mappedStreets`.** The callers that pass `contextRoads` are
   `Massing3D.tsx:118`, `RenderView.tsx:159`, `SiteWorkspace.tsx:4687` and `tieout/replay.ts:111`. They pass
   `contextMappedStreets` and `contextRails` too. Then:
   - `massingData.ts:894` builds `roads` from both, keeping `class`;
   - `terrain.ts:855` / `streetGrading.ts` profile every mapped street. That is what makes "the paving stands on the
     street's profile" true.
   - Leave `data.streetLines` for the plan's own designed streets, which `terrain.ts:905` treats differently (private
     lanes).
   - Use the narrower alley right-of-way for `class: "alley"`.
3. **Clip `inferredStreets` to the right-of-way** (`siteScene.ts:1339-1349`).
   - Intersect each `streetSurface` piece with the union of bands round every mapped centre line (`data.roads` including
     the mapped streets, and `data.streetLines`). The half-width is `STREET_CORRIDOR_M` (31 ft), less for alleys.
   - Subtract a 50 ft band round every rail line.
   - The rest of a gap is open ground at the plan's height (the survey, outside the parcel), not paving.
   - Put this behind a switch until T14 passes. Do the same in the old path's flat sheet (`siteScene.ts:1525`).
4. **Never pave or profile rails.** A ballast finish is optional and can come later.
5. **Harness** (`docs/audit/2026-12-10/grade-harness/`).
   - Recapture the plans' `opts` with the new lists, after the parameter is on. The captures hold `opts.contextRoads`
     today; add `contextMappedStreets` and `contextRails`. Recapture one plan at a time on live.
   - Add T14 to `measure.test.ts.txt` and `tables.py`, with this gate on every plan in both looks:

| T14 measure | Limit |
|---|---|
| Paving outside the parcel more than 31 ft from a mapped centre line | at most 500 sq ft |
| Paving within 50 ft of a mapped rail line | 0 sq ft |
| Worst hump above the smoothed centre-line profile, on paving inside a right-of-way | at most 1 ft |
| Worst hump anywhere on off-parcel paving | at most 2 ft |

   - Report the off-parcel paving *inside* the right-of-way before and after, so the gate cannot pass by deleting real
     streets.
   - Today the gate fails on 1011 and 1023 21st Ave N, 2400 W Heiman and 4701 Bowfield (diagnosis, section 6).
6. **On live.** After the deploy, look at 1011 21st Ave N in the 3D. There should be no grey surface on the rail side,
   and the open ground there should stand at the embankment's height. Also look at 4701 Bowfield and 451 Ponder Pl: their
   streets should still be paved, now from TIGER.
7. **Separate, grading plan.** At 1011 21st Ave N the plan steps 5.3 ft at the south-west parcel line, with no tie-in or
   wall (diagnosis, section 2). That belongs to the grading plan, not to this change.

## 8. Order of work

1. Main session: run `tests.sql` C1 now, before applying, to record the anon md5s. Apply `proposal.sql` as one
   migration. Then run A1, B1, B3, B4, C1 again, C2 and C4.
2. Record the release. `fn_engine_record_release` and `fn_engine_drift` do not cover these two functions (section 9),
   so also write both md5s into `RELEASES.md` and export both sources (`tests.sql` E1).
3. Turn the parameter on. This is safe before the app work, because `roads` does not change while `merge_into_roads` is
   false, and the app ignores the new keys. Then run C3.
4. App lane GRD-1 step 8: items 1 to 5 of section 7, T14 measured before and after, merged to `main`, seen on live
   (item 6).

## 9. Risks and open points

1. **Drift cannot see this change.** `training.fn_engine_drift()` and `fn_engine_record_release()` hash a fixed list
   (the sf_v1 and th_v3 engines, plus a few named functions). `fn_planner_neighbors` and the new function are not on it.
   - Recording a release captures nothing about this change, and a later edit to either function would go unnoticed.
   - Keep the md5s in `RELEASES.md`.
   - Adding these to that list is a separate change to a shared function. It is not proposed here.
2. **TIGER position.** TIGER centre lines can sit a few to a few tens of feet off the built street.
   - A 31 ft band is wide enough for the streets checked here: Bowfield, Ponder, Mt View and Union Hill lie 16 to 45 ft
     from their parcels.
   - A street drawn badly in TIGER would leave its edge unpaved. T14 reports the area inside the right-of-way, so this
     shows.
3. **Streets missing from both sources.** A real street that TIGER lacks will lose its paving once the clip is on. One
   such road was already added by hand from OSM ("road missing from TIGER"); that is the remedy.
4. **The interstate.** 1023 21st Ave N gets an S1100 piece (I-40) within 700 ft. The app should profile it, and not
   treat its gap as a local street. `class: "primary"` lets it.
5. **Rails at 2400 W Heiman** are nine pieces of yard track, most unnamed, from 20 ft. The 50 ft no-paving band round
   them will remove most of the inferred paving there. That is right for a rail yard.
6. **The OSM roads query keeps its `LIMIT 40` with no order.** At 68 rows in one area it returns all of them within
   1,500 ft. It was left unchanged so that the off output stays byte-identical. If `public.roads` is ever loaded
   city-wide, that query needs an order, a spatial index it can use, and a cap.
7. **`merge_into_roads`.** If an older app build is in use when this is set true, that build will start profiling and
   drawing TIGER streets as `roads` without the clip. Keep it false. The app should read `mapped_streets`.
8. **Not compiled before apply** (section 6). The DO block's own checks are the guard.
