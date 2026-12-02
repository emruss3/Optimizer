# The Lanes: canonical site record

`site.json` is the source of truth for which parcels are The Lanes. Use it for comparison scenes, nearby-search checks and repeatability runs.

- **Master parcel:** `ogc_fid 661807`, parcel `08100003300`, 2518 W Heiman St (SP, 9.43 ac).
  - The owner of record is 2500 W Heiman, LP. "2500 W Heiman" is the developer entity, not an address on a parcel.
- **Common element (HPR):** `ogc_fid 550729`, parcel `081140E90000CO`, 301B Edith Cir.
- **Phase 1 unit parcels (recorded):** 20 parcels, `081140E00100CO`–`081140E02000CO`.
  - Addresses: 301–323 Edith Cir (odd) and 400–414 Hudson Way (even).
  - Each is about 75 m², the recorded unit envelope, which makes it as-built footprint ground truth.
- **Reference block geometry:** `phase1-envelopes.json` holds the 20 envelopes and the common element (EPSG:2274), keyed to the unit records.
  - Layout: two back-to-back rows of 20 × 40 ft envelopes, about 8.5° off north–south. Edith Cir is the south row and Hudson Way the north row.
  - Rear-load. The rows are 24.4 ft apart back to back: the private alley (A1.01 legend "PERVIOUS PAVER / PRIVATE ALLEY").
  - The architect's unit sheets put the 16 ft garage on the back face (`housing/westHeimanDesigns.ts`). Edith Cir homes front south, Hudson Way homes front north, and garages face each other across the alley.
- **Phases 2–4:** 134 units, still inside the master parcel in the county layer. Their addresses, types and mirror come from the architect's site plan.
- **Not The Lanes:** 2501–2517 and 2521–2531 W Heiman St (R6, other owners). Never associate them with the project because their numbers are nearby.

## Sources

- Architect site plan A1.01, Revision 3 set, 04/22/2025: the unit index (address, type, phase) and plan tags (mirror R/S, "alt").
  - Units 021–024 are type A in the index but tagged "AA" on the plan. Both are kept (`planTagType`).
- The architect's Phase 2 street elevations ("PH2_mapping", 08/08/2025): newer than the April plan. Where a unit's type or hand changed, the change is kept as `revised20250808` (for example 005 C→E, 026 B→C, 032 H→A).
- The purchase and sale agreement: location, declaration instrument 20250121-0004613 (recorded 2025-01-21), and the residence count.
  - Only project facts were taken. No buyer, price or contract details are recorded here.
- The Davidson County parcels layer as loaded in Supabase, queried 2026-11-30.

## Phase 1 civil reference for the 2D and 3D views

`phase1-final-sp.json` is the Phase 1 subset of the [approved Final SP 2022SP-062-002](https://maps.nashville.gov/MPC/2022SP-062-002_plan.pdf). It contains the C1.1 public pavement outlines and pedestrian centerlines, plus the L2 proposed tree positions. It is loaded only for the reference-block command. The drawing is not an as-built survey or an input to the zoning, compliance, or underwriting engines.

The extracted state-plane outlines were registered to ten recorded Phase 1 home-envelope centroids with a similarity fit. The other ten had a 0.34 ft RMS / 0.49 ft maximum residual. This measures alignment of the recorded and drawn home envelopes, not independent curb accuracy. Approximate walk edges are reconstructed around the centerlines using C1.1's five-foot interior walk note. Canopy size remains illustrative. Planting-bed limits are not imported. The small Road B section pilot is described below.

Home and garage-approach placement runs first on the original recorded envelopes. The plan then replaces the inferred public asphalt and walks, keeping the established private alley and home geometry. The published geometry excludes overlaps at existing approaches and sidewalks, and suppresses proposed tree centers that land on house or pavement polygons.

The 3D reference also uses `phase1-approved-grade.json` from the approved proposed contours. The six-foot grid interpolates between controls and holds the edge profile outside their hull. This is a visualization surface, not measured finished levels. Modeled garages can connect to adjacent paving, but the published asset does not assign civil floor elevations or compute cut/fill.

The curb pilot on Road B is a single 105-foot straight segment near lots 44–47. It uses the residential 50-foot right-of-way section reproduced on C1.1 (ST-252, which calls for ST-200), and takes the locally aligned pavement perimeter as the position of the back of the assembly. That mapping is a design visualization assumption. The render replaces the asphalt edge with the concrete gutter and curb on the same proposed contour surface. The segment does not include a curb return, ramp, or garage crossing. Do not extend the ST-200 section around every polygon or to the retained Phase 1 alley. C1.1's near-flush paver ribbon is a separate cross-section, and the later Phase 1 details distinguish standard asphalt from the generic paver legend.
