/**
 * Mapbox token only — no mapbox-gl import, so finance / API call sites
 * can resolve env aliases without pulling the GL bundle.
 */
export const MAPBOX_TOKEN =
  import.meta.env.VITE_MAPBOX_TOKEN ||
  import.meta.env.VITE_MAPBOX_ACCESS_TOKEN ||
  import.meta.env.VITE_MAPBOX_API_KEY;

// MapUnavailable already shows when the token is absent; keep this as a
// DEV-only hint so production consoles stay quiet.
if (!MAPBOX_TOKEN && import.meta.env.DEV) {
  console.info(
    'Mapbox token not set — map tiles are disabled. Add VITE_MAPBOX_TOKEN (or VITE_MAPBOX_ACCESS_TOKEN / VITE_MAPBOX_API_KEY) to your .env to enable the map.',
  );
}
