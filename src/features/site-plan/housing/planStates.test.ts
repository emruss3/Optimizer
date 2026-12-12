import { describe, expect, it } from 'vitest';
import {
  classifyFitFailure,
  fitBadge,
  fitStateForResult,
  maturityForAuthoredDesign,
  placementStateFromHouse,
} from './planStates';
import { catalogFitRows } from './catalogFit';
import { WEST_HEIMAN_DESIGNS } from './westHeimanDesigns';
import type { Element } from '../../../engine/types';

describe('design maturity ≠ fit ≠ placement', () => {
  it('marks geometric clears as provisional when governing rules are not loaded', () => {
    expect(
      fitStateForResult({ ran: true, placed: true, governingRulesLoaded: false }),
    ).toBe('provisional');
    expect(
      fitStateForResult({ ran: true, placed: true, governingRulesLoaded: true }),
    ).toBe('checked');
    expect(
      fitStateForResult({ ran: true, placed: false, governingRulesLoaded: false }),
    ).toBe('failed');
    expect(fitBadge('provisional')).toMatch(/provisional/);
  });

  it('classifies fit failures into named categories', () => {
    expect(classifyFitFailure('The roof height exceeds the recorded 35 ft limit.').category).toBe('height');
    expect(classifyFitFailure('The rear garage needs a separately mapped alley.').category).toBe('alley');
    expect(classifyFitFailure('Choose a detached house lot.').category).toBe('typology');
  });

  it('labels recorded / illustrative placement distinctly from pads and locks', () => {
    expect(placementStateFromHouse({})).toBe('pad');
    expect(
      placementStateFromHouse({
        housingDesignId: 'tn-west-heiman-b2-study-v1',
        housingAssignmentSource: 'recorded',
        housingPlacementStatus: 'schematic',
      }),
    ).toBe('recorded');
    expect(
      placementStateFromHouse({
        housingDesignId: 'x',
        housingAssignmentSource: 'manual',
        housingPlacementStatus: 'placed',
      }),
    ).toBe('applied');
    expect(placementStateFromHouse({
      housingDesignId: 'x', housingPlacementStatus: 'placed', housingAssignmentLocked: true,
    })).toBe('applied-locked');
  });

  it('keeps authored designs schematic until dimensioned sheets exist', () => {
    expect(maturityForAuthoredDesign({ designId: 'tn-west-heiman-b2-study-v1' })).toBe('schematic');
    expect(
      maturityForAuthoredDesign({
        designId: 'tn-west-heiman-b2-study-v1',
        dimensionedIds: new Set(['tn-west-heiman-b2-study-v1']),
      }),
    ).toBe('dimensioned');
  });

  it('does not sell zero-fit under missing SP as a verified rejection badge', () => {
    const house = {
      id: 'h1',
      name: 'House',
      type: 'building',
      geometry: {
        type: 'Polygon',
        coordinates: [[[0, 0], [6, 0], [6, 12], [0, 12], [0, 0]]],
      },
      properties: { house: true },
      metadata: { createdAt: '', updatedAt: '', source: 'test' },
    } as unknown as Element;
    const rows = catalogFitRows(WEST_HEIMAN_DESIGNS, house, [house], null, null, {
      governingRulesLoaded: false,
    });
    for (const r of rows.filter((x) => x.status === 'no-fit')) {
      expect(r.badge).toMatch(/not loaded|geometry/i);
      expect(r.badge).not.toMatch(/SP compliance verified/i);
      expect(r.fitState).toBe('failed');
      expect(r.failure?.category).toBeTruthy();
    }
  });
});

