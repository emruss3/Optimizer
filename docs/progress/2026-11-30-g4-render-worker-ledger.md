# G4 competitive images — render worker ledger (P2)

**Date:** 2026-11-30  
**Branch:** `cursor/competitive-images-render-6eb1`  
**Baseline main:** `61ce4fbb`  
**Verdict: worker not proven. Native 4K is not shipped in product.**

## Proof / falsification (this session)

| Check | Result |
| --- | --- |
| Production `VITE_RENDER_SERVICE_URL` | **Unset.** Live bundle `Massing3D-*.js` compiles `const hc=void 0` (service base). Index chunk has `DR=!1` (`RENDER_SERVICE_CONFIGURED === false`). Offline copy path is what users get. |
| Production Export menu | Defaults to **4K scene pack** (offline). The “Render 4K” label is dead code behind `DR`. |
| Hosted `/health` probes | No resolvable render host among tried names (`render.parcelproforma.com`, `gpu.parcelproforma.com`, Fly candidates, app `/health`). DNS NXDOMAIN or 404. |
| Supabase edge functions (Parcelmap `okxrvetbzpoazrybhcqj`) | 23 functions; **none** is a Cycles/Blender worker. Edge cannot run Blender. |
| Sandbox egress | Unrestricted this session — failure is missing URL/compute, not egress. |
| Queue an immutable scene job against a live worker | **Falsified.** No HTTPS worker URL exists in production config, so no authenticated `POST /v1/jobs` can be issued. |
| Local offline path | Still the proven path (`docs/progress/2026-11-29-render4k-local-proof.md`): Blender 4.5 LTS, Meharry fixture, native 3840×2160 street still. That is **not** product G4. |

## Exact gap (owner action)

1. **URL** — No `VITE_RENDER_SERVICE_URL` in the live Vercel build.  
2. **GPU host** — No approved NVIDIA/OptiX (or equivalent) host running `scripts/render4k/serve.mjs`.  
3. **Auth wiring** — Worker needs `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `RENDER_APP_ORIGINS` (incl. production origin), TLS reverse proxy with ≥140 MiB upload.  
4. **Redeploy** — Set the env var and redeploy the frontend after the worker answers `GET /health`.

Until those land, **do not claim 4K shipped**. Cache-by-inputs, retry, provenance and queue progress already exist in `serve.mjs` / client; they stay dormant without a URL.

## What this branch ships while blocked

- Launch scene recipes module (`sceneRecipes.ts`): public street, aerial site, garage/lot approach; same `scheme_sha256` / appearance / GLB across cameras.
- Export includes a `garage` camera when an apron approach exists (worker schema accepts it).
- Offline panel shows scene provenance hashes, available recipes, and an explicit G4 blocker note; ZIP includes `scene-provenance.json`.
- CI-safe tests for recipe hash identity, offline gating, and panel provenance.
- Opening 4K from the live Garage camera selects the garage recipe instead of falling back to aerial.

## Non-claims

- No new 3840×2160 PNG from a hosted worker.
- No MF podium “garage cutaway” section still (that is P0 geometry; this recipe is lot/drive approach only).
- No OVE-6 / OVE-7 work.
