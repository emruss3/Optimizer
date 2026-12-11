/** Site audit 12-10, NUM-10a: one acreage per name, and density that says its basis. */
import { describe, expect, it } from 'vitest';
import { densityText, grossAcresText, grossAndNetDensity, siteAcres } from './siteAcres';
import { sfV1ToElements, sfV1SummaryLine, type SfV1Response } from './sfV1Plan';
import heiman from './__fixtures__/heiman-550510.json';

describe('the site acreage record', () => {
  // 2400 W Heiman St (fid 550510): 13.18 ac mapped, 2.15 ac held for flood, 10.99 ac planned, 43 lots
  const held = siteAcres({ deeded: 13.2, mapped: 13.18, planning: 10.99, held: 2.15 });

  it('names the gross site', () => {
    expect(grossAcresText(held)).toBe('13.18 ac mapped');
    expect(grossAcresText(siteAcres({ deeded: 2.9 }))).toBe('2.90 ac deeded');
    expect(grossAcresText(siteAcres({}))).toBeNull();
  });

  it('states density on the gross site and on the land planned, each with its acreage', () => {
    expect(densityText(43, held, 3.91)).toBe('3.26 du/ac on 13.18 ac gross; 3.91 on 10.99 ac net');
    expect(grossAndNetDensity(43, held, 3.91)).toEqual({ gross: 3.26, net: 3.91 });
    // the engine's figure is the net one; without it the net is the lots over the planned acres
    expect(densityText(43, held)).toBe('3.26 du/ac on 13.18 ac gross; 3.91 on 10.99 ac net');
  });

  it('gives one density when no land is held out: the engine\'s own', () => {
    const whole = siteAcres({ mapped: 10.76, planning: 10.74, held: 0 });
    expect(densityText(35, whole, 3.26)).toBe('3.26 du/ac gross');
    expect(grossAndNetDensity(35, whole, 3.26)).toBeNull();
    expect(densityText(58, siteAcres({ mapped: 3.92 }))).toBe('14.80 du/ac on 3.92 ac gross');
    expect(densityText(0, whole, 3.26)).toBeNull();
  });

  it('reads the Heiman plan as the engine returned it, and the summary line no longer calls the net figure gross', () => {
    const s = sfV1ToElements(heiman.plan as unknown as SfV1Response, {}).summary;
    expect(s.lots).toBe(43);
    expect(s.siteAcres).toBe(10.99);
    expect(s.heldAcres).toBe(2.15);
    expect(s.densityDuAc).toBe(3.91);
    expect(densityText(s.lots, siteAcres({ mapped: 13.18, planning: s.siteAcres, held: s.heldAcres }), s.densityDuAc))
      .toBe('3.26 du/ac on 13.18 ac gross; 3.91 on 10.99 ac net');
    expect(sfV1SummaryLine(s)).toContain('3.91 du/ac on 10.99 ac net of held land');
    expect(sfV1SummaryLine(s)).not.toContain('du/ac gross');
  });
});
