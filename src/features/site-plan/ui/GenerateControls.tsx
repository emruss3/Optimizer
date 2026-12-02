import React from 'react';

type GenerateControlsProps = {
  status: 'loading' | 'ready' | 'invalid';
  isGenerating: boolean;
  onGenerate: () => void;
  onGenerateAlternatives: () => void;
  /** Brief Phase 2: market-grounded SF lot fit (fails soft if RPC is absent) */
  onGenerateLots?: () => void;
  isGeneratingLots?: boolean;
  lotFitSummary?: string | null;
  /**
   * When the canvas PlanActions bar already shows Recalculate / Another option,
   * hide the duplicate Generate / Alternatives pair here.
   */
  omitPrimaryActions?: boolean;
  /**
   * Specific reason when status is invalid (missing SP, compile failure, etc.).
   * Prefer this over the generic "Invalid parcel data" label.
   */
  invalidReason?: string | null;
};

const statusCopy: Record<GenerateControlsProps['status'], string> = {
  loading: 'Loading envelope…',
  ready: 'Ready to generate',
  invalid: 'Invalid parcel data'
};

const GenerateControls: React.FC<GenerateControlsProps> = ({
  status,
  isGenerating,
  onGenerate,
  onGenerateAlternatives,
  onGenerateLots,
  isGeneratingLots,
  lotFitSummary,
  omitPrimaryActions = false,
  invalidReason = null,
}) => {
  // Envelope `loading` is not a Lot Fit blocker: SF lot fit used to run while the
  // envelope was still settling (fallback inset / auto-plan). Only `invalid`
  // (missing SP, bad parcel) disables Lot Fit. Generate / Alternatives still need ready.
  const generateBlocked = status !== 'ready';
  const lotFitBlocked = status === 'invalid';
  const statusMessage = status === 'invalid' && invalidReason
    ? invalidReason
    : statusCopy[status];
  return (
    <div className="space-y-2">
      {!omitPrimaryActions && (
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={onGenerate}
            disabled={generateBlocked || isGenerating}
            title={generateBlocked ? statusMessage : undefined}
            className="px-3 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {isGenerating ? 'Generating…' : 'Generate'}
          </button>
          <button
            onClick={onGenerateAlternatives}
            disabled={generateBlocked}
            title={generateBlocked ? statusMessage : undefined}
            className="px-3 py-2 text-sm bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 disabled:opacity-50"
          >
            Alternatives
          </button>
        </div>
      )}
      {!omitPrimaryActions && generateBlocked && (
        <div className="text-xs text-gray-500" data-testid="generate-status" role="status">{statusMessage}</div>
      )}
      {onGenerateLots && (
        <>
          <button
            onClick={onGenerateLots}
            disabled={isGeneratingLots || lotFitBlocked}
            title={lotFitBlocked ? statusMessage : undefined}
            className="w-full px-3 py-2 text-sm bg-emerald-50 text-emerald-700 rounded-lg hover:bg-emerald-100 disabled:opacity-50"
          >
            {isGeneratingLots ? 'Fitting lots…' : 'Generate Lot Fit (SF)'}
          </button>
          {lotFitBlocked && (
            <p className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1.5" data-testid="lot-fit-blocked" role="status">
              Lot fit stays disabled: {statusMessage}
            </p>
          )}
          {lotFitSummary && (
            <p className="text-xs text-gray-600 bg-gray-50 rounded px-2 py-1.5">{lotFitSummary}</p>
          )}
        </>
      )}
    </div>
  );
};

export default GenerateControls;
