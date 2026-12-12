import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Element } from '../../../engine/types';
import { supabase } from '../../../lib/supabase';
import { appearanceRevision, planRevision, type ScheduleKey } from '../scene/buildScene';
import { residentialHomes } from './placement';
import type { HomeAssignment } from './carry';
import { pruneChoices, readChoices, recoveryKey, recoveryLifetime, sameLot, writeChoices, type Draft } from './homeRecovery';

type Session = { user?: { id?: string } } | null;

// A guest draft belongs to this browser. Do not treat an auth error as a guest,
// or move a previous user's open sheet into another account's storage.
function useBrowserActor(parcel: string) {
  const [actor, setActor] = useState<string | null>(supabase ? null : 'guest');
  const sheet = useRef<{ parcel: string; actor: string | null }>();
  useEffect(() => {
    if (!supabase?.auth) return;
    let current = true, eventSeen = false;
    const identify = (session: Session) => {
      if (current) setActor(session === null ? 'guest' : session?.user?.id || null);
    };
    const { data } = supabase.auth.onAuthStateChange((_event: string, session: Session) => {
      eventSeen = true;
      identify(session);
    });
    void supabase.auth.getSession().then((result: { data: { session: Session }; error?: unknown }) => {
      if (!eventSeen && !result.error) identify(result.data.session);
    }).catch(() => { /* No recovery while identity is unknown. */ });
    return () => { current = false; data?.subscription?.unsubscribe?.(); };
  }, []);
  useLayoutEffect(() => {
    if (actor && sheet.current?.parcel !== parcel) sheet.current = { parcel, actor };
    else if (sheet.current?.parcel === parcel && sheet.current.actor !== actor) sheet.current.actor = null;
  }, [actor, parcel]);
  return sheet.current?.parcel === parcel && sheet.current.actor !== actor ? null : actor;
}

type History = {
  past: { elements: Element[]; assignments: HomeAssignment[] }[];
  current: Element[];
};
type RecordAtKey = { key: string; draft: Draft | null };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function useHomeRecovery(parcel: string, elements: Element[], schedule: ScheduleKey,
  history: History | null, assignments: React.RefObject<{ parcel: string; list: HomeAssignment[] }>) {
  const actor = useBrowserActor(parcel);
  // A draft belongs to the sheet before its first edit. Completing the last garage
  // can change the drawing's stall count without changing that original sheet.
  const sheetOrigins = useRef(new WeakMap<Element[], { id?: string; schedule: ScheduleKey }>());
  const active = history?.current === elements ? history : null;
  const base = active?.past[0]?.elements ?? elements;
  const origin = sheetOrigins.current.get(base);
  const { units, stalls, status } = (origin ? origin.schedule : schedule) ?? {};
  const key = useMemo(() => {
    if (!actor || !residentialHomes(base).length) return null;
    const revision = planRevision(base, { units: units ?? null, stalls: stalls ?? null, status: status ?? null });
    return recoveryKey(actor, parcel, JSON.stringify([origin?.id, revision, appearanceRevision(base)]));
  }, [actor, parcel, base, origin?.id, units, stalls, status]);

  const [record, setRecord] = useState<RecordAtKey | null>(null);
  const [error, setError] = useState('');
  const written = useRef<RecordAtKey | null>(null);
  const previous = useRef<History | null>(null);
  useEffect(pruneChoices, []);
  useLayoutEffect(() => {
    previous.current = null;
    written.current = null;
    setError('');
    setRecord(key ? { key, draft: readChoices(key) } : null);
  }, [key]);

  // Only committed history transitions write. Rendering, previewing, reopening
  // and restoring are reads and never buy another 24 hours.
  useLayoutEffect(() => {
    if (!key || !active || active === previous.current || assignments.current?.parcel !== parcel) return;
    previous.current = active;
    const before = active.past[0]?.assignments;
    const changes = before ? assignments.current.list.filter(a => !before.some(b => sameLot(a, b) && same(a, b))) : [];
    const current = readChoices(key);
    if (current && !same(current.list, changes) && !same(written.current?.draft, current)) {
      setError('An earlier edit or another tab has a different browser copy. Save this plan to keep your changes.');
      return;
    }
    if (!same(current?.list ?? [], changes) && !writeChoices(key, changes)) {
      setError('This browser could not keep your choices. Save this plan before leaving.');
      return;
    }
    const next = { key, draft: readChoices(key) };
    written.current = next;
    setRecord(next);
    setError('');
  }, [key, active, assignments, parcel]);

  const draft = key && record?.key === key ? record.draft : null;
  useEffect(() => {
    if (!key) return;
    const refresh = () => setRecord({ key, draft: readChoices(key) });
    const changed = (e: StorageEvent) => { if (!e.key || e.key === key) refresh(); };
    window.addEventListener('storage', changed);
    const timer = draft ? window.setTimeout(refresh, Math.max(0, draft.at + recoveryLifetime - Date.now())) : undefined;
    return () => { window.clearTimeout(timer); window.removeEventListener('storage', changed); };
  }, [key, draft]);

  const offer = !active ? draft : null;
  const check = () => {
    if (!key || !offer) return null;
    const fresh = readChoices(key);
    if (same(offer, fresh)) return fresh;
    setRecord({ key, draft: fresh });
    setError('The browser copy changed or expired. Your drawing has not changed.');
    return null;
  };
  const discard = () => {
    if (!key || !check()) return;
    if (!writeChoices(key, [])) return setError('This browser could not discard the copy.');
    setRecord(null);
    setError('');
  };

  // A save in flight can finish after edits, navigation or another tab's write.
  const captureSave = useCallback(() => {
    const snapshot = written.current;
    return () => {
      if (!snapshot?.draft || !same(snapshot.draft, readChoices(snapshot.key))) return;
      if (writeChoices(snapshot.key, []) && written.current === snapshot) {
        written.current = null;
        setRecord(null);
        setError('');
      }
    };
  }, []);
  return { offer, check, discard, error, setError, sheetOrigins, captureSave };
}
