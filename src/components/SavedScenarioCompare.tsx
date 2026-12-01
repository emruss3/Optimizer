/**
 * Compare the scenarios saved to the open project (map-to-underwriting brief, scope 4: Compare was handed null for both
 * results, so it could only ever show its empty state).
 *
 * Each column is a scenario saved from a parcel's Underwriting tab (`parcel_underwriting_scenarios`), with the figures
 * it was saved with. Nothing is recomputed here, so a column reads exactly what that scenario showed when it was saved.
 * The first column is the reference each other column's difference is measured against.
 */
import React, { useEffect, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useParcelSelection } from '../hooks/useParcelSelection';

export interface ComparedScenario {
  id: string;
  name: string;
  strategy: 'for-sale' | 'rental';
  created_at: string;
  results: Record<string, unknown> | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const money = (v: number | null) => (v == null ? 'Not saved' : `$${Math.round(v).toLocaleString()}`);
const pct = (v: number | null) => (v == null ? 'Not saved' : `${v.toFixed(1)}%`);
const mult = (v: number | null) => (v == null ? 'Not saved' : `${v.toFixed(2)}x`);

export const COMPARE_ROWS: ReadonlyArray<{ key: string; label: string; fmt: (v: number | null) => string; higherIsBetter: boolean }> = [
  { key: 'tdc', label: 'Total development cost', fmt: money, higherIsBetter: false },
  { key: 'land', label: 'Land', fmt: money, higherIsBetter: false },
  { key: 'revenue', label: 'Revenue or value', fmt: money, higherIsBetter: true },
  { key: 'noi', label: 'Stabilized NOI', fmt: money, higherIsBetter: true },
  { key: 'profit', label: 'Profit', fmt: money, higherIsBetter: true },
  { key: 'yield_on_cost_pct', label: 'Margin on cost', fmt: pct, higherIsBetter: true },
  { key: 'irr_annual_pct', label: 'IRR', fmt: pct, higherIsBetter: true },
  { key: 'equity_multiple', label: 'Equity multiple', fmt: mult, higherIsBetter: true },
  { key: 'equity_required', label: 'Equity required', fmt: money, higherIsBetter: false },
];

/** One row per measure: each scenario's value, and its difference from the first scenario */
export function compareTable(list: ComparedScenario[]) {
  return COMPARE_ROWS.map(r => {
    const values = list.map(s => num(s.results?.[r.key]));
    const ref = values[0] ?? null;
    return {
      ...r,
      cells: values.map((v, i) => ({
        text: r.fmt(v),
        delta: i === 0 || v == null || ref == null ? null : v - ref,
      })),
    };
  }).filter(r => r.cells.some(c => c.text !== 'Not saved'));
}

export default function SavedScenarioCompare() {
  const { activeProjectId, activeProjectName } = useParcelSelection();
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; list: ComparedScenario[] }>({ kind: 'loading' });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!activeProjectId || !supabase) return;
    let live = true;
    setState({ kind: 'loading' });
    void supabase.from('parcel_underwriting_scenarios')
      .select('id, name, strategy, created_at, results')
      .eq('project_id', activeProjectId)
      .order('created_at', { ascending: false })
      .limit(6)
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setState({ kind: 'error', message: error.message });
        else setState({ kind: 'ready', list: ((data ?? []) as ComparedScenario[]).reverse() });
      });
    return () => { live = false; };
  }, [activeProjectId, tick]);

  if (!activeProjectId) {
    return <Empty text="Open a project to see its saved records (read-only archive)." />;
  }
  if (state.kind === 'loading') return <p className="p-6 text-sm text-gray-500" data-testid="compare-loading">Loading the saved scenarios…</p>;
  if (state.kind === 'error') {
    return (
      <p className="p-6 text-sm text-red-700" role="alert" data-testid="compare-error">
        The saved scenarios did not load: {state.message}{' '}
        <button type="button" className="underline" onClick={() => setTick(t => t + 1)}>Retry</button>
      </p>
    );
  }
  if (state.list.length < 2) {
    return (
      <Empty testid="compare-prerequisite" text={`${state.list.length === 1 ? `“${activeProjectName}” has one saved record.` : `“${activeProjectName}” has no saved records.`} This archive shows records saved by the earlier parcel quick screen, read-only. New scenarios are priced from a site design and saved on the project's Financials tab.`} />
    );
  }
  const rows = compareTable(state.list);
  return (
    <div className="h-full overflow-auto p-4" data-testid="compare-table">
      <h3 className="mb-1 text-sm font-semibold text-gray-900">Saved records in “{activeProjectName}” · read-only archive</h3>
      <p className="mb-3 text-xs text-gray-500">Records saved by the earlier parcel quick screen, on an assumed program, not a site design. Each column shows the figures it was saved with; differences are against the first column. Nothing here is recalculated or editable.</p>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-gray-600">
            <th className="py-1 pr-2 font-medium">Measure</th>
            {state.list.map(s => (
              <th key={s.id} className="py-1 pr-2 font-medium" title={s.name}>
                <span className="block max-w-[10rem] truncate">{s.name}</span>
                <span className="block font-normal text-gray-500">{s.strategy === 'rental' ? 'Rental' : 'For-sale'} · {new Date(s.created_at).toLocaleDateString()}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map(r => (
            <tr key={r.key}>
              <td className="py-1 pr-2 text-gray-700">{r.label}</td>
              {r.cells.map((c, i) => (
                <td key={i} className="py-1 pr-2 tabular-nums text-gray-900">
                  {c.text}
                  {c.delta != null && c.delta !== 0 && (
                    <span className={`ml-1 ${(c.delta > 0) === r.higherIsBetter ? 'text-emerald-700' : 'text-red-700'}`}>
                      ({c.delta > 0 ? '+' : '−'}{r.fmt(Math.abs(c.delta)).replace('Not saved', '')})
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Empty({ text, testid = 'compare-empty' }: { text: string; testid?: string }) {
  return (
    <div className="p-6 text-center" data-testid={testid}>
      <ArrowLeftRight className="mx-auto mb-3 h-10 w-10 text-gray-400" />
      <p className="text-sm text-gray-600">{text}</p>
    </div>
  );
}
