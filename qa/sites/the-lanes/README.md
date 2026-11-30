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
