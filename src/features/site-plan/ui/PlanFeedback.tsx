// The site planner's feedback box (owner, 2026-11-27): "Claude should take the feedback into account and update the
// site. It should use that guidance on future sites, not just that specific one. This is the generative feedback loop."
//
// Write what is wrong with the plan. Claude reads it with the plan on screen (and a picture of the view) and the
// settings the engine takes, and answers with what to change; the plan is redrawn with it at once (Undo returns to the
// plan before). The note is stored with how widely it applies: this parcel, plans in its zoning district, this kind
// of housing, or every plan. Each new site's first plan starts from the guidance that reaches it (SiteWorkspace).
import { SignInForm } from '../../../components/SignInForm';
import { useCallback, useEffect, useState } from 'react';
import { clearSfV1CandidatesCache } from '../api/sfV1Plan';
import {
  describeChanges, fetchFeedbackContext, fetchFeedbackLevers, FEEDBACK_NEEDS_SIGN_IN, requestPlanFeedback, startFeedbackSession, saveFeedback, setFeedbackScope, setFeedbackStatus,
  type FeedbackChanges, type FeedbackContext, type FeedbackLevers, type FeedbackReading,
} from '../api/planFeedback';

type Scope = FeedbackReading['scope'];

export interface PlanFeedbackProps {
  ogcFid: number | null;
  zoning: string | null;
  product: string;
  generator: string | null;
  revision: string | null;
  view: '2d' | '3d';
  selection: { id: string; label: string | null; type: string } | null;
  /** The plan as the model reads it, built when the note is sent. */
  plan: () => Record<string, unknown>;
  /** A picture of the view, or null. */
  capture: () => string | null;
  /** The engine on screen takes settings from feedback (the by-right subdivision). */
  canApply: boolean;
  /** Redraw this plan with the changes; returns what to go back to. */
  /** the planner is drawing (a redraw after Claude's changes shows its progress here) */
  redrawing?: boolean;
  /** the settings set to ask the engine for, when it differs from the product (a podium plan: multifamily_podium) */
  leversProduct?: string;
  onApply: (changes: FeedbackChanges) => unknown;
  /** the redraw the planner ran for the last applied change: started, finished or failed (a redraw can finish within one
   *  update, so 'redrawing' alone can miss it) */
  run?: FeedbackRun | null;
  /** Go back to the plan before a change. */
  onRevert: (before: unknown) => void;
}

export interface FeedbackRun { seq: number; status: 'running' | 'done' | 'error'; error: string | null; startedAt: number }

type Phase =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'read'; reading: FeedbackReading; id: string | null; status: string; scope: Scope; before: unknown; revisionAt: string | null; appliedAt: number }
  | { kind: 'error'; message: string };

const statusFor = (scope: Scope): 'kept' | 'applied' => (scope === 'parcel' ? 'kept' : 'applied');

