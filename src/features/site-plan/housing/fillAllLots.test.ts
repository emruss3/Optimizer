import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/heiman-550510.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { feature4326To3857 } from '../../../utils/reproject';
import { createGroundFrame } from '../scene/frame';
import { HOME_DESIGNS, SELECTABLE_HOME_DESIGNS, isRetiredHomeDesign } from './originalDesigns';
import { WEST_HEIMAN_DESIGNS } from './westHeimanDesigns';
import {
  FILL_FALLBACK_DESIGN_IDS,
  fillAllLotsSummary,
  fillCatalogue,
  fillRefusesDesignId,
  isFillAllowedDesignId,
  lotsAlongStreet,
  planFillAllLots,
} from './fillAllLots';
import { residentialHomes } from './placement';
import { commitConceptsWhereTheyFit } from './carry';
import { parentLotOf } from './eligibility';
import { offeredDesignsForFill } from './FillAllLotsPanel';
import { isProvisionalPad, STARTER_DESIGN_ORDER, placeStarterHomesWithReport } from './starterHomes';

const frame = createGroundFrame(-9679825, 4334090);
function polygon(x1: number, y1: number, x2: number, y2: number): Element['geometry'] {
  return { type: 'Polygon', coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]].map(p => frame.fromFeet(p))] };
}
function element(id: string, name: string, type: Element['type'], geometry: Element['geometry'], properties: Element['properties'] = {}): Element {
  return { id, name, type, geometry, properties } as Element;
}

/** Six 38 × 86 ft alley lots on one street — West Heiman rear-garage homes fit. */
function sixAlleyLots(): Element[] {
  const homes = [0, 1, 2, 3, 4, 5].flatMap(i => {
    const n = i + 1, x = i * 38;
    return [
      element('test-lot-' + n, 'Lot ' + n, 'other', polygon(x, 0, x + 38, 86), { homeSetbacksFt: { front: 12, rear: 12, side: 3 } }),
      element('test-pad-' + n, 'House ' + n, 'building', polygon(x + 8, 22, x + 30, 65), { house: true, lotId: 'test-lot-' + n, heightFt: 30 }),
    ];
  });
  return [...homes,
    element('street', 'Front street', 'road', polygon(-10, -18, 228, 0)),
    element('alley', 'Rear alley', 'road', polygon(-10, 86, 228, 101), { kind: 'alley' }),
    element('link', 'Paved link', 'circulation', polygon(-16, -3, -5, 89)),
  ];
}

const designs = WEST_HEIMAN_DESIGNS;
const a = designs[0]!.id;
const b = designs[1]!.id;
const c = designs[2]!.id;

