import { describe, expect, it } from 'vitest';
import {
  exitAccessTravelLimits,
  measureCorridorExitTravel,
  sprinklerForApartmentHomes,
} from './apartmentExitTravel';

describe('exitAccessTravelLimits (IBC 2024 Table 1017.2 / 1020.4)', () => {
  it('uses 250 ft travel and 50 ft dead end for sprinklered Group R', () => {
    expect(exitAccessTravelLimits('13')).toMatchObject({ exitTravelFt: 250, deadEndFt: 50 });
    expect(exitAccessTravelLimits('13R')).toMatchObject({ exitTravelFt: 250, deadEndFt: 50 });
  });
  it('uses 200 ft travel and 20 ft dead end when unsprinklered', () => {
    expect(exitAccessTravelLimits('none')).toMatchObject({ exitTravelFt: 200, deadEndFt: 20 });
  });
  it('treats R-2 with three or more dwellings as sprinklered (IBC 903.2.8)', () => {
    expect(sprinklerForApartmentHomes(3)).toBe('13');
    expect(sprinklerForApartmentHomes(2)).toBe('none');
  });
  it('is not the 125 ft single-exit path limit in apartmentCore.ts', () => {
    expect(exitAccessTravelLimits('13').exitTravelFt).not.toBe(125);
  });
});

describe('measureCorridorExitTravel', () => {
  const limits = exitAccessTravelLimits('13');

  it('reports worst travel under 250 ft on a short hall with end stairs', () => {
    const hall = [[[0, 0], [400, 0]] as const];
    const measured = measureCorridorExitTravel({
      corridors: hall,
      unitDoors: [[50, 3], [200, 3], [350, 3]],
      stairApproaches: [[10, 0], [390, 0]],
      limits,
    });
    expect(measured).not.toBeNull();
    expect(measured!.worstTravelFt!).toBeLessThanOrEqual(250);
    expect(measured!.withinTravel).toBe(true);
  });

  it('flags a 896 ft stair separation when the middle door is past 250 ft', () => {
    // Audit finding on 553602: two stairs ~896 ft apart, middle homes ~448 ft out.
    const hall = [[[0, 0], [896, 0]] as const];
    const measured = measureCorridorExitTravel({
      corridors: hall,
      unitDoors: [[448, 3]],
      stairApproaches: [[0, 0], [896, 0]],
      limits,
    });
    expect(measured!.worstTravelFt!).toBeGreaterThan(250);
    expect(measured!.withinTravel).toBe(false);
    expect(measured!.stairsSuggested).toBeGreaterThanOrEqual(3);
  });

  it('measures travel across a multi-corridor U network', () => {
    const corridors = [
      [[0, 0], [300, 0]] as const,
      [[300, 0], [300, 200]] as const,
      [[300, 200], [0, 200]] as const,
    ];
    const measured = measureCorridorExitTravel({
      corridors,
      unitDoors: [[150, 3], [303, 100], [150, 197]],
      stairApproaches: [[5, 0], [5, 200]],
      limits,
    });
    expect(measured!.connectedDoors).toBe(3);
    expect(measured!.worstTravelFt).toBeGreaterThan(100);
  });

  it('joins a U spine T-junction so arm-end stairs serve the spine', () => {
    // Spine full height; arms meet mid-span (not at spine endpoints).
    const corridors = [
      [[0, 0], [0, 400]] as const,
      [[0, 40], [300, 40]] as const,
      [[0, 360], [300, 360]] as const,
    ];
    const measured = measureCorridorExitTravel({
      corridors,
      unitDoors: [[3, 200], [150, 40], [290, 40]],
      stairApproaches: [[5, 40], [5, 360], [295, 40], [295, 360]],
      limits,
    });
    expect(measured!.connectedDoors).toBe(3);
    expect(measured!.stairCount).toBe(4);
    expect(measured!.worstTravelFt!).toBeLessThanOrEqual(250);
    expect(measured!.withinTravel).toBe(true);
  });
});
