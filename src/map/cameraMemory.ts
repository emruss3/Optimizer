/**
 * Where the map is looking, kept outside the map so it survives a remount (map page brief 12-01, items 3 and 1):
 * Retry map comes back to the same view. Cancelling an assembly returns to the view from before it started.
 * Previous view undoes the last programmatic framing (search, Fit selection).
 */
export interface Camera { center: [number, number]; zoom: number; bearing: number; pitch: number }

let last: Camera | null = null;
const history: Camera[] = [];

export const rememberCamera = (c: Camera) => { last = c; };
export const lastCamera = (): Camera | null => last;

/** Called just before the app moves the camera itself, so Previous view can return */
export function pushCamera(c: Camera | null) {
  if (!c) return;
  history.push(c);
  if (history.length > 20) history.shift();
}
export const popCamera = (): Camera | null => history.pop() ?? null;
export const hasPreviousCamera = () => history.length > 0;

/** Padding that keeps a framed parcel clear of the parcel drawer (fixed, 384 px, from 640 px wide up) */
export function drawerAwarePadding(viewportWidth: number, drawerOpen: boolean): { top: number; bottom: number; left: number; right: number } {
  const base = viewportWidth < 640 ? 40 : 100;
  const drawer = drawerOpen && viewportWidth >= 640 ? 384 : 0;
  // never pad more than the map can give: keep at least a third of the width for the parcel
  const right = Math.min(base + drawer, Math.max(base, viewportWidth * 0.66 - base));
  return { top: base, bottom: base, left: base, right };
}

/** Parcels draw from this zoom up (the legacy tiles; a release may say otherwise) */
export const PARCEL_MIN_ZOOM = 14;

/** The bounds of a parcel's GeoJSON polygon or multipolygon, or null when it has no usable coordinates */
export function geometryBounds(geom: { type?: string; coordinates?: unknown } | null | undefined): [[number, number], [number, number]] | null {
  if (!geom || !Array.isArray(geom.coordinates)) return null;
  const rings: number[][][] = geom.type === 'MultiPolygon' ? (geom.coordinates as number[][][][]).flat() : (geom.coordinates as number[][][]);
  const pts = rings.flat().filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!pts.length) return null;
  const lons = pts.map(p => p[0]!), lats = pts.map(p => p[1]!);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}

/** The zoom to frame a parcel at: what fits it beside the drawer, but never below the zoom at which parcels draw
 *  (audit db04c14: a large parcel framed at zoom 13 left the map saying "Zoom in to see parcels") */
export function framingZoom(fitZoom: number, minZoom = PARCEL_MIN_ZOOM): number {
  return Number.isFinite(fitZoom) ? Math.max(fitZoom, minZoom) : minZoom;
}
