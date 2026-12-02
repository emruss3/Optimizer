import { describe, expect, it } from 'vitest';
import { collectOmHomeMedia, designIdsFromElements } from './omMedia';
import { floorPlanSvg } from './floorPlanSvg';
import { findHome } from '../housing/originalDesigns';

describe('floorPlanSvg', () => {
  it('renders a schematic SVG for a catalogue home', () => {
    const home = findHome('tn-court-cottage-v1')!;
    const svg = floorPlanSvg(home, 0);
    expect(svg).toBeTruthy();
    expect(svg!).toContain('<svg');
    expect(svg!).toContain('Court Cottage');
    expect(svg!).toContain('STREET FACE');
  });
});

describe('collectOmHomeMedia', () => {
  it('builds floor plans and elevations for photoreal catalogue ids', () => {
    const { floorPlans, elevations } = collectOmHomeMedia({
      designIds: ['tn-court-cottage-v1', 'tn-court-cottage-v1', 'unknown-id'],
    });
    expect(floorPlans.length).toBeGreaterThanOrEqual(1);
    expect(floorPlans[0]!.svg).toContain('<svg');
    expect(elevations.some(e => /elevation-front/.test(e.src))).toBe(true);
  });

  it('reads unique design ids from elements', () => {
    expect(designIdsFromElements([
      { properties: { housingDesignId: 'tn-court-cottage-v1' } },
      { properties: { housingDesignId: 'tn-court-cottage-v1' } },
      { properties: { housingDesignId: 'tn-lantern-narrow-v1' } },
      { properties: {} },
    ])).toEqual(['tn-court-cottage-v1', 'tn-lantern-narrow-v1']);
  });
});
