import * as THREE from 'three';

/**
 * Give one shared, low-detail neighbourhood crown a trunk. Reuse the space
 * from the underside of its central icosahedron, keeping one draw per grove.
 * The returned function stands each instance upright at its old treetop height.
 */
export function addContextStem(geometry: THREE.BufferGeometry, nearby: boolean) {
  const p = geometry.getAttribute('position') as THREE.BufferAttribute;
  const n = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const color = geometry.getAttribute('color') as THREE.BufferAttribute;

  // Keep the original high points for the small tilt formerly applied to each
  // crown. Only four distinct points can lead on a far crown, 14 on a near one.
  const high: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) <= 0.3) continue;
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    if (!high.some(h => h.equals(v))) high.push(v);
  }
  const top = Math.max(...high.map(v => v.z));

  // The first 20 faces form the core. Fold its four bottom points into one
  // under the side lobes, or two to keep the far tree's wider silhouette.
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  for (let i = 0; i < 20 * 3; i++) {
    a.fromBufferAttribute(p, i);
    if (a.z < -0.2) {
      if (nearby) a.set(0, 0, -0.616);
      else a.set(a.x > 0.6 ? 0.77 : -0.77, 0, -0.535);
    } else if (!nearby && Math.abs(a.z) < 0.01) a.z = -0.245;
    else continue;
    p.setXYZ(i, a.x, a.y, a.z);
    a.normalize();
    n.setXYZ(i, a.x, a.y, a.z);
  }
  let dst = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    if (a.equals(b) || b.equals(c) || c.equals(a)) continue;
    for (let j = 0; j < 3; j++, dst++) {
      for (const attr of [p, n, uv, color]) attr.copyAt(dst, attr, i + j);
    }
  }

  // Six triangles nearby, four in the distance. Embed both ends so slopes
  // can't expose a seam. The per-instance leaf tint multiplies this warm bark.
  const foot = -1.05, tip = nearby ? -0.29 : -0.23;
  const stem = new THREE.CylinderGeometry(nearby ? 0.042 : 0, nearby ? 0.06 : 0.105, tip - foot, nearby ? 3 : 4, 1, true);
  stem.rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, (foot + tip) / 2);
  const index = stem.getIndex()!;
  for (let i = 0; i < index.count; i++, dst++) {
    const src = index.getX(i);
    p.copyAt(dst, stem.getAttribute('position') as THREE.BufferAttribute, src);
    n.copyAt(dst, stem.getAttribute('normal') as THREE.BufferAttribute, src);
    uv.copyAt(dst, stem.getAttribute('uv') as THREE.BufferAttribute, src);
    const shade = uv.getY(dst) ? 1 : 0.65;
    color.setXYZ(dst, shade * 0.85, shade * 0.23, shade * 0.14);
  }
  stem.dispose();

  const scale = new THREE.Vector3(), center = new THREE.Vector3();
  return (matrix: THREE.Matrix4, width: number, turn: number) => {
    const e = matrix.elements;
    let height = 0;
    for (const v of high) height = Math.max(height, e[2] * v.x + e[6] * v.y + e[10] * v.z);
    center.setFromMatrixPosition(matrix);
    matrix.makeRotationZ(turn).scale(scale.set(width, width, height / top)).setPosition(center);
  };
}
