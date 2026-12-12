import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/heiman-550510.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { feature4326To3857 } from '../../../utils/reproject';
import { createGroundFrame } from '../scene/frame';
import HomeStudio from './HomeStudio';
import { SELECTABLE_HOME_DESIGNS } from './originalDesigns';
import { parentLotOf } from './eligibility';
import { placeHome, residentialHomes } from './placement';
import { WEST_HEIMAN_DESIGNS } from './westHeimanDesigns';

// 2400 W Heiman St: 43 lots at 55 x 110 ft, as the engine drew them (no home placed yet).
const heimanBoundary = feature4326To3857(fixture.parcelGeometry as GeoJSON.Polygon) as Element['geometry'];
const heiman = (): Element[] => sfV1ToElements(fixture.plan as unknown as SfV1Response).elements;
const houseOn = (plan: Element[], lot: string) => residentialHomes(plan).find(h => parentLotOf(h, plan)?.name === lot)!;
const cellsOf = (row: HTMLElement) => [...row.children].map(c => c.textContent);

// Three 38 x 86 ft alley lots on a front street: the West Heiman rear-garage homes fit them.
const frame = createGroundFrame(-9679825, 4334090);
function polygon(x1: number, y1: number, x2: number, y2: number): Element['geometry'] {
  return { type: 'Polygon', coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]].map(p => frame.fromFeet(p))] };
}
function element(id: string, name: string, type: Element['type'], geometry: Element['geometry'], properties: Element['properties'] = {}): Element {
  return { id, name, type, geometry, properties } as Element;
}
function alleyLots(): Element[] {
  const homes = [0, 1, 2].flatMap(i => {
    const n = i + 1, x = i * 38;
    return [
      element('test-lot-' + n, 'Lot ' + n, 'other', polygon(x, 0, x + 38, 86), { homeSetbacksFt: { front: 12, rear: 12, side: 3 } }),
      element('test-pad-' + n, 'House ' + n, 'building', polygon(x + 8, 22, x + 30, 65), { house: true, lotId: 'test-lot-' + n, heightFt: 30 }),
    ];
  });
  return [...homes,
    element('street', 'Front street', 'road', polygon(-10, -18, 124, 0)),
    element('alley', 'Rear alley', 'road', polygon(-10, 86, 124, 101), { kind: 'alley' }),
    element('link', 'Paved link', 'circulation', polygon(-16, -3, -5, 89)),
  ];
}

afterEach(cleanup);

describe('one Homes panel (owner, 12-10: "The single family UI/UX needs to be clean and clear")', () => {
  it('is one panel named Homes that opens on the homes that fit, with no tab strip', () => {
    render(<HomeStudio elements={alleyLots()} selected="test-pad-2" designs={WEST_HEIMAN_DESIGNS} stockPlans={[]}
      onPreview={() => undefined} onClose={() => undefined} />);
    expect(screen.getByRole('dialog', { name: 'Homes' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Homes');
    expect(screen.getByTestId('home-panel-list').textContent).toBe('Homes that fit');
    // five tabs sat here (Plans that fit, Concept studies, My plans, Plan library, Stock references)
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByText('Concept studies')).toBeNull();
    // and a link to a second panel
    expect(screen.queryByTestId('home-open-workspace')).toBeNull();
    expect(screen.queryByText(/workspace/i)).toBeNull();
  });

  it('keeps the library, the project\'s plans and the stock listings behind one "Browse all plans" link, with a way back', () => {
    render(<HomeStudio elements={alleyLots()} selected="test-pad-2" designs={WEST_HEIMAN_DESIGNS} stockPlans={[]}
      onPreview={() => undefined} onClose={() => undefined} />);
    const browse = screen.getByTestId('home-browse-all');
    expect(browse.textContent).toBe('Browse all plans');
    expect(screen.getAllByText('Browse all plans')).toHaveLength(1);
    fireEvent.click(browse);
    expect(screen.getByTestId('home-panel-list').textContent).toBe('All plans · Plan library');
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['← Homes that fit', 'Plan library', 'My plans', 'Stock references']);
    expect(screen.getByTestId('home-tab-library').getAttribute('aria-selected')).toBe('true');
    // browsing, the link itself is put away
    expect(screen.queryByTestId('home-browse-all')).toBeNull();
    fireEvent.click(screen.getByTestId('home-tab-stock'));
    expect(screen.getByTestId('home-panel-list').textContent).toBe('All plans · Stock references');
    fireEvent.click(screen.getByTestId('home-tab-catalog'));
    expect(screen.getByTestId('home-panel-list').textContent).toBe('Homes that fit');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByTestId('home-browse-all')).toBeTruthy();
  });

  it('restores its tab from a remembered session after unmount (SF-11)', () => {
    const sessions: Array<{ mode: string }> = [];
    const { unmount } = render(
      <HomeStudio elements={alleyLots()} selected="test-pad-2" designs={WEST_HEIMAN_DESIGNS} stockPlans={[]}
        onPreview={() => undefined} onClose={() => undefined}
        onSessionChange={s => { sessions.push({ mode: s.mode }); }} />,
    );
    fireEvent.click(screen.getByTestId('home-browse-all'));
    expect(screen.getByTestId('home-panel-list').textContent).toBe('All plans · Plan library');
    const last = sessions[sessions.length - 1];
    expect(last?.mode).toBe('library');
    unmount();
    render(
      <HomeStudio elements={alleyLots()} selected="test-pad-2" designs={WEST_HEIMAN_DESIGNS} stockPlans={[]}
        onPreview={() => undefined} onClose={() => undefined}
        session={{ mode: 'library', choiceId: null, houseId: 'test-pad-2', view: 'Exterior' }} />,
    );
    expect(screen.getByTestId('home-panel-list').textContent).toBe('All plans · Plan library');
    expect(screen.getByTestId('home-tab-library').getAttribute('aria-selected')).toBe('true');
  });
});

