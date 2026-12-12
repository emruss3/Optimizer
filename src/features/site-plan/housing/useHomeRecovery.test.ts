import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Element } from '../../../engine/types';
import type { HomeAssignment } from './carry';
import { appearanceRevision, planRevision } from '../scene/buildScene';
import { readChoices, writeChoices, recoveryKey, recoveryLifetime } from './homeRecovery';
import { useHomeRecovery } from './useHomeRecovery';

const auth = vi.hoisted(() => ({ identify: (id: string | null): void => { throw new Error('Inactive listener for ' + id); } }));
vi.mock('../../../lib/supabase', () => ({
  supabase: { auth: {
    getSession: async () => ({ data: { session: null }, error: new Error('Unknown actor') }),
    onAuthStateChange(callback: (event: string, session: { user: { id: string } } | null) => void) {
      auth.identify = id => callback(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? { user: { id } } : null);
      return { data: { subscription: { unsubscribe() {} } } };
    },
  } },
}));

const parcel = '550510';
const at = Date.UTC(2026, 11, 12, 12);
const base: Element[] = [{
  type: 'building', id: 'pad-1', name: 'Home',
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [12, 0], [12, 9], [0, 9], [0, 0]]] },
  properties: { house: true },
  metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
}];
const first: HomeAssignment = {
  kind: 'concept', designId: 'tn-middle-mj01-v1', lotLabel: 'Lot 1', lotCentre: [-9679825, 4334090], lotAreaSf: 3268,
};
const other: HomeAssignment = { ...first, designId: 'another-home' };
const identify = (id: string | null) => act(() => auth.identify(id));
const notify = (key: string) => act(() => { window.dispatchEvent(new StorageEvent('storage', { key })); });

function open(actor: string | null = 'a') {
  const assignments = { current: { parcel, list: [] as HomeAssignment[] } };
  const initialProps: { history: Parameters<typeof useHomeRecovery>[3] } = { history: null };
  const hook = renderHook(({ history }: typeof initialProps) =>
    useHomeRecovery(parcel, history?.current ?? base, { units: 1 }, history, assignments), { initialProps });
  identify(actor);
  function edit(choice: HomeAssignment) {
    assignments.current = { parcel, list: [choice] };
    const current = base.map(home => ({ ...home, properties: { ...home.properties, housingDesignId: choice.designId } }));
    hook.rerender({ history: { past: [{ elements: base, assignments: [] }], current } });
  }
  return { ...hook, edit };
}

function seed(actor: string | null = 'a') {
  const h = open(actor);
  h.edit(first);
  h.unmount();
  const key = localStorage.key(0)!;
  expect(readChoices(key)).toEqual({ at, list: [first] });
  return key;
}

