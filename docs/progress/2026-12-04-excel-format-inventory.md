# Excel format inventory: the owner's reference pro forma (2026-12-04)

The owner's reference workbook (a two-property value-add acquisition) is the format the multifamily export must
follow. This note records its structure so the export can be checked against it. Project names, figures and the
sponsor's name are left out on purpose; "Property A / Property B / Portfolio" stand for the reference's columns.

## Workbook-wide conventions

- 19 sheets, in this order: 01 Deal Summary, 02 Audit Findings, 03 Proforma, 04 Returns, 05 Capex & Basis,
  06 Tax Sensitivity, 07 Assumptions, 07A Opex Build, 08 Rent Roll Audit, 08B Resident Schedule, 09 Rent Comps,
  10 T7 Normalization, 11 Pricing, 12 Checks, 13 (month) Cash Actuals, 13B (month) Cash Actuals, 15 Cash Ledger,
  16 Historical Performance, 14 Market & Sale Comps (14 sits last).
- No defined names. Every link is a direct cell reference, mostly to `'07 Assumptions'!$E$n`.
- Font Aptos Narrow throughout; body 10 pt. Column A is a 2.5-wide margin; labels start in column B.
- Title: row 1 on 01, row 2 elsewhere. Bold 11 pt white on a black fill across the sheet's used columns.
- Row 3 (and sometimes 4): 9 pt italic or plain grey (FF808080) notes.
- Header bands: fill D9D9D9, thin top and bottom border, 10 pt, centred for figures and left for labels.
- Section heads: "A.  NAME" in bold with a thin bottom rule (03, 01), or bold on the grey band (07, 07A, 16).
- Totals: bold with a thin top border. Grand totals: thin top and double bottom.
- Line items are indented (indent 1; sub-lines indent 2).
- Number formats: `_(* #,##0_);_(* (#,##0);_(* -??_);_(@_)` (accounting, no $, negatives in parentheses, dash for
  zero), the same with `.00`, `0.0%`, `0.00%`, `0.00x`, `0`, `#,##0.0`, `mmm-yy`.
- Colours: blue FF0000FF typed inputs, black formulas, green FF008000 links to another tab (01 shows its links black).
- Gridlines on. Zoom 115, except 03 Proforma and 16 Historical Performance at 100.
- Freeze panes: 03 at C8, 05 at C7, 07 at C5, 07A at C5, 08B at C38, 12 at C8, 13B at C8, 15 at D6; none elsewhere.
- Expenses, deductions and uses of cash are negative on 03, 01 and 04; revenue and sources positive.

## Sheet by sheet

