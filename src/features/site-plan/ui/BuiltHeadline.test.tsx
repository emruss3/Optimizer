import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import type { Element, SiteMetrics } from '../../../engine/types';
import { BuiltHeadline, builtSummary, compositionWords, parkingWords, physicalBuildingCount } from './BuiltHeadline';

const meta = { createdAt: 't', updatedAt: 't', source: 'ai-generated' as const };
const square = { type: 'Polygon' as const, coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] };

// 2600 W Heiman (RM40): the seed's connected S-form bar, the server's mix, a rear field
const building: Element = {
  id: 'mfgen-bldg-1', type: 'building', name: 'Apartments · 5 stories · 76 units', geometry: square,
  properties: {
    floors: 5, stories: 5, areaSqFt: 26719, use: 'residential', compositionNote: 'bars_connected_S_form',
    unitMix: [
      { type: 'studio', count: 8, avgSqft: 550 }, { type: '1br', count: 30, avgSqft: 700 },
      { type: '2br', count: 26, avgSqft: 1100 }, { type: '3br', count: 12, avgSqft: 1600 },
    ],
  },
  metadata: meta,
} as Element;
const parking: Element = {
  id: 'mfgen-park-1', type: 'parking', name: 'Parking · ~25 stalls', geometry: square,
  properties: { stalls: 25, parkingSpaces: 25 }, metadata: meta,
} as Element;
const metrics = {
  totalBuiltSF: 133595, siteCoveragePct: 0, achievedFAR: 0, parkingRatio: 1.55, openSpacePct: 0,
  stallsProvided: 118, stallsRequired: 132, totalUnits: 76, zoningCompliant: true, violations: [], warnings: [],
  parkingStrategy: 'rear_field_perp',
} as SiteMetrics;

describe('builtSummary — what is being built, in one sentence', () => {
  it('reads the plan: units, building, stories, GSF, stalls per unit, composition, parking, mix', () => {
    const s = builtSummary(metrics, [building, parking]);
    expect(s).not.toBeNull();
    expect(s!.headline).toBe('76 apartments in one 5-story building · 133,595 GSF · 118 stalls (1.55 per home)');
    expect(s!.detail).toBe('One connected S-form bar with a parking field behind it · 8 studios, 30 one-beds, 26 two-beds, 12 three-beds');
    expect(s!.stories).toBe(5);
    expect(s!.mix.map(m => m.count)).toEqual([8, 30, 26, 12]);
  });

  it('falls back to the mix for the unit count and leaves out what the engine did not report', () => {
    const s = builtSummary({ ...metrics, totalUnits: undefined, totalBuiltSF: 0, stallsProvided: undefined, parkingStrategy: undefined } as SiteMetrics, [building]);
    expect(s!.units).toBe(76);
    expect(s!.headline).toBe('76 apartments in one 5-story building');
    expect(s!.detail).toBe('One connected S-form bar · 8 studios, 30 one-beds, 26 two-beds, 12 three-beds');
  });

  it('calls townhome rows townhomes and several buildings by their count', () => {
    const th = (id: string, dx = 0) => ({
      ...building, id, geometry: { type: 'Polygon', coordinates: [square.coordinates[0]!.map(([x, y]) => [x! + dx, y!])] }, properties: { ...building.properties, floors: 3, stories: 3, compositionNote: undefined, unitMix: [{ type: 'townhome', count: 6, avgSqft: 1500 }] },
    }) as Element;
    const s = builtSummary({ ...metrics, totalUnits: 12, parkingStrategy: undefined, parkingRegime: 'tuck_under' } as SiteMetrics, [th('a'), th('b', 30)]);
    expect(s!.headline).toBe('12 townhomes in two 3-story buildings · 133,595 GSF · 118 stalls (9.83 per home)');
    expect(s!.detail).toBe('Two buildings with parking tucked under it · 12 townhomes');
  });

  it('is null with nothing built, and for the single-family house seed', () => {
    expect(builtSummary(metrics, [parking])).toBeNull();
    const house = { ...building, id: 'sf-house', name: 'House · 1,236 sf', properties: { ...building.properties, floors: 1, stories: 1, unitMix: [{ type: 'townhome', count: 1, avgSqft: 1236 }] } } as Element;
    expect(builtSummary(metrics, [house])).toBeNull();
    // the townhome engine's homes (th_v3): footprints, no unit mix — the layout panel carries them
    const th = { ...building, id: 'thv3-home-1', name: 'Townhome 1', properties: { floors: 3, stories: 3, use: 'residential', townhome: true, townhomeEngine: 'th_v3' } } as Element;
    expect(builtSummary(metrics, [th])).toBeNull();
  });

  it('puts the generator notes into words', () => {
    expect(compositionWords('bars_connected_C_form', 1)).toBe('one connected C-form bar');
    expect(compositionWords('single_connected_structure', 1)).toBe('one connected building');
    expect(compositionWords(null, 3)).toBe('three buildings');
    expect(parkingWords({ parkingStrategy: 'side_rows' } as SiteMetrics, 40)).toBe('parking rows beside it');
    expect(parkingWords(null, 40)).toBe('surface parking');
    expect(parkingWords(null, 0)).toBe('');
  });
});

