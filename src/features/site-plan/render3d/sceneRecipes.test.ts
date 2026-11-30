import { describe, it, expect } from 'vitest';
import {
  LAUNCH_SCENE_RECIPES,
  availableLaunchRecipes,
  recipeForCamera,
  sameSceneHash,
  sceneProvenance,
} from './sceneRecipes';
import type { RenderJob } from './exportJob';

const job = (cameras: RenderJob['cameras'], hashes = { scheme: 'a'.repeat(64), appearance: 'b'.repeat(64), glb: 'c'.repeat(64) }): Pick<RenderJob, 'site' | 'scheme_sha256' | 'appearance' | 'glb' | 'cameras'> => ({
  site: { parcel_id: '488278', scheme_id: 'opt-1', revision: 'deadbeef' },
  scheme_sha256: hashes.scheme,
  appearance: {
    preset: 'daylight', style: 'urban', kit: 'kit-2', assets_sha256: 'd'.repeat(64),
    build: 'test', sha256: hashes.appearance,
  },
  glb: { file: 'scene.glb', sha256: hashes.glb, bytes: 12, units: 'metres', axes: 'x east, y up, z south' },
  cameras,
});

const cam = (id: RenderJob['cameras'][number]['id']): RenderJob['cameras'][number] => ({
  id, basis: '', position_ft: [0, -40, 5.5], target_ft: [0, 0, 5.5],
  focal_length_mm: 32, sensor_width_mm: 36, shift_y: 0, clip_ft: [1, 5000],
  aspect: 16 / 9, resolution: [3840, 2160],
});

describe('launch scene recipes', () => {
  it('names exactly three product recipes with distinct cameras', () => {
    expect(LAUNCH_SCENE_RECIPES.map(r => r.id)).toEqual([
      'public-street', 'aerial-site', 'garage-lot-approach',
    ]);
    expect(new Set(LAUNCH_SCENE_RECIPES.map(r => r.camera))).toEqual(new Set(['street', 'drone', 'garage']));
  });

  it('lists only recipes whose cameras exist on the job', () => {
    expect(availableLaunchRecipes(job([cam('street'), cam('drone')])).map(r => r.id))
      .toEqual(['public-street', 'aerial-site']);
    expect(availableLaunchRecipes(job([cam('street'), cam('drone'), cam('garage'), cam('approach')])).map(r => r.id))
      .toEqual(['public-street', 'aerial-site', 'garage-lot-approach']);
  });

  it('keeps the same scene hash across recipe camera choices', () => {
    const street = job([cam('street')]);
    const aerial = job([cam('drone')]);
    const garage = job([cam('garage')]);
    expect(sameSceneHash(street, aerial)).toBe(true);
    expect(sameSceneHash(street, garage)).toBe(true);
    expect(sceneProvenance(street)).toEqual(sceneProvenance(aerial));
    expect(sceneProvenance(street).scheme_sha256).toHaveLength(64);
  });

  it('fails same-scene when the GLB or scheme changes', () => {
    const a = job([cam('street')]);
    const b = job([cam('street')], { scheme: 'e'.repeat(64), appearance: 'b'.repeat(64), glb: 'c'.repeat(64) });
    expect(sameSceneHash(a, b)).toBe(false);
  });

  it('maps cameras back to recipes', () => {
    expect(recipeForCamera('street')?.id).toBe('public-street');
    expect(recipeForCamera('drone')?.id).toBe('aerial-site');
    expect(recipeForCamera('garage')?.id).toBe('garage-lot-approach');
    expect(recipeForCamera('approach')).toBeUndefined();
  });
});
