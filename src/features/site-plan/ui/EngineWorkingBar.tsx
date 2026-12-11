/**
 * While the engine is still working on the layout, the page says so (owner, 12-04: "If the engine is working to change
 * the layout, you should have a loading bar showing that it's still working"). On a large parcel the first plan takes
 * ~35 s and the comparison of street layouts ~80 s more before a note's pattern can take the sheet; until then the
 * drawing on screen is not the final answer, and nothing said so.
 */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { engineQueue } from '../api/engineGate';

export type EngineWork =
  | { kind: 'queued'; firstLayout?: boolean }
  | { kind: 'drawing' }
  | { kind: 'reworking'; homes?: number | null }
  | { kind: 'checking' }
  | { kind: 'comparing'; note?: string | null }
  | { kind: 'placing'; what?: string | null }
  | { kind: 'searching'; done: number; total: number };

/** What the engine is doing, in the order it matters to the person looking at the sheet; null when it is idle. */
export function engineWork(s: {
  drawing: boolean;
  competition: 'loading' | 'done' | 'error' | null | undefined;
  placing: string | null;
  deep: { done: boolean; stopped: boolean; triesDone: number; triesTotal: number } | null | undefined;
  notePattern?: string | null;
  /** this page's engine calls waiting for an engine slot (engineGate.ts) */
  queued?: number;
  /** the first apartment layout is on the sheet and the engine has not finished comparing it (firstLayout.ts) */
  firstLayout?: boolean;
  /** the zoning context failed and the sheet says so ("Massing blocked — zoning context unavailable") */
  contextFailed?: boolean;
  /** the engine's rework-to-fit is running on the long path, and the homes it is to fit (api/reworkToFit) */
  rework?: { homes?: number | null } | null;
}): EngineWork | null {
  // A failed context is the answer on screen: the bar does not keep counting under it (audit 12-10, 2400 W Heiman St:
  // "The engine is drawing the plan… 105 s" ran for over four minutes under the block).
  if (s.contextFailed) return null;
  if ((s.queued ?? 0) > 0) return s.firstLayout && !s.drawing ? { kind: 'queued', firstLayout: true } : { kind: 'queued' };
  // the rework runs inside the plan request, after the first draw: it is the step to name, not "drawing the plan"
  if (s.rework) return { kind: 'reworking', homes: s.rework.homes ?? null };
  if (s.drawing) return { kind: 'drawing' };
  // live audit 12-10, 2700 Charlotte Ave: the bar cleared at 20 s while the engine's long-running path ran to 67 s
  if (s.firstLayout) return { kind: 'checking' };
  if (s.placing != null) return { kind: 'placing', what: s.placing };
  if (s.competition === 'loading') return { kind: 'comparing', note: s.notePattern ?? null };
  if (s.deep && !s.deep.done && !s.deep.stopped) return { kind: 'searching', done: s.deep.triesDone, total: s.deep.triesTotal };
  return null;
}

export function engineWorkText(w: EngineWork): string {
  switch (w.kind) {
    case 'queued': return w.firstLayout
      ? 'Queued: the plan engine is busy with other plans. This first layout is compared as soon as one finishes; until then it is not priced.'
      : 'Queued: the plan engine is busy with other plans. Yours starts as soon as one finishes.';
    case 'drawing': return 'The engine is drawing the plan…';
    case 'reworking': return `Reworking the site to fit ${w.homes != null && w.homes > 0 ? `${Math.round(w.homes).toLocaleString()} ${Math.round(w.homes) === 1 ? 'home' : 'homes'}` : 'the planned homes'}…`;
    case 'checking': return 'The engine is comparing this first layout with its other layouts. It is not priced until that ends, and it may be replaced.';
    case 'comparing': return w.note
      ? `The engine is comparing street layouts with your note applied (${w.note.replace(/_/g, ' ')}). The layout on screen may still change.`
      : 'The engine is comparing street layouts. The layout on screen may still change.';
    case 'placing': return `Putting the ${w.what ? `${w.what} ` : ''}layout on the sheet…`;
    case 'searching': return `The engine is still searching for a layout with more lots${w.total > 0 ? ` (try ${Math.min(w.done, w.total)} of ${w.total})` : ''}. A better one replaces this plan when found.`;
  }
}

/** How many of this page's engine calls are waiting for an engine slot. */
export function useEngineQueued(): number {
  return useSyncExternalStore(engineQueue.subscribe, engineQueue.waiting, engineQueue.waiting);
}

export function EngineWorkingBar({ work }: { work: EngineWork | null }) {
  const key = work ? work.kind : null;
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // the clock restarts when the engine moves on to a different step
  useEffect(() => { setSince(key ? Date.now() : null); }, [key]);
  useEffect(() => {
    if (!key) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [key]);
  if (!work) return null;
  const secs = since != null ? Math.max(0, Math.round((now - since) / 1000)) : 0;
  const pct = work.kind === 'searching' && work.total > 0 ? Math.round((100 * Math.min(work.done, work.total)) / work.total) : null;
  return (
    <div role="status" aria-live="polite" data-testid="engine-working" data-kind={work.kind}
      className="border-y border-blue-200 bg-blue-50 px-4 py-1.5 text-xs text-blue-900">
      <div className="flex items-center justify-between gap-3">
        <span>{engineWorkText(work)}</span>
        <span className="shrink-0 tabular-nums text-blue-700">{secs} s</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-blue-100" role="progressbar" aria-label="The engine is working on the layout"
        {...(pct != null ? { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct } : { 'aria-valuetext': `${secs} seconds` })}>
        {pct != null
          ? <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${Math.max(4, pct)}%` }} />
          : <div className="h-full w-1/3 rounded-full bg-blue-600" style={{ animation: 'planFeedbackSlide 1.2s ease-in-out infinite' }} />}
      </div>
    </div>
  );
}

export default EngineWorkingBar;
