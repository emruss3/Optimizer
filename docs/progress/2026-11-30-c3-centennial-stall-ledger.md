# C3 · 5500 Centennial Blvd: an independent stall ledger, and an engine total that counts one bay

2026-11-30 · parcel `ogc_fid 561936`, parcel 09100003700, MUL-A, 5.1 ac (GIS)

## Reproduce

Live engine, called through SQL the way the app calls it:

```sql
with ctx as (select public.fn_compile_planner_context(561936, 'multi_family', '{}'::jsonb) j)
select public.fn_generate_mf_site_plan_v2(561936, 'multifamily', 1, '[]'::jsonb, null, false, (ctx.j->>'context_id')::uuid)
from ctx;
```

Answer on 11-30:

| Field | Value |
| --- | --- |
| Units (est.) | 132 |
| Gross area | 204,553 sf (courtyard regime) |
| Bars | 4 |
| Parking bays | 4 |
| Drive components | 1 |
| `parking.stalls` / `metrics.stalls` | 126 |
| `metrics.stalls_required` | 202 |
| `metrics.parking_ratio_provided` | 1.61 |

## Independent count from the geometry (EPSG:2274, feet)

| Bay | Engine label | Area | Oriented envelope | Physical bound at 9 × 18 ft per stall (area ÷ 162) | Distance to the drive | Inside parcel |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 41 | 7,477 sf | 493 × 36 ft | ≈ 46 | 0 ft | 100% |
| 2 | 4 | 811 sf | 51 × 18 ft | ≈ 5 | 0 ft | 100% |
| 3 | 40 | 7,233 sf | 311 × 85 ft | ≈ 44 | 0 ft | 100% |
| 4 | 126 | 22,688 sf | 598 × 285 ft | ≈ 140 | 0 ft | 100% |
| **Sum** | **211** | | | | | |

- The bays are pairwise disjoint: bay 4 overlaps none of bays 1–3, which together cover 0% of it.
- Every bay meets the single drive network.
- The drive meets the parcel boundary. That boundary contact is **not yet verified against the street frontage**, so street reachability is not proven.

## Finding

- The engine's headline stall total (126) is bay 4's label, not the sum of the bays (211).
- Its own `parking_ratio_provided` (1.61 × 132 units ≈ 212) agrees with the sum.
- The total therefore reports the site **76 stalls short** of its 202 requirement, when the drawn bays carry 211, which is **9 over** on paper.
- The audit's earlier snapshot (132 units: 207 drawn / 47 engine / 202 required) has the same shape: an engine total far below the drawn bays.

**Engine action (owner: engine session):** in the MF wrapper/engine chain behind `fn_generate_mf_site_plan_v2`, set `parking.stalls` and `metrics.stalls` to the sum over `parking.bays`. Add a battery assertion: `parking.stalls = Σ parking.bays[].stalls`.

## What is still not verified (do not underwrite from this)

- **Legal stalls:** the per-stall size and the aisle width inside each bay. The bounds above are area-based ceilings, not a striping check.
- **Street reachability:** the drive's connection to the street frontage, not just to the parcel edge.
- **ADA and EV:** stalls (7 ADA and 22 EV-capable required) are not located.
- **Structured parking:** none in this candidate (tuck-under 0).

## App status

The app already keeps the engine summary, the drawn count and the reachable count as separate, named figures, and uses reachable, then drawn, for adequacy, never the engine summary alone. A stall-by-stall legal takeoff (C3 proper) is the next build: count stall slots along each bay's aisle edge at the design stall size, and trace aisle → drive → frontage.

## The stall-by-stall takeoff, built (audit 99ebcc9: "pin one candidate, verify individual usable stalls and access from the public street")

**The check** (`api/stallTakeoff.ts`, in the workspace beside the access trace). Each bay `mfAccess` traced is laid out at the design stall, 9 × 18 ft at 90°, in one or two rows by its depth. A stall counts as usable only when all of these hold:
- its row's fronts open onto a drive aisle;
- it stands inside the parcel;
- it is clear of the buildings;
- its bay's drive reaches the street.

The street is the frontage layer where the parcel has one, otherwise the parcel line. The bay's own label is kept beside the fitted count. The figures strip and checks show the takeoff by name ("N usable at 9 × 18 ft on an aisle") wherever it differs from the reachable supply. It is display only for now; adequacy still stands on the reachable count until the takeoff has run across the cohort.

**Today's live candidate** (fid 561936, `fn_generate_mf_site_plan_v2` on 11-30): 205 units, 3 buildings, 4 single-row bays, `mf_frontage_v2`.

| Bay | Label | Fitted at 9 × 18 ft | Usable | Reaches the curb |
| --- | --- | --- | --- | --- |
| 1 | 65 | 65 | 65 | yes |
| 2 | 66 | 66 | 66 | yes |
| 3 | 66 | 66 | 66 | yes |
| 4 | 66 | 66 | 66 | yes |
| **Total** | **263** | **263** | **263** | 4 of 4 |

- The engine's total (263) now equals the sum of the bays. The 132-unit candidate's one-bay total (126 against 211) does not recur on this candidate.
- Every labelled stall fits on an aisle, inside the parcel, clear of the buildings.
- **Meharry** (live two-building plan): 61 of 61 (bays 40 and 21).

**Regression tests:** the Centennial geometry is committed as `api/__fixtures__/centennial-561936-parking.json`. A negative case removes the aisles: the stalls still fit, but fewer are usable.

**Still not verified:**
- ADA stalls (7 required) and EV-capable stalls (22): not located.
- Aisle width: the engine draws 24 ft and the takeoff does not re-measure it.
- In this offline run, the curb is the parcel line, because no street-edge layer was available. The app uses the frontage layer when present.
