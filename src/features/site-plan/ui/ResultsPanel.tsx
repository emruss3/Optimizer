import React from 'react';
import type { FeasibilityViolation, SiteMetrics } from '../../../engine/types';
import { headlineRows, type DetailedHeadline } from '../finance/detailedResult';
import { stallsOverRequired, townhomeParkingWords } from './parkingCounts';
import type { TownhomeParking } from '../api/townhomeParking';
import type { ForSaleValues } from '../finance/forSaleModel';
import { modeledSaleBasis } from '../finance/forSalePresentation';

type ResultsPanelProps = {
  metrics: SiteMetrics | null;
  townhomeParking?: TownhomeParking | null;
  townhomeValues?: ForSaleValues | null;
  townhomeAreaPending?: boolean;
  /** The Financials tab's detailed answer for this plan, or null when it has none. */
  detailed: DetailedHeadline | null;
  onOpenFinancials?: () => void;
  isGenerating: boolean;
  violations: FeasibilityViolation[];
  /** The scheme and revision these figures are for. */
  schemeLabel?: string | null;
};

/** A figure the plan reports, or "not reported": the engine's zero is a missing value, not a measurement. */
const reported = (v: number | null | undefined, show: (v: number) => string): string =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? show(v) : 'not reported';

const ResultsPanel: React.FC<ResultsPanelProps> = ({
  metrics,
  townhomeParking,
  townhomeValues,
  townhomeAreaPending,
  detailed,
  onOpenFinancials,
  isGenerating,
  violations,
  schemeLabel,
}) => {
  const town = townhomeParking ? townhomeParkingWords(townhomeParking) : null;
  // Financials uses the active case's heated area, including the weighted mix when phases are priced.
  const perHome = townhomeValues && townhomeParking && !townhomeParking.homeCountConflict && townhomeValues.homes === townhomeParking.homes
    ? modeledSaleBasis(townhomeValues).sf : null;
  const heated = perHome != null && Number.isFinite(perHome) && perHome > 0 && townhomeValues
    ? Math.round(perHome * townhomeValues.homes) : null;
  return (
    <div className="w-full bg-white border border-gray-200 rounded-lg p-4">
      <h3 className="text-lg font-semibold text-gray-900 mb-4">Results</h3>

      {isGenerating && (
        <div className="mb-4 p-3 bg-blue-50 rounded-lg">
          <div className="flex items-center space-x-2">
            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-blue-600" data-testid="results-updating">Updating the plan. The figures below are the previous plan's until this finishes.</span>
          </div>
        </div>
      )}
      <div className={isGenerating ? 'opacity-40' : ''} aria-busy={isGenerating}>

      {!metrics && !detailed && !isGenerating && (
        <div className="text-sm text-gray-600">Generate a plan to see results.</div>
      )}

      {metrics && (
        <div className="space-y-3 text-sm text-gray-700 mb-6">
          <div className="flex justify-between">
            <span className="text-gray-600">FAR</span>
            <span className="font-medium" data-testid="results-far">{reported(metrics.achievedFAR, v => v.toFixed(2))}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-600">Coverage</span>
            <span className="font-medium" data-testid="results-coverage">{reported(metrics.siteCoveragePct, v => `${v.toFixed(1)}%`)}</span>
          </div>
          {(town || stallsOverRequired(metrics) != null) && (
            <div className="flex justify-between gap-2">
              <span className="text-gray-600" title={town ? 'Stalls counted on the plan' : 'Stalls drawn / stalls required by code'}>Stalls</span>
              <span className="font-medium text-right" data-testid="results-stalls">
                {town ? town.countText : stallsOverRequired(metrics)}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-gray-600">Parking Ratio</span>
            <span className="font-medium text-right" data-testid="results-parking-ratio">{town ? town.ratio : metrics.parkingRatio.toFixed(2)}</span>
          </div>
          {town && <p className="text-xs text-gray-600" data-testid="results-parking-basis">{town.detail} · {town.code}</p>}
          {metrics.parkingAngleDeg !== undefined && (
            <div className="flex justify-between">
              <span className="text-gray-600">Parking Angle</span>
              <span className="font-medium">{metrics.parkingAngleDeg}°</span>
            </div>
          )}
          {(metrics.adaStalls != null || metrics.evStalls != null) && (
            <div className="flex justify-between">
              <span className="text-gray-600">ADA / EV stalls</span>
              <span className="font-medium">{metrics.adaStalls ?? 0} / {metrics.evStalls ?? 0}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-gray-600">{town ? 'Gross zoning envelope (SF)' : 'Built SF'}</span>
            <span className="font-medium" data-testid="results-built-sf">{reported(metrics.totalBuiltSF, v => v.toLocaleString())}</span>
          </div>
          {town && <>
            <div className="flex justify-between gap-2">
              <span className="text-gray-600">Priced heated area (SF)</span>
              <span className="font-medium" data-testid="results-heated-sf">{heated?.toLocaleString() ?? (townhomeAreaPending ? 'Loading…' : 'Not available')}</span>
            </div>
            <p className="text-xs text-gray-600" data-testid="results-built-basis">
              {heated != null && perHome != null && townhomeValues
                ? `Financials uses ${townhomeValues.homes.toLocaleString()} homes averaging ${perHome.toLocaleString(undefined, { maximumFractionDigits: 2 })} heated sq ft.`
                : townhomeAreaPending ? 'Loading the heated area from Financials.' : 'Financials has no confirmed heated area for this plan.'}
            </p>
          </>}
          {metrics.totalUnits != null && metrics.totalUnits > 0 && (
            <div className="flex justify-between">
              <span className="text-gray-600">Units</span>
              <span className="font-medium">{metrics.totalUnits}</span>
            </div>
          )}
          {metrics.unitMixSummary && (
            <div className="text-xs text-gray-500 bg-gray-50 rounded px-2 py-1.5">
              {metrics.unitMixSummary}
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-gray-600">Open Space</span>
            <span className="font-medium">{reported(metrics.openSpacePct, v => `${v.toFixed(1)}%`)}</span>
          </div>
        </div>
      )}

      {/* One pro forma (site audit 2026-12-10, NUM-3: "A third pro forma on the Results tab ($76.7M, 6.17%) from a
          legacy model with fixed inputs"). These are the Financials tab's own headline figures, on the same model and
          case; a plan the detailed model has not answered shows no cost or yield here. */}
      {detailed ? (
        <div className="space-y-1" data-testid="results-proforma">
          <h4 className="text-sm font-semibold text-gray-900">Pro forma</h4>
          <p className="text-xs text-gray-500 mb-2" data-testid="results-basis">
            {schemeLabel ? `${schemeLabel}. ` : ''}Detailed model · {detailed.caseName} · the same figures as Financials.
          </p>
          {headlineRows(detailed).map(r => (
            // a worded answer ("No supported bid") is wider than the dock: it wraps against the right edge, under the figures
            <div key={r.key} className="flex justify-between gap-3 text-sm" data-testid={`results-fin-${r.key}`}>
              <span className="text-gray-600">{r.label}</span>
              <span className="text-right font-medium tabular-nums">{r.current}</span>
            </div>
          ))}
        </div>
      ) : metrics && (
        <p className="text-xs text-gray-500" data-testid="results-no-proforma">
          No pro forma for this plan here yet. Cost, income and yield come from the detailed model on the Financials tab.{' '}
          {onOpenFinancials && (
            <button type="button" onClick={onOpenFinancials} className="font-medium text-blue-700 hover:underline" data-testid="results-open-financials">Open Financials →</button>
          )}
        </p>
      )}

      {violations.length > 0 && (
        <div className="mt-6">
          <h4 className="text-sm font-semibold text-gray-900 mb-2">Violations</h4>
          <ul className="space-y-2 text-xs text-red-600">
            {violations.map((violation, index) => (
              <li key={`${violation.code}-${index}`} className="flex justify-between">
                <span>{violation.message}</span>
                {violation.delta !== undefined && (
                  <span className="text-red-500">{violation.delta.toFixed(2)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
    </div>
  );
};

export default ResultsPanel;
