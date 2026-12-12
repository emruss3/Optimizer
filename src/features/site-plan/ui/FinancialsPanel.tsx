/**
 * The Financials tab: the engine's proforma for the plan on the sheet (api/planFinancials, fn_plan_financials_app).
 * Laid out as a development summary: what it costs and how it is paid for, what it earns, what it returns, then the
 * detail (unit program, operations, budget, years) and every flag the engine raised, named for what it is. The
 * financed unit count stands beside the drawn one when they differ (owner ruling, 11-30). Yield on cost leads.
 */
import React from 'react';
import { FINANCIALS_NO_SESSION, financialsReasonText, pct, readFlag, usd, type Financials, type FinancialsOptions, type FinancialsResult } from '../api/planFinancials';
import { SignInForm } from '../../../components/SignInForm';
import { ProgressRing } from './ProgressRing';
import { returnsLandBasis } from '../finance/supportedLand';
import { foldBudgetCredits } from '../finance/budgetCredits';
import { mfBindingClause, mfCountLimitNote, parseMfCountLimits } from '../api/countLimits';
import { programColumns, programRows } from './unitMixReconcile';
import { completeApartmentMix } from '../api/apartmentReconciliation';

const Row: React.FC<{ label: string; value: string; strong?: boolean; testid?: string }> = ({ label, value, strong, testid }) => (
  <div className={`flex justify-between gap-3 py-0.5 ${strong ? 'font-semibold text-gray-900 border-t border-gray-200 mt-0.5 pt-1' : 'text-gray-700'}`} data-testid={testid}>
    <span>{label}</span><span className="tabular-nums">{value}</span>
  </div>
);
const Card: React.FC<{ title: string; children: React.ReactNode; testid?: string }> = ({ title, children, testid }) => (
  <section className="rounded border border-gray-200 bg-white p-2 text-[11.5px]" data-testid={testid}>
    <h4 className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide text-gray-500">{title}</h4>
    {children}
  </section>
);
const MIX_ORDER = ['studio', '1br', '2br', '3br', '4br'];
const USES: Array<[string, string]> = [
  ['land', 'Land'], ['sitework', 'Sitework'], ['building', 'Hard cost'], ['vertical', 'Vertical'], ['soft_costs', 'Soft costs'], ['city_fees', 'City fees'], ['developer_fee', 'Developer fee'],
  ['financing_fee', 'Financing fee'], ['interest_reserve', 'Interest reserve'], ['operating_deficit', 'Operating deficit'],
];

