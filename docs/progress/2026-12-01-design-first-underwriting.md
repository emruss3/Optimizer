# Design-first underwriting (owner brief, 2026-12-01)

Rule: no designed site, no parcel underwriting. Underwriting prices the completed design the engine drew, or a saved design revision. Parcel area, zoning and density inform the design; they never produce an underwritten unit count or budget.

## Changes
| Before | After |
|---|---|
| Parcel drawer Underwriting tab: a quick screen on an assumed 2.0 FAR and 25 homes an acre ($59.15M on 1023 21st Ave N while Financials said no plan) | Removed, with its calculator (`ParcelUnderwritingPanel`, `parcelQuickScreen`, `CostEditor`, `SaveScenario`). The drawer shows site facts, the assessor record, recorded zoning, assembly and project. The primary action is Site Planner. |
| Drawer "Underwrite the plan" | Removed. A note says underwriting prices the design the planner draws. |
| Development options: highest-and-best-use economics (−100% IRR, alternatives called viable) | "Recorded zoning": the zoning regulations and Open Site Planner. No economics. |
| Header Underwriting and Analysis buttons, the ⌘A analysis shortcut, and the right drawer's Underwriting tab | Removed. Ctrl+Shift+[ and ] cycle Parcels ↔ Saved records. |
| Compare | "Saved records": a read-only archive of records the quick screen saved. Nothing recalculated. Legacy rows kept, not migrated or deleted. |
| New Project opened an underwriting wizard; creating or attaching a project parcel opened it too | New Project (header and Projects menu) opens parcel search. Creating or attaching a parcel opens it in the Site Planner. |
| Financials priced whatever was on the sheet, keyed by units, GSF, stories and stalls | `api/designGate.ts`: only a completed design (a takeoff and a revision, the planner not drawing) is priced. No pricing request is made otherwise. A result carries parcel, revision, takeoff and options, and every surface (Financials, Overview, impact card, package list, land values) shows only the result for that exact identity. Two revisions with the same units and GSF never share a result. |
| Financials with no plan showed headline land figures and the old panel | With no completed design: "No completed site plan to price" and one action, Open Site Planner. No dollar or return figure, no alternate totals, no fallback proforma. While drawing: "The planner is drawing this design", with no figures from an earlier plan. |

## Verified
- `designGate.test.ts`: states, the identity on same-unit and same-GSF revisions, and cross-parcel and options mismatches.
- `ParcelDrawer.routing.test.tsx`: no underwriting tab, no dollar or return figure.
- `projectShell.test.tsx`: the no-design and drawing states.
- 176 files and 1,521 tests pass.

## Not done (release work, as the brief says)
- Deeper takeoff reconciliation: footprint allowances and sitework quantities line by line. Done: `takeoffGaps` stops pricing when multifamily lacks units or GFA, a subdivision lacks lots, site area or street length (0 counts), or townhomes lack homes or site area, and Financials names what is missing.
- End-to-end provenance on every export.
- Production-equivalent generation, failure and stale-request tests in a browser.
- A named blank project path, and a fuller archive view for the legacy project screens. The wizard components remain in the code, unreachable from the map.
