/** Heated area measured from the released 3D models (owner, 12-08: "Measure from 3D"). */
import { describe, expect, it } from 'vitest';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import { measuredHeatedSf } from './measuredArea';
import { portfolioMeasurement } from './portfolioMeasurement';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

describe('heated area measured from each released home model', () => {
  it('has a measurement for every current Middle Tennessee model, taken from that exact file', () => {
    // a new model release must be measured again: npx vite-node scripts/housing/measure-home-areas.ts
    for (const h of PORTFOLIO_PLACEMENT_DESIGNS) {
      expect(measuredHeatedSf(h), h.name).toBeGreaterThan(1000);
    }
  });

  it('does not use a measurement taken from a different file', () => {
    const h = PORTFOLIO_PLACEMENT_DESIGNS[0]!;
    expect(measuredHeatedSf({ ...h, exteriorAsset: { ...h.exteriorAsset!, sha256: '0'.repeat(64) } })).toBeNull();
  });

  it('measures both coordinated estates from their own released mesh', () => {
    const area = (name: string) => measuredHeatedSf(PORTFOLIO_PLACEMENT_DESIGNS.find(h => h.name === name)!)!;
    expect(area('Belmont Terrace')).toBe(4682.84);
    const warwick=PORTFOLIO_PLACEMENT_DESIGNS.find(h => h.name==='Warwick Tudor')!;
    expect(area('Warwick Tudor')).toBe(portfolioMeasurement(warwick)?.conditionedSf);
    expect(area('Warwick Tudor')).toBeCloseTo(4086.7,0);
    expect(measuredHeatedSf(findAuthoredHome(warwick.id,'7')!)).toBe(5391.58);
  });
});
