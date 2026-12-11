import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fittedNear, fitDepthRange } from './depthRange';

// the smallest step a 24-bit depth buffer can tell apart at distance d with near plane n (far much larger than d)
const depthStep = (d: number, n: number) => (d * d) / (n * 2 ** 24);

describe('the near plane fitted to the camera (3D audit, 12-10: layers a few inches apart striped from the air)', () => {
  it('from the air the ground sheets, a fraction of an inch apart, can be told apart; with the fixed near plane they could not', () => {
    const top = 25;                                  // a five-story roof
    // the default aerial of 1023 21st Ave N: 370 m out, 32 degrees down
    const camY = 370 * Math.sin((32 * Math.PI) / 180);
    const near = fittedNear(camY, top, 0.305);
    expect(depthStep(370, 0.305)).toBeGreaterThan(0.02);   // 2.7 cm before: more than the 0.5 to 2 cm between sheets
    expect(depthStep(370, near)).toBeLessThan(0.001);      // under 1 mm now
    // the 147-lot plan's aerial, 2,084 m out
    const far = fittedNear(2084 * Math.sin((32 * Math.PI) / 180), top, 0.305);
    expect(depthStep(2084, 0.305)).toBeGreaterThan(0.8);
    expect(depthStep(2084, far)).toBeLessThan(0.001);
  });

  it('never clips: nothing in view is nearer than the height above the scene top times the cosine of the half view', () => {
    for (const h of [1, 20, 171, 1000]) {
      const near = fittedNear(25 + h, 25, 0.305);
      expect(near).toBeLessThanOrEqual(Math.max(0.305, h * Math.cos((60 * Math.PI) / 180)) + 1e-9);
    }
  });

  it('at street level and among buildings the near plane stays at 1 ft', () => {
    expect(fittedNear(1.7, 25, 0.305)).toBe(0.305);
    expect(fittedNear(25, 25, 0.305)).toBe(0.305);
    expect(fittedNear(25.3, 25, 0.305)).toBe(0.305);
  });

  it('moves the camera\'s near plane with it and puts it back when the camera comes down', () => {
    const cam = new THREE.PerspectiveCamera(40, 1.5, 0.305, 5000);
    cam.position.set(0, 225, 300);
    fitDepthRange(cam, 25);
    expect(cam.near).toBeCloseTo(100, 6);
    cam.position.set(0, 1.7, 3);
    fitDepthRange(cam, 25);
    expect(cam.near).toBeCloseTo(0.305, 6);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    fitDepthRange(ortho, 25);
    expect(ortho.near).toBe(0.1);
  });
});
