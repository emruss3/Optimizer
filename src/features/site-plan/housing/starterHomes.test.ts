import { findHome } from './originalDesigns';
import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/delk-675423.json';
import brittany from '../api/__fixtures__/brittany-678964.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { assignmentsFromElements, commitConcept } from './carry';
import { residentialHomes } from './placement';
import { homesSchedule } from './schedule';
import { buildMassingData } from '../ui/massingData';
import { isGeometryBackedHome, placeStarterHomes, placeStarterHomesInBackground, placeStarterHomesWithReport, previewStarterHomesInBackground, PROVISIONAL_PAD } from './starterHomes';

const plan = () => sfV1ToElements(fixture.deep as unknown as SfV1Response).elements;
function boundingTestParcel(elements: Element[]): Element['geometry'] {
  const points = elements.filter(e => e.id.startsWith('sfv1-lot-')).flatMap(e => e.geometry.coordinates[0]!);
  const w = Math.min(...points.map(c => c[0]!)) - 1;
  const e = Math.max(...points.map(c => c[0]!)) + 1;
  const s = Math.min(...points.map(c => c[1]!)) - 1;
  const n = Math.max(...points.map(c => c[1]!)) + 1;
  return { type: 'Polygon', coordinates: [[[w,s],[e,s],[e,n],[w,n],[w,s]]] };
}