describe('the other ways in lead to the one panel, and the panel to the empty-lot preview', () => {
  it('offers the preview of a home on every empty lot from inside the panel, counted in plain words', () => {
    const onPreviewEmptyLots = vi.fn();
    render(<HomeStudio elements={alleyLots()} selected="test-pad-2" designs={WEST_HEIMAN_DESIGNS} stockPlans={[]}
      onPreview={() => undefined} onClose={() => undefined} onPreviewEmptyLots={onPreviewEmptyLots} />);
    const link = screen.getByTestId('home-preview-empty');
    expect(link.textContent).toBe('3 empty lots: preview a home on each in 3D');
    fireEvent.click(link);
    expect(onPreviewEmptyLots).toHaveBeenCalledTimes(1);
    // browsing the library, it is put away with the rest of the lot's controls
    fireEvent.click(screen.getByTestId('home-browse-all'));
    expect(screen.queryByTestId('home-preview-empty')).toBeNull();
  });

  it('says nothing of it when no lot is empty or the plan cannot preview', () => {
    render(<HomeStudio elements={alleyLots()} selected="test-pad-2" designs={WEST_HEIMAN_DESIGNS} stockPlans={[]}
      onPreview={() => undefined} onClose={() => undefined} />);
    expect(screen.queryByTestId('home-preview-empty')).toBeNull();
  });
});

