# Project shell: six tabs around the Site Planner, and Financial impact beside the plan (2026-12-01)

Source: the owner's handoff "Parcel Proforma workspace reorganization" (2026-11-30, with six mockups). Owner decision: Site Planner, Code Compliance, Renders and Financials are the four core capabilities and go in the primary navigation; a project opens on Overview; Documents is the output workspace; a design edit's effect on underwriting shows without leaving the Site Planner.

Baseline: main at `4bdc4a4f` (PR 300). This is a presentation and navigation change plus the small Financial impact card. It makes no change to the database, RPC contracts, solvers, underwriting logic, 3D assets, entitlement or access rules, or export formats.

## What shipped

- **Six tabs: Overview · Site Planner · Code Compliance · Renders · Financials · Documents.**
  - `src/features/site-plan/projectTabs.ts` and `ui/ProjectPages.tsx`.
  - The strip is a keyboard tablist: arrow keys, Home and End.
  - The Code Compliance tab shows the open-check count, the same number as the dock's Checks badge.
  - The scheme name and revision sit at the right of the strip, marked draft or saved.
- **The planner is not remounted.** It stays mounted under the other tabs; the other tabs are a layer over it, and the planner is inert while covered. Its view, selection, edit state, history, solve, and 3D readiness and retry are all kept. The workspace test asserts it is the same DOM element before and after a tab trip.
- **Opening a project.**
  - It opens on Overview.
  - The tab is part of the address (`?projectTab=`), written with `replaceState`, the same convention as the Buildable Plans route. Back and Forward behave as before.
  - `?projectTab=planner` is the planner deep link. Old dock names are accepted as aliases (`checks` → Code Compliance, `proforma` → Financials).
- **No tab runs its own engine.**
  - Overview, Code Compliance, Renders and Documents display the planner's state and hand every action back to the planner's own handler.
  - The Financials tab is the existing `FinancialsPanel` and `PlanFrontierCard`, fed the same state object as the dock's Financials tab: one request, one cache.
  - The workspace test asserts the generator ran once across the tab trip.
- **Financial impact** (`ui/FinancialImpact.tsx`, `api/financialImpact.ts`). A collapsible card in a slim column at the right of the canvas; it never covers the drawing.
  - **Figures.** Current and Δ vs saved for development cost, stabilized NOI and yield on cost (in percentage points). Supported land price shows **Not modeled**, because `fn_plan_financials_app` does not solve for it.
  - **Baseline.** The last version saved with Save version, kept per parcel in this browser. It is priced again under the current options, so both figures share one set of assumptions; a change of hold period or market figures is never shown as a geometry delta.
  - **No baseline, or a different product.** The card says so instead of showing a zero.
  - **Repricing.** Each request carries the parcel, the plan as priced and the options as its identity, and a response for an older identity is dropped. Quick edits coalesce: the card prices 0.9 s after the plan settles, and the first look prices at once. While a reprice runs, the card shows "Recalculating…" and hides the old figures.
  - **Edits the proforma cannot see.** When the drawing moves without changing what the proforma prices, the card says so, naming the revision.
  - **Warnings and links.** Open checks stay visible on the card ("returns hold only if they resolve"), with a link to Code Compliance. "Open pro forma" goes to the Financials tab.
  - **Signed out.** The card sends the viewer to the Financials sign-in; the sign-in policy is unchanged.
- **Code Compliance** (`api/complianceSummary.ts`).
  - **Findings first:** zoning context, plan checks, parking and access, floor area against its bound, and terrain. Each is read from state the planner already has.
  - **Statuses:** "Not verified" where nothing was checked (never "met"). "Met (screened)" only where a check ran.
  - **Parking:** reads the street-reachable count against the requirement, and stays "Needs review" while routes to garage stalls are untraced.
  - **Also on the tab:**
    - the sheets' decision figures;
    - the rules the plan is held to (from the compiled context);
    - the permitted uses;
    - the planner's full Checks panel, unchanged;
    - "Show on the plan", which opens the planner with Checks;
    - a link to the street and grade profiles.
