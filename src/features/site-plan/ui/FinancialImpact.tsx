/**
 * Financial impact, beside the plan (proforma workspace reorganization, 2026-12-01). It reads the same proforma
 * result the Financials tab shows (one request, one cache) and sets it against the last saved version of the plan,
 * priced again under the same options. It never prices on its own: the workspace prices once an edit settles.
 */
import React from 'react';
import { ProgressRing } from './ProgressRing';
import { ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react';
import { financialsReasonText, FINANCIALS_NO_SESSION, type FinancialsResult } from '../api/planFinancials';
import { impactRows, noiBasisNote, type ImpactBaseline } from '../api/financialImpact';
import { headlineRows, type DetailedHeadline } from '../finance/detailedResult';
import { returnsLandBasis } from '../finance/supportedLand';
import type { PlanChecks } from '../api/planChecks';
import AccessFailBanner from './AccessFailBanner';

export type ImpactState =
  | { status: 'none'; /** why nothing is priced, when it is not for want of a plan */ why?: string }
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'unavailable'; reason: string }
  | { status: 'done'; result: FinancialsResult };

export type BaselineState =
  | { status: 'none'; why: string }
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'same' }
  | { status: 'done'; result: FinancialsResult };

const TONE: Record<string, string> = { better: 'text-emerald-700', worse: 'text-red-700', same: 'text-gray-500' };

