import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { attachPhotoGlass, vehicleGlass } from './textures';

describe('vehicle cabin glass', () => {
  it('reuses the photographic clear-glass Fresnel path with an automotive tint', () => {
    const glass = vehicleGlass();
    expect(glass).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(glass.transparent).toBe(true);
    expect(glass.depthWrite).toBe(false);
    expect(glass.metalness).toBe(0);
    expect(glass.ior).toBeCloseTo(1.5);
    expect(glass.opacity).toBeGreaterThan(0.35);
    expect(glass.opacity).toBeLessThan(0.75);
    expect(glass.roughness).toBeLessThan(0.15);
    expect(glass.customProgramCacheKey?.()).toBe('pp-vehicle-photo-glass');
    expect(vehicleGlass()).toBe(glass);
  });

  it('tags clear building glass and vehicle glass with distinct photo-glass cache keys', () => {
    const clear = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.28 });
    const backed = new THREE.MeshPhysicalMaterial();
    attachPhotoGlass(clear, 'clear');
    attachPhotoGlass(backed, 'backed');
    expect(clear.customProgramCacheKey?.()).toBe('pp-clear-photo-glass');
    expect(backed.customProgramCacheKey?.()).toBe('pp-backed-photo-glass');
    expect(vehicleGlass().customProgramCacheKey?.()).toBe('pp-vehicle-photo-glass');
  });
});

it('keeps architectural panes dielectric and leaves the vehicle shader independent', () => {
  const backing = new THREE.MeshPhysicalMaterial({ metalness: 0.82, clearcoat: 1 });
  attachPhotoGlass(backing, 'backed');
  expect(backing).toMatchObject({ metalness: 0, ior: 1.5, clearcoat: 0, transparent: false });
  expect(vehicleGlass()).toMatchObject({ metalness: 0, clearcoat: 0.85, transparent: true });
});
