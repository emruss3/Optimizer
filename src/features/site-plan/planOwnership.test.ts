import { describe, expect, it } from 'vitest';
import { offerIsCurrent, ownsPlan } from './planOwnership';

describe('plan ownership (audit 22f25e7)', () => {
  const engine = [{ id: 'a' }];
  it('an explicit act or an edit makes the plan the user\'s', () => {
    expect(ownsPlan(false, engine, engine)).toBe(false);
    expect(ownsPlan(true, engine, engine)).toBe(true); // save, export, 3D image, photoreal, 4K
    expect(ownsPlan(false, engine, [{ id: 'a' }, { id: 'home' }])).toBe(true); // edit / place home
    expect(ownsPlan(false, null, engine)).toBe(false); // nothing from the engine yet
  });
});

describe('held deep-search offer (audit 22f25e7)', () => {
  const offer = { parcel: '488278', seq: 7 };
  it('applies to its parcel and the request still running', () => {
    expect(offerIsCurrent(offer, '488278', 7)).toBe(true);
  });
  it('is stale after a parcel change, a new competition, a manual option switch or a retry', () => {
    expect(offerIsCurrent(offer, '488279', 7)).toBe(false); // rapid parcel change
    expect(offerIsCurrent(offer, '488278', 8)).toBe(false); // new competition / option switch / retry bump the sequence
    expect(offerIsCurrent(null, '488278', 7)).toBe(false); // cleared when the competition starts or was rejected
  });
});
