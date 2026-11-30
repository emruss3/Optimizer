/**
 * Launch product still recipes for native 4K (G4).
 *
 * One immutable scene (one GLB + one scheme_sha256 + one appearance hash) is
 * shared across every recipe. Cameras differ; the scene does not. Choosing a
 * recipe never rebuilds geometry or changes quantities.
 *
 * "Garage / lot approach" means eye-level on the drawn drive at the garage
 * apron — not a volumetric cutaway of multifamily podium parking (P0).
 */
import type { RenderCameraId, RenderJob } from './exportJob';

export type SceneRecipeId = 'public-street' | 'aerial-site' | 'garage-lot-approach';

export interface SceneRecipe {
  id: SceneRecipeId;
  /** Camera id written into render-job.json / selected for the worker. */
  camera: RenderCameraId;
  label: string;
  /** One sentence: what the still must show. */
  intent: string;
}

/** The three launch stills. Order is the product order (street → aerial → garage). */
export const LAUNCH_SCENE_RECIPES: readonly SceneRecipe[] = [
  {
    id: 'public-street',
    camera: 'street',
    label: 'Public street',
    intent: 'Eye-level arrival from the mapped public street (or the site drive when no street is mapped).',
  },
  {
    id: 'aerial-site',
    camera: 'drone',
    label: 'Aerial site',
    intent: 'Three-quarter aerial of the built extent so site logic, pads and circulation read as one plan.',
  },
  {
    id: 'garage-lot-approach',
    camera: 'garage',
    label: 'Garage / lot approach',
    intent: 'Eye-level on the drawn drive or alley at the garage apron; omitted when no apron approach exists.',
  },
] as const;

export function recipeForCamera(camera: RenderCameraId): SceneRecipe | undefined {
  return LAUNCH_SCENE_RECIPES.find(r => r.camera === camera);
}

/** Cameras present on a job that correspond to a launch recipe. */
export function availableLaunchRecipes(job: Pick<RenderJob, 'cameras'>): SceneRecipe[] {
  const have = new Set(job.cameras.map(c => c.id));
  return LAUNCH_SCENE_RECIPES.filter(r => have.has(r.camera));
}

/**
 * Provenance a still must carry so two PNGs of different recipes can be
 * checked as the same scene. Camera choice is intentionally excluded.
 */
export function sceneProvenance(job: Pick<RenderJob, 'site' | 'scheme_sha256' | 'appearance' | 'glb'>) {
  return {
    parcel_id: job.site.parcel_id,
    scheme_id: job.site.scheme_id,
    revision: job.site.revision,
    scheme_sha256: job.scheme_sha256,
    appearance_sha256: job.appearance.sha256,
    glb_sha256: job.glb.sha256,
    assets_sha256: job.appearance.assets_sha256,
    build: job.appearance.build,
    kit: job.appearance.kit,
  };
}

/** True when two jobs are the same immutable scene (recipes may differ). */
export function sameSceneHash(
  a: Pick<RenderJob, 'scheme_sha256' | 'appearance' | 'glb'>,
  b: Pick<RenderJob, 'scheme_sha256' | 'appearance' | 'glb'>,
): boolean {
  return a.scheme_sha256 === b.scheme_sha256
    && a.appearance.sha256 === b.appearance.sha256
    && a.glb.sha256 === b.glb.sha256;
}