describe('four plain states for a lot\'s home, used everywhere (owner, 12-10: "The single family UI/UX needs to be clean and clear")', () => {
  const home = { housingDesignId: 'tn-middle-mj01-v1', housingPlacementStatus: 'placed' };

  it('is Empty, Suggested, Chosen or Locked, and nothing else', async () => {
    const { HOME_STATES, HOME_STATE_LABEL, homeStateOf } = await import('./planStates');
    expect(HOME_STATES.map(s => HOME_STATE_LABEL[s])).toEqual(['Empty', 'Suggested', 'Chosen', 'Locked']);
    expect(homeStateOf(null)).toBe('empty');
    expect(homeStateOf({ house: true })).toBe('empty');
    // the app's own pick
    expect(homeStateOf({ ...home, housingAssignmentSource: 'starter' })).toBe('suggested');
    // picked by hand
    expect(homeStateOf({ ...home, housingAssignmentSource: 'manual' })).toBe('chosen');
    expect(homeStateOf({ ...home, housingAssignmentSource: 'manual', housingAssignmentLocked: true })).toBe('locked');
    // a suggestion that was locked is Locked
    expect(homeStateOf({ ...home, housingAssignmentSource: 'starter', housingAssignmentLocked: true })).toBe('locked');
  });

  it('keeps the recorded plan\'s homes and the ones waiting on a recheck inside the four, with a note', async () => {
    const { homeStateOf, homeStateText } = await import('./planStates');
    const recorded = { ...home, housingAssignmentSource: 'recorded', housingPlacementStatus: 'schematic' };
    expect(homeStateOf(recorded)).toBe('chosen');
    expect(homeStateText(recorded)).toBe('Chosen · on the recorded plan');
    const recheck = { ...home, housingAssignmentSource: 'manual', housingNeedsRecheck: true };
    expect(homeStateOf(recheck)).toBe('chosen');
    expect(homeStateText(recheck)).toBe('Chosen · needs a recheck');
    expect(homeStateText({ ...home, housingAssignmentSource: 'starter' })).toBe('Suggested');
    expect(homeStateText({ ...home, housingAssignmentSource: 'starter', housingHeightVerified: false })).toBe('Suggested · height not verified');
    expect(homeStateText({})).toBe('Empty');
  });

  it('sums a plan in the same words, leaving out the states with no lot', async () => {
    const { homeStateSummary } = await import('./planStates');
    expect(homeStateSummary(['suggested', 'empty', 'suggested', 'locked', 'chosen', 'suggested'])).toBe('6 lots: 3 suggested, 1 chosen, 1 locked, 1 empty');
    expect(homeStateSummary(['empty'])).toBe('1 lot: 1 empty');
    expect(homeStateSummary([])).toBe('0 lots');
  });

  it('none of the six old words is printed for a lot\'s home', async () => {
    const states = await import('./planStates');
    const { homesSchedule } = await import('./schedule');
    const { schemePlanStatus, matchPlacementSummary } = await import('./schemePlanStatus');
    const text = [
      ...Object.values(states.HOME_STATE_LABEL),
      states.homeStateText({ ...home, housingAssignmentSource: 'starter' }),
      states.homeStateText({ ...home, housingAssignmentSource: 'manual', housingAssignmentLocked: true }),
    ].join(' | ');
    expect(text).not.toMatch(/Suggested placement|starter concept|Applied|concept study|Geometry study|verification incomplete|Provisional pad/i);
    // the schedule, the lot table and the fit badge
    const house = (id: string, properties: Record<string, unknown>) => ({ id, name: id, type: 'building',
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]] }, properties: { house: true, ...properties } }) as unknown as Element;
    const plan = [
      house('pad-1', { ...home, housingAssetVersion: '7', housingAssignmentSource: 'starter' }),
      house('pad-2', { ...home, housingAssetVersion: '7', housingAssignmentSource: 'manual' }),
      house('pad-3', { ...home, housingAssetVersion: '7', housingAssignmentSource: 'manual', housingAssignmentLocked: true }),
      house('pad-4', {}),
    ];
    const schedule = homesSchedule(plan);
    expect(schedule.rows.map(r => r.state)).toEqual(['suggested', 'chosen', 'locked', 'empty']);
    expect(schedule.rows.map(r => r.design)).toEqual(['Dogwood Craftsman · Suggested', 'Dogwood Craftsman · Chosen', 'Dogwood Craftsman · Locked', 'Empty · building pad only']);
    const status = schemePlanStatus(plan);
    expect(status.rows.map(r => r.stateText)).toEqual(['Suggested', 'Chosen', 'Locked', 'Empty']);
    expect(matchPlacementSummary(status)).toBe('4 lots: 1 suggested, 1 chosen, 1 locked, 1 empty');
    const fits = catalogFitRows(WEST_HEIMAN_DESIGNS, undefined, []).map(r => r.badge).join(' | ');
    expect(fits).not.toMatch(/Geometry study|verification incomplete/);
  });
});
