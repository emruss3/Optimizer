import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PORTFOLIO_PLACEMENT_DESIGNS } from '../housing/portfolioPlacement';
import { orientPortfolioMesh } from './portfolioExteriorMesh';

describe('authored Middle Tennessee exterior meshes', () => {
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('ships the matched, self-contained mesh for $name', ({ exteriorAsset }) => {
    const source = exteriorAsset!;
    const file = readFileSync(`public/home-designs/middle-tennessee/placement/${source.slug}-v1.glb`);
    expect(createHash('sha256').update(file).digest('hex')).toBe(source.sha256);
    expect(file.toString('ascii', 0, 4)).toBe('glTF');
    expect(file.readUInt32LE(8)).toBe(file.length);
    const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
    expect(json.meshes.length).toBeGreaterThan(10);
    expect(json.buffers[0].uri).toBeUndefined();
    expect(json.images.every((im: { bufferView: number }) => Number.isInteger(im.bufferView))).toBe(true);
  });

  it('converts glTF Y-up and -Z depth to the rotated lot frame at pad height, without rescaling', () => {
    const marker = new THREE.Object3D();
    marker.position.set(3, 2, -5);
    const group = orientPortfolioMesh({ id: 'home', slug: 'ga02', origin: [8, 9], axis: [8, 12] }, 1, marker);
    group.updateMatrixWorld(true);
    const world = marker.getWorldPosition(new THREE.Vector3());
    expect(world.x).toBeCloseTo(3);
    expect(world.y).toBeCloseTo(12);
    expect(world.z).toBeCloseTo(3);
  });
});
