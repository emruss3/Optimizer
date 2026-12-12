# Engine change: the building code reads the stories the plan draws

Owner, 2026-12-11, on the Building stack of 1011 21st Ave N (487850, MUG, two 6-story apartment bars, 127 homes) on
live: "You have to have vertical circulation. Is this you or the engine?"

Status: proposal only. Nothing was applied, created or changed on the live database. Every figure below is from
read-only calls on 2026-12-11 (owner channel: SELECT, catalog reads, `pg_get_functiondef`, and the STABLE function
`fn_mf_building_code` called on stored or captured plans; no plan engine was run). Files: `proposal.sql` (the
migration), `tests.sql` (the calls, with the values before), this document.

## Short answer

- **It is the engine.** `fn_mf_building_code` takes each bar's height from `residential_levels`, then `stories`, then
  `metrics.stories`, then 1. The engine's own generator (`mf_max_gsf_v1`, the plan the app shows when neither the
  frontage drafter nor the podium drafter wins) writes the height as `floors`, on each bar and in `metrics`. It never
  writes `stories`. So every bar of every such plan is coded as 1 story: 0 exit stairs ("one story: exits are doors at
  grade"), no elevator, 0 cars, and `homes_per_floor` equal to all the building's homes (64 and 63 at 487850).
- The app is doing what it was built to do: its floor plates draw exactly the engine's stairs and elevator
  (`src/features/site-plan/api/generateMfPlan.ts` `engineEntryProps`, owner ruling 12-09), so a 6-story plate drew no
  core. The app has no check that the engine's code program matches the floors it is drawing (see section 5).
- The fix is one line in `fn_mf_building_code`: read `floors` after `residential_levels` and `stories`, and
  `metrics.floors` after `metrics.stories`. `fn_mf_unit_program_feedback` already reads `floors` this way. Behind
  `training.ai_config` `mf_building_program.stories_from_floors` (false as delivered) or `set_config('mf.bc_floors',
  'on' | 'off', true)` for one transaction.
- With it on, 487850's two buildings each get 6 stories, two exit stairs (128 ft apart, 52 ft required), one elevator
  car and 11 homes a floor, and the code is still `ok`. Homes, unit mix, geometry and metrics do not move: the
  function only annotates buildings. No home is lost.
- The massing program's `podium_5_over_1` is **not** the cause. It is a label inside
  `massing_program.max_buildout.construction_type` (the max-buildout study's assumed construction); nothing in
  `fn_mf_building_code` or its caller reads it. It is a mislabel of its own (section 4).

## Corrections and surprises, first

1. **`fn_engine_drift` does not watch this function.** `training.engine_function_hash` has no row for
   `fn_mf_building_code` or `fn_generate_mf_site_plan_v2_app` (the only multifamily function it lists is
   `fn_generate_mf_site_plan_v2`). The md5 check in the DO block is the only guard. Drift was empty at reading.
2. **Every engine-drawn apartment plan has had no stairs or elevator since the building code went on (2026-12-09),
   not only 487850.** 2- and 3-story engine plans also lost their exit stairs (a 2-story bar with more than 4 homes a
   floor needs two). Counts in section 2.
3. **`homes_per_floor` is wrong by the same cause**: 64 on a 6-story building (should be 11). The app's floor schedule
   check (`render3d/floorSchedule.ts`) reads it; the engine's own floor schedule (`fn_mf_attach_floor_schedule`) is
   off (`mf_floor_schedule.on` false) and reads `floors` itself, so it is not affected.
4. **No price moves through the app today.** The pro forma prices elevators on their own line only for product
   `mf_garden`, from `building_code.elevator_cars`; the app's financials request for 487850 carried no
   `building_code` and was priced as `mf_podium` (captured `017_POST_fn_plan_financials_app`). After the flip, an
   `mf_garden` plan that is sent with its building code would gain the elevator line; none was seen on this path.
5. **Surface-parked 6-story bars are priced as `mf_podium`** in that capture. Not part of this change and not
   investigated; noted for the parking and pricing work (the plan draws no podium).
6. **New code issues will show on some plans after the flip.** Over the 55 stored engine plans: `small_elevator_building`
   on 16 buildings (an elevator building under the 40-home minimum on a multi-building plan) and
   `stairs_and_elevator_do_not_fit` on 4. These are reported only; nothing in the app path acts on `building_code.ok`
   or its issues, so no plan is redrawn and no home is lost. They are true findings that the 1-story reading hid.
7. **The patched source was not compiled on live** (read-only). The DO block compiles it, runs its self-checks and rolls
   back on any failure. Reviewer, 2026-12-12: the migration was run on a throwaway local Postgres 16 + PostGIS holding
   the live source byte for byte (md5 `c54d5aac…`) and the live configuration: it compiled, every self-check passed,
   and the new md5 is `f6476c34cb2d226c85aaa629b615a0ef`. A second run refuses (md5 changed); with the switch off the
   fixture gives building_code md5 `8da9e253…` as today; the configuration flag on gives 6 stories and 2 cars; the
   transaction switch `off` overrides the flag.

## 1. What the live engine returns today

`fn_engine_call('fn_generate_mf_site_plan_v2_app', {p_ogc_fid: 487850, seed 1, persist true})`, captured from the
live site (`scratchpad/audit/live_v565/net/015_POST_fn_engine_call.json`): generator `mf_max_gsf_v1`, 127 homes,
`metrics.floors` 6 (no `metrics.stories`), two bars, each `floors: 6`, no `stories`, no `residential_levels`.

| Building | Homes | Floors drawn | `building_code.stories` | Exit stairs | Elevator | Cars | Homes a floor |
|---|---|---|---|---|---|---|---|
| A (structure 1) | 64 | 6 | 1 | 0 | no | 0 | 64 |
| B (structure 2) | 63 | 6 | 1 | 0 | no | 0 | 63 |

`tests.sql` B1 reproduces this exactly from a fixture of that plan (building_code md5
`8da9e2538985dcdfa3f691408ce99b3e`), and shows the emulated fix.

The line in `fn_mf_building_code` (md5 `c54d5aacd5781576126e6738930bf992`):

```sql
greatest(1, coalesce(nullif(x->>'residential_levels', '')::numeric, nullif(x->>'stories', '')::numeric,
                     nullif(p_plan #>> '{metrics,stories}', '')::numeric, 1)::int) bfl,
```

Who writes which key (stored plans, `training.mf_bldg_scale_run`, `mf_ai_design_cache`, `siteplanner_candidate`):

| Generator | Per bar | In metrics | Coded right today |
|---|---|---|---|
| `mf_max_gsf_v1` (engine default) | `floors` | `floors` | **No: always 1 story** |
| `mf_frontage_v2` (frontage drafter) | `stories` | `stories` | Yes |
| `seed_v2` | `stories` | `stories` | Yes |
| `podium_v1` | `stories` / `residential_levels` | `stories` | Yes |
| `wrap_v1` | `residential_levels`, `stories` | `stories` | Yes (a wrap is one building at its tallest leg, by design) |

## 2. How many plans are affected

Read-only counts (`tests.sql` B2, B3):

| Where | Plans | Wrong | Detail |
|---|---|---|---|
| `training.mf_bldg_scale_run`, stored codes | 212 with a code | **42 (all `mf_max_gsf_v1`)**, 14 parcels, 152 buildings | 25 plans draw 4+ stories with no elevator. `mf_frontage_v2` 91, `seed_v2` 61, `wrap_v1` 18: 0 wrong |
| same, recomputed with today's function | 55 `mf_max_gsf_v1` | **55**, 199 buildings all 1 story | drawn: 104 at 2 st, 30 at 3, 9 at 4, 32 at 5, 24 at 6 |
| `training.mf_parking_fresh_out` | 4 `mf_max_gsf_v1` | 4 | 487850, 6 stories drawn, 1 read |
| `training.mf_ai_design_cache` | 4 with a code | 0 | frontage drafts |
| `public.siteplanner_candidate` (the app's stored candidates; metrics only, no code stored) | 404 `mf_max_gsf_v1` | 391 at 2+ floors (stairs missing), 284 at 4+ (elevator missing) | since 2026-12-09: 23 at 2+ floors, 22 at 4+; last 2026-12-11 22:59 UTC |

The app's answers are not stored with their buildings, so "affected" on live means: every time the app shows an
`mf_max_gsf_v1` plan at 2 or more floors, the plates draw the wrong core. Plans won by the frontage or podium drafter
are coded correctly.

Emulated fix over the 55 stored engine plans (B3): 1-story readings 199 to 0; exit stairs 0 to 398; elevator buildings
0 to 65, cars 0 to 69; plans with `building_code.ok` 35 to 35; everything outside `buildings` and `building_code`
identical; homes per bar identical.

## 3. The change

One migration (`proposal.sql`): a DO block that patches `public.fn_mf_building_code(jsonb)` at three anchors, then one
update to the configuration row.

| Anchor | Where (live source, md5 c54d5aac…) | Occurrences | Replaced by |
|---|---|---|---|
| a0 `all_issues jsonb := '[]'::jsonb; out jsonb := '[]'::jsonb; summ jsonb := '[]'::jsonb; k int := 0;` | declarations | 1 | the same plus `use_fl boolean;` |
| a1 `  plan_u := coalesce(nullif(p_plan #>> '{metrics,units}', '')::numeric, 0);` | first statement after the guard | 1 | the same, then `use_fl :=` the switch |
| a2 the `bfl` expression above | the structures loop | 1 | the same with `case when use_fl then nullif(x->>'floors','')::numeric end` after `stories`, and `case when use_fl then nullif(p_plan #>> '{metrics,floors}','')::numeric end` after `metrics.stories` |

The DO block refuses to run if the md5 is not `c54d5aacd5781576126e6738930bf992`, or if `use_fl`,
`stories_from_floors` or `mf.bc_floors` already occur in the source, or if the 487850 fixture no longer reads as 1
story before the change.

Switch: `training.ai_config` `mf_building_program.stories_from_floors` (absent or false = off; read through
`fn_mf_building_program_cfg()`, which already merges that row), or `set_config('mf.bc_floors', 'on' | 'off', true)`.
The configuration update adds `"stories_from_floors": false` and a sentence under `value.source.stories_from_floors`
(this row keeps its per-key sources inside `value.source`).

Order of reading with the switch on: `residential_levels`, `stories`, `floors`, `metrics.stories`, `metrics.floors`, 1.
A plan that carries `residential_levels` or `stories` reads the same as today, so the frontage, seed, podium and wrap
plans do not move. In a podium plan `floors` could count the garage level; it is never reached there because those
plans carry `residential_levels` and `stories`.

Why here and not in the generator: the generator (`fn_generate_mf_site_plan_v2_engine` and the `mf_max_gsf_v1`
solver) is large and other readers already accept `floors` (`fn_mf_unit_program_feedback`, `fn_mf_floor_schedule`);
the defect is the one reader that does not. Writing `stories` into the generator's bars as well would also work, but
it touches the heaviest function and every stored-plan reader, for the same result.

### The self-check inside the migration

The DO block runs `fn_mf_building_code` on fixture F (the 487850 plan as live returned it) and fixture S (F with
`stories` set) before the patch, then after it with the switch forced off and forced on, all in one transaction. It
raises, and the whole migration rolls back, unless: off gives exactly the old results for F and S; on gives S
unchanged, and F two buildings each at 6 stories, 2 exit stairs, an elevator with 1 car, 11 homes a floor, `ok` true,
2 cars on the plan, the same homes per bar, and nothing else in the plan changed.

## 4. The `podium_5_over_1` label

`massing_program.max_buildout.construction_type = {"type": "podium_5_over_1", "description": "5 wood over 1 concrete
(IBC 510) — urban standard"}` sits next to `frontier_basis: "surface_parking"` and a 6-story surface-parked program
in the same object. It is the max-buildout study's construction assumption for a 6-story building, not a description
of this plan, which draws two surface-parked 6-story bars. Nothing in the building code or its caller reads it, so it
is not the cause. It is misleading on its own and, with surprise 5 (the plan priced as `mf_podium`), worth checking
in the parking and pricing work: a 6-story surface-parked bar is wood over a concrete first floor or Type III, and
the code program after this fix says "elevator, Type III or over a podium" for it.

## 5. What the app should do

Nothing has to change for the fix to show: once the switch is on, `exit_stairs`, `elevator` and
`building_code.elevator_cars` arrive as 2, true and 1 on each 6-story bar, and the plates draw them.

A guard is still worth adding in the app (main session's call): `engineEntryProps` takes the engine's stairs and
elevator whenever `exit_stairs` is a number. If `building_code.stories` differs from the floors the app is drawing,
the engine's program is for another building; the plate should fall back to the shared interior rulebook (two stairs
above 3 stories or 4 homes a floor; an elevator at 4+ stories, cars by homes) and say so, rather than draw no core.
That would have shown the right core today and will catch the next key mismatch.

## 6. Tests and release

`tests.sql`:

- A: fingerprint, anchors, switch, drift, grants, who calls and reads the code (free).
- B: before, and the fix emulated: 487850 fixture (B1), affected-plan counts (B2), the emulated fix over the 55
  stored engine plans (B3).
- C: after the apply, owner channel: switch off gives the same bytes; switch on for one call gives the B1 and B3
  emulated values.
- D: through PostgREST as anon with the switch off: `fn_mf_building_code` on fixture F, HTTP 200 and the B1 values.
- E: after the flip, through PostgREST as anon: D again (6 stories, 2 stairs, an elevator each); the full browser path
  for 487850 through `fn_engine_call` (one heavy call, alone); the cold path, 1000 21st Ave N (659626, MUG, 2.1 ac,
  nothing cached); then the live site, Building stack of 1011 21st Ave N, floor R2 of Building A.

Release steps (skill `optimizer-engine-work` section 5):

1. Before: `select * from training.fn_engine_drift();` empty, and the A1 md5 is `c54d5aacd5781576126e6738930bf992`.
2. `apply_migration` `mf_building_code_floors_off_2026_12_11` with `proposal.sql` (it raises a notice with the new md5).
3. `select training.fn_engine_record_release('mf_building_code_floors_off_2026-12-11');` then, in a separate call,
   `fn_engine_drift()` empty. It does not cover this function, so record the new md5 by hand.
4. `tests.sql` C and D. If they pass, `apply_migration` `mf_building_code_floors_on_2026_12_11` (the one-line update
   in `proposal.sql`), record `mf_building_code_floors_on_2026-12-11`, run E.
5. Export the new source next to this file as `fn_mf_building_code_<md5>.sql`, add a row to the releases record and
   the ledger. The item is done when it is on live and the Building stack of 1011 21st Ave N shows two stairs and an
   elevator on every floor of both buildings.

Undo: set `stories_from_floors` back to false. The function then returns exactly what it returns today.

## Open

- The app guard in section 5.
- `fn_engine_drift` does not cover `fn_mf_building_code`, `fn_generate_mf_site_plan_v2_app` or the other multifamily
  post-passes; adding them is its own change.
- The `podium_5_over_1` label and the `mf_podium` pricing of surface-parked bars (section 4, surprise 5).
