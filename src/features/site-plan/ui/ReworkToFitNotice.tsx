import React from 'react';
import { REWORK_TO_FIT_CODE } from '../api/reworkToFit';

/**
 * The line above the sheet when the plan on it was due a rework-to-fit that did not run (api/reworkToFit). It reads
 * the plan's own warning, so the sheet, the Checks tab and a saved plan say the same thing.
 */
const ReworkToFitNotice: React.FC<{ violations: ReadonlyArray<{ code: string; message: string }> }> = ({ violations }) => {
  const warning = violations.find(v => v.code === REWORK_TO_FIT_CODE);
  if (!warning) return null;
  // the first sentence is the headline
  const cut = warning.message.indexOf('. ');
  const headline = cut < 0 ? warning.message : warning.message.slice(0, cut + 1);
  const detail = cut < 0 ? '' : warning.message.slice(cut + 1);
  return (
    <div role="status" data-testid="rework-to-fit-warning" className="border-y border-amber-200 bg-amber-50 px-4 py-1 text-xs text-amber-950">
      <strong>{headline}</strong>{detail}
    </div>
  );
};

export default ReworkToFitNotice;
