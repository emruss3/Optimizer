import * as THREE from 'three';
import { expect, it } from 'vitest';
import { approachCut, cutGround } from './streetDetails';

it('cuts a large lawn around 124 approaches without subdividing untouched pieces', () => {
  const surface = new THREE.PlaneGeometry(700, 500);
  const cuts = Array.from({ length: 124 }, (_, i) => {
    const a = -290 + (i % 31) * 19.1;
    const b = -190 + Math.floor(i / 31) * 105.1;
    // Skewed edges on neighbouring approaches must not subdivide the rest of the parcel.
    return approachCut({ start: [a, b], end: [a + Math.sin(i) * 3, b + 11],
      width: 3.6, threshold: 0, pavement: 0, kind: 'apron' }, 0)!;
  });
  const result = cutGround(surface, cuts);
  const p = result.getAttribute('position');
  const uv = result.getAttribute('uv');
  const area = cuts.reduce((n, _, i) => n + Math.hypot(Math.sin(i) * 3, 11) * 3.6, 0);
  let measured = 0;
  for (let i = 0; i < p.count; i += 3) {
    measured += Math.abs((p.getX(i + 1) - p.getX(i)) * (p.getY(i + 2) - p.getY(i))
      - (p.getY(i + 1) - p.getY(i)) * (p.getX(i + 2) - p.getX(i))) / 2;
  }
  expect(Math.abs(measured - (350000 - area))).toBeLessThan(0.1);
  expect(p.count / 3).toBeLessThan(cuts.length * 30);
  expect(uv.count).toBe(p.count);
  surface.dispose();
  result.dispose();
});
