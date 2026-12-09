# 1710 Meharry Boulevard frontage and release audit

Audit dated December 8, 2026 CT. Assessor parcel `09203040100`, planner `488278`. Production observation was `b807aac`. Candidate checks use captured Read-Only planner/source responses and the local change set, not a redeploy. The archived Option 20, its 49-stall takeoff and historical fixtures have not been changed.

## What caused the ramp effect

The apartment option has a mapped public road and an internal drive, but no designed street centerline. As a result it fell through to the generic site grading function: one approximate paved plane met the existing ground profile, then 3D independently built a cosmetic ramp over it. The street sidewalk and drive did not share a finished surface. The Grading profile also crossed a bent driveway on a straight chord and could sample outside it. The former 36.7% was that chord's reported maximum, not an observation of the same length now modeled.

The new tie is geometric. The mapped road must face the proposed throat and have usable existing elevations. A common road profile sets the apron and sidewalk at the crossing. The walk continues at the street's running grade and modest drainage crossfall, and the driveway transitions to the court only behind the walk. Ramp geometry, section, terrain surface and profile use the same source. If there is no continuous throat, there is no assumed extension through parking stalls, planted areas or hazards. The new 3D **Driveway crossing** view frames the tie from above and can be located on the plan. It is not the camera for the building door.

## Meharry results

| Candidate replay measurement | Value |
| --- | --- |
| Apartment program and geometry | 35 homes, one four-story building, 32,375 GSF, `6dcbfe7c` |
| Surface parking | 56 drawn, 50 preliminary bay fit, 1 of 49 modeled fit and access. No new stalls credited. |
| Street-to-court driveway portion | 31.6 ft; 10.5% sampled maximum against the 12% app benchmark. The steepest sampled centerline interval is 25.1–26.0 ft from the street edge. |
| Public sidewalk crossing | 1.5% modeled cross-slope, 4.1% running grade, no modeled step. Public sidewalk as drawn here is a concept, not survey evidence. |
| Grade change and earthwork | Pavement plane lowers by 5.3 ft, building pad unchanged. 6,811 CY cut, 1,370 CY fill, 5,441 CY export on the 7-ft grid. |
| Retaining and limits | About 1,066 SF of wall face, tallest 6.8 ft. The modeled tie shows 0.07 acre beyond the parcel boundary. No right to grade it is assumed. |
| Townhome comparison | 31 settled homes on `3c97bf46` rather than the initial 29-home candidate estimate. Switching back restores the same apartment geometry. |

The coupled fixture deliberately uses a nearby-road capture of a different extent to test road matching. It gets 10.4% maximum and a roughly 5.7-ft court adjustment. Do not substitute these fixture numbers for the replay above or confuse a geometry hash with a survey or grading-engine version.

![Candidate driveway crossing in headless Chromium with software WebGL](img/2026-12-08-meharry-driveway-crossing.jpg)

## Outcomes and outstanding checks

- Compliance now keeps route reachability, preliminary bay fit and modeled eligibility distinct. Eligibility drives adequacy when available. Investor slides disclose the 48-stall shortfall, shared driveway check, and unverified complete pedestrian and emergency routes. Neither the 35-home apartment concept nor the townhomes were promoted to verified.
- A rejected archived option leaves the existing draft and title intact. The regression uses 49 recorded versus 56 replayed stalls. A previously stored, revision-matching immutable drawing remains the preferred option load. An unrecoverable historical replay stays blocked rather than borrowing current geometry or pricing. The automatic candidate and its export stamp no longer masquerade as a saved option.
- Grading distinguishes the measured concept quantities from the apartment budget's comparable-derived gross-SF cost allowance. Excel separates naturally repriced web cases from the selected workbook's fixed-land exit sensitivity. The LP overview apportions sources and uses to the separately reported total, and distinguishes budget equity and peak funded equity. Underwriting assumptions were not silently changed.
- The existing repeated-floor estimate, individual-floor compact fit, and the separately unpriced 35-home alternate mix remain separate. Corridor-only efficiency is not revenue-unit efficiency. The concept geometry alone does not justify changing the unit ledger, rentable area, or what the published investor package calls approved. District capacity and compiled height sources remain separate.
- The package continues without model media in the disabled-WebGL case at 1366 × 900. The 1920 × 1080 software run drew the crossing and simulated actual WebGL context loss, then recovered without an unhandled exception and restored the apartment after the townhome visit. Its single measured 16.3-second first painted view is not a production GPU p95 measurement or a photorealism grade. A stale drawer import stays in the drawer and a deliberate refresh can retain the parcel destination. Production old-asset versus new-manifest replay remains unverified.
- To clear the civil and investment gate, model dimensioned door landings, an on-site walk with surveyed or engineered grades and a complete emergency route; verify the public tie and off-parcel limits, test stalls against the resulting surface, and compare the deep-cut design with a lower-earthwork layout. Obtain haul and retaining rates before revising the apartment allowance. Refresh the rent concessions, absorption, hard cost and for-sale comps before any investor use. Do not assign a controlling zoning height without resolving the source conflict.

## Recalculated publication controls

These figures are preliminary outputs of the captured candidate inputs, not updated market forecasts. The townhome capture uses a distinct receipt and is not the old live pricing run. The for-sale cost below excludes selling costs; those costs remain in the for-sale cash flow.

| Product | Revision / price receipt | Calc workbook to PPTX and PDF | Pages |
| --- | --- | --- | --- |
| 35 apartments | `6dcbfe7c` / `210ac51b` | $7,949,766.52 development cost; 19.70% before-promote IRR | 20 |
| 31 townhomes | `3c97bf46` / `77214d7e` | $16,937,226.69 development cost before selling costs; 56.92% levered IRR | 8 |

Both recalculated workbooks passed the formula checks. Apartment Excel retains 19 visible worksheets and the hidden IRR control. The printed apartment investment overview adds to $7,949,767 on both sides, and each side's displayed percentages add to 100%. The local full suite passed 2,567 tests with 7 skipped. Focused final regressions also passed after the camera and display-rounding changes.

## Repeat the checks

- `npm test -- --run` and `npm run build`.
- `scripts/visual-battery/meharry-audit.mjs` supports disabled WebGL and a software viewport. `MEHARRY_LOSE_CONTEXT=1` additionally requests an actual context loss after rendering and requires the same 2D revision on recovery. The script downloads both products' XLSX and PPTX and saves the PDF from the matching print preview. The recorded data can be selected by product in `mock-supabase.mjs`.
- Recalculate copies of the workbooks before `scripts/visual-battery/check-publication.py`. It checks calculated control lines, exact exported program and receipt, published key dollar and ratio figures, the two rounded capital sums, PDF page count and matching media manifests. The original formula workbooks remain unchanged.