describe('starter homes on the captured Delk five-lot layout', () => {
  it('places a coherent concept where it fits, preserving lot polygons and yield', () => {
    const base = plan();
    const placed = placeStarterHomes(base, boundingTestParcel(base), 35);
    const houses = residentialHomes(placed);
    expect(houses).toHaveLength(residentialHomes(base).length);
    // Only the Middle Tennessee portfolio and West Heiman homes are suggested (owner, 12-07); on the lane's first lot
    // only the separately labeled compact fallback fits the first narrow lot.
    expect(houses[0]!.properties.housingDesignId).toBe('tn-middle-gh02-v1');
    expect(houses[0]!.properties.housingAssignmentSource).toBe('starter');
    expect(houses[0]!.properties.housingAssetVersion).toBe('7');
    expect(houses[0]!.properties.housePlan).toBe('Compact Terrace (two-story)');
    expect(isGeometryBackedHome(houses[0]!)).toBe(true);
    expect(placed.filter(e => e.id.startsWith('sfv1-lot-')).map(e => e.geometry))
      .toEqual(base.filter(e => e.id.startsWith('sfv1-lot-')).map(e => e.geometry));
    expect(placed.find(e => e.type === 'road')).toBe(base.find(e => e.type === 'road'));
    expect(assignmentsFromElements(placed)).toEqual([]);
    expect(homesSchedule(placed).rows.some(row => row.design.endsWith('· Suggested') && row.state === 'suggested')).toBe(true);
  });
  it('ignores an engine pick outside the offered homes, tries an offered one first, and rotates designs (owner, 12-02, 12-07)', () => {
    const base = plan();
    const firstHouse = residentialHomes(base)[0]!;
    const withPick = base.map(e => e.id !== firstHouse.id ? e : { ...e, properties: { ...e.properties, engineDesignId: 'tn-lockeland-cottage-v1' } });
    const placed = placeStarterHomes(withPick, boundingTestParcel(base), 35);
    expect(residentialHomes(placed).find(h => h.id === firstHouse.id)!.properties.housingDesignId).not.toBe('tn-lockeland-cottage-v1');
    // on Brittany Park's frontage lots several pack homes fit: the engine's offered pick comes first, and the plan
    // does not repeat one design on every lot
    const b = sfV1ToElements(brittany.plan as unknown as SfV1Response).elements;
    const lot1 = residentialHomes(b)[0]!;
    const picked = b.map(e => e.id !== lot1.id ? e : { ...e, properties: { ...e.properties, engineDesignId: 'tn-middle-gh02-v1' } });
    const homes = residentialHomes(placeStarterHomes(picked, brittany.siteBoundary as Element['geometry'], 35));
    expect(homes.find(h => h.id === lot1.id)!.properties.housingDesignId).toBe('tn-middle-gh02-v1');
    expect(new Set(homes.map(h => h.properties.housingDesignId).filter(Boolean)).size).toBeGreaterThan(1);
  });
  it('keeps an explicit choice, including when applying the suggested home manually', () => {
    const base = plan();
    const boundary = boundingTestParcel(base);
    const placed = placeStarterHomes(base, boundary, 35);
    const first = residentialHomes(placed)[0]!;
    const chosen = commitConcept('tn-lockeland-cottage-v1', first.id, placed, boundary, 35);
    if (!chosen.ok) throw new Error(chosen.reason);
    const committed = placeStarterHomes(chosen.elements, boundary, 35);
    expect(committed.find(e => e.id === first.id)?.properties.housingAssignmentSource).toBe('manual');
    expect(assignmentsFromElements(committed)).toHaveLength(1);
  });
  it('fails closed with no parcel or no starter below the height limit; missing height still places homes (SF-11)', () => {
    const base = plan();
    expect(placeStarterHomes(base, null, 35)).toBe(base);
    expect(placeStarterHomes(base, boundingTestParcel(base), 1)).toBe(base);
    // no height recorded: still suggest (height not verified), do not leave every lot empty
    const noHeight = placeStarterHomesWithReport(base, boundingTestParcel(base), null);
    expect(noHeight.skipped).toBeNull();
    expect(noHeight.report.some(row => row.placed)).toBe(true);
    expect(residentialHomes(noHeight.elements).some(h => h.properties.housingHeightVerified === false)).toBe(true);
    expect(homesSchedule(base).rows.every(row => row.design === PROVISIONAL_PAD && row.beds === null)).toBe(true);
  });
  it('a limit recorded in stories only still suggests homes (owner, 12-04: R6 is 3 stories, no limit in feet)', () => {
    const base = plan();
    const boundary = boundingTestParcel(base);
    const r = placeStarterHomesWithReport(base, boundary, { ft: null, stories: 3 });
    expect(r.skipped).toBeNull();
    expect(r.report.some(row => row.placed)).toBe(true);
    // a one-story limit admits only one-story designs
    const one = placeStarterHomesWithReport(base, boundary, { ft: null, stories: 1 });
    const ids = one.elements.map(e => e.properties.housingDesignId).filter((x): x is string => typeof x === 'string');
    expect(ids.every(id => (findHome(id)?.levels.length ?? 9) <= 1)).toBe(true);
    // neither unit recorded: homes are still suggested and marked height not verified (SF-11)
    const none = placeStarterHomesWithReport(base, boundary, { ft: null, stories: null });
    expect(none.skipped).toBeNull();
    expect(none.report.some(row => row.placed)).toBe(true);
    expect(residentialHomes(none.elements).filter(h => h.properties.housingDesignId).every(h => h.properties.housingHeightVerified === false)).toBe(true);
    expect(residentialHomes(none.elements).find(h => h.properties.housingDesignId)?.properties.housingFitReason).toMatch(/Height not verified/);
  });
  it('leaves a plan over the solve-time limit for the background pass, which gives the same homes', async () => {
    const base = plan();
    const boundary = boundingTestParcel(base);
    const deferred = placeStarterHomesWithReport(base, boundary, 35, 2);
    expect(deferred.deferred).toBe(true);
    expect(deferred.elements).toBe(base);
    const sync = placeStarterHomesWithReport(base, boundary, 35);
    const bg = await placeStarterHomesInBackground(base, boundary, 35, () => true, 0);
    expect(bg?.elements.map(e => e.properties.housingDesignId ?? null)).toEqual(sync.elements.map(e => e.properties.housingDesignId ?? null));
    expect(bg?.report).toEqual(sync.report);
  });
  it('drops the background result when the plan changes before it finishes', async () => {
    const base = plan();
    let calls = 0;
    const bg = await placeStarterHomesInBackground(base, boundingTestParcel(base), 35, () => ++calls < 2, 0);
    expect(bg).toBeNull();
  });
  it('places homes in the background with no height limit and marks height not verified (SF-11)', async () => {
    const base = plan();
    const bg = await placeStarterHomesInBackground(base, boundingTestParcel(base), null, () => true);
    expect(bg?.skipped).toBeNull();
    expect(bg?.report.some(row => row.placed)).toBe(true);
    expect(residentialHomes(bg!.elements).some(h => h.properties.housingHeightVerified === false)).toBe(true);
  });
});

