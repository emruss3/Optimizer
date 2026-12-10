/**
 * The camera's near plane, fitted to where it is (3D audit, 12-10; owner, 12-10: "You have too many layers popping
 * throuhg", "make the 3d model ... cleaner"). The near plane was fixed at 1 ft whatever the view. A depth buffer spends
 * its precision close to the near plane: at 1 ft it cannot tell apart surfaces closer than about 1 in from 1,000 ft away,
 * or 2 ft from a mile, and the ground is drawn as sheets a fraction of an inch to a few inches apart (lawn over ground,
 * paving over lawn, markings over paving). From the air they striped and speckled; the same view was clean from close.
 *
 * Everything drawn is below the top of the scene. A camera `h` above that top has nothing nearer than `h`, and nothing in
 * its view nearer than `h` times the cosine of the half field of view, so half of `h` clips nothing for any lens under
 * 120 degrees. At or below the top (street view, among buildings) the near plane stays where it was.
 */
import * as THREE from 'three';

/** Trees refined after the first frame and roof equipment may stand above the first model's bounding box, metres. */
export const SCENE_TOP_MARGIN_M = 15;

export function fittedNear(cameraY: number, sceneTopY: number, base: number): number {
  const h = cameraY - sceneTopY;
  return h > 0 ? Math.max(base, 0.5 * h) : base;
}

const baseNear = new WeakMap<THREE.Camera, number>();

/** Sets a perspective camera's near plane for where it stands; `sceneTopY` is the stage's y of the highest thing drawn. */
export function fitDepthRange(camera: THREE.Camera, sceneTopY: number): void {
  const cam = camera as THREE.PerspectiveCamera;
  if (!cam.isPerspectiveCamera || !Number.isFinite(sceneTopY)) return;
  let base = baseNear.get(cam);
  if (base == null) { base = cam.near; baseNear.set(cam, base); }
  const near = fittedNear(cam.position.y, sceneTopY, base);
  if (Math.abs(near - cam.near) > 1e-3 * cam.near) { cam.near = near; cam.updateProjectionMatrix(); }
}
