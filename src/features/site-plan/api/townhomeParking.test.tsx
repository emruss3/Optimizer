import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Element, SiteMetrics } from '../../../engine/types';
import { authoredHomeRevision } from '../scene/homeRenderIdentity';
import { findHome } from '../housing/originalDesigns';
import { forSaleCase, forSaleSpecs } from '../finance/ForSaleFinancials';
import { HEIMAN_FIN, HEIMAN_SRC } from '../finance/__fixtures__/heimanForSale';
import ResultsPanel from '../ui/ResultsPanel';
import { parkingCounts } from '../ui/parkingCounts';
import { complianceFindings } from './complianceSummary';
import { planChecks } from './planChecks';
import { thV3ToElements, type ThV3Response } from './thV3Plan';
import { townhomeMetrics, townhomeParking } from './townhomeParking';

const store = JSON.parse(readFileSync(resolve('scripts/visual-battery/fixtures/mock_store.json'), 'utf8'));
const capture: ThV3Response = store['rpc:fn_generate_th_site_plan_v3_app:667574:'];
const mapped = thV3ToElements(capture);
function results({ elements, summary }: typeof mapped, saved: SiteMetrics | null = null) {
  const parking = townhomeParking(elements, summary, saved)!;
  const metrics = townhomeMetrics(summary, parking, saved);
  render(<ResultsPanel metrics={metrics} townhomeParking={parking} detailed={null} isGenerating={false} violations={[]} />);
  const finding = complianceFindings({
    contextState: 'standards-direct', checks: planChecks({}), violations: [], actionableFlags: 0, rejected: 0,
    openItems: [], parking: parkingCounts(metrics), townhomeParking: parking, routeUnresolved: false,
    hasTopo: false, planDrawn: true,
  }).find(f => f.key === 'parking')!;
  return { parking, metrics, finding };
}