- **Renders.** The 3D massing is called a concept preview, not a render. The tab has "Open the 3D view" and "Aerial view sheet". The AI impression and the 4K scene pack stay under Export in the 3D view, where they act, and the tab says so. The tab states whether a final render belongs to this revision.
- **Documents.**
  - Every existing export, from the same list the Export menu reads, with the planner's own blocked reasons: site plan PDF, 3D image, full exhibit set, scheme report.
  - The offering memorandum is stated as not generated yet. There is no "Generate OM" button, because it would be a dead end.

## Parity ledger

| Existing action | Destination | Handler / gate | Baseline state | Test / observed |
|---|---|---|---|---|
| Back to map, X, Esc, build stamp | Host header (unchanged) | `SitePlanDesigner` | working | unchanged file |
| KPI strip, open-items chip, Checks shortcut | Site Planner (unchanged) | `KpiStrip`, `onOpenChecks` | working | shot `after-planner-535-main` |
| Undo / redo (Ctrl+Z, Ctrl+Shift+Z) | Site Planner (unchanged) | `undo`/`redo`, home history | working; disabled after an MF-server delete (limitation 1) | edit-economics run |
| 2D Plan / 3D Massing | Site Planner (unchanged); Renders → Open the 3D view | `setViewMode` | working | battery 3D ready 11.1 s / 9.0 s |
| Buildable plans, Plans workspace | Site Planner (unchanged); shown only on that tab, open state kept | `homesOpen`, `openBuildablePlansForParcel` | gated by `homesAvailable` | code; Home Studio is a fixed layer, hidden off the tab |
| Buildings & Parking stub | Site Planner (unchanged, still marked stub) | opens Schemes | stub | unchanged |
| Section | Site Planner (unchanged) | `setSheetsAsk('section')` | gated: scene + buildings | unchanged |
| Quick massing (`?debug=seed`) | Site Planner (unchanged) | `setShowSeed` | debug only | unchanged |
| Topo | Site Planner (unchanged) | `setShowTopo` | gated: topo | shot |
| Feedback | Site Planner toolbar (unchanged), same payload | `PlanFeedback` | sign-in required | unchanged |
| Export menu (all six choices) | Site Planner (unchanged) + Documents (same list) | `exportChoices`, `exportBlocked` | working | shell test; Documents shot |
| Banners: census, SP ordinance, Lanes reference, unsupported use, refusal, server plan error + Retry, compile blocked + Retry | Site Planner (unchanged); Overview repeats the plan state | existing handlers; `kpiEmpty` shared | working | unchanged |
| Plan headline, Plan basis disclosure | Site Planner (unchanged); Overview headline | `PlanBasisDisclosure` | working | shot |
| Inspector: layout choice, plan pattern, subdivision, lot fit, context (use selector), parameters, saved plans | Site Planner (unchanged) | existing panels | working | workspace tests (24) |
| Canvas tools, Add Building, zoom, grid, measure, edit, shortcuts | Site Planner (unchanged) | `EnterpriseSitePlanner` | working | battery |
| Recalculate / Create another option / Save version / locks | Site Planner (unchanged); Save version also sets the impact baseline | `PlanActions`, `handleSaveVersion` | sign-in for save | edit-economics: "Saved as Plan, Dec 1", baseline `same` |
| Access card, frontage highlight | Site Planner (unchanged) | `AccessCard` | working | unchanged |
| Dock: Schedule | Site Planner dock (unchanged) | `TabulationPanel` | working | dock shots |
| Dock: Schemes, compare, underwrite | Site Planner dock (unchanged) | `SchemesRail`, `SchemeCompare` | working | dock shots |
| Dock: Checks | Site Planner dock (unchanged) + Code Compliance (the same `FlagsPanel` and props) | `FlagsPanel` | working | Compliance shot |
| Dock: Results | Site Planner dock (unchanged) | `ResultsPanel` | working | dock shots |
| Dock: Profile | Site Planner dock (unchanged); linked from Code Compliance | `StreetProfilePanel` | gated: topo + scene | link test in shot |
| Dock: Financials (hold, refinance, market figures, Price this plan, sign-in) | Site Planner dock (unchanged) + Financials tab (the same state) | `FinancialsPanel`, `runFinancials` | sign-in required | Financials shot; edit-economics sign-in |
| Plan frontier card | Dock Financials + Financials tab | `PlanFrontierCard` | sign-in required | shot |
| Exhibit sheets, scheme compare, scheme report | Modals outside the shell, open from any tab | unchanged | working | Documents opens them |
| AI impression, 4K scene pack | Export menu in 3D (unchanged); Renders names where they are | `RENDER_ACTION_EVENT` | gated: 3D + buildings | Renders shot |

