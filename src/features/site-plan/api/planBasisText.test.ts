import { describe, expect, it } from 'vitest';
import { readablePlanBasis } from './planBasisText';

describe('readablePlanBasis: the engine plan basis as a person reads it', () => {
  it('drops a labelled JSON value at the start with its label (1011 21st Ave N, 12-11)', () => {
    expect(readablePlanBasis('plan feedback: {} Achieved 111127 GSF (100.0%) with 2 building(s), 6 stories, 110/108 stalls; clamp parking_land; access connected.'))
      .toBe('Achieved 111,127 GSF (100.0%) with 2 building(s), 6 stories, 110/108 stalls; clamp parking land; access connected.');
  });

  it('inside a sentence takes only the one label word, never the words before it', () => {
    expect(readablePlanBasis('Achieved more homes with steer: {} 2 buildings')).toBe('Achieved more homes with 2 buildings');
    expect(readablePlanBasis('6 stories; plan feedback: {"a":1} access connected.')).toBe('6 stories; access connected.');
  });

  it('drops a bare JSON value and keeps every figure outside one', () => {
    expect(readablePlanBasis('110/108 stalls [] score 0.708')).toBe('110/108 stalls score 0.708');
    expect(readablePlanBasis(null)).toBeNull();
    expect(readablePlanBasis('{}')).toBeNull();
  });
});
