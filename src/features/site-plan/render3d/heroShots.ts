// The model views an investment deck is laid out around (om/omHero), taken in one pass: one model, one stage, a
// camera and a picture size for each slot. Every view is of the plan on the sheet: the same model the 3D panel and
// the rendering sheet draw. A view that cannot be taken (no street to stand on, no entrance walk) is left out and
// the deck falls back to another.
import * as THREE from 'three';
import type { MassingData } from '../ui/massingData';
import { sunPosition } from '../ui/sunPosition';
import { compassSide, OM_SHOT_PX, type OmHeroPack, type OmShot } from '../om/omHero';
import { renderQuality, webGL2Available } from './quality';
import { aerialShot, isArchitecturalSubject, streetShots, type Shot, type Subject } from './shots';
import { buildSiteModel, loadTreeKit, type SiteModel } from './siteScene';
import { createStage } from './stage';

export type HeroModelViews = Pick<OmHeroPack, 'cover' | 'portrait' | 'strip' | 'street' | 'approach' | 'views' | 'concept'>;

/** An aerial camera brought `zoom` times closer to what it looks at; the aim does not move. */
export function closer(shot: Shot, zoom: number): Shot {
  const z = Math.max(0.5, zoom);
  const at = (i: 0 | 1 | 2) => shot.target[i] + (shot.position[i] - shot.target[i]) / z;
  return { ...shot, position: [at(0), at(1), at(2)] };
}

/** The compass bearing the camera stands on, seen from its target, in the model's azimuth convention (0 = south). */
export function shotAzimuth(shot: Shot): number {
  const dx = shot.position[0] - shot.target[0], dy = shot.position[1] - shot.target[1];
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}

/**
 * A sun that lights the faces a camera sees: over the photographer's shoulder, `offsetDeg` to one side, `altDeg` up.
 * A unit vector from the ground toward the sun (x east, y north, z up).
 */
export function sunOverShoulder(shot: Shot, offsetDeg = 48, altDeg = 46): [number, number, number] {
  const a = ((shotAzimuth(shot) + offsetDeg) * Math.PI) / 180, alt = (altDeg * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(alt), -Math.cos(a) * Math.cos(alt), Math.sin(alt)];
}

/**
 * True when an eye-level picture holds its building up to the roof. The lens is level and shifted up (`lift`), so
 * the top edge of the picture rises `tan(fov / 2) * (2 * lift - 1)` for every metre of distance; a tall building
 * seen from close by loses its upper floors, and the deck is better served by another place or an aerial.
 */