| Sheet | Used range | Column widths (A..) | Layout |
|---|---|---|---|
| 01 Deal Summary | B1:P62 | 2.5, 38, 15, 14, 11, 11, 3, 36, 14 x7, 15 | Left: USES (B5:F12, amount, $/unit, $/SF, % total), SOURCES (B14:F18), PROJECT RETURNS bear/base/bull (B22:F31), note merged B32:F32, PRICING (B34:E40), LP RETURNS AND GP ECONOMICS (B43:F49). Right: ANNUAL CASH FLOW panel H5:P51 (T9 annualized, As-Is, Y1..Y5, 5-yr hold): occupancy and rents, revenue, opex by line, NOI, capex, cap rates, debt service, cash flow, sale/reversion, debt and coverage. CONDITIONS TO ANY OFFER bullets merged H54:P62. Every value is a link. |
| 02 Audit Findings | B2:F24 | 2.5, 5, 42, 15, 15, 86 | Band row 6: #, Finding, Property A, Property B, Detail and source. One finding per row (bold), impact links to 07, total row 24. |
| 03 Proforma | B2:BV154 | 2.5, 52, 13, 12 x3, 13 x7, 2, 11 x60 | Row 4 group heads (HISTORICAL / ANNUAL / MONTHLY), row 5 band (historical cash columns C-F, T0, Y1-Y5, 5-yr total, then monthly dates `EDATE(closing, n)`), row 6 month, row 7 year. Sections A Lease-up, B Revenue, C Operating expenses, D Capital, debt and fees (start/end month columns C/D), E Exit and equity cash flow, F GP/LP waterfall (annual), G Fees, H Returns (equity in, profit, IRR, multiple), I Utilities monthly schedule. Annual columns are `SUMIF` / `AVERAGEIF` over the month-year row; balances use `INDEX` at year end. |
| 04 Returns | B2:P87 | 2.5, 44, 14 x6, 52 | Sources & uses (C7:C17), annual cash flow Y1-Y5 (NOI, debt service, DSCR, debt yield), peak equity, exit table bear/base/bull (cap, gross sale, sale costs, payoff, net reversion, $/unit), equity cash flows T0-Y5 and returns (equity, profit, IRR, multiple, yield on cost), recorded downside / utility / footprint case tables, demolition grid. |
| 05 Capex & Basis | B2:K75 | 2.5, 64, 9 x6, 16, 11, 72 | Merged group heads C5:E5, F5:H5, I5:J5; band row 6 (Item, Qty, $/unit, Total ... $/unit, Basis/note). Sections A Interiors, B Exterior/site/amenities, C Hard costs + contingency, D Soft costs (qty x unit cost), E Eviction program, F Development fee, G Total capital program, H Acquisition and carry, I Total project basis. |
| 06 Tax Sensitivity | B2:G31 | 2.5, 46, 16 x3, 10, 56 | Current bill and liens (rows 7-18), reassessment scenarios (rows 20-25), NOI and value impact (27-29), note. |
| 07 Assumptions | B2:I223 | 2.5, 70, 14 x3, 2, 90 | Section heads on the band with property / portfolio column heads and "Basis / source" in G: A Deal, B Debt, C Lease-up, D Revenue, E Operating expenses, F Fees and waterfall, G Property data, H Real estate taxes and liens, K Downside case selector, L Utilities, N Demolition plan. Typed values blue, links green, notes grey in G. |
| 07A Opex Build | B2:P246 | 2.5, 54, 11.5, 11.5, 12, 9, 12, 9, 26, 11, 10, 12.5, 9, 8, 14, 95 | A Drivers (rows 6-21); B line items, wrapped two-line band at row 22 (history and budget columns C-H, driver, qty, unit cost, stabilized annual, $/unit, % of EGI, as-is run-rate, basis), by section with totals; C Summary; D Savings levers; E-H utility reconciliation, invoice register, vacant-unit electric, stabilized utilities. |
| 08 Rent Roll Audit | B2:J87 | 2.5, 42, 13 x7, 46 | Unit mix by type per property (units, % mix, avg SF, market rent, $/SF, occupied, in-place rent, note), then occupancy, delinquency, non-revenue units, roll-forward. |
| 08B Resident Schedule | B2:T786 | 2.5, 11, 10, 10, 7, 11, 9 x3, 11 x4, 10 x4, 9, 9, 24 | Cohort summary (rows 7-36), header band row 37, one row per resident below. |
| 09 Rent Comps | B2:U51 | 2.5, 26, 22, 8, 11, 8, 8, 9, 10, 8 x3, 10, 10, 7 x3, 8, 54, 14 | 1 The export (property, address, units, built, SF, miles, rent/SF, rent/unit, rents by type, occupancy, concessions, counts, include flag, note); 2 submarket read; 3 achievable rent by type; 4 rent factor to 07; 5 rent bases vs comps. |
| 10 T7 Normalization | B2:P62 | 2.5, 40, 13 x6, 60, -, 12 x6 | Trailing cash statement by line (revenue, opex, NOI) per property with annualized and $/unit; what is missing; bridge to true As-Is NOI. |
| 11 Pricing | B2:L65 | 2.5, 46, 16 x3, 10, 52, -, 13 x4 | Maximum supportable price solve (rows 7-20), price-per-unit grid exit cap x value-to-cost (rows 22-29), B stabilized snapshot As-Is / Year 1 / Stabilized by line (rows 34-65). |
| 12 Checks | B2:H90 | 2.5, 6, 64, 15, 15, 13, 9, 70 | Result counts row 5, band row 7 (#, Check, Model, Control, Difference, Status, Control source/note), checks grouped A-J; PASS / FAIL / FLAG. |
| 13 / 13B Cash Actuals | B2:J55 / B2:J75 | 2.5, 46, 13 x3, 3, 13 x3, 58 | One month's cash statement against the trailing average (13B adds a tie to the printed statement and year to date). |
| 15 Cash Ledger | B2:P82 | 2.5, 12, 34, 12 x3, 13, 13, 2, 12 x3, 13, 13, 2, 70 | GL line by category, accrual and cash periods per property. |
| 16 Historical Performance | B2:I102 | 2.5, 46, 14 x3, 13 x3, 70 | A ownership history, B operating history, C underwriting vs history, D tax history, E source conflicts, F market context, G-H market series. |
| 14 Market & Sale Comps | B2:M155 | 2.5, 44, 12, 10, 11, 12, 11 x4, 58 | 1 closed sales, 2 bid vs distress comp, 3 cap rate support with the model exit cap, 4 supply and demand, 5 nearest comps, 6 rent trend. |

## Cross-sheet links (how the reference wires itself)

- 01 reads 04 (uses, sources, returns), 03 (annual lines), 11 (pricing) and 07 (labels via `TEXT`).
- 03 reads 07 (every rate and count), 05 (capital lines by start/end month), 04 (closing uses, loan), 11
  (stabilized GPR and taxes), 07A (concession and turnover drivers).
- 04 reads 07 (price, fees, loan %), 05 (capex), 03 (annual NOI, interest, balance, equity cash flow).
- 05 reads 07 (unit counts, price, fee rates) and 04 (reserve).
- 07 reads 07A (opex per unit), 08 / 08B (units, SF, occupancy), 09 (rent factor), 13B (collection).
- 11 reads 07, 07A, 05, 04 and 10. 12 compares every tab's results with typed controls.

## Applying it to a ground-up development

The app's model is a single-site, ground-up rental: one property column (the "Portfolio" role), no rent roll, no
trailing statements, a construction period before lease-up, a monthly waterfall, and no interest reserve. The export
keeps every sheet, its section letters, bands, labels, formats and freeze panes; it fills each line the app has and
leaves the reference's acquisition-only lines in place, blank, with a grey note.
