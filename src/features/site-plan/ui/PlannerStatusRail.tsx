import { type ReactNode, useEffect, useMemo, useState } from 'react';

export type PlannerStatusItem = {
  id: string;
  /** Short label on the collapsed status line. */
  summary: string;
  /** Tone for the summary chip and rail chrome. */
  tone?: 'amber' | 'sky' | 'red' | 'emerald';
  /** Full notice body; shown when the rail is expanded. */
  body: ReactNode;
};

const TONE_TEXT: Record<NonNullable<PlannerStatusItem['tone']>, string> = {
  amber: 'text-amber-950',
  sky: 'text-sky-950',
  red: 'text-red-950',
  emerald: 'text-emerald-950',
};

const TONE_RAIL: Record<NonNullable<PlannerStatusItem['tone']>, string> = {
  amber: 'border-amber-200 bg-amber-50 text-amber-950',
  sky: 'border-sky-200 bg-sky-50 text-sky-950',
  red: 'border-red-200 bg-red-50 text-red-950',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-950',
};

const TONE_MUTED: Record<NonNullable<PlannerStatusItem['tone']>, string> = {
  amber: 'text-amber-800',
  sky: 'text-sky-800',
  red: 'text-red-800',
  emerald: 'text-emerald-800',
};

const SEVERITY: Record<NonNullable<PlannerStatusItem['tone']>, number> = {
  red: 0,
  amber: 1,
  sky: 2,
  emerald: 3,
};

/** Sort so red / alert notices lead; never bury a failure under an amber summary. */
export function sortPlannerStatusItems(items: readonly PlannerStatusItem[]): PlannerStatusItem[] {
  return [...items].filter(Boolean).sort(
    (a, b) => (SEVERITY[a.tone ?? 'amber'] - SEVERITY[b.tone ?? 'amber']) || 0,
  );
}

/**
 * UI-1: one status line above the plan. Notices that used to each take a full
 * strip fold into this rail so the canvas keeps the larger share of the window.
 * Content is preserved — expand to read every notice. Red/alert items sort first,
 * tint the rail, and open the list so Retry / actions stay visible.
 */
export default function PlannerStatusRail({ items }: { items: readonly PlannerStatusItem[] }) {
  const visible = useMemo(() => sortPlannerStatusItems(items), [items]);
  const hasAlert = visible.some(i => i.tone === 'red');
  const alertKey = visible.filter(i => i.tone === 'red').map(i => i.id).join('|');
  const [open, setOpen] = useState(hasAlert);
  useEffect(() => {
    if (hasAlert) setOpen(true);
  }, [hasAlert, alertKey]);
  if (!visible.length) return null;
  const lead = visible[0]!;
  const leadTone = lead.tone ?? 'amber';
  const more = visible.length - 1;
  return (
    <details
      open={open}
      onToggle={e => setOpen(e.currentTarget.open)}
      data-testid="planner-status-rail"
      data-count={visible.length}
      data-tone={leadTone}
      data-alert={hasAlert ? 'true' : 'false'}
      className={`flex-shrink-0 border-b text-sm ${TONE_RAIL[leadTone]}`}
    >
      <summary
        className={`cursor-pointer list-none px-4 py-1.5 [&::-webkit-details-marker]:hidden ${TONE_TEXT[leadTone]}`}
        data-testid="planner-status-summary"
      >
        <span className="font-semibold">{lead.summary}</span>
        {more > 0 && (
          <span className={`ml-2 text-xs font-normal ${TONE_MUTED[leadTone]}`} data-testid="planner-status-more">
            +{more} more notice{more === 1 ? '' : 's'}
          </span>
        )}
        <span className={`ml-2 text-xs ${TONE_MUTED[leadTone]}`}>{open ? 'Hide' : 'Show all'}</span>
      </summary>
      <div className={`space-y-2 border-t px-4 py-2 ${leadTone === 'red' ? 'border-red-200' : leadTone === 'sky' ? 'border-sky-200' : leadTone === 'emerald' ? 'border-emerald-200' : 'border-amber-200'}`} data-testid="planner-status-list">
        {visible.map(item => (
          <div key={item.id} data-testid={`planner-status-item-${item.id}`} className={TONE_TEXT[item.tone ?? 'amber']}>
            {item.body}
          </div>
        ))}
      </div>
    </details>
  );
}