export const FinancialImpact: React.FC<{
  state: ImpactState;
  baseline: BaselineState;
  baselineMeta: ImpactBaseline | null;
  drawnUnits: number | null;
  /** the revision on the sheet now, to tell a moved drawing from an unchanged one */
  revision: string | null;
  /** checks that ask something of the user: an improved return is conditional on them */
  openChecks: number;
  /** the plan's one list of checks: a plan that fails its access check is flagged over its figures */
  checks?: PlanChecks | null;
  collapsed: boolean;
  onToggle: () => void;
  onPrice: () => void;
  onOpenProforma: () => void;
  onViewChecks: () => void;
  /** the detailed model's answer (the Financials tab's): the headline once it is ready (audit db04c14) */
  detailed?: DetailedHeadline | null;
  detailedPending?: boolean;
}> = ({ state, baseline, baselineMeta, drawnUnits, revision, openChecks, collapsed, onToggle, onPrice, onOpenProforma, onViewChecks, detailed = null, detailedPending = false, checks = null }) => {
  const result = state.status === 'done' ? state.result : null;
  const base = baseline.status === 'done' ? baseline.result : null;
  // the detailed model's figures once ready; until then the annual screen's, labelled a preliminary estimate. The change
  // against the saved version is the annual screen's (the saved version is priced that way), and says so.
  const annual = result ? impactRows(result, base) : [];
  const rows = detailed
    ? headlineRows(detailed).map(h => ({ key: h.key, label: h.label, current: h.current, delta: annual.find(a => a.key === h.key)?.delta ?? null, tone: annual.find(a => a.key === h.key)?.tone ?? null, note: undefined as string | undefined }))
    : annual;
  const landBasis = returnsLandBasis(detailed ? detailed.land : result?.uses?.land);
  const financed = result ? (result.unit_program?.units ?? result.units ?? null) : null;
  const unitsDiffer = drawnUnits != null && financed != null && Math.round(drawnUnits) !== Math.round(financed);
  return (
    <section className="rounded-lg border border-blue-200 bg-white text-[12px] shadow-sm" data-testid="financial-impact" data-state={state.status} data-baseline={baseline.status}>
      <button type="button" onClick={onToggle} aria-expanded={!collapsed} data-testid="financial-impact-toggle"
        className="flex w-full items-center justify-between rounded-t-lg bg-blue-50/60 px-3 py-2 text-left">
        <span className="text-sm font-semibold text-gray-900">Financial impact</span>
        {collapsed ? <ChevronDown className="h-4 w-4 text-gray-500" /> : <ChevronUp className="h-4 w-4 text-gray-500" />}
      </button>
      {!collapsed && (
        <div className="space-y-2 px-3 py-2">
          {state.status === 'none' && <p className="text-gray-500">{state.why ?? 'No plan on the sheet to price yet.'}</p>}
          {state.status === 'idle' && (
            <div className="space-y-1.5">
              <p className="text-gray-600">This plan has not been priced.</p>
              <button type="button" onClick={onPrice} className="rounded border border-gray-300 bg-white px-2 py-0.5 hover:bg-gray-50" data-testid="financial-impact-price">Price this plan</button>
            </div>
          )}
          {state.status === 'loading' && (
            <div className="flex items-center gap-3 py-1" data-testid="financial-impact-recalculating" role="status">
              <ProgressRing label="Recalculating" typicalMs={4000} size={40} testid="impact-progress" className="!flex-row" />
              <p className="text-gray-600">The figures return once the engine has priced this revision.</p>
            </div>
          )}
          {state.status === 'error' && (
            <div className="space-y-1.5">
              <p className="text-red-700">The proforma could not be fetched: {state.error}</p>
              <button type="button" onClick={onPrice} className="rounded border border-gray-300 bg-white px-2 py-0.5 hover:bg-gray-50">Try again</button>
            </div>
          )}
          {state.status === 'unavailable' && (
            state.reason === FINANCIALS_NO_SESSION || state.reason === 'sign_in_required'
              ? <p className="text-gray-600" data-testid="financial-impact-signin">{FINANCIALS_NO_SESSION} <button type="button" className="text-blue-700 underline" onClick={onOpenProforma}>Sign in from Financials</button></p>
              : <p className="text-amber-800">No proforma for this plan: {financialsReasonText(state.reason)}</p>
          )}
          {result && (
            <>
              <div className="text-[10.5px] text-gray-500" data-testid="financial-impact-basis">
                {result.model ?? 'Proforma'} · {baselineMeta ? <>against saved “{baselineMeta.name}”, same options</> : 'no saved version to compare'}
              </div>
              <div className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${detailed ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`} data-testid="financial-impact-source">
                {detailed ? `Detailed model · ${detailed.caseName} · the same figures as Financials` : detailedPending ? 'Preliminary estimate · the detailed model is running' : 'Preliminary estimate (annual screen)'}
              </div>
              {landBasis && <div className="text-[10.5px] font-semibold text-gray-700" data-testid="financial-impact-land-basis">Returns {landBasis}</div>}
              <table className="w-full tabular-nums">
                <thead className="text-[10.5px] text-gray-500"><tr><th className="text-left font-normal">Metric</th><th className="text-right font-normal">Current</th><th className="text-right font-normal">{detailed ? 'Δ vs saved (prelim.)' : 'Δ vs saved'}</th></tr></thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.key} className="border-t border-gray-100" data-testid={`financial-impact-${r.key}`} title={r.note}>
                      <td className="py-0.5 text-gray-700">{r.label}</td>
                      <td className={`py-0.5 text-right ${r.current === 'Not modeled' ? 'text-gray-400' : 'text-gray-900'}`}>{r.current}</td>
                      <td className={`py-0.5 text-right ${r.tone ? TONE[r.tone] : 'text-gray-400'}`}>
                        {r.delta ?? (r.current === 'Not modeled' ? '' : baseline.status === 'loading' ? '…' : '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!detailed && noiBasisNote(result) && <p className="text-[10.5px] text-gray-600" data-testid="financial-impact-noi-basis">{noiBasisNote(result)}</p>}
              <p className="text-[10.5px] text-gray-500" data-testid="financial-impact-baseline-note">
                {baseline.status === 'none' ? baseline.why
                  : baseline.status === 'same'
                    ? (baselineMeta?.revision && revision && baselineMeta.revision !== revision
                      ? `The drawing changed (revision ${revision}), but not in what the proforma prices: the units and floor area are as saved.`
                      : 'The plan on the sheet is the saved version: nothing has changed.')
                  : baseline.status === 'loading' ? 'Pricing the saved version under the same options…'
                  : baseline.status === 'error' ? `The saved version could not be priced: ${baseline.error}`
                  : 'Supported land price: not modeled by the proforma yet.'}
              </p>
              {unitsDiffer && <p className="text-[10.5px] text-gray-600" data-testid="financial-impact-units">Financed {financed} units; {drawnUnits} drawn on the plan.</p>}
            </>
          )}
          <AccessFailBanner compact checks={checks} onView={onViewChecks} />
          {openChecks > 0 && (
            <div className="flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-900" data-testid="financial-impact-checks">
              <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
              <span>{openChecks} open check{openChecks === 1 ? '' : 's'}: returns hold only if they resolve.</span>
              <button type="button" className="ml-auto text-blue-700 underline" onClick={onViewChecks}>View</button>
            </div>
          )}
          <div className="flex justify-end">
            <button type="button" className="text-[11.5px] font-medium text-blue-700 hover:underline" onClick={onOpenProforma} data-testid="financial-impact-open">Open pro forma →</button>
          </div>
        </div>
      )}
    </section>
  );
};

export default FinancialImpact;
