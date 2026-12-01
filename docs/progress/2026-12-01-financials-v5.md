# Financials tab v5 (2026-12-01)

The owner's v5 mockup is now the Financials tab for multifamily rental plans. It has nine views: Summary, Market Comps, Revenue & Lease-up, Development Budget, Operating Expenses, Financing & Carry, Cash Flow, GP / LP Waterfall and Sensitivity.

## Where the inputs come from
- `public.fn_proforma_sources_app(ogc_fid)` is new and open to the app roles. It returns:
  - the assumption registry (`cost.assumption`, resolved through `cost.v_uw_input`);
  - market statistics, metro rents, the parcel's own tax district rate, and the staffing and ancillary-income library;
  - rent comps with their distance from the parcel.
- The engine's proforma for the plan (`fn_plan_financials`, fin_v3) supplies the unit program (comp rents by bedroom, mix sized to the building area), the hard-cost line, the Metro fee lines, payroll and land.
- Four inputs had no row, so they were added to `cost.assumption` (`fin_mf`): hard-cost contingency 5%, closing 0.37% (TN recordation tax), acquisition fee 1% and asset-management fee 1%. Each carries its basis.
- Each input shows its kind (Database, Market data, Rent comps, Engine), the table and key, the note, the date and the caveat, and whether it is chosen rather than measured. Where the database has an alternative (the market cap rate against the underwriting cap, assessed land against the last sale), it is one click away.
- Edits apply to the selected case. Reset returns the input to its source. Downside and Upside move the exit cap by the registry's spreads.
- Save scenario writes the edits to `public.proforma_scenarios` (owner-only row-level security). The latest one reopens with the parcel.

## The model
`finance/devModel.ts` is monthly:
- closing at month 0 and construction over C months;
- delivery at C+1, lease-up from the absorption rate, and free rent over each lease's first months;
- a pro-rata loan with interest on the average balance;
- sale at C + 12 × hold on the following 12 months' NOI;
- a monthly GP/LP waterfall (pref and capital, then the IRR hurdle, then the residual split);
- a residual land value at the target value-to-cost, and sensitivity grids.

It reconciles to the engine's annual screen on the Summary. For 45 Vantage Way it gives $170.6M against $164.3M; the difference is the contingency, closing costs, acquisition fee and monthly interest.

## The Excel export
`finance/excelExport.ts` (exceljs, loaded on click) writes the firm's 17-tab format adapted for a development:
- 01 Deal Summary, 02 Input Sources, 03 Proforma (240 monthly columns), 04 Returns, 05 Budget & Basis, 06 Tax Sensitivity, 07 Assumptions, 07A Opex Build, 09 Rent Comps, 11 Pricing, 12 Tie-Out, 13 Debt Sizing, 14 Market Comps.
- Every input is a named blue cell on 07 with its source beside it. Everything else is a live formula.
- Rent-roll and T12 tabs are left out (acquisition only).

**Verified:** LibreOffice recalculated the exported workbook, and all 10 tie-out figures plus 4 internal checks read TIE against the app. That covers total cost, NOI, sale value, equity, profit, peak equity, IRR, LP IRR, promote, and residual land to within a cent (`excelExport.test.ts`).

**Not verified:** a live save and reopen against the production database. This environment cannot reach it; tested with the database client mocked.
