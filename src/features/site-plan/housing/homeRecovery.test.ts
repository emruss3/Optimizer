import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeAssignment } from './carry';
import { readChoices, recoveryKey, writeChoices } from './homeRecovery';

const start = Date.UTC(2026, 11, 12, 12);
const day = 24 * 60 * 60 * 1000;
const key = recoveryKey('member-a', '550510', 'a5b6c7d8');
const locked: HomeAssignment = {
  kind: 'concept', lock: true, scope: 'detached', intent: 'study',
  designId: 'tn-west-heiman-b2-study-v1', lotLabel: 'Lot 1', lotCentre: [-9679825, 4334090], lotAreaSf: 3268,
  identity: {
    placement: 'frame', origin3857: [-9679826, 4334087], axis3857: [-9679826, 4334092],
    assetVersion: '1', elevation: 'A', mirror: 'left-right', modelFingerprint: 'original-model',
  },
};
const other: HomeAssignment = {
  kind: 'stock', lock: false, designId: 'stock-plan', lotLabel: 'Lot 2', lotCentre: [-9679806, 4334090], lotAreaSf: 3300,
};

describe('unsaved home choices on this browser', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('keeps the entire ledger, including lock identity, until exactly 24 hours after the write', () => {
    expect(readChoices(key)).toBeNull();
    const list = [locked, other];
    expect(writeChoices(key, list)).toBe(true);
    const original = localStorage.getItem(key);
    vi.setSystemTime(start + day - 1);
    expect(readChoices(key)).toEqual({ at: start, list });
    expect(localStorage.getItem(key)).toBe(original);
    vi.setSystemTime(start + day);
    expect(readChoices(key)).toBeNull();
    vi.setSystemTime(start + day + 1);
    expect(readChoices(key)).toBeNull();
  });

  it('replaces the ledger on a later change and starts the lifetime at that change', () => {
    expect(writeChoices(key, [locked])).toBe(true);
    vi.setSystemTime(start + 1000);
    expect(writeChoices(key, [other])).toBe(true);
    vi.setSystemTime(start + day);
    expect(readChoices(key)).toEqual({ at: start + 1000, list: [other] });
  });

  it('isolates actor, parcel and base revision and clears only the selected record', () => {
    const unrelated = [
      recoveryKey('member-b', '550510', 'a5b6c7d8'),
      recoveryKey('member-a', '680001', 'a5b6c7d8'),
      recoveryKey('member-a', '550510', 'b5b6c7d8'),
    ];
    expect(writeChoices(key, [locked])).toBe(true);
    for (const alternate of unrelated) {
      expect(readChoices(alternate)).toBeNull();
      expect(writeChoices(alternate, [other])).toBe(true);
    }
    expect(readChoices(recoveryKey('member-a', '550510', 'a5b6c7d8'))?.list).toEqual([locked]);
    expect(writeChoices(key, [])).toBe(true);
    expect(localStorage.getItem(key)).toBeNull();
    expect(readChoices(key)).toBeNull();
    for (const alternate of unrelated) expect(readChoices(alternate)?.list).toEqual([other]);
  });

  it.each(['{', 'null', '[]', '{}'])('refuses a corrupt storage record %s', raw => {
    localStorage.setItem(key, raw);
    expect(readChoices(key)).toBeNull();
  });

  it.each([
    { designId: '' },
    { lotLabel: null },
    { lotCentre: [1, '2'] },
    { lotAreaSf: -1 },
    { lock: 'false' },
    { identity: { ...locked.identity, axis3857: null } },
  ])('rejects the whole recovery if one assignment is malformed (%j)', change => {
    expect(writeChoices(key, [other, locked])).toBe(true);
    const stored = JSON.parse(localStorage.getItem(key)!) as { list: unknown[] };
    stored.list[1] = { ...locked, ...change };
    localStorage.setItem(key, JSON.stringify(stored));
    expect(readChoices(key)).toBeNull();
  });

  it('handles denied reads, quota errors and failed clears without reporting success', () => {
    expect(writeChoices(key, [locked])).toBe(true);
    const denied = () => { throw new DOMException('Blocked', 'SecurityError'); };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(denied);
    expect(readChoices(key)).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    expect(writeChoices(key, [other])).toBe(false);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(denied);
    expect(writeChoices(key, [])).toBe(false);
    expect(readChoices(key)?.list).toEqual([locked]);
  });
});