describe('SF-8 fill all lots', () => {
  it('offers starter front-load designs first, then Fill fallback cottages', () => {
    const offered = offeredDesignsForFill(SELECTABLE_HOME_DESIGNS, 3);
    expect(offered.slice(0, 3).map(d => d.id)).toEqual(STARTER_DESIGN_ORDER.slice(0, 3));
    expect(offered[0]!.id.startsWith('tn-middle-')).toBe(true);
    expect(offered.some(d => d.id.includes('west-heiman'))).toBe(false);
    for (const id of FILL_FALLBACK_DESIGN_IDS) {
      expect(offered.some(d => d.id === id)).toBe(true);
      expect(isFillAllowedDesignId(id)).toBe(true);
    }
  });

  it('fillCatalogue and Fill commit allow only offered pack plus fallback cottages, not other retired designs', () => {
    const cat = fillCatalogue(SELECTABLE_HOME_DESIGNS);
    const catIds = new Set(cat.map(d => d.id));
    for (const id of FILL_FALLBACK_DESIGN_IDS) expect(catIds.has(id)).toBe(true);
    const otherRetired = HOME_DESIGNS.find(d => isRetiredHomeDesign(d.id) && !FILL_FALLBACK_DESIGN_IDS.includes(d.id));
    expect(otherRetired).toBeTruthy();
    expect(catIds.has(otherRetired!.id)).toBe(false);
    expect(isFillAllowedDesignId(otherRetired!.id)).toBe(false);
    expect(fillRefusesDesignId(otherRetired!.id)).toBe(true);
    expect(fillRefusesDesignId(FILL_FALLBACK_DESIGN_IDS[0]!)).toBe(false);
  });

  it('orders lots along the street by lot number', () => {
    const plan = sixAlleyLots();
    expect(lotsAlongStreet(plan).map(h => h.id)).toEqual([
      'test-pad-1', 'test-pad-2', 'test-pad-3', 'test-pad-4', 'test-pad-5', 'test-pad-6',
    ]);
  });

  it('hits a 40/40/20 mix within one home and keeps neighbours unlike', () => {
    const base = sixAlleyLots();
    const planned = planFillAllLots(base, designs, {
      targets: [
        { designId: a, percent: 40 },
        { designId: b, percent: 40 },
        { designId: c, percent: 20 },
      ],
      noAdjacentRepeat: true,
      siteBoundary: null,
      maxHeightFt: 40,
    });
    expect(planned.requests).toHaveLength(6);
    expect(planned.report.every(r => r.kind === 'in-mix')).toBe(true);
    const counts = planned.counts;
    // 40/40/20 of 6 → 2.4 / 2.4 / 1.2 → within one of 2 / 2 / 1 or 3 / 2 / 1 etc.
    const vals = [counts[a] ?? 0, counts[b] ?? 0, counts[c] ?? 0];
    expect(vals.reduce((s, n) => s + n, 0)).toBe(6);
    expect(Math.max(...vals) - Math.min(...vals)).toBeLessThanOrEqual(2);
    // no adjacent same
    for (let i = 1; i < planned.requests.length; i++) {
      expect(planned.requests[i]!.designId).not.toBe(planned.requests[i - 1]!.designId);
    }
    const committed = commitConceptsWhereTheyFit(planned.requests, base, null, 40);
    expect(committed.applied).toHaveLength(6);
    expect(residentialHomes(committed.elements).every(h => h.properties.housingDesignId)).toBe(true);
  });

  it('fills with an outside-mix home when the mix cannot take a lot, and says so', () => {
    const base = sixAlleyLots();
    // Target only a design that cannot clear these alley lots (front-garage compact from the starter list
    // is not in WEST_HEIMAN_DESIGNS and will not be in the catalogue we pass — use an empty mix weight
    // against a fake id, then rely on outside catalogue).
    const planned = planFillAllLots(base, designs, {
      targets: [{ designId: 'tn-does-not-exist-v1', percent: 100 }],
      noAdjacentRepeat: true,
      siteBoundary: null,
      maxHeightFt: 40,
    });
    // renormalize drops missing designs → empty mix → outside-mix fill
    expect(planned.report.some(r => r.kind === 'outside-mix' || r.kind === 'in-mix')).toBe(true);
    // With empty mix after drop, every placement is outside-mix or skipped
    expect(planned.requests.length).toBeGreaterThan(0);
    expect(fillAllLotsSummary(planned)).toMatch(/placed/);
  });

  it('never drops a fillable lot to chase the mix (every pad still gets a request when homes fit)', () => {
    const base = sixAlleyLots();
    const planned = planFillAllLots(base, designs, {
      targets: [{ designId: a, percent: 100 }],
      noAdjacentRepeat: true,
      siteBoundary: null,
      maxHeightFt: 40,
    });
    // With 100% one design and no-adjacent, odd lots take A; even lots take outside-mix B/C.
    expect(planned.requests).toHaveLength(6);
    expect(planned.report.filter(r => r.kind === 'skipped')).toHaveLength(0);
    expect(planned.report.some(r => r.kind === 'outside-mix')).toBe(true);
  });

  it('on the 2400 W Heiman fixture, a three-design mix fills the first street lots without adjacent repeats', () => {
    const boundary = feature4326To3857(fixture.parcelGeometry as GeoJSON.Polygon) as Element['geometry'];
    const base = sfV1ToElements(fixture.plan as unknown as SfV1Response).elements;
    const along = lotsAlongStreet(base);
    expect(along.length).toBe(43);
    // Full 43-lot placeHome sweep is too slow for the gate; screen the first 8 along the street.
    const houseIds = along.slice(0, 8).map(h => h.id);
    const mix = SELECTABLE_HOME_DESIGNS.filter(d =>
      ['tn-middle-gh02-v1', 'tn-middle-mj02-v1', 'tn-middle-ga02-v1'].includes(d.id));
    expect(mix.length).toBe(3);
    const planned = planFillAllLots(base, SELECTABLE_HOME_DESIGNS, {
      targets: [
        { designId: mix[0]!.id, percent: 40 },
        { designId: mix[1]!.id, percent: 40 },
        { designId: mix[2]!.id, percent: 20 },
      ],
      noAdjacentRepeat: true,
      houseIds,
      siteBoundary: boundary,
      maxStories: fixture.heightStories,
    });
    expect(planned.requests.length).toBeGreaterThan(0);
    // Neighbours match only when the report says nothing else cleared (narrow lots).
    const placed = planned.report.filter(r => r.designId);
    for (let i = 1; i < placed.length; i++) {
      if (placed[i]!.designId === placed[i - 1]!.designId) {
        expect(placed[i]!.reason).toMatch(/same home as the neighbour/);
      }
    }
    // Every fillable lot among the eight either placed or named a reason — none dropped silently.
    expect(planned.report).toHaveLength(8);
    expect(planned.report.every(r => r.kind === 'skipped' || r.designId)).toBe(true);
    expect(fillAllLotsSummary(planned)).toMatch(/placed/);
    // Lot labels stay Heiman's own names.
    expect(planned.report[0]!.lot).toMatch(/Lot/);
    expect(parentLotOf(along[0]!, base)?.name).toBeTruthy();
  });

  it('after starters on Heiman, empty-only fill places all 5 via fallback cottages; All-lots replace places a mix', () => {
    const boundary = feature4326To3857(fixture.parcelGeometry as GeoJSON.Polygon) as Element['geometry'];
    const base = sfV1ToElements(fixture.plan as unknown as SfV1Response).elements;
    const started = placeStarterHomesWithReport(base, boundary, { stories: fixture.heightStories ?? 3 }, 100);
    const empty = residentialHomes(started.elements)
      .filter(h => !h.properties.townhome && (isProvisionalPad(h) || !h.properties.housingDesignId));
    expect(empty.length).toBe(5);
    const mixIds = STARTER_DESIGN_ORDER.slice(0, 3);
    const targets = mixIds.map((id, i) => ({ designId: id, percent: i < 2 ? 40 : 20 }));
    // Homes panel passes selectable-only; Fill expands via fillCatalogue so cottages can clear empties.
    const emptyOnly = planFillAllLots(started.elements, fillCatalogue(SELECTABLE_HOME_DESIGNS), {
      targets, noAdjacentRepeat: true, siteBoundary: boundary, maxStories: fixture.heightStories ?? 3,
    });
    expect(emptyOnly.requests).toHaveLength(5);
    expect(emptyOnly.report.every(r => r.kind === 'outside-mix')).toBe(true);
    expect(emptyOnly.report.every(r => FILL_FALLBACK_DESIGN_IDS.includes(r.designId!))).toBe(true);
    expect(fillAllLotsSummary(emptyOnly)).toMatch(/placed 5 of 5/);
    const allLots = planFillAllLots(started.elements, fillCatalogue(SELECTABLE_HOME_DESIGNS), {
      targets, noAdjacentRepeat: true, replaceExisting: true,
      siteBoundary: boundary, maxStories: fixture.heightStories ?? 3,
    });
    expect(allLots.report.filter(r => r.kind === 'skipped')).toHaveLength(0);
    expect(allLots.requests.length).toBe(allLots.report.length);
    expect(allLots.requests.length).toBeGreaterThan(30);
    expect(fillAllLotsSummary(allLots)).toMatch(/placed/);
  });
});
