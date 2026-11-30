# G4 scene recipes — design notes

**Date:** 2026-11-30 · companion to `2026-11-30-g4-render-worker-ledger.md`

One immutable scene feeds every still. The product never rebuilds the GLB when the user picks Street vs Aerial vs Garage. Identity is:

| Field | Role |
| --- | --- |
| `scheme_sha256` | Layout, schedule, pads |
| `appearance.sha256` | Preset, style, kit, assets, build |
| `glb.sha256` | Exact mesh bytes handed to Cycles |

Camera choice is **not** part of that hash. Worker cache keys still include the selected camera list and render settings so a street PNG is not reused as a garage PNG.

## 1. Public street (`street`)

- Eye-level from the mapped public street facing the primary building.
- If no public street is mapped beside the buildings, the exporter stands on the site drive and says so in `basis`.
- Lens: ~38° vertical FOV, level camera with lift so walls stay upright.
- Launch default for competitive street stills (Meharry control).

## 2. Aerial site (`drone`)

- Three-quarter aerial over the built extent (`aerialShot`).
- Shows site logic: pads, circulation, planting extent, relationship to parcel.
- Same graded ground and pads as the live 3D view.

## 3. Garage / lot approach (`garage`)

- Eye-level on the **drawn** drive or alley at the garage apron (`approachShot` with `kind: 'apron'`).
- Omitted from the job when no apron approach exists — never invented.
- Not a volumetric cutaway of multifamily podium parking. MF operable garage geometry is P0; this recipe is the lot approach still once that geometry (or SF garage) exists on the plan.

## Worker path (when URL exists)

1. App builds one job + GLB (`buildRenderJob`).
2. User selects one recipe camera; client `POST /v1/jobs` with that camera.
3. Worker authenticates, verifies plan access, cache-keys by job+cameras+settings, queues, runs Cycles at 3840×2160.
4. Report carries revision, hashes, timing; client polls and downloads PNG.

Until `VITE_RENDER_SERVICE_URL` points at a live `serve.mjs`, the offline ZIP (with `scene-provenance.json`) is the only product path.