describe('LIVE-5 townhome parking', () => {
  it('2622 W Heiman counts six guest stalls once and no invented private stalls for the 32 pads', () => {
    const { parking, metrics, finding } = results(mapped);
    expect(parking).toMatchObject({ homes: 32, garagesKnown: 0, guestStalls: 6, provided: 6, ratio: 6 / 32, required: null, complete: false });
    expect(metrics.parkingRatio).toBe(6 / 32);
    expect(metrics.stallsProvided).toBeUndefined();
    expect(screen.getByTestId('results-stalls')).toHaveTextContent('At least 6');
    expect(screen.getByTestId('results-parking-ratio')).toHaveTextContent('0.19 counted per home');
    expect(screen.getByTestId('results-parking-basis')).toHaveTextContent('6 guest · Garage count missing for 32 homes');
    expect(screen.getByTestId('results-built-sf')).toHaveTextContent('76,800');
    expect(mapped.summary.basisLine).toContain('three stories assumed for the gross zoning envelope');
    expect(screen.getByText('Gross zoning envelope (SF)')).toBeTruthy();
    expect(screen.getByTestId('results-heated-sf')).toHaveTextContent('Not available');
    expect(finding.status).toBe('not-verified');
    expect(finding.finding).toContain('At least 6 stalls · 0.19 counted per home · 6 guest · Garage count missing for 32 homes');
    expect(finding.finding).not.toMatch(/8 required|No parking counted/);
  });

  it('keeps the 32-home zoning envelope separate from heated area in the selected sale case', () => {
    const parking = townhomeParking(mapped.elements, mapped.summary, null)!;
    const metrics = townhomeMetrics(mapped.summary, parking);
    const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 32, 'th');
    // Use an explicit case edit and then a mixed, phased price on the same plan.
    const values = forSaleCase(specs, { home_sf: 2064 }).values;
    const panel = (v: typeof values) => <ResultsPanel metrics={metrics} townhomeParking={parking} townhomeValues={v}
      isGenerating={false} detailed={null} violations={[]} />;
    const view = render(<ResultsPanel metrics={metrics} townhomeParking={parking} townhomeAreaPending
      isGenerating={false} detailed={null} violations={[]} />);
    expect(screen.getByTestId('results-heated-sf')).toHaveTextContent('Loading');
    expect(screen.getByTestId('results-built-sf')).toHaveTextContent('76,800');
    view.rerender(panel(values));
    expect(screen.getByTestId('results-built-sf')).toHaveTextContent('76,800');
    expect(screen.getByTestId('results-heated-sf')).toHaveTextContent('66,048');
    expect(screen.getByTestId('results-built-basis')).toHaveTextContent('32 homes averaging 2,064 heated sq ft');
    const phase = { label: 'First', homes: 10, heatedSf: 1801, price: 400000, verticalPsf: 165, startMonth: 1,
      buildMonths: 8, startsPerMonth: 2, closesPerMonth: 2, closingLag: 1 };
    const phases = [phase, { ...phase, label: 'Second', homes: 22, heatedSf: 2100 }];
    view.rerender(panel(forSaleCase(specs, { phases }).values));
    expect(screen.getByTestId('results-heated-sf')).toHaveTextContent('64,210');
    expect(screen.getByTestId('results-built-sf')).toHaveTextContent('76,800');
    view.rerender(panel({ ...values, homes: 31 }));
    expect(screen.getByTestId('results-heated-sf')).toHaveTextContent('Not available');
  });

  it('withholds a disputed guest total on a saved drawing and counts garages once', () => {
    const pockets = mapped.elements.filter(e => e.id.startsWith('thv3-guest-'));
    const elements = mapped.elements.map(e => e.type === 'building'
      ? { ...e, properties: { ...e.properties, garageStalls: 2 } } : e);
    const { parking, finding, metrics } = results({ elements, summary: { ...mapped.summary, guestStalls: 80 } });
    expect(parking).toMatchObject({ provided: 64, guestStalls: null, guestConflict: true, complete: false });
    expect(finding.finding).toContain('Check conflicting guest counts');
    expect(metrics.stallsProvided).toBeUndefined();
    expect(townhomeParking(elements, { ...mapped.summary, guestStalls: 0 }, null)?.guestConflict).toBe(true);
    expect(townhomeParking([...elements, pockets[0]!], mapped.summary, null)?.guestConflict).toBe(true);
    const partial = elements.filter(e => e.id !== pockets[1]!.id);
    expect(townhomeParking(partial, mapped.summary, null)?.guestStalls).toBeNull();
    expect(townhomeParking(elements.filter(e => e.type !== 'parking'), mapped.summary, { ...metrics, parkingEdited: true })?.guestStalls).toBeNull();
  });

  it('avoids a ratio when the drawn home count disagrees or two homes claim the same lot', () => {
    const homes = mapped.elements.filter(e => e.id.startsWith('thv3-home-'));
    const elements = homes.map((e, i) => ({ ...e, properties: { ...e.properties, lotId: i < 2 ? 'same' : e.id, garageStalls: 2 } }));
    const parking = townhomeParking(elements, mapped.summary, null);
    expect(parking).toMatchObject({ garagesKnown: 30, garageStalls: 60, homeCountConflict: true, complete: false, ratio: null });
    expect(townhomeParking(homes, { ...mapped.summary, homes: 31 }, null)?.ratio).toBeNull();
  });

  it('counts each explicit garage once alongside guest parking, even after reopening a saved total', () => {
    const plan = thV3ToElements({ ...capture, buildings: capture.buildings!.map((b, i) => ({ ...b, garage_stalls: i % 2 ? 1 : 2 })) });
    const before = townhomeMetrics(plan.summary, townhomeParking(plan.elements, plan.summary, null));
    const { metrics, parking, finding } = results(JSON.parse(JSON.stringify(plan)), { ...before, totalBuiltSF: 0, parkingRatio: 0 });
    expect(metrics).toMatchObject({ totalBuiltSF: 76800, stallsProvided: 54, stallsDrawn: 6, parkingRatio: 54 / 32 });
    expect(parking).toMatchObject({ garagesKnown: 32, garageStalls: 48, complete: true });
    expect(screen.getByTestId('results-stalls').textContent).toBe('54');
    expect(screen.getByTestId('results-parking-ratio')).toHaveTextContent('1.69 per home');
    expect(finding.finding).toContain('54 stalls · 1.69 per home · 6 guest · 48 in home garages');
    expect(finding.status).toBe('not-verified');
  });

  it('a committed Alley Row assignment replaces the pad count. Stale and unavailable revisions do not count', () => {
    const home = mapped.elements.find(e => e.id === 'thv3-home-1')!;
    const design = findHome('tn-alley-row-v1')!;
    const row = { ...home, properties: { ...home.properties, garageStalls: 2, housingDesignId: design.id,
      housingPlacementStatus: 'placed', housingAssetVersion: authoredHomeRevision(design) } };
    const check = (edit: Element['properties']) => townhomeParking(
      [{ ...row, properties: { ...row.properties, ...edit } }], mapped.summary, null);
    expect(check({})).toMatchObject({ garagesKnown: 1, garageStalls: 1, provided: 7, complete: false });
    for (const change of [{ housingPlacementStatus: 'unplaced' }, { housingNeedsRecheck: true }, { housingAssetVersion: 'missing' },
      { housingAssignmentSource: 'recorded' }, { housingPlacementKind: 'recorded' }]) {
      expect(check(change)).toMatchObject({ garagesKnown: 0, provided: 6 });
    }
  });

  it('a guest count of zero with unassigned garages is not a measured site ratio of zero', () => {
    const { parking, finding } = results(thV3ToElements({ ...capture, parking: { guest_stalls: 0, guest_target: 8 } }));
    expect(parking.ratio).toBeNull();
    expect(screen.getByTestId('results-parking-ratio')).toHaveTextContent('Unknown');
    expect(finding.finding).toContain('0 guest');
    expect(finding.status).toBe('not-verified');
  });

  it('legacy pocket labels supply guest counts once. Other products and invalid counts do not leak into the total', () => {
    expect(townhomeParking(mapped.elements, null, null)).toMatchObject({ guestStalls: 6, provided: 6 });
    const home = mapped.elements.find(e => e.id === 'thv3-home-1')!;
    expect(townhomeParking([{ ...home, id: 'mfgen-bldg-1' }], mapped.summary, null)).toBeNull();
    for (const garageStalls of [-1, 0.5, NaN, true, '2']) {
      const edited = { ...home, properties: { ...home.properties, garageStalls, houseGarage: true } };
      expect(townhomeParking([edited], null, null)).toMatchObject({ provided: null, garagesKnown: 0, guestStalls: null });
    }
  });
});
