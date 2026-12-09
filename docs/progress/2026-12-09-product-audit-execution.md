# Product audit implementation | December 9, 2026

Candidate changes only. Keep the previous live audit and solver fixtures as historical controls.

## Changes in this candidate

- Rental underwriting consumes a categorized cost ledger. A split vertical price and a legacy all-in allowance are alternatives. Civil work is part of the construction draw and is not shown or funded as a permit. The engine fee subtotal is reconciled to the recognized permit detail. Identical legacy retaining face charges are held once and disclosed for investigation. Distinct feature IDs are carried separately. Review issues hold external PPTX publication while leaving the internal IC memo and calculation workbook available.
- The monthly IRR workbook calculation ignores numerical noise below a millionth of a dollar and uses the last material cash-flow month to scale its discount factors. The app uses the same bracket. A loan balance smaller than the tolerance is cleared so it does not create months of fictional interest and contribution after its last repayment.
- Concept pedestrian surfaces use the same deck sections in the model, 2D canvas and printed site sheet. The takeoff unions overlapping finished sidewalks. Unsupported threshold/frontage links are review items. An anchored profile can follow terrain without moving the two fixed elevations or pitching the landing.
- 2D review removes the decorative and edit overlays but keeps plan edges, blocked entrances and parking. 3D starts in Review with subdued context. Illustrated mode and presentation remain available. Provisional detached homes are not swapped in automatically. The visible 3D canvas is released when the planner is no longer the active tab.
- Parcel map load and context failures are scoped to the map. Deck capture status updates are scoped to their parcel/comp key.

## How to verify

- Run the site-plan finance, document, grading and workspace tests. To include spreadsheet recalculation, set `PP_SOFFICE_PATH` to the installed LibreOffice executable. Recheck in supported desktop Excel before releasing.
- Run `scripts/visual-battery/audit-parcel-review.mjs` with `BATTERY_URL` pointing to the candidate and `AUDIT_WEBGL` set to `disabled`, `software`, `context-loss`, or `hardware`. Run each at both validated viewport sizes using `AUDIT_WIDE=1` for 1920 × 1080. `AUDIT_EXPORTS=1` downloads the actual artifacts and cross-checks revision, receipt and the slide/print count. This is a read-only plan replay.
- The historical visual mock store remains unchanged. For a local comparison use `node scripts/visual-battery/make-audit-replay-store.mjs /tmp/audit-replay.json`, then pass that output as `MOCK_STORE` to the mock server. Treat any missing RPC as unavailable evidence. This overlay changes apartment captures only. The Bowfield mock is the historical subdivision, not the latest live placed inventory.

## Still open before release

- The newer Mt View geometry still needs a different pad, footprint or vehicle layout for protected paths at both entries. Its landings remain in the evidence. It must not be published as a verified pedestrian connection. Meharry’s modeled on-site walk does not prove the public tie, and public-authority verification is outside the replay.
- Production comparison needs a pinned package with actual database cost rows and three saved/captured geometry inputs, a clean hardware/context-loss run, and an isolated export/KPI tie-out at the candidate revision. Fixture tests are not confirmation of a live deployment or a corrected market result.

## Candidate evidence recorded

- The target suite after syncing to main passed 241 tests, with 7 spreadsheet-tool tests skipped in that run.
- A production-mode local build backed by captured geometry opened all three parcels in Chromium SwiftShader at 1366 × 900. Neither the document nor the measured inspector overflowed horizontally. Meharry used its 35-apartment capture, Mt View used the 32-apartment capture and Bowfield used the historical 35-lot subdivision. These receipts are for replay, not the current production plan IDs.
- In that browser replay, Mt View exposed both blocked landings and a frontage gap, Meharry showed the protected on-site walk at 4.9% running and 1.1% cross with a separate frontage gap, and Bowfield showed profiled street sidewalks. Mt View recovered from injected WebGL context loss and completed the unsaved option and workspace-tab round trip. A separate no-WebGL historical replay at 1920 × 1080 also returned to the original layout.
- The for-sale Heiman workbook recalculated to zero tie-out failures in LibreOffice. Rental recalculation with nonzero separate sitework identified an omitted sitework row in a workbook control. After correction, the new check reproduced the total from the recalculated values within $0.01. Some later LibreOffice conversions exited without completing, so the final independent full workbook and production-download checks remain open.

## Release follow-up

- The grading panel now distinguishes a corridor cut off by the drive from one with insufficient run for the terrain-model elevation difference. It still shows the landing and does not draw a connection that failed the checks.
- The optional artifact audit now reads the exact app control from the downloaded workbook and checks it against the rendered PPTX and PDF. It also counts pages from the PDF itself. For a local-only smoke test, set `AUDIT_MOCK_FINANCE=1` on the mock server and `AUDIT_EXPORTS=1` on the browser runner. The synthetic assumptions exercise the publication pipeline and do not certify database pricing.
