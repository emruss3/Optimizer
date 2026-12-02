# Real 3D surroundings from Google Photorealistic 3D Tiles (plan, 2026-12-02)

Owner: "We also need a better strategy for the satellite imagery integration. It probably needs to be connected to
google so that we get 3d views as you move around."

## Today

- The 3D view's Satellite switch drapes one flat photo (Mapbox Static, else Esri World Imagery) under the scheme and
  hides the illustrated neighbours. From any eye-level or oblique camera the neighbourhood is a flat picture: roofs,
  trees and streets painted on the ground.
- On 12-02 every Mapbox request answered 404 (the box was percent-encoded in the path) and the view fell back to
  Esri. Fixed in the same change as this note.

## Proposal

Stream Google's Photorealistic 3D Tiles (Map Tiles API) into the existing three.js stage as the surroundings, and cut
the parcel out of them so the proposed scheme stands where the existing buildings are.

1. Library: `3d-tiles-renderer` (NASA-AMMOS, MIT; peer three >= 0.167, we have 0.169) with its Google Cloud auth
   plugin and glTF/Draco loaders. It streams level-of-detail tiles for the current camera every frame.
2. Frame: the tiles are in Earth-centred coordinates; one matrix (east-north-up at the site origin) puts them in the
   model's local metres. Height: the model's zero is NAVD88 at the origin; Google heights are ellipsoidal (about
   -30 m geoid in Nashville). Calibrate once tiles arrive: cast rays down around the parcel edge and shift the tiles so
   their ground matches our survey there (median of the differences).
3. Cut-out: patch the tiles' material so fragments inside the parcel ring (plus a small margin) are discarded; the
   graded site, buildings, planting and cars of the scheme fill the hole.
4. Scene: in this mode the model drops the far ground plate, the illustrated neighbours, street strips, the flat
   satellite plate and trees outside the parcel. Everything on the parcel is unchanged.
5. UI: a "Google 3D" surroundings choice beside Satellite (only when a key is configured); the Google logo and the
   tiles' own data attributions on screen, as the Map Tiles policies require; loading and error states like Satellite.
6. Rendering: the draw loop calls `tiles.update()` and keeps drawing while tiles stream in; the moving pass may use a
   coarser error target; stills and exports wait for the visible tiles.

## What the owner provides

- A Google Cloud project with billing, the Map Tiles API enabled, and a browser API key restricted to the app's
  domains (HTTP referrers) and to the Map Tiles API only. Set as `VITE_GOOGLE_MAPS_API_KEY` in Vercel (Production and
  Preview). The key is visible in the browser by design; the referrer and API restrictions are what protect it.
- Approval to add the `3d-tiles-renderer` dependency.

## Cost and limits (check Google's current pricing page before relying on these)

- Billed per root tileset request (one per 3D view session, about 3 hours) plus tiles; Enterprise SKU. One Google
  pricing page lists 1,000 free units a month, then about $6 per 1,000. Quota: 10,000 root requests a day per project.
- Tiles may not be cached or stored beyond the session, and Google's attributions must stay visible.

## Fallbacks

- No key, quota or network failure: the current Satellite drape (Mapbox, then Esri), then the illustrated neighbours.
- Exports (PDF sheets, 4K stills) keep working in every mode.

## Tests

- Unit: the east-north-up matrix (a point at the origin height maps to 0,0,0; north is +y), the ring cut-out (inside
  discarded, outside kept, margin), the height calibration (median, robust to a roof hit).
- Browser (with a key): 3D view of a parcel in each mode, aerial and street, existing buildings on the parcel gone,
  attributions shown, no console errors.
