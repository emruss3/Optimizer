# Slice L5: live site — financials, pro forma, Excel export, app health

Audited on the live site (optimizer-omega-three.vercel.app) on 2026-12-10, as an anonymous visitor, with Playwright. Mapbox tiles are blocked in this sandbox (rig limit, not an app defect). All dollar figures below were read from the live screens or from the downloaded workbooks; nothing here comes from the local mock except where marked "local".

## What was run

| Run | UTC | Parcel | Plan the engine drew | Build shown | Notes |
|---|---|---|---|---|---|
| explore | 04:28 | 1023 21st Ave N (553602) | 310 apartments, podium | e967809 | Before the throttle, several audit agents live at once. Timings from this run are marked "possibly audit load". |
| stray | 04:44 | none | none | — | My mistake: a script was started without a parcel and loaded the landing page only, outside the wrapper. No parcel opened, no engine call, no failed request. |
| live_mf | 05:41 | 1023 21st Ave N (553602) | 310 apartments, 6 stories (5 over 1 podium), 306,033 GSF, rev fa40af98 | e967809 | Every financial surface read, both Excel exports downloaded. |
| live_th | 13:12 | 468 Ponder Pl (659461) | Default: 117 apartments, two 4-story buildings, 106,720 GSF, rev e9da3b0d. Then switched to Neighborhood: 40 townhomes (mews), rev 69c7b000 | cd85cec | Design change tested; rental and for-sale workbooks downloaded. |
| live_sf | 13:46 | 4701 Bowfield Dr (682644) | 34 lots, 65 × 125 ft, on a loop; rev e97d3c22 changing to 910fdb74 while I read | cd85cec | Read too early: the engine was still comparing street layouts. Engine panel, Grading, Utilities and the Documents workbook captured; the Financials tab click was blocked for more than 8 s. |
| live_sf2 | 14:00 | 4701 Bowfield Dr (682644) | 34 lots, rev 910fdb74, pricing b362ed87 | b53e89a | Waited for the engine (97 s). All seven for-sale sections read, Financials workbook downloaded. |

Live runs used: 4 parcel runs after the throttle (the limit), each through `live_run.sh`. Scripts: `audit/live_fin/run.cjs`, `h.cjs`. Raw captures: `audit/live_fin/live_mf/`, `live_th/`, `live_sf/` (`out.json`, `txt/*.txt`, full-page PNG per financial tab, `downloads/*.xlsx`). Workbooks were recalculated with LibreOffice headless and read with `python3 -I` + openpyxl (`audit/live_fin/xl/`).

## Confirmed from the tie-out slice (not re-proved, live values added)

| Earlier finding | Status | Live values I hold |
|---|---|---|
| 310 drawn / 349 priced / 78 fitted on 1023 21st Ave N | Confirmed | Header "Units 310"; Financials banner "349 rental homes · The plan draws 310 units; the proforma finances 349"; KPI "Concept fit 78 / 310". A fourth count sits in the plan-basis line: "280 units @ ~960 GSF". The investor deck text reads "310 proposed units · 349 priced". |
| Headline returns at $0 land against $27.25M in the engine panel | Confirmed | KPI strip, Financial impact, Overview, Financials tab, Excel: TDC $105.51M, yield on cost 6.06%, IRR 12.1%, profit $42.30M at $0 land. Dock "Financials" (engine fin_v4): land $27,253,000, total $131,537,902, yield 4.71%, IRR 1.3%, profit $4.43M. Same on 468 Ponder: 6.51% / IRR 15.0% at $0 land against 5.54% / IRR 7.3% with $4.13M land. |
| A third pro forma on the Results tab | Confirmed, and worse on the second parcel | 1023 21st: Results TDC $76,706,882, NOI $4,729,803, yield 6.17%. 468 Ponder: Results TDC **$46,898,488** ($439/SF), NOI $1,781,364, yield 3.80%, **profit −$14,510,052**, equity multiple 0.12×, while the other two models show $23.02M and $26.39M total cost for the same 117 apartments. |
| Garage floor priced as asphalt | Confirmed, and extended (finding F3) | 1,387 tons of asphalt, 3,549 tons of stone, 9 storm inlets, 837 LF of storm pipe and 11 light poles are priced on a plan that parks in a podium garage. |
| No curb priced on apartment plans | Confirmed | No curb line in either apartment budget (21st Ave N, 468 Ponder), although the engine's own note says the takeoff covers "paving, curb, sidewalk…". |
| Site work listed twice | Confirmed with cell references | Excel `05 Capex & Basis` rows 11–18 ("Site work" inside vertical, from the DELUX WeHo schedule of values) = $8,351,598 on 21st Ave N, and rows 39–58 "Separate site construction" = $4,540,739. Earthwork appears as $4,500,830 (E11) and again as $801,832 + $1,005,500 (E57, E58). 468 Ponder: $1,838,091 inside vertical plus $1,414,379 separate. |

