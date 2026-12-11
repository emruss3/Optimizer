import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { accessFlag, type PlanChecks } from '../api/planChecks';

/**
 * The flag over priced figures when the plan on the sheet fails its access check: no street on record, a drive that
 * stops short of the street, or parking no car can reach (api/planChecks accessFlag). Nothing is blocked; the figures
 * stand beside the reason they cannot be relied on yet.
 */
const AccessFailBanner: React.FC<{
  checks: PlanChecks | null | undefined;
  onView?: () => void;
  /** the narrow card in the planner's inspector */
  compact?: boolean;
}> = ({ checks, onView, compact = false }) => {
  const flag = accessFlag(checks);
  if (!flag) return null;
  return (
    <div role="alert" data-testid="access-fail-banner" data-check={flag.check.id} data-size={compact ? 'compact' : 'full'}
      className={compact
        ? 'flex items-start gap-1.5 rounded border border-red-300 bg-red-50 px-2 py-1 text-[11px] text-red-900'
        : 'mx-6 mt-4 flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900'}>
      <AlertTriangle className={`${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} mt-0.5 flex-shrink-0`} />
      <span><strong>This plan fails its access check.</strong> {flag.line}</span>
      {onView && <button type="button" className="ml-auto whitespace-nowrap font-semibold underline" data-testid="access-fail-view" onClick={onView}>{compact ? 'View' : 'Open checks'}</button>}
    </div>
  );
};

export default AccessFailBanner;