describe('the homes table (owner, 12-10: "All of the house information needs to work correctly")', () => {
  const panel = (plan: Element[], lot: string, extra: Partial<Parameters<typeof HomeStudio>[0]> = {}) =>
    render(<HomeStudio elements={plan} selected={houseOn(plan, lot).id} siteBoundary={heimanBoundary} maxStories={fixture.heightStories}
      designs={SELECTABLE_HOME_DESIGNS} stockPlans={[]} onPreview={() => undefined} onClose={() => undefined} {...extra} />);

  it('lists every home that fits the lot in one table with the facts a developer needs', () => {
    panel(heiman(), 'Lot 8', { pricePerHeatedSf: 286 });
    const table = screen.getByTestId('home-table');
    expect([...table.querySelectorAll('thead th')].map(h => h.textContent)).toEqual(
      ['Home', 'W × D, ft', 'Stories', 'Beds', 'Baths', 'Heated sq ft', 'Garage', 'Price']);
    // four homes fit Lot 8 (Gladeview Colonial since the fine placement pass, SF-12); one design showed at a time before,
    // with none of these facts
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map(cellsOf)).toEqual([
      ['Belmont Terrace', '37.6 × 58.6', '3', '5', '—', '4,683', '2-car front', '$1,339,000'],
      ['Dogwood Craftsman', '45.2 × 49.6', '2', '4', '—', '2,884', '2-car front', '$825,000'],
      ['Gladeview Colonial', '50.9 × 53.1', '2', '4', '—', '3,309', '2-car front', '$947,000'],
      ['Station Creek Family Home', '35.1 × 54.0', '2', '4', '—', '2,291', '2-car front', '$655,000'],
    ]);
    expect(screen.getByTestId('home-target-fits').textContent).toBe('4 of 18 homes fit');
    // no Prev / Next: the list is all on show
    expect(screen.queryByRole('button', { name: 'Next design' })).toBeNull();
  }, 60_000);

  it('prints a dash for the price until the pro forma has priced the plan', () => {
    panel(heiman(), 'Lot 8');
    const rows = within(screen.getByTestId('home-table')).getAllByRole('row').slice(1);
    expect(rows.map(r => r.lastElementChild!.textContent)).toEqual(['—', '—', '—', '—']);
  }, 60_000);

  it('puts the lot\'s own home first, marked as on the lot', () => {
    const base = heiman();
    const house = houseOn(base, 'Lot 8');
    const station = SELECTABLE_HOME_DESIGNS.find(d => d.name === 'Station Creek Family Home')!;
    const plan = placeHome(station, house, base, heimanBoundary, null, fixture.heightStories).placement!.elements;
    panel(plan, 'Lot 8');
    const rows = within(screen.getByTestId('home-table')).getAllByRole('row').slice(1);
    expect(rows.map(r => r.firstElementChild!.querySelector('button')!.textContent)).toEqual(
      ['Station Creek Family Home', 'Belmont Terrace', 'Dogwood Craftsman', 'Gladeview Colonial']);
    expect(rows[0]!.getAttribute('data-on-lot')).toBe('true');
    expect(rows[0]!.getAttribute('aria-selected')).toBe('true');
    expect(within(rows[0]!).getByTestId('home-row-on-lot').textContent).toBe('On this lot · Chosen');
    expect(rows[1]!.getAttribute('data-on-lot')).toBeNull();
  }, 60_000);

  it('previews a home on the lot when its row is selected, and puts the preview away on the lot\'s own home', () => {
    const base = heiman();
    const house = houseOn(base, 'Lot 8');
    const station = SELECTABLE_HOME_DESIGNS.find(d => d.name === 'Station Creek Family Home')!;
    const plan = placeHome(station, house, base, heimanBoundary, null, fixture.heightStories).placement!.elements;
    const onPreview = vi.fn(), onCancelPreview = vi.fn();
    panel(plan, 'Lot 8', { onPreview, onCancelPreview });
    // opening the panel draws nothing on the plan
    expect(onPreview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('home-design-tn-middle-mj01-v1'));
    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ house: house.id, name: 'Dogwood Craftsman' }));
    expect(screen.getByTestId('home-design-tn-middle-mj01-v1').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Dogwood Craftsman');
    // the arrow keys step through the rows, and preview as they go
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ house: house.id, name: 'Belmont Terrace' }));
    // back on the home that stands on the lot: nothing to preview
    onCancelPreview.mockClear();
    fireEvent.click(screen.getByTestId('home-design-tn-middle-ga02-v1'));
    expect(onPreview).toHaveBeenCalledTimes(2);
    expect(onCancelPreview).toHaveBeenCalledTimes(1);
  }, 60_000);

  it('keeps Apply at the foot of the panel, outside the part that scrolls, and applies the selected row', () => {
    const plan = heiman();
    const house = houseOn(plan, 'Lot 8');
    const onApplyConcept = vi.fn();
    panel(plan, 'Lot 8', { onApplyConcept });
    const bar = screen.getByTestId('home-apply-bar');
    const dialog = screen.getByRole('dialog', { name: 'Homes' });
    // the last thing in the panel, a sibling of the scrolling body, not inside it (it sat 1,150 px down the scroll)
    expect(bar.parentElement).toBe(dialog);
    expect(dialog.lastElementChild).toBe(bar);
    expect(bar.closest('.home-body')).toBeNull();
    expect(dialog.querySelector('.home-body')!.contains(screen.getByTestId('home-table'))).toBe(true);
    const apply = within(bar).getByTestId('home-concept-apply') as HTMLButtonElement;
    expect(apply.textContent).toBe('Apply to Lot 8');
    expect(screen.getAllByTestId('home-concept-apply')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('home-design-tn-middle-ga02-v1'));
    expect(within(bar).getByTestId('home-concept-target').textContent).toBe('Station Creek Family Home on Lot 8');
    fireEvent.click(apply);
    expect(onApplyConcept).toHaveBeenCalledWith('tn-middle-ga02-v1', house.id, false, 'study');
  }, 60_000);

  it('shows Apply on a lot nothing fits too, switched off, with the reason beside it', () => {
    const onApplyConcept = vi.fn();
    panel(heiman(), 'Lot 4', { onApplyConcept });
    const bar = screen.getByTestId('home-apply-bar');
    const apply = within(bar).getByTestId('home-concept-apply') as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(within(bar).getByTestId('home-concept-target').textContent).toMatch(/does not fit Lot 4$/);
    fireEvent.click(apply);
    expect(onApplyConcept).not.toHaveBeenCalled();
  }, 60_000);
});

