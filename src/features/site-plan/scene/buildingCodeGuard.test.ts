/**
 * The plates' stairs and elevator, held to the plan's own stories (owner, 2026-12-11, 1011 21st Ave N: "You have to have
 * vertical circulation. Is this you or the engine?"). The engine's code program is taken where it describes the building
 * the plan draws (1023 21st Ave N, a 5-over-1 podium: 5 residential stories, 62 homes a floor, two stairs, three cars);
 * where it does not (1011 21st Ave N: each 6-story bar counted as 1 story), the rulebook's program is drawn and the
 * disagreement is said.
 */
import { describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import podium from '../render3d/__fixtures__/21st-ave-n-553602-podium.json';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { ringIn3857 } from '../ui/parcelRing';
import { buildDrawingScene } from './buildScene';
import { guardedCodeProgram, rulebookCodeProgram, type EngineCodeProgram } from './buildingCodeGuard';
import { verticalCirculation } from '../render3d/verticalCirculation';

const engine = (o: Partial<EngineCodeProgram>): EngineCodeProgram => ({ exitStairs: 2, elevator: true, elevatorCars: 1, stories: 6, homesPerFloor: 11, homes: 64, ...o });

describe('rulebookCodeProgram', () => {
  it('one story: doors at grade, no stair, no elevator', () => {
    expect(rulebookCodeProgram(1, 20)).toEqual({ exitStairs: 0, elevator: false, elevatorCars: 0 });
  });
  it('up to 3 stories and 4 homes a story: one exit stair (IBC 1006.3.3), no elevator', () => {
    expect(rulebookCodeProgram(3, 12)).toEqual({ exitStairs: 1, elevator: false, elevatorCars: 0 });
    expect(rulebookCodeProgram(3, 15)).toEqual({ exitStairs: 2, elevator: false, elevatorCars: 0 });
  });
  it('4 stories and up: two stairs and an elevator, one car per 120 homes', () => {
    expect(rulebookCodeProgram(4, 40)).toEqual({ exitStairs: 2, elevator: true, elevatorCars: 1 });
    expect(rulebookCodeProgram(5, 310)).toEqual({ exitStairs: 2, elevator: true, elevatorCars: 3 });
  });
});

describe('guardedCodeProgram', () => {
  it('takes the engine\'s program where it counted the plan\'s stories and homes a floor', () => {
    expect(guardedCodeProgram(engine({}), 6, 64)).toEqual({ code: { exitStairs: 2, elevator: true, elevatorCars: 1, source: 'engine' }, source: 'engine', finding: null });
  });
  it('1011 21st Ave N: a 6-story bar counted as 1 story gets the rulebook\'s stairs and elevator, and says so', () => {
    const g = guardedCodeProgram(engine({ exitStairs: 0, elevator: false, elevatorCars: 0, stories: 1, homesPerFloor: 64 }), 6, 64)!;
    expect(g.source).toBe('rulebook');
    expect(g.code).toMatchObject({ exitStairs: 2, elevator: true, elevatorCars: 1 });
    expect(g.finding).toBe('The engine\'s code program counted 1 story; the plan draws 6. The plates use 6 and draw 2 exit stairs and an elevator bank of 1 car from the interior rulebook.');
  });
  it('homes a floor that disagree, or a missing stair or elevator, are each a disagreement', () => {
    expect(guardedCodeProgram(engine({ stories: null, homesPerFloor: 64 }), 6, 64)!.finding).toContain('counted 64 homes a floor; the plan\'s 64 homes on 6 stories are 11 a floor');
    expect(guardedCodeProgram(engine({ stories: null, homesPerFloor: null, exitStairs: 0 }), 6, 64)!.finding).toContain('has no exit stair for floors above the first');
    expect(guardedCodeProgram(engine({ stories: null, homesPerFloor: null, elevator: false }), 6, 64)!.finding).toContain('has no elevator at 6 stories');
  });
  it('a one-story building with no stair is the engine\'s program, as it should be', () => {
    expect(guardedCodeProgram(engine({ exitStairs: 0, elevator: false, elevatorCars: 0, stories: 1, homesPerFloor: 12, homes: 12 }), 1, 12)!.source).toBe('engine');
  });
  it('no code program on the plan: the plates keep their own defaults', () => {
    expect(guardedCodeProgram(null, 6, 64)).toBeNull();
  });
});

describe('1023 21st Ave N (553602), a 5-over-1 podium: the engine\'s program describes the building, and is drawn', () => {
  const plan = podium.plan as unknown as SeedFamilyResponse;
  const ring = ringIn3857(podium.parcelGeometry as Polygon | MultiPolygon)!;
  const scene = buildDrawingScene({ parcelId: '553602', schemeId: 'code', elements: seedFamilyPlanToElements(plan, { parcelRing: ring }).elements })!;
  it('takes the engine\'s 2 stairs and 3 cars for 5 residential stories', () => {
    const b = scene.buildings.find(x => x.use === 'apartments')!;
    expect(b.floors.value - b.parkingLevels).toBe(5);
    expect(b.buildingCode).toEqual({ exitStairs: 2, elevator: true, elevatorCars: 3, source: 'engine' });
    const circ = verticalCirculation(scene);
    expect(circ.length).toBeGreaterThan(0);
    for (const c of circ) { expect(c.ok).toBe(true); expect(c.codeFinding).toBeNull(); }
  });
});