describe('<BuiltHeadline>', () => {
  it('renders the sentence above the plan', () => {
    render(<BuiltHeadline metrics={metrics} elements={[building, parking]} />);
    expect(screen.getByTestId('built-headline-title').textContent).toContain('76 apartments in one 5-story building');
    expect(screen.getByTestId('built-headline-detail').textContent).toContain('8 studios');
  });

  it('renders nothing without a building', () => {
    const { container } = render(<BuiltHeadline metrics={metrics} elements={[]} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('builtSummary — the legacy lot generator\'s pads are lots, not apartments (the scope\'s P0.3, 2026-11-09)', () => {
  it('returns null for gen-bldg- pads so the strip\'s provisional lot count is the summary', () => {
    const pads = [1, 2, 3].map(i => ({
      id: `gen-bldg-${i}`, type: 'building', name: `Building ${i}`, geometry: square,
      properties: { areaSqFt: 1400, floors: 1, use: 'residential' },
      metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
    })) as unknown as Element[];
    expect(builtSummary({ totalUnits: 3 } as unknown as SiteMetrics, pads)).toBeNull();
  });
});

describe('the sentence and the schedule count the same homes (1710 Meharry Blvd 11-12; 535 Main St 11-26)', () => {
  it('names homes the mix gives no type instead of adding them to the largest type', () => {
    const short: Element = { ...building, id: 'mfgen-bldg-9', properties: { ...building.properties, unitMix: [
      { type: 'studio', count: 3, avgSqft: 550 }, { type: '1br', count: 12, avgSqft: 700 },
      { type: '2br', count: 10, avgSqft: 1100 }, { type: '3br', count: 4, avgSqft: 1600 },
    ] } } as Element;
    const s = builtSummary({ totalUnits: 30, totalBuiltSF: 54244 } as SiteMetrics, [short]);
    expect(s?.headline).toMatch(/^30 apartments/);
    expect(s?.detail).toContain('3 studios, 12 one-beds, 10 two-beds, 4 three-beds');
    expect(s?.detail).toContain('1 home without a type in the unit mix (the mix lists 29 of 30)');
    expect(s?.unitResidual).toBe(1);
    // with the counts in agreement nothing is added
    const agree = builtSummary({ totalUnits: 29, totalBuiltSF: 54244 } as SiteMetrics, [short]);
    expect(agree?.detail).not.toMatch(/without a type/);
    expect(agree?.unitResidual).toBe(0);
  });

  it('535 Main St: 131 in the headline over a mix of 129 shows the 2 untyped homes', () => {
    const main: Element = { ...building, id: 'mfgen-bldg-1', properties: { ...building.properties, unitMix: [
      { type: 'studio', count: 13, avgSqft: 550 }, { type: '1br', count: 52, avgSqft: 700 },
      { type: '2br', count: 45, avgSqft: 1100 }, { type: '3br', count: 19, avgSqft: 1600 },
    ] } } as Element;
    const s = builtSummary({ totalUnits: 131, totalBuiltSF: 150000 } as SiteMetrics, [main]);
    expect(s?.headline).toMatch(/^131 apartments/);
    expect(s?.mix.map(m => m.count)).toEqual([13, 52, 45, 19]);
    expect(s?.detail).toContain('2 homes without a type in the unit mix (the mix lists 129 of 131)');
  });
});

describe('a wrap\'s wings are one building (2700 Charlotte Ave, 12-03: "This is one building, not 4")', () => {
  const ring = (x0: number, y0: number, x1: number, y1: number) => ({ type: 'Polygon' as const, coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
  const wing = (id: string, g: ReturnType<typeof ring>) => ({ ...building, id, geometry: g, properties: { ...building.properties, floors: 7, stories: 7, compositionNote: undefined } }) as Element;
  // four 20 m wings around a 60 x 60 m garage, meeting at the corners
  const wings = [wing('n', ring(0, 60, 80, 80)), wing('s', ring(0, 0, 80, 20)), wing('w', ring(0, 20, 20, 60)), wing('e', ring(60.5, 20, 80, 60))];

  it('counts touching wings once and separate buildings apart', () => {
    expect(physicalBuildingCount(wings)).toBe(1);
    expect(physicalBuildingCount([wing('a', ring(0, 0, 20, 20)), wing('b', ring(40, 0, 60, 20))])).toBe(2);
    // a wing whose corner sits inside another's footprint, with no shared vertex
    expect(physicalBuildingCount([wing('a', ring(0, 0, 20, 20)), wing('b', ring(10, 10, 40, 15))])).toBe(1);
  });

  it('says one building in the headline and the composition', () => {
    const s = builtSummary({ ...metrics, totalUnits: 213, parkingStrategy: undefined } as SiteMetrics, wings);
    expect(s!.headline.startsWith('213 apartments in one 7-story building')).toBe(true);
    expect(s!.buildings).toBe(1);
    expect(s!.detail.startsWith('One building')).toBe(true);
  });
});
