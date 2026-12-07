# Google 3D surroundings

Site Planner can stream Google Photorealistic 3D Tiles as an opt-in live context. The proposed site continues to use the planner's own model, grading and survey. A render-only parcel cutout hides the existing mesh inside the boundary. The Google surface aligns visually at the parcel edge and never changes the underlying elevations or geometry. Google imagery and credits appear together in the live viewer only. Image exports and photo previews use Satellite (Mapbox then Esri) if available, or Illustrated. Scene packs continue to use the planner's own geometry.

## Enable and verify

1. Enable Map Tiles API and billing in the relevant Google Cloud project. Create a browser key restricted to that API and to the approved Vercel preview, production and local development referrers. Set `GOOGLE_MAPS_API_KEY` in the Vercel environment that should enable the mode, then rebuild. Production can be enabled without enabling Preview. The build also accepts `VITE_GOOGLE_MAPS_API_KEY` and gives an explicit shell value under that name precedence. No provider access occurs at build time or when the mode is off.
2. Open parcel 469303 (535 Main St) or 488278 (1710 Meharry Blvd) in Site Planner. In 3D, choose Google 3D in the Surroundings control. Compare Aerial and Street, pan across the parcel edge, and inspect the seam, neighbouring road continuity, placement, in-view attribution and smoothness.
3. Switch between Illustrated and Google 3D. A missing key leaves the live viewport illustrated. If Google rejects the request, the viewer reports the reason, shows Illustrated, and offers a retry. Satellite imagery is not a live mode.
4. Check a PNG snapshot and a native 4K still from the Google 3D view, and confirm neither includes Google tiles. The export uses the current camera with alternate surroundings.

## Provider references

- [Map Tiles API usage and billing](https://developers.google.com/maps/documentation/tile/usage-and-billing)
- [Google Maps Platform pricing](https://developers.google.com/maps/billing-and-pricing/pricing#maps-3d-tiles)
- [Map Tiles API policies and attribution asset](https://developers.google.com/maps/documentation/tile/policies)

The mode starts a tile session when selected. It reuses that session through camera and style changes on the same parcel and disposes the tile cache on exit. The Google Cloud plugin collects data-source credits from currently displayed tiles. Google Maps branding uses the official unmodified dark gray logo.

## Local browser smoke test

Start the fixture Supabase from `scripts/visual-battery/mock-supabase.mjs`, then start Vite on port 5200 with the following environment. The placeholder is for the fixture only.

```sh
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=battery-gate-local-mock \
  VITE_GOOGLE_MAPS_API_KEY=local-fixture-only npx vite --port 5200 --strictPort
node scripts/visual-battery/google-3d-smoke.mjs
```

The smoke test intercepts provider requests and checks that opening the view does not start a Google session, camera changes reuse the active session, attributions appear, a PNG downloads with fallback context, and a rejected Google request falls back to Illustrated without fetching satellite imagery. It does not verify imagery coverage or the real-world alignment of the parcel boundary.
