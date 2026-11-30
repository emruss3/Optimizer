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
