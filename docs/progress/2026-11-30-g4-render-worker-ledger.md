# G4 competitive images — render worker ledger (P2)

**Date:** 2026-11-30 (updated)  
**Branch:** `cursor/g4-competitive-host-path-444e`  
**Baseline main tip at start:** `336a48de`  
**Verdict: loopback host path proven at 3840×2160. Production worker not proven. Native 4K is not shipped in product.**

## Proof / falsification (this session)

| Check | Result |
| --- | --- |
| Production `VITE_RENDER_SERVICE_URL` | **Unset.** Re-probed live app; no render host DNS (`render` / `gpu` / `cycles.parcelproforma.com` NXDOMAIN). |
| Loopback `serve.mjs` + `prove-host.mjs` | **Proven.** `RENDER_LOCAL_PROOF=1` queued Meharry street job; downloaded **3840×2160** PNG; `/health` reports `product_g4: false`. See `2026-11-30-g4-host-path-proof.md`. |
| Catalog hash | **Fixed.** File-byte `assets_sha256` (JS `JSON.stringify` vs Python `json.dumps` on `2.0` floats had blocked every daylight host job). |
| Auth stubs | Documented stubs now implemented: `local-test` (test mode) and `local-proof` (competitive-res loopback). Loopback only. |
| Queue an immutable scene job against a **hosted** worker | **Still falsified.** No HTTPS worker URL in production config. |
| Local offline CLI path | Still proven separately (`2026-11-29-render4k-local-proof.md`). Not product G4. |

## Exact gap (owner action for Gate G4)

1. **URL** — Set `VITE_RENDER_SERVICE_URL` in the live Vercel build.  
2. **GPU/CPU host** — Run `scripts/render4k/serve.mjs` behind HTTPS (TLS reverse proxy, ≥140 MiB upload).  
3. **Auth wiring** — `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `RENDER_APP_ORIGINS` (incl. production origin). Not the loopback stubs.  
4. **Redeploy** — After `/health` answers on the public URL, redeploy the frontend and queue one job from **Render 4K**.

Until those land, **do not claim 4K shipped**. Recipes + offline provenance remain on main from #286; this branch adds the working host bring-up path and the catalog-hash fix.

## Non-claims

- No production `VITE_RENDER_SERVICE_URL`.  
- No product-button 4K from the live site.  
- Loopback proof ≠ Gate G4.
