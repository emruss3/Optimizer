import { describe, expect, it } from 'vitest';
import published from './__fixtures__/unit-program-multifamily.json';
import { DEFAULT_INTERIOR_RULES, interiorRulesFrom, type HomeType } from './interiorRules';
import { templateFits } from '../../features/site-plan/render3d/unitStudy';
import { SERVICE_PROGRAM } from './unitLayout';

describe('one interior rulebook for the site engine and the floor plates', () => {
  it('draws with exactly the rules the engine publishes (fn_unit_program)', () => {
    expect(interiorRulesFrom(published)).toEqual(DEFAULT_INTERIOR_RULES);
    expect(published.back_of_house.rooms).toEqual(SERVICE_PROGRAM);
  });

  it('publishes the room templates\' true minimums, so the engine never counts a home the plates cannot draw', () => {
    for (const type of ['studio', '1br', '2br', '3br'] as HomeType[]) {
      const w = DEFAULT_INTERIOR_RULES.templateMinWidthFt[type], d = DEFAULT_INTERIOR_RULES.templateMinDepthFt[type];
      expect(templateFits(type, w, d + 5), `${type} at its minimum width`).toBe(true);
      expect(templateFits(type, w + 5, d), `${type} at its minimum depth`).toBe(true);
      expect(templateFits(type, w - 0.1, d + 5), `${type} narrower`).toBe(false);
      expect(templateFits(type, w + 5, d - 0.1), `${type} shallower`).toBe(false);
      // a home's window wall is never narrower than its room template
      expect(DEFAULT_INTERIOR_RULES.minFrontageFt[type]).toBeGreaterThanOrEqual(w);
    }
  });

  it('keeps the default for any rule a brief leaves out or gets wrong', () => {
    expect(interiorRulesFrom(null)).toEqual(DEFAULT_INTERIOR_RULES);
    const odd = interiorRulesFrom({ elevator: { min_stories: 'four' }, units: [{ type: '1br', min_frontage_ft: -3 }, { type: '2br', min_frontage_ft: 36 }] });
    expect(odd.elevatorMinStories).toBe(4);
    expect(odd.minFrontageFt['1br']).toBe(24);
    expect(odd.minFrontageFt['2br']).toBe(36);
  });
});
