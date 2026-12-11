# 1011 21st Ave N (fid 487850, MUG): the unit maximum, engine side

Lane: home counts and the unit maximum (branch `mu-3`). Read-only: nothing was written to the database. The app side is
on the branch (see `docs/SITE_AUDIT_LEDGER.md`, MAX-7). These are the engine changes the app side cannot make.

## What the page said, and where it came from

- "Units 127 / 73 max": `fn_max_buildout.units_at_max`. That is the 6-story rung of the surface-parking ladder,
  113,150 GSF ÷ 1,550 GSF. 1,550 GSF is the LARGEST average home in the 750 to 1,550 band. It is not a code cap.
  MUG has no density cap and no `multifamily_nonres` row in `jurisdiction_zoning_standards`, and the entitlement
  `max_units` is null with source "missing".
- "SF 111,127 / 113,150 max": the same rung's `max_gsf`. The rung assumes 1.73 stalls a home on 420 sq ft of land
  each. The code requires no parking here (Urban Zoning Overlay, 17.20.040.G). FAR 3 × 80,080 sq ft = 240,239 GSF.
  The function's own `structured_parking_ceiling` is 240,240 GSF, with binding `far`.
- The plan draws 111,127 GSF, which is **46%** of that floor area.

## App fix on the branch (no engine change)

Where the plan's `unit_program.limits.parking.code_requires_parking` is false, the header measures the plan against
`structured_parking_ceiling`, the ceiling with no parking land. The homes maximum is that ceiling ÷ the plan's GSF per
home: 240,240 ÷ 875 = **274**. The floor area reads 111,127 / 240,240 (46%). The surface bound is named beside it as a
comparison. Where parking is required, the fallback is now `program_frontier.units_max_option.units` (108 here). It was
`units_at_max` (73).

## Engine changes proposed (not applied; one at a time, behind a parameter)

1. **`fn_max_buildout_base`: read the overlay.** `fn_max_buildout`, `fn_compile_planner_context`,
   `fn_zoning_unit_caps_app` and `fn_massing_program` never read the Urban Zoning Overlay. Only
   `fn_generate_mf_site_plan_v2_app` knows the code requires none. Proposed patch, anchored on
   `'frontier_basis','surface_parking',`:
   - Compute `no_parking_required` from the same source the plan's `unit_program.limits.parking.code` uses
     (UZO, 17.20.040.G).
   - Behind `training.ai_config` key `max_buildout_uzo` (default off): when it is true, publish `max_gsf`,
     `at_stories` and `binding_constraint` from the structured ceiling. Set `frontier_basis` to
     `'no_parking_required'`. Keep the surface ladder as `surface_parking_bound`.
   - Publish `units_at_max` as the integer homes at the band's MINIMUM average home under that ceiling:
     240,240 ÷ 750 = 320.
   - Make `entitlement_capacity.max_units_source` say "no density cap" and not "missing".
2. **`units_at_max` names the wrong corner.** The wrapper `fn_max_buildout` writes `units_at_max` from the GSF-max rung,
   which always uses the band's largest home. Add `units_max` = `program_frontier.units_max_option.units` at the top
   level, so a client never has to pick. The app reads `program_frontier.units_max_option` today.
3. **The plan draws 46% of the floor area the code allows.** The owner's rule is to fix the lower number upward. The MF
   generator's `target_max_gsf` is 81,000 (the units-max option at 750 GSF under surface parking). It places 111,127
   with `gsf_capture_pct` 100. Its `units_est` and `unit_program.units_plan` are both 72, while it draws 127. Where the
   code requires no parking, the target should be the ceiling with no parking land (240,240 GSF). Then "building area"
   is a real limit and not the leftover of a surface-parking target. Ask the engine session to measure 487850 and the
   14-parcel UZO set from bp3_1209 before and after.
4. **Height.** `jurisdiction_zoning_standards` MUG mixed_nonres has 5 stories / 75 ft. The context carries 75 ft only.
   The ladder and the plan use 6 stories × 11 ft = 66 ft. Check the code (17.12.020C and the MUG height rules) before
   either side changes. If 5 stories binds, the ceiling falls and the header must say that height costs homes.
5. **`plan_basis` text.** The engine writes "plan feedback: {} Achieved 111127 GSF … clamp parking_land …". The app now
   strips the JSON and formats the figures (`api/planBasisText.ts`). The engine should stop writing the empty feedback
   object. It should also not write "clamp parking_land" where `limits.parking.limits_homes` is false, since that
   contradicts "Parking does not limit homes here".

## How to check

- `select public.fn_max_buildout(487850)` before and after, with the switch on and off.
- `src/features/site-plan/tieout/apartments487850.tieout.test.ts` replays the recorded answer. After an engine change,
  record a new capture and the homes row's floor (`atLeast`) rises to the new count. It never falls.
