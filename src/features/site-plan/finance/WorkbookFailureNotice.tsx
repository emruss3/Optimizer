import React from 'react';
import type { WorkbookFailure } from './exportFailure';

/** The lasting notice for a workbook that did not export (see exportFailure). */
export const WorkbookFailureNotice: React.FC<{ failure: WorkbookFailure; onRefresh?: (() => void) | undefined; testId: string }> = ({ failure, onRefresh, testId }) => (
  <p className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert" data-testid={testId} data-stale={failure.stale || undefined}>
    <span>{failure.text}</span>
    {failure.stale && (
      <button type="button" className="rounded-md border border-amber-400 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100" data-testid={`${testId}-refresh`}
        onClick={onRefresh ?? (() => window.location.reload())}>Refresh the page</button>
    )}
  </p>
);
