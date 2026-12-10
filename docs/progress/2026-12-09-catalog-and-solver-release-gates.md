# Catalog and solver release gates

The site planner still shows only the offered Middle Tennessee and West Heiman house designs. The 27 broken catalog assertions were historical design and rendering checks running through the production visibility filter. The offline catalog renderer now names the individual designs it is reviewing. Tests still exercise their room, driveway and render geometry, and independently check that retired designs appear as pads in the live-planner path.

For parcel 480089, both production solver routes refuse multifamily and suggest a single-family alternative. The current compiled envelope is about 8,039 SF, above the former 4,038 SF area minimum, but its 31.4 ft width is below the current 67.3 ft requirement. The gate now requires that exact depth refusal and dimensional evidence. It does not accept a bare label or an apartment plan.

## Unchanged West Heiman capture floor

The 96% floor for the 2600 W Heiman apartment control is still open. The relevant frontier is 134,850 GSF under a max-floor-area objective, requiring at least 129,456 GSF. The ordinary product's units-first target (104,500 GSF) is a different objective, not a replacement denominator.

| Production probe | Result | Gate |
| --- | --- | --- |
| Units-first search | 102,911 GSF, 76.3% | Below floor |
| Explicit GSF search, best surface result in sampled regimes | 106,776 GSF, 79.2% | Below floor |
| Explicit GSF tuck-under candidate | 131,161 GSF, 97.3%, but 87 of 157 claimed stalls are calculated under building footprints, without drawn and connected garage stalls | Rejected for promotion |
| Recent long-bay surface packing on that footprint | 84 surface stalls against the tuck-under candidate's required 151 | Not a substitute for the garage |
| Standalone tuck-under generator | 134,784 GSF, 76 homes, 38 surface stalls, 94 estimated garage stalls. The garage has no drawn parking, and the design checker placed the drive 245 ft from the street. | Rejected for promotion |
| Podium or wrap alternate | 65,164 GSF podium. The wrap generator rejected the block as too small. | Below floor or unavailable |

The numerical wins are therefore not release-quality solutions. The next layout needs drawn garage aisles and stalls, a continuous connection to the street, and a reconciled floor program. Keep the existing floor and saved options unchanged. Meharry Option 20 and the original Mt View option were neither rewritten nor repriced during this work.

A parallel 67.3-foot-deep bar inside the compiled envelope reaches 134,500 GSF (99.7%) over five stories and carries 164 drawn surface stalls. The drive touched the street, and the modeled fire reach passed. It failed street orientation and usable green, put 38% of parking in front, and paved about 50% of the site.

An L-shaped layout with a 145-ft street-facing wing kept 134,500 GSF and drew 154 stalls for a modeled 94-home concept. It passed street orientation, front parking, street connection, and modeled fire reach. It still paved 47% of the site against a 36% design threshold and left only 30% unbuilt and unpaved against the 39% design threshold. The engine identified no usable green. The first cut needs about 13,700 SF less exterior pavement, while keeping the connected parking amount. Test a smaller exterior parking field and real under-building stalls under part of the ground level. Recheck the residential GSF and apartment layout after that conversion, as the converted area cannot count as residential GSF. Use [the layout probe](../../scripts/db-battery/west-heiman-layout-probe.sql) to reproduce the two candidates. Neither is deployable as-is.

## Hybrid candidate and count parity

The [read-only hybrid probe](../../scripts/db-battery/west-heiman-hybrid-probe.sql) keeps 134,500 residential GSF and the street-facing wing. It draws 74 surface stalls opening onto the street-connected surface network and 89 basement stalls opening onto a drawn aisle loop. That is 163 counted stalls against the engine's 157-stall ratio basis for the 94-home concept. The probe reports 32.75% exterior paving, 44.98% open area and a separate, non-overlapping courtyard. Both ramp endpoints meet their modeled networks. The average modeled ramp slope is 10.18%, and sampled existing ground stands at least 10.7 ft above the deck floor outside the ramp. This is a planning study, not a garage clearance, ramp-breakover, vehicle-turning, resident egress, or accessible-parking verification. Those checks, area/price treatment of the additional basement, and solver integration remain open. The default production generator is unchanged and does not return this design.

The updated drawing replaces the simple ramp endpoint with an open lower turnaround and a swept upper apron. It retains 134,500 residential GSF, now with 63 surface stalls and 97 lower stalls against the same 157-stall ratio basis. Exterior paving is 32.15%. The sampled 18.5-by-7-ft passenger vehicle stayed in the lane and clear of stalls and core reserves at all seven modeled turns. This is a nominal swept-path check, not a final vehicle or civil design. Reserve accessible parking and verify its routes separately in the lot and in the garage, and verify both pedestrian discharges and ramp transitions.

The preliminary terrain takeoff puts the basement at 44,280 SF and about 27,000 in-place CY of cut to the study floor. That is not a bid quantity and excludes overdig, foundations and other civil allowances. The current default multifamily rate key prices residential building GSF and has no separate below-grade garage rate. Until the structural slab and associated excavation are costed distinctly and tied to the same drawing, this alternative is not eligible for a priced OM.

The latest variant extends the slab to 45,495 SF and reserves accessible-stall modules separately in each parking facility. It fits three surface modules and four garage modules with access aisles that touch no stall polygon. After replacing the original standard stalls, the nominal supply is 61 surface plus 99 garage, still 160 against 157. The seven passenger-vehicle samples have no conflicts with the added access aisles. Exterior paving is 32.03%. These are geometry checks only. Verify the actual accessible paths, slopes, vertical clearance, signage and resident discharges, then refresh the excavation takeoff for the extended slab. The separate-facility planning check is based on [DOJ ADA parking guidance](https://www.ada.gov/topics/parking/).

Mixed inventory had a separate app bug. A 95-surface / 59-garage test case with a 154-stall summary previously appeared as 95 provided and 154 in the garage. The mapper now preserves both components, flags a genuine summary mismatch, refuses to supply a total when a component is uncounted, and does not treat a garage-only or surface-only route check as whole-site reachability. The exhibit schedule shows the two component counts and their total without changing the existing multifamily OM layout.

The full live battery with the revised refusal assertions returned one failure, 553450. Both 480089 routes, the other fixed controls and the rotating checks passed.

## Work remaining in order

1. Resolve the apartment capture miss and rerun the full live battery, build and catalog suite on PRs #484 and #487 before merging.
2. Recalculate the Excel workbooks and verify the material formulas and outputs independently.
3. Reconcile one plan version and one pricing receipt across Excel, PDF and PPTX for Meharry, Mt View, 2700 W Heiman and Brightwood.
4. Audit every OM page and corresponding slide for layout and clarity. Preserve the existing multifamily design.
5. Confirm the production deployment matches the released commit and run the final regressions.
