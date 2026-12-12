import { render, screen, within } from '@testing-library/react';
import type { Polygon, MultiPolygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import podium from '../render3d/__fixtures__/21st-ave-n-553602-podium.json';
import { floorScheduleCheck } from '../render3d/floorSchedule';
import { buildDrawingScene } from '../scene/buildScene';
import TabulationPanel from './TabulationPanel';
import { ringIn3857 } from './parcelRing';

describe('Building summary in Schedule', () => {
  const { elements, metrics } = seedFamilyPlanToElements(podium.plan as unknown as SeedFamilyResponse,
    { parcelRing: ringIn3857(podium.parcelGeometry as Polygon | MultiPolygon)! });
  const scene = buildDrawingScene({ parcelId: '553602', schemeId: 'test', elements })!;
  const floors = floorScheduleCheck(scene)!;

  it('reads the program, drawn garage and floor plans of 1023 21st Ave N', () => {
    render(<TabulationPanel elements={elements} metrics={metrics} plannerCtx={null} scene={scene} floorSchedule={floors} />);
    const summary = screen.getByTestId('building-summary');
    const rows = within(summary).getByRole('table', { name: 'Building summary' }).querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect([...rows[0]!.children].map(c => c.textContent)).toEqual(['Project', '310', '306,033 sq ft', '259,620 sq ft', '85%']);
    expect(summary.textContent).toContain('2 exit stairs · 3 elevator cars');
    expect(summary.textContent).toContain('Type III');
    // The engine reports 748, but the published type sizes sum to 231,677 sq ft over 310 homes.
    expect(podium.plan.metrics.unit_program.avg_net_sf).toBe(748);
    const average = Math.round((65 * 524 + 180 * 695 + 62 * 1097 + 3 * 1501) / 310);
    expect(average).toBe(747);
    expect(screen.getByText('Total').closest('tr')?.children[3]?.textContent).toBe(String(average));
    expect(summary.textContent).toContain(`${average} sq ft average net in the unit mix`);
    expect(summary.textContent).toContain('Pool deck · 1,800 sq ft');
    expect(screen.getByTestId('tab-coverage').textContent).toBe('Coverage 59.6%');
    expect(screen.queryByText(/Corridor-only ratio/)).toBeNull();
    expect(screen.getByText('$3.06')).toBeTruthy(); // studio monthly rent of $1,602 over 524 sq ft
    const ratios = within(summary).getByRole('table', { name: 'Parking ratios' });
    expect([...ratios.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent))).toEqual([
      ['Provided', '353', '1.14', '1.13'], ['Required by code', '0', '0.00', '0.00'], ['Market target', '389', '1.25', '1.24'],
    ]);
    expect(summary.textContent).toMatch(/P1 \d+ stalls · B1 \d+ stalls · \d+ sq ft per stall/);
    expect(summary.textContent).toContain('299 drawn for 310 planned homes');
    const floorRows = summary.querySelectorAll('table[aria-label="Homes drawn by floor"] tbody tr');
    expect(floorRows).toHaveLength(5);
    for (const row of floorRows) {
      const [studio, one, two, three, total] = [...row.children].slice(1).map(c => Number(c.textContent));
      expect(studio! + one! + two! + three!).toBe(total);
    }
  });

  it('counts joined bars as one building and labels project net area split across buildings as estimates', () => {
    const bar = elements.find(b => b.properties.use === 'residential')!;
    const bars = [0, 0, 1].map((group, i) => ({
      ...bar, name: 'Wing ' + (i + 1), id: 'bar-' + i, properties: {
        ...bar.properties, planUnits: 10, engineStructureGroup: group, engineGrossSqFt: 10000, nonunitSf: 0,
        unitMix: [{ type: '1br', count: 10, avgSqft: 800 }],
      },
    }));
    const counts: NonNullable<typeof metrics> = {
      siteCoveragePct: 30, achievedFAR: 1, parkingRatio: 25 / 30, openSpacePct: 20,
      zoningCompliant: true, violations: [], warnings: [],
      totalUnits: 30, totalBuiltSF: 30000, apartmentProgram: { netSqFt: 24000, efficiency: .8, netSqFtByType: { '1br': 800 }, monthlyRentPerSqFt: {} },
      stallsDrawn: 25, stallsFitted: 18, stallsEligibleSurface: 16, stallsRequired: 12,
    };
    render(<TabulationPanel elements={bars} metrics={counts} plannerCtx={null} />);
    const rows = screen.getByRole('table', { name: 'Building summary' }).querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect([...rows[1]!.children].map(c => c.textContent)).toEqual(['Wing 1 + Wing 2', '20', '20,000 sq ft', '16,000 sq ft', '80%']);
    expect(rows[2]!.textContent).toContain('8,000 sq ft');
    expect(screen.getByText(/Building estimates/)).toBeTruthy();
    const screening = screen.getByTestId('tab-stalls-line');
    expect(screening.textContent).toContain('16 meet the modeled surface screen');
    expect(screening.closest('details')?.open).toBe(false);
  });

  it('preserves reported project totals but withholds guesses when a building lacks gross area or homes', () => {
    const bar = elements.find(b => b.properties.use === 'residential')!;
    const legacy = { ...bar, id: 'legacy', properties: {
      ...bar.properties, engineStructureGroup: 1, planUnits: undefined, engineGrossSqFt: undefined,
      engineElevatorCars: NaN, engineExitStairs: Infinity,
    } };
    render(<TabulationPanel elements={[bar, legacy]} metrics={metrics} plannerCtx={null} />);
    const summary = screen.getByTestId('building-summary');
    const rows = within(summary).getByRole('table', { name: 'Building summary' }).querySelectorAll('tbody tr');
    expect(rows[0]!.textContent).toContain('259,620 sq ft');
    expect([...rows[1]!.children].slice(-2).map(c => c.textContent)).toEqual(['—', '—']);
    expect([...rows[2]!.children].slice(1).map(c => c.textContent)).toEqual(['—', '—', '—', '—']);
    expect(within(summary).getByRole('table', { name: 'Parking ratios' }).querySelector('tbody td:last-child')?.textContent).toBe('—');
    expect(summary.textContent).not.toMatch(/NaN|Infinity|∞|Building estimates/);
  });

  it('withholds the project parking ratios if only the garage is counted and retains the market target basis', () => {
    const building = elements.find(e => e.properties.use === 'residential')!;
    const garage = { ...building, id: 'garage', type: 'parking' as const, properties: { structured: true, stalls: 59 } };
    const surface = { ...garage, id: 'surface', properties: {} };
    const partial = {
      totalUnits: 310, totalBuiltSF: 306033, stallsStructured: 59, stallsReported: 154,
      parkingMarketTarget: 108, engineParking: { ratioHomes: 72, ratio: null, unitProgramStalls: null },
    } as NonNullable<typeof metrics>;
    render(<TabulationPanel elements={[building, garage, surface]} metrics={partial} plannerCtx={null} />);
    const summary = screen.getByTestId('building-summary');
    const row = within(summary).getByRole('table', { name: 'Parking ratios' }).querySelector('tbody tr')!;
    expect([...row.children].map(c => c.textContent)).toEqual(['Provided', '—', '—', '—']);
    expect(summary.textContent).toContain('The target was set for 72 homes. These ratios use the current 310 homes.');
  });

  it('withholds the average if a unit type uses a fallback size or the mix is incomplete', () => {
    const program = metrics!.apartmentProgram!;
    const partial = { ...metrics!, apartmentProgram: { ...program, netSqFtByType: { ...program.netSqFtByType, studio: 0 } } };
    const { rerender } = render(<TabulationPanel elements={elements} metrics={partial} plannerCtx={null} />);
    expect(screen.getByTestId('building-summary').textContent).toContain('— average net in the unit mix');
    rerender(<TabulationPanel elements={elements} metrics={{ ...metrics!, totalUnits: 311 }} plannerCtx={null} />);
    expect(screen.getByTestId('building-summary').textContent).toContain('— average net in the unit mix');
  });

  it('keeps the program area separate from the unit mix and never invents missing net or parking', () => {
    render(<TabulationPanel elements={elements} metrics={{ totalBuiltSF: 306033, totalUnits: 310 } as NonNullable<typeof metrics>} plannerCtx={null} />);
    const summary = screen.getByTestId('building-summary');
    const rows = within(summary).getByRole('table', { name: 'Building summary' }).querySelectorAll('tbody tr');
    expect([...rows[0]!.children].slice(-2).map(c => c.textContent)).toEqual(['—', '—']);
    expect(within(summary).getByRole('table', { name: 'Parking ratios' }).textContent).not.toContain('0.00');
  });
});
