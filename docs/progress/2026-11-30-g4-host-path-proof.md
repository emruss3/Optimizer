# G4 host path — competitive-resolution loopback proof

**Date:** 2026-11-30  
**Branch:** `cursor/g4-competitive-host-path-444e`  
**Verdict: host path proven on loopback. Product G4 is still not shipped.**

## What was proven

| Check | Result |
| --- | --- |
| `serve.mjs` `/health` | `ok: true`, `mode: local-proof`, **`product_g4: false`** |
| Auth | Loopback stub `Authorization: Bearer local-proof` (RENDER_LOCAL_PROOF only) |
| Queue | Authenticated `POST /v1/jobs` → poll → download |
| Output | **3840 × 2160** street PNG (native), Meharry fixture revision `77a6fa5e` |
| Timing | ~238 s Cycles CPU, 24 samples, 4 threads |
| Scene identity | `scheme_sha256` / `appearance_sha256` / `glb_sha256` recorded in `host-proof.json` |

Preview (scaled to 1920 for the repo): `2026-11-30-g4-host-proof-street-1920.jpg`. Native still is not committed (`out/` is gitignored).

## Bug fixed so the path can work at all

`assets_sha256` was computed with `JSON.stringify` / `json.dumps` of the parsed catalog. JavaScript turns `2.0` into `2`; Blender’s Python keeps `2.0`. Every daylight job against `serve.mjs` returned **409** / worker `ValueError` before pixels. Both the exporter and the worker now hash **on-disk `siteAssets.json` bytes**.

## How to re-run

```sh
# App on :5199 against the mock store, then:
node scripts/render4k/export-job.cjs out/meharry 488278 "1710 Meharry Blvd" RM20

RENDER_LOCAL_PROOF=1 RENDER_DEVICE=CPU RENDER_SAMPLES=24 RENDER_THREADS=4 \
  BLENDER_BIN=/path/to/blender BLENDER_VERSION=4.5.9 \
  node scripts/render4k/prove-host.mjs out/meharry street
```

`RENDER_TEST_MODE=1` remains the 480 × 270 integration path (`Bearer local-test`).

## Still blocked for Gate G4

1. No production `VITE_RENDER_SERVICE_URL` (live bundle still offline).  
2. No hosted HTTPS GPU/CPU worker with real Supabase auth and TLS ≥140 MiB upload.  
3. Owner must provision that host, set the env var, redeploy, then queue one job from the product **Render 4K** button.

Do **not** claim native 4K shipped in product from this proof.
