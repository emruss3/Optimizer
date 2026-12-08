import { describe, expect, it } from 'vitest';
import { blockers, clearAzimuth, closer, holdsRoof, renderHeroShots, shotAzimuth, sunOverShoulder, VIEW_AZIMUTHS } from './heroShots';
import { aerialShot, type Shot, type Subject } from './shots';
import { compassSide } from '../om/omHero';

const focus = { x: 10, y: -5, radius: 40 };

describe('hero shots', () => {
  it('does not allocate a scene for a cancelled deck capture',async()=>{
    const controller = new AbortController();
    controller.abort();
    await expect(renderHeroShots({} as never,{signal:controller.signal})).resolves.toEqual({});
  });

  it('moves the camera closer without moving its aim', () => {
    const shot = aerialShot(focus, 30, 16 / 9, 0);
    const near = closer(shot, 2);
    expect(near.target).toEqual(shot.target);
    const d = (s: typeof shot) => Math.hypot(s.position[0] - s.target[0], s.position[1] - s.target[1], s.position[2] - s.target[2]);
    expect(d(near)).toBeCloseTo(d(shot) / 2, 6);
    expect(shotAzimuth(near)).toBeCloseTo(shotAzimuth(shot), 6);
  });

  it('reads back the side an aerial is taken from', () => {
    for (const az of [0, 45, 90, 180, 225, 315]) expect(shotAzimuth(aerialShot(focus, az, 1.5, 0))).toBeCloseTo(az, 3);
  });

  it('shows the model from four different sides, each named', () => {
    const sides = VIEW_AZIMUTHS.map(compassSide);
    expect(new Set(sides).size).toBe(4);
    expect(sides).toEqual(['south-west', 'south-east', 'north-east', 'north-west']);
  });

  it('puts the sun over the shoulder, above the horizon, so the faces in view are lit', () => {
    for (const az of [0, 90, 200, 315]) {
      const shot = aerialShot(focus, az, 1.5, 0);
      const sun = sunOverShoulder(shot);
      expect(Math.hypot(...sun)).toBeCloseTo(1, 6);
      expect(sun[2]).toBeGreaterThan(0.5);
      // on the camera's side of the model: the sun's ground direction points toward the camera, not away
      const toCam = [shot.position[0] - shot.target[0], shot.position[1] - shot.target[1]];
      expect(sun[0] * toCam[0]! + sun[1] * toCam[1]!).toBeGreaterThan(0);
    }
  });
});

describe('a clear side to stand on', () => {
  // a neighbour due south of the subject, between it and a camera standing to the south
  const neighbour = [[[0, -60], [20, -60], [20, -90], [0, -90]]];
  it('counts the neighbours between the camera and the subject', () => {
    expect(blockers(focus, neighbour, 0)).toBeGreaterThan(0);
    expect(blockers(focus, neighbour, 180)).toBe(0);
    expect(blockers(focus, [], 0)).toBe(0);
  });
  it('turns a little way round a neighbour, never far enough to change the view', () => {
    const turned = clearAzimuth(focus, neighbour, 0);
    expect(blockers(focus, neighbour, turned)).toBeLessThanOrEqual(blockers(focus, neighbour, 0));
    const turn = Math.min(turned, 360 - turned);
    expect(turn).toBeLessThanOrEqual(20);
    expect(clearAzimuth(focus, [], 315)).toBe(315);
    for (const az of VIEW_AZIMUTHS) expect(compassSide(clearAzimuth(focus, neighbour, az))).toBe(compassSide(az));
  });
});

describe('an eye-level picture that holds its building', () => {
  const tower: Subject = { id: 'b1', points: [[0, 0], [30, 0], [30, 15], [0, 15]], height: 18 };
  const eye = (distance: number): Shot => ({ position: [15, -distance, 1.7], target: [15, 0, 6], fovDeg: 38, lift: 1.32, basis: 'test', subject: 'b1' });
  it('keeps a place far enough back to see the roof, and drops one too close', () => {
    expect(holdsRoof(eye(60), [tower])).toBe(true);
    expect(holdsRoof(eye(12), [tower])).toBe(false);
  });
  it('holds a low building from close by', () => {
    expect(holdsRoof(eye(12), [{ ...tower, height: 6 }])).toBe(true);
  });
  it('counts the pad the building stands on and the roof above the top floor', () => {
    expect(holdsRoof(eye(40), [{ ...tower, height: 12, roofHeight: 13 }])).toBe(true);
    expect(holdsRoof(eye(40), [{ ...tower, height: 12, roofHeight: 13, base: 12 }])).toBe(false);
  });
  it('judges a view that names no building by the buildings near it', () => {
    const unnamed: Shot = { position: [15, -5, 1.7], target: [15, 0, 6], fovDeg: 38, lift: 1.32, basis: 'test' };
    expect(holdsRoof(unnamed, [tower])).toBe(false);
    expect(holdsRoof({ ...unnamed, position: [15, -200, 1.7] }, [tower])).toBe(true);
  });
  it('measures to the nearest wall, not to the middle of a deep building', () => {
    const deep: Subject = { id: 'b1', points: [[0, 0], [80, 0], [80, 80], [0, 80]], height: 18 };
    const close: Shot = { position: [40, -10, 1.7], target: [40, 40, 6], fovDeg: 38, lift: 1.32, basis: 'test', subject: 'b1' };
    expect(holdsRoof(close, [deep])).toBe(false);
  });
});
