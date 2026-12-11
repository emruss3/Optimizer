import { describe, it, expect } from 'vitest';
import { garageLevelCounts, garageLevelNames, garageLevelsText } from './garageLevels';
import { exhibitSchedule } from '../api/exhibitSchedule';
import { firstParkingLevelId, type StackParking } from '../render3d/buildingStack';

describe('one garage level list for the stack, the section and Code Compliance (audit 12-10, 1023 21st Ave N)', () => {
  it('reads the level below grade with the one on grade', () => {
    const c = garageLevelCounts({ levels: 1, belowGradeLevels: 1 });
    expect(c).toEqual({ aboveGrade: 1, belowGrade: 1 });
    expect(garageLevelNames(c)).toEqual(['B1', 'P1']);
    expect(garageLevelsText(c)).toBe('2 parking levels (1 below grade)');
  });

  it('a garage with no level below grade reads as before', () => {
    expect(garageLevelCounts({ levels: 2 })).toEqual({ aboveGrade: 2, belowGrade: 0 });
    expect(garageLevelCounts({})).toEqual({ aboveGrade: 1, belowGrade: 0 });
    expect(garageLevelsText({ aboveGrade: 1, belowGrade: 0 })).toBe('1 parking level');
  });

  it('the Code Compliance program line counts the level below grade', () => {
    const program = (below: number | null) => exhibitSchedule({ garageLevels: 1, garageLevelsBelow: below, residentialLevels: 5 } as Parameters<typeof exhibitSchedule>[0])
      .find(r => r.label === 'Program')?.value;
    expect(program(1)).toBe('2 parking levels (1 below grade) + 5 residential');
    expect(program(null)).toBe('1 parking level + 5 residential');
  });

  it('"Garage levels" opens the stack on the first parking level at grade, not the one below it', () => {
    const garages = [{ facility: { levels: [{ id: 'g-LB1', index: -1 }, { id: 'g-L1', index: 1 }, { id: 'g-L2', index: 2 }] } }] as unknown as StackParking['garages'];
    expect(firstParkingLevelId({ garages })).toBe('g-L1');
    expect(firstParkingLevelId({ garages: [] })).toBeNull();
  });
});
