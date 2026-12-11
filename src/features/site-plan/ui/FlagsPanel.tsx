import React from 'react';
import type { FeasibilityViolation } from '../../../engine/types';
import { describeContextFlag } from '../api/plannerContext';
import { checksCount, type PlanCheck, type PlanChecks } from '../api/planChecks';

const SEVERITY_STYLE: Record<string, string> = {
  error: 'bg-red-50 border-red-200 text-red-800',
  warning: 'bg-amber-50 border-amber-200 text-amber-800',
  info: 'bg-slate-50 border-slate-200 text-slate-600',
};

/**
 * The docked Flags tab: every reason the current plan is constrained or
 * refused, in one place — solver violations, the generator's own clamp flags
 * (each explained via the context contract's flag descriptions, which cite
 * the governing constraint), and candidates the zero-overlap gate rejected.
 * An empty state is a statement, not an absence: the plan is clean.
 */
const PROOF_LABELS: Record<string, string> = {
  proof_basis: 'Proof basis',
  binding_constraint: 'Binding constraint',
  required_additional_gsf: 'GSF to reach envelope',
  additional_units_at_selected_program: 'Additional units implied',
  additional_stalls_required: 'Additional stalls required',
  remaining_stall_capacity: 'Stall headroom remaining',
  remaining_impervious_sqft: 'Impervious budget remaining (sqft)',
  remaining_building_coverage_sqft: 'Coverage headroom remaining (sqft)',
  remaining_footprint_eligible_sqft: 'Footprint-eligible land remaining (sqft)',
  remaining_stories: 'Stories remaining',
  minimum_land_needed_sqft: 'Minimum land the gap needs (sqft)',
  constraint_proven: 'Constraint proven',
  units_placed: 'Units placed',
  entitlement_unit_cap: 'Entitlement unit cap',
};

/** The flags a developer acts on: a cap that bound the plan, a shortfall, a
 *  hazard, a disagreement in the engine's own numbers, an exceeded pin. */
const ATTENTION_FLAGS = new Set([
  'parking_below_ratio', 'parking_limited', 'floors_clamped_by_far', 'density_clamped_units',
  'coverage_cap_reached', 'unit_cap_reached_min_lot_or_density', 'parking_caps_units_below_program_min',
  'unit_gsf_out_of_band_pinned', 'parking_summary_disagrees', 'flood_constrained',
]);
export function isActionableFlag(flag: string): boolean {
  return ATTENTION_FLAGS.has(flag) || /_exceeded_pinned$/.test(flag) || /^(flood|hazard|landlocked|access)_/.test(flag);
}

const REGIME_LABELS: Record<string, string> = {
  chosen: 'Regime chosen',
  surface_gsf: 'Surface regime GSF',
  surface_error: 'Surface regime refusal',
  tuck_under_gsf: 'Tuck-under regime GSF',
  tuck_under_error: 'Tuck-under regime refusal',
  basis: 'Comparison basis',
};

/** One check of the plan's list: its name, what was found and what it is held to. */
const CheckRow: React.FC<{ c: PlanCheck }> = ({ c }) => (
  <div data-testid="plan-check" data-check={c.id} data-status={c.status}
    className={c.status === 'fail' ? 'border border-red-200 bg-red-50 rounded px-2.5 py-1.5 text-xs text-red-800' : 'text-xs text-slate-700'}>
    <span className="font-semibold">{c.label}</span>
    {c.result ? <span> · {c.result}</span> : null}
    {c.standard ? <span className={c.status === 'fail' ? 'text-red-700' : 'text-slate-500'}> · {c.standard}</span> : null}
    {c.detail ? <div className={c.status === 'fail' ? 'mt-0.5 text-red-700' : 'text-slate-500'}>{c.detail}</div> : null}
  </div>
);

