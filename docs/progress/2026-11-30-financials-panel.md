# Financials tab: the proforma of the plan on the sheet (2026-11-30)

Platform financials handoff, "do next" item 2: the app panel against `fn_plan_financials_app` (fin_v3).

## Owner rulings applied

- Yield on cost decides the best-return plan, so it leads the panel. Once the plan has been priced, it also replaces the for-sale estimate in the header strip.
- Units: the drawing keeps the generator's count, and the panel shows the financed count beside it.
- Any signed-in user can see the proforma. The panel starts a guest session when none exists, the same way plan feedback does.
- The baseline hold is 5 years. 3, 7, 10 and 15 years are available by choice. Refinance and market figures can each be switched off.

## What the panel shows

- Headline:
  - yield on cost;
  - total cost and cost per unit;
  - stabilized NOI;
  - profit and margin;
  - hold-year IRR;
  - the model version.
- Units financed against units drawn. When the count matches but the mix differs, the panel says so and lists both mixes. The Unit program table gets a "Drawn" column.
- Uses, with a total. Interest paid from operations is listed as outside the total, because the engine does not add it in.
- Sources.
- Yield and coverage: development spread, value to cost against its target, debt yield and DSCR.
- Revenue and exit.
- Returns.
- Refinance. A negative cash-out reads as equity in.
- Bear, base and bull exit scenarios.
- Unit program.
- Operations: revenue and expense lines for the stabilized year.
- Budget lines with quantity × rate.
- Year-by-year cash flows.
- Every flag, grouped by kind:
  - not modelled or missing;
  - chosen values (proxy);
  - caveats;
  - market figures with their source;
  - basis.

## Two numbers that disagreed

The header strip carried "Sale margin", from `fn_mf_money`. That is a for-sale (condo-exit) estimate:
- 85% of the area treated as sellable;
- priced at the median of local sales per square foot;
- costed from a default table that is empty (`costs_default_table_empty`).

On Meharry it reads +12.2% live. The rental proforma reads −5.7% profit on cost and 4.37% yield on cost.

- Before pricing, the chip is now labelled "For-sale margin", and its tooltip says it is not the proforma.
- Once the plan is priced for the current options, the chip gives way to "Yield on cost · proforma".

The two models no longer sit side by side as though they agreed.

## Verified

- Live, through the signed-in wrapper, with a session simulated inside the database. Meharry (488278), the two-building plan, 35 units, 54,250 GSF, 4 stories, 61 stalls:
  - yield on cost 4.37%;
  - total cost $13,179,512;
  - stabilized NOI $576,570;
  - profit −$751,391;
  - 5-year IRR −2.0%;
  - refinance at month 29, DSCR 1.03, $1,257,722 of equity in.
  - With a 10-year hold and no refinance: profit $2,331,295, IRR 3.4%.
- In the app, against that recorded answer. The local stand-in backend now answers a guest sign-up when `MOCK_SESSION=1` is set. The panel, the header chip and the mix line are in the evidence images:
  - `evidence/2026-11-30-financials-panel.jpg`
  - `evidence/2026-11-30-financials-kpi.jpg`
- Tests:
  - `ui/FinancialsPanel.test.tsx` (5), using the handoff's 487850 sample and the Meharry mix case;
  - `ui/KpiStrip.test.tsx` (2 new).
  - The site-plan suite passes.

## Not verified here

The browser's own call through PostgREST to the live project can't be made from this sandbox, because outbound traffic to supabase.co is blocked. So the signed-in path was checked inside the database, not over HTTP. The first deployed load should confirm three things:
- the guest session is granted;
- `fn_plan_financials_app` answers over PostgREST;
- no `safeupdate`-class error comes back.

## Next (handoff order)

1. Joint optimization. Feed the unit program back into the generator behind an option. Run the cohort before and after, and show the owner the comparison before release. Then have `fn_plan_optimize` return the frontier.
2. Load the deal folders: operating statements into `cost.opex_comp` and rent rolls into `cost.rent_comp`, each with its location.
3. Load the sale comps from the Delux workbook.
