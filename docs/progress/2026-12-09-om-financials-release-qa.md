# OM and financials release verification

Track the code shipped in #465 separately from live underwriting and external publication approval. A successful fixture or internal memo is not an external-release approval.

The implementation recovers the prior neighborhood shell, leaves the multifamily OM layout intact, and adds editable home types / phases, loan releases and capped facilities, and selected recorded sale provenance. The scenario, drawing revision and receipt drive both OM formats and Excel. Explicit phase entries reconcile to the drawing count. The model retains a blended fallback. The advanced supported land bid is solved in the app and labeled as an export snapshot in Excel. Monthly phase schedules, sales, funding and returns recalculate with workbook inputs. The model does not attest to the validity of manually entered lender terms or selected sale evidence.

## Verification

- Automated fixture regression passed 206 tests, excluding spreadsheet engine tests in that run.
- A phased six-home fixture exported 12 pages in both Chromium PDF and PPTX. The independent verifier matched the revision and pricing receipt, recalculated Excel cost and IRR, and compared those with the PDF and PPTX figures. This is a fixture, not an investment case. LibreOffice conversions on the broader fixture suite have also hit executor failures, so do not infer a full workbook release pass from one packet.
- The production application was reachable and the existing Meharry draft exposed 35 units with the same pricing receipt and revision on Financials and Documents. Meharry Option 20 did not replay its archived parking count. It reported 49 archived and 56 returned and correctly kept the current draft. Do not modify the saved option to conceal the mismatch.
- Mt View produced the 30-townhome layout on revision `43592e21`, but the production pricing query timed out before the OM and workbook could be reconciled.
- West Heiman was found at 2700 W Heiman St, but the production tab did not return its Financials panel. The live single-house export was not verified either. The production observations are baseline observations, not candidate sign-off.

## December 9 follow-up

- Parcel lookup and design pricing now retry one transient database timeout or gateway failure within a fixed deadline. Superseded pricing, residual-land and baseline reads cancel instead of retrying an obsolete option. If the service still cannot price the active plan, it stays unavailable and no replacement pricing is invented. No pricing inputs, calculations, evidence gates, solver floors or OM layouts changed in this follow-up.
- Mt View **apartment internal memo** tied independently using the archived live downloads, build `a736a45`, revision `c2129126`, Base pricing receipt `639ce5d4`. The workbook recorded 28 passes, four inapplicable checks and no failures. The eight-page PDF and eight-slide PPTX agree with the workbook at shown precision on the 32-unit program, $7,649,270 total uses, $4,333,711 senior commitment, $3,315,559 budget equity, 3.06% yield on cost and −23.6% deal IRR. The publication verifier now distinguishes the internal rental snapshot from the marketed OM rather than requiring the latter's labels. This does not verify the 30-townhome layout, the separate walk concept, the latest production build or an investor/lender packet.
- The synthetic phased neighborhood packet still passes the existing 12-page verifier. A fresh serial spreadsheet suite could not complete eight recalculation cases because the local LibreOffice processes exited before creating valid outputs. This is distinct from the successful archived workbook recalculations.

- Production smoke on build `98247cc` opened West Heiman Financials, but the current unsaved neighborhood layout remained in lot generation during the check. A Financials tab that opens is not a pricing receipt.

## Still open

1. Run on a preview backed by live data with auth. Freeze the active parcel option and confirm matching program, drawing revision and price receipt across all outputs.
2. Export the live West Heiman neighborhood, Mt View townhomes, Meharry multifamily and a single-house case. Confirm the plan image belongs to the option and uses the correct fallback if unavailable. Recalculate Excel and run `scripts/visual-battery/check-publication.py` against all three exports per case. Use a stable spreadsheet runtime for a fresh full recalculation pass.
3. Keep the saved Meharry Option 20 and original Mt View option unchanged. Reproduce the Meharry parking mismatch from the same replay inputs before promoting a separate draft.
4. Investigate solver cases `480089` (returns `unbuildable_depth` instead of the expected `unbuildable_area`) and `553450` (76.3% capture against a 96% floor) separately. Do not lower the floors or call them green on the basis of a client retry.
5. Keep marketing fields unverified until actual sales records, property condition/photos, permit and utility evidence, and lender documentation are available. Sign off external release only after all live case, calculation and visual checks pass.

## Additional live captures — build 402b9e9

The original XLSX and PPTX were downloaded from Documents. The PDF was printed from the same live preview's print layout and CSS. Recalculated copies, rather than the download events, were tested. No plan, case assumptions, saved option or production data changed.

| Case | Drawing / price receipt | Recalculation | Published result |
| --- | --- | --- | --- |
| 1710 Meharry rental, 35 apartments | `9d778b2c` / `793f27a2` | 28 PASS, 4 N/A; no formula errors | $10,872,617.62 uses; 5.46% yield on cost; 8.37% deal IRR; eight PDF pages and PPTX slides |
| 5525 Mt View for sale, 30 lane townhomes | `43592e21` / `e37f5d5d` | 28 TIE; no formula errors | $11,385,471.13 development cost before selling costs; $8,308,396.80 net sales; −99.87% levered deal IRR; eleven PDF pages and PPTX slides |
| 2700 W Heiman neighborhood | No frozen receipt | Not verified | Lot generation did not return a readable Financials result |
| 3004 Brightwood single-house | No frozen receipt | Not verified | Exact-address search reported no answer after the 12-second deadline on retry |

Both comparisons are internal-draft only. Both downloadable decks reported the same no-model-view manifest as their PDFs. Numeric parity did not verify design or underwriting inputs.

- Meharry's $141,622 fees are fee lines only. The priced site feed includes a $51,905 landscaping and irrigation allowance (35 units at $1,483). The current published ledger omits it from the $471,634 construction subtotal. The candidate app classifier recognizes the exact sitework code and legacy label without treating landscaping operating costs as capital costs. The duplicate wall and engine reconciliation holds remain. The $523,539 sum is a classification bridge on displayed lines, not a repriced budget.
- The deployed cost pipeline puts the same parcel-level wall into `fn_site_cost` and also the apartment branch of `fn_plan_proforma`. The public projection `fn_plan_financials_app` strips the input/source fields. Fix the engine in a staged replay: have one owner of the wall charge for each cost path, keep the explicit wall in the all-in path when sitework did not price it, and confirm the legacy/reference cash-flow reader still carries one wall. Verify the allowance does not overlap the existing vertical or sod allowances. Run both split and all-in cases before promoting a new receipt.
- Live Mt View independent review `8108ff30` verified both sections to the **modeled** frontage. The cloud browser had no WebGL, fell back to the sections, and returned to the same selected townhome revision `43592e21`. This is not the 3D desktop visual pass. The separate draft is unpriced and does not verify the public sidewalk or driveway crossing. The current Meharry rental reported 0/1 door-to-frontage routes on `9d778b2c`; fixtures for Meharry and Bowfield do not resolve that live finding.