export const FinancialsPanel: React.FC<{
  state: { status: 'idle' | 'loading' | 'done' | 'error'; data: Financials | null; error?: string | null };
  drawnUnits: number | null;
  /** the mix the plan's buildings carry, by unit type, for apartment plans */
  drawnMix?: Record<string, number> | null;
  options: FinancialsOptions;
  onOptions: (o: FinancialsOptions) => void;
  onRun: () => void;
  /** The plan's home count and why the plates draw fewer. The financed count is not lowered to the plates. */
  plateNote?: string | null;
  /** Why a smaller drawn mix is not priced. The financed count is not lowered to it. */
  drawnMixGap?: string | null;
  /** what the floor plates draw, by unit type (the floor schedule the home-count sentence reads) */
  platesMix?: Record<string, number> | null;
  /** the page's own line on what limits the homes (overviewLimits apartmentMaxima): where the plan's surface lot holds
   *  it below the code's maximum, the Financials say what the header says, not the unit program's narrower reading */
  limitLine?: string | null;
}> = ({ state, drawnUnits, drawnMix = null, options, onOptions, onRun, plateNote = null, drawnMixGap = null, platesMix = null, limitLine = null }) => {
  const controls = (
    <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-700" data-testid="financials-options">
      <label className="flex items-center gap-1">Hold
        <select value={options.hold_years ?? 5} onChange={e => onOptions({ ...options, hold_years: Number(e.target.value) })} className="rounded border border-gray-300 px-1 py-0.5" data-testid="financials-hold">
          {[3, 5, 7, 10, 15].map(y => <option key={y} value={y}>{y} years{y === 5 ? ' (baseline)' : ''}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={options.refinance !== false} onChange={e => onOptions({ ...options, refinance: e.target.checked })} data-testid="financials-refi" />Refinance</label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={options.use_market_stats !== false} onChange={e => onOptions({ ...options, use_market_stats: e.target.checked })} />Market figures (cap rate, occupancy)</label>
      <button type="button" onClick={onRun} disabled={state.status === 'loading'} className="ml-auto rounded border border-gray-300 bg-white px-2 py-0.5 hover:bg-gray-50 disabled:opacity-50" data-testid="financials-run">
        {state.status === 'loading' ? 'Pricing…' : state.status === 'idle' ? 'Price this plan' : 'Price again'}
      </button>
    </div>
  );
  if (state.status === 'idle' || state.status === 'loading' || !state.data) {
    return (
      <div className="p-3 space-y-2" data-testid="financials" data-state={state.status}>
        {state.status === 'loading' && <ProgressRing label="Pricing the plan" typicalMs={4000} size={64} testid="financials-progress" className="py-4" />}
        {controls}
        {drawnMixGap && <p className="text-[11px] text-amber-800" data-testid="financials-drawn-mix-gap">{drawnMixGap}</p>}
        <div className="text-[11px] text-gray-500">{state.status === 'loading' ? 'The engine is pricing the plan on the sheet…' : state.status === 'error' ? `The proforma could not be fetched: ${state.error}` : 'The proforma prices the plan on the sheet from the data around the parcel: costs, rents and sales, financing and returns.'}</div>
      </div>
    );
  }
  if (!state.data.available) {
    return (
      <div className="p-3 space-y-2" data-testid="financials" data-state="unavailable">
        {controls}
        {state.data.reason === FINANCIALS_NO_SESSION || state.data.reason === 'sign_in_required' ? (
          // no one is signed in: the proforma goes with an account (owner, 2026-11-30: anonymous sign-in stays off)
          <div className="max-w-xs" data-testid="financials-signin">
            <p className="text-[11px] text-gray-600 mb-1.5">{FINANCIALS_NO_SESSION}</p>
            <SignInForm intro="Sign in, or create an account, to see the proforma." onSignedIn={onRun} testid="financials-signin-form" />
          </div>
        ) : (
          <div className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">No proforma for this plan: {financialsReasonText(state.data.reason)}</div>
        )}
        {drawnMixGap && <p className="text-[11px] text-amber-800" data-testid="financials-drawn-mix-gap">{drawnMixGap}</p>}
      </div>
    );
  }
  const f = state.data as FinancialsResult;
  const yoc = f.yield_and_coverage?.stabilized_yield_on_cost;
  const financed = f.unit_program?.units ?? f.units ?? null;
  const unitsDiffer = drawnUnits != null && financed != null && Math.round(drawnUnits) !== Math.round(financed);
  const financedMix = f.unit_program?.unit_mix ?? null;
  // what limits the financed count and what it costs, when the engine says (owner, 12-10)
  const limits = parseMfCountLimits(f.unit_program?.limits);
  const mixTypes = [...new Set([...Object.keys(drawnMix ?? {}), ...Object.keys(financedMix ?? {})])].sort((a, b) => MIX_ORDER.indexOf(a) - MIX_ORDER.indexOf(b));
  const columns = completeApartmentMix(drawnMix, drawnUnits) ? programColumns(drawnMix, platesMix, financed) : null;
  const mixDiffer = !!columns && completeApartmentMix(financedMix, financed)
    && mixTypes.some(t => (columns.planMix[t] ?? 0) !== (financedMix[t] ?? 0));
  const mixWords = (m: Record<string, number>) => mixTypes.filter(t => (m[t] ?? 0) > 0).map(t => `${m[t]} ${t}`).join(' · ');
  const landBasis = returnsLandBasis(f.uses?.land);
  // a credit (the garage DELUX's rate carries) is folded into the line it credits, so no budget line shows a negative
  // cost; a negative line that credits nothing is shown as given and listed below as a caveat
  const shownBudget = foldBudgetCredits(f.budget);
  const flags = [...(f.flags ?? []), ...shownBudget.issues.map(issue => `caveat: budget · ${issue}`)].map(readFlag);
  const kinds: Array<[ReturnType<typeof readFlag>['kind'], string]> = [['gap', 'Not modelled or missing'], ['proxy', 'Chosen values'], ['caveat', 'Caveats'], ['market', 'Market figures'], ['basis', 'Basis']];
  return (
    <div className="p-3 space-y-2" data-testid="financials" data-state="done">
      {controls}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded border border-gray-200 bg-gray-50 px-2 py-1.5 text-[12px]" data-testid="financials-headline">
        <span className="font-semibold text-gray-900" title={[f.model, f.version].filter(Boolean).join(' · ')}>Pro forma</span>
        <span>Yield on cost <b data-testid="financials-yoc">{pct(yoc, 2)}</b></span>
        <span>Total cost <b>{usd(f.uses?.total_uses, true)}</b>{f.uses?.per_unit ? <span className="text-gray-500"> ({usd(f.uses.per_unit, true)} / unit)</span> : null}</span>
        {f.revenue?.stabilized_noi != null && <span>Stabilized NOI <b>{usd(f.revenue.stabilized_noi, true)}</b></span>}
        <span>Profit <b className={(f.returns?.profit ?? 0) < 0 ? 'text-red-700' : ''}>{usd(f.returns?.profit, true)}</b> ({pct(f.returns?.margin_on_cost)})</span>
        <span>{f.revenue?.hold_years ?? options.hold_years ?? 5}-year IRR <b className={(f.returns?.irr_annual ?? 0) < 0 ? 'text-red-700' : ''}>{pct(f.returns?.irr_annual)}</b></span>
        {landBasis && <span className="font-semibold text-gray-900" data-testid="financials-land-basis">Returns {landBasis}</span>}
      </div>
      {financed != null && (
        <div className="text-[11px] text-gray-700" data-testid="financials-units" data-differ={unitsDiffer ? 'true' : 'false'}>
          Units financed: <b>{financed}</b>{unitsDiffer ? <> · in the plan: <b>{drawnUnits}</b>. The financials size the unit mix to the market{limitLine ? '' : limits ? ` (bound by ${mfBindingClause(limits)})` : f.unit_program?.binding ? ` (bound by ${f.unit_program.binding})` : ''}; the drawing keeps the generator's count until the program feeds back into it.</> : drawnUnits != null ? ' (the same count as the plan)' : ''}
          {limitLine ? <span data-testid="financials-count-limit" data-binding="page"> · {limitLine}</span>
            : limits && <span data-testid="financials-count-limit" data-binding={limits.binding}> · {mfCountLimitNote(limits)}</span>}
          {mixDiffer && drawnMix && financedMix && <span data-testid="financials-mix-differ"> · the mix differs: in the plan {mixWords(drawnMix)}; financed {mixWords(financedMix)}, sized to the market's rents and shares.</span>}
        </div>
      )}
      {plateNote && <p className="text-[11px] text-amber-800" data-testid="financials-home-count">{plateNote}</p>}
      {drawnMixGap && <p className="text-[11px] text-amber-800" data-testid="financials-drawn-mix-gap">{drawnMixGap}</p>}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        <Card title="Uses" testid="financials-uses">
          {USES.filter(([k]) => f.uses?.[k] != null).map(([k, label]) => <Row key={k} label={label} value={usd(f.uses?.[k])} />)}
          <Row label="Total" value={usd(f.uses?.total_uses)} strong />
          {f.uses?.interest_paid_from_operations != null && <Row label="Interest paid from operations (outside the total)" value={usd(f.uses.interest_paid_from_operations)} />}
        </Card>
        <Card title="Sources" testid="financials-sources">
          <Row label="Equity" value={usd(f.sources?.equity)} />
          <Row label="Senior debt (peak)" value={usd(f.sources?.senior_debt_peak)} />
          <Row label="Debt share of cost" value={pct(f.sources?.debt_share_of_cost)} />
          <Row label="All-in rate" value={pct(f.sources?.all_in_rate, 2)} />
        </Card>
        <Card title="Yield and coverage" testid="financials-yield">
          <Row label="Stabilized yield on cost" value={pct(yoc, 2)} strong />
          <Row label="Development spread" value={pct(f.yield_and_coverage?.development_spread, 2)} />
          <Row label="Value to cost" value={f.yield_and_coverage?.value_to_cost != null ? `${f.yield_and_coverage.value_to_cost.toFixed(2)}× (target ${f.yield_and_coverage.target_value_to_cost?.toFixed(2) ?? '—'}×)` : '—'} />
          <Row label="Debt yield" value={pct(f.yield_and_coverage?.debt_yield, 2)} />
          <Row label="DSCR, interest only" value={f.yield_and_coverage?.dscr_interest_only?.toFixed(2) ?? '—'} />
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        <Card title="Revenue and exit" testid="financials-revenue">
          {f.revenue?.stabilized_noi != null && <Row label="Stabilized NOI" value={usd(f.revenue.stabilized_noi)} />}
          {f.revenue?.exit_noi != null && <Row label="Exit NOI" value={usd(f.revenue.exit_noi)} />}
          {f.revenue?.sale_value != null && <Row label="Sale value" value={usd(f.revenue.sale_value)} />}
          {f.revenue?.lease_up_months != null && <Row label="Lease-up" value={`${f.revenue.lease_up_months} months`} />}
          {f.revenue?.concessions != null && <Row label="Concessions" value={usd(f.revenue.concessions)} />}
          <Row label="Net proceeds and income" value={usd(f.revenue?.net_proceeds_and_income)} strong />
        </Card>
        <Card title="Returns" testid="financials-returns">
          <Row label="Profit" value={usd(f.returns?.profit)} />
          <Row label="Margin on cost" value={pct(f.returns?.margin_on_cost)} />
          <Row label="IRR (annual)" value={pct(f.returns?.irr_annual)} />
          <Row label="Equity multiple" value={f.returns?.equity_multiple != null ? `${f.returns.equity_multiple.toFixed(2)}×` : '—'} />
          {f.waterfall?.lp && <Row label="LP IRR / multiple" value={`${pct(f.waterfall.lp.irr_annual)} / ${f.waterfall.lp.equity_multiple?.toFixed(2) ?? '—'}×`} />}
          {f.waterfall?.total_to_gp != null && <Row label="To GP (incl. fee)" value={usd(f.waterfall.total_to_gp)} />}
        </Card>
        <Card title={f.refinance ? `Refinance (month ${f.refinance.month ?? '—'})` : 'Refinance'} testid="financials-refinance">
          {f.refinance ? <>
            <Row label="Value" value={usd(f.refinance.value)} />
            <Row label="Loan" value={usd(f.refinance.loan)} />
            <Row label="Rate" value={pct(f.refinance.rate, 2)} />
            <Row label="DSCR" value={f.refinance.dscr?.toFixed(2) ?? '—'} />
            <Row label="Cash out (negative: equity in)" value={usd(f.refinance.cash_out)} strong />
          </> : <div className="text-gray-500">No refinance in this run.</div>}
        </Card>
      </div>
      {!!f.scenarios?.length && (
        <Card title="Exit scenarios" testid="financials-scenarios">
          <table className="w-full text-right tabular-nums">
            <thead className="text-gray-500"><tr><th className="text-left font-normal">Case</th><th className="font-normal">Exit cap</th><th className="font-normal">Sale value</th><th className="font-normal">Per unit</th><th className="font-normal">Profit</th><th className="font-normal">IRR</th><th className="font-normal">Multiple</th></tr></thead>
            <tbody>{f.scenarios.map(s => (
              <tr key={s.case} className="border-t border-gray-100"><td className="text-left">{s.case}</td><td>{pct(s.exit_cap, 2)}</td><td>{usd(s.sale_value, true)}</td><td>{usd(s.value_per_unit, true)}</td><td>{usd(s.profit, true)}</td><td>{pct(s.irr_annual)}</td><td>{s.equity_multiple?.toFixed(2) ?? '—'}×</td></tr>
            ))}</tbody>
          </table>
        </Card>
      )}
      {!!f.unit_program?.by_type?.length && (
        <Card title={`Unit program${f.unit_program.n_comps ? ` · rents from ${f.unit_program.n_comps} comps` : ''}`} testid="financials-program">
          <table className="w-full text-right tabular-nums">
            <thead className="text-gray-500"><tr><th className="text-left font-normal">Type</th><th className="font-normal">Units</th>{columns && <th className="font-normal">In the plan</th>}{columns?.platesMix && <th className="font-normal">Plates draw</th>}<th className="font-normal">Share</th><th className="font-normal">Net SF</th><th className="font-normal">Rent / month</th><th className="font-normal">Share cap</th></tr></thead>
            <tbody>{programRows(f.unit_program.by_type, columns, financed).map(t => (
              <tr key={t.unit_type} className="border-t border-gray-100"><td className="text-left">{t.unit_type}</td><td>{t.units ?? '—'}</td>{columns && <td className={(columns.planMix[t.unit_type] ?? 0) !== (t.units ?? 0) ? 'text-amber-700' : ''}>{columns.planMix[t.unit_type] ?? 0}</td>}{columns?.platesMix && <td className={(columns.platesMix[t.unit_type] ?? 0) !== (columns.planMix[t.unit_type] ?? 0) ? 'text-amber-700' : ''}>{columns.platesMix[t.unit_type] ?? 0}</td>}<td>{pct(t.share, 0)}</td><td>{t.net_sf ?? '—'}</td><td>{usd(t.rent_month)}</td><td>{pct(t.share_cap, 0)}</td></tr>
            ))}</tbody>
            {columns && (
              <tfoot data-testid="financials-program-total"><tr className="border-t border-gray-300 font-semibold"><td className="text-left">Total</td><td>{financed ?? '—'}</td><td>{columns.planTotal}</td>{columns.platesTotal != null && <td>{columns.platesTotal}</td>}<td colSpan={4} /></tr></tfoot>
            )}
          </table>
          {columns?.note && <p className="mt-1 text-left text-[11px] text-gray-600" data-testid="financials-program-columns">{columns.note}</p>}
        </Card>
      )}
      {f.operations && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          <Card title="Revenue (stabilized year)" testid="financials-ops-revenue">
            {(f.operations.revenue ?? []).map(l => <Row key={l.line} label={l.line} value={usd(l.amount)} />)}
            <Row label="Effective gross income" value={usd(f.operations.egi)} strong />
          </Card>
          <Card title="Expenses (stabilized year)" testid="financials-ops-expenses">
            {(f.operations.expenses ?? []).map(l => <Row key={l.line} label={l.line} value={usd(l.amount)} />)}
            <Row label="Total expenses" value={usd(f.operations.total_expenses)} strong />
            <Row label={`NOI (margin ${pct(f.operations.noi_margin)})`} value={usd(f.operations.noi)} strong />
          </Card>
        </div>
      )}
      {!!f.budget?.length && (
        <Card title="Budget" testid="financials-budget">
          <table className="w-full text-right tabular-nums">
            <thead className="text-gray-500"><tr><th className="text-left font-normal">Line</th><th className="font-normal">Quantity</th><th className="font-normal">Rate</th><th className="font-normal">Amount</th></tr></thead>
            <tbody>{shownBudget.lines.map(b => (
              <tr key={b.line} className="border-t border-gray-100"><td className="text-left">{b.line}{b.note && <div className="text-[11px] font-normal text-gray-500">{b.note}</div>}</td><td>{b.qty != null ? `${Math.round(b.qty).toLocaleString()} ${b.qty_unit ?? ''}` : '—'}</td><td>{b.rate != null ? (b.rate > 0 && b.rate < 1 ? pct(b.rate, 2) : usd(b.rate)) : '—'}</td><td>{usd(b.amount)}</td></tr>
            ))}</tbody>
          </table>
        </Card>
      )}
      {!!f.by_year?.length && (
        <Card title="By year" testid="financials-years">
          <table className="w-full text-right tabular-nums">
            <thead className="text-gray-500"><tr><th className="text-left font-normal">Year</th><th className="font-normal">Costs</th><th className="font-normal">Revenue</th><th className="font-normal">Equity cash flow</th></tr></thead>
            <tbody>{f.by_year.map(y => (
              <tr key={y.year} className="border-t border-gray-100"><td className="text-left">{y.year}</td><td>{usd(y.costs, true)}</td><td>{usd(y.revenue, true)}</td><td>{usd(y.equity_cash_flow, true)}</td></tr>
            ))}</tbody>
          </table>
        </Card>
      )}
      {!!flags.length && (
        <Card title={`What stands behind these figures (${flags.length})`} testid="financials-flags">
          {kinds.map(([kind, label]) => {
            const list = flags.filter(x => x.kind === kind);
            return list.length ? (
              <div key={kind} className="mt-1" data-flag-kind={kind}>
                <div className="font-medium text-gray-700">{label}</div>
                <ul className="list-disc pl-4 text-gray-600">{list.map(x => <li key={x.text}>{x.text}</li>)}</ul>
              </div>
            ) : null;
          })}
        </Card>
      )}
    </div>
  );
};

export default FinancialsPanel;
