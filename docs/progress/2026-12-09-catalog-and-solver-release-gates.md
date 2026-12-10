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

The full live battery with the revised refusal assertions returned one failure, 553450. Both 480089 routes, the other fixed controls and the rotating checks passed.

## Work remaining in order

1. Resolve the apartment capture miss and rerun the full live battery, build and catalog suite on PRs #484 and #487 before merging.
2. Recalculate the Excel workbooks and verify the material formulas and outputs independently.
3. Reconcile one plan version and one pricing receipt across Excel, PDF and PPTX for Meharry, Mt View, 2700 W Heiman and Brightwood.
4. Audit every OM page and corresponding slide for layout and clarity. Preserve the existing multifamily design.
5. Confirm the production deployment matches the released commit and run the final regressions.
