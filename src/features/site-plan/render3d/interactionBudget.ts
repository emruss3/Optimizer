// Viewport work only. Plan geometry, surroundings and the native still do not use this budget.
const MOTION_PIXELS = 420_000;
const SOFTWARE_MOTION_PIXELS = 80_000;
export const LARGE_SITE_BUILDINGS = 64;
export const CAMERA_IDLE_MS = 180;
export const ORBIT_DAMPING = 0.12;

export function budgetViewport(buildings: number, software: boolean, review: boolean): boolean {
  return software || (!review && buildings >= LARGE_SITE_BUILDINGS);
}

export function motionBuffer(width: number, height: number, software = false) {
  const scale = Math.min(0.8, Math.sqrt((software ? SOFTWARE_MOTION_PIXELS : MOTION_PIXELS) / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** Pointer-up is not necessarily the end of orbit: damping and wheel zoom can
 * keep changing the camera after the input event. */
export function isMotionFrame(frames: number, dragging: boolean, lastChange: number, now: number): boolean {
  return frames === 0 || dragging || now - lastChange < CAMERA_IDLE_MS;
}

/** Preserve the same decay in elapsed time if a slow device misses frames. */
export function elapsedDamping(ms: number): number {
  return 1 - Math.pow(1 - ORBIT_DAMPING, Math.max(1, Math.min(180, ms) / (1000 / 60)));
}
