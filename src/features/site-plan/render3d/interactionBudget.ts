// Viewport work only. Plan geometry, surroundings and the native still do not use this budget.
const MOTION_PIXELS = 420_000;
export const LARGE_SITE_BUILDINGS = 64;
export const CAMERA_IDLE_MS = 180;

export function motionBuffer(width: number, height: number) {
  const scale = Math.min(0.8, Math.sqrt(MOTION_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** Pointer-up is not necessarily the end of orbit: damping and wheel zoom can
 * keep changing the camera after the input event. */
export function isMotionFrame(frames: number, dragging: boolean, lastChange: number, now: number): boolean {
  return frames === 0 || dragging || now - lastChange < CAMERA_IDLE_MS;
}
