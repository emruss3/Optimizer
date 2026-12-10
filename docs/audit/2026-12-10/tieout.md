# Audit slice A: do the numbers tie out?

Date: 2026-12-10. Read-only audit; no source file was changed and nothing was committed.

**Short answer:** the site quantities tie well (floor area, earthwork, walls, utilities, and the Financials tab against the Excel workbook). The unit count, the land basis and the parking counts do not. On the live site, one apartment plan shows three unit counts (310 drawn, 349 priced, 78 shown to fit) and three different pro formas (yield on cost 6.17%, 6.06% and 4.71%).

## How this was measured

- **Live site** (https://optimizer-omega-three.vercel.app, build `fc80692`): two runs through the throttle wrapper, one parcel each. I read the plan summary, dock tabs, Grading, Financials (and sub-tabs), Overview, Documents, building stack and 3D, and downloaded the Excel workbook. View only; nothing saved.
  - Run 1: 1023 21st Ave N (multifamily, fid 553602), plan revision `fa40af98`.
  - Run 2: 2400 W Heiman St (single-family subdivision, fid 550510), plan revision `14c0fa55`.
  - An earlier, unthrottled attempt on 1023 21st Ave N ended in "Server plan failed: the massing service did not respond". Possibly audit load; not counted as a finding.
- **Local app** (:5199 on the mock store) for the same two plans plus 451 Ponder Pl (garden apartments) and 2622 W Heiman St (townhomes, fid 667574). The local numbers for the two live plans were identical to live.
- **Live engine, read-only**: `fn_plan_financials_app` called three times through SQL with the exact request the app sent, because the mock's stored pro formas were stale. I checked first that the function bodies contain no insert, update or delete.
- **Code trace** for where each view gets each number.
- A temporary vitest file measured the 3D polygons against the takeoff; it is deleted.

Status words used below: **seen live** = read off the live site; **local + live engine** = local app screens with the live engine's pricing; **local only**; **code only**.

## 1. Side-by-side tables

### 1023 21st Ave N: 310-apartment podium (seen live; local identical)

| Quantity | 2D plan and header | Dock tabs (Schedule / Results) | 3D model | Floor plans | Grading / Utilities | Engine pro forma (dock Financials) | Financials tab, Overview, KPI | Excel export |
|---|---|---|---|---|---|---|---|---|
| Units | 310 ("280 units @ ~960 GSF" in the plan-basis line) | 310 | label "310 units" | **78 of 310** shown to fit | Utilities: 310 dwellings ("Services: 1 homes") | **349** financed (engine notes 310 drawn) | **"349 rental homes"** | **349** |
| Unit mix (studio / 1 / 2 / 3 bed) | 65 / 180 / 62 / 3 | 65 / 180 / 62 / 3 | n/a | n/a | n/a | 70 / 210 / 66 / 3 | 70 / 210 / 66 / 3 | 70 / 210 / 66 / 3 |
| Gross SF | 306,033 | 306,033 | 61,211 SF footprint × 5 floors = 306,055 | n/a | n/a | 306,033 | 306,033 | 306,033 |
| Net rentable SF | n/a | 231,677 (310 × 747 avg) = 76% of gross; "corridor-only ratio 90%" | n/a | n/a | n/a | about 260,000 (349 × 745) = 85% | 349 × 744 | same as tab |
| Stories / height | 6 stories (5 over 1 podium), est. 64 ft | n/a | 64.0 ft | stack lists R1-R5 plus **P1 and B1** parking | n/a | 6 | 6 | 6 |
| Parking stalls | "353 modeled (not drawn as supply)"; KPI "— / not evaluated" | **389 required** (typology defaults); **ratio 0.00** | n/a | garage P1: 151 drawn / 151 reported (B1 not read) | n/a | not sent | not shown | "Not in the app" |
| Site area | 2.89 ac "planner basis" (2.90 deeded in the parcel drawer) | density 107.4 DU/ac | n/a | n/a | 2.88 ac | n/a | n/a | 2.8859 ac |
| Earthwork | n/a | n/a | same surface | n/a | cut 24,863 / fill 731 / export 24,132 CY; cost $1,807,332 | 24,863 CY $801,832 + 2,011 loads $1,005,500 = $1,807,332 | in sitework | same lines |
| Disturbed area | n/a | n/a | n/a | n/a | **4.65 ac of a 2.88 ac site** | grading permit on 202,554 SF | same | 202,554 |
| Retaining walls | n/a | n/a | drawn | n/a | 20 walls, 5,678 SF face | 5,677.6 SF, $482,596 | same | same |
| Paving | n/a | n/a | "parking" polygon 74,798 SF, **61,211 SF of it under the building** | n/a | n/a | **75,649 SF** priced as 1,387 t asphalt + 3,549 t base = $269,696 | same | same |
| Curb | n/a | n/a | n/a | n/a | n/a | **0 LF** | none | none |
| Sidewalk | n/a | n/a | n/a | n/a | n/a | 30,453 SF, $461,058 | same | same |
| Total cost | n/a | Results: **$76.7M** | n/a | n/a | n/a | **$131.5M** (land $27.25M) | **$105.51M** (land $0) | $105,509,150 |
| Stabilized NOI | n/a | $4.73M | n/a | n/a | n/a | $6.20M | $6.39M | $6,391,599 |
| Yield on cost | KPI 6.06% | **6.17%** | n/a | n/a | n/a | **4.71%** | **6.06%** | same as tab |
| Levered IRR | n/a | n/a | n/a | n/a | n/a | **1.3%** | **12.1%** | 12.07% |

### 2400 W Heiman St: 43-lot subdivision (seen live; local identical)

| Quantity | 2D plan and header | Dock Results | 3D model | House plans | Grading / Utilities | Engine pro forma | Financials tab | Excel export |
|---|---|---|---|---|---|---|---|---|
| Homes | 43 lots | 43 | 43 buildings | 43 in the lot schedule | 43 pads; 43 services | 43 | 43 | 43 |
| House mix | n/a | n/a | Dogwood Craftsman 9, **Belmont Terrace 16**, Station Creek 13, 5 provisional pads | same as 3D | lot schedule: same as 3D | n/a | Dogwood 9, **"Compact Terrace (two-story)" 16**, Station Creek 13, 5 without a design | same as tab |
| Heated SF | n/a | **Built SF 0** | n/a | 2,884 / 1,364 / 2,291 each; 2,003 allowance | n/a | 87,576 home SF | 2,037 per home (87,576 total) | 2,036.65 per home |
| Site area | 13.18 ac "planner basis" | n/a | n/a | n/a | 13.15 ac | 10.99 ac (2.15 ac held out) | n/a | n/a |
| Density | **"3.91 du/ac gross"** (43 ÷ 10.99; on 13.15 ac it is 3.27) | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| Earthwork | n/a | n/a | same surface | n/a | cut 10,724 / fill 12,059 / import 1,335 CY; cost $365,474 | 10,724 CY $345,849 + 1,335 CY $19,625 = $365,474 | in sitework | in sitework |
| Retaining walls | n/a | n/a | drawn | n/a | 29 walls, 1,252 SF | 1,252.4 SF, $106,454 | same | same |
| Paving / curb / sidewalk | n/a | n/a | n/a | n/a | n/a | 86,194 SF / 4,264 LF / 21,779 SF | in sitework $2,995,617 | $2,995,617 |
| Utilities | n/a | n/a | n/a | n/a | water 2,122 LF, sewer 2,129 LF, 7 hydrants, 18 manholes, storm 2,481 LF, 28 inlets (local read) | identical quantities | same | same |
| Total cost | n/a | n/a | n/a | n/a | n/a | $23.28M (land $1.03M from comps) | $25.00M (land $2,038,072, the supported price) | $24,995,828 |
| Profit | n/a | n/a | n/a | n/a | n/a | $4.22M | $2.50M (10.0% on cost) | $2,499,583 |
| Levered IRR | n/a | n/a | n/a | n/a | n/a | 31.3% | 43.0% | 42.99% |

Apart from the land basis, the house-plan name and the Results tab, this plan ties.

### 2622 W Heiman St: 32 townhomes on a mews (local + live engine; not seen on the live UI)

| Quantity | 2D plan and layout panel | Grading | Engine pro forma (live response) | Financials tab | Excel export |
|---|---|---|---|---|---|
| Homes | 32 drawn (candidate estimate said 44) | n/a | 32 | 32 | 32 |
| Home size | 20 × 40 ft footprint; "the 3D view assumes three stories" | n/a | **1,969 SF** (median of 140 nearby attached homes) | 1,969 | 1,969 |
| Site area | 3.26 ac header; 9.9 homes/ac | 3.25 ac | 3.24 ac | n/a | n/a |
| Sitework | alley, greens, guest stalls and walks are drawn | n/a | **$39,097 per lot allowance** ("priced per lot, not from takeoff") | "Chosen: priced per lot, not from a takeoff" | same |
| Earthwork | n/a | cut 1,146 / fill 1,055 / export 91 CY; **cost shown as "—"** | 1,146 CY $36,959 + 8 loads $4,000 | in sitework | in sitework |
| Disturbed area | n/a | 2.22 ac (about 96,700 SF) | grading permit on **141,134 SF** (the whole site) | same | same |
| Total cost / IRR | n/a | n/a | $16.07M (land $0.96M) | $16.48M (land $1,025,874); IRR 53.1% | IRR 53.13% |

### 451 Ponder Pl: 156 garden apartments (local only; plan-level numbers)

- Stalls: 200 drawn, 52 in the bay-fit estimate, 3 that pass the surface screen, 234 required. KPI shows "3 / 234 modeled"; the Schedule tab shows ratio 1.28 per unit (200 ÷ 156); the pro forma request sends `stalls: 200`.
- Concept fit: 195 of 156 (the fit study shows more homes than the plan).
- Curb: 0 LF sent with 69,832 SF of paving.

## 2. What ties (measured)

- **Gross floor area**: plan, 3D footprint × floors, engine, Financials and Excel agree to 0.01%.
- **Earthwork and walls**: Grading view, the pro forma request, the engine's budget lines and the workbook carry the same cut, fill, haul and wall-face quantities, and the Grading tab's cost equals the engine's lines to the dollar (both live plans).
- **Utilities quantities**: the Utilities view and the engine budget match line for line on the subdivision.
- **Financials tab and Excel**: total cost, NOI, IRR, profit, homes and land agree; the workbook's own check sheet carries the app's figures.
- **Subdivision home count and heated area**: 43 homes and 87,576 SF agree across plan, 3D, lot schedule, engine, Financials and Excel.

## 3. Ranked findings

### P0: wrong or contradictory headline numbers

**1. One apartment plan carries three unit counts: 310 drawn, 349 priced, 78 shown to fit.** (seen live)
- Evidence: live planner shows "Units 310", "Concept fit 78 / 310" and "Financed 349 units; 310 drawn on the plan" on one screen (`tieout/live1_mf602_planner2d.png`). Financials tab headline is "349 rental homes"; the workbook rent roll is 70 / 210 / 66 / 3; the investor deck cover reads "310 proposed units · 349 priced".
- Size: priced gross rent is $9,103,644 a year. The drawn mix at the same rents is $8,126,868, so revenue is 12% above the drawing.
- Cause: the app sends only units, GSF and stories (`api/planFinancials.ts:120-124`; stalls are withheld while unverified, `SiteWorkspace.tsx:4712`). The engine's `fn_plan_financials` then calls `fn_mf_apply_unit_mix`, which re-sizes the mix to the building area at 85% efficiency. The site engine had sized the same building to 310 because parking (353 stalls) was the limit. `finance/inputs.ts:93-97` takes the engine's count for the program.
- Fix: send the drawn unit mix and modeled stalls with the plan, and have the pro forma finance the drawn mix unless the user asks it to re-size. Then make the fit count the cap once the floor-plate rework is trusted.
- Effort: M. Engine (hold the mix) plus app (send it).

**2. Headline returns assume free land; the engine's panel beside them does not.** (seen live)
- Evidence: KPI strip, Financial impact, Overview and the Financials tab show yield on cost 6.06% and IRR 12.1% at $0 land, because "no supported bid" falls back to zero. The dock's Financials tab on the same page shows the engine's run with $27.25M of land: yield 4.71%, IRR 1.3% (`tieout/live1_mf602_tab_financials.png`, `live1_mf602_dock_financials.png`).
- Only the Financials tab says "Returns shown at zero land cost". The KPI strip and Overview do not.
- Cause: `finance/inputs.ts` `caseValues` uses the residual land, which is $0 when the target is not met; the engine uses land comps.
- Fix: one land basis for every surface. When no bid is supported, either price at the engine's land basis or label every headline "at $0 land". Retire the engine panel's separate headline or show it as the same case.
- Effort: M. App.

### P1: wrong quantities or costs, or views that disagree

**3. A third pro forma on the Results tab.** (seen live)
- Results shows total cost $76.7M, NOI $4.73M, yield 6.17% from a legacy client model with fixed inputs ($165/SF wood frame, 35% expense ratio, default rents): `src/engine/proforma.ts:80-106`, called at `SiteWorkspace.tsx:3287`.
- Fix: remove it or feed it the detailed model's figures. Effort: S. App.

**4. The podium garage floor is priced as site asphalt.** (takeoff seen live; overlap measured locally)
- `pave_sf` is 75,649 SF on a 2.88-acre site with a 61,207 SF building. The plan's "parking" polygon is 74,798 SF and 61,211 SF of it lies under the building. Real exterior paving is about 14,100 SF.
- Cost effect: $269,696 of asphalt and stone base where about $50,000 is due. Bioretention is computed on footprint + paving + walks, so the footprint is counted twice: 626 CY ($170,310) against about 396 CY. Sod is understated for the same reason.
- Cause: `render3d/siteTakeoff.ts:86` sums every paved-kind polygon without subtracting building footprints or structured parking.
- Fix: union the paved polygons and subtract building footprints. Effort: S. App.

**5. No curb is priced on apartment or townhome plans.** (seen live on 1023 21st Ave N)
- `curb_lf` is 0 with 75,649 SF, 69,832 SF and 67,800 SF of paving on three apartment plans. The takeoff counts curb only along public street lines (`siteTakeoff.ts:87`). The subdivision gets 4,264 LF.
- Fix: take curb along drive and parking-court edges. The engine already has a "Curb and gutter" line. Effort: S to M. App. Whether the 3D draws those curbs is slice E's question.

**6. Townhome pro formas do not use the drawn site.** (local + live engine)
- The request carries only earthwork and unit width. `siteTakeoff` returns nothing unless the plan has designed street profiles or sewer laterals (`siteTakeoff.ts:82`), and a mews plan has neither.
- Result: sitework is a $39,097-per-lot allowance; the alley, guest stalls, walks and utilities are not taken off; the water and sewer line fees are skipped for lack of a quantity; the grading permit is priced on the whole site (141,134 SF) while the Grading view says 2.22 acres.
- Fix: build the takeoff for alleys, walks and services on plans without public streets. Effort: M. App.

**7. Site work appears twice in the budget detail and the workbook.** (seen live)
- The Development Budget splits the $74.0M vertical cost by a reference project's schedule of values, which includes "Site work, 8 lines, $8,351,598" (earthwork, paving, site utilities, stormwater, landscaping). Below it, "Separate site construction" lists $4,540,739 for the same kinds of work from the plan. The workbook does the same (`05 Capex & Basis` rows 11-18 and 39-58).
- The total is right: the engine already cut the vertical rate to 87.3%. The line items contradict the label "vertical; sitework priced separately".
- Fix: when sitework is priced from the plan, spread the vertical cost over building trades and GC lines only. Effort: S to M. App (`finance/BudgetDetail.tsx`, `excelExport.ts`).

**8. A manual plan edit changes nothing downstream.** (local only)
- Test: in Edit mode I deleted the garage element (the plan's only parking, 74,798 SF) and clicked Done.
- Result: the revision id stayed `fa40af98`; the headline still read "353 modeled" stalls; no new pricing request was sent; the takeoff, Grading view and pro forma were unchanged; no "out of date" notice appeared (`tieout/edit602c_done.png`).
- Fix: an edit must produce a new revision, recompute the plan metrics and takeoff, and mark pricing stale until re-priced. Effort: M to L. App.
- Not tested: adding a building, changing stories, or the same edit on live.

**9. One parcel open prices the plan up to nine times, including a superseded plan.** (seen live)
- 2400 W Heiman: six `fn_plan_financials_app` and three `fn_plan_land_value_app` calls. Three were for a 10-home plan the 43-lot plan replaced; two were for an interim takeoff (walls 2,083 then 1,252 SF; paving 71,770 then 86,194 SF). The engine's IRR answers ran 13.2%, 4.2%, 19.1%, 30.3%, 30.3%, 31.3%.
- 1023 21st Ave N: priced once without the takeoff ($139.4M) and again with it ($131.5M).
- Fix: price once, when the final plan and its takeoff are both ready. Effort: S to M. App. This also cuts engine load.

### P2: inconsistent supporting numbers

**10. Parking counts do not tie.** (seen live on 1023 21st Ave N; 451 Ponder local only)
- 1023 21st: 389 required (typology defaults, `ui/TabulationPanel.tsx:89-96`), 353 modeled, 151 drawn on P1, KPI "not evaluated", ratio 0.00, nothing in the pro forma or workbook.
- 451 Ponder: 200 drawn, 52 bay-fit, 3 usable, 234 required; ratio 1.28; the pro forma is sent 200 while the KPI shows 3 (`SiteWorkspace.tsx:5169` overrides the displayed count only).
- Fix: one parking record (required, provided by kind, verified) read by every panel and by pricing. Effort: M. App, plus the engine for the requirement.

**11. Site acreage differs by view.** (seen live)
- 1023 21st: 2.90 deeded, 2.89 header, 2.88 Grading and zoning, 2.8859 workbook.
- 2400 W Heiman: 13.18 header, 13.15 Grading, 10.99 in the pro forma. The header's "3.91 du/ac gross" is computed on the 10.99 net acres.
- Sources: `SiteWorkspace.tsx:4075, 6132, 7315, 7443, 7607`; `ui/GradingPanel.tsx:263`; the engine's `site_acres`.
- Fix: one site record with deeded, mapped and planning (net of held land) acres, each labeled. Effort: S. App.

**12. Disturbed area is larger than the site.** (seen live)
- 4.65 acres on a 2.88-acre site; the Grading view itself reports 1.73 acres graded off the property. The 202,554 SF feeds the grading permit, sod and silt fence quantities.
- Fix: price on the on-parcel area and report off-site grading separately. Effort: S. App; the off-site grading itself belongs to the grading slice.

**13. The stormwater capacity fee is never priced.** (live engine response)
- Every response carries "fees not priced, missing quantity: mws_sw_capacity (impervious_sf)". The app never sends `impervious_sf`.
- Fix: send footprint + paving + walks once finding 4 is fixed. Effort: S. App.

**14. The Grading tab shows no earthwork cost when a plan has no retaining walls.** (local + live engine)
- 2622 W Heiman: the engine priced $36,959 + $4,000; the Grading tab shows "— no quantity-based price applied". `SiteWorkspace.tsx:4813-4821` needs both an earthwork line and a wall line before it uses either.
- Fix: accept the earthwork rate alone. Effort: S. App.

**15. Two unit counts inside one pro forma.** (seen live)
- Landscaping and fencing allowances are on 310 dwellings, capacity fees on 267 units of flow, revenue and cost per unit on 349. Resolved by finding 1. Engine.

**16. One house plan has two names.** (seen live)
- Grading lot schedule and 3D: "Belmont Terrace" on 16 lots. Financials and workbook: "Compact Terrace (two-story)" on 16 lots. Counts agree.
- Fix: one display name per design id. Effort: S. App.

**17. The Results tab is empty for subdivisions.** (seen live)
- Built SF 0, FAR "not reported", parking ratio 0.00 for 43 homes and 87,576 heated SF. Effort: S. App.

**18. The plan-basis line names a different unit count.** (seen live)
- "280 units @ ~960 GSF" beside a 310-unit plan. Effort: S. Engine text or app.

**19. Parking levels disagree.** (seen live; partly unverified)
- The building stack lists P1 and B1; the headline says "5 over 1 podium" and Code Compliance says "1 parking level + 5 residential". I did not read B1's stall count, so the garage total against 353 is unverified.

### P3: wording and duplicated logic

**20.** Utilities view says "Services: 1 homes" and "every home drains, 1 of 1" for a 310-apartment building (`ui/UtilitiesPanel.tsx:122-123`). Local only.

**21.** The Schedule tab builds its unit-mix table separately from `ui/unitMixReconcile.ts`, which the headline and the pro forma use (`ui/TabulationPanel.tsx:62-96`). Same numbers today; it can drift. Code only.

**22.** Coverage reads "not reported" on 1023 21st Ave N though footprint (61,207 SF) and site area are known (about 49%). Seen live.

**23.** Townhome layout panel: the candidate estimate was 44 homes, the drawing has 32, and the "default" badge still reflects the estimate. The panel says so. Local only.

## 4. Quantities no other view can verify

- Landscaping, fencing and pool allowances (per dwelling or lump sum) have no drawn quantity.
- Sidewalk on 1023 21st Ave N: 30,453 SF is 24% of the site. I could not verify what it includes (unverified).
- Townhome sitework: a per-lot allowance with no drawn quantity (finding 6).
- Land: the engine's comps figure, the supported price and $0 are three different bases (finding 2).
- Soft cost, developer fee, financing and contingency are percentages; contingency exists in the detailed model ($3.93M) and not in the engine's run.

## 5. Not verified

- A townhome plan on the live UI (no live runs left); the engine response for it is live.
- Manual edits on live, and edits other than deleting an element.
- A house-plan change. It was proved earlier in this session; I did not re-test it. Lots and heated area did tie on live.
- Program edits made inside the Financials tab. By code (`finance/inputs.ts` `editedBasis`) they change the pro forma only and say so; not exercised.
- B1 garage stall count.

## 6. Evidence files

All under `/tmp/claude-0/s/875832778877/scratchpad/audit/tieout/`.

- `live1_mf602_planner2d.png`: live, 310 / 349 / 78 on one screen.
- `live1_mf602_fin_development-budget.png`: live, "349 rental homes", land $0.
- `live1_mf602_dock_financials.png`: live, engine panel at 4.71% and 1.3% IRR.
- `live1_mf602_dock_results.png`: live, the third pro forma.
- `live1_mf602_grading.png`: live, disturbed 4.65 of 2.88 acres.
- `edit602c_done.png`: local, numbers unchanged after deleting the garage.
- Data: `live1_mf602.json`, `live2_sf510.json` (page text, requests and engine responses), `live1_mf602.xlsx`, `live2_sf510.xlsx`, `l2_th574b.json`, `l2_th574b.xlsx`, `live_fin_602.json`, `live_fin_510.json`, `live_fin_574th.json`.
- Scripts: `tielive.cjs` (harvest), `xl.cjs` (workbook reader), `edit4.cjs` (edit test).
