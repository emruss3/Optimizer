import { type ReactNode, useMemo, useState } from 'react';

export type PlannerStatusItem = {
  id: string;
  /** Short label on the collapsed status line. */
  summary: string;
  /** Tone for the summary chip. */
  tone?: 'amber' | 'sky' | 'red' | 'emerald';
  /** Full notice body; shown when the rail is expanded. */
  body: ReactNode;
};

const TONE: Record<NonNullable<PlannerStatusItem['tone']>, string> = {
  amber: 'text-amber-950',
  sky: 'text-sky-950',
  red: 'text-red-950',
  emerald: 'text-emerald-950',
};

/**
 * UI-1: one status line above the plan. Notices that used to each take a full
 * strip fold into this rail so the canvas keeps the larger share of the window.
 * Content is preserved — expand to read every notice.
 */
export default function PlannerStatusRail({ items }: { items: readonly PlannerStatusItem[] }) {
  const [open, setOpen] = useState(false);
  const visible = useMemo(() => items.filter(Boolean), [items]);
  if (!visible.length) return null;
  const lead = visible[0]!;
  const more = visible.length - 1;
  return (
    <details
      open={open}
      onToggle={e => setOpen(e.currentTarget.open)}
      data-testid="planner-status-rail"
      data-count={visible.length}
      className="flex-shrink-0 border-b border-amber-200 bg-amber-50 text-sm text-amber-950"
    >
      <summary
        className={`cursor-pointer list-none px-4 py-1.5 [&::-webkit-details-marker]:hidden ${TONE[lead.tone ?? 'amber']}`}
        data-testid="planner-status-summary"
      >
        <span className="font-semibold">{lead.summary}</span>
        {more > 0 && (
          <span className="ml-2 text-xs font-normal text-amber-800" data-testid="planner-status-more">
            +{more} more notice{more === 1 ? '' : 's'}
          </span>
        )}
        <span className="ml-2 text-xs text-amber-700">{open ? 'Hide' : 'Show all'}</span>
      </summary>
      <div className="space-y-2 border-t border-amber-200 px-4 py-2" data-testid="planner-status-list">
        {visible.map(item => (
          <div key={item.id} data-testid={`planner-status-item-${item.id}`} className={TONE[item.tone ?? 'amber']}>
            {item.body}
          </div>
        ))}
      </div>
    </details>
  );
}