const FlagsPanel: React.FC<{
  /** The plan's one list of checks (api/planChecks): its count leads the tab and its failing checks follow, by name
   *  with their numbers; the passing ones and the ones with no verdict wait behind a count. */
  checks?: PlanChecks | null;
  violations: FeasibilityViolation[];
  /** Clamp/derivation flags reported by the generator for THIS plan */
  lineageFlags: string[];
  rejected?: { count: number; reasons: string[] } | null;
  /** Solver's quantified residual-capacity proof — rendered verbatim. */
  proof?: Record<string, unknown> | null;
  /** Dispatcher's regime-comparison receipts (both complete solves). */
  regimeComparison?: Record<string, unknown> | null;
}> = ({ checks = null, violations, lineageFlags, rejected, proof, regimeComparison }) => {
  const attention = lineageFlags.filter(isActionableFlag);
  const notes = lineageFlags.filter(f => !isActionableFlag(f));
  const listed = checks?.checks ?? [];
  // a failing violation keeps its own red row just below the count, with its code: it is not listed a second time
  const violationCodes = new Set(violations.map(v => v.code));
  const failing = (checks?.failed ?? []).filter(c => !(c.group === 'engine' && violationCodes.has(c.id)));
  const passing = listed.filter(c => c.status === 'pass');
  const unsettled = listed.filter(c => c.status === 'none');
  const empty =
    listed.length === 0 && violations.length === 0 && lineageFlags.length === 0 && !rejected && !proof && !regimeComparison;
  if (empty) {
    return (
      <div className="p-4 text-sm text-gray-500">
        Nothing to check: the plan passes every constraint it was checked against. What was not checked is named in the status and on the sheets.
      </div>
    );
  }
  return (
    <div className="p-3 space-y-2">
      {checks && listed.length > 0 && (
        // the failing check was missing from this tab while the KPI bar counted it (site audit, 12-10: 2400 W Heiman
        // St listed "1 generator note" under "1 of 14 checks fail"): the list the KPI bar counts is listed here
        <div data-testid="plan-checks-count" className={`text-xs font-semibold ${checks.failed.length ? 'text-red-700' : 'text-slate-700'}`}>{checksCount(checks)}</div>
      )}
      {violations.map((v, i) => (
        <div
          key={`v-${i}`}
          className={`border rounded px-2.5 py-1.5 text-xs ${SEVERITY_STYLE[v.severity] ?? SEVERITY_STYLE.info}`}
        >
          <span className="font-mono font-semibold uppercase tracking-wide mr-2">{v.code}</span>
          {v.message}
        </div>
      ))}
      {checks && listed.length > 0 && (
        <div data-testid="plan-checks" className="space-y-1.5">
          {failing.map(c => <CheckRow key={c.id} c={c} />)}
          {passing.length > 0 && (
            <details data-testid="plan-checks-pass" className="border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-700">
              <summary className="cursor-pointer select-none font-medium text-slate-600">{passing.length} pass</summary>
              <div className="mt-1.5 space-y-1">{passing.map(c => <CheckRow key={c.id} c={c} />)}</div>
            </details>
          )}
          {unsettled.length > 0 && (
            <details data-testid="plan-checks-none" className="border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-700">
              <summary className="cursor-pointer select-none font-medium text-slate-600">{unsettled.length} with no verdict (a measurement, an assumption or not run yet)</summary>
              <div className="mt-1.5 space-y-1">{unsettled.map(c => <CheckRow key={c.id} c={c} />)}</div>
            </details>
          )}
        </div>
      )}
      {attention.map(flag => (
        <div key={`f-${flag}`} data-testid="flag-attention" className="border border-amber-200 bg-amber-50 rounded px-2.5 py-1.5 text-xs text-amber-900">
          <span className="font-mono font-semibold uppercase tracking-wide mr-2 text-amber-700">{flag}</span>
          {describeContextFlag(flag)}
        </div>
      ))}
      {notes.length > 0 && (
        // The generator's derivation notes (how the precedent set was picked,
        // which prior was consumed, …) are receipts, not actions: they wait
        // behind a count so the actionable rows above are the list (the
        // scope's P0.2; 0 Whites Creek Pike carried 49 of them).
        <details data-testid="flag-notes" className="border border-slate-200 bg-slate-50 rounded px-2.5 py-1.5 text-xs text-slate-700">
          <summary className="cursor-pointer select-none font-medium text-slate-600">
            {notes.length} generator note{notes.length === 1 ? '' : 's'} (derivation receipts, no action needed)
          </summary>
          <div className="mt-1.5 space-y-1">
            {notes.map(flag => (
              <div key={`n-${flag}`}>
                <span className="font-mono font-semibold uppercase tracking-wide mr-2 text-slate-500">{flag}</span>
                {describeContextFlag(flag)}
              </div>
            ))}
          </div>
        </details>
      )}
      {rejected && rejected.count > 0 && (
        <div className="border border-red-200 bg-red-50 rounded px-2.5 py-1.5 text-xs text-red-800">
          <span className="font-semibold mr-1">
            {rejected.count} candidate{rejected.count === 1 ? '' : 's'} rejected by the zero-overlap gate
          </span>
          — {rejected.reasons.join('; ')}. Rejected candidates never rendered.
        </div>
      )}
      {proof && (
        <div className="border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-700">
          <div className="font-semibold text-slate-800 mb-1">Optimization proof (solver receipts)</div>
          <table className="tabular-nums">
            <tbody>
              {Object.entries(PROOF_LABELS)
                .filter(([k]) => proof[k] !== undefined && proof[k] !== null)
                .map(([k, label]) => (
                  <tr key={k}>
                    <td className="pr-3 text-slate-500">{label}</td>
                    <td className="font-medium">{String(proof[k]).replace(/_/g, ' ')}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {regimeComparison && (
        <div className="border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-700">
          <div className="font-semibold text-slate-800 mb-1">
            Parking-regime comparison (two complete solves)
          </div>
          <table className="tabular-nums">
            <tbody>
              {Object.entries(REGIME_LABELS)
                .filter(([k]) => regimeComparison[k] !== undefined && regimeComparison[k] !== null)
                .map(([k, label]) => (
                  <tr key={k}>
                    <td className="pr-3 text-slate-500">{label}</td>
                    <td className="font-medium">
                      {typeof regimeComparison[k] === 'number'
                        ? Number(regimeComparison[k]).toLocaleString()
                        : String(regimeComparison[k]).replace(/_/g, ' ')}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default FlagsPanel;
