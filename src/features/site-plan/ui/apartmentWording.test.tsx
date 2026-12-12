import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { apartmentLegendRows } from '../../../components/site-planner/apartmentLegend';
import { UNIT_COLORS } from '../../../components/site-planner/unitLayout';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildDrawingScene } from '../scene/buildScene';
import { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import { floorScheduleCheck } from '../render3d/floorSchedule';
import podium from '../render3d/__fixtures__/21st-ave-n-553602-podium.json';
import ponder from '../render3d/__fixtures__/ponder-659461-buildings.json';
import TabulationPanel from './TabulationPanel';
import { ApartmentFitLedger } from './ApartmentFitLedger';

it('keys the 1023 21st Ave N plan to the four scheduled home sizes and the final count', () => {
  const mapped = seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse);
  const buildings = mapped.elements.filter(e => e.type === 'building');
  expect(apartmentLegendRows(buildings)).toEqual([
    ['Studio · 524 sq ft', UNIT_COLORS.studio],
    ['1 Bed · 695 sq ft', UNIT_COLORS['1br']],
    ['2 Bed · 1,097 sq ft', UNIT_COLORS['2br']],
    ['3 Bed · 1,501 sq ft', UNIT_COLORS['3br']],
  ]);
  expect(mapped.basis).toContain('310 homes (987 gross sq ft per home)');
  expect(mapped.basis).not.toMatch(/280 units|960 GSF/);
});

it('omits absent types and weights sizes by the number of homes across buildings', () => {
  const { elements } = seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse);
  const bar = elements.find(e => e.type === 'building')!;
  const buildings = [1, 3].map(count => ({ ...bar, properties: { unitMix: [
    { type: '1br', count, avgSqft: count === 1 ? 620 : 700 },
    { type: 'studio', count: 0, avgSqft: 500 },
  ] } }));
  expect(apartmentLegendRows(buildings)).toEqual([['1 Bed · 680 sq ft', UNIT_COLORS['1br']]]);
  expect(apartmentLegendRows([])).toEqual([]);
});

it.each([undefined, null, 0])('keeps Schedule and legend aligned when a wing reports %s for its size', missing => {
  const { elements } = seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse);
  const bar = elements.find(e => e.type === 'building')!;
  const sized = { ...bar, properties: { unitMix: [
    { type: '1br', count: 2, avgSqft: 700 },
    { type: 'studio', count: 3, avgSqft: 520 },
  ] } };
  const historical = { ...bar, properties: { unitMix: [
    { type: '1br', count: 2, avgSqft: missing },
    { type: 'studio', count: 0 },
    { type: '2br', count: 0 },
  ] } } as unknown as Element; // Exercise a saved payload missing the required avgSqft field.
  for (const wings of [[sized, historical], [historical, sized]]) {
    expect(apartmentLegendRows(wings)).toEqual([
      ['1 Bed', UNIT_COLORS['1br']],
      ['Studio · 520 sq ft', UNIT_COLORS.studio],
    ]);
    const view = render(<TabulationPanel elements={wings} metrics={null} plannerCtx={null} />);
    const rows = [...view.container.querySelectorAll('tbody tr')].map(tr =>
      [tr.children[0]?.textContent, tr.children[1]?.textContent, tr.children[3]?.textContent]);
    expect(rows).toEqual([['Studio', '3', '520'], ['1 Bed', '4', '—'], ['Total', '7', '—']]);
    view.unmount();
  }
});

function floorText(parcelId: string | number, elements: Element[], homes: number) {
  const scene = buildDrawingScene({ parcelId, schemeId: 'test', elements })!;
  const fit = apartmentFitTakeoff(scene, homes)!;
  const view = render(<ApartmentFitLedger fit={fit} schedule={floorScheduleCheck(scene)} />);
  return view.getByTestId('apartment-fit-floor-ledger').textContent;
}

it('names the actual ground-floor rooms in a walk-up without claiming a lobby or elevators', () => {
  const text = floorText(ponder.parcelId, ponder.buildings as unknown as Element[], 101);
  expect(text).toContain('Leasing office');
  expect(text).toContain('Resident amenity');
  expect(text).not.toMatch(/lobby|elevator/i);
});

it('keeps the lobby in the evidence for an elevator building', () => {
  const { elements } = seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse);
  expect(floorText(podium.parcelId, elements, 310)).toContain('Lobby / leasing office');
});
