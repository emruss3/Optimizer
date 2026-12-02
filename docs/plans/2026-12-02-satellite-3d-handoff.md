# Handoff: finish the satellite / Google 3D surroundings integration

Written 2026-12-02 for the next engineer (human or AI) picking this up. Self-contained: read this, then the plan
`docs/plans/2026-12-02-google-photoreal-3d-tiles.md`.

## Goal (owner's words)

"We also need a better strategy for the satellite imagery integration. It probably needs to be connected to google so
that we get 3d views as you move around."

Done means: in the Site Planner's 3D view, a **Google 3D** surroundings mode streams Google Photorealistic 3D Tiles
around the parcel; as the user orbits, zooms or goes to street level, the neighbourhood is real 3D (buildings, trees,
streets), the existing buildings on the parcel are cut away, and the proposed scheme (graded site, buildings,
planting, cars) stands in their place at the right height. Satellite (flat photo) and illustrated neighbours remain as
fallbacks.

## Repository and workflow

- Repo `emruss3/Optimizer` (Vite + React + TypeScript, three.js 0.169). Supabase backs the data; nothing in this task
  touches the database.
- Branch from `main`; open a PR to `main`. Required checks: `build-test` and `fixture-gate` (the `solver-floors` job
  fails on every PR for an unrelated reason; ignore it). If no checks appear on a new PR, close and reopen it.
- Tests: `npx vitest run src/features/site-plan/render3d` (about 175 tests, 15 s). Typecheck:
  `npx tsc --noEmit -p tsconfig.app.json` (the repo has many pre-existing errors; add none in the files you touch).
- Local app with fixture data, no network: `node scripts/visual-battery/mock-supabase.mjs` (port 54321), then
  `VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=battery-gate-local-mock npx vite --port 5199`.
  Parcel 469303 ("535 MAIN ST", MUG-A) is a good test site in the fixtures.

## Rules

- Never commit, print or log an API key. The owner sets secrets in Vercel.
- Do not use the name "BPH" anywhere in what you build.
- Keep new behaviour off unless the key is configured and the user picks the mode.
- No model identifiers in commits or PR text.

## State as of this handoff

- Satellite today: `src/features/site-plan/render3d/satelliteGround.ts` fetches one image (Mapbox Static, else Esri
  World Imagery) and `siteScene.ts` drapes it as a flat plate (`satellitePlate`, around siteScene.ts:1110), hiding the
  illustrated neighbours and street strips when `opts.satelliteSurroundings` is set (siteScene.ts:744-790).
- Fixed in PR 347 (merge it first, or rebase on it): the Mapbox URL percent-encoded the `[lon,lat,lon,lat]` box and
  every request answered 404, so production always fell back to Esri. If the owner's console still shows
  `[satelliteGround] Mapbox Static failed` after that deploys, the cause is the token (scope or account), not the URL.
- Not started: Google 3D tiles. Nothing installed yet. Installing `3d-tiles-renderer` needs the owner's approval
  (an earlier attempt was refused pending that).
- Also seen in the owner's console, unrelated and low priority: `WebGL: INVALID_OPERATION: texImage3D: FLIP_Y or
  PREMULTIPLY_ALPHA isn't allowed for uploading 3D textures` (some 3D/array texture is created with `flipY` true).

## What the owner must provide (ask before building, do not work around)

1. Google Cloud project with billing, **Map Tiles API** enabled, a browser API key restricted to the app's HTTP
   referrers (the Vercel production and preview domains, localhost for dev) and to the Map Tiles API only.
2. Vercel env var `VITE_GOOGLE_MAPS_API_KEY` (Production and Preview); add a commented line to `.env.example`.
3. Approval to add the dependency `3d-tiles-renderer` (MIT, NASA-AMMOS; peer `three >= 0.167`).

Cost: billed per root tileset request (one per 3D view session) plus tiles, Enterprise SKU; check Google's current
Map Tiles pricing page. Daily quota 10,000 root requests per project. Tiles may not be cached beyond the session;
Google's logo and data attributions must stay visible.

## Code map (where things plug in)

- `src/features/site-plan/render3d/RenderView.tsx` (React component for the 3D view)
  - Satellite state and loader: lines ~140-187 (`satelliteOn`, `satellite`, `satelliteStatus`, session preference
    `pp.satelliteSurroundings` at ~1170).
  - Model and stage built in the effect at ~607: `buildSiteModel(data, {...})`, `createStage(cv, model, ...)`,
    a `THREE.PerspectiveCamera` (near 0.305, far `max(609.6, E*80)`), `OrbitControls`.
  - Draw loop `draw()` at ~643 with `request()` (render on demand, not continuous). Tiles need `tiles.update()` each
    drawn frame and a re-request while tiles are loading.
  - Toolbar: the Satellite checkbox around ~1025-1045; attribution chips around ~996 (Esri attribution exists).
  - `data-satellite` and `data-satellite-source` attributes on the host div are used by tests and the visual battery.