---

## 1. Multifamily — 1023 21st Ave N (live 05:41 UTC, rev fa40af98, pricing 4b1f02f8)

### 1a. Headline figures by surface

| Figure | Planner KPI / Financial impact / Overview / Financials tab (app model, "fin5") | Dock › Financials (engine, fin_v4) | Dock › Results ("Scheme pro forma") | Excel export | Ties? |
|---|---|---|---|---|---|
| Units priced | 349 | 349 | 310 | 349 (`08 Rent Roll Audit`!C12) | No: 310 drawn, 349 priced, 78 fitted |
| Land | $0 | $27,253,000 | not shown | $0 (`05`!E103) | No |
| Total development cost | $105,509,150 | $131,537,902 | $76,706,882 | $105,509,150 (`12 Checks` #23) | App model = Excel. The three app models disagree. |
| Stabilized NOI | $6,391,599 | $6,195,707 | $4,729,803 | $6,391,599 (#24) | Same pattern |
| Yield on cost | 6.06% | 4.71% | 6.17% | 6.06% (`01`!C27) | Same pattern |
| Levered IRR | 12.1% | 1.3% | not shown | 12.07% (#29) | Same pattern |
| Profit | $42.30M | $4.43M | $9.29M | $42,295,309 (#27) | Same pattern |
| Sale value | $138.17M | $132.23M | $86.00M ("stabilized value") | $138,173,750 (#25) | Same pattern |
| Debt | $56.79M (59.8% of $94.96M) | $80.89M (61.5% of $131.5M) | — | $56,788,118 (#8) | Follows the land difference |
| Hard cost contingency | $3,928,912 (5%) | none in Uses | — | $3,928,912 (`05`!E77) | The engine model carries no contingency line |
| Real estate taxes | $801,681 | $998,583 | — | — | Follows the land difference (appraisal = 75% of cost) |

### 1b. Design-driven lines (dock Financials budget; the Financials tab and Excel carry the same site lines)

| Line | App value | Quantity behind it on the plan tabs | Excel | Ties? |
|---|---|---|---|---|
| Vertical construction | 306,033 GSF × $241.93 = $74,037,505 | 306,033 GSF in header, KPI, Schedule | `05`!C8×D8 = $74,037,505 | Yes. Covers 5 residential floors only (5 × 61,207 SF footprint). The podium garage level has no area and no line. |
| Structured parking | no line | "353 modeled (not drawn as supply)"; Schedule "Pkg req 389"; KPI "Stalls — / not evaluated"; Results "Parking ratio 0.00" | no line | **Not priced, not counted.** 36 stalls short of the Schedule's own requirement, no flag. |
| Asphalt paving | 1,387 ton × $120 = $166,137 | No pavement area shown anywhere on the plan tabs | `05`!E40 | Arithmetic ties; quantity cannot be traced (F3) |
| Stone base | 3,549 ton × $29 = $103,559 | none shown | E41 | Same |
| Sidewalk | 30,453 SF × $15 = $461,058 | none shown on plan tabs | E42 | Arithmetic ties; no drawn quantity visible |
| Curb and gutter | no line | none | none | **Not priced** |
| Water / sewer main | 32 LF $5,150 / 16 LF $2,000 | Utilities view: 32 LF, 16 LF | E43, E44 | Yes |
| Storm pipe / inlets | 837 LF $116,443 / 9 each $51,268 | Utilities view: "9 catch basins, 837 ft… about one basin per 10,000 SF of parking" | E45, E46 | Ties to the Utilities view; sized for a surface lot this plan does not have |
| Street lights | 11 poles, foundations, luminaires = $61,384 | Utilities view: 11 each | E47–E49 | Ties; plan has no street |
| Utilities total | (sum) $236,246 | Utilities view "Utilities cost $236,246" | — | Yes |
| Retaining walls | 5,678 SF × $85 = $482,596 | Grading view: 20 walls, 5,677.6 SF; wall schedule sums to $482,599 | E50 | Yes |
| Earthwork cut | 24,863 CY × $32.25 = $801,832 | Grading view: cut 24,863 CY, fill 731 CY | E57 | Yes |
| Export haul | 2,011 loads × $500 = $1,005,500 | Grading view: 24,132 CY export; "Earthwork cost $1,807,332" | E58 | Yes |
| Sod | 3,716 SY × $6.43 = $23,894 | none shown | E51 | Arithmetic ties only with the unrounded rate (screen shows "$6") |
| Silt fence | 1,458 LF × $5.29 = $7,713 | none shown | E52 | Same (screen shows "$5") |
| Landscaping allowance | 310 dwellings × $1,483 = $459,730 | 310 drawn | E53 | Uses 310 while revenue uses 349; also overlaps the sod line |
| Fencing allowance | 310 dwellings × $1,277 = $395,870 | no fence drawn | E54 | A per-dwelling fence allowance on a podium apartment building |
| Pool | 1 × $226,295 | "Pool · 646 SF water · 1,154 SF deck" | E55 | Allowance; deck, loungers, dog run and grills are not priced |
| Bioretention | 626 CY media × $272 = $170,310 | none shown on plan tabs | E56 | Not traceable |
| Water / sewer capacity fees | 267 "units of flow" × $1,375 / $2,300 = $981,225 | none; 267 is neither 310 nor 349 | `05`!C62, C63 | Not traceable ("capacity flow uses average unit mix") |
| Grading permit | "202,554 disturbed_sf × 1.73% = $3,500" | Grading view: "Disturbed 4.65 ac of 2.88 ac site" | `05`!C70 | A flat fee shown as a percent of square feet; the area is 1.6× the parcel |
| Gross potential rent | $9,103,644 (349 units) | Drawn mix 65/180/62/3 at the same rents = $8,126,868 | `12 Checks` #4 = $9,103,644 | Priced revenue is $976,776 a year (12.0%) above what the drawn mix earns |
| Operating expenses | $2,910,553; per-unit lines × 349 | — | #17 = $2,910,553 | App model = Excel |

Sums checked: site lines add to $4,540,739 exactly; fee lines add to $1,243,356; engine Uses add to $131,537,901 (shown $131,537,902); app-model uses add to $105,509,150.

### 1c. Excel export (both buttons)

- Financials › Export Excel and Documents › Financial model (Excel) produce the same workbook: 33,876 cells compared, 0 differences.
- 20 sheets, 10,972 formulas. After recalculation: **12 Checks = "28 pass, 0 fail, 4 not applicable · NO FAILS"**; no error values on any sheet. Checks 23–32 tie the workbook to the app's Financials tab to the dollar.
- The workbook holds formulas with no stored results (`fullCalcOnLoad` is set). Excel recalculates on open; previews that do not calculate (mail, phone, Drive preview, openpyxl) show every figure blank.
- The toast after download says "17-tab format"; the file has 20 sheets.
- About a third of the sheets are acquisition scaffolding with nothing in them for ground-up work (08 occupancy and delinquency sections, 08B Resident Schedule, 10 T12 Normalization, 13 and 13B Month Cash Actuals, 15 Cash Ledger, 16 Historical Performance; `05` section E "Eviction, set-out and relocation program"; dashboard row "Delinquent Taxes & Liens").
- The workbook is the app model only: land $0, 349 units. It carries no parking count, no drawn unit count, and nothing from the engine panel's $27.25M land case.

---

## 2. 468 Ponder Pl (live 13:12 UTC)

### 2a. Default plan: 117 apartments (rev e9da3b0d, pricing 32c54509)

| Figure | App model (KPI, Financial impact, Financials tab) | Dock › Financials (engine) | Dock › Results | Excel | Ties? |
|---|---|---|---|---|---|
| Units | 117 (same as the plan; fit 111 / 117) | 117 | 117 | 117 | Yes |
| Land | $0 | $4,130,000 (= assessed land only) | — | $0 | No |
| Total development cost | $23.02M | $26,392,678 | **$46,898,488** | ties to app model, 28 pass / 0 fail | Three answers |
| NOI | $1.50M | $1,461,292 | $1,781,364 | | Three answers |
| Yield on cost | 6.51% | 5.54% | 3.80% | | Three answers |
| IRR / profit | 15.0% | 7.3% / $5.6M | profit **−$14,510,052**, 0.12× | | Three answers |

| Design-driven line | App value | Quantity on plan tabs | Ties? |
|---|---|---|---|
| Vertical | 106,720 GSF × $152.69 = $16,294,810 | 106,720 GSF | Yes |
| Parking | no stall line | "216 drawn · 99 reachable from the street · 57 in the bay-fit estimate · 14 meet the surface screen · 161 required". KPI "Stalls 14 / 161", Schedule "Ratio 0.85/u", Results "Stalls 216 / 161 · Parking ratio 1.85" | Five stall counts, two ratios, on one screen |
| Asphalt / stone | 1,306 ton / 3,341 ton | no area shown | Not traceable |
| Sidewalk | 3,564 SF | none shown | Not traceable |
| Curb | no line | — | Not priced |
| Utilities | $437,754 across water 355 LF, sewer 362 LF, 5 manholes, storm 892 LF, 12 inlets, conduit 369 LF, 19 lights | Utilities view, same quantities, total $437,754 | Yes |
| Earthwork | cut 4,276 CY $137,901 + 75 loads $37,500 | Grading view: cut 4,276, fill 3,377, export 899 CY, "$175,401" | Yes |
| Retaining wall | 387 SF $32,853 | Grading view: 3 walls, 387 SF | Yes |
| Capacity fees | 90 units of flow | none; 117 units drawn | Not traceable |
| Existing buildings | Assessed total $19,736,000 against assessed land $4,130,000 (shown as reference chips on the Development Budget tab) | The parcel holds existing condominiums (#100–121) | Neither model carries the improvements in the land basis or a demolition quantity |

### 2b. After the design change: Neighborhood layout, 40 townhomes (rev 69c7b000, pricing 6f4d4c2d)

The change took 15 s to draw. The header switched to "Townhomes 40 / 134 max", the Financials tab switched from the rental model to "For-sale development", and the export switched to a for-sale workbook. Nothing stayed stale and no reload was needed.

| Figure | App (Financials › Summary) | Excel (for-sale workbook) | Ties? |
|---|---|---|---|
| Homes | 40 | 40 (`12 Tie-Out` A20) | Yes |
| Gross sales | $22,043,520 ($551,088 a home) | $22,043,520 | Yes |
| Net sales | $20,720,909 | $20,720,909 | Yes |
| Cost before selling costs | $19,943,792 | $19,943,792 | Yes |
| Profit | $777,117 (3.9% on cost) | $777,117 | Yes |
| Peak equity / debt | $2.96M / $6.31M | $2,962,826 / $6,310,319 | Yes |
| Levered IRR | 26.3% | 26.32% | Yes |
| Workbook checks | — | `12 Tie-Out`: 28 rows TIE, "Failures 0" | Yes |

| Design-driven line (for-sale) | Value | Basis stated in the workbook's `07 Assumptions` | Ties to the drawing? |
|---|---|---|---|
| Site work | $1,639,133 ($40,978 a home) | "Chosen · Priced per lot, not from a takeoff" (while `05 Budget & Basis` labels the same line "Engine site takeoff") | **No.** The drawn alleys, walks, utilities, walls and earthwork do not move this number. The apartment plan on the same parcel was priced from a takeoff. |
| Home size | 2,064 heated SF | "median finished area of 272 attached for-sale homes built 2021–2023" | No. The plan draws 20 × 40 ft homes, three stories assumed (2,400 SF gross). Size comes from the market median, not the footprint. |
| Vertical cost | $176 / SF + $30,000 GC fee a home | "Chosen · Detached-home actuals used for attached homes" | Proxy |
| Soft costs | 9.77% | "Chosen · From a multifamily project" | Proxy |
| Sale price | $551,088 | 18 recorded new-home sales within 1 mile, 12 months | Sourced |
| Sales pace | 4 a month | "Chosen · Equal to the starts pace: no sales-pace row in the registry yet" | Placeholder |
| Permits and taps | $283,830 | Metro fee schedule priced on the plan | Sourced |
| Land | $0 | "No supported bid. At $0 land cost, this design earns 3.90% against your 10.0% target." | — |

Only the Summary section of the for-sale screen was captured on this run (the script did not yet know the for-sale section buttons); the other sections were read from the workbook.

---

## 3. Single-family — 4701 Bowfield Dr (live 13:46 and 14:00 UTC, rev 910fdb74)

34 lots at 65 × 125 ft on a loop, 10.76 acres, drawn "as an OVERRIDE" (R8 allows 58 lots).

### 3a. Headline figures by surface

| Figure | App model (Financial impact, Overview, Financials tab) | Dock › Financials (engine, fin_v3) | Dock › Results | Excel | Ties? |
|---|---|---|---|---|---|
| Homes | 34 | 34 | 34 | 34 | Yes |
| Land | $0 | $7,826,000 | — | $0 | No |
| Gross sales | $22,187,582 ($652,576 a home) | net proceeds $20,856,327 | — | $22,187,582 | Yes |
| Cost before selling | $26,263,721 ($772,462 a home) | $34,339,614 with land ("$1.0M / unit") | — | $26,263,721 | App model = Excel |
| Profit | **($5,407,394)**, (20.6%) on cost | **−$13,483,287**, −39.3% | — | −5,407,394 | App model = Excel; engine differs by the land |
| Levered IRR | (94.6%), 0.11× | "—", 0.00×, "loan not repaid: 3,449,556 outstanding at the end of the schedule" | — | | Different answers |
| Workbook checks | — | — | — | `12 Tie-Out`: every row TIE, "Failures 0" | Yes |
| Results tab | — | — | "Built SF 0 · FAR not reported · Parking Ratio 0.00" | — | Blank or zero for a subdivision |

### 3b. Design-driven lines

| Line | App value | Quantity behind it on the plan tabs | Excel | Ties? |
|---|---|---|---|---|
| Vertical construction | 103,680 home SF × $176 = $18,239,983, plus GC fee 34 × $30,000 | Home Mix & Sales: 8 Station Creek (2,291 SF), 2 Compact Terrace (1,364), 6 Belmont Terrace (4,683), 8 Dogwood Craftsman (2,884), 9 Gladeview Colonial (3,309), 1 lot on a 1,670 SF allowance = 103,681 SF | `07`!C6 = 3,049 SF × 34 | **Yes.** The house plans drawn drive the cost. |
| Sale price | $652,576 a home, one blended price | "Median $214/SF across the 42 counted; at 3,049 SF a home that is $651,000" | `07`!C7 | Arithmetic ties. The 42 comps are all labelled **townhome** (finding F2). |
| Asphalt / stone | 1,410 ton $168,847 / 3,607 ton $105,248 | no street length or pavement area shown on the plan tabs | — | Not traceable on screen |
| Curb and gutter | **177 CY** × $725 = $127,882 | none shown; a developer reads curb in linear feet | — | Not traceable; odd unit |
| Sidewalk | 18,855 SF × $15.14 = $285,465 | none shown | — | Not traceable on screen |
| Water, sewer, storm, electric, lights | $1,327,840 across 10 lines | Utilities view: same quantities, "Utilities cost $1,327,840" | — | Yes |
| Earthwork | cut 21,609 CY $696,890 + import 1,117 CY $16,420 | Grading view: cut 21,609, fill 22,726, import 1,117 CY, "$713,310" | — | Yes |
| Retaining walls | 10,192 SF × $85 = $866,303 | Grading view: 41 walls, 10,192 SF, tallest 10.9 ft, 18 over 4 ft | — | Yes ($25,480 a lot in walls) |
| Site work total | $3,594,895 ($105,732 a lot) | sum of the 19 lines = $3,594,895 | `05`!B6 | Yes |
| Erosion control, sod, landscaping, fencing | not priced ("site excludes: clearing, erosion control, rock, landscaping, … fencing") | 10.48 acres disturbed | — | Priced on the apartment plans, excluded here |
| Fees | $300,482; capacity on 34 units of flow, permits × 34 | 34 homes | `05`!B7 | Yes |
| Grading permit | "456,509 disturbed_sf × 0.88% = $4,000" | Grading view: 10.48 ac of 10.74 ac | — | Area ties; shown as a percent |

---

## 4. What ties (so it is not re-audited)

- **Excel = Financials tab, to the dollar, on all four plans.** Rental workbooks: 28 pass, 0 fail, 4 not applicable. For-sale workbooks: every tie-out row TIE, 0 failures. No error values after recalculation.
- **The two export buttons give the same file** (33,876 cells, 0 differences).
- **Grading view = budget** for cut, export or import and wall face area and cost on all three parcels.
- **Utilities view = budget** for every water, sewer, storm, electric and light line on all three parcels.
- **Single-family heated area = the house plans drawn** (103,680 SF).
- **A layout change rolls through**: header, plan basis, Financials model, pricing id and export all changed within 15 s on 468 Ponder; nothing stale, no reload.
- NaN, "undefined", "null", "[object" and "Infinity": none on any captured screen.

---

## 5. App health across the session

| Period (UTC) | What happened | Read |
|---|---|---|
| 04:28, several audit agents live | `fn_generate_mf_site_plan_v2_app` returned 500 after 20.5 s; the app fell back to `engine-long`, which took 117.7 s; plan on screen after 143 s. One `fn_plan_financials_app` request failed. | **Possibly audit load.** The fallback worked. |
| 05:41, throttled | 21st Ave N plan on screen in 19 s (`fn_engine_call` 12.3 s). No 5xx. | Normal |
| 13:12, throttled, engine gate live | 468 Ponder plan in 32 s (`fn_engine_call` 15.5 s, then 5.1 s). Townhome layout drawn in 15 s. No 5xx. | Normal |
| 13:46 and 14:00 | Bowfield: a first plan in 8 s, then the engine compared street layouts for about 90 s (nine `fn_engine_call`s of 5–13 s). "Queued: the plan engine is busy with other plans" appeared as designed. | Expected with the gate |

| Item | Evidence | Note |
|---|---|---|
| 401 on every parcel open | `site_plans` GET and `fn_list_mf_candidates` POST (twice) on each parcel; `fn_plan_pattern` POST (twice) on Bowfield. Three or four red console errors per open. | The visitor is anonymous and these need a sign-in. The app should not call them when signed out. |
| Aborted pricing request | `fn_plan_financials_app` status 0 once on each Bowfield open | Superseded when the revision changed; harmless, but it prices a plan that is about to be replaced |
| Page stalls, single-family | Run 1: Financials tab click blocked more than 8 s and a tab switch took 6.1 s while layouts were being compared. Run 2: after opening Documents, three clicks in a row were blocked 8 s each (the deck "taking this project's views"). | This rig has no GPU, which makes 3D capture slow; the stall itself is real. Retested once, seen both times. |
| Tab switching otherwise | 80–260 ms on all plans | Fine |
| Console and page errors | 0 page errors. Console errors are the 401s plus blocked map hosts (rig). | |
| Layout at 1280 px | No horizontal page scroll. Financials tab strip clips: "Sensitivity" ends at 1,289 px. First screen of Financials at 1280 × 800 is headers and banners down to about y = 660; the KPI cards are cut by the footer. | `live_mf/w1280_financials.png` |
| Layout at 1600 px | The dock (Schedule, Results, Financials) is a narrow column at the bottom right; its content starts below the fold. That is where the engine's land-inclusive pro forma lives. | `live_mf/dock-financials.png` |
| Build stamps | e967809 (05:11), cd85cec (13:04), b53e89a (13:50): three deployments during the audit | Figures in this report span them |
| Pricing id | Bowfield rev 910fdb74 priced as b2f3beb2 at 13:46 and b362ed87 at 14:00 with the same figures | A saved workbook cannot be matched to the screen by pricing id (cause not verified) |

---

## 6. Ranked findings

Each: plan, evidence, what the owner would expect, fix, effort (S under a day, M 1–3 days, L a week or more), where it lives.

### P0 — wrong numbers shown to the owner

**F1. The Results tab carries a pro forma that matches nothing else, and on 468 Ponder it is off by a factor of two.**
- 468 Ponder, 117 apartments: Results shows total cost $46,898,488 ($439/SF), profit −$14,510,052, equity multiple 0.12×. The Financials tab shows $23.02M and the engine panel $26.39M for the same revision. On 21st Ave N it reads low instead: $76.7M against $105.5M and $131.5M.
- Evidence: `live_fin/live_th/txt/dock-tab-results.txt`, `live_fin/live_mf/txt/dock-tab-results.txt`. Its own caption says it runs "on this app's default rents, costs and rates".
- Expect: one answer per plan.
- Fix: remove the scheme pro forma from Results, or feed it from the same pricing the Financials tab uses. S. App.

**F2. Detached homes are priced from townhome sales at one flat dollar per square foot, so no single-family plan here can show a profit.**
- Bowfield: the sale price is "median $214/SF across the 42 counted" times the blended 3,049 SF = $652,576 a home. All 42 comps are labelled townhome (Poplar Loop, Sweet Shrub Loop), 716 to 2,124 SF, $268,000 to $600,000; four of them are 716–720 SF at $465–$490/SF. The plan draws 4- and 5-bedroom detached homes up to 4,683 SF on 65 × 125 ft lots.
- Cost side: $176/SF vertical plus 9.77% soft cost is $193/SF. After the 6% selling cost the price nets $201/SF, which leaves about $8/SF to carry a $30,000 GC fee and $126,000 a lot of site work, fees and their soft costs. No house size breaks even on these inputs. Result on screen: a loss of $159,041 a home at $0 land, IRR (94.6%).
- All homes carry one blended price: a 1,364 SF Compact Terrace and a 4,683 SF Belmont Terrace are both priced at $214/SF.
- Evidence: `live_fin/live_sf2/fs-home-mix-sales.png`, `live_sf2/txt/fs-home-mix-sales.txt`, `live_sf2/fs-summary.png`.
- Expect: detached comps for detached homes, a price per house plan, and a warning when the only comps are another product.
- Fix: filter comps by product type and size band; price each house plan from its own band; say so on screen when the comps are a different product; show price by plan in Home Mix & Sales. M. Engine (`fn_plan_financials` price step) and app.

**F3. On 21st Ave N the priced surfaces add up to 1.6 times the parcel, and the garage has no cost.**
- Footprint 61,207 SF + sidewalk 30,453 SF + sod 33,444 SF (3,716 SY) = 125,104 SF, which is the whole 125,453 SF parcel. On top of that the budget prices 1,387 tons of asphalt (about 76,000 to 113,000 SF at 3 to 2 in), 3,549 tons of stone, 9 inlets, 837 LF of storm pipe and 11 light poles: $498,791 of surface-lot work on a plan that parks in a podium. The total is close to the 202,554 SF "disturbed" figure, 4.65 acres on a 2.88-acre site.
- The podium level (61,207 SF, 353 stalls modeled) has no area and no line. Vertical is 306,033 GSF, which is the five residential floors only.
- Evidence: `live_fin/live_mf/txt/dockFinPanel.txt`, `live_mf/view-grading.png`, Excel `05 Capex & Basis` rows 40–58. Asphalt area is my conversion from tons, not a figure on screen.
- Expect: pavement only where pavement is drawn, and a garage priced by stall or by area.
- Fix: take quantities by drawn element class; price structured parking per stall or per garage square foot; add a check that priced areas inside the line do not exceed the site. M. Engine takeoff, with an app-side check.

**Confirmed P0s from the tie-out slice, with the dollar effect.** Pricing 349 homes where 310 are drawn adds $976,776 a year of gross rent (12.0%); at the model's 66.6% margin and 5.5% cap that is about $11.8M of value from homes that are not on the plan. Headline returns at $0 land: 6.06% against 4.71% on 21st Ave N, 6.51% against 5.54% on Ponder, and a $5.4M loss against a $13.5M loss on Bowfield.

### P1 — numbers that cannot be traced to the design

**F4. "No supported bid" on all four plans; the tool never returns a land price, and the engine's land figures rest on three different bases.**
- 21st Ave N: 1.10× value to cost at free land against a 1.35× target whose source reads "Owner's target on a distressed acquisition. A ground-up target has not been set". Ponder apartments 1.14×. Ponder townhomes 3.9% against 10%. Bowfield −20.6% against 10%.
- Engine land: $27,253,000 on 21st Ave N (3.9 times the $6,947,800 assessed value, "land comp search widened"); $4,130,000 on Ponder (exactly the assessed land value); $7,826,000 on Bowfield ("land comps wide range: $5.54 to $32.52 per SF of land across 4 deals").
- Expect: what the design supports paying, even when the answer is negative, and one stated land basis.
- Fix: set ground-up targets; show the residual as a number ("supports −$5.4M: needs $X of cost out"); one land rule with its comps listed. M. Engine and app.

**F5. Existing buildings are ignored.**
- 468 Ponder holds condominiums: assessed total $19,736,000 against land $4,130,000. 21st Ave N is recorded as "school or college". Neither model carries the improvements in the purchase basis, and demolition is not a takeoff line (it appears only as a template share inside vertical: $96,630 on Ponder, $439,051 on 21st Ave N).
- Evidence: `live_fin/live_th/txt/fin5-tab-development-budget.txt` (reference chips), Excel `05`!E17.
- Fix: read the assessor's improvement value and existing footprints; add demolition by existing building area; use total value as the floor for improved parcels. M. Engine.

**F6. The plan tabs do not show the quantities the budget prices.**
- Pavement appears only as tons, curb as cubic yards (177 CY on Bowfield), sod as square yards, bioretention as cubic yards of media, capacity fees as "units of flow" (267 on a 310- or 349-home plan, 90 on a 117-home plan). No tab shows street length, pavement area, curb length or sidewalk area, so none of these lines can be checked against the drawing.
- Fix: a Quantities table on the plan (Schedule dock) in the units a developer reads, each row linked to its budget line. M. App, with the engine returning area and length beside tons.

**F7. The scope of site work changes with the product.**
- Apartment budgets price silt fence, sod, and per-dwelling landscaping and fencing allowances ($395,870 of fencing on a podium building). The single-family budget excludes erosion control, landscaping and fencing on 10.48 disturbed acres. Townhome site work is a per-lot figure ($40,978) that the workbook's Budget sheet calls "Engine site takeoff" and its Assumptions sheet calls "Priced per lot, not from a takeoff".
- Fix: one scope list for every product; allowances only where nothing is drawn; fix the label. S to M. Engine, label in app.

**F8. Almost every operating and financing input comes from one project.**
- Rental: operating costs per unit, staffing, absorption, soft cost, developer fee, loan-to-cost and the tax appraisal share all cite one 134-unit pro forma. For-sale: soft cost "from a multifamily project", townhome vertical cost "detached-home actuals used for attached homes", loan terms from "a bridge loan on an acquisition", sales pace "equal to the starts pace: no sales-pace row in the registry yet".
- The screens disclose this ("Chosen"), which is good; nothing shows a range.
- Fix: a second source or a low/high band per input, and a count of proxies in the header. M. Data.

### P2 — rough

**F9. The land-inclusive pro forma is out of sight.** The dock sits below the fold at 1600 × 1000 and is about 290 px wide, while the KPI strip shows the $0-land yield. Fix with the land decision in F4: one model, land shown in the header. S after F4. App.

**F10. For-sale headlines lead with IRR.** The 40-townhome plan shows "Levered IRR 26.3%" beside a 3.9% profit on cost at $0 land that turns to a loss at −5% prices; Bowfield shows "(94.6%)". Fix: lead with profit on cost and margin; show IRR only with land in. S. App.

**F11. Downside and Upside change only the exit cap.** Total cost, NOI and equity are identical across the three cases on both rental plans. Fix: move rent, cost and lease-up in the cases, or rename them "exit cap cases". S. App.

**F12. Page stalls on the subdivision** (section 5). Fix: capture deck views off the main thread or on demand; do not block clicks while layouts compare. M. App.

**F13. Signed-out calls that can only fail** (section 5). Fix: skip them when there is no session. S. App.

**F14. Excel export.** Formulas carry no stored values, so previews show blanks; the toast says 17 tabs and the file has 20; about a third of the rental workbook is acquisition scaffolding marked "not applicable"; the workbook has no parking count, no drawn unit count and no land case. Fix: write computed values with the formulas, trim the sheets for ground-up, add a "Plan quantities" sheet. S to M. App.

**F15. Raw keys and odd rates on screen.** "202,554 disturbed_sf × 1.73%" for a flat $3,500 permit; "$6" for a $6.43 rate and "$5" for $5.29, so quantity times rate misses by 5–7%; "proxy:fin_mf.sofr", "fees_rest_on_assumptions: mws_water_tap_mf…". Fix: show flat fees as flat, rates to the cent, plain labels. S. App.

### P3 — polish

- F16. Three acreages per plan: 2.88, 2.89 and 2.90 on 21st Ave N; 10.74, 10.76 and 11.40 on Bowfield; 3.36 against "Parameters 3.00 ac" on Ponder.
- F17. Blank or zero metrics: "Built SF 0", "FAR not reported", "Parking Ratio 0.00" and an empty Schedule tab on the subdivision; "Coverage not reported", "Ratio 0.00/u" on 21st Ave N.
- F18. Overview says "5-year hold · market figures" on for-sale plans.
- F19. "Too few sales within 1 mi. Less dense area (78 recorded sales within 1 mi in the last year)" reads as a contradiction.
- F20. Pricing id changes between opens of the same revision (cause not verified).
- F21. Seen locally only, outside this slice: "Garage levels →" opens the section sheet export dialog; Escape closes the whole planner.

### Not verified

- Whether a house-plan change moves the single-family revenue as well as the cost (the model implies yes, linearly at $214/SF; I did not change a house plan live).
- The townhome plan's engine panel and its for-sale sections other than Summary (read from the workbook instead).
- The investor deck's contents (only its cover text on the Documents tab was read).
- Asphalt area in F3 (converted from tons).

## 7. Evidence

Best six screenshots:
1. `/tmp/claude-0/s/875832778877/scratchpad/audit/live_fin/live_mf/w1280_financials.png` — 310 in the header, 349 priced, 78 fitted, $105.51M at $0 land, "17-tab" toast.
2. `/tmp/claude-0/s/875832778877/scratchpad/audit/live_fin/live_sf2/fs-home-mix-sales.png` — house plans drawn and the $214/SF comp rule.
3. `/tmp/claude-0/s/875832778877/scratchpad/audit/live_fin/live_sf2/fs-summary.png` — Bowfield: loss of $5.41M, IRR (94.6%), no supported bid.
4. `/tmp/claude-0/s/875832778877/scratchpad/audit/live_fin/live_th/after_fin.png` — 40 townhomes: IRR 26.3% beside 3.9% profit at $0 land.
5. `/tmp/claude-0/s/875832778877/scratchpad/audit/live_fin/live_mf/view-grading.png` — disturbed 4.65 ac of a 2.88 ac site; earthwork ties to the budget.
6. `/tmp/claude-0/s/875832778877/scratchpad/audit/live_fin/live_mf/fin5-tab-development-budget.png` — the rental budget with site work in two places.

Text captures per screen: `live_fin/<run>/txt/*.txt`. Workbooks: `live_fin/<run>/downloads/`; recalculated copies in `live_fin/xl/recalc_*/out/`.