describe('3D-only catalogue preview when zoning height is unavailable', () => {
  it('renders authored homes without changing the base plan or creating assignments', async () => {
    const base = plan();
    const boundary = boundingTestParcel(base);
    const before = JSON.stringify(base);
    const preview = await previewStarterHomesInBackground(base, boundary, null, () => true);
    if (!preview) throw new Error('Expected preview');
    const modeled = preview.report.filter(r => r.placed).map(r => r.houseId);
    expect(modeled.length).toBeGreaterThan(0);
    const render = buildMassingData(preview.elements);
    expect(render.authoredHomes).toEqual(expect.arrayContaining(modeled));
    for (const id of modeled) {
      expect(render.homeModelIssues).toContainEqual(expect.objectContaining({ id, kind: 'study' }));
    }
    expect(assignmentsFromElements(preview.elements)).toEqual([]);
    expect(JSON.stringify(base)).toBe(before);
    expect(buildMassingData(base).authoredHomes).toEqual([]);
  });

  it('preserves locked lots, refuses missing boundaries and respects a known height', async () => {
    const base = plan();
    const boundary = boundingTestParcel(base);
    const house = residentialHomes(base)[0]!;
    const locked = { ...house, properties: { ...house.properties, housingAssignmentLocked: true } };
    const input = base.map(e => e.id === house.id ? locked : e);
    const preview = await previewStarterHomesInBackground(input, boundary, null, () => true);
    expect(preview?.elements.find(e => e.id === house.id)).toBe(locked);
    expect((await previewStarterHomesInBackground(base, null, null, () => true))?.elements).toBe(base);
    expect((await previewStarterHomesInBackground(base, boundary, 1, () => true))?.elements).toBe(base);
    expect(await previewStarterHomesInBackground(base, boundary, null, () => false)).toBeNull();
  });
});

describe('SF-5: starter picks the higher-margin home that fits when prices are known', () => {
  it('tries the higher-margin design first among offered homes that fit', () => {
    const base = plan();
    const boundary = boundingTestParcel(base);
    // without margins: compact fallback on the narrow first lot (existing behaviour)
    const plain = placeStarterHomesWithReport(base, boundary, 35);
    const firstId = residentialHomes(plain.elements)[0]!.properties.housingDesignId as string;
    // invent margins that make a different offered design win when both could be tried: give the
    // design that would otherwise lose a much higher margin so the sort prefers it. On Delk lot 1
    // only the compact fallback fits, so use Brittany where several pack homes fit.
    const b = sfV1ToElements(brittany.plan as unknown as SfV1Response).elements;
    const site = brittany.siteBoundary as Element['geometry'];
    const without = placeStarterHomesWithReport(b, site, 35);
    const withMargins = placeStarterHomesWithReport(b, site, 35, Number.POSITIVE_INFINITY, {
      'tn-middle-gh02-v1': 200_000,
      'tn-middle-mj02-v1': 50_000,
      'tn-middle-mj01-v1': 40_000,
      'tn-middle-ga02-v1': 30_000,
    });
    // same number of homes placed (margin never leaves a lot empty)
    expect(withMargins.report.filter(r => r.placed).length).toBe(without.report.filter(r => r.placed).length);
    // first lot prefers the high-margin Compact Terrace (gh02) when it fits
    const lot1 = residentialHomes(b)[0]!;
    const placedId = residentialHomes(withMargins.elements).find(h => h.id === lot1.id)?.properties.housingDesignId;
    expect(placedId).toBe('tn-middle-gh02-v1');
    expect(firstId).toBeTruthy();
  });

  it('keeps widest-first when margins are absent (switch off)', () => {
    const base = plan();
    const a = placeStarterHomes(base, boundingTestParcel(base), 35);
    const b = placeStarterHomes(base, boundingTestParcel(base), 35, null);
    expect(a.map(e => e.properties.housingDesignId ?? null)).toEqual(b.map(e => e.properties.housingDesignId ?? null));
  });
});
