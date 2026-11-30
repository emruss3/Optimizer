import { describe, expect, it } from 'vitest';
import {
  BUILDABLE_PLANS_DEFAULT,
  parseBuildablePlansState,
  serializeBuildablePlansState,
} from './buildablePlansRoute';

describe('Buildable Plans shareable workspace state', () => {
  it('parses library / designer / review from the query string', () => {
    expect(parseBuildablePlansState('')).toEqual(BUILDABLE_PLANS_DEFAULT);
    expect(parseBuildablePlansState('?buildablePlans=1&plansMode=library')).toMatchObject({
      open: true,
      mode: 'library',
    });
    expect(
      parseBuildablePlansState(
        '?buildablePlans=1&plansMode=review&plansParcel=661807&plansLot=lanes-lot-37&plansProject=the-lanes-2500-w-heiman',
      ),
    ).toMatchObject({
      open: true,
      mode: 'review',
      parcelId: '661807',
      lotKey: 'lanes-lot-37',
      projectId: 'the-lanes-2500-w-heiman',
    });
  });

  it('round-trips state into a shareable query string', () => {
    const q = serializeBuildablePlansState({
      open: true,
      mode: 'designer',
      projectId: 'the-lanes-2500-w-heiman',
      parcelId: '661807',
      lotKey: 'lanes-lot-41',
      designId: 'tn-west-heiman-b2-study-v1',
    });
    expect(q).toContain('buildablePlans=1');
    expect(parseBuildablePlansState(q)).toMatchObject({
      open: true,
      mode: 'designer',
      lotKey: 'lanes-lot-41',
      designId: 'tn-west-heiman-b2-study-v1',
    });
    expect(serializeBuildablePlansState({ ...BUILDABLE_PLANS_DEFAULT, open: false }, q)).not.toContain(
      'buildablePlans',
    );
  });
});
