# Podium plans: one bar when the plate is too narrow for a courtyard (release podium-single-bar-1)

Owner, 2026-12-01: "You keep creating wrap products that aren't realistic. The 2d and 3d designs need to match. There
have to be hallways and units inside the space that fit." (808 Garfield St, MUG-A)

## What was wrong
On a plate about 103 ft wide, the podium drafter cut a 45 ft minimum courtyard out of the middle and left two wings
about 25 ft wide. A double-loaded corridor building needs about 60-70 ft (two unit depths and a hallway), so neither
wing could hold units.

## What changed (engine, Supabase)
- `fn_generate_podium_site_plan`: when the residential ring's widest inscribed circle is narrower than
  `min_wing_depth_share` x the bar depth, the plate becomes one bar of that depth along the street, and the rest is open
  space at grade. Flag: `podium_single_bar_plate_too_narrow_for_courtyard`.
- `training.ai_config` `mf_podium.min_wing_depth_share` = 0.8 (source noted in the row).
- The generator is now VOLATILE. It compiles a planner context when none is passed, and as STABLE its later reads could
  not see that context. On a cold parcel the first call returned "no solver brief" or "no buildable envelope", and a
  direct PostgREST call failed with "cannot execute CREATE TABLE in a read-only transaction". It also reads the brief
  from the compile result. All of its callers were already VOLATILE.

## Measured (old rule vs new, same seed)
| Parcel | Zoning | Before | After |
|---|---|---|---|
| 808 Garfield St (691527) | MUG-A | 194 units, widest wing 25 ft | 306 units, one bar 78 ft |
| 488883 | MUG | 129 units, 41 ft | 127 units, 77 ft |
| 323886 | MUL | 47 units, 71 ft | unchanged |
| 573952 | MUL-A | 25 units, 47 ft | unchanged |
| 595195 | MUG | 218 units, 79 ft | unchanged |

Plans that already had real courtyards are unchanged. Cold first calls now return the same plan as warm calls (checked
on 680845).

## Browser path
- `fn_generate_podium_site_plan` via PostgREST with the anon key: 200, 306 units, one 78 ft bar.
- `fn_generate_mf_site_plan_v2_app` with a compiled context: 200, the podium plan picked, 318 units, 78 ft.

2D and 3D read the same `buildings` footprints (`generateMfPlan.ts` → `massingData.ts` / `buildScene.ts`), so the
single bar is drawn and extruded from one outline.

## Garage entries (release podium-garage-entry-frontage-1, 2026-12-02)

Owner: "fix the choppy ground and garage entry on 488614 ... That needs to be fixed on all garage entries."

**Engine.** The apron was the shortest line from the plate to any street run. On 488614 that is a side street touching
the north-west corner, so the entry sat on a corner, as a sliver, off the frontage the app checks ("Drive stops here ·
407 ft short"). With `mf_podium.garage_entry_rule = primary_frontage` (now on) the apron goes on the parcel's edge along
its primary street, at least `garage_entry_corner_clear_ft` (60) from that edge's ends, at the shortest drive to the
plate, full drive width, square. A plate on the street line gets a curb cut. No usable frontage: the old apron.

| Parcel | Old: touches frontage · clear of ends | New |
|---|---|---|
| 488614 | no (392 ft off) | yes · 257 ft |
| 691527 (808 Garfield) | no (583 ft off) | yes · 150 ft |
| 553602 | no (300 ft off) | yes · 173 ft |
| 487850 | yes · 8 ft (at the corner) | yes · 156 ft |
| 488883 | yes · 8 ft | yes · 187 ft |
| 412554 | yes · 3 ft | yes · 84 ft |
| 680845 | yes · 6 ft | yes · 230 ft |
| 595195 | none (landlocked) | none (landlocked) |

Browser path: `fn_generate_mf_site_plan_v2_app` via PostgREST (anon), 488614: 200, the entry on 5th Ave N. The app's
"drive does not reach the street" warning is gone in 2D and 3D. The wrap generator's entries come off side drives that
already run from the street; podium plans were the broken case.

**App (3D).** Every garage entry now gets its own apron across the verge to the street, and a garage inside a building
no longer competes for the one site apron. Straight edges sent with a vertex part way along are read as one edge, so
the apron is the entry's full width, not half of it.