export function holdsRoof(shot: Shot, subjects: Subject[]): boolean {
  const named = subjects.filter(s => s.id != null && s.id === shot.subject);
  const rise = Math.tan((shot.fovDeg * Math.PI) / 360) * (2 * Math.max(1, shot.lift) - 1);
  const [cx, cy] = shot.position;
  // judged at the nearest wall of the building it shows: that is where the roof stands highest in the picture
  for (const subject of named.length ? named : subjects.filter(isArchitecturalSubject)) {
    const top = (subject.base ?? 0) + (subject.roofHeight ?? subject.height);
    let near = Infinity;
    subject.points.forEach((a, i) => {
      const b = subject.points[(i + 1) % subject.points.length]!;
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((cx - a[0]) * ex + (cy - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      near = Math.min(near, Math.hypot(cx - (a[0] + t * ex), cy - (a[1] + t * ey)));
    });
    // a building well off to the side or behind is not this picture's subject
    if (!named.length && near > 60) continue;
    if (shot.position[2] + rise * near < top) return false;
  }
  return true;
}

/** The four diagonal sides the design page shows, in reading order, as aerial azimuths. */
export const VIEW_AZIMUTHS = [315, 45, 135, 225] as const;

/**
 * How much of the neighbours stands between an aerial camera and what it looks at: the corners of other buildings'
 * footprints inside the strip of ground from the subject out toward the camera. Fewer is a clearer view.
 */
export function blockers(focus: { x: number; y: number; radius: number }, obstacles: number[][][], azimuthDeg: number): number {
  const a = (azimuthDeg * Math.PI) / 180;
  const dx = Math.sin(a), dy = -Math.cos(a); // from the subject toward the camera, on the ground
  let n = 0;
  for (const ring of obstacles) {
    for (const pt of ring) {
      const rx = (pt[0] ?? 0) - focus.x, ry = (pt[1] ?? 0) - focus.y;
      const along = rx * dx + ry * dy, across = Math.abs(rx * dy - ry * dx);
      if (along > focus.radius * 0.7 && along < focus.radius * 4 && across < focus.radius * 0.9) n++;
    }
  }
  return n;
}

/**
 * The side to stand on for a view from `azimuthDeg`: that side, or up to 20 degrees round from it when a neighbour
 * stands in the way there (the view keeps its compass name).
 */
export function clearAzimuth(focus: { x: number; y: number; radius: number }, obstacles: number[][][], azimuthDeg: number): number {
  let best = azimuthDeg, least = blockers(focus, obstacles, azimuthDeg);
  for (const turn of [-10, 10, -20, 20]) {
    const n = blockers(focus, obstacles, azimuthDeg + turn);
    if (n < least) { least = n; best = azimuthDeg + turn; }
  }
  return ((best % 360) + 360) % 360;
}

function cameraFor(shot: Shot, w: number, h: number, extent: number, eyeLevel: boolean): THREE.PerspectiveCamera {
  const lift = Math.max(1, shot.lift);
  // a lifted lens: a frame `lift` times taller than the picture, of which the picture is the top (render3d/exportJob)
  const fov = (2 * Math.atan(Math.tan((shot.fovDeg * Math.PI) / 360) * lift) * 180) / Math.PI;
  const cam = new THREE.PerspectiveCamera(fov, w / (h * lift), eyeLevel ? 0.3 : 1.5, Math.max(2000, extent * 40));
  if (lift > 1) cam.setViewOffset(w, h * lift, 0, 0, w, h);
  // local east, north, up to three's east, up, minus north
  cam.position.set(shot.position[0], shot.position[2], -shot.position[1]);
  cam.lookAt(shot.target[0], shot.target[2], -shot.target[1]);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  return cam;
}

interface Take {
  w: number; h: number;
  shot: Shot | null;
  eyeLevel?: boolean;
  /** The model's own morning sun (the rendering sheet's), instead of one that follows the camera. */
  modelSun?: boolean;
  caption?: string;
}

/** The cameras for a model, by slot. Pure: no drawing. */
export function heroTakes(model: SiteModel, data: MassingData): Record<'cover' | 'portrait' | 'strip' | 'street' | 'approach' | 'concept', Take> & { views: Take[] } {
  const focus = model.built;
  const { subjects, obstacles, roads, trees, foreground } = model.ground;
  const base = [...subjects].sort((p, q) => q.points.length - p.points.length)[0]?.base || model.groundAt(focus.x, focus.y);
  const az = data.aerialAzimuth;
  const px = OM_SHOT_PX;
  const aerial = (slot: { w: number; h: number }, azimuth: number, down: number, zoom: number) =>
    closer(aerialShot(focus, azimuth, slot.w / slot.h, base, down), zoom);
  const wide = px.wide.w / px.wide.h;
  const clear = (a: number) => clearAzimuth(focus, obstacles, a);
  // eye level: the best place on the street, and a second one well round from it; the entrance walk when there is none
  // only places that hold the building to its roof: a wall of lower floors is no picture of the plan
  const [street, second] = streetShots(subjects, obstacles, roads, wide, trees, model.groundAt, foreground, undefined, 8)
    .filter(shot => holdsRoof(shot, subjects));
  const lowAerial = aerial(px.wide, clear(az + 30), 12, 1.5);
  const from = model.ground.roadKind === 'drive' ? "the site's drive" : 'the street';
  return {
    cover: { ...px.cover, shot: aerial(px.cover, az, 20, 1.3), modelSun: true },
    // upright slots are fitted to their width, so the model is brought closer and seen from higher: no empty sky
    portrait: { ...px.portrait, shot: aerial(px.portrait, clear(az + 140), 38, 1.45) },
    strip: { ...px.strip, shot: aerial(px.strip, clear(az - 62), 32, 1.5) },
    concept: { ...px.concept, shot: aerial(px.concept, az, 58, 1.1), modelSun: true },
    street: street
      ? { ...px.wide, shot: street, eyeLevel: true, caption: `Proposed, from ${from}` }
      : { ...px.wide, shot: lowAerial, caption: 'Proposed, from the air' },
    // a second place on the street where there is one; otherwise a low aerial (a door filling the frame is no picture of the plan)
    approach: second ? { ...px.wide, shot: second, eyeLevel: true, caption: `Proposed, a second view from ${from}` }
      : { ...px.wide, shot: street ? lowAerial : null, caption: 'Proposed, from the air' },
    views: VIEW_AZIMUTHS.map(a => ({ ...px.view, shot: aerial(px.view, clear(a), 27, 1.2), caption: `From the ${compassSide(a)}` })),
  };
}

const pause = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * Take the model views for a plan. One model and one renderer serve every picture; each is drawn at its slot's own
 * size, so nothing is cropped from a picture taken for another place.
 */
export async function renderHeroShots(data: MassingData, opts: { signal?: AbortSignal; existing?: OmHeroPack | undefined; onProgress?: (done: number, total: number) => void; onShots?: (shots: HeroModelViews, partial: boolean) => void } = {}): Promise<HeroModelViews> {
  const light = renderQuality() === 'light';
  if (webGL2Available() === false || opts.signal?.aborted) return {};
  await loadTreeKit();
  if (opts.signal?.aborted) return {};
  const model = buildSiteModel(data, { light, markSite: true });
  const first = OM_SHOT_PX.cover;
  const stage = (() => {
    try { return createStage(undefined, model, { width: first.w, height: first.h, pixelRatio: 1, preserve: true, light }); }
    catch (error) { model.dispose(); throw error; }
  })();
  try {
    await Promise.all([model.ready, stage.ready]);
    const takes = heroTakes(model, data);
    // how far along the views are, for the Documents page (owner, 12-04: "a progress bar that shows how far along they are")
    const slots = ['cover', 'street', 'concept', 'portrait', 'strip', 'approach'] as const;
    const total = slots.filter(k => !!takes[k].shot).length + takes.views.filter(v => !!v.shot).length;
    let done = 0;
    opts.onProgress?.(0, total);
    const [dx, dy, dz] = sunPosition(172, 9, data.origin.latDeg).direction;
    const modelSun: [number, number, number] = [-dx, -dy, -dz];
    const take = async (t: Take): Promise<OmShot | null> => {
      if (!t.shot || opts.signal?.aborted) return null;
      try {
        stage.setSize(t.w, t.h);
        stage.setSun(t.modelSun ? modelSun : sunOverShoulder(t.shot));
        stage.render(cameraFor(t.shot, t.w, t.h, model.extent, !!t.eyeLevel));
        if (stage.renderer.getContext().isContextLost()) throw new Error('3D context lost');
        const src = stage.renderer.domElement.toDataURL('image/jpeg', 0.88);
        if (!src.startsWith('data:image/')) throw new Error('Empty still');
        await pause();
        opts.onProgress?.(++done, total);
        return { src, w: t.w, h: t.h, ...(t.caption ? { caption: t.caption } : {}), ...(t.eyeLevel ? { eyeLevel: true } : {}) };
      } catch {
        opts.onProgress?.(++done, total);
        return null;
      }
    };
    const { existing } = opts;
    // Seed every completed slot before retrying so progress snapshots never drop a good image.
    const out: HeroModelViews = Object.fromEntries(slots.map(k => [k, existing?.[k] ?? null]));
    const views = new Map((existing?.views ?? []).map(v => [v.caption, v]));
    out.views = [...views.values()];
    const report = () => opts.onShots?.({ ...out, views: [...views.values()] },
      slots.filter(k => !!out[k]).length + views.size < total);
    for (const k of slots) {
      if (out[k] && takes[k].shot) opts.onProgress?.(++done, total);
      else out[k] = await take(takes[k]);
      report();
    }
    for (const v of takes.views) {
      if (views.has(v.caption)) opts.onProgress?.(++done, total);
      else {
        const shot = await take(v);
        if (shot) views.set(shot.caption, shot);
      }
      report();
    }
    out.views = takes.views.flatMap(v => { const shot = views.get(v.caption); return shot ? [shot] : []; });
    report();
    return out;
  } finally {
    stage.dispose();
    model.dispose();
    stage.renderer.forceContextLoss();
  }
}
