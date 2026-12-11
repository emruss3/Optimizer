import { beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/heiman-550510.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { feature4326To3857 } from '../../../utils/reproject';
import { enginePadOf, placeHome, residentialHomes } from './placement';
import { placeStarterHomesWithReport } from './starterHomes';
import { catalogFitRows, designsForLot, isStudyCatalogCandidate } from './catalogFit';
import { findHome, SELECTABLE_HOME_DESIGNS } from './originalDesigns';
import { COMPACT_TERRACE_NAME } from './portfolioPlacement';
import { authoredHomeKey, authoredHomeName, placedHome, resolveHomeRender } from '../scene/homeRenderIdentity';
import { homesSchedule } from './schedule';
import { schemePlanStatus } from './schemePlanStatus';
import { housePricingTakeoff } from './pricingTakeoff';
import { portfolioMeasurement } from './portfolioMeasurement';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import { parentLotOf } from './eligibility';
import { withoutHomeParts } from './carry';
import HomeStudio from './HomeStudio';

// 2400 W Heiman St, 43 lots at 55 x 110 ft (single-family audit, 12-10). The app's own starter places 38 homes; 16 of
// them are the compact two-story home, which is revision 7 of the Belmont model and shares its design id with the
// catalogue's three-story, five-bedroom Belmont Terrace (revision 8).
const boundary = feature4326To3857(fixture.parcelGeometry as GeoJSON.Polygon) as Element['geometry'];
const stories = fixture.heightStories;
let base: Element[] = [];
let plan: Element[] = [];
let houses: Element[] = [];
const lotOf = (h: Element) => parentLotOf(h, plan)?.name ?? h.name;

beforeAll(() => {
  base = sfV1ToElements(fixture.plan as unknown as SfV1Response).elements;
  plan = placeStarterHomesWithReport(base, boundary, { ft: null, stories }, Number.POSITIVE_INFINITY).elements;
  houses = residentialHomes(plan);
}, 240_000);

describe('one home on a lot is one house on every screen (owner, 12-10: "They should all tie out together")', () => {
  it('the starter places 38 homes on the 43 lots, 15 of them the compact two-story home', () => {
    const homes = houses.flatMap(h => { const home = placedHome(h.properties); return home ? [home] : []; });
    expect(homes).toHaveLength(38);
    const compact = homes.filter(h => h.name === COMPACT_TERRACE_NAME);
    // 16 before the fine placement pass (SF-12): Lot 15 now takes Dogwood Craftsman, which fits between the 4 ft steps
    expect(compact).toHaveLength(15);
    // the premise: the lot's design id alone names a different house than the one standing on it
    const catalogue = findHome(compact[0]!.design.id)!;
    expect(catalogue).not.toBe(compact[0]!.design);
    expect(catalogue.levels).toHaveLength(3);
    expect(compact[0]!.design.levels).toHaveLength(2);
    expect(compact[0]!.current).toBe(false);
    expect(authoredHomeKey(compact[0]!.design)).toBe('tn-middle-gh02-v1@7');
  });

  it('the plan, the schedule, the lot table, the floor plan, the 3D model and the pricing name and measure the same release', () => {
    const schedule = homesSchedule(plan);
    const status = schemePlanStatus(plan);
    const takeoff = housePricingTakeoff(plan, houses.length)!;
    expect(takeoff.assignedHomes).toBe(38);
    for (const h of houses) {
      const home = placedHome(h.properties);
      if (!home) continue;
      const lot = lotOf(h);
      const measured = portfolioMeasurement(home.design)!;
      // the plan
      expect(h.properties.housePlan, lot).toBe(home.name);
      expect(h.name, lot).toBe(`${home.name} · concept`);
      // the homes schedule (left rail, sheet)
      const row = schedule.rows.find(r => r.houseId === h.id)!;
      expect(row.design, lot).toBe(`${home.name} · Suggested`);
      expect(row.beds, lot).toBe(measured.beds);
      expect(row.heatedSf, lot).toBe(measured.conditionedSf);
      // the Plans workspace lot table
      expect(status.rows.find(r => r.houseId === h.id)!.selectedDesignName, lot).toBe(home.name);
      // the floor plan shown is the one drawn for this release: as many floors as the house has stories
      const floors = portfolioPlanForRevision(home.design.exteriorAsset!.slug, home.revision)!.floors;
      expect(floors, lot).toHaveLength(home.design.levels.length);
      // the 3D model
      const render3d = resolveHomeRender(h.properties as Record<string, unknown>);
      expect(render3d?.status === 'plan-model' && render3d.design, lot).toBe(home.design);
      // the pro forma's Home Mix line
      const group = takeoff.byDesign.find(g => g.designId === home.design.id && g.version === home.revision)!;
      expect(group.design, lot).toBe(home.name);
      expect(group.beds, lot).toBe(measured.beds);
      expect(group.heatedSf, lot).toBe(measured.conditionedSf);
    }
    // the 15 compact homes: one name, 2 bedrooms, 1,364 sf, on every screen
    expect(schedule.totals.find(t => t.design === `${COMPACT_TERRACE_NAME} · Suggested`)?.homes).toBe(15);
    expect(schedule.totals.some(t => /Belmont Terrace/.test(t.design))).toBe(false);
    const compact = takeoff.byDesign.find(g => g.design === COMPACT_TERRACE_NAME)!;
    expect([compact.homes, compact.beds, Math.round(compact.heatedSf)]).toEqual([15, 2, 1364]);
  });
});

describe('a lot\'s fit list and the placer give the same answer (owner, 12-10: "it feels very clunky")', () => {
  it('every home the app placed is offered by its own lot\'s list; only the 5 bare pads have an empty list', () => {
    const opts = { governingRulesLoaded: false, maxStories: stories };
    const refused: string[] = [];
    let placed = 0, empty = 0;
    for (const h of houses) {
      const home = placedHome(h.properties);
      const designs = designsForLot(SELECTABLE_HOME_DESIGNS, h);
      if (home) {
        placed++;
        // its own home leads the list, as the release standing on the lot
        expect(designs[0], lotOf(h)).toBe(home.design);
        const [own] = catalogFitRows([designs[0]!], h, plan, boundary, null, opts);
        if (!own || !isStudyCatalogCandidate(own)) refused.push(`${lotOf(h)} ${home.name}: ${own?.result?.reason}`);
      } else if (!catalogFitRows(designs, h, plan, boundary, null, opts).some(isStudyCatalogCandidate)) empty++;
    }
    expect(placed).toBe(38);
    expect(refused).toEqual([]);   // was 20 of 38: lots 3, 6, 10-15, 20, 22, 24, 27, 28, 31-33, 40-43
    expect(empty).toBe(5);         // was 21 of 43
  }, 240_000);

  it('a fit on a lot starts from the engine\'s pad, whatever home stands on it', () => {
    // Lot 20: Dogwood Craftsman was placed from the engine's pad; a search from the placed home's footprint refused it
    const h = houses.find(x => lotOf(x) === 'Lot 20')!;
    const home = placedHome(h.properties)!;
    expect(home.name).toBe('Dogwood Craftsman');
    const pad = base.find(e => e.id === h.id)!;
    expect(enginePadOf(h)?.coordinates).toEqual(pad.geometry.coordinates);
    expect(h.geometry.coordinates).not.toEqual(pad.geometry.coordinates);
    const again = placeHome(home.design, h, withoutHomeParts(plan, h.id), boundary, null, stories);
    expect(again.placement).toBeTruthy();
    // and stands where it stood
    const moved = again.placement!.elements.find(e => e.id === h.id)!;
    expect(moved.properties.homeOrigin).toEqual(h.properties.homeOrigin);
    expect(enginePadOf(moved)?.coordinates).toEqual(pad.geometry.coordinates);
    // without the kept pad the search starts from the placed footprint: the 4 ft grid found nothing there (the defect).
    // The fine pass along the setback lines (SF-12) now finds a position from there too, but not the one it stood on
    const bare = { ...h, properties: { ...h.properties, homeEnginePad3857: undefined } };
    const fromFootprint = placeHome(home.design, bare, withoutHomeParts(plan, h.id), boundary, null, stories).placement;
    expect(fromFootprint?.elements.find(e => e.id === h.id)?.properties.homeOrigin).not.toEqual(h.properties.homeOrigin);
  }, 120_000);

  it('the story limit screens the list as it screens the starter', () => {
    const h = houses.find(x => lotOf(x) === 'Lot 1')!;
    const design = placedHome(h.properties)!.design;
    const [row] = catalogFitRows([design], h, plan, boundary, null, { governingRulesLoaded: false, maxStories: 1 });
    expect(row!.status).toBe('no-fit');
    expect(row!.result?.reason).toBe('The home has 2 stories; the recorded limit is 1.');
  });
});

describe('the home panel on a lot holding the compact home', () => {
  it('opens on the homes that fit, lists the lot\'s own home first as the house it is, and applies it by its revision', () => {
    const h = houses.find(x => lotOf(x) === 'Lot 3')!;
    expect(placedHome(h.properties)!.name).toBe(COMPACT_TERRACE_NAME);
    const onApply = vi.fn();
    render(<HomeStudio elements={plan} selected={h.id} siteBoundary={boundary} maxStories={stories} stockPlans={[]}
      onPreview={() => undefined} onClose={() => undefined} onApplyConcept={onApply} />);
    // the list of homes that fit, not the verified list that has none
    expect(screen.getByTestId('home-panel-list').textContent).toBe('Homes that fit');
    expect(screen.queryByTestId('home-tab-verified')).toBeNull();
    // one name for the home on the lot
    expect(screen.getByTestId('home-current').textContent).toContain(COMPACT_TERRACE_NAME);
    expect(screen.getByTestId('home-current').textContent).not.toContain('Belmont Terrace');
    // its own home is in its own list, first (the list read "0 of 18" for this lot)
    const own = screen.getByTestId('home-design-tn-middle-gh02-v1@7');
    expect(own.getAttribute('data-on-lot')).toBe('true');
    expect(own.getAttribute('data-fit')).toBe('fits');
    expect(own.textContent).toContain(COMPACT_TERRACE_NAME);
    expect(own.parentElement!.firstElementChild).toBe(own);
    expect(screen.getByTestId('home-target-fits').textContent).toBe('1 of 19 homes fit');
    // the facts of that release: the pro forma's 2 bedrooms and 1,364 sq ft, not "Exterior-only study"
    expect(screen.getByRole('heading', { level: 3, name: COMPACT_TERRACE_NAME })).toBeTruthy();
    expect(screen.getByTestId('home-facts').textContent).toBe('2 beds · 1,364 heated sq ft');
    // applied as the release it is
    fireEvent.click(screen.getByTestId('home-concept-apply'));
    expect(onApply).toHaveBeenCalledWith('tn-middle-gh02-v1', h.id, false, 'study', '7');
    // "See current floor plans" opens this release's plans, on its own row of the lot's list: two floors, not the
    // three-story catalogue house
    fireEvent.click(screen.getByRole('button', { name: 'See current floor plans' }));
    expect(screen.getByTestId('home-panel-list').textContent).toBe('Homes that fit');
    expect(screen.getByTestId('home-design-tn-middle-gh02-v1@7').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Plans' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { level: 3, name: COMPACT_TERRACE_NAME })).toBeTruthy();
    expect(authoredHomeName(findHome('tn-middle-gh02-v1')!)).toBe('Belmont Terrace');
    cleanup();
  }, 240_000);
});
