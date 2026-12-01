# The six tabs laid out to the handoff mockups, with loading rings and work that starts on its own (2026-12-01)

Owner:
- "You didn't fully match the layout of the ChatGPT handoff."
- "When the project is thinking, we should see a loading circle %, in the box that's loading."
- "The overview tab should kick off the render and financials once the site planner completes."

Source: "Parcel Proforma workspace reorganization", its six mockups (`renders/01`–`06`). The first pass (PR 304, `2026-12-01-project-shell.md`) put the tabs in place but kept the planner's old header and laid out the pages its own way. This pass follows the mockups' layout and hierarchy. Every figure is the plan's or the proforma's own; no mockup value is used.

## On every tab (all six mockups)

- **Header.**
  - "Parcel Proforma", then the breadcrumb "Projects / address". Projects returns to the map, as Back to map did.
  - The revision's state: Draft or Saved.
  - **Generate OM**, which opens Documents for this revision (handoff: "a route/action into Documents"). The app builds no offering memorandum, and Documents says so.
- **Option row.** The address, the zoning and acres, then the option on the sheet. It is a selector when more than one option is drawn, and it switches through the planner's own handler. The revision chip (Draft revision or Saved revision) sits beside it.
- **Footer.** The option and its state, and "Design, checks, renders and model use the same revision (id)".

## Per tab

| Mockup | What it shows now |
|---|---|
| 01 Overview | Plan first. A slim strip across the top of the Site Planner card (owner, 12-01): **units, FAR, building SF and parking stalls, each against its limit** (the zoning's maximum units or density × acres; the district's maximum FAR; the floor-area ceiling for how the plan parks; the required stalls), with a bar and the reason on hover. A limit the zoning does not set reads "no max". The page keeps the render in view. The Site Planner card has the plan without its title block and the plan's one-line summary. The Renders card below it has a massing still of this revision. On the right: Code Compliance, worst first, and Financials (the proforma's development cost, NOI and yield on cost; supported land price "Not modeled"; the assumptions it ran under). |
| 02 Site Planner | Toolbar: 2D Plan · 3D Massing · Section · Layers (Topo, Quick massing) on the left; Feedback, Export, Compare options and **Edit plan** on the right. Right inspector: Financial impact above **Program** (the drawn unit mix and its total), Building & unit plans, Garage levels (only when a garage is drawn; opens the Section), the open-check line, then every panel the bottom dock held. The plan's figures sit under the canvas. |
| 03 Code Compliance | The check list, worst first; picking a row shows its evidence beside it: the plan, the figures (parking: required, drawn in garage, reachable from the street, meet the stall and aisle check), a note, and the planner's tool for it. Decision figures, zoning sources (with "View zoning sources") and the full Checks panel below. |
| 04 Renders | A viewer with Aerial / Street / Courtyard. Aerial is a still of this revision's massing; Street and Courtyard open the 3D view, where those cameras are. Render jobs (Concept, Not rendered), **New render** (opens the 3D view, where the AI impression and the 4K pack are made), and the OM image set ("No final images selected"). |
| 05 Financials | The assumptions chip; the headline figures (total development cost, yield on cost, supported land price "Not modeled"). Sub-tabs: Summary (scenario comparison, model inputs, the plan and its open check), Cash flow, Sources & uses, Sensitivity (exit scenarios and Compare plan types), and Assumptions, which is the full existing Financials panel with every control and its sign-in. Signed out or not yet priced, that panel is shown. |
| 06 Documents | Package contents, each part's real state (Included, Pending, Not in the app yet). The OM card shows a preview of the sheet. Its buttons run exports that exist (Preview report, Exhibit set PDF); there is no "Generate draft PDF", because the app writes no OM. The full export list stays below. |

## Edit plan

The mockup shows the plan in view mode with an Edit plan button. Edit plan brings out:
- the drawing tools beside the canvas and Add Building;
- undo and redo;
- Recalculate, Create another option, Save version and the locks;
- Buildable plans, Plans workspace and the Buildings & Parking stub.

Done editing puts them away. Keyboard shortcuts, selection and history are unchanged. The Inspector (layout, context, parameters) stays reachable in both modes.

## Loading rings

A ring with a percentage now sits inside each box that is loading:
- the plan canvas, from opening the parcel to the first plan ("Reading the parcel", "Compiling context", "Drawing the plan"), and a small one while a plan is redrawn;
- the Overview plan, massing and financials cards;
- the Renders viewer;
- Financial impact ("Recalculating");
- the Financials panel ("Pricing the plan").

The engines do not report progress, so the percentage is an estimate from the time elapsed against how long the task usually takes. It slows near the end, holds below 100% until the work is done, and the ring's title says it is an estimate (`ui/ProgressRing.tsx`).

## Work that starts when the plan is done

When the planner finishes a plan, the proforma prices it and the massing still is drawn, whichever tab is open. Quick edits in a row are priced and drawn once.

Checked on 535 Main against the mock store: opened straight onto the Site Planner, let the plan finish, then switched to Overview. 0.3 s after the click, the massing still was already there and the financials card had its answer (signed out: the sign-in note).

## Evidence

`2026-12-01-handoff-layout/`, 535 Main at the mockups' size (1672 × 941):
- `overview`, `site-planner`, `site-planner-edit`, `code-compliance`, `renders`, `financials`, `documents`;
- `loading-ring-planner` and `loading-ring-overview`, with the data slowed down to show the rings.

