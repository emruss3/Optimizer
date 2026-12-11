# Surface parking on 1011 21st Ave N (fid 487850): engine items behind the app fix

Recorded from the live engine answer (build 1d79fa5, 2026-12-11, revision a9846713), kept as
`src/features/site-plan/tieout/__fixtures__/mf-487850.json`. The app now states one parking record for this plan
(branch pk-2, ledger NUM-9s). These four items sit in the engine. None of them is patched here, because engine changes
are out of scope for this lane. Each one needs its own patch, kept behind a parameter, with drift checked before and after.

## 1. `metrics.stalls_required` is the market target where the code requires none

- What the engine returns: `metrics.stalls_required` 108, `parking_field.stalls_required` 108, `parking_field.trimmed_to` 108.
- In the same answer, `metrics.unit_program.limits.parking` says the code requires none: `code_requires_parking`
  false, `limits_homes` false, code source "17.20.040.G: no parking required within the UZO".
- The plan carries no `parking.legal_basis`, so before this fix the app showed "108 required" on six views.
- The app now reads the limits object. It sets 0 required by code, with the basis "Urban Zoning Overlay: no minimum
  (Metro Code 17.20.040.G)", and keeps 108 as the market target.
- Proposed engine change: return `stalls_required` 0, `stalls_market_target` 108 and `parking.legal_basis` (the
  podium family already does this) whenever `code_requires_parking` is false.
- Snapshot #507 (`mf_parking_code_uzo_fit`, off on live) sets `stalls_required = least(stalls_required, cap)`. That is
  still the target, not the requirement, and the same change applies to it. The app reads `stalls_code_max` as the code
  maximum (`parkingCodeMax`), never as a minimum.

## 2. The plan-basis line is written before the parking is trimmed

- `plan_basis` reads "110/108 stalls", but the final plan draws 95 (`parking_field`: `stalls_before` 106,
  `stalls_fit` 112, `trimmed_to` 108, `stalls` 95).
- The app now rewrites it in place: "95 stalls drawn (the engine's search reached 110 against a 108-stall market
  target; none required by code)".
- Proposed engine change: write the line from the final `metrics.stalls` and name the target as a target.

## 3. Two drawn stalls do not pass the stall and aisle screen

- **The 12-stall bay** (south row, `parking.bays[0]`): eleven stalls in a row, plus one stall stepped out at its east
  end on the side away from the aisle. That stall's front faces the lot line, so it opens onto no aisle.
- **The 25-stall bay** (`parking.bays[2]`): at its west end, where the drive's edge follows the slanted lot line,
  1.6 sq ft of the 24 ft clear aisle in front of one stall is not paved.
- Proposed engine change, in `fn_mf_apply_parking_field_v7`:
  - Place a stall only where its own front opens onto the aisle.
  - At the ends of a bay, square the drive to the full 24 ft clear depth.
- With both changes, all 95 drawn stalls pass.

## 4. The ceilings in the header are surface-parking figures, not code

This item is from the capture's notes and belongs to another lane.

- `fn_max_buildout` gives `units_at_max` 73 and 113,150 GSF. Both come from its surface-parking ladder (1.73 stalls
  per home, at the largest home size).
- The code allows FAR 3 × 80,080 sq ft = 240,239 GSF.
- `fn_compile_planner_context` carries parking ratio 1.5 with `parking_strategy` "structured". The plan draws surface
  parking.
- None of `fn_max_buildout`, `fn_compile_planner_context`, `fn_zoning_unit_caps_app` or `fn_massing_program` reads
  the Urban Zoning Overlay. Under the max-units rule, a parking assumption must not set the "max" where the code
  requires no parking.
