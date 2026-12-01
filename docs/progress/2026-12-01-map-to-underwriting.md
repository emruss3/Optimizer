# Map-to-underwriting brief: scopes 1 and 2 (2026-12-01)

Source: "Parcel Proforma · Map-to-underwriting implementation brief" (audited production build 6f11406), fixture 45 VANTAGE WAY · 08104022100 · MUG.

## Reproduced from the code (before)

`src/components/ParcelUnderwritingPanel.tsx` priced the parcel twice on one screen.

- **Two totals.** The summary was land + hard cost at an assumed 2.0 FAR + soft % + contingency %. The "TDC" beside the detailed editor was the default line items (`computeBreakdown`), which carry no land. That is the audit's $231,076,861 against $317,910,876.
- **Opening the editor changed the summary.** `CostEditor` kept its own copy of the line items. It called `onTotalCostChange` from inside a `useMemo`, so mounting it replaced the summary's total with the editor's. Closing and reopening it threw the edits away (fresh state each time).
- **The area read 0 sq ft.** The header printed `parcel.sqft || 0`, so a record with acres and no square feet showed "0 sq ft".
- **Recalculate and Save did nothing useful.**
  - The header Recalculate had no handler.
  - The bottom Recalculate called `window.location.reload()`, losing every input and the map camera.
  - Save to Project had no handler.
- **Inputs.** The Rent/Unit/Month field fed nothing: the rental value used rent per SF. An emptied field became `NaN`. "Yield on Cost" was profit over cost, which is margin on cost.
- **Routing.** The planner opened on the address's `?projectTab=` whatever button opened it. Clicking Site Planner from a `?projectTab=financials` URL opened Financials.

## Scope 1: one parcel economics model

**The calculation: `src/lib/parcelQuickScreen.ts`.**
- **The cost basis.** The line items are the one basis. Total development cost = land (acres × land price per acre) + the line items.
- **One number everywhere.** The summary, the editor's "TDC" (shown as land + costs), the PDF export and a saved scenario read the same result.
- **The hard cost field.** It edits the hard-construction line itself, which starts at the use type's rate.

**The editor (`CostEditor`).** It is controlled and only displays the total. Edits survive closing and reopening, and opening it changes nothing.

**The area.** It is the record's square feet, else the deeded acres converted, labelled "(from deeded acres)". With no area at all the screen says so and prices nothing; it never treats a missing area as 0.

**Labels.**
- The assumed program (2.0 FAR, 25 units an acre) is labelled as a modelling assumption, not a checked entitlement, beside the parcel's existing use.
- **Draw a plan** opens the planner, where the proforma prices a drawn plan.

**Inputs.**
- An emptied field is missing, and the default applies again. 0 is zero.
- The rent field now feeds the rental value.
- A Land $/acre field is added.
- "Margin on cost" is labelled as such.

**Recalculate.** One working Recalculate re-reads the defaults for anything not overridden, keeps your edits, and stamps the time. No page reload.

**Save scenario (`src/components/SaveScenario.tsx`, table `public.parcel_underwriting_scenarios`, owner-only row-level security).**
- **What it saves.** Strategy, assumptions, line items, program and results, once per click. A retry reuses the save id, so it never saves twice.
- **Where it saves.** It says where: your account, or one of your projects you choose.
- **Sign-in.** It offers sign-in when needed.
- **Failures.** It reports a failure with Retry.
- **Reload.** The latest scenario for the parcel reopens with the panel.

**PDF.** The export carries the scenario shown: strategy, program assumptions, line items, land, costs and the total.

**Verified (unit and component tests on the Vantage figures).**
- Summary total = editor total = `computeUnderwriting` total, to the dollar.
- Opening, closing and reopening the editor leaves the summary unchanged.
- An edit moves both together.
- Unchanged inputs give identical results.
- Recalculate keeps the edit.
- Missing area prices nothing.
- An empty field differs from 0.

## Scope 2: the destination follows the button

**The drawer.**
- **Site Planner** opens the planner tab.
- **Underwrite the plan** opens Financials.
- **Draw a plan**, from the underwriting screen, opens the planner.
- **Resume last plan** opens the planner.

**Explicit choices win.** The choice is passed to the workspace as `initialTab` and written to the address at once, so a stale `?projectTab=` never wins over the button. A tab-only link with no site still opens on its tab.

**Changing parcel.** The planner and the underwriting panel are keyed to the parcel, so opening another parcel never shows the previous parcel's numbers.

**Financials.** With no plan on the sheet, the plan-backed Financials page offers **Draw a plan** and says that the drawer's Underwriting tab is a quick screen on an assumed program.

**Verified.** From `?projectTab=financials`, Site Planner opens the planner and Underwrite opens Financials, each for the parcel clicked.

## Not done in this change

Scopes 3–5 (one selection with a tray; projects menu; area presets and filter summary; Settings and Compare; map-failure and narrow-screen paths) follow in their own changes. HBU under "Development options" is part of the scope 3–4 change.

**Not exercised here.** A live save against production. A real PDF file: the edge function receives the scenario, but its renderer does not print it yet. Production-build latency.

## Scope 4: map controls (second change)

| Before | After |
|---|---|
| Header Settings button, no handler | Removed until there are working settings |
| Projects menu built from the active project only; "No projects yet" whenever none was open | Lists the signed-in user's saved projects (newest 20). "No project is open" is shown separately from "You have no saved projects yet" and "Sign in to see your saved projects". A failed load says so, with Retry. New project… is in the menu. |
| "All Parcels (0+ sqft)", "Large Only (5k+ sqft)", "Huge Only (20k+ sqft)" | Area: "Any size", "5,000+ SF", "20,000+ SF", plus custom Min and Max in SF or acres. The size legend reads in SF ("5,000–20,000 SF"), not Large/Huge. |
| On-map filter bar listed zoning districts only; the rail could say "All Parcels" while the legend showed one class | The on-map bar lists the area range, the zoning districts and the hidden legend classes together. Each can be removed, and Clear all clears all three. In the rail, Reset legend restores only the legend. |
| Legend "only" visible on hover | "Only" is always visible and keyboard-focusable |
| "Navigate · Map View" single-item rail section | Retired; the rail is the map tools (a keyboard-accessible toggle with aria-expanded) and "Recent parcels" |
| Start page "Recent projects" listing parcels opened on this device | "Recent parcels" |
| Full Analysis: parcel summary and Site Plan tab repeating the drawer; "N/A ft", "N/A%" | "Development options": highest and best use plus the zoning regulations, with "Not recorded" for missing measurements. HBU's design button still opens the planner. The drawer button and its zoning summary use the same wording. |
| Drawer "Feasibility" before any check ran | "Site facts" |
| Compare drawer got `null` for both results, so it only ever showed its empty state | Compares up to six scenarios saved to the open project, using the figures each was saved with, with differences from the first. With fewer than two, it says what to save and where. |

Tests: `areaFilter.test.ts`, `MapControls.test.tsx`, `ActiveFilters.test.tsx` (area + legend + Clear all), `Header.projects.test.tsx`, `SavedScenarioCompare.test.ts`, `formatMeasure.test.ts`. 158 files / 1,377 tests pass in site-plan, components, lib, map, store and hooks. The typecheck has no new errors.

Still to do: scope 3 (one selection with a tray, assemblage retry and dedupe, one creation flow) and scope 5 (map-failure fallback, Retry map, and narrow-screen and focus checks).