- `src/features/site-plan/render3d/stage.ts`: `createStage` returns `{ renderer, scene, render(camera, moving), ... }`.
  Add the tiles group to `stage.scene`.
- `src/features/site-plan/render3d/siteScene.ts`: `buildSiteModel(data, opts)`. The model is in local metres:
  x east, y north, z up, origin at `data.origin` (lat/lon). Relevant option handling: wide ground underlay plate
  (~745), street strips (~752), neighbours (~772), satellite plate (~1110), context trees and cars.
- `src/features/site-plan/render3d/terrain.ts`: `makeTerrain` – the model's z = 0 is NAVD88 elevation `zeroFt` at the
  origin; `heightAt(x, y)` gives metres above that. Grading (`gradeDesigned`, `gradeSite`) produces the site surface.
- `src/features/site-plan/ui/massingData.ts`: builds the `MassingData` the scene uses; `data.lawn[0].polygon[0]` is the
  parcel ring in model metres; `data.origin` is `{ latDeg, lonDeg }`.

## Build steps

1. **`render3d/googleTiles.ts`** (new):
   - `googleTilesKey()` reads `import.meta.env.VITE_GOOGLE_MAPS_API_KEY` (empty means the mode is unavailable).
   - `enuFromEcef(latDeg, lonDeg, hM)`: Matrix4 taking ECEF to local east-north-up metres at the origin (WGS84).
     Pure function, unit-tested.
   - `createGoogleTiles({ key, origin, camera, renderer, clipRing, onChange })` using `TilesRenderer` with the Google
     auth plugin (`GoogleCloudAuthPlugin` with `apiToken: key`, auto refresh) and the glTF extensions plugin with a
     `DRACOLoader` (decoder path, for example Google's gstatic Draco CDN or a copy served from `public/`). Set
     `tiles.group.matrix` from `enuFromEcef` (matrixAutoUpdate false), `tiles.setCamera(camera)`,
     `tiles.setResolutionFromRenderer(camera, renderer)`. Fire `onChange` on tile load so the view re-renders.
     Return `{ group, update(), dispose(), attributions(), calibrate(heightAt, ring) }`.
   - Height: start with `hM = zeroFt * 0.3048 + geoidN` (geoid about -30 m in Nashville). Once tiles near the parcel
     load, `calibrate` casts rays down at ~16 points just outside the parcel ring, compares hits with
     `terrain.heightAt`, and shifts the group by the median difference (robust to a roof or tree hit).
   - Cut-out: on each loaded tile, patch materials (`onBeforeCompile`) to pass world position to the fragment shader
     and `discard` inside the parcel ring (uniform `vec2` array, even-odd test, up to 64 vertices; simplify longer
     rings) plus a small margin (1-2 m). Unit-test the polygon test in TS.
2. **Scene option** `photoSurroundings: true` in `buildSiteModel`: skip the underlay plate, street strips, neighbour
   massing and lawns, the flat satellite plate, and trees and cars outside the parcel. Keep everything on the parcel.
   Add a test like `satelliteSurroundings.test.ts` asserting which owners are absent.
3. **RenderView**: a surroundings choice (Illustrated / Satellite / Google 3D, Google 3D shown only with a key),
   remembered like `pp.satelliteSurroundings`. In Google 3D: build the model with `photoSurroundings`, create the
   tiles after the stage, add `group` to `stage.scene`, call `update()` inside `draw()` before `stage.render`, request
   frames while tiles load, dispose on unmount or mode change. Raise the camera far plane (horizon) in this mode.
   States: loading, ready, error (with the reason) and fall back to Satellite on error. Show the Google logo and
   `attributions()` text on screen. Set `data-satellite="google"` for tests.
4. **Exports**: the still and 4K paths (`still.ts`, `Render4kPanel.tsx`, `nativeStill.ts`) must wait until visible
   tiles have loaded before capturing, or fall back to Satellite for exports. Check they do not break in any mode.
5. **Docs**: add a progress note under `docs/progress/` and update `.env.example`.

## Acceptance

- Unit tests: ENU matrix (origin maps to 0,0,0 at hM; a point 100 m north maps to y about +100), polygon cut-out,
  calibration median, scene option. Whole `render3d` suite green.
- With a key, in the deployed preview: parcel 469303 (or the owner's 1710 Meharry Blvd), Aerial and Street views in
  Google 3D. Real neighbouring buildings, the parcel's existing buildings gone, the scheme seated on the ground (no
  floating, no buried slab), attributions visible, no console errors, orbit stays smooth.
- Without a key: no Google option, Satellite and Illustrated behave exactly as before.
- Screenshots of each mode attached to the PR.

## Known risks

- The seam where Google's ground meets our graded parcel can step by a metre; the calibration minimises it, and a
  short ramp or the parcel's verge can hide it.
- Tiles cost money per session; do not create a tiles session until the user selects Google 3D.
- The headless test browser cannot reach Google without a key; keep CI tests key-free.