describe('home recovery on a single sheet', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(at);
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('keeps a guest offer separate and hides it as soon as the account changes', () => {
    seed(null);
    const h = open(null);
    expect(h.result.current.offer?.list).toEqual([first]);
    identify('b');
    expect(h.result.current.offer).toBeNull();
    h.edit(other);
    expect(localStorage.length).toBe(1);
    h.unmount();
    expect(open('b').result.current.offer).toBeNull();
  });

  it('clears only on successful save, not while the save is pending', () => {
    const h = open();
    h.edit(first);
    const succeed = h.result.current.captureSave();
    expect(localStorage.length).toBe(1);
    act(succeed);
    expect(localStorage.length).toBe(0);
    h.unmount();
    expect(open().result.current.offer).toBeNull();
  });

  it.each([
    { label: 'generated', id: undefined, schedule: { units: 2, stalls: null } },
    { label: 'saved with an older site total', id: 'A', schedule: { units: 2, stalls: 5 } },
    { label: 'saved without metrics', id: 'A', schedule: null },
  ])('keeps one draft through the last garage edit on a $label row', ({ id, schedule }) => {
    const row = [1, 2].map(i => ({ ...base[0]!, id: `thv3-home-${i}` }));
    const choices = [first, { ...first, lotLabel: 'Lot 2', lotCentre: [-9679810, 4334090] as [number, number] }];
    const revision = planRevision(row, { units: schedule?.units ?? null, stalls: schedule?.stalls ?? null, status: null });
    const key = recoveryKey('a', parcel, JSON.stringify([id, revision, appearanceRevision(row)]));
    const assignments = { current: { parcel, list: [] as HomeAssignment[] } };
    const initialProps: { history: Parameters<typeof useHomeRecovery>[3] } = { history: null };
    function openRow(rowId = id) {
      const hook = renderHook(({ history }: typeof initialProps) =>
        useHomeRecovery(parcel, history?.current ?? row, { units: 2, stalls: assignments.current.list.length === 2 ? 1 : null },
          history, assignments), { initialProps });
      hook.result.current.sheetOrigins.current.set(row, rowId ? { id: rowId, schedule } : { schedule });
      identify('a');
      return hook;
    }

    const h = openRow();
    for (const n of [1, 2]) {
      assignments.current.list = choices.slice(0, n);
      h.rerender({ history: { current: [...row], past: [{ elements: row, assignments: [] }] } });
      expect(readChoices(key)?.list).toEqual(assignments.current.list);
      expect(localStorage.length).toBe(1);
    }
    h.unmount();
    assignments.current.list = [];
    const sibling = openRow('B');
    expect(sibling.result.current.offer).toBeNull();
    sibling.unmount();
    const reopened = openRow();
    expect(reopened.result.current.offer?.list).toEqual(choices);
    assignments.current.list = choices;
    reopened.rerender({ history: { current: [...row], past: [{ elements: row, assignments: [] }] } });
    act(reopened.result.current.captureSave());
    expect(localStorage.length).toBe(0);
    reopened.unmount();
  });

  it('a late save cannot remove a newer edit', () => {
    const h = open();
    h.edit(first);
    const succeed = h.result.current.captureSave();
    vi.setSystemTime(at + 1000);
    h.edit(other);
    act(succeed);
    h.unmount();
    expect(open().result.current.offer).toEqual({ at: at + 1000, list: [other] });
  });

  it('discard removes the offer and the browser copy', () => {
    const key = seed();
    const h = open();
    act(() => h.result.current.discard());
    expect(h.result.current.offer).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
    h.unmount();
    expect(open().result.current.offer).toBeNull();
  });

  it('rechecks expiry on click even if the timer was suspended', () => {
    const key = seed();
    const h = open();
    expect(h.result.current.offer?.list).toEqual([first]);
    vi.setSystemTime(at + recoveryLifetime);
    act(() => { expect(h.result.current.check()).toBeNull(); });
    expect(h.result.current.offer).toBeNull();
    expect(h.result.current.error).toMatch(/expired/i);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('retires the offer at 24 hours without extending it on restore', () => {
    const key = seed();
    const h = open();
    act(() => { vi.advanceTimersByTime(recoveryLifetime - 1); });
    expect(h.result.current.check()?.list).toEqual([first]);
    h.edit(first);
    expect(readChoices(key)?.at).toBe(at);
    act(() => { vi.advanceTimersByTime(1); });
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('stale Discard refuses to delete another tab’s newer copy, then follows its storage events', () => {
    const key = seed();
    const h = open();
    writeChoices(key, [other]);
    act(() => h.result.current.discard());
    expect(h.result.current.error).toMatch(/changed/i);
    expect(h.result.current.offer?.list).toEqual([other]);
    expect(readChoices(key)?.list).toEqual([other]);
    writeChoices(key, []);
    notify(key);
    expect(h.result.current.offer).toBeNull();
  });

  it('a late save and subsequent local edit cannot overwrite another tab’s newer write', () => {
    const h = open();
    h.edit(first);
    const key = localStorage.key(0)!;
    const succeed = h.result.current.captureSave();
    writeChoices(key, [other]);
    notify(key);
    act(succeed);
    h.edit(first);
    expect(h.result.current.error).toMatch(/another tab/i);
    expect(readChoices(key)?.list).toEqual([other]);
  });

  it('never writes work from account B into account A when A signs back in to the same sheet', () => {
    const h = open('a');
    h.edit(first);
    const key = localStorage.key(0)!;
    identify('b');
    h.edit(other);
    expect(readChoices(key)?.list).toEqual([first]);
    identify('a');
    expect(readChoices(key)?.list).toEqual([first]);
  });

  it('protects a new copy from another tab even before the first local edit', () => {
    const key = seed();
    const h = open();
    act(() => h.result.current.discard());
    writeChoices(key, [other]);
    h.edit(first);
    expect(readChoices(key)?.list).toEqual([other]);
    expect(h.result.current.error).toMatch(/another tab/i);
  });
});
