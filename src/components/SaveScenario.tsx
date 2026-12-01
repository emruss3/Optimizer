/**
 * Save the parcel's quick-screen scenario (map-to-underwriting brief, 12-01): the strategy, assumptions, line items,
 * program and the results the screen shows, saved once per click to the signed-in account and, if chosen, one of their
 * projects. A retry reuses the same save id, so a repeated click or a retry after a failure never saves twice. The
 * latest saved scenario for the parcel reopens with the panel.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Save, RotateCcw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { SignInForm } from './SignInForm';
import type { LineItem, Program } from '../lib/costSchema';
import type { SelectedParcel } from '../types/parcel';

export interface SavedScenario {
  id: string;
  name: string;
  strategy: 'for-sale' | 'rental';
  assumptions: Record<string, unknown>;
  line_items: LineItem[];
  project_id: string | null;
  created_at: string;
}

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export const SaveScenario: React.FC<{
  parcel: SelectedParcel;
  strategy: 'for-sale' | 'rental';
  assumptions: Record<string, unknown>;
  lineItems: LineItem[];
  program: Program;
  /** null when nothing is priced (no area): there is nothing to save */
  result: Record<string, unknown> | null;
  onRestore: (s: SavedScenario) => void;
}> = ({ parcel, strategy, assumptions, lineItems, program, result, onRestore }) => {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [authTick, setAuthTick] = useState(0);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [projectId, setProjectId] = useState<string>('');
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; name: string; at: string } | { kind: 'error'; message: string } | { kind: 'signin' }>({ kind: 'idle' });
  const [reopened, setReopened] = useState<SavedScenario | null>(null);
  const saveIdRef = useRef<string>(newId());
  const restoredFor = useRef<number | null>(null);
  const fid = Number(parcel.ogc_fid);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!supabase) { setSignedIn(false); return; }
      const { data } = await supabase.auth.getSession();
      if (!live) return;
      const ok = !!data.session;
      setSignedIn(ok);
      if (!ok) return;
      const [{ data: list }, { data: last }] = await Promise.all([
        supabase.from('projects').select('id, name').order('updated_at', { ascending: false }).limit(50),
        supabase.from('parcel_underwriting_scenarios').select('id, name, strategy, assumptions, line_items, project_id, created_at').eq('ogc_fid', fid).order('created_at', { ascending: false }).limit(1),
      ]);
      if (!live) return;
      setProjects(((list ?? []) as Array<{ id: string; name: string | null }>).map(p => ({ id: p.id, name: p.name ?? 'Untitled project' })));
      const sc = (last ?? [])[0] as SavedScenario | undefined;
      // the latest saved scenario for this parcel reopens once, when the panel opens
      if (sc && restoredFor.current !== fid) {
        restoredFor.current = fid;
        setReopened(sc);
        if (sc.project_id) setProjectId(sc.project_id);
        onRestore(sc);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fid, authTick]);

  const projectName = projects.find(p => p.id === projectId)?.name ?? null;
  const name = `${parcel.address ?? `Parcel ${parcel.parcelnumb ?? fid}`} · ${strategy === 'rental' ? 'Rental' : 'For-sale'} · ${new Date().toLocaleDateString()}`;

  const save = async () => {
    if (!supabase || !result) return;
    if (!signedIn) { setState({ kind: 'signin' }); return; }
    setState({ kind: 'saving' });
    const { error } = await supabase.from('parcel_underwriting_scenarios').insert({
      ogc_fid: fid, project_id: projectId || null, name, strategy,
      assumptions, line_items: lineItems, program, results: result, client_save_id: saveIdRef.current,
    });
    // a retry of a save that did go through meets the unique save id: it is the same save, not a failure
    if (error && error.code !== '23505') { setState({ kind: 'error', message: error.message }); return; }
    setState({ kind: 'saved', name, at: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) });
    saveIdRef.current = newId();
  };

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3" data-testid="uw-save">
      {reopened && (
        <p className="text-[11px] text-gray-600" data-testid="uw-reopened">
          Reopened your saved scenario “{reopened.name}” ({new Date(reopened.created_at).toLocaleString()}).
        </p>
      )}
      {signedIn && (
        <label className="flex items-center gap-2 text-xs text-gray-700">
          Save to
          <select value={projectId} onChange={e => setProjectId(e.target.value)} className="min-w-0 flex-1 rounded border border-gray-300 px-1 py-0.5" data-testid="uw-save-project">
            <option value="">Your account only</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <button type="button" onClick={() => void save()} disabled={!result || state.kind === 'saving'} data-testid="uw-save-button"
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50">
        <Save className="h-4 w-4" />{state.kind === 'saving' ? 'Saving…' : 'Save scenario'}
      </button>
      <p className="text-[11px] text-gray-500" data-testid="uw-save-destination">
        {!result ? 'Nothing is priced, so there is nothing to save.'
          : signedIn ? `Saves to your account${projectName ? ` and the project “${projectName}”` : ''}: ${name}.`
          : 'Saving needs an account.'}
      </p>
      {state.kind === 'saved' && <p className="text-[11px] text-emerald-700" data-testid="uw-save-ok">Saved as “{state.name}” at {state.at}{projectName ? ` in “${projectName}”` : ''}. It reopens with this parcel.</p>}
      {state.kind === 'error' && (
        <p className="flex items-center gap-2 text-[11px] text-red-700" role="alert" data-testid="uw-save-error">
          Not saved: {state.message}
          <button type="button" onClick={() => void save()} className="inline-flex items-center gap-1 underline" data-testid="uw-save-retry"><RotateCcw className="h-3 w-3" />Retry</button>
        </p>
      )}
      {(state.kind === 'signin' || signedIn === false) && state.kind !== 'idle' && (
        <SignInForm intro="Sign in, or create an account, to save this scenario." onSignedIn={() => { setState({ kind: 'idle' }); setAuthTick(t => t + 1); }} testid="uw-save-signin" />
      )}
    </div>
  );
};

export default SaveScenario;