## Limits

- Financials shown signed out: the screenshots carry the sign-in. The signed-in layout is covered by the unit test (scenario table, sub-tabs, headline figures).
- Street and Courtyard have no offline still; they open the 3D view.
- Supported land price, executive summary, site & market and a generated OM are not produced by the app; each is labeled so.

## Financials without signing in (owner, 12-01: "Don't have them behind a sign in right now")

- **Proforma (`fn_plan_financials_app`).** The sign-in check is removed and the app's signed-out role may call it. The function only reads.
- **The app.** It asks for the proforma and the plan-type comparison without first requiring a session.
- **Compare plan types.** engine-long v6 runs `fn_plan_optimize` for signed-out visitors too.
- **Verified live, rolled back, as the signed-out role.** 535 Main returns a full result: cost, three scenarios and eight years of cash flow. Engine drift is 0 before and after.
- **Fix.** The engine lists its scenarios Bear, Base, Bull. The scenario table now finds Base by name and puts it first.

Evidence: `financials-{summary,cashflow,sources,sensitivity,overview}-signed-out.jpg`. They were shot against the local app, fed the proforma's real answer for 535 Main.

**A number to look at.** 535 Main prices at $153M total cost and a 1.87% yield on cost.
- Land is $65.4M of it, priced at the parcel's assessed value. The proforma flags this itself: `land_is_assessed_value`.
- Hard cost is $277 per gross SF, a normal figure.
- The proforma finances 185 units against the 131 drawn, sizing the mix to the market.

Nothing in the engine was changed for this.

## Land values and every proforma section in the design (owner, 12-01: "We have a bunch of financial data, if not, we need to build it")

**Built (database, live): `fn_plan_land_value_app`.** It returns two land values, solved through the proforma itself, plus the last sale:

- **Supported land price.** The land price at which the plan's exit value over total cost meets the proforma's own target (`target_value_to_cost`, 1.35× today). It is found by re-running `fn_plan_financials` with `land_price` set, so financing and timing move with the land. The solver converges in four or five runs, about a second.
- **Downside land value.** The same solve at the proforma's Bear exit cap.
- **When the plan misses the target even with free land.** The answer is $0, with the shortfall. 535 Main's podium plan is short $25.7M (base) and $35.7M (Bear). A 3-story garden test plan on the same parcel supports $13.35M (base) and $6.78M (Bear).
- **Last sale.** The parcel's last recorded sale stands in for the mockup's asking price: 535 Main sold for $79.0M in 2021. No listing or asking-price data is on file, and the page says so.
- **Access.** Open to every visitor. Engine drift is 0 before and after.

**On the Financials page:**
- The header shows Last sale, Supported land price and Downside land value, as the mockup does.
- The scenario table has the land row under Base and Bear.
- The Overview card carries the same figures.
- Every section the proforma returns now has a place in the page's design:
  - **Summary:** returns, yield and coverage, financed against drawn units.
  - **Cash flow:** by year, lease-up and exit, refinance, the stabilized-year revenue and expenses.
  - **Sources & uses:** uses, sources, the waterfall and the line-by-line budget.
  - **Sensitivity:** the exit cases and Compare plan types.
  - **Assumptions:** hold, refinance and market controls; market rents by unit type with the comp count; everything behind the figures.
- The old compact panel still shows while there is no proforma, and in the planner's inspector.

## AI editor, the Overview's plan and render, and the editor's error text (12-01)

- **Name.** "Feedback" is now **AI editor** (owner). That covers the button, the panel, its sign-in line and its messages; the test ids are unchanged.
- **Overview layout** (owner: "see the site plan and render better").
  - The plan and the render sit side by side at the top at equal size, with Code Compliance and Financials beneath.
  - The plan is cropped to the parcel and what is built on it, with a margin, and never runs past the drawing area into the title block.
- **Hero shot** (owner: "more zoomed in"). The Overview and Renders still is a closer, lower camera on the buildings: zoom 2.1, 15° up. The printed aerial sheet keeps its full view.
- **AI editor errors.** When the model call fails for a reason other than the key, the model or a busy service, the panel now shows the model service's own message: status, type and text. Keys are masked as `sk-…`. Internal errors stay generic, as the PR 141 review asked. Only trusted accounts reach the model call.
- **Parameters panel.** The note that said "Use Generate for a new variation" now points at Create another option, under Edit plan.

## One save, no garage line, and an AI editor that steps around a refused option (12-01)

- **Garage product line removed** (owner). It was a read-only readout: what was drawn, what the pattern recommends, and that the engine takes no override. The engine-side helpers stay for later.
- **One save** (owner: "merge the save buttons").
  - Save Plan is gone from the Parameters panel; the Saved Plans list stays there.
  - Save version, under Edit plan, is the single save, now for every plan type. Recalculate and Create another option still show only where the apartment engine redraws.
  - Save version also records the saved revision and becomes the Financial impact baseline. Save Plan did neither.
- **AI editor with `ANTHROPIC_API_KEY`** (the name the service reads first). A direct call asks for the server-side fallback beta. If the account refuses that request (a 400), the editor tries the plain request, then the request with the JSON asked for in words. Any other failure is reported as it is, with the model service's own message.
