import { describe, expect, it } from 'vitest';
import { planBasisForParking, planBasisSummaryParts, readablePlanBasis } from './planBasisText';

describe('readablePlanBasis: the engine plan basis as a person reads it', () => {
  it('drops a labelled JSON value at the start with its label (1011 21st Ave N, 12-11)', () => {
    expect(readablePlanBasis('plan feedback: {} Achieved 111127 GSF (100.0%) with 2 building(s), 6 stories, 110/108 stalls; clamp parking_land; access connected.'))
      .toBe('Achieved 111,127 GSF with 2 building(s), 6 stories, 110/108 stalls; clamp parking land; access connected.');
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

  it('drops only the engine\'s unnamed capture after "Achieved N GSF", not other percentages', () => {
    expect(readablePlanBasis('Achieved 52000 GSF (87.5%) with 1 building(s); coverage 40%')).toBe('Achieved 52,000 GSF with 1 building(s); coverage 40%');
  });
});

describe('planBasisForParking: where the code requires no parking (1011 21st Ave N, 12-11, round 3)', () => {
  const text = 'Achieved 111,127 GSF with 2 building(s), 6 stories, 110/108 stalls; clamp parking land; access connected.';
  // the stall figures go (NUM-9: one parking record); the parking-land clamp is said in words as the limit it is: a
  // multifamily plan is parked (owner, 2026-12-11), so its surface lot's land limits the homes
  it('drops the engine\'s stall figures and says its parking-land clamp limits the homes', () => {
    expect(planBasisForParking(text, true)).toBe('Achieved 111,127 GSF with 2 building(s), 6 stories; the engine trimmed the building area to leave land for its '
      + 'surface lot, which limits the homes here; access connected.');
    expect(planBasisForParking('Achieved 9,000 GSF with 1 building(s), 3 stories, 12/10 stalls; clamp parking_land.', true)).toBe('Achieved 9,000 GSF with 1 '
      + 'building(s), 3 stories; the engine trimmed the building area to leave land for its surface lot, which limits the homes here.');
  });
  it('leaves the text as it is where the code requires parking', () => {
    expect(planBasisForParking(text, false)).toBe(text);
    expect(planBasisForParking(null, true)).toBeNull();
  });
  it('states one capture in the summary: the plan against its one maximum', () => {
    const parts = planBasisSummaryParts({
      basis: text + ' · score 0.708', contextLabel: 'context applied', noParkingRequired: true,
      capture: { denominatorGsf: 240240, label: 'floor-area ceiling', pct: 46.26, comparison: { gsf: 113150, label: 'surface-parking bound', pct: 98.2, why: 'this plan parks on a surface lot', limits: true } },
    });
    expect(parts).toEqual([
      'Achieved 111,127 GSF with 2 building(s), 6 stories; the engine trimmed the building area to leave land for its surface lot, which limits the homes '
        + 'here; access connected. · score 0.708', 'context applied',
      '240,240 GSF floor-area ceiling with parking in a garage', '46% capture', 'surface-parking bound 113,150 GSF, this plan\'s limit: this plan parks on a surface lot',
    ]);
    expect(parts.join(' · ').match(/\d+(?:\.\d+)?%/g)).toEqual(['46%']);
  });
});

describe('plan-basis homes after the final unit mix', () => {
  it('updates saved estimates and preserves the unrelated parking and access evidence', () => {
    const saved = 'Podium · 409 units @ ~960 GSF · 390/410 stalls · access connected';
    const metrics = { totalUnits: 454, totalBuiltSF: 454000 };
    const result = readablePlanBasis(saved, metrics);
    expect(result).toBe('Podium · 454 homes (1,000 gross sq ft per home) · 390/410 stalls · access connected');
    expect(readablePlanBasis(result, metrics)).toBe(result);
    expect(readablePlanBasis(saved, null)).toBe(saved);
    expect(readablePlanBasis(result, { totalUnits: 455, totalBuiltSF: 500500 }))
      .toBe('Podium · 455 homes (1,100 gross sq ft per home) · 390/410 stalls · access connected');
    expect(readablePlanBasis(result, { totalUnits: 0, totalBuiltSF: 0 }))
      .toBe('Podium · 0 homes · 390/410 stalls · access connected');
  });

  it('corrects a legacy GSF/unit estimate without inventing a size or altering the district limit', () => {
    expect(readablePlanBasis('12 units @ 1518 GSF/unit · district limit 14 units', { totalUnits: 13, totalBuiltSF: 0 }))
      .toBe('13 homes · district limit 14 units');
  });
});
