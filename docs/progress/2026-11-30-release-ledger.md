# Release ledger, benchmark handoff of 11-29 (audited 664146b)

Updated 2026-11-30. Statuses: Verified live · Verified local only · Partial · Failed · Blocked · Not tested.

**This session cannot reach production.** The sandbox's network proxy refuses optimizer-omega-three.vercel.app (HTTP 403), so no item here is marked Verified live by me. The strongest evidence available is:
- CI's fixture gate, which runs the real app against the committed fixture store in a browser;
- local Chromium and Cycles runs.

Whoever has production access should retest the deployed SHA along the normal user path and update the last column.

| ID | Status | Evidence (this branch) | Root cause / last observed stage | Fix commit(s) | Blocker / owner action |
| --- | --- | --- | --- | --- | --- |
| R1 Native 4K in product | **Blocked** | No render worker exists among the Supabase edge functions (23 listed, none a renderer; an edge function cannot run Blender anyway). The connected Vercel account cannot see the Optimizer project. The front end gates on `VITE_RENDER_SERVICE_URL` (`RenderView.tsx`, `Render4kPanel.tsx`). | Config/worker: **no approved compute exists that this session can see**. The worker code is ready (`scripts/render4k/serve.mjs` + `render_job.py`, Blender 4.5 LTS, proven locally). | n/a | **Owner:** provision one GPU host (NVIDIA, OptiX), run `serve.mjs` per `scripts/render4k/README.md` (unprivileged user, TLS reverse proxy with a 140 MiB upload limit, `RENDER_APP_ORIGINS`, the Supabase URL and publishable key), then set `VITE_RENDER_SERVICE_URL` in Vercel and redeploy. The scene ZIP stays the separate fallback. |
| R2 Glazing, turf, composition | **Partial (verified local only)** | Same-GLB 100% crops of the native 4K frame. Glazing: back-face Fresnel fix, the room behind visible (mean change 21.2/255 over 26% of pixels). Turf: luminance 0.048 → 0.242 against 0.40 for the walk. | Glazing was a **renderer bug** (back-face total internal reflection), not missing geometry. Turf was a blade mat burying the lit base. | 9c4d6170, e3347b83 | A new full 4K still on the **current** live Meharry plan, and the separate art-directed second shot, are not made yet. |
| R3 Motion and LOD on devices | **Partial** | Pass disposal and two-chain construction (PR 257). Physical-pixel composers (#246, merged here with a resize fix). | Unmeasured: no GPU or iGPU hardware in this session (software GL only). | b7862e16, 3e09abc5 | Needs a device run (desktop GPU and iGPU): p50/p95, memory after repeated open/close. |
| S1 Real homes and garage connectivity | **Partial** | The Lanes canonical IDs **sourced** (`qa/sites/the-lanes/`: master 661807, common element 550729, 154 units, 20 recorded Phase 1 unit parcels). Lantern House now matches its catalogue elevations front and back. | The Lanes was blocked on IDs: now resolved from the deal records. Lot-level driveway and garage checks are not built on it yet. | 9027f9d7, 5340f8ca, 0fb8a214 | Next: place the 154 units on 661807 from the site plan and check apron, curb and door continuity. |
| C1 Proposed surface and earthwork | **Not started this round** | — | — | — | — |
| C2 Wetlands, stormwater, no-build | **Not started this round** | — | — | — | — |
| C3 Centennial reachable stalls | **Not started this round** | — | — | — | Next civil slice. |
| C4 MF units, corridors, cores | **Not started this round** | — | — | — | — |
| C5 Civil exchange and feedback reopen | **Not started this round** | — | — | — | — |
| D1 Late result vs accepted plan | **Verified local only** | `renderSfV1Answer` returns `{ accepted, revision }`; the label is committed with its geometry; liveness rechecked after every wait. Workspace integration test (fails on the old code). The fixture gate caught and the fix closed a Delk regression. | Was a **geometry/ordering** defect in the workspace. | 2596b365, 7af55065 | Deployed retest pending (see the production note above). |
| D2 Precedent and model comparison | **Not started this round** | — | — | — | — |

## Legacy PRs merged in this release
#239, #241, #242, #243, #246 and #259 were merged into PR 258 with their conflicts resolved (see the PR description).
