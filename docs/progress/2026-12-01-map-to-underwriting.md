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


## Scope 3 and 5, with the map page brief (12-01)

The map page brief arrived mid-change; its items are folded in here.

**One meaning per click.** Before this change, a polygon click with a project open silently added the parcel to the project and opened the Project panel. The rail's Single/Multi-Parcel switch fed an id list that nothing read. The assemblage dialog kept its own list.

Now:
- Without the tray, a click inspects, whether or not a project is open. Search, recent parcels and a canvas click all go through the same validated drawer path.
- "Assemble parcels" (on the rail, and on the drawer, seeded with that parcel) opens one tray. While the tray is open, a click toggles a parcel in or out of it, and a search pick adds it. The tray shows the count, the addresses and the combined mapped area (it says when it fell back to the record), with Remove, Cancel and Continue.
- Cancel returns to the starting parcel's drawer and the camera from before.
- Continue opens the assemblage dialog on the same tray. Plan as one site clears the tray without going back.
- With a project open, "Add N to “Project”" is a separate, named step. It reports what was added, what was already there and what failed; a retry adds only what is missing.

**Stale and failed lookups.** Click A then B: only B may open, even if A's lookup returns last. The same applies to search and recent picks, tested with a delayed response (`latestOnly.test.ts`). A click that finds no record, no outline or a failed lookup now shows a message on the map, with Try again where it applies. Before, these were console-only exits.

**Highlighting.** The open parcel is outlined red and thicker, tray parcels violet, and project members keep orange.

**Map navigation beside the drawer.**
- The zoom buttons moved from top right (under the drawer) to bottom left.
- Search framing pads the drawer's side.
- Fit selection fits the open parcel or the tray; Previous view undoes the last framing.
- Below zoom 14 the map says "Zoom in to see parcels". That is separate from the tiles-failed notice ("Part of the map did not load… that does not mean none match your filters") and from the filter bar.
- Retry map remounts the map at the same camera. Filters and the tray live in stores and survive it.

**Header and drawer.**
- The drawer starts below the header (its real height, measured) from 768 px wide up.
- Secondary labels go icon-only below 1400 px and labels never wrap. Measured with the drawer open, no header action is off-screen or covered at 1440, 1280, 1024 or 820 px.
- On a phone the drawer is a full-screen sheet with its own close button; the phone menu button no longer covers its title.
- Closing the drawer returns focus to the map and keeps the map view.

**Layout.** The app's grid row was `1fr` (auto minimum), so the long rail stretched the map area below the window: 955 px in a 768 px window, which put the tray off-screen. The row is now `minmax(0, 1fr)`, so the rail scrolls inside itself.

**Filters.**
- "Any area", "5,000+ SF" and "20,000+ SF", plus a custom range.
- Color by says it changes colours only.
- The legend says each scheme keeps its own hidden classes and only the scheme on screen filters.
- The folded Map tools toggle shows "N filters on".
- Missing zoning measurements and the records' -5555/-9999 sentinels read "Not recorded".

**Project creation.** A repeated click while a creation is running does nothing. If the project was made but the parcel did not attach, the next try reuses that project and says so.

### Controls

| Control | Status | Evidence |
|---|---|---|
| Polygon click inspects with or without a project | Passed in source/unit; **canvas unverified** | No map token in this sandbox; the handler no longer reads the active project |
| Tray: start from drawer, count, area, remove, cancel restores drawer, continue | Passed | `SelectionTray.test.tsx`, `assembly.test.ts`, browser run at 1024 and 390 (Cancel reopened 2600 W Heiman St) |
| Tray toggle by canvas click | **Unverified** (canvas) | — |
| Add selection to project: named, deduped, reports result | Passed | `SelectionTray.test.tsx` |
| Newest pick wins (A then B) | Passed | `latestOnly.test.ts`; used by canvas click and search/recent |
| Click failure messages + Try again | **Unverified** (canvas) | — |
| Area presets + custom range, map filter expression | Passed (expression); **polygons unverified** | `areaFilter.test.ts`, `MapControls.test.tsx` |
| One filter summary, Clear all, Reset legend | Passed | `ActiveFilters.test.tsx` |
| Projects menu (saved, empty, signed out, New project) | Passed | `Header.projects.test.tsx` |
| Settings removed | Passed | `Header.projects.test.tsx` |
| Development options, "Not recorded" | Passed | browser run at 3 widths, `formatMeasure.test.ts` |
| Compare on saved scenarios | Passed (table); live data unverified | `SavedScenarioCompare.test.ts` |
| Header reachable beside drawer | Passed at 1440/1280/1024/820; phone is a full sheet | browser measurement |
| Zoom buttons, Fit selection, Previous view, Zoom-in notice | **Unverified** (canvas) | — |
| Retry map keeps camera | **Unverified** (canvas) | — |
| Search-to-outline and click-to-drawer timings | **Not measured** | needs a working basemap |

Screenshots (local mock, no basemap): `docs/progress/2026-12-01-map-page/`.
Not done: keyboard selection of parcels on the canvas, and the two-parcel recording. Both need a working basemap and a disposable QA project.
