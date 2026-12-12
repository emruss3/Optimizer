# Site design, constructability and financial audit

**12 December 2026 · App `20fbbfff` · Production `20fbbff · 15:43 UTC`**
[Ranked scope](scope.md) · [Detailed evidence](evidence.md) · [Live assignments and checklist #608](https://github.com/emruss3/Optimizer/issues/608) · [Performance investigation](https://github.com/emruss3/Optimizer/issues/608#issuecomment-7654580416)

**A project can balance in Excel and still be short of homes on the plans.** The biggest risk is signing off on a yield, cost or valuation before the geometry supports it. Keep the maximum by-right target visible. Show a design gap and its cost when the drawings fall short. Rework the design upward. Treat any remaining unsupported revenue or budget as conditional.

## What should be true of a project

A developer should be able to pick a home in the financial model, find it on exactly one floor, see the same door and windows in 3D, walk to an exit and follow a graded route to a parking space and a public sidewalk. A priced stall should have its own marked bay and a drivable route from a real street. A utility cost should lead back to a measured run. A change to a lot, stall, door or grade should invalidate every affected drawing, test and price.

### Contract between the engine, plans and financials

| Record | Required links and checks |
|---|---|
| Project revision | Parcel and design IDs, plan revision, source geometry, approved rules, engine version and grade revision. Report the price revision and rate date separately. Reject cross-revision joins, including late async results. |
| Building and floor | Stable building and level IDs, use, outline, gross area, elevation and corresponding 3D slab. Resolve physical floors explicitly including podium, split and basement levels. Identify occupied stories separately for each applicable code rule. |
| Dwelling | One ID per scheduled home with level, type, net area, rooms, exterior openings, entrance and financial line. Compare IDs and mix as well as totals. Every occupied room must fit and have access. A repeated typical plate needs a separate instance on each floor. |
| Circulation | Actual landing, stair, shaft, elevator and door IDs, widths, clearances, connected level pairs, discharge and accessible path. A symbol, reservation or count alone leaves the check unverified. |
| Parking | One deck and stall ID, polygon, aisle, drive connection, turn path, vertical clearance and route to a building entrance. Separate required, market, drawn, usable, accessible and priced quantities. |
| Site | One grade surface with street, crown, gutter, curb, crossing, walk, ramp, stoop, threshold, pad, wall, drainage and utility features. Every shared edge has one horizontal location and one elevation on each designed side. |
| Money | Each quantity comes from an object or a named allowance, with units, basis, rate precision, rounding policy and source. Trace each subtotal through the same revision to Financials and exported workbook cells. |

### Release rule

A study may still show potential yield and conditional economics while the design is incomplete. Reserve a verified result for a single revision with zero unexplained differences. Report the deficit by building, floor, unit type, parking level and affected cost line. Keep separate **zero**, **unknown**, **not applicable** and **allowance** states. A missing connection must never become a free connection.

**Framing rule, confirmed December 12.** Use at most five stick-framed stories. A qualifying podium on the first floor can carry five stick stories above, making six total. Use concrete for six without that podium and for taller buildings. Schedule and price each material separately. Apply the rule to each building in a project.

For a three-story or lower building, default to a walk-up with no elevator per Eric's instruction. Keep stairs and an accessible route in scope. Check the actual applicable accessibility and fire provisions, including podium and garage connections. Surface any required exception with its basis instead of silently applying a blanket exemption. Taller occupied buildings need a documented circulation strategy and a tested route through every served level.

## Reading this audit

The [evidence](evidence.md) distinguishes a production observation, an earlier live capture, an offline replay, a code finding and a simulation. A sampled check is limited to its stated inputs. Design screens and software tests cannot certify a survey, constructability, legal compliance or lender underwriting. The [scope](scope.md) assigns the next actions and defines when each is ready for remeasurement.

The issue remains the project tracker. The December 10 briefs and ledger explain prior work. Known cases can have separate outcomes for reporting and physical design. In particular, NUM-1 changed how discrepancies are presented, while MAX-3 and MF-2 still require the actual floors to fit. A prior check mark on a narrower task is no proof of end-to-end agreement.
