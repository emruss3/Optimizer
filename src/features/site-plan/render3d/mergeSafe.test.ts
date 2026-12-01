import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeSafe } from './mergeSafe';

describe('mergeSafe', () => {
  it('merges pieces that differ in attributes and indexing, where a plain merge fails', () => {
    const box = new THREE.BoxGeometry(1, 1, 1); // indexed, with uv and normal
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)); // no uv, no normal, no index
    const silent = console.error; console.error = () => {};
    expect(mergeGeometries([box, tri], false)).toBeNull();
    console.error = silent;
    const m = mergeSafe([box, tri]);
    expect(m).not.toBeNull();
    expect(m!.getAttribute('position').count).toBe(box.toNonIndexed().getAttribute('position').count + 3);
    expect(m!.getAttribute('uv')).toBeUndefined();
  });
  it('leaves matching pieces as a normal merge would', () => {
    const a = new THREE.BoxGeometry(1, 1, 1), b = new THREE.BoxGeometry(2, 1, 1);
    expect(mergeSafe([a, b])!.getAttribute('position').count).toBe(mergeGeometries([a, b], false)!.getAttribute('position').count);
  });
});