export function PlanFeedback(props: PlanFeedbackProps) {
  const { ogcFid, zoning, product, generator, revision, view, selection, plan, capture, canApply, onApply, onRevert } = props;
  const redrawing = props.redrawing === true;
  const leversProduct = props.leversProduct ?? product;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [levers, setLevers] = useState<FeedbackLevers | null>(null);
  const [context, setContext] = useState<FeedbackContext | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  // whether the planner started redrawing after Claude's changes were applied (owner, 12-01: "I can't tell if anything
  // is actually happening"): the outcome line follows the redraw from start to the new revision
  const [sawRedraw, setSawRedraw] = useState(false);
  useEffect(() => { if (redrawing) setSawRedraw(true); }, [redrawing]);
  // the run that belongs to the change on screen, and a clock while it is open
  const appliedAt = phase.kind === 'read' ? phase.appliedAt : null;
  const run = props.run && appliedAt != null && props.run.startedAt >= appliedAt - 1000 ? props.run : null;
  const [now, setNow] = useState(() => Date.now());
  const settled = run?.status === 'done' || run?.status === 'error';
  const [settledAt, setSettledAt] = useState<number | null>(null);
  useEffect(() => { setSettledAt(settled ? Date.now() : null); }, [settled, run?.seq]);
  const ticking = appliedAt != null && (!settled || (settledAt != null && now - settledAt < 2000));
  useEffect(() => {
    if (!ticking) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [ticking]);

  const scopeWords: Record<Scope, string> = {
    parcel: 'this parcel only',
    district: zoning ? `every ${zoning} site` : 'every site in this zoning district',
    product: product === 'single_family' ? 'every single-family site' : product === 'townhome' ? 'every townhome site' : product === 'multifamily' ? 'every apartment site' : 'this kind of housing',
    all: 'every site',
  };

  // on opening: the signed-in session (no guest session is ever started: anonymous sign-in stays off), what the engine accepts,
  // and what has been said before
  // set after a sign-in from the panel itself: the session is read again
  const [authTick, setAuthTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void (async () => {
      const token = await startFeedbackSession();
      if (!live) return;
      setSignedIn(!!token);
      if (!token || ogcFid == null) return;
      const [l, c] = await Promise.all([fetchFeedbackLevers(canApply ? leversProduct : 'other'), fetchFeedbackContext(ogcFid, zoning, product)]);
      if (!live) return;
      setLevers(l);
      setContext(c);
    })();
    return () => { live = false; };
  }, [open, ogcFid, zoning, product, leversProduct, canApply, authTick]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const send = useCallback(async () => {
    const text = note.trim();
    if (text.length < 3 || ogcFid == null) return;
    setPhase({ kind: 'sending' });
    const lv = levers ?? { product, patterns: [], settings: [] };
    try {
      const reading = await requestPlanFeedback({ note: text, plan: plan(), levers: canApply ? lv : { ...lv, patterns: [], settings: [] }, prior: context ?? {}, image: capture() });
      // a saved note changes what the engine draws for this parcel (and maybe others): the next competition asks afresh
      clearSfV1CandidatesCache();
      const id = await saveFeedback({
        note: text, ogc_fid: ogcFid, zoning, product, generator, plan_revision: revision, view, selection,
        reading: { reading: reading.reading, reply: reading.reply, why_not: reading.whyNot, engine_can_change: reading.engineCanChange },
        scope: reading.scope, category: reading.category, lesson: reading.lesson, changes: reading.changes, model: reading.model,
      });
      // Claude's changes take effect at once: the plan is redrawn with them, and the note becomes guidance
      let before: unknown = null, status = 'open';
      const appliedAt = Date.now();
      setSawRedraw(false);
      if (reading.engineCanChange && canApply && reading.changes) {
        before = onApply(reading.maximizeUnits ? { ...reading.changes, maximize: true, patterns: levers?.patterns ?? [] } : reading.changes);
        status = statusFor(reading.scope);
        if (id) await setFeedbackStatus(id, statusFor(reading.scope), revision);
      }
      setPhase({ kind: 'read', reading, id, status, scope: reading.scope, before, revisionAt: revision, appliedAt });
      setNote('');
    } catch (err) {
      setPhase({ kind: 'error', message: err instanceof Error ? err.message : 'The note could not be sent.' });
    }
  }, [note, ogcFid, levers, product, plan, canApply, context, capture, zoning, generator, revision, view, selection, onApply]);

  const undo = useCallback(async () => {
    if (phase.kind !== 'read') return;
    onRevert(phase.before);
    if (phase.id) await setFeedbackStatus(phase.id, 'dismissed');
    setPhase({ ...phase, status: 'dismissed' });
  }, [phase, onRevert]);

  const rescope = useCallback(async (scope: Scope) => {
    if (phase.kind !== 'read') return;
    const applied = phase.status === 'kept' || phase.status === 'applied';
    setPhase({ ...phase, scope, status: applied ? statusFor(scope) : phase.status });
    if (!phase.id) return;
    await setFeedbackScope(phase.id, scope);
    if (applied) await setFeedbackStatus(phase.id, statusFor(scope));
  }, [phase]);

  const reading = phase.kind === 'read' ? phase.reading : null;
  const lines = reading && levers ? describeChanges(reading.changes, levers) : [];
  const guidanceHere = context?.guidance?.length ?? 0;
  const repeated = (context?.lessons ?? []).filter(l => l.times > 1).slice(0, 3);
  const changed = phase.kind === 'read' && (phase.status === 'applied' || phase.status === 'kept');

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="plan-feedback"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        title="AI editor: tell Claude what to change. It updates this plan and carries the guidance to later sites"
        className={`px-3 py-1.5 rounded-lg border text-sm ${open ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}
      >
        AI editor
      </button>
      {open && (
        <div role="dialog" aria-label="AI editor" data-testid="plan-feedback-panel" data-escape-self className="absolute right-0 top-10 z-50 w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-gray-200 bg-white p-3 shadow-xl text-sm text-gray-800">
          <div className="flex items-center justify-between mb-2">
            <strong className="text-[13px]">What should change on this plan?</strong>
            <button type="button" className="text-gray-500 hover:text-gray-800" aria-label="Close" onClick={() => setOpen(false)}>×</button>
          </div>
          {signedIn === false ? (
            // no one is signed in: feedback goes with an account (owner, 2026-11-30: anonymous sign-in stays off)
            <div data-testid="plan-feedback-unavailable">
              <p className="text-gray-600 mb-2">{FEEDBACK_NEEDS_SIGN_IN}</p>
              <SignInForm intro="Sign in, or create an account, to use the AI editor." onSignedIn={() => setAuthTick(t => t + 1)} testid="plan-feedback-signin" />
            </div>
          ) : (
            <>
              <p className="text-[11.5px] text-gray-500 mb-1.5">
                Claude reads your note with {selection ? `${selection.label ?? selection.type} selected on ` : ''}this plan and a picture of the {view === '3d' ? '3D view' : 'plan view'},
                then updates the plan. The engine redraws and checks everything it changes.{canApply && guidanceHere > 0 ? ` ${guidanceHere} earlier note${guidanceHere === 1 ? '' : 's'} already guide${guidanceHere === 1 ? 's' : ''} sites like this one.` : ''}
              </p>
              {context?.author_steers === false && (
                // only trusted accounts' notes steer the engine (owner, 2026-11-30): this one changes what this user sees
                <p className="text-[11px] text-amber-800 mb-1.5" data-testid="plan-feedback-not-steering">
                  Your note changes the plan you see here. It is saved, but it does not steer the engine's default plans: only the owner's notes do.
                </p>
              )}
              <textarea
                data-testid="plan-feedback-note"
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={4}
                maxLength={4000}
                placeholder="e.g. The street serves only two lots on the north side; lots should face the street on both sides."
                className="w-full rounded-lg border border-gray-300 p-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-slate-400"
              />
              <div className="mt-1.5 flex items-center justify-end">
                <button
                  type="button"
                  data-testid="plan-feedback-send"
                  disabled={note.trim().length < 3 || phase.kind === 'sending' || ogcFid == null}
                  onClick={() => void send()}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-white disabled:opacity-40"
                >
                  {phase.kind === 'sending' ? 'Claude is reading…' : 'Update the plan'}
                </button>
              </div>
              {!canApply && !(phase.kind === 'read' && phase.before !== null) && (
                <p className="mt-1.5 text-[11px] text-gray-500">This plan&rsquo;s engine takes no settings from feedback: the note is recorded for the engine and carried into later notes, and Claude says what would need to change.</p>
              )}
              {phase.kind === 'error' && <p className="mt-2 text-red-700" data-testid="plan-feedback-error">{phase.message}</p>}
              {reading && phase.kind === 'read' && (
                <div className="mt-3 rounded-lg bg-slate-50 border border-slate-200 p-2.5" data-testid="plan-feedback-reading" data-status={phase.status}>
                  <OutcomeLine changed={changed} dismissed={phase.status === 'dismissed'} redrawing={redrawing || run?.status === 'running'} sawRedraw={sawRedraw || settled}
                    elapsedSec={Math.max(0, Math.round((now - phase.appliedAt) / 1000))}
                    runError={run?.status === 'error' ? (run.error ?? 'the engine call failed') : null}
                    settling={settled && settledAt != null && now - settledAt < 1500}
                    newRevision={!!revision && revision !== phase.revisionAt} count={lines.length}
                    why={reading.engineCanChange ? null : (reading.whyNot ?? null)} />
                  <p className="font-medium">{reading.reading}</p>
                  <p className="mt-1.5">{reading.reply}</p>
                  {lines.length > 0 && (
                    <>
                      <p className="mt-1.5 text-[12px] font-medium text-gray-700">{changed ? 'Redrawn with' : phase.status === 'dismissed' ? 'Undone' : 'Proposed'}</p>
                      <ul className="list-disc pl-5 text-[12.5px]" data-testid="plan-feedback-changes">
                        {lines.map(l => <li key={l}>{l}</li>)}
                      </ul>
                    </>
                  )}
                  {!reading.engineCanChange && reading.whyNot && <p className="mt-1.5 text-[12px] text-gray-600">{reading.whyNot}</p>}
                  {phase.status !== 'dismissed' && (
                    <label className="mt-2 flex items-center gap-1.5 text-[12px] text-gray-700">
                      {changed ? 'Use this on' : 'Recorded for'}
                      <select data-testid="plan-feedback-scope" value={phase.scope} onChange={e => void rescope(e.target.value as Scope)} className="rounded border border-gray-300 bg-white px-1 py-0.5">
                        {(['parcel', 'district', 'product', 'all'] as Scope[]).map(s => <option key={s} value={s}>{scopeWords[s]}</option>)}
                      </select>
                    </label>
                  )}
                  {reading.lesson && phase.status !== 'dismissed' && <p className="mt-1 text-[11.5px] text-gray-500">Lesson: {reading.lesson}</p>}
                  {!phase.id && <p className="mt-1 text-[11.5px] text-amber-800">Not saved: the store did not answer, so later sites will not see this note.</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {changed && <button type="button" data-testid="plan-feedback-undo" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1" onClick={() => void undo()}>Undo this change</button>}
                    {changed && (
                      <span className="text-[11.5px] text-emerald-800" data-testid="plan-feedback-carries">
                        {phase.scope === 'parcel' ? 'Later plans of this parcel start from these settings.' : `From now on, ${scopeWords[phase.scope]} starts from these settings when that keeps every home.`}
                      </span>
                    )}
                    {phase.status === 'dismissed' && <span className="text-[12px] text-gray-600">Undone. The note stays on record but guides no other site.</span>}
                  </div>
                </div>
              )}
              {repeated.length > 0 && (
                <div className="mt-3 text-[11.5px] text-gray-600" data-testid="plan-feedback-repeated">
                  <p className="font-medium text-gray-700">Raised more than once</p>
                  <ul className="list-disc pl-5">
                    {repeated.map(l => <li key={`${l.scope}|${l.lesson}`}>{l.lesson} ({l.times} times, {l.parcels} parcel{l.parcels === 1 ? '' : 's'})</li>)}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** What happened to the plan, first and in plain words. While the redraw runs it shows a moving bar and the seconds
 *  so far (owner, 12-01: "I can't tell if it's actually working or not ... We need a loading bar"). */
export function OutcomeLine(p: { changed: boolean; dismissed: boolean; redrawing: boolean; sawRedraw: boolean; newRevision: boolean; count: number; why: string | null;
  elapsedSec?: number; runError?: string | null; settling?: boolean }) {
  const secs = p.elapsedSec != null ? ` · ${p.elapsedSec} s` : '';
  const box = (tone: 'blue' | 'green' | 'amber' | 'gray', text: string, state: string, busy = false) => (
    <div className={`mb-2 rounded-md px-2 py-1.5 text-[12.5px] font-semibold ${tone === 'blue' ? 'bg-blue-50 text-blue-800' : tone === 'green' ? 'bg-emerald-50 text-emerald-800' : tone === 'amber' ? 'bg-amber-50 text-amber-900' : 'bg-gray-100 text-gray-700'}`}
      role="status" data-testid="plan-feedback-outcome" data-state={state}>
      <p>{text}</p>
      {busy && (
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-100" role="progressbar" aria-label="Redrawing the plan" aria-valuetext={`${p.elapsedSec ?? 0} seconds`} data-testid="plan-feedback-progress">
          <div className="h-full w-1/3 rounded-full bg-blue-600" style={{ animation: 'planFeedbackSlide 1.2s ease-in-out infinite' }} />
        </div>
      )}
    </div>
  );
  if (p.dismissed) return box('gray', 'Change undone: the plan is back to how it was.', 'undone');
  if (!p.changed) return box('amber', `No change to the plan.${p.why ? ` ${p.why}` : ' None of the settings this plan takes can do what the note asks, so the note is recorded instead.'}`, 'unchanged');
  if (p.newRevision && !p.redrawing) return box('green', 'Plan redrawn with these settings. The drawing, 3D view and figures now show the new revision.', 'redrawn');
  if (p.runError) return box('amber', `The redraw failed: ${p.runError}. The plan on screen is unchanged; Undo this change or try the note again.`, 'failed');
  if (p.redrawing || p.settling) return box('blue', `Redrawing the plan with ${p.count} setting change${p.count === 1 ? '' : 's'}…${secs}`, 'redrawing', true);
  if (p.newRevision) return box('green', 'Plan redrawn with these settings. The drawing, 3D view and figures now show the new revision.', 'redrawn');
  if (p.sawRedraw) return box('amber', 'The redraw finished without a new plan: the engine returned the same layout for these settings, so nothing on the sheet changed.', 'same');
  return box('blue', `Starting the redraw…${secs}`, 'starting', true);
}

export default PlanFeedback;