## Proof

- **Unit tests.** 1,558 pass (172 files), including:
  - `projectShell.test.tsx`: 21 tests covering tab routing, delta rules, the compliance statuses and both components;
  - a workspace test that the planner is not remounted and the engine runs once.
- **Typecheck.** At or below main's error count (2,093).
- **Lint.** No errors.
- **Battery, locally against the committed mock as CI runs it.** 535 Main and 4701 Bowfield both OK; 3D ready in 11.1 s and 9.0 s.
- **Screenshots, every tab on three parcels.** Images are in `2026-12-01-project-shell/`; the scripts are `scripts/proforma-shell/capture.mjs` (before and after) and `edit-economics.mjs`.
  - Parcels: 535 Main (wrap: 131 apartments, 238 garage stalls, 176 reachable of 226 required → Unresolved); 2600 W Heiman (garden apartments); 4701 Bowfield (35-lot subdivision: parking "Not verified" and no floor-area row, because nothing was checked).
- **Edit to economics, on the mock with a session** (`MOCK_SESSION=1`). The mock's proforma is a labelled test fixture (`Test proforma (mock)`); the run proves the wiring, not the figures.
  - **Sign in, price, save.** Signing in on the Financials tab priced the plan. On the planner the card read $61.8M / $1.7M / 2.8% with "No saved version". Save version made the saved plan the baseline (`same`).
  - **Hold period 5 → 7.** Both sides were repriced; no geometry delta was shown.
  - **Deleting building A.** The revision changed, and the card said the drawing changed but not what the proforma prices (limitation 1).
  - **Against a smaller saved version** (100 units, 180,000 GSF; injected into the stored baseline and labelled as such in the script): +$13.4M cost (shown worse), +$409K NOI (shown better), +0.1 pp yield, land price Not modeled.
  - **A trip through Overview, Code Compliance and Documents and back.** The planner was unchanged.

## Changes for scripts and tests

The project now opens on Overview, so every browser script that drives the planner opens it with `?projectTab=planner`:

- `scripts/visual-battery/battery.mjs` (the fixture gate);
- the four live checks that open the planner;
- the drawing-scope, render-regression and render-4K scripts;
- the Delk capture.

The workspace unit tests do the same. The mock (`scripts/visual-battery/mock-supabase.mjs`) gains, under `MOCK_SESSION=1` only:

- a password sign-in;
- a saved-plan echo;
- the labelled test proforma.

## Baseline limitations (not fixed here; this scope does not repair engines)

1. **A delete on a server-drawn apartment plan does not update the headline.** On 535 Main, deleting the 60-unit building A redraws the plan as three buildings, but the headline keeps 131 units and 232,425 GSF, and undo stays disabled. The proforma prices the headline figures, so the edit cannot reach the economics until the plan's figures follow its drawing.
2. **Supported land price.** `fn_plan_financials_app` treats land as a cost and does not solve for a residual land price, so the card says Not modeled.
3. **No offering memorandum.** Documents lists the exports that exist.
4. **Where the baseline lives.** It is kept in this browser. A version saved on another device is not the baseline here until it is saved again on this one.
5. **Where the card sits.** The mockup puts it above a "Program" inspector on the right. The planner has no right inspector: the program lives in the dock's Schedule, which is unchanged. The card takes a slim right column and can be folded to a single button.

## Follow-ups

- **Limitation 1:** make the headline and the proforma follow edits on server-drawn plans. This is the engine side of edit-to-economics.
- **Store the impact baseline with the saved plan** (the `site_plans` row), so it follows the account rather than the browser.
- **A concept selector in the shell** that switches schemes in place, using the existing `handleViewCandidate`. Today schemes switch from the Schemes dock and from Compare.
- **Lay out Financials in its own tabs** (Summary, Cash flow, Sources & uses, Sensitivity, Assumptions) once the panel's sections are split. Today the tab shows the full existing panel.
