/**
 * Street view in the 3D model (owner, 12-09: "we should have a person you can drop on the street and walk around. The
 * exact same way that Google Street View functions"). The person is dropped on the ground, the camera stands at their
 * eye, and from there they look around, click ahead to walk, or step with the arrow keys. Plan frame: x east, y north,
 * metres; heights from the same finished ground the model is drawn on.
 */

/** Eye height of a standing adult, 5 ft 3 in. */
export const EYE_M = 1.6;
/** One arrow-key step, about 3 ft. */
export const STEP_M = 0.9;
/** One arrow-key turn. */
export const TURN_DEG = 15;
/** The farthest a click ahead walks, about 160 ft, as Street View jumps to the next panorama along the street. */
export const CLICK_REACH_M = 50;
/** How close the person may stand to a wall. */
export const WALL_CLEAR_M = 0.45;
export const PITCH_LIMIT_DEG = 80;
export const FOV_MIN = 30;
export const FOV_MAX = 90;
/** Street View's own field of view at the default zoom. */
export const WALK_FOV = 75;

export interface Walker {
  /** Where the person stands, plan metres. */
  x: number;
  y: number;
  /** Compass direction faced, degrees clockwise from north. */
  heading: number;
  /** Up (+) or down (-) from level, degrees. */
  pitch: number;
}

export type GroundAt = (x: number, y: number) => number;
/** The distance along a horizontal line from (x, y) in direction (dx, dy) to the first wall, or null when clear. */
export type WallAhead = (x: number, y: number, dx: number, dy: number, reach: number) => number | null;

const rad = (d: number) => (d * Math.PI) / 180;
const wrap = (d: number) => ((d % 360) + 360) % 360;

/** The unit direction for a compass heading, plan frame. */
export function headingVector(heading: number): [number, number] {
  return [Math.sin(rad(heading)), Math.cos(rad(heading))];
}

/** The compass heading from one point toward another. */
export function headingToward(from: [number, number], to: [number, number], fallback = 0): number {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  return Math.hypot(dx, dy) < 1e-6 ? fallback : wrap((Math.atan2(dx, dy) * 180) / Math.PI);
}

/** The eye and a point one metre ahead of it, plan frame with z up. */
export function walkerView(w: Walker, groundAt: GroundAt): { eye: [number, number, number]; target: [number, number, number] } {
  const z = groundAt(w.x, w.y) + EYE_M;
  const [hx, hy] = headingVector(w.heading);
  const c = Math.cos(rad(w.pitch)), s = Math.sin(rad(w.pitch));
  return { eye: [w.x, w.y, z], target: [w.x + hx * c, w.y + hy * c, z + s] };
}

/** Looking around: a drag turns the person and tilts their gaze; pitch stops short of straight up or down. */
export function look(w: Walker, dHeading: number, dPitch: number): Walker {
  return { ...w, heading: wrap(w.heading + dHeading), pitch: Math.max(-PITCH_LIMIT_DEG, Math.min(PITCH_LIMIT_DEG, w.pitch + dPitch)) };
}

export function turn(w: Walker, deg: number): Walker {
  return { ...w, heading: wrap(w.heading + deg) };
}

/**
 * Walks toward a point and stops short of any wall on the way, so the person never stands inside a building. Returns
 * the walker unchanged when a wall is right in front.
 */
export function walkTo(w: Walker, to: [number, number], wallAhead?: WallAhead): Walker {
  const dx = to[0] - w.x, dy = to[1] - w.y, d = Math.hypot(dx, dy);
  if (d < 0.05) return w;
  const ux = dx / d, uy = dy / d;
  let go = Math.min(d, CLICK_REACH_M);
  const wall = wallAhead?.(w.x, w.y, ux, uy, go + WALL_CLEAR_M);
  if (wall != null) go = Math.min(go, wall - WALL_CLEAR_M);
  if (go < 0.05) return w;
  return { ...w, x: w.x + ux * go, y: w.y + uy * go, heading: headingToward([w.x, w.y], to, w.heading) };
}

/** An arrow-key step forward (+1) or back (-1) along the way the person faces; the heading is kept. */
export function step(w: Walker, dir: 1 | -1, wallAhead?: WallAhead, metres = STEP_M): Walker {
  const [hx, hy] = headingVector(w.heading);
  const moved = walkTo(w, [w.x + dir * hx * metres, w.y + dir * hy * metres], wallAhead);
  return { ...moved, heading: w.heading };
}

/** Street View zoom: the wheel narrows or widens the lens, the person stays put. */
export function zoomFov(fov: number, wheelDeltaY: number): number {
  return Math.max(FOV_MIN, Math.min(FOV_MAX, fov * Math.exp(wheelDeltaY * 0.001)));
}

/**
 * Where a line of sight from the eye first meets the ground. Marches along the ray and then bisects to the crossing;
 * null when the ray never comes down within reach (looking at the sky).
 */
export function groundHit(origin: [number, number, number], dir: [number, number, number], groundAt: GroundAt, reach = 2000): [number, number] | null {
  const n = Math.hypot(...dir);
  if (n < 1e-9) return null;
  const d: [number, number, number] = [dir[0] / n, dir[1] / n, dir[2] / n];
  const above = (t: number) => origin[2] + d[2] * t - groundAt(origin[0] + d[0] * t, origin[1] + d[1] * t);
  if (above(0) <= 0) return [origin[0], origin[1]];
  let lo = 0, t = 0;
  let stride = 0.5;
  while (t < reach) {
    t = Math.min(reach, t + stride);
    if (above(t) <= 0) {
      let hi = t;
      for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (above(mid) > 0) lo = mid; else hi = mid; }
      return [origin[0] + d[0] * hi, origin[1] + d[1] * hi];
    }
    lo = t;
    stride = Math.min(8, stride * 1.15);
  }
  return null;
}

const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
/** The eight-point compass name for a heading. */
export function compassPoint(heading: number): string {
  return POINTS[Math.round(wrap(heading) / 45) % 8]!;
}