describe('a lot nothing fits says why (owner, 12-10: "it feels very clunky")', () => {
  it('lists every home under the lot with its reason and its numbers, the nearest miss first', () => {
    const plan = heiman();
    render(<HomeStudio elements={plan} selected={houseOn(plan, 'Lot 4').id} siteBoundary={heimanBoundary} maxStories={fixture.heightStories}
      designs={SELECTABLE_HOME_DESIGNS} stockPlans={[]} onPreview={() => undefined} onClose={() => undefined} onApplyConcept={() => undefined} />);
    expect(screen.getByTestId('home-target-fits').textContent).toBe('0 of 18 homes fit');
    expect(screen.getByTestId('home-no-study-fit').textContent).toBe('No home in the catalogue fits Lot 4. Each one says why in the table above.');
    // open without being asked: nothing fits, so the reasons are what there is to read
    expect(screen.getByTestId('home-refused-toggle').getAttribute('aria-expanded')).toBe('true');
    const whys = screen.getAllByTestId('home-row-why').map(w => w.textContent);
    expect(whys).toHaveLength(18);
    // the old panel gave one sentence for every home: "No full-size placement cleared the available footprint, setbacks…"
    expect(whys.some(w => /No full-size placement/.test(w ?? ''))).toBe(false);
    expect(whys.slice(0, 3)).toEqual([
      '45.2 ft wide, 42.9 ft available for a home 49.6 ft deep.',
      '50.9 ft wide, 42.1 ft available for a home 53.1 ft deep.',
      '80.7 ft deep, 70.6 ft available.',
    ]);
    expect(whys[whys.length - 1]).toBe('The rear garage needs a separately mapped alley.');
    // the reason is on a line of its own under its home, and beside Apply for the home selected
    const dogwood = screen.getByTestId('home-design-tn-middle-mj01-v1');
    expect(dogwood.getAttribute('data-fit')).toBe('no-fit');
    expect(dogwood.nextElementSibling!.textContent).toBe(whys[0]);
    expect(dogwood.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('home-concept-target').textContent).toBe('Dogwood Craftsman does not fit Lot 4');
    expect(screen.getByTestId('home-concept-reason').textContent).toBe(whys[0]);
  }, 60_000);

  it('folds the homes that do not fit under the ones that do, and opens them on request', () => {
    const plan = heiman();
    render(<HomeStudio elements={plan} selected={houseOn(plan, 'Lot 8').id} siteBoundary={heimanBoundary} maxStories={fixture.heightStories}
      designs={SELECTABLE_HOME_DESIGNS} stockPlans={[]} onPreview={() => undefined} onClose={() => undefined} />);
    const toggle = screen.getByTestId('home-refused-toggle');
    // Gladeview Colonial fits Lot 8 with 8 in to spare across: the fine pass finds it where the 4 ft grid did not
    expect(toggle.textContent).toBe('Show the 14 homes that do not fit Lot 8, and why');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryAllByTestId('home-row-why')).toHaveLength(0);
    fireEvent.click(toggle);
    const whys = screen.getAllByTestId('home-row-why').map(w => w.textContent);
    expect(whys).toHaveLength(14);
    // the nearest miss leads: the ones too wide or too deep, by how much
    expect(whys[0]).toBe('80.7 ft deep, 71.3 ft available.');
    expect(whys.some(w => /Fits by the numbers/.test(w ?? ''))).toBe(false);
    expect(screen.getByTestId('home-refused-toggle').textContent).toBe('Hide the 14 homes that do not fit Lot 8');
  }, 60_000);
});

