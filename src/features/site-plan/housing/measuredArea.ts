/**
 * The conditioned area of a home with an authored exterior, measured from its placement model (owner, 12-08: "If a user
 * changes a house plan for example, that should roll through the grading plan, 3d model, Proforma, etc. Everything
 * should work together and tie out", and, asked how to size the homes, "Measure from 3D").
 *
 * Plan-coordinated releases are measured directly from their labeled, exported
 * floor slabs. Earlier releases use a mesh roof-height estimate where no slab
 * schedule was modeled. Each measurement is pinned to the file's exact hash.
 */
import type { HomeDesign } from './originalDesigns';
import { authoredHomeRevision } from '../scene/homeRenderIdentity';
import measured from './measuredHomeAreas.json';

/** Depth of an attached garage bay, ft: a two-car garage is 20 ft clear inside at least; 22 ft with its walls. */
export const GARAGE_DEPTH_FT = 22;

/** The model measurements (scripts/housing/measure-home-areas.ts), by model file, with each file's sha256. */
const MEASURED = (measured as { models: Record<string, { sha256: string; heatedSf: number; groundSf: number; upperSf: number; method?: string }> }).models;

/** Heated SF measured from an authored-exterior home's model (its released file, checked by sha256), or null for a
 *  home that has none: a drawn home's area comes from its rooms instead. */
function measurementForMesh(h: HomeDesign) {
  const ext = h.exteriorAsset;
  if (!ext) return null;
  const m = MEASURED[`${ext.slug}-v${authoredHomeRevision(h)}`];
  return m && m.sha256 === ext.sha256 && m.heatedSf > 0 ? m : null;
}

export function measuredHeatedSf(h: HomeDesign): number | null {
  return measurementForMesh(h)?.heatedSf ?? null;
}

/** An estimate from roof coverage is not evidence of a physical floor plate. */
export function hasMeasuredFloorPlates(h: HomeDesign): boolean {
  return measurementForMesh(h)?.method === 'mesh-slabs';
}
