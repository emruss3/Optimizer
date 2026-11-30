/**
 * Compare plan types (joint optimization, 2026-11-30): every plan type the parcel allows, generated fresh and priced by
 * the same proforma, and the frontier between most homes and best yield on cost (owner ruling: yield on cost decides).
 * Homes for sale earn no stabilized income, so they sit beside the frontier, compared on margin, never silently dropped.
 */
import React, { useCallback, useState } from 'react';
import { ALTERNATIVE_LABEL, FINANCIALS_NO_SESSION, fetchPlanFrontier, pct, usd, type PlanAlternative, type PlanFrontier } from '../api/planFinancials';
import { SignInForm } from '../../../components/SignInForm';

const label = (a: string) => ALTERNATIVE_LABEL[a] ?? a.replace(/_/g, ' ');
const thin = (a: PlanAlternative) => (a.basis_flags ?? []).filter(f => /^(pricing_confidence_low|pricing_confidence_insufficient|too_few_new_home|no_local)/.test(f) || /no local comp set/i.test(f));

export const PlanFrontierCard: React.FC<{ ogcFid: number | null; holdYears?: number | undefined }> = ({ ogcFid, holdYears }) => {
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'done'; data: PlanFrontier | null }>({ status: 'idle', data: null });
  const run = useCallback(() => {
    if (ogcFid == null) return;
    setState({ status: 'loading', data: null });
    fetchPlanFrontier(ogcFid, holdYears ? { hold_years: holdYears } : {})
      .then(data => setState({ status: 'done', data }))
      .catch(err => setState({ status: 'done', data: { available: false, reason: String(err) } }));
  }, [ogcFid, holdYears]);
  const d = state.data;
  const onFrontier = new Set((d?.frontier ?? []).map(a => a.alt));
  return (
    <div className="rounded border border-gray-200 p-2 text-[11px]" data-testid="plan-frontier" data-state={state.status}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="font-semibold text-gray-800 text-[12px]">Compare plan types</div>
        <button type="button" onClick={run} disabled={state.status === 'loading' || ogcFid == null}
          className="rounded border border-gray-300 bg-white px-2 py-0.5 hover:bg-gray-50 disabled:opacity-50" data-testid="plan-frontier-run">
          {state.status === 'loading' ? 'Drawing and pricing…' : state.status === 'done' ? 'Compare again' : 'Compare'}
        </button>
      </div>
      <p className="text-gray-500 mt-0.5">
        Draws every plan type this parcel allows (garden apartments, fewer stories, podium, wrap, townhomes, single-family), prices each with the same
        proforma, and shows which give the most homes and which the best yield on cost. Takes about half a minute.
      </p>
      {state.status === 'done' && d && !d.available && (
        d.reason === FINANCIALS_NO_SESSION ? (
          <div className="mt-1.5 max-w-xs" data-testid="plan-frontier-signin">
            <p className="text-gray-600 mb-1">{FINANCIALS_NO_SESSION}</p>
            <SignInForm intro="Sign in, or create an account, to compare plan types." onSignedIn={run} testid="plan-frontier-signin-form" />
          </div>
        ) : <div className="mt-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900">No comparison: {d.reason}</div>
      )}
      {state.status === 'done' && d?.available && (
        <div className="mt-1.5 space-y-1.5">
          <div className="text-gray-800" data-testid="plan-frontier-headline">
            {d.same_plan
              ? <>One plan gives both the most homes and the best yield on cost: <b>{label(d.best_return!.alt)}</b>, {d.best_return!.units} homes at {pct(d.best_return!.yield_on_cost, 2)}.</>
              : <>Most homes: <b>{label(d.most_homes!.alt)}</b>, {d.most_homes!.units} at {pct(d.most_homes!.yield_on_cost, 2)}. Best yield on cost: <b>{label(d.best_return!.alt)}</b>, {d.best_return!.units} homes at {pct(d.best_return!.yield_on_cost, 2)}.</>}
            {(d.trade_offs ?? []).map((t, i) => (
              <span key={i} className="block text-gray-600">From {label(t.from).toLowerCase()} to {label(t.to).toLowerCase()}: {t.homes_given_up} homes given up for {pct(Number(t.yield_on_cost_gained), 2)} more yield on cost.</span>
            ))}
          </div>
          <table className="w-full text-right tabular-nums" data-testid="plan-frontier-table">
            <thead className="text-gray-500"><tr>
              <th className="text-left font-normal">Plan type</th><th className="font-normal">Homes</th><th className="font-normal">Yield on cost</th>
              <th className="font-normal">Total cost</th><th className="font-normal">Profit</th><th className="font-normal">Margin</th>
            </tr></thead>
            <tbody>
              {(d.alternatives ?? []).map(a => (
                <tr key={a.alt} className={`border-t border-gray-100 ${onFrontier.has(a.alt) ? 'font-semibold text-gray-900' : 'text-gray-700'}`} data-alt={a.alt} data-frontier={onFrontier.has(a.alt) ? 'true' : 'false'}>
                  <td className="text-left">
                    {label(a.alt)}{onFrontier.has(a.alt) ? ' ◆' : ''}
                    {!a.available && <span className="block font-normal text-gray-500">{a.reason ? `not drawn: ${a.reason.replace(/_/g, ' ')}` : 'not priced'}</span>}
                    {a.available && thin(a).length > 0 && <span className="block font-normal text-amber-700">thin basis: {thin(a).map(f => f.replace(/_/g, ' ').replace(/:.*$/, '')).join('; ')}</span>}
                  </td>
                  <td>{a.units ?? '—'}{a.units_drawn != null && a.units != null && a.units_drawn !== a.units ? <span className="font-normal text-gray-500"> ({a.units_drawn} drawn)</span> : null}</td>
                  <td>{a.product === 'sfd' || a.product === 'th' ? <span className="font-normal text-gray-500">for sale</span> : pct(a.yield_on_cost, 2)}</td>
                  <td>{usd(a.total_cost, true)}</td>
                  <td className={(a.profit ?? 0) < 0 ? 'text-red-700' : ''}>{usd(a.profit, true)}</td>
                  <td>{pct(a.margin_on_cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-gray-500">◆ on the frontier: no other plan type gives more homes and a better yield on cost. {d.for_sale_note ? `${d.for_sale_note.charAt(0).toUpperCase()}${d.for_sale_note.slice(1)}.` : ''}</p>
        </div>
      )}
    </div>
  );
};

export default PlanFrontierCard;