describe('the panel\'s lot and the plan agree (owner, 12-10: "it feels very clunky")', () => {
  it('hands the plan its lot on opening when no house is selected there, and every lot picked from its list', () => {
    const onTargetLot = vi.fn();
    render(<HomeStudio elements={alleyLots()} designs={WEST_HEIMAN_DESIGNS} stockPlans={[]} onTargetLot={onTargetLot}
      onPreview={() => undefined} onClose={() => undefined} />);
    // nothing was selected on the plan: the panel opened on the first lot, and says so, so the plan can frame it
    expect(onTargetLot).toHaveBeenCalledTimes(1);
    expect(onTargetLot).toHaveBeenLastCalledWith('test-pad-1');
    fireEvent.change(screen.getByTestId('home-target-lot'), { target: { value: 'test-pad-3' } });
    expect(onTargetLot).toHaveBeenCalledTimes(2);
    expect(onTargetLot).toHaveBeenLastCalledWith('test-pad-3');
  });

  it('follows the plan when a house is already selected there, without asking for it again', () => {
    const onTargetLot = vi.fn();
    render(<HomeStudio elements={alleyLots()} selected="test-pad-2" designs={WEST_HEIMAN_DESIGNS} stockPlans={[]} onTargetLot={onTargetLot}
      onPreview={() => undefined} onClose={() => undefined} />);
    expect((screen.getByTestId('home-target-lot') as HTMLSelectElement).value).toBe('test-pad-2');
    expect(onTargetLot).not.toHaveBeenCalled();
  });
});

describe('four plain states in the panel (owner, 12-10: "The single family UI/UX needs to be clean and clear")', () => {
  const OLD_WORDS = /Suggested placement|starter concept|Applied|concept stud|Geometry study|verification incomplete|Provisional pad/i;
  const station = SELECTABLE_HOME_DESIGNS.find(d => d.name === 'Station Creek Family Home')!;
  const withHome = (properties: Record<string, unknown>) => {
    const base = heiman();
    const house = houseOn(base, 'Lot 8');
    return placeHome(station, house, base, heimanBoundary, null, fixture.heightStories).placement!.elements
      .map(e => e.id === house.id ? { ...e, properties: { ...e.properties, ...properties } } : e);
  };
  const open = (plan: Element[], lot = 'Lot 8') =>
    render(<HomeStudio elements={plan} selected={houseOn(plan, lot).id} siteBoundary={heimanBoundary} maxStories={fixture.heightStories}
      designs={SELECTABLE_HOME_DESIGNS} stockPlans={[]} onPreview={() => undefined} onClose={() => undefined} onApplyConcept={() => undefined} onUnlockHome={() => undefined} />);
  const lotOption = (lot: string) => [...(screen.getByTestId('home-target-lot') as HTMLSelectElement).options].find(o => o.textContent!.startsWith(`${lot} ·`))!.textContent;

  it('Empty: a lot with no home says so by its number', () => {
    open(heiman());
    expect(screen.getByTestId('home-current').textContent).toBe('Lot 8 Empty · no home on this lot yet');
    expect(screen.getByTestId('home-current').getAttribute('data-state')).toBe('empty');
    expect(lotOption('Lot 8')).toBe('Lot 8 · Empty');
    expect(document.body.textContent).not.toMatch(OLD_WORDS);
  }, 60_000);

  it('Suggested: the app\'s own pick, on the lot line, in the lot list and on its row', () => {
    open(withHome({ housingAssignmentSource: 'starter' }));
    expect(screen.getByTestId('home-state').textContent).toBe('Suggested');
    expect(screen.getByTestId('home-current').textContent).toContain('Lot 8 Station Creek Family Home · Suggested');
    expect(lotOption('Lot 8')).toBe('Lot 8 · Suggested');
    expect(lotOption('Lot 7')).toBe('Lot 7 · Empty');
    expect(screen.getByTestId('home-row-on-lot').textContent).toBe('On this lot · Suggested');
    expect(screen.getByTestId('home-concept-reason').textContent).toBe('This home is on the lot now (suggested). Apply it to make it your choice.');
    expect(document.body.textContent).not.toMatch(OLD_WORDS);
  }, 60_000);

  it('Chosen: a home applied by hand', () => {
    open(withHome({}));
    expect(screen.getByTestId('home-state').textContent).toBe('Chosen');
    expect(lotOption('Lot 8')).toBe('Lot 8 · Chosen');
    expect(screen.getByTestId('home-row-on-lot').textContent).toBe('On this lot · Chosen');
    expect(document.body.textContent).not.toMatch(OLD_WORDS);
  }, 60_000);

  it('Locked: chosen and held, with the way to unlock it', () => {
    open(withHome({ housingAssignmentLocked: true }));
    expect(screen.getByTestId('home-state').textContent).toBe('Locked');
    expect(lotOption('Lot 8')).toBe('Lot 8 · Locked');
    expect(screen.getByRole('button', { name: 'Unlock this home' })).toBeTruthy();
    expect((screen.getByTestId('home-concept-apply') as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).not.toMatch(OLD_WORDS);
  }, 60_000);
});
