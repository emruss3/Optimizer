/** The parcel's outer ring in the 3D model's frame (EPSG:3857), whichever frame the geometry arrives in. Shared by the
 *  3D view and the model the Grading view, the Utilities view and the pro forma read, so both build from one ring. */
import type { Polygon, MultiPolygon } from 'geojson';
import { feature4326To3857 } from '../../../utils/reproject';
import { normalizeToPolygon } from '../../../engine/geometry';

export function ringIn3857(geom: Polygon | MultiPolygon | undefined | null): number[][] | undefined {
  if (!geom) return undefined;
  try {
    const coords = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0]?.[0];
    const is3857 = Math.abs(coords?.[0]?.[0] ?? 0) > 1000 || Math.abs(coords?.[0]?.[1] ?? 0) > 1000;
    const reprojected = is3857 ? geom : (feature4326To3857(geom) as Polygon | MultiPolygon);
    return normalizeToPolygon(reprojected).coordinates[0];
  } catch {
    return undefined;
  }
}
