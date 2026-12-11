import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, HelpCircle } from 'lucide-react';
import type { AccessFinding } from '../api/accessFinding';

const TONE: Record<AccessFinding['state'], string> = {
  needs_verification: 'bg-orange-50 border-orange-200 text-orange-950',
  // two readings that disagree: a reading to check, not a failed check
  conflict: 'bg-sky-50 border-sky-200 text-sky-950',
  verified: 'bg-white border-gray-200 text-gray-700',
};

/**
 * The street-access finding on the plan: the reason it is open, the frontage
 * it concerns (shown on the drawing on request), and what clears it.
 *
 * A full-width strip in the planner's stack of notices, in the page's flow: it takes its own row above the 2D plan, the
 * 3D view and the Grading and Utilities tables, and opens downward, so it never lies over any of them (live audit
 * 12-10, 2400 W Heiman St: as a floating card it hid the "Lots, pads and drives" row of the earthwork table).
 */
const AccessCard: React.FC<{
  finding: AccessFinding;
  highlighted: boolean;
  onHighlight: (on: boolean) => void;
}> = ({ finding, highlighted, onHighlight }) => {
  const [open, setOpen] = useState(false);
  return (
    <div
      data-testid="access-card"
      data-access-state={finding.state}
      role="status"
      className={`border-y px-4 py-1 text-xs ${TONE[finding.state]}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {finding.state === 'needs_verification' ? <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          : finding.state === 'conflict' ? <HelpCircle className="w-3.5 h-3.5 flex-shrink-0" />
          : <CheckCircle2 className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />}
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="access-card-toggle" className="min-w-0 flex-1 font-medium text-left hover:underline">
          {finding.headline}
        </button>
        {finding.frontageLine && (
          <button
            type="button"
            onClick={() => onHighlight(!highlighted)}
            aria-pressed={highlighted}
            data-testid="access-show-frontage"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-current/30 hover:bg-white/60"
          >
            {highlighted ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            {highlighted ? 'Hide frontage' : 'Show frontage'}
          </button>
        )}
      </div>
      {open && (
        <div className="pt-1 pb-1 space-y-1.5" data-testid="access-card-detail">
          <p>{finding.why}</p>
          {finding.clears.length > 0 && (
            <div>
              <div className="font-semibold">What clears this</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {finding.clears.map(c => <li key={c}>{c}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AccessCard;
