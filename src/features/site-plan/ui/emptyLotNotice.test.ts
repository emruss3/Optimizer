import { describe, expect, it } from 'vitest';
import { emptyLotNoticeText } from './emptyLotNotice';

describe('emptyLotNoticeText (NEW-1)', () => {
  it('names empty lots the same way with or without a look', () => {
    expect(emptyLotNoticeText({ emptyLots: 5, totalLots: 43 })).toBe(
      '5 lots are empty and show their building pad only.',
    );
    expect(emptyLotNoticeText({ emptyLots: 1, totalLots: 43 })).toBe(
      '1 lot is empty and shows its building pad only.',
    );
  });

  it('names both empty and previewed counts when the catalog preview is on', () => {
    expect(emptyLotNoticeText({ emptyLots: 5, totalLots: 43, previewedLots: 38 })).toBe(
      '5 of 43 lots are empty. 38 show catalog homes for preview only.',
    );
  });

  it('says homes are still being chosen while screening is pending', () => {
    expect(emptyLotNoticeText({ emptyLots: 43, totalLots: 43, screeningPending: true })).toBe(
      'Choosing homes for 43 lots…',
    );
  });

  it('surfaces a skipped screening message instead of counting every pad as empty', () => {
    expect(emptyLotNoticeText({
      emptyLots: 43,
      totalLots: 43,
      screeningSkipped: 'the plan changed before the home screening finished; choose homes in Homes',
    })).toBe('the plan changed before the home screening finished; choose homes in Homes');
  });
});
