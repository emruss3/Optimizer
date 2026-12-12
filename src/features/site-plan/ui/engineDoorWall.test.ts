import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { engineDoorWall, buildMassingData } from './massingData';
import { wallsOf, on } from './architecture/kit';
import { clearAlongNormal } from '../render3d/entryWalk';
import type { XY } from '../render3d/walkGrading';

describe('the facade door follows the engine door', () => {
  const ring = [[0, 0], [30, 0], [30, 12], [0, 12], [0, 0]];
  it('finds the wall the engine door stands on and how far along it', () => {
    const walls = wallsOf([ring]);
    const hit = engineDoorWall(walls, [21, 12.4])!;
    const w = walls[hit.index]!;
    // the north wall, 30 m long, running one way or the other
    expect(w.len).toBeCloseTo(30);
    expect(Math.abs(w.a[1]! - 12)).toBeLessThan(1e-9);
    expect(Math.abs(hit.along - (w.a[0]! < 15 ? 21 : 9))).toBeLessThan(1e-6);
  });
  it('ignores a door point away from every wall', () => {
    expect(engineDoorWall(wallsOf([ring]), [15, 20])).toBeNull();
  });
});

describe('engine door yields to a clearer chooseEntryFace (live 451 Bldg 3)', () => {
  it('places the Bldg 3 door on the 24 m clear face, not the parking-sealed engine wall', () => {
    const planPath = path.resolve('docs/audit/2026-12-10/grade-harness/plans/p659512-live-823c9300.json');
    const cap = JSON.parse(fs.readFileSync(planPath, 'utf8')) as {
      elements: Parameters<typeof buildMassingData>[0];
      opts: Parameters<typeof buildMassingData>[1];
    };
    const el = cap.elements.find(e => e.id === 'mfgen-bldg-3')!;
    const data = buildMassingData(cap.elements, cap.opts);
    const site = data.entrySite!;
    const door = site.entries.find(e => e.id === 'mfgen-bldg-3')!.door;
    const hard = [...site.buildings, ...site.hazards, ...site.vehicles];

    // Door on the kept face has ~24 m clear past parking (face 2 from chooseEntryFace).
    expect(clearAlongNormal(door.at, door.normal, site.parcel, hard)).toBeGreaterThanOrEqual(20);

    // Engine route still names a different, parking-sealed wall (~8 m clear).
    const ring = el.geometry.coordinates[0]!.map(p => data.toLocal(p as number[]) as XY);
    const walls = wallsOf([ring]);
    const engineHit = engineDoorWall(walls, data.toLocal(el.properties!.entryRoute3857![0] as number[]) as XY)!;
    expect(engineHit).not.toBeNull();
    const engineWall = walls[engineHit.index]!;
    const engineOpen = clearAlongNormal(
      on(engineWall, engineWall.len / 2),
      engineWall.n,
      site.parcel,
      hard,
    );
    expect(engineOpen).toBeLessThan(12);
    expect(engineOpen).toBeGreaterThan(2);

    // The modeled door is not on that sealed engine wall.
    const alongEngine =
      (door.at[0] - engineWall.a[0]) * engineWall.t[0] + (door.at[1] - engineWall.a[1]) * engineWall.t[1];
    const outEngine =
      (door.at[0] - engineWall.a[0]) * engineWall.n[0] + (door.at[1] - engineWall.a[1]) * engineWall.n[1];
    const onEngineWall = alongEngine >= -0.5 && alongEngine <= engineWall.len + 0.5 && Math.abs(outEngine) < 1.2;
    expect(onEngineWall).toBe(false);
  });
});
