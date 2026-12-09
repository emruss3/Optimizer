# OM and financials release verification

Keep this candidate off main until the live gates pass.

The implementation recovers the prior neighborhood shell, leaves the multifamily OM layout intact, and adds editable home types / phases, loan releases and capped facilities, and selected recorded sale provenance. The scenario, drawing revision and receipt drive both OM formats and Excel. Explicit phase entries reconcile to the drawing count. The model retains a blended fallback. The advanced supported land bid is solved in the app and labeled as an export snapshot in Excel. Monthly phase schedules, sales, funding and returns recalculate with workbook inputs. The model does not attest to the validity of manually entered lender terms or selected sale evidence.

## Verification

- Automated fixture regression passed 206 tests, excluding spreadsheet engine tests in that run.
- A phased six-home fixture exported 12 pages in both Chromium PDF and PPTX. The independent verifier matched the revision and pricing receipt, recalculated Excel cost and IRR, and compared those with the PDF and PPTX figures. This is a fixture, not an investment case. LibreOffice conversions on the broader fixture suite have also hit executor failures, so do not infer a full workbook release pass from one packet.
- The production application was reachable and the existing Meharry draft exposed 35 units with the same pricing receipt and revision on Financials and Documents. Meharry Option 20 did not replay its archived parking count. It reported 49 archived and 56 returned and correctly kept the current draft. Do not modify the saved option to conceal the mismatch.
- Mt View produced the 30-townhome layout on revision `43592e21`, but the production pricing query timed out before the OM and workbook could be reconciled.
- West Heiman was found at 2700 W Heiman St, but the production tab did not return its Financials panel. The live single-house export was not verified either. The production observations are baseline observations, not candidate sign-off.

## Before promotion

1. Run on a preview backed by live data with auth. Freeze the active parcel option and confirm matching program, drawing revision and price receipt across all outputs.
2. Export the live West Heiman neighborhood, Mt View townhomes, Meharry multifamily and a single-house case. Confirm the plan image belongs to the option and uses the correct fallback if unavailable. Recalculate Excel and run `scripts/visual-battery/check-publication.py` against all three exports per case.
3. Keep marketing fields unverified until actual sales records, property condition/photos, permit and utility evidence, and lender documentation are available.
4. Only merge after all four cases and regression checks pass. A unit-test or preview-only fixture does not override a failed live case.
