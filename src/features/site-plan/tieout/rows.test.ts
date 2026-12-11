import { describe, expect, it } from 'vitest';
import { checkKnownGap, checkTie } from './rows';

describe('tie-out rows', () => {
  it('a tie holds while every view states one figure, and fails when one view moves alone', () => {
    expect(() => checkTie('homes', { 'plan summary': 310, 'pricing request': 310, 'workbook input': 310 })).not.toThrow();
    expect(() => checkTie('homes', { 'plan summary': 310, 'pricing request': 309, 'workbook input': 310 })).toThrow(/pricing request: 309/);
    expect(() => checkTie('unit mix', { schedule: { studio: 65, '1br': 180 }, drawing: { studio: 65, '1br': 181 } })).toThrow(/differs between views/);
    expect(() => checkTie('walls', { 'Grading tab': 0, 'pricing request': null })).toThrow(/differs between views/);
    expect(() => checkTie('homes', { 'plan summary': 310 })).toThrow(/at least two/);
  });

  it('a homes tie cannot be kept by lowering every view together', () => {
    expect(() => checkTie('homes', { 'plan summary': 349, 'pricing request': 349 }, { atLeast: 310 })).not.toThrow();
    expect(() => checkTie('homes', { 'plan summary': 300, 'pricing request': 300 }, { atLeast: 310 })).toThrow(/below the 310 this plan holds/);
  });

  const gap = { owner: 'NUM-1', closesWhen: 'the plan draws the maximum', today: { drawn: 310, financed: 349 }, closesUpward: true };
  it('a known gap holds while its recorded figures stand, and fails when either one moves', () => {
    expect(() => checkKnownGap('homes', gap, { drawn: 310, financed: 349 })).not.toThrow();
    expect(() => checkKnownGap('homes', gap, { drawn: 320, financed: 349 })).toThrow(/moved without tying out/);
    expect(() => checkKnownGap('homes', gap, { drawn: 310, financed: 340 })).toThrow(/moved without tying out/);
  });

  it('a closed gap must be turned into a tie by its owner, and is refused when it closed at the lower count', () => {
    expect(() => checkKnownGap('homes', gap, { drawn: 349, financed: 349 })).toThrow(/If this is NUM-1, turn this row into tie\(\)/);
    expect(() => checkKnownGap('homes', gap, { drawn: 310, financed: 310 })).toThrow(/The lower count was accepted/);
  });

  it('a gap without recorded figures holds only while the views disagree; a limit closes by its own rule', () => {
    const measured = { owner: 'NUM-6', closesWhen: 'the takeoff is sent' };
    expect(() => checkKnownGap('disturbed area', measured, { 'Grading tab': 96703, 'pricing request': null })).not.toThrow();
    expect(() => checkKnownGap('disturbed area', measured, { 'Grading tab': 96703, 'pricing request': 96703 })).toThrow(/no longer shows the recorded gap/);
    const limit = { owner: 'GP-3', closesWhen: 'priced on the parcel', closed: (now: Record<string, unknown>) => Number(now.priced) <= Number(now.site) };
    expect(() => checkKnownGap('disturbed against the site', limit, { site: 2.88, priced: 4.63 })).not.toThrow();
    expect(() => checkKnownGap('disturbed against the site', limit, { site: 2.88, priced: 2.5 })).toThrow(/If this is GP-3/);
  });

  it('refuses a gap row that records figures which agree', () => {
    expect(() => checkKnownGap('homes', { owner: 'X', closesWhen: '', today: { a: 1, b: 1 } }, { a: 1, b: 2 })).toThrow(/pins figures that agree/);
  });
});
