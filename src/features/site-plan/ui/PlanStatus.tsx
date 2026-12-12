import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ComplianceFinding } from '../api/complianceSummary';
import { conditionalPricing, type PlanFeasibility } from '../api/planFeasibility';
import { checkLine, checksCount, type PlanChecks } from '../api/planChecks';

type Props = {
  subdivision?: boolean;
  findings: ComplianceFinding[];
  feasibility: PlanFeasibility;
  checks: PlanChecks;
  warnings: string[];
  blocked: boolean;
  onChecks: () => void;
  onFlags?: () => void;
  onPedestrian?: () => void;
  children?: ReactNode;
};

const tone = {
  Blocked: 'bg-red-50 text-red-800',
  Review: 'bg-amber-50 text-amber-900',
  Ready: 'bg-emerald-50 text-emerald-800',
};

/** This verdict covers the current concept. Civil verification remains a disclosure even with a screened grade.
 * A review item (for example an unverified sidewalk connection) is not a failed code check. */
export function PlanStatus({ subdivision, findings, feasibility, checks, warnings, blocked, onChecks, onFlags, onPedestrian, children }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open]);

  const gradeScreened = checks.checks.some(c => c.id === 'grading.plan' && c.status === 'pass');
  const review = findings.some(f => f.status !== 'met' && !(f.key === 'terrain' && gradeScreened && f.status === 'review'));
  const unresolved = findings.some(f => f.status === 'unresolved');
  const status = blocked || unresolved || checks.failed.length > 0 || feasibility.state === 'failed' ? 'Blocked'
    : !checks.graded || review || warnings.length || feasibility.state !== 'screened' ? 'Review' : 'Ready';
  const pricing = conditionalPricing(feasibility);
  const notes = [...new Set([...feasibility.reasons, ...warnings])];
  return (
    <div className="relative" ref={root} onKeyDown={event => {
      if (open && event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    }}>
      <button type="button" data-testid="plan-status" ref={button} aria-expanded={open} aria-controls={open ? id : undefined}
        aria-describedby={subdivision ? id + '-checks' : undefined}
        title={subdivision ? checksCount(checks) : undefined}
        className={`rounded-full px-3 py-1 text-sm font-semibold ${tone[status]}`} onClick={() => setOpen(!open)}>
        {status} <span aria-hidden>▾</span>
      </button>
      {/* The graded count describes the single status control even when its menu is closed. */}
      {subdivision && <span className="sr-only" data-testid="kpi-subdivision-verdict" id={id + '-checks'}>{checksCount(checks)}</span>}
      {open && <section id={id} aria-label="Plan status" data-testid="plan-feasibility" data-state={feasibility.state}
        data-revision={feasibility.revision}
        className="fixed right-3 top-24 lg:absolute lg:right-0 lg:top-full z-50 mt-2 max-h-[calc(100dvh-8rem)] w-[26rem] max-w-[90vw] space-y-3 overflow-y-auto rounded-lg border bg-white p-4 text-sm text-gray-800 shadow-xl">
        <p className="font-semibold">{checksCount(checks)}{pricing && ` · ${pricing}`}</p>
        <ul className="list-disc space-y-1 pl-4">
          {checks.failed.map(check => <li className="text-red-800" key={check.id}>{checkLine(check)}</li>)}
          {findings.filter(f => f.key !== 'checks' && f.status !== 'met').map(f => (
            <li key={f.key}><strong>{f.label}</strong> · {f.finding}</li>
          ))}
          {notes.map(note => <li key={note}>{note}</li>)}
        </ul>
        {children}
        <div className="flex flex-wrap gap-3 font-semibold text-blue-700">
          <button type="button" onClick={() => { setOpen(false); onChecks(); }}>Open checks</button>
          {onFlags && <button type="button" onClick={() => { setOpen(false); onFlags(); }}>Show inspector flags</button>}
          {onPedestrian && <button type="button" onClick={() => { setOpen(false); onPedestrian(); }}>Review pedestrian grade</button>}
        </div>
      </section>}
    </div>
  );
}
